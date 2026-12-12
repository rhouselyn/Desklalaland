// Compile with the host sources and /main:WallpaperControlsTest; use an isolated profile.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

static class WallpaperControlsTest
{
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
    static HostContext context;
    static object Field(string name) { return typeof(HostContext).GetField(name, Private).GetValue(context); }
    static void Call(string name, params object[] args) { typeof(HostContext).GetMethod(name, Private).Invoke(context, args); }
    static void Check(bool passed, string message) { if (!passed) throw new Exception(message); }
    static void Wait(Func<bool> condition, string message)
    {
        var time = Stopwatch.StartNew();
        while (!condition() && time.ElapsedMilliseconds < 12000) { Application.DoEvents(); Thread.Sleep(20); }
        Check(condition(), message);
    }
    static WallpaperForm Form { get { return (WallpaperForm)Field("form"); } }

    [STAThread] static int Main(string[] args)
    {
        try
        {
            Check(InstallProfile.Isolated, "An isolated profile is required");
            foreach (string language in new[] { "en", "zh-CN" })
            {
                var strings = (Dictionary<string, object>)Json.Parse(File.ReadAllText(Path.Combine(args[0], "i18n/" + language + ".json")));
                var ui = (Dictionary<string, object>)strings["ui"];
                var host = (Dictionary<string, object>)strings["host"];
                foreach (string key in new[] { "wallpaperEnabled", "wallpaperReload", "badgeSelected" }) Check(ui.ContainsKey(key), language + " UI translation: " + key);
                foreach (string key in new[] { "trayEnableWallpaper", "trayDisableWallpaper" }) Check(host.ContainsKey(key), language + " tray translation: " + key);
            }
            Directory.CreateDirectory(Log.DataDir);
            File.WriteAllText(Path.Combine(Log.DataDir, "welcome.shown"), "test");
            File.WriteAllText(Path.Combine(Log.DataDir, "settings.json"), "{\"theme\":\"meadow\",\"pet\":{\"engine\":47,\"enabled\":0},\"trail\":{\"enabled\":0}}");
            Application.EnableVisualStyles();
            Native.SetProcessDpiAwarenessContext(new IntPtr(-4));
            context = new HostContext(args[0], false);
            Wait(() => Form != null && Form.LastIcons != "", "Initial wallpaper did not start");
            Check(Settings.WallpaperEnabled, "Old settings must enable wallpaper by default");
            var first = Form;
            Call("SetWallpaperEnabled", false);
            Check(Form == null && first.IsDisposed && !Settings.WallpaperEnabled, "Disable must release wallpaper");
            Settings.Save();
            Settings.WallpaperEnabled = true; Settings.Load();
            Check(!Settings.WallpaperEnabled, "Disabled preference must survive restart");
            Call("StartForm"); Call("Watch");
            Check(Form == null, "Disabled wallpaper must not restart");
            Call("ReloadWallpaper");
            Wait(() => Form != null && Form.LastIcons != "", "Reload must restore disabled wallpaper");
            Check(Settings.WallpaperEnabled, "Reload must enable wallpaper");
            var lost = Form;
            // Reproduce a shutdown whose HandleDestroyed notification never reaches the host.
            lost.HandleDestroyed -= (EventHandler)Delegate.CreateDelegate(typeof(EventHandler), context, typeof(HostContext).GetMethod("OnFormGone", Private));
            lost.Shutdown();
            Check(!lost.IsRunning && ReferenceEquals(Form, lost), "Lost notification fixture must leave a stale host reference");
            Call("Watch");
            Wait(() => Form != null && !ReferenceEquals(Form, lost) && Form.LastIcons != "", "Watch must rebuild a missing wallpaper");
            Check(lost.IsDisposed, "Recovery must release the stale form");
            Call("SetWallpaperEnabled", false);
            Call("SetWallpaperEnabled", true);
            Call("SetWallpaperEnabled", true);
            var current = Form;
            Check(current != null && current.IsRunning, "Enable must restore wallpaper");
            Call("SetWallpaperEnabled", true);
            Check(ReferenceEquals(current, Form), "Repeated enable must not duplicate wallpaper");
            var tray = (NotifyIcon)Field("tray");
            Check(tray.ContextMenu == null && tray.ContextMenuStrip != null, "Tray must use a ToolStrip menu");
            typeof(NotifyIcon).GetMethod("OnMouseUp", Private).Invoke(tray, new object[] { new MouseEventArgs(MouseButtons.Left, 1, 0, 0, 0) });
            Check(Field("settingsWin") != null, "A single left click must open settings");
            context.OnSettingsMessage("{\"t\":\"wallpaperEnabled\",\"v\":\"false\"}");
            Check(Settings.WallpaperEnabled, "Reject non-boolean switch messages");
            context.OnSettingsMessage("{\"t\":\"wallpaperEnabled\",\"v\":false}");
            Check(!Settings.WallpaperEnabled && Form == null, "Settings switch must disable wallpaper");
            context.OnSettingsMessage("{\"t\":\"reloadWallpaper\"}");
            Check(Settings.WallpaperEnabled && Form != null, "Settings reload must restore wallpaper");
            var failed = Form;
            typeof(WallpaperForm).GetProperty("Fatal").GetSetMethod(true).Invoke(failed, new object[] { true });
            Call("OnFormGone", failed, EventArgs.Empty);
            Check(!Settings.WallpaperEnabled && Form == null && Field("settingsWin") != null && tray.Visible, "Fatal failure must keep settings and tray available for retry");
            Call("Watch");
            Call("ReloadWallpaper");
            Check(Settings.WallpaperEnabled && Form != null, "Fatal failure must remain recoverable");
            Console.WriteLine("PASS: enable/disable, persistence, reload recovery, missed destroy notification, no duplicate windows, failure retry, tray menu, single-click settings, message validation and both languages");
            return 0;
        }
        catch (Exception error) { Console.WriteLine("FAIL: " + error); return 1; }
        finally { if (context != null) Call("Exit"); }
    }
}
