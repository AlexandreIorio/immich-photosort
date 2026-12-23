using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.SignalR;
using Serilog;
class Worker(Store db, IDataProtector crypto, IHubContext<Updates> hub) : BackgroundService
{
    public static bool Enabled => Environment.GetEnvironmentVariable("ALLOW_TRASH") == "true";
    DateTime nextCheck;
    async Task Reconcile(State state)
    {
        foreach (var id in state.PendingChecks.Keys)
        {
            var mark = state.Marks[id];
            var reader = state.Sessions.Values.LastOrDefault(x => x.User == mark.Owner && x.Until > State.Now);
            if (reader == null) continue;
            try
            {
                var asset = await new Remote(crypto.Unprotect(reader.Token)).getAssetInfo(id);
                if (asset["ownerId"]?.ToString() != mark.Owner || asset["id"]?.ToString() != id.ToString() || (bool?)asset["isTrashed"] != true) continue;
                await db.Change(s => { s.Resolve(id, mark.Rev); return true; }, "confirmed");
                await hub.Clients.All.SendAsync("refresh");
            }
            catch (Exception) { Log.Debug("Trash confirmation unavailable"); }
        }
    }
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                var state = await db.Read();
                if (state.Jobs.Count == 0) { if (nextCheck < State.Now) { nextCheck = State.Now.AddSeconds(15); await Reconcile(state); } await Task.Delay(1200, stop); continue; }
                var (id, job) = state.Jobs.First();
                var m = state.Marks[id];
                var g = state.Keys.GetValueOrDefault(m.Owner);
                string result = "error";
                bool sent = job.Started;
                try
                {
                    if (sent) result = "uncertain";
                    else if (!Enabled) result = "disabled";
                    else if (g == null || state.Generation(m.Owner) != m.Generation) result = "missing";
                    else
                    {
                        var api = new Remote(key: crypto.Unprotect(g.Secret));
                        var proof = await api.getMyApiKey();
                        var capabilities = await new Remote().Probe();
                        if (proof["id"]!.ToString() != g.Id.ToString() || proof.Permissions() != g.Permissions) result = "missing";
                        else if (capabilities.version != "4.0.1" || state.Guard && !capabilities.trash) result = "unsafe";
                        else if (await db.Change(s =>
                        {
                            if (s.Generation(m.Owner) != m.Generation || s.Guard != state.Guard || s.Marks[id].Rev != job.Rev || s.Jobs[id] != job) return false;
                            s.Jobs[id] = job with { Started = true }; return true;
                        }, "dispatch", $"{job.Album} {job.User}|{id} {m.Owner} {m.Author}"))
                        {
                            sent = true;
                            await api.deleteAssets(new { ids = new[] { id }, force = false });
                            result = "uncertain";
                        }
                    }
                }
                catch (Failure ex) when (ex.Message == "invalid") { result = "missing"; }
                catch (Exception) { result = sent ? "uncertain" : "error"; }
                await db.Change(s =>
                {
                    if (result == "missing" && s.Generation(m.Owner) == m.Generation) s.Replace(m.Owner, null);
                    if (result == "uncertain") { s.PendingChecks[id] = job.Album; nextCheck = default; }
                    if (g != null && s.Generation(m.Owner) == m.Generation && sent) s.Keys[m.Owner] = g with { Checked = State.Now };
                    s.Marks[id] = m with { Result = result }; s.Jobs.Remove(id); return true;
                }, result, $"{job.Album} {job.User}|{id} {m.Owner} {m.Author}");
                await hub.Clients.All.SendAsync("refresh", cancellationToken: stop);
            }
            catch (Exception) { if (!stop.IsCancellationRequested) { Log.Warning("Worker unavailable"); await Task.Delay(3000, stop); } }
        }
    }
}
