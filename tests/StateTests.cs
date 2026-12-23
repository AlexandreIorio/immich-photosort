public class StateTests
{
    readonly Guid a = Guid.NewGuid(), b = Guid.NewGuid(), c = Guid.NewGuid(), x = Guid.NewGuid(), y = Guid.NewGuid();
    readonly Session julien = new("j", "Julien", "", DateTime.MaxValue), marie = new("m", "Marie", "", DateTime.MaxValue), paul = new("p", "Paul", "", DateTime.MaxValue);
    State s = null!;
    [SetUp]
    public void Setup()
    {
        s = new();
        s.Replace("j", new(Guid.NewGuid(), "test", "asset.delete", "", true, State.Now, State.Now));
    }
    [Test]
    public void ReservationsProtectAcrossAlbumsUntilExpiry()
    {
        var tab = Guid.NewGuid();
        s.Locks[x] = new(julien.User, tab, State.Now.AddSeconds(30));
        Assert.That(() => s.Edit(b, x, 0, "j", marie, "reject", false, tab), Throws.Exception);
        Assert.That(() => s.Edit(a, x, 0, "j", julien, "keep", false, Guid.NewGuid()), Throws.Exception);
        Assert.That(s.Marks, Is.Empty);
        s.Edit(a, x, 0, "j", julien, "keep", false, tab);
        s.Locks[y] = new(julien.User, tab, State.Now.AddSeconds(-1));
        s.Edit(b, y, 0, "j", marie, "reject", false);
        Assert.That(s.Locks, Is.Empty);
    }
    [Test]
    public void DirectDependenciesOnly()
    {
        s.Edit(b, x, 0, "j", marie, "reject", false);
        s.Edit(c, y, 0, "j", paul, "reject", false);
        s.Vote(a, julien, "all", new() { { x, 1 } }, [x]);
        Assert.That(s.Jobs, Is.Empty);
        s.Vote(b, marie, "all", new() { { x, 1 }, { y, 2 } }, [x, y]);
        Assert.That(s.Jobs.Keys, Is.EquivalentTo(new[] { x }));
        Assert.That(s.Jobs[x].Album, Is.EqualTo(a));
        Assert.That(s.Cycles.ContainsKey(b), Is.True);
    }
    [Test]
    public void ReplacementRequiresNewVote()
    {
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Edit(a, y, 0, "j", julien, "keep", false);
        s.Vote(a, julien, "all", new() { { x, 1 } }, [x, y]);
        s.Replace("j", null);
        s.Replace("j", new(Guid.NewGuid(), "new", "asset.delete", "", true, State.Now.AddDays(1), State.Now));
        s.Vote(a, marie, "mine", new() { { x, 1 } }, [x, y]);
        Assert.That(s.Jobs, Is.Empty);
        Assert.That(s.Marks[x].Result, Is.EqualTo("missing"));
    }
    [Test]
    public void IndividualUsesConfirmedRevision()
    {
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Edit(b, x, 1, "j", julien, "keep", false);
        Assert.That(() => s.Edit(a, x, 1, "j", marie, "none", false), Throws.Exception);
        s.Vote(a, marie, "mine", new() { { x, 1 } }, [x]);
        Assert.That(s.Jobs, Is.Empty);
        Assert.That(s.Marks[x].Value, Is.EqualTo("keep"));
    }
    [Test]
    public void CollectiveUsesFinalRevisions()
    {
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Vote(a, julien, "all", new() { { x, 1 } }, [x, y]);
        s.Edit(a, x, 1, "j", marie, "keep", false);
        s.Edit(a, y, 0, "j", marie, "reject", false);
        s.Vote(a, marie, "all", new() { { y, 3 } }, [x, y]);
        Assert.That(s.Jobs.Keys, Is.EquivalentTo(new[] { y }));
        Assert.That(() => s.Edit(a, y, 3, "j", marie, "keep", false), Throws.Exception);
    }

    [Test]
    public void ExplicitDepartureNeedsLastTabAndNeverImpliesConsent()
    {
        var now = State.Now;
        s.Sessions["session"] = marie;
        s.Arrive(a, "m", "session", Guid.NewGuid(), "one", now);
        s.Arrive(a, "m", "session", Guid.NewGuid(), "two", now);
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Vote(a, julien, "all", new() { { x, 1 } }, [x]);
        s.Leave(v => v.Connection == "one", now);
        Assert.That(s.Hourglass(s.Marks[x], now), Is.False);
        s.Leave(v => v.Connection == "two", now);
        var member = s.Cycles[a].Members["m"];
        Assert.That(State.Status(member, now), Is.EqualTo(new Presence(false, 30000, false)));
        Assert.That(State.Status(member, now.AddMilliseconds(29999)).RemainingMs, Is.EqualTo(1));
        Assert.That(State.Status(member, now.AddSeconds(30)).Expired, Is.True);
        Assert.That(s.Hourglass(s.Marks[x], now.AddMinutes(1)), Is.True);
        s.Advance();
        Assert.That(s.Jobs, Is.Empty);
        s.Arrive(a, "m", "session", Guid.NewGuid(), "three", now.AddMinutes(1));
        Assert.That(s.Hourglass(s.Marks[x], now.AddMinutes(1)), Is.False);
        Assert.That(s.Cycles[a].Members["m"].Vote, Is.Empty);
    }

    [Test]
    public void LostHeartbeatExpiresFromLastContactAndSkipsApprovedMarks()
    {
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Edit(a, y, 0, "j", julien, "keep", false);
        var member = s.Cycles[a].Members["m"];
        var now = member.Seen;
        Assert.That(State.Status(member, now.AddSeconds(9)).Online, Is.True);
        Assert.That(State.Status(member, now.AddSeconds(15)).RemainingMs, Is.EqualTo(15000));
        Assert.That(s.Hourglass(s.Marks[x], now.AddSeconds(30)), Is.True);
        Assert.That(s.Hourglass(s.Marks[y], now.AddSeconds(30)), Is.False);
        s.Vote(a, marie, "all", new() { { x, 1 } }, [x,y]);
        Assert.That(s.Hourglass(s.Marks[x], now.AddMinutes(1)), Is.False);
        Assert.That(s.Jobs, Is.Empty);
    }

    [Test]
    public void OnlineStatsDeduplicateConnectionsAndCountConfirmedActionsOnce()
    {
        s.Sessions["one"] = marie;
        s.Sessions["two"] = marie;
        s.Sessions["expired"] = paul with { Until = State.Now.AddMinutes(-1) };
        s.Edit(a, x, 0, "j", marie, "reject", false);
        s.Edit(b, y, 0, "j", marie, "reject", false);
        string[] devices = ["one", "two", "expired", "gone"];
        var online = s.OnlineUsers(julien, devices, [a], State.Now);
        Assert.That(online, Has.Length.EqualTo(2));
        Assert.That(online[0].Me, Is.True);
        Assert.That(online[1], Is.EqualTo(new OnlineStats("Marie", false, 1, 0)));
        var revision = s.Marks[x].Rev;
        s.Marks[x] = s.Marks[x] with { Result = "uncertain" };
        s.PendingChecks[x] = a;
        s.Resolve(x, revision + 1);
        Assert.That(s.OnlineUsers(julien, devices, [a], State.Now)[1].Confirmed, Is.Zero);
        s.Resolve(x, revision);
        s.Resolve(x, revision);
        Assert.That(s.OnlineUsers(julien, devices, [a], State.Now)[1], Is.EqualTo(new OnlineStats("Marie", false, 0, 1)));
        Assert.That(s.OnlineUsers(julien, devices, [b], State.Now)[1].Confirmed, Is.Zero);
    }
}
