using System.Text.Json.Nodes;
public record Session(string User, string Name, string Token, DateTime Until);
public record Grant(Guid Id, string Name, string Permissions, string Secret, bool Generated, DateTime Created, DateTime Checked);
public record Mark(string Owner, string Author, string Name, Guid Origin, string Value, long Rev, DateTime At, bool Restricted, string? Generation, string Result = "");
public record Lease(string User, Guid Tab, DateTime Until);
public record Member(string Name, DateTime Seen, string Vote = "", DateTime? Since = null, DateTime? Left = null);
public record Job(Guid Album, long Rev, string User, bool Started = false);
public class Cycle
{
    public Dictionary<string, Member> Members { get; set; } = new();
    public HashSet<Guid> Scope { get; set; } = new();
}
public partial class State
{
    public Dictionary<string, Session> Sessions { get; set; } = new();
    public Dictionary<string, JsonObject> Preferences { get; set; } = new();
    public Dictionary<string, Grant> Keys { get; set; } = new();
    public Dictionary<Guid, Mark> Marks { get; set; } = new();
    public Dictionary<Guid, Lease> Locks { get; set; } = new();
    public Dictionary<Guid, Cycle> Cycles { get; set; } = new();
    public Dictionary<Guid, HashSet<string>> AlbumOwners { get; set; } = new();
    public Dictionary<Guid, HashSet<Guid>> Albums { get; set; } = new();
    public Dictionary<Guid, Job> Jobs { get; set; } = new();
    public Dictionary<Guid, int> Confirmed { get; set; } = new();
    public Dictionary<Guid, Guid> PendingChecks { get; set; } = new();
    public void Resolve(Guid id, long rev)
    {
        if (!Marks.TryGetValue(id, out var m) || m.Rev != rev || m.Result != "uncertain" || !PendingChecks.Remove(id, out var album)) return;
        Confirmed[album] = Confirmed.GetValueOrDefault(album) + 1;
        if (!ConfirmedByAuthor.TryGetValue(album, out var authors))
            ConfirmedByAuthor[album] = authors = new();
        authors[m.Author] = authors.GetValueOrDefault(m.Author) + 1;
        Marks.Remove(id); Locks.Remove(id);
        foreach (var scope in Albums.Values) scope.Remove(id);
        foreach (var c in Cycles.Values) c.Scope.Remove(id);
    }
    public bool Guard { get; set; } = true;
    public long Revision { get; set; }
    public static DateTime Now => DateTime.UtcNow;
    public void Clean()
    {
        Visits.RemoveAll(v => v.Seen.AddSeconds(GraceSeconds) <= Now);
        foreach (var id in Sessions.Where(x => x.Value.Until <= Now).Select(x => x.Key).ToList()) Sessions.Remove(id);
        foreach (var id in Locks.Where(x => x.Value.Until <= Now).Select(x => x.Key).ToList()) Locks.Remove(id);
    }
    public string? Generation(string owner) => Keys.GetValueOrDefault(owner)?.Created.ToString("O");
    public void Replace(string user, Grant? grant)
    {
        Keys.Remove(user); if (grant != null) Keys[user] = grant;
        foreach (var (id, m) in Marks.Where(x => x.Value.Owner == user && x.Value.Value == "reject").ToList())
        {
            if (Jobs.ContainsKey(id) || m.Result == "uncertain") continue;
            foreach (var c in Cycles.Values.Where(c => c.Scope.Contains(id)))
                foreach (var (userId, member) in c.Members.ToList())
                    if (member.Vote == "all") c.Members[userId] = member with { Vote = "", Since = null };
            Marks[id] = m with { Generation = null, Result = "missing", Rev = ++Revision };
        }
    }
    public Cycle Open(Guid album) => Cycles.TryGetValue(album, out var c) ? c : Cycles[album] = new();
    public IEnumerable<KeyValuePair<string, Member>> Participants(Cycle c)
    {
        var all = c.Members.ToList();
        foreach (var id in c.Scope)
        {
            if (Marks.TryGetValue(id, out var m) && m.Value == "reject" && Cycles.TryGetValue(m.Origin, out var other) && other != c && other.Members.TryGetValue(m.Author, out var member)) all.Add(new(m.Author, member));
        }
        return all.GroupBy(x => x.Key).Select(g => g.OrderBy(x => x.Value.Vote != "").First());
    }
    public void Edit(Guid album, Guid id, long rev, string owner, Session actor, string value, bool restricted, Guid? tab = null)
    {
        if (Locks.TryGetValue(id, out var lease) && lease.Until > Now &&
            (lease.User != actor.User || lease.Tab != tab)) throw new Failure("locked", 409);
        if ((Marks.GetValueOrDefault(id)?.Rev ?? 0) != rev || Jobs.ContainsKey(id) || Marks.GetValueOrDefault(id)?.Result == "uncertain") throw new Failure("changed", 409);
        var c = Open(album);
        if (!c.Members.Values.Any(m => m.Vote == "all")) c.Scope = Albums.GetValueOrDefault(album) ?? c.Scope;
        c.Scope.Add(id);
        c.Members[actor.User] = new(actor.Name, Now);
        Marks[id] = new(owner, actor.User, actor.Name, album, value, ++Revision, Now, restricted, Generation(owner));
        Locks.Remove(id);
    }
    void Queue(Guid album, Guid id, string user)
    {
        var m = Marks[id];
        if (m.Value != "reject" || Jobs.ContainsKey(id) || m.Result == "uncertain") return;
        var reason = m.Restricted ? "restricted" : m.Generation == null || m.Generation != Generation(m.Owner) ? "missing" : "queued";
        Marks[id] = m with { Result = reason };
        if (reason == "queued") Jobs[id] = new(album, m.Rev, user);
    }
    public void Vote(Guid album, Session actor, string mode, Dictionary<Guid, long> shown, HashSet<Guid> scope)
    {
        var c = Open(album);
        if (!c.Members.Values.Any(m => m.Vote == "all")) c.Scope = Albums.GetValueOrDefault(album) ?? c.Scope;
        Albums[album] = c.Scope = scope;
        c.Members[actor.User] = new(actor.Name, Now, mode, Now);
        foreach (var (id, rev) in shown)
        {
            if (!scope.Contains(id) || !Marks.TryGetValue(id, out var m) || m.Rev != rev || m.Value != "reject" || mode == "mine" && m.Author != actor.User) continue;
            Marks[id] = m with { Generation = Generation(m.Owner) };
            if (mode == "mine") Queue(album, id, actor.User);
        }
        Advance();
    }
    public void Advance()
    {
        var ready = Cycles.Where(x => x.Value.Members.Count > 0 && Participants(x.Value).All(p => p.Value.Vote != "")).ToList();
        foreach (var (album, c) in ready)
        {
            var signer = c.Members.FirstOrDefault(x => x.Value.Vote == "all").Key;
            if (signer != null) foreach (var id in c.Scope.Where(Marks.ContainsKey)) Queue(album, id, signer);
            Cycles.Remove(album);
        }
    }
}
