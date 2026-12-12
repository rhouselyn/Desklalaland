using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class WallpaperRecoveryTest
{
    delegate bool EnumProc(IntPtr window, IntPtr unused);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr unused);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr unused);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr window, ref Point point);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);

    static IntPtr FindWallpaper(int process)
    {
        IntPtr best = IntPtr.Zero;
        long largest = 0;
        EnumProc scan = delegate(IntPtr window, IntPtr unused) {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner != (uint)process || GetParent(window) == IntPtr.Zero) return true;
            var name = new StringBuilder(64);
            GetClassName(window, name, name.Capacity);
            if (!name.ToString().StartsWith("WindowsForms10.Window.8")) return true;
            Rect rect;
            GetWindowRect(window, out rect);
            long area = (long)(rect.Right - rect.Left) * (rect.Bottom - rect.Top);
            if (area > largest) { largest = area; best = window; }
            return true;
        };
        EnumWindows(delegate(IntPtr window, IntPtr unused) { EnumChildWindows(window, scan, IntPtr.Zero); return true; }, IntPtr.Zero);
        return best;
    }

    static IntPtr FindWebView(IntPtr wallpaper)
    {
        IntPtr best = IntPtr.Zero;
        long largest = 0;
        EnumChildWindows(wallpaper, delegate(IntPtr window, IntPtr unused) {
            var name = new StringBuilder(64);
            GetClassName(window, name, name.Capacity);
            if (name.ToString() != "Chrome_WidgetWin_0") return true;
            Rect rect;
            GetWindowRect(window, out rect);
            long area = (long)(rect.Right - rect.Left) * (rect.Bottom - rect.Top);
            if (area > largest) { largest = area; best = window; }
            return true;
        }, IntPtr.Zero);
        return best;
    }

    static string Size(Rect rect) { return (rect.Right - rect.Left) + "x" + (rect.Bottom - rect.Top); }

    static int Main(string[] args)
    {
        try
        {
            SetProcessDPIAware();
            int process = int.Parse(args[0]);
            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            int width = bounds.Width, height = bounds.Height;
            IntPtr wallpaper = FindWallpaper(process);
            if (wallpaper == IntPtr.Zero) throw new Exception("Wallpaper window not found");
            IntPtr parent = GetParent(wallpaper);
            var point = new Point { X = bounds.Left, Y = bounds.Top };
            ScreenToClient(parent, ref point);
            SetWindowPos(wallpaper, IntPtr.Zero, point.X, point.Y, width, height / 2, 0x14);
            Thread.Sleep(1600);
            Rect after;
            GetWindowRect(wallpaper, out after);
            bool recovered = after.Left == bounds.Left && after.Top == bounds.Top && after.Right == bounds.Right && after.Bottom == bounds.Bottom;
            if (!recovered) SetWindowPos(wallpaper, IntPtr.Zero, point.X, point.Y, width, height, 0x14);
            if (!recovered) throw new Exception("Half-height wallpaper stayed at " + Size(after) + ", expected " + width + "x" + height);
            IntPtr webView = FindWebView(wallpaper);
            Rect content;
            if (webView == IntPtr.Zero || !GetWindowRect(webView, out content) || Size(content) != Size(after))
                throw new Exception("WebView did not follow the recovered wallpaper size");
            Console.WriteLine("PASS: wallpaper and WebView recovered from half height to " + Size(after));
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine("FAIL: " + error.Message);
            return 1;
        }
    }
}
