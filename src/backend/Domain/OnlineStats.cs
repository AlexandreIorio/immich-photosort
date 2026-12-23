public record OnlineStats(string Name, bool Me, int Pending, int Confirmed);

public partial class State
{
    // One counter per validation album and last decision author, without asset history.
    public Dictionary<Guid, Dictionary<string, int>> ConfirmedByAuthor { get; set; } = new();

    public OnlineStats[] OnlineUsers(Session caller, IEnumerable<string> connections,
        HashSet<Guid> visibleAlbums, DateTime now)
    {
        var pending = Marks.Values
            .Where(m => m.Value == "reject" && visibleAlbums.Contains(m.Origin))
            .CountBy(m => m.Author).ToDictionary();
        var confirmed = ConfirmedByAuthor
            .Where(a => visibleAlbums.Contains(a.Key))
            .SelectMany(a => a.Value)
            .GroupBy(x => x.Key)
            .ToDictionary(g => g.Key, g => g.Sum(x => x.Value));

        return connections.Distinct()
            .Where(sid => Sessions.TryGetValue(sid, out var session) && session.Until > now)
            .Select(sid => Sessions[sid])
            .Prepend(caller)
            .DistinctBy(s => s.User)
            .Select(s => new OnlineStats(s.Name, s.User == caller.User,
                pending.GetValueOrDefault(s.User), confirmed.GetValueOrDefault(s.User)))
            .OrderByDescending(s => s.Me)
            .ThenBy(s => s.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }
}
