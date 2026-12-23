// The program the Start menu opens in the Store package. It runs the launcher
// with the Python next to it, out of sight, and says so when it can't start.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

[assembly: AssemblyTitle("Eidolarium")]
[assembly: AssemblyProduct("Eidolarium")]

static class Program
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr owner, string text, string caption, uint type);

    [STAThread]
    static int Main()
    {
        string here = AppDomain.CurrentDomain.BaseDirectory;
        string studio = Path.Combine(here, "studio");
        string log = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".eidolarium", "launcher.log");
        var start = new ProcessStartInfo(Path.Combine(here, "python", "python.exe"),
            "-B launch.py --app --log \"" + log + "\"");
        start.WorkingDirectory = studio;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        int code;
        try
        {
            using (Process launcher = Process.Start(start))
            {
                launcher.WaitForExit();
                code = launcher.ExitCode;
            }
        }
        catch (Exception e)
        {
            MessageBoxW(IntPtr.Zero, "Eidolarium could not start.\n\n" + e.Message, "Eidolarium", 0x10);
            return 1;
        }
        if (code != 0)
            MessageBoxW(IntPtr.Zero, "Eidolarium stopped because of a problem. What happened is in\n" + log, "Eidolarium", 0x10);
        return code;
    }
}
