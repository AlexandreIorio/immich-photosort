using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.SignalR;
using System.Text.Json.Nodes;
using System.Security.Cryptography;
using Npgsql;
using Serilog;

if (args.Contains("--check")) { await new HttpClient().GetStringAsync("http://localhost:8080/health"); return; }
string? Env(string k) => Environment.GetEnvironmentVariable(k);
var builder = WebApplication.CreateBuilder(args);
Log.Logger = new LoggerConfiguration().MinimumLevel.Is(Enum.TryParse<Serilog.Events.LogEventLevel>(Env("LOG_LEVEL"), out var level) ? level : Serilog.Events.LogEventLevel.Information)
.MinimumLevel.Override("Microsoft", Serilog.Events.LogEventLevel.Warning).WriteTo.Console(new Serilog.Formatting.Json.JsonFormatter()).CreateLogger();
builder.Host.UseSerilog();
builder.Services.AddSignalR();
builder.Services.AddDataProtection().PersistKeysToFileSystem(Directory.CreateDirectory(Env("KEY_DIR") ?? "keys"));
builder.Services.AddSingleton(sp => sp.GetRequiredService<IDataProtectionProvider>().CreateProtector("PhotoSort"));
var db = new Store(NpgsqlDataSource.Create(Env("DATABASE")!));
await db.Init();
builder.Services.AddSingleton(db);
builder.Services.AddHostedService<Worker>();
var app = builder.Build();
var crypto = app.Services.GetRequiredService<IDataProtector>();
var hub = app.Services.GetRequiredService<IHubContext<Updates>>();
var origin = Env("PUBLIC_ORIGIN")?.TrimEnd('/');
app.Use(async (ctx, next) =>
{
    var req = ctx.Request;
    var expected = string.IsNullOrEmpty(origin) ? $"{req.Scheme}://{req.Host}" : origin;
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    if (req.Path.StartsWithSegments("/api") || req.Path.StartsWithSegments("/updates"))
    {
        ctx.Response.Headers.CacheControl = "no-store";
        if ((req.Headers.ContainsKey("Origin") && req.Headers.Origin != expected) ||
        (req.Method != "GET" && req.Headers.Origin != expected && req.Headers["X-Requested-With"] != "XMLHttpRequest") ||
        (ctx.WebSockets.IsWebSocketRequest && req.Headers.Origin != expected))
        {
            ctx.Response.StatusCode = 403; return;
        }
    }
    try { await next(); }
    catch (Exception ex) when (!ctx.Response.HasStarted)
    {
        var e = ex as Failure ?? new Failure("remote", 502);
        Log.Warning("Request {Correlation} failed {Type} {Code}", ctx.TraceIdentifier, ex.GetType().Name, e.Message);
        ctx.Response.StatusCode = e.Status; await ctx.Response.WriteAsJsonAsync(new { error = e.Message });
    }
});
app.UseDefaultFiles(); app.UseStaticFiles();
app.MapGet("/health", async () => { await db.Read(); return "ok"; });
app.MapHub<Updates>("/updates");
app.MapGet("/api/status", async () => { var p = await new Remote().Probe(); return new { p.version, p.login, p.trash, enabled = Worker.Enabled && p.version == "4.0.1" }; });
app.MapPost("/api/login", async (HttpContext ctx, Login input) =>
{
    var api = new Remote();
    if (!(await api.Probe()).login) throw new Failure("denied");
    var u = await api.login(new { input.Email, input.Password });
    // Immich v4 web and mobile exempt admins from the first-login password prompt.
    if (u["shouldChangePassword"]?.GetValue<bool>() == true && u["isAdmin"]?.GetValue<bool>() != true)
    {
        await new Remote(u["accessToken"]!.ToString()).logout();
        throw new Failure("password");
    }
    var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    await db.Change(s => s.Sessions[id] = new(u["userId"]!.ToString(), u["name"]!.ToString(), crypto.Protect(u["accessToken"]!.ToString()), State.Now.AddDays(7)));
    ctx.Response.Cookies.Append("ps", id, new() { HttpOnly = true, Secure = ctx.Request.IsHttps || origin?.StartsWith("https://") == true, SameSite = SameSiteMode.Strict, Path = "/" });
    return Results.Ok();
});
async Task<(Remote api, Session user, State s)> Auth(HttpContext ctx)
{
    var s = await db.Read();
    var user = s.Sessions.GetValueOrDefault(ctx.Request.Cookies["ps"] ?? "");
    if (user == null || user.Until <= State.Now) throw new Failure("session", 401);
    return (new Remote(crypto.Unprotect(user.Token)), user, s);
}
app.MapPost("/api/logout", async (HttpContext ctx) =>
{
    var (api, _, _state) = await Auth(ctx);
    var sid = ctx.Request.Cookies["ps"]!;
    var changed = await db.Change(s =>
    {
        s.Sessions.Remove(sid);
        return s.Leave(v => v.SessionId == sid, State.Now);
    });
    if (changed) await hub.Clients.All.SendAsync("refresh");
    ctx.Response.Cookies.Delete("ps");
    Updates.Close(sid);
    await api.logout();
});
app.MapGet("/api/me", async (HttpContext ctx) =>
{
    if (!ctx.Request.Cookies.ContainsKey("ps")) return null;
    var (api, u, s) = await Auth(ctx);
    var user = await api.getMyUser();
    var key = s.Keys.GetValueOrDefault(u.User);
    return new { u.User, u.Name, admin = user["isAdmin"], prefs = s.Preferences.GetValueOrDefault(u.User), s.Guard, key = key == null ? null : new { key.Name, key.Permissions, key.Generated, key.Created, key.Checked } };
});
app.MapPost("/api/preferences", async (HttpContext ctx, JsonObject prefs) =>
{
    var (api, u, _) = await Auth(ctx); await api.getMyUser();
    if (prefs.ToJsonString().Length > 2000) throw new Failure("denied");
    await db.Change(s => s.Preferences[u.User] = prefs);
});
app.MapPost("/api/guard/{value:bool}", async (HttpContext ctx, bool value) =>
{
    var (api, _, _s) = await Auth(ctx);
    if ((bool?)(await api.getMyUser())["isAdmin"] != true) throw new Failure("denied", 403);
    await db.Change(s => s.Guard = value, "guard"); await hub.Clients.All.SendAsync("refresh");
});
app.MapPost("/api/key/{mode}", async Task<IResult> (HttpContext ctx, string mode, KeyInput input) =>
{
    var (api, u, s) = await Auth(ctx);
    await api.getMyUser();
    var old = s.Keys.GetValueOrDefault(u.User);
    if (mode is "remove" or "revoke")
    {
        await db.Change(x => { if (x.Keys.GetValueOrDefault(u.User) != old) throw new Failure("changed"); x.Replace(u.User, null); return true; }, "remove");
        await hub.Clients.All.SendAsync("refresh");
        if (mode == "revoke" && old?.Generated == true) await api.deleteApiKey(old.Id);
        return Results.Ok();
    }
    if (!input.Consent) throw new Failure("denied");
    var secret = mode switch
    {
        "generate" => (await api.createApiKey(new { name = "immish-photosort", permissions = new[] { "asset.delete" } }))["secret"]!.ToString(),
        "rotate" when old?.Generated == true => (await api.rotateApiKey(old.Id))["secret"]!.ToString(),
        "import" => input.Secret,
        _ => throw new Failure("denied")
    };
    if (string.IsNullOrWhiteSpace(secret)) throw new Failure("invalid");
    var proof = await new Remote(key: secret).getMyApiKey();
    var id = Guid.Parse(proof["id"]!.ToString());
    var owned = await api.getApiKey(id);
    var perms = proof.Permissions();
    if (owned["id"]!.ToString() != id.ToString() || owned.Permissions() != perms || !perms.Split(',').Any(x => x is "asset.delete" or "all")) throw new Failure("invalid");
    if (perms != "asset.delete" && (mode != "import" || input.Accept != perms)) return Results.Ok(new { warning = perms });
    await db.Change(x =>
    {
        if (x.Keys.GetValueOrDefault(u.User) != old) throw new Failure("changed");
        x.Replace(u.User, new(id, owned["name"]!.ToString(), perms, crypto.Protect(secret), mode != "import", State.Now, State.Now)); return true;
    }, "key");
    await hub.Clients.All.SendAsync("refresh"); return Results.Ok();
});
app.MapGet("/api/albums", async (HttpContext ctx, bool? withPresence) =>
{
    var (api, u, s) = await Auth(ctx);
    var albums = (await api.getAllAlbums()).AsArray().Select(a =>
    {
        var id = a!["id"]!.GetValue<Guid>(); var c = s.Cycles.GetValueOrDefault(id); var known = s.Albums.GetValueOrDefault(id);
        var marks = s.Marks.Where(m => known?.Contains(m.Key) ?? m.Value.Origin == id).Select(x => x.Value);
        var members = a["albumUsers"]!.AsArray()
            .Select(x => new AlbumMember(x!["user"]!["id"]!.ToString(), x["user"]!["name"]!.ToString(), x["role"]!.ToString()))
            .OrderBy(m => m.Role switch { "owner" => 0, "editor" => 1, _ => 2 })
            .ThenBy(m => m.Name, StringComparer.OrdinalIgnoreCase).ToArray();
        return new { id, members, name = a["albumName"], cover = a["albumThumbnailAssetId"], count = a["assetCount"], role = a.Role(u.User), shared = a["shared"], active = c?.Members.Count(x => State.Status(x.Value, State.Now).Online) ?? 0, done = marks.Count(m => m.Value != "none"), blocked = marks.Count(m => m.ValueBlocked(s)) };
    }).OrderByDescending(a => a.active).ThenByDescending(a => a.done).ToArray();
    if (withPresence != true) return Results.Ok(albums);
    var users = s.Users(u, Updates.ConnectedSessions(), albums.SelectMany(a => a.members), State.Now);
    return Results.Ok(new { albums, users });
});
app.MapGet("/api/hourglasses", async (HttpContext ctx) =>
{
    var (api, u, state) = await Auth(ctx);
    var now = State.Now;
    var pending = state.Marks.Where(x => state.Hourglass(x.Value, now)).ToList();
    // Recheck memberships with the caller's Immich session. Never return a hidden origin.
    var visible = new System.Collections.Concurrent.ConcurrentBag<PendingPhoto>();
    await Parallel.ForEachAsync(pending, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ctx.RequestAborted }, async (pair, _) =>
    {
        var albums = (await api.getAllAlbums(query: "?assetId=" + pair.Key)).AsArray();
        var target = albums.Where(a => a != null && a.Role(u.User) != "")
            .OrderByDescending(a => a!.Role(u.User) is "owner" or "editor")
            .ThenByDescending(a => a!["id"]!.GetValue<Guid>() == pair.Value.Origin).FirstOrDefault();
        if (target == null) return;
        var m = pair.Value;
        visible.Add(new(pair.Key, target["id"]!.GetValue<Guid>(), target["albumName"]!.ToString(),
            m.Author == u.User, m.Name, m.At));
    });
    return visible.OrderByDescending(x => x.At).ThenBy(x => x.Id);
});
app.MapPost("/api/leave/{album:guid}", async (Guid album, HttpContext ctx, LeaveInput input) =>
{
    if (ctx.Request.Cookies["ps"] is not string sid) throw new Failure("session", 401);
    if (await db.Change(s => s.Leave(v => v.SessionId == sid && v.Album == album && v.Tab == input.Tab, State.Now)))
        await hub.Clients.All.SendAsync("refresh");
});
app.MapGet("/api/media/{id:guid}/{kind}", async (HttpContext ctx, Guid id, string kind) =>
{
    var (api, _, _s) = await Auth(ctx);
    using var res = await api.Send("GET", $"assets/{id}/" + (kind == "video" ? "video/playback" : "thumbnail?size=" + (kind == "small" ? "thumbnail" : "preview")), range: ctx.Request.Headers.Range);
    if (!res.IsSuccessStatusCode) throw new Failure("remote");
    ctx.Response.StatusCode = (int)res.StatusCode;
    var content = res.Content.Headers;
    ctx.Response.ContentType = content.ContentType?.ToString() ?? "application/octet-stream";
    ctx.Response.ContentLength = content.ContentLength;
    if (content.ContentRange != null) ctx.Response.Headers.ContentRange = content.ContentRange.ToString();
    ctx.Response.Headers.AcceptRanges = "bytes";
    await res.Content.CopyToAsync(ctx.Response.Body, ctx.RequestAborted);
});
app.MapGet("/api/info/{id:guid}", async (HttpContext ctx, Guid id) =>
{
    var (api, _, _s) = await Auth(ctx);
    var a = await api.getAssetInfo(id);
    var exif = a["exifInfo"];
    return new
    {
        owner = a["owner"]?["name"],
        date = exif?["dateTimeOriginal"],
        file = a["originalFileName"],
        width = a["width"], height = a["height"],
        camera = exif?["model"], lens = exif?["lensModel"],
        iso = exif?["iso"], aperture = exif?["fNumber"],
        exposure = exif?["exposureTime"], focalLength = exif?["focalLength"],
        city = exif?["city"], country = exif?["country"],
        restricted = a.Restricted(),
        albums = (await api.getAllAlbums(query: "?assetId=" + id)).AsArray().Select(x => x!["albumName"])
    };
});
app.MapGet("/api/album/{album:guid}", async (HttpContext ctx, Guid album) =>
{
    var (api, u, _) = await Auth(ctx);
    var a = await api.Album(album, u.User, false);
    var rows = await api.Timeline(album);
    await db.Change(s =>
    {
        s.AlbumOwners[album] = rows.Select(x => x!["ownerId"]!.ToString()).ToHashSet();
        return s.Albums[album] = rows.Select(x => x!["id"]!.GetValue<Guid>()).ToHashSet();
    });
    return new { rows, role = a.Role(u.User), names = a["albumUsers"]!.AsArray().ToDictionary(x => x!["user"]!["id"]!.ToString(), x => x!["user"]!["name"]) };
});
app.MapPost("/api/sync/{album:guid}", async (HttpContext ctx, Guid album, Sync input) =>
{
    var (api, u, _) = await Auth(ctx);
    var role = (await api.Album(album, u.User, false)).Role(u.User);
    var changed = false;
    var data = await db.Change(s =>
    {
        s.Clean();
        var now = State.Now;
        var c = s.Open(album); var known = s.Albums.GetValueOrDefault(album) ?? c.Scope;
        if (!c.Members.Values.Any(m => m.Vote == "all")) c.Scope = known;
        if (role is "editor" or "owner")
        {
            changed |= s.Arrive(album, u.User, ctx.Request.Cookies["ps"]!, input.Tab, input.Connection, now);
            foreach (var (id, l) in s.Locks.Where(x => x.Value.User == u.User && x.Value.Tab == input.Tab && x.Key != input.Id).ToList()) { s.Locks.Remove(id); changed = true; }
            if (input.Id is Guid asset && known.Contains(asset) && (s.Marks.GetValueOrDefault(asset)?.Value ?? "none") == "none" && (!s.Locks.TryGetValue(asset, out var other) || other.User == u.User && other.Tab == input.Tab))
            {
                changed |= !s.Locks.ContainsKey(asset);
                s.Locks[asset] = new(u.User, input.Tab, State.Now.AddSeconds(30));
            }
        }
        return new
        {
            role,
            s.Guard,
            confirmed = s.Confirmed.GetValueOrDefault(album),
            people = s.Participants(c).Select(x => new { x.Value.Name, x.Value.Vote, x.Value.Since, presence = State.Status(x.Value, now), me = x.Key == u.User }).ToArray(),
            marks = known.ToDictionary(id => id, id =>
            {
                var m = s.Marks.GetValueOrDefault(id); var l = s.Locks.GetValueOrDefault(id);
                var decided = m != null && m.Value != "none";
                return new
                {
                    m?.Rev, m?.Value, m?.Result, m?.Restricted,
                    name = decided ? m?.Name : null,
                    at = decided ? m?.At : null,
                    mine = decided && m?.Author == u.User,
                    locked = l != null && (l.Tab != input.Tab || l.User != u.User),
                    hourglass = s.Hourglass(m, now),
                    blocked = m?.ValueBlocked(s)
                };
            }),
            owners = (s.AlbumOwners.GetValueOrDefault(album) ?? []).Where(s.Keys.ContainsKey).ToArray()
        };
    });
    if (changed) await hub.Clients.All.SendAsync("refresh");
    return data;
});
app.MapPost("/api/action/{album:guid}/{mode}", async (HttpContext ctx, Guid album, string mode, ActionInput input) =>
{
    var (api, u, s) = await Auth(ctx);
    await api.Album(album, u.User, true);
    var assets = new Dictionary<Guid, JsonNode>();
    var vote = mode is "mine" or "all";
    HashSet<Guid> scope = [];
    if (vote)
    {
        if ((bool?)(await api.validateAccessToken(new { }))["authStatus"] != true) throw new Failure("session", 401);
        scope = (await api.Timeline(album)).Select(x => x!["id"]!.GetValue<Guid>()).ToHashSet();
    }
    else if (mode == "edit")
    {
        foreach (var x in input.Items)
        {
            if (x.Value is not ("keep" or "reject" or "none")) throw new Failure("denied");
            assets[x.Id] = await api.Asset(album, x.Id);
        }
    }
    else if (mode != "cancel") throw new Failure("denied");
    var result = await db.Change(x =>
    {
        var sid = ctx.Request.Cookies["ps"]!;
        if (!x.Sessions.ContainsKey(sid)) throw new Failure("session", 401);
        if (input.Tab is Guid tab) x.Arrive(album, u.User, sid, tab, input.Connection, State.Now);
        if (vote)
        {
            if (mode == "all" && input.Items.Any(i => x.Marks.GetValueOrDefault(i.Id)?.Rev != i.Rev)) throw new Failure("changed", 409);
            x.Vote(album, u, mode, input.Items.ToDictionary(i => i.Id, i => i.Rev), scope);
        }
        else if (mode == "cancel")
        {
            var c = x.Open(album);
            if (!c.Members.ContainsKey(u.User)) throw new Failure("changed");
            c.Members[u.User] = new(u.Name, State.Now);
        }
        else
        {
            foreach (var item in input.Items)
            {
                var a = assets[item.Id];
                x.Edit(album, item.Id, item.Rev, a["ownerId"]!.ToString(), u, item.Value, a.Restricted(), input.Tab);
            }
            x.Advance();
        }
        return input.Items.Select(i => x.Marks.GetValueOrDefault(i.Id)?.Rev).ToArray();
    }, mode, $"{album} {u.User}|{string.Join(',', assets.Keys)}");
    await hub.Clients.All.SendAsync("refresh");
    return result;
});
_ = Task.Run(async () => { try { var p = await new Remote().Probe(); Log.Information("Immich {Version} login {Login} trash {Trash}", p.version, p.login, p.trash); } catch { Log.Warning("Immich unavailable"); } });
app.Run();

record Login(string Email, string Password);
record KeyInput(string? Secret, bool Consent, string? Accept);
record PendingPhoto(Guid Id, Guid Album, string AlbumName, bool Mine, string Name, DateTime At);
record LeaveInput(Guid Tab);
record Sync(Guid Tab, Guid? Id, string[] Owners, string? Connection = null);
record Item(Guid Id, long Rev, string Value);
record ActionInput(Item[] Items, Guid? Tab = null, string? Connection = null);
class Updates(Store db) : Hub
{
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (string sid, HubCallerContext ctx)> ClientsById = new();
    public static IEnumerable<string> ConnectedSessions() => ClientsById.Values.Select(client => client.sid);
    public override async Task OnConnectedAsync()
    {
        var sid = Context.GetHttpContext()!.Request.Cookies["ps"] ?? "";
        if (!(await db.Read()).Sessions.TryGetValue(sid, out var session) || session.Until <= State.Now) { Context.Abort(); return; }
        ClientsById[Context.ConnectionId] = (sid, Context);
        await Clients.All.SendAsync("presence");
    }
    public static void Close(string sid) { foreach (var pair in ClientsById.Values.Where(x => x.sid == sid)) pair.ctx.Abort(); }
    public override async Task OnDisconnectedAsync(Exception? e)
    {
        var id = Context.ConnectionId;
        if (!ClientsById.TryRemove(id, out var client)) return;
        var changed = await db.Change(s => s.Leave(v => v.SessionId == client.sid && v.Connection == id, State.Now));
        await Clients.Others.SendAsync(changed ? "refresh" : "presence");
    }
}
