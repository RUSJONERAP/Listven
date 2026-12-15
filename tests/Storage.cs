using Listven;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.Data.Sqlite;
var dir = Directory.CreateTempSubdirectory("Listven-Tests-");
try
{
    JsonElement J(object? o) => JsonSerializer.SerializeToElement(o);
    void Check(bool b) { if (!b) throw new Exception("Assertion failed"); }
    var id = Guid.NewGuid().ToString();
    var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    object Note(string key, string rev, string parent, string title, long deleted = 0) => new
    {
        m = new { id = key, rev, title, tags = new[] { "заметки" }, files = "Москва.pdf", updated = now, deleted },
        baseRev = parent,
        doc = new { type = "doc", content = new[] { new { type = "paragraph", text = title } } },
        body = title,
        checkpoint = true
    };
    using (var s = new Store(dir.FullName))
    {
        void Save(params object[] data) => s.Call("save", J(data));
        List<string> Query(string q) => (List<string>)s.Call("search", J(q))!;
        Save(Note(id, "a", "", "Молоко 🥛"));
        Check(Query("МОЛО").Single() == id && Query("#Заметки").Count == 1 && Query("москва").Count == 1);
        Save(Note(id, "b", "a", "Кофе"));
        try { Save(Note(id, "c", "b", "Лимон"), Note(id, "d", "a", "Сахар")); throw new Exception("Stale write accepted"); } catch (Exception e) when (e.Message.Contains("Conflict")) { }
        Check(Query("Кофе").Single() == id && Query("Лимон").Count == 0);
        Check(((List<string>)s.Call("history", J(id))!).Count == 1);
        var before=s.Get("folders");
        try {
            s.Call("retag",J(new{batch=new[]{Note(id,"bad","b","Старый тег"),Note(id,"stale","a","Другой")},folders=new[]{"partial"}}));
            throw new Exception("Partial tag rename accepted");
        } catch(Exception e) when(e.Message.Contains("Conflict")) {}
        Check(s.Get("folders")==before && Query("Кофе").Count==1 && Query("Старый").Count==0);
        s.Call("retag",J(new{batch=new[]{Note(id,"renamed","b","Кофе")},folders=new[]{"complete"}}));
        Check(s.Get("folders")=="[\"complete\"]");
        var hash = (string)s.Call("put", J("YWJj"))!;
        Check(hash == (string)s.Call("put", J("YWJj"))!);
        s.Set("folders", "[]"); s.Backup();
        var copy = Directory.GetFiles(s.Folder).Single();
        Save(Note(id, "e", "renamed", "Удалено", now - 31L * 86400000)); s.Clean();
        Check(s.Call("get", J(id)) == null);
        s.Restore(copy);
        Check(Query("коф").Single() == id && s.Blob(hash).SequenceEqual("abc"u8.ToArray()));
        Check(s.Get("folders") == "[]" && Directory.GetFiles(Path.Combine(dir.FullName, "Recovery")).Length == 1);
        var bad = Path.Combine(dir.FullName, "bad.db"); File.WriteAllText(bad, "not-a-database");
        try { s.Restore(bad); throw new Exception("Corrupt db accepted"); } catch (SqliteException) { }
        Check(Query("Кофе").Count == 1);
        var batch = Enumerable.Range(1, 5000).Select(i => Note(Guid.NewGuid().ToString(), "r", "", "Библиотека " + i)).ToArray();
        var sw = Stopwatch.StartNew(); Save(batch); Console.WriteLine($"5000 inserts {sw.ElapsedMilliseconds} ms");
        var times = new List<double>();
        for (var i = 0; i < 50; i++) { sw.Restart(); Check(Query("БИБЛИОТЕКА 456").Count == 11); times.Add(sw.Elapsed.TotalMilliseconds); }
        Console.WriteLine($"FTS 5001 rows p50 {times.Order().ElementAt(25):F3} ms, p95 {times.Order().ElementAt(47):F3} ms");
        sw.Restart(); var init = J(s.Call("init", J(null))); Check(init.GetProperty("notes").GetArrayLength() == 5001);
        Console.WriteLine($"init+serialize {sw.ElapsedMilliseconds} ms");
    }
    using (var s = new Store(dir.FullName)) { Check(s.Call("get", J(id)) != null); }
    Console.WriteLine("PASS storage");
}
finally { dir.Delete(true); }
