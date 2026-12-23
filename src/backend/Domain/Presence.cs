// Per-tab heartbeats are independent of the durable participation and approval records.
public record Visit(string SessionId, Guid Tab, Guid Album, string User, string? Connection, DateTime Seen);
public record Presence(bool Online, int RemainingMs, bool Expired);

public partial class State
{
    // The browser checks in every eight seconds. Allow time for a late heartbeat.
    const int HeartbeatTolerance = 13;
    const int GraceSeconds = 30;
    public List<Visit> Visits { get; set; } = [];

    public static Presence Status(Member member, DateTime now)
    {
        if (member.Left == null && now < member.Seen.AddSeconds(HeartbeatTolerance))
            return new(true, 0, false);
        var deadline = (member.Left ?? member.Seen).AddSeconds(GraceSeconds);
        var remaining = (int)Math.Ceiling(Math.Clamp((deadline - now).TotalMilliseconds, 0, GraceSeconds * 1000));
        return new(false, remaining, remaining == 0);
    }

    public bool Arrive(Guid album, string user, string sid, Guid tab, string? connection, DateTime now)
    {
        if (!Sessions.TryGetValue(sid, out var session) || session.User != user || session.Until <= now)
            throw new Failure("session", 401);
        var changed = Leave(v => v.SessionId == sid && v.Tab == tab && v.Album != album, now);
        Visits.RemoveAll(v => v.SessionId == sid && v.Tab == tab);
        Visits.Add(new(sid, tab, album, user, connection, now));
        if (Cycles.TryGetValue(album, out var cycle) && cycle.Members.TryGetValue(user, out var member))
        {
            changed |= !Status(member, now).Online;
            cycle.Members[user] = member with { Seen = now, Left = null };
        }
        return changed;
    }

    public bool Leave(Func<Visit, bool> matches, DateTime now)
    {
        var leaving = Visits.Where(matches).ToArray();
        Visits.RemoveAll(v => matches(v) || v.Seen.AddSeconds(HeartbeatTolerance) <= now);
        var changed = false;
        foreach (var v in leaving)
        {
            foreach (var id in Locks.Where(l => l.Value.Tab == v.Tab && l.Value.User == v.User).Select(l => l.Key).ToList())
                changed |= Locks.Remove(id);
            if (Visits.Any(other => other.Album == v.Album && other.User == v.User)) continue;
            if (!Cycles.TryGetValue(v.Album, out var cycle) || !cycle.Members.TryGetValue(v.User, out var member)) continue;
            if (!Status(member, now).Online) continue;
            cycle.Members[v.User] = member with { Left = now };
            changed = true;
        }
        return changed;
    }

    public bool Hourglass(Mark? mark, DateTime now) =>
        mark is { Value: "reject", Result: not ("queued" or "uncertain") } &&
        Cycles.TryGetValue(mark.Origin, out var cycle) &&
        cycle.Members.TryGetValue(mark.Author, out var member) &&
        member.Vote == "" && !Status(member, now).Online;
}
