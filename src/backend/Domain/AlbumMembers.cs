using System.Text.Json.Serialization;

public record AlbumMember([property: JsonIgnore] string Id, string Name, string Role);
public record UserPresence(string Name, bool Me, bool Online);

public partial class State
{
    public UserPresence[] Users(Session caller, IEnumerable<string> connections,
        IEnumerable<AlbumMember> members, DateTime now)
    {
        var active = connections.Distinct()
            .Where(sid => Sessions.TryGetValue(sid, out var session) && session.Until > now)
            .Select(sid => Sessions[sid])
            .Prepend(caller)
            .DistinctBy(s => s.User)
            .ToDictionary(s => s.User, s => s.Name);

        return active.Select(pair => new UserPresence(pair.Value, pair.Key == caller.User, true))
            .Concat(members.DistinctBy(m => m.Id).Where(m => !active.ContainsKey(m.Id))
                .Select(m => new UserPresence(m.Name, false, false)))
            .OrderByDescending(u => u.Me)
            .ThenByDescending(u => u.Online)
            .ThenBy(u => u.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }
}
