using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
namespace Listven;

sealed partial class Shell
{
    // Test profiles use an isolated destination and never launch associated applications.
    string? PickDirectory(string purpose)
    {
        if (test) return Directory.CreateDirectory(Path.Combine(store.root, purpose)).FullName;
        using var picker = new FolderBrowserDialog { InitialDirectory = purpose == "Snapshots" ? store.Folder : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) };
        return picker.ShowDialog(this) == DialogResult.OK ? picker.SelectedPath : null;
    }
    string? PickBackup()
    {
        if (test) return Directory.GetFiles(store.Folder, "Listven-*.db").OrderDescending().FirstOrDefault();
        using var picker = new OpenFileDialog { Filter = "Listven|*.db", InitialDirectory = store.Folder };
        return picker.ShowDialog(this) == DialogResult.OK ? picker.FileName : null;
    }
    string? PickCopy(WebView2 view, string name)
    {
        if (test) return Path.Combine(PickDirectory("Copies")!, name);
        using var picker = new SaveFileDialog { FileName = name };
        return picker.ShowDialog(view.FindForm()) == DialogResult.OK ? picker.FileName : null;
    }
    async Task<object?> HandleRequest(WebView2 w, bool small, string op, JsonElement p)
    {
        switch (op)
        {
            case "testClose" when test: BeginInvoke(Close); break;
            case "ready": w.Focus(); if (small) w.Tag = true; else { ready = true; BeginInvoke(async () => { await Task.Delay(2500); if (!IsDisposed) await Maintenance(); }); } break;
            case "cancel": pending = false; closingBoth = false; exit = false; break;
            case "close":
                if (small) { w.Tag = false; quick?.Close(); Send(web, new { eventName = "refresh", open = p.GetString() }); if (p.GetString() != "") Reveal(); break; }
                pending = false; closingBoth = false;
                var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                store.Set("window", JsonSerializer.Serialize(new[] { b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized ? 1 : 0 }));
                if (!exit && tray.Visible) Hide(); else { allowClose = true; Close(); }
                break;
            case "quick": Quick(); break;
            case "prefs":
                Configure(p);
                if (!test && Flag(p, "startup") != Flag(store.Pref, "startup"))
                {
                    var shortcutPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Listven.lnk");
                    if (Flag(p, "startup"))
                    {
                        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
                        dynamic shortcut = shell.CreateShortcut(shortcutPath);
                        shortcut.TargetPath = Application.ExecutablePath; shortcut.Save();
                    }
                    else File.Delete(shortcutPath);
                }
                store.Call(op, p); break;
            case "dir":
                var directory = PickDirectory("Snapshots");
                if (directory != null) store.Set("dir", directory);
                return store.Folder;
            case "restore":
                if (quick != null) throw new Exception("Close Quick Note / Закройте быструю заметку");
                var backup = PickBackup();
                if (backup != null) { await Task.Run(() => store.Restore(backup)); return true; }
                break;
            case "link": if (Uri.TryCreate(p.GetString(), UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http") Open(uri.AbsoluteUri); break;
            case "copy":
            case "open":
                var name = Safe(p.S("name")); var data = await Task.Run(() => store.Blob(p.S("hash")));
                if (op == "copy")
                {
                    var targetFile = PickCopy(w, name);
                    if (targetFile != null) await File.WriteAllBytesAsync(targetFile, data);
                }
                else
                {
                    if (!Regex.IsMatch(name, @"\.(png|jpe?g|webp|gif|txt|pdf|docx|xlsx|pptx|mp3|mp4|wav|zip|rtf|csv)$", RegexOptions.IgnoreCase)) throw new Exception("Save a copy first / Сначала сохраните копию");
                    var file = Path.Combine(test ? PickDirectory("Preview")! : Directory.CreateTempSubdirectory("Listven-").FullName, name);
                    await File.WriteAllBytesAsync(file, data); File.WriteAllText(file + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3"); Open(file);
                }
                break;
            case "export":
                var exportDir = PickDirectory("Exports"); if (exportDir != null)
                {
                    var target = Directory.CreateDirectory(Path.Combine(exportDir, "Listven-" + Guid.NewGuid().ToString("N")[..8])).FullName;
                    await Task.Run(() =>
                    {
                        foreach (var item in p.EnumerateArray())
                        {
                            File.WriteAllText(Path.Combine(target, Safe(item.S("name")) + ".md"), item.S("text"));
                            foreach (var f in item.GetProperty("files").EnumerateArray()) File.WriteAllBytes(Path.Combine(target, Safe(f.S("name"))), store.Blob(f.S("hash")));
                        }
                    }); Open(target);
                }
                break;
            default: return await Task.Run(() => store.Call(op, p));
        }
        return null;
    }
    static string Safe(string name)
    {
        if (name.Length == 0 || name is "." or ".." || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name != name.TrimEnd(' ', '.')) throw new InvalidDataException(name);
        return name;
    }
    void Open(string path) { if (!test) Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); }
}
