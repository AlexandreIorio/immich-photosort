using System.Text.Json;
using System.Text.Json.Nodes;
using System.Net.Http.Headers;
using System.Text.RegularExpressions;

class Failure(string code, int status = 400) : Exception(code) { public int Status => status; }
partial class Remote(string? token = null, string? key = null)
{
    static readonly Uri Root = new(Environment.GetEnvironmentVariable("IMMICH_URL")!.TrimEnd('/') + "/api/");
    static HttpClient Build()
    {
        var client = new HttpClient(new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false }) { BaseAddress = Root, Timeout = TimeSpan.FromSeconds(25) };
        var file = Environment.GetEnvironmentVariable("IMMICH_CUSTOM_HEADERS_FILE");
        var json = string.IsNullOrEmpty(file) ? Environment.GetEnvironmentVariable("IMMICH_CUSTOM_HEADERS") : File.ReadAllText(file);
        foreach (var (name, value) in JsonSerializer.Deserialize<Dictionary<string, string>>(string.IsNullOrWhiteSpace(json) ? "{}" : json)!)
        {
            if (!Regex.IsMatch(name, @"\A[A-Za-z0-9-]+\z") || value.Any(char.IsControl) || Regex.IsMatch(name, "^(host|cookie|authorization|x-api-key|x-immich-.*|proxy-.*|content-.*|connection|transfer-encoding|upgrade|range|forwarded|x-forwarded-.*)$", RegexOptions.IgnoreCase)) throw new InvalidOperationException("Invalid custom header");
            client.DefaultRequestHeaders.Add(name, value);
        }
        return client;
    }
    static readonly HttpClient Sessions = Build(), Keys = Build();
    public async Task<HttpResponseMessage> Send(string method, string path, object? body = null, string? range = null)
    {
        using var req = new HttpRequestMessage(new(method), path);
        if (key != null) req.Headers.Add("x-api-key", key);
        else if (token != null) req.Headers.Authorization = new("Bearer", token);
        if (RangeHeaderValue.TryParse(range, out var r)) req.Headers.Range = r;
        if (body != null) req.Content = JsonContent.Create(body);
        return await (key == null ? Sessions : Keys).SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
    }
    async Task<JsonNode> Call(string method, string path, object? body)
    {
        using var res = await Send(method, path, body);
        if (!res.IsSuccessStatusCode) throw new Failure(res.StatusCode switch
        {
            System.Net.HttpStatusCode.Unauthorized => key == null ? "session" : "invalid",
            System.Net.HttpStatusCode.Forbidden => "denied",
            _ => "remote"
        }, (int)res.StatusCode == 401 && key == null ? 401 : 400);
        var data = await res.Content.ReadAsStringAsync();
        return string.IsNullOrWhiteSpace(data) ? new JsonObject() : JsonNode.Parse(data)!;
    }
    public async Task<(string version, bool login, bool trash)> Probe()
    {
        var v = await getServerVersion(); var f = await getServerFeatures(); var c = await getServerConfig();
        return ($"{v["major"]}.{v["minor"]}.{v["patch"]}", (bool)f["passwordLogin"]!, (bool)f["trash"]! && (int)c["trashDays"]! > 0);
    }
    public async Task<JsonNode> Album(Guid id, string user, bool edit)
    {
        var a = await getAlbumInfo(id);
        var role = a.Role(user);
        if (role == "" || edit && role != "owner" && role != "editor") throw new Failure("denied", 403);
        return a;
    }
    public async Task<JsonNode> Asset(Guid album, Guid id)
    {
        if (!(await getAllAlbums(query: "?assetId=" + id)).AsArray().Any(a => a!["id"]!.ToString() == album.ToString())) throw new Failure("denied", 403);
        var asset = await getAssetInfo(id);
        if (asset["id"]!.ToString() != id.ToString() || (bool)asset["isTrashed"]!) throw new Failure("changed");
        return asset;
    }
    public async Task<JsonArray> Timeline(Guid album)
    {
        var q = "?albumId=" + album + "&withStacked=false&withCoordinates=true";
        var periods = (await getTimeBuckets(query: q)).AsArray();
        var rows = new JsonArray();
        foreach (var p in periods)
        {
            var b = await getTimeBucket(query: q + "&timeBucket=" + Uri.EscapeDataString(p!["timeBucket"]!.ToString()));
            for (int i = 0; i < b["id"]!.AsArray().Count; i++)
            {
                var row = new JsonObject();
                foreach (var field in "id ownerId fileCreatedAt isImage latitude longitude livePhotoVideoId".Split()) row[field] = b[field]?[i]?.DeepClone();
                row["restricted"] = row["livePhotoVideoId"] != null || b["stack"]?[i] != null;
                rows.Add(row);
            }
        }
        return rows;
    }
}
static class Extensions
{
    public static bool Restricted(this JsonNode asset) =>
        asset["livePhotoVideoId"] != null || asset["stack"] != null ||
        asset["libraryId"] != null || asset["isOffline"]?.GetValue<bool>() == true;
    public static bool ValueBlocked(this Mark m, State s) => m.Value == "reject" && (!s.Keys.ContainsKey(m.Owner) || m.Restricted || m.Result is not ("" or "queued"));
    public static string Role(this JsonNode a, string user) => a["albumUsers"]!.AsArray().FirstOrDefault(x => x!["user"]!["id"]!.ToString() == user)?["role"]?.ToString() ?? "";
    public static string Permissions(this JsonNode k) => string.Join(",", k["permissions"]!.AsArray().Select(x => x!.ToString()).Order());
}
