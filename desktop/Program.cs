using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using System.Runtime.InteropServices;
using System.Text.Json;
namespace Listven;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var testing = args.Contains("--test");
        using var mutex = new Mutex(true, testing ? "Listven.Tests" : "Listven.Windows", out bool first);
        using var wake = new EventWaitHandle(false, EventResetMode.AutoReset, testing ? "Listven.Tests.Wake" : "Listven.Windows.Wake");
        if (!first) { wake.Set(); return; }
        try
        {
            using var db = new Store(testing ? Path.Combine(Path.GetTempPath(), "Listven-E2E", Guid.TryParse(args.Last(), out var profile) ? profile.ToString() : "default") : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Listven"));
            using var main = new Shell(db, testing);
            var registration = ThreadPool.RegisterWaitForSingleObject(wake, (_, _) => { if (main.IsHandleCreated && !main.IsDisposed) main.BeginInvoke(main.Reveal); }, null, Timeout.Infinite, false);
            try { Application.Run(main); } finally { registration.Unregister(null); }
        }
        catch (Exception e) { MessageBox.Show(e.Message, "Listven", MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }
}
sealed partial class Shell : Form
{
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    static void ThemeTitle(Form form, JsonElement prefs)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041)) return;
        var theme = prefs.TryGetProperty("theme", out var value) ? value.GetString() : "auto";
        int dark = (theme == "dark" || (theme == "auto" && Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is 0)) ? 1 : 0;
        DwmSetWindowAttribute(form.Handle, 20, ref dark, sizeof(int));
    }
    readonly Store store;
    readonly bool test;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly NotifyIcon tray = new() { Text = "Listven" };
    readonly System.Windows.Forms.Timer timer = new() { Interval = 3600000 };
    readonly SemaphoreSlim queue = new(1);
    Form? quick;
    bool exit, ready, pending, allowClose, closingBoth;
    string hot = "";
    JsonElement lastPrefs = JsonSerializer.Deserialize<JsonElement>("{}");
    const string Origin = "https://listven.invalid/index.html";
    static bool Flag(JsonElement p, string k) => p.TryGetProperty(k, out var el) && el.ValueKind == JsonValueKind.True;
    public Shell(Store s, bool testing)
    {
        store = s; test = testing;
        Text = "Listven"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); MinimumSize = new(660, 440); Size = new(1190, 780); StartPosition = FormStartPosition.CenterScreen;
        if (store.Get("window") != "{}")
        {
            var b = JsonSerializer.Deserialize<int[]>(store.Get("window"))!;
            Rectangle r = new(b[0], b[1], b[2], b[3]);
            if (Screen.AllScreens.Any(x => x.WorkingArea.Contains(new Point(r.X + 60, r.Y + 10)))) { StartPosition = FormStartPosition.Manual; Bounds = r; if (b[4] > 0) WindowState = FormWindowState.Maximized; }
        }
        var area = Screen.FromRectangle(Bounds).WorkingArea;
        if (Width > area.Width || Height > area.Height) Size = new(Math.Min(area.Width, Width), Math.Min(area.Height, Height));
        Controls.Add(web); tray.Icon = Icon; tray.DoubleClick += (_, _) => Reveal();
        Shown += async (_, _) =>
        {
            try { await Init(web, false); timer.Start(); Configure(store.Pref, true); }
            catch (Exception e) { MessageBox.Show(e.Message, "Listven"); }
        };
        timer.Tick += async (_, _) => await Maintenance();
        FormClosing += (_, e) =>
        {
            if (allowClose || !ready) return;
            e.Cancel = true;
            if (quick != null) { closingBoth = true; quick.Close(); return; }
            if (pending) return;
            pending = true; Send(web, new { eventName = "flush" });
        };
        FormClosed += (_, _) => { timer.Stop(); tray.Dispose(); UnregisterHotKey(Handle, 1); };
    }
    public void Reveal() { Show(); if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); }
    static void Send(WebView2 w, object o) { if (!w.IsDisposed) w.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(o)); }
    async Task Maintenance()
    {
        if (quick != null || !await queue.WaitAsync(0)) return;
        try
        {
            var result = await Task.Run(() =>
            {
                var expired = store.Clean();
                if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - store.Last >= store.Pref.Num("hours", 24) * 3600000L)
                    store.Backup();
                return new { eventName = "maintenance", expired, last = store.Last };
            });
            Send(web, result);
        }
        catch (Exception e) { Send(web, new { eventName = "error", message = e.Message }); }
        finally { queue.Release(); }
    }
    void Configure(JsonElement pref, bool starting = false)
    {
        lastPrefs = pref;
        ThemeTitle(this, pref);
        var key = pref.TryGetProperty("hot", out var k) ? k.GetString()! : "N";
        var en = pref.TryGetProperty("lang", out var lang) && lang.GetString() == "en";
        tray.Visible = Flag(pref, "tray"); tray.ContextMenuStrip?.Dispose(); tray.ContextMenuStrip = new();
        tray.ContextMenuStrip.Items.Add("Listven", null, (_, _) => Reveal());
        tray.ContextMenuStrip.Items.Add(en ? "Quick Note" : "Быстрая заметка", null, (_, _) => Quick());
        tray.ContextMenuStrip.Items.Add(en ? "Quit" : "Выйти", null, (_, _) => { exit = true; Close(); });
        if (!test && key != hot && (hot != "" || key != (store.Pref.TryGetProperty("hot", out var oldKey) ? oldKey.GetString() : "N") || starting))
        {
            if (hot != "") UnregisterHotKey(Handle, 1);
            if (key.Length != 1 || key[0] < 'A' || key[0] > 'Z' || !RegisterHotKey(Handle, 1, 0x4006, key[0]))
            {
                if (hot != "") RegisterHotKey(Handle, 1, 0x4006, hot[0]);
                throw new Exception(en ? "Shortcut unavailable" : "Сочетание клавиш занято");
            }
            hot = key;
        }
    }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x312) Quick(); base.WndProc(ref m); }
    async void Quick()
    {
        if (quick != null) { if (quick.WindowState == FormWindowState.Minimized) quick.WindowState = FormWindowState.Normal; quick.Activate(); return; }
        var view = new WebView2 { Dock = DockStyle.Fill };
        quick = new Form { Text = "Listven", Icon = Icon, TopMost = true, Size = new(470, 350), MinimumSize = new(360, 260), StartPosition = FormStartPosition.CenterScreen };
        quick.Controls.Add(view); quick.FormClosed += (_, _) => { quick = null; if (closingBoth) BeginInvoke(Close); };
        quick.FormClosing += (_, e) => { if (view.Tag is true) { e.Cancel = true; Send(view, new { eventName = "flush" }); } };
        quick.Show();
        ThemeTitle(quick, lastPrefs);
        try { await Init(view, true); } catch (Exception e) { MessageBox.Show(e.Message); quick?.Close(); }
    }
    async Task Init(WebView2 w, bool small)
    {
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(store.root, "WebView"));
        await w.EnsureCoreWebView2Async(env); var core = w.CoreWebView2;
        core.Settings.AreDevToolsEnabled = test; core.Settings.AreDefaultContextMenusEnabled = false; core.Settings.AreBrowserAcceleratorKeysEnabled = false; core.Settings.AreHostObjectsAllowed = false;
        core.SetVirtualHostNameToFolderMapping("listven.invalid", Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.DenyCors);
        core.NavigationStarting += (_, e) => e.Cancel = e.Uri != Origin && e.Uri != Origin + "?quick";
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
            {
                pending = false; if (small) w.Tag = false; else ready = false; MessageBox.Show("Ошибка WebView2. Перезапустите Listven для восстановления черновиков. / Restart Listven to recover drafts.", "Listven");
            }
        };
        core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        core.WebMessageReceived += async (_, e) =>
        {
            if (!e.Source.StartsWith(Origin, StringComparison.Ordinal)) return;
            var j = JsonSerializer.Deserialize<JsonElement>(e.WebMessageAsJson);
            var id = j.GetProperty("id").GetInt32();
            await queue.WaitAsync();
            try { var result = await HandleRequest(w, small, j.S("op"), j.GetProperty("p")); Send(w, new { id, result }); }
            catch (Exception err) { pending = false; Send(w, new { id, error = err.Message }); }
            finally { queue.Release(); }
        };
        core.Navigate(Origin + (small ? "?quick" : ""));
    }
}
