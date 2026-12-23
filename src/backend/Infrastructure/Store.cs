using Npgsql;
using System.Text.Json;
using Serilog;
class Store(NpgsqlDataSource db)
{
    public async Task Init()
    {
        await using var cmd = db.CreateCommand(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Infrastructure/001.sql")));
        await cmd.ExecuteNonQueryAsync();
    }
    public async Task<State> Read()
    {
        await using var cmd = db.CreateCommand("select data::text from household");
        return JsonSerializer.Deserialize<State>((string)(await cmd.ExecuteScalarAsync())!)!;
    }
    public async Task<T> Change<T>(Func<State, T> run, string op = "", string detail = "")
    {
        await using var c = await db.OpenConnectionAsync();
        await using var tx = await c.BeginTransactionAsync();
        await using var cmd = new NpgsqlCommand("select data::text from household for update", c, tx);
        var s = JsonSerializer.Deserialize<State>((string)(await cmd.ExecuteScalarAsync())!)!;
        var result = run(s);
        s.Clean();
        cmd.CommandText = "update household set data=$1::jsonb";
        cmd.Parameters.AddWithValue(JsonSerializer.Serialize(s));
        await cmd.ExecuteNonQueryAsync();
        if (op != "")
        {
            cmd.Parameters.Clear();
            cmd.CommandText = "with logged as (insert into journal(operation,detail) values ($1,$2)) delete from journal where at < now()-$3 * interval '1 day'";
            cmd.Parameters.AddWithValue(op);
            cmd.Parameters.AddWithValue(Environment.GetEnvironmentVariable("AUDIT_LEVEL") switch { "full" => detail, "standard" => detail.Split('|')[0], _ => "" });
            cmd.Parameters.AddWithValue(int.TryParse(Environment.GetEnvironmentVariable("RETENTION_DAYS"), out var days) ? days : 30);
            await cmd.ExecuteNonQueryAsync();
        }
        await tx.CommitAsync();
        if (op != "") Log.Information("Committed {Operation} {Correlation}", op, System.Diagnostics.Activity.Current?.Id);
        return result;
    }
}
