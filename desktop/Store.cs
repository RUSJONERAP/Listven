using Microsoft.Data.Sqlite;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
namespace Listven;

static class Json
{
    public static string S(this JsonElement j, string k) => j.GetProperty(k).GetString()!;
    public static int Num(this JsonElement j, string k, int def) => j.ValueKind == JsonValueKind.Object && j.TryGetProperty(k, out var v) && v.TryGetInt32(out int n) ? Math.Clamp(n, 1, 3650) : def;
}
sealed class Store : IDisposable
{
    readonly SqliteConnection db;
    public readonly string root;
    const long Day = 86400000;
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    static SqliteConnection Connect(string file, bool read = false)
    {
        var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = file, Pooling = false, Mode = read ? SqliteOpenMode.ReadOnly : SqliteOpenMode.ReadWriteCreate }.ToString()); c.Open(); return c;
    }
    public Store(string dir)
    {
        root = dir; Directory.CreateDirectory(dir); db = Connect(Path.Combine(root, "Listven.db"));
        if (Convert.ToInt32(One("pragma user_version")) > 1) throw new Exception("Newer database format");
        Run("""
 pragma journal_mode=WAL;
 pragma synchronous=FULL;
 pragma foreign_keys=ON;
 pragma trusted_schema=OFF;
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY,rev TEXT,meta TEXT,doc TEXT,body TEXT,stamp INTEGER);
 CREATE TABLE IF NOT EXISTS history(id TEXT REFERENCES notes(id) ON DELETE CASCADE,at INTEGER,doc TEXT,body TEXT);
 CREATE INDEX IF NOT EXISTS versions ON history(id,at);
 CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED,title,body,tags,files, tokenize='unicode61');
 CREATE TABLE IF NOT EXISTS blobs(hash TEXT PRIMARY KEY,data BLOB,at INTEGER);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
 PRAGMA user_version=1;
 COMMIT;
 """); Clean();
    }
    SqliteCommand Cmd(string sql, params object[] args)
    {
        var c = db.CreateCommand(); c.CommandText = sql; for (int i = 0; i < args.Length; i++) c.Parameters.AddWithValue("$" + i, args[i]); return c;
    }
    void Run(string sql, params object[] args) { using var c = Cmd(sql, args); c.ExecuteNonQuery(); }
    object? One(string sql, params object[] args) { using var c = Cmd(sql, args); return c.ExecuteScalar(); }
    List<string> Rows(string sql, params object[] args) { using var c = Cmd(sql, args); using var r = c.ExecuteReader(); List<string> list = []; while (r.Read()) list.Add(r.GetString(0)); return list; }
    public string Get(string key) => One("select value from settings where key=$0", key) as string ?? "{}";
    public JsonElement Pref => JsonSerializer.Deserialize<JsonElement>(Get("prefs"));
    public void Set(string k, string v) => Run("insert or replace into settings values($0,$1)", k, v);
    void Atomic(Action f) { Run("BEGIN IMMEDIATE"); try { f(); Run("COMMIT"); } catch { Run("ROLLBACK"); throw; } }
    void Remove(string id) { Run("delete from search where id=$0", id); Run("delete from notes where id=$0", id); }
    public List<string> Clean()
    {
        List<string> expired = [];
        var days = Pref.Num("days", 30);
        Atomic(() =>
        {
            expired = Rows("select id from notes where json_extract(meta,'$.deleted') between 1 and $0", Now - 30 * Day);
            foreach (var id in expired) Remove(id);
            Run("delete from history where at<$0", Now - days * Day);
            Run("delete from blobs where at<$0 and not exists(select 1 from notes where instr(doc,hash)) and not exists(select 1 from history where instr(doc,hash))", Now - Day);
        });
        return expired;
    }
    void Save(JsonElement j)
    {
        var m = j.GetProperty("m"); var id = Guid.Parse(m.S("id")).ToString(); var rev = m.S("rev");
        var old = One("select rev from notes where id=$0", id) as string ?? "";
        if (old == rev) return;
        if (old != j.S("baseRev")) throw new Exception("Conflict / Конфликт версий");
        var doc = j.GetProperty("doc").GetRawText();
        long stamp = Convert.ToInt64(One("select stamp from notes where id=$0", id));
        if (old != "" && (Now - stamp > 60000 || j.TryGetProperty("checkpoint", out var force) && force.GetBoolean()))
        {
            Run("insert into history select id,json_extract(meta,'$.updated'),doc,body from notes where id=$0 and doc<>$1", id, doc);
            Run("delete from history where rowid in(select rowid from history where id=$0 order by at desc limit -1 offset 100)", id);
            stamp = Now;
        }
        Run("insert into notes values($0,$1,$2,$3,$4,$5) on conflict(id) do update set rev=excluded.rev,meta=excluded.meta,doc=excluded.doc,body=excluded.body,stamp=excluded.stamp", id, rev, m.GetRawText(), doc, j.S("body"), stamp);
        Run("delete from search where id=$0", id);
        Run("insert into search values($0,$1,$2,$3,$4)", id, m.S("title"), j.S("body"), string.Join(" ", m.GetProperty("tags").EnumerateArray().Select(t => t.GetString())), m.S("files"));
    }
    public byte[] Blob(string hash) => One("select data from blobs where hash=$0", hash) as byte[] ?? throw new Exception("Missing attachment");
    static void Validate(SqliteConnection c)
    {
        // Never accept executable schema objects from a backup.
        using var schema = c.CreateCommand(); schema.CommandText = "pragma trusted_schema=OFF"; schema.ExecuteNonQuery();
        schema.CommandText = "select count(*) from sqlite_master where type in ('trigger','view')";
        if (Convert.ToInt32(schema.ExecuteScalar()) != 0) throw new InvalidDataException("Unexpected database schema");
        using var cmd = c.CreateCommand(); cmd.CommandText = "pragma integrity_check";
        if ((string?)cmd.ExecuteScalar() != "ok") throw new InvalidDataException();
        cmd.CommandText = "pragma user_version"; if (Convert.ToInt32(cmd.ExecuteScalar()) != 1) throw new InvalidDataException();
        cmd.CommandText = "select count(*) from sqlite_master where type='table' and name in ('notes','history','blobs','search','settings')";
        if (Convert.ToInt32(cmd.ExecuteScalar()) != 5) throw new InvalidDataException();
        cmd.CommandText = "select count(*) from notes where not json_valid(doc) or not json_valid(meta) or json_extract(meta,'$.id')<>id or json_extract(meta,'$.rev')<>rev or json_extract(meta,'$.v')>1";
        if (Convert.ToInt32(cmd.ExecuteScalar()) != 0) throw new InvalidDataException("Incompatible note data");
        cmd.CommandText = "select hash,data from blobs"; using var reader = cmd.ExecuteReader(); while (reader.Read()) if (Convert.ToHexString(SHA256.HashData((byte[])reader[1])) != reader.GetString(0)) throw new InvalidDataException("SHA256");
    }
    public string Folder => Get("dir") == "{}" ? Path.Combine(root, "Backups") : Get("dir");
    public long Last => long.TryParse(Get("last"), out var n) ? n : 0;
    public void Backup(bool safety = false)
    {
        var dir = safety ? Path.Combine(root, "Recovery") : Folder; Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, $"Listven-{DateTime.UtcNow:yyyyMMdd-HHmmss-fff}-{Guid.NewGuid():N}.db");
        using (var copy = Connect(path + ".part")) { db.BackupDatabase(copy); Validate(copy); }
        File.Move(path + ".part", path);
        if (safety) return;
        Set("last", Now.ToString());
        foreach (var file in Directory.GetFiles(dir, "Listven-*.db").Where(x => Regex.IsMatch(Path.GetFileName(x), @"^Listven-\d{8}-\d{6}-\d{3}-[a-f0-9]{32}\.db$")).OrderDescending().Skip(Pref.Num("keep", 7))) File.Delete(file);
    }
    public void Restore(string path)
    {
        using var copy = Connect(path, true); Validate(copy); Backup(true);
        // Window, autorun and destination are local to this machine.
        var dir = Folder; var pref = Get("prefs"); var bounds = Get("window");
        copy.BackupDatabase(db); Set("dir", dir); Set("prefs", pref); Set("window", bounds); Set("last", "0"); Clean();
    }
    public object? Call(string op, JsonElement p)
    {
        switch (op)
        {
            case "init": return new { notes = Rows("select meta from notes"), prefs = Pref, folders = Get("folders"), root, dir = Folder, last = Last };
            case "get": return One("select doc from notes where id=$0", p.GetString()!);
            case "history": return Rows("select json_object('at',at,'doc',json(doc),'body',body) from history where id=$0 order by at desc,rowid desc", p.GetString()!);
            case "prefs": case "folders": Set(op, p.GetRawText()); break;
            case "retag":
                Atomic(() =>
                {
                    foreach (var j in p.GetProperty("batch").EnumerateArray()) Save(j);
                    Set("folders", p.GetProperty("folders").GetRawText());
                });
                break;
            case "save": Atomic(() => { foreach (var j in p.EnumerateArray()) Save(j); }); break;
            case "purge": Atomic(() => { foreach (var m in p.EnumerateArray()) if (One("select rev from notes where id=$0 and json_extract(meta,'$.deleted')>0", m.S("id")) as string == m.S("rev")) Remove(m.S("id")); else throw new Exception("Conflict"); }); break;
            case "search":
                var terms = Regex.Matches(p.GetString()!, @"[\p{L}\p{M}\p{N}]+").Take(32).Select(x => "\"" + x.Value + "\"*").ToArray();
                return terms.Length == 0 ? new List<string>() : Rows("select id from search where search match $0 order by bm25(search,0,8,1,5,3)", string.Join(" ", terms));
            case "put": var bytes = Convert.FromBase64String(p.GetString()!); var hash = Convert.ToHexString(SHA256.HashData(bytes)); Run("insert or ignore into blobs values($0,$1,$2)", hash, bytes, Now); return hash;
            case "blob": return Blob(p.GetString()!);
            case "backup": Backup(); return Last;
            default: throw new InvalidOperationException(op);
        }
        return null;
    }
    public void Dispose() => db.Dispose();
}
