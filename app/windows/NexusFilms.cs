// Nexus Films : fenêtre Windows. Démarre le moteur local (node), affiche l'interface avec WebView2,
// et ouvre Netflix, Disney+, etc. là où l'utilisateur est déjà connecté.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Nexus Films")]
[assembly: AssemblyProduct("Nexus Films")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Program
{
    public static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
    public static readonly string App = Path.Combine(Home, "app");
    public static readonly string Data = Environment.GetEnvironmentVariable("NEXUS_DATA") ?? Path.Combine(Home, "data");

    [STAThread]
    static void Main()
    {
        // Les bibliothèques sont rangées dans app\windows, pas à côté de l'exe.
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object s, ResolveEventArgs e)
        {
            string p = Path.Combine(App, "windows", new AssemblyName(e.Name).Name + ".dll");
            return File.Exists(p) ? Assembly.LoadFrom(p) : null;
        };
        bool first;
        using (new Mutex(true, "NexusFilms" + (Environment.GetEnvironmentVariable("NEXUS_DATA") == null ? "" : ".Essai"), out first))
        {
            if (!first) { Native.ShowOther(); return; }
            Native.SetProcessDpiAwarenessContext((IntPtr)(-4));
            Native.SetCurrentProcessExplicitAppUserModelID("Nexus.Films");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Run();
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run() { Application.Run(new MainWindow()); }
}

class MainWindow : Form
{
    static readonly Color Back = Color.FromArgb(16, 17, 22); // même couleur que le fond de l'interface
    readonly WebView2 view = new WebView2();
    readonly string boundsFile = Path.Combine(Program.Data, "fenetre.txt");
    Process engine;
    string origin;
    bool wasMaximized, fullScreen, placing, closed;
    Curtain curtain; // le début de l'animation, par-dessus la page qui se prépare
    readonly string intro = IntroMode(); // l'animation du lancement : son, muet ou non
    Rectangle normalBounds;

    public MainWindow()
    {
        Text = "Nexus Films";
        BackColor = intro == "non" ? Back : Color.Black; // l'animation part du noir
        // Le fichier contient toutes les tailles : la barre des tâches prend la bonne, sans flou.
        try { Icon = new Icon(Path.Combine(Program.App, "windows", "icone.ico"), SystemInformation.IconSize); }
        catch (Exception) { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
        MinimumSize = new Size(560, 460);
        AutoScaleMode = AutoScaleMode.Dpi;
        RestoreBounds_();
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        Controls.Add(view);
        if (intro != "non") { curtain = new Curtain(); Controls.Add(curtain); curtain.BringToFront(); }
        Shown += async delegate
        {
            if (curtain != null) curtain.Play();
            string error = null;
            try { await Start(); } catch (Exception e) { if (closed || IsDisposed || Disposing) return; error = e.Message; Log(e.ToString()); } // fermée pendant le démarrage : rien à signaler
            if (error != null) { MessageBox.Show(this, error, "Nexus Films", MessageBoxButtons.OK, MessageBoxIcon.Error); Close(); }
        };
    }

    static void Log(string text) { try { File.AppendAllText(Path.Combine(Program.Data, "erreurs.txt"), DateTime.Now + "  " + text + "\r\n"); } catch (IOException) { } }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1, border = 0x003A3432; // bordure fine gris bleuté (BVR)
        Native.DwmSetWindowAttribute(Handle, 20, ref dark, 4);
        Native.DwmSetWindowAttribute(Handle, 34, ref border, 4);
        Round(true);
        var m = new Native.Margins { Bottom = 1 };
        Native.DwmExtendFrameIntoClientArea(Handle, ref m); // garde l'ombre de Windows
        Native.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27); // applique la fenêtre sans barre de titre
    }

    void Round(bool on) { int corners = on ? 2 : 1; Native.DwmSetWindowAttribute(Handle, 33, ref corners, 4); }

    int Edge { get { return Math.Max(4, 5 * Native.GetDpiForWindow(Handle) / 96); } }

    /// Fenêtre sans barre de titre : l'interface occupe tout, mais Windows garde l'ombre, l'ancrage et les animations.
    protected override void WndProc(ref Message m)
    {
        const int NcCalcSize = 0x83, NcHitTest = 0x84, NcActivate = 0x86, PosChanged = 0x47;
        if (m.Msg == NcCalcSize && m.WParam != IntPtr.Zero)
        {
            if (Native.IsZoomed(Handle))
            {
                // Agrandie, une fenêtre Windows déborde de l'écran de l'épaisseur de son cadre : on compense.
                uint dpi = (uint)Native.GetDpiForWindow(Handle);
                int f = Native.GetSystemMetricsForDpi(32, dpi) + Native.GetSystemMetricsForDpi(92, dpi);
                var r = (Native.Rect)Marshal.PtrToStructure(m.LParam, typeof(Native.Rect));
                r.Left += f; r.Top += f; r.Right -= f; r.Bottom -= f;
                if (Native.TaskbarAutoHides()) r.Bottom -= 2; // laisse passer la souris pour faire remonter la barre des tâches
                Marshal.StructureToPtr(r, m.LParam, false);
            }
            m.Result = IntPtr.Zero;
            return;
        }
        if (m.Msg == NcActivate) m.LParam = (IntPtr)(-1); // Windows ne redessine pas l'ancienne barre
        bool before = placing; // les messages s'imbriquent : seul le premier lève la protection
        if (m.Msg == PosChanged) placing = true;
        try { base.WndProc(ref m); } finally { placing = before; }
        if (m.Msg == NcHitTest && WindowState == FormWindowState.Normal && !fullScreen)
        {
            var p = PointToClient(new Point((short)(m.LParam.ToInt64() & 0xFFFF), (short)((m.LParam.ToInt64() >> 16) & 0xFFFF)));
            int e = Edge, c = e * 3;
            bool l = p.X < e, r = p.X >= ClientSize.Width - e, t = p.Y < e, b = p.Y >= ClientSize.Height - e;
            if (!(l || r || t || b)) return;
            bool nl = p.X < c, nr = p.X >= ClientSize.Width - c, nt = p.Y < c, nb = p.Y >= ClientSize.Height - c;
            m.Result = (IntPtr)(nt && nl ? 13 : nt && nr ? 14 : nb && nl ? 16 : nb && nr ? 17 : l ? 10 : r ? 11 : t ? 12 : 15);
        }
    }

    /// Quand on rétablit la fenêtre, WinForms rajoute l'épaisseur d'une barre de titre qui n'existe plus : on garde la taille donnée par Windows.
    protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified specified)
    {
        if (!placing) base.SetBoundsCore(x, y, width, height, specified);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (!IsHandleCreated || WindowState == FormWindowState.Minimized) return;
        bool flat = fullScreen || WindowState == FormWindowState.Maximized;
        var pad = new Padding(flat ? 0 : Edge); // bande invisible qui sert à redimensionner
        if (Padding != pad) Padding = pad;
        SendState();
    }

    void SendState()
    {
        if (view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsString("etat:" + (WindowState == FormWindowState.Maximized ? "agrandi" : "normal"));
    }

    async Task Start()
    {
        // Le moteur démarre pendant que l'animation joue déjà : la page vient du disque, elle n'a pas besoin de l'attendre.
        int port = FreePort(4810);
        origin = "http://localhost:" + port + "/";
        var engineReady = Task.Run(() => StartEngine(port));
        CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(Program.App, "windows"));
        try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (WebView2RuntimeNotFoundException) { throw new Exception("Il manque le composant « Microsoft Edge WebView2 Runtime ». Il est gratuit sur le site de Microsoft."); }
        var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required");
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data, "affichage"), options);
        await view.EnsureCoreWebView2Async(env);

        var web = view.CoreWebView2;
        web.Settings.AreDevToolsEnabled = false;
        web.Settings.IsStatusBarEnabled = false;
        web.Settings.IsNonClientRegionSupportEnabled = true; // déplacer la fenêtre par la barre du haut
        web.Settings.AreDefaultContextMenusEnabled = false;
        web.Settings.AreBrowserAcceleratorKeysEnabled = false;
        web.Settings.IsPasswordAutosaveEnabled = false;
        web.Settings.IsGeneralAutofillEnabled = false;
        web.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; OpenOutside(e.Uri); };
        web.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e)
        {
            if (!e.Uri.StartsWith(origin, StringComparison.Ordinal)) { e.Cancel = true; OpenOutside(e.Uri); }
        };
        web.ContainsFullScreenElementChanged += delegate { FullScreen(web.ContainsFullScreenElement); };
        web.WebMessageReceived += OnMessage;
        web.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) view.Reload();
        };
        bool shown = false;
        web.NavigationCompleted += delegate { if (!shown) { shown = true; view.Focus(); LiftLater(); } SendState(); };
        string all = origin + "*";
        web.AddWebResourceRequestedFilter(all, CoreWebView2WebResourceContext.All);
        web.WebResourceRequested += async delegate(object s, CoreWebView2WebResourceRequestedEventArgs e)
        {
            if (engineReady.IsCompleted) return;
            var ready = FromDisk(env, e.Request.Uri);
            if (ready != null) { e.Response = ready; return; }
            var wait = e.GetDeferral(); // une question pour le moteur : elle attend qu'il soit prêt
            try { await engineReady; } catch (Exception) { }
            wait.Complete();
        };
        web.Navigate(origin);
        int real = await engineReady;
        web.RemoveWebResourceRequestedFilter(all, CoreWebView2WebResourceContext.All);
        if (real != port) { origin = "http://localhost:" + real + "/"; web.Navigate(origin); } // port pris entre-temps
    }

    void Lift() { if (curtain == null) return; var c = curtain; curtain = null; c.Stop(); Controls.Remove(c); c.Dispose(); }

    async void LiftLater() { await Task.Delay(4000); Lift(); } // au cas où la page ne répondrait pas

    static string IntroMode()
    {
        try { var m = Regex.Match(File.ReadAllText(Path.Combine(Program.Data, "config.json")), "\"ouverture\"\\s*:\\s*\"(muet|non)\""); if (m.Success) return m.Groups[1].Value; }
        catch (IOException) { /* premier lancement */ }
        return "son";
    }

    /// Le port habituel, ou un libre s'il est pris.
    static int FreePort(int wanted)
    {
        foreach (int p in new[] { wanted, 0 })
        {
            var l = new TcpListener(IPAddress.Loopback, p);
            try { l.Start(); return ((IPEndPoint)l.LocalEndpoint).Port; } catch (SocketException) { } finally { l.Stop(); }
        }
        return wanted;
    }

    static readonly Dictionary<string, string> Types = new Dictionary<string, string> { { ".html", "text/html; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".svg", "image/svg+xml" }, { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".webp", "image/webp" }, { ".mp3", "audio/mpeg" } };

    /// Un fichier de app\public, avec les mêmes en-têtes que le moteur. Rien si ce n'en est pas un.
    CoreWebView2WebResourceResponse FromDisk(CoreWebView2Environment env, string uri)
    {
        try
        {
            string root = Path.Combine(Program.App, "public") + "\\", name = Uri.UnescapeDataString(new Uri(uri).AbsolutePath).TrimStart('/'), type;
            byte[] data;
            if (name == "api/ouverture") { type = "application/json; charset=utf-8"; data = Encoding.UTF8.GetBytes("{\"mode\":\"" + intro + "\"}"); }
            else
            {
                string file = Path.GetFullPath(root + (name == "" ? "index.html" : name));
                if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !Types.TryGetValue(Path.GetExtension(file), out type) || !File.Exists(file)) return null;
                data = File.ReadAllBytes(file);
            }
            string csp = File.ReadAllText(Path.Combine(Program.App, "lib", "csp.txt")).Trim();
            return env.CreateWebResourceResponse(new MemoryStream(data), 200, "OK", "Content-Type: " + type + "\r\nCache-Control: no-cache\r\nContent-Security-Policy: " + csp + "\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: strict-origin-when-cross-origin");
        }
        catch (Exception) { return null; } // le moteur répondra
    }

    /// Démarre node et attend qu'il annonce son port. Il s'arrête tout seul quand cette fenêtre disparaît.
    int StartEngine(int port)
    {
        // Version installée : node et ffmpeg sont livrés dans app\bin. Sinon, ceux du PC.
        string bin = Path.Combine(Program.App, "bin"), node = Path.Combine(bin, "node.exe");
        var info = new ProcessStartInfo(File.Exists(node) ? node : "node", "server.js --app")
        {
            WorkingDirectory = Program.App, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        info.EnvironmentVariables["NEXUS_DATA"] = Program.Data;
        info.EnvironmentVariables["PORT"] = port.ToString();
        if (Directory.Exists(bin)) info.EnvironmentVariables["PATH"] = bin + ";" + info.EnvironmentVariables["PATH"];
        try { engine = Process.Start(info); }
        catch (System.ComponentModel.Win32Exception) { throw new Exception("Node.js est introuvable. Installe-le depuis nodejs.org, puis relance Nexus Films."); }
        string line;
        while ((line = engine.StandardOutput.ReadLine()) != null)
        {
            if (line.StartsWith("PRET ", StringComparison.Ordinal))
            {
                Task.Run(() => { while (engine.StandardOutput.ReadLine() != null) { } }); // évite que node se bloque sur une sortie pleine
                return int.Parse(line.Substring(5));
            }
        }
        throw new Exception("Nexus Films n'a pas réussi à démarrer. Relance-le.");
    }

    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(origin, StringComparison.Ordinal)) return;
        string m;
        try { m = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
        if (m == "fenetre:reduire") WindowState = FormWindowState.Minimized;
        if (m == "fenetre:agrandir") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        if (m == "fenetre:fermer") BeginInvoke((Action)Close);
        if (m == "ouverture:prete") { if (curtain != null) curtain.Release(delegate { view.CoreWebView2.PostWebMessageAsString("ouverture:go"); }); else view.CoreWebView2.PostWebMessageAsString("ouverture:go"); }
        if (m == "ouverture:vue") Lift(); // la page montre la même image : elle prend la suite
        if (m == "ouverture:fin") { Lift(); BackColor = view.DefaultBackgroundColor = Back; }
        if (m != "choisir-dossier") return;
        // Hors de l'événement WebView2 : une fenêtre modale y bloquerait l'interface.
        BeginInvoke((Action)delegate { view.CoreWebView2.PostWebMessageAsString("dossier:" + (FolderPicker.Show(Handle, "Choisis le dossier qui contient tes films") ?? "")); });
    }

    /// Ouvre une plateforme dans Chrome, sans barre d'adresse, avec le compte déjà connecté.
    void OpenOutside(string uri)
    {
        Uri u;
        if (!Uri.TryCreate(uri, UriKind.Absolute, out u) || (u.Scheme != "https" && !uri.StartsWith(origin, StringComparison.Ordinal))) return;
        Task.Run(() =>
        {
            string target = uri;
            if (uri.StartsWith(origin, StringComparison.Ordinal)) target = Resolve(uri);
            if (target == null) { BeginInvoke((Action)delegate { view.CoreWebView2.PostWebMessageAsString("erreur:Impossible d'ouvrir cette plateforme. Vérifie ta connexion internet."); }); return; }
            string chrome = DefaultChrome();
            bool window = chrome != null && uri.StartsWith(origin, StringComparison.Ordinal) && !new Uri(target).Host.EndsWith("google.com", StringComparison.Ordinal);
            try
            {
                if (window) Process.Start(new ProcessStartInfo(chrome, "--start-maximized \"--app=" + new Uri(target).AbsoluteUri + "\"") { UseShellExecute = false });
                else Process.Start(new ProcessStartInfo(new Uri(target).AbsoluteUri) { UseShellExecute = true });
            }
            catch (System.ComponentModel.Win32Exception) { }
        });
    }

    /// Le moteur répond par une redirection vers la plateforme : on lit l'adresse sans la suivre.
    static string Resolve(string uri)
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(uri);
            r.AllowAutoRedirect = false; r.Proxy = null; r.Timeout = 15000;
            using (var res = (HttpWebResponse)r.GetResponse())
            {
                string to = res.Headers["Location"];
                return to != null && to.StartsWith("https://", StringComparison.Ordinal) ? to : null;
            }
        }
        catch (WebException) { return null; }
    }

    /// Chrome seulement si c'est le navigateur par défaut : c'est là que les comptes sont connectés.
    static string DefaultChrome()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice"))
        {
            string id = k == null ? null : k.GetValue("ProgId") as string;
            if (id == null || !id.StartsWith("ChromeHTML", StringComparison.Ordinal)) return null;
        }
        var dirs = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData };
        return dirs.Select(d => Path.Combine(Environment.GetFolderPath(d), @"Google\Chrome\Application\chrome.exe")).FirstOrDefault(File.Exists);
    }

    void FullScreen(bool on)
    {
        if (on)
        {
            wasMaximized = WindowState == FormWindowState.Maximized;
            WindowState = FormWindowState.Normal;
            normalBounds = Bounds;
            fullScreen = true;
            Padding = Padding.Empty;
            Round(false);
            FormBorderStyle = FormBorderStyle.None;
            Bounds = Screen.FromControl(this).Bounds;
            TopMost = true; TopMost = false;
        }
        else
        {
            fullScreen = false;
            FormBorderStyle = FormBorderStyle.Sizable;
            Round(true);
            Bounds = normalBounds;
            Padding = new Padding(Edge);
            if (wasMaximized) WindowState = FormWindowState.Maximized;
        }
    }

    void RestoreBounds_()
    {
        var area = Screen.PrimaryScreen.WorkingArea;
        StartPosition = FormStartPosition.Manual;
        Bounds = new Rectangle(area.X + area.Width / 12, area.Y + area.Height / 14, area.Width * 10 / 12, area.Height * 12 / 14);
        try
        {
            var p = File.ReadAllText(boundsFile).Split(' ').Select(int.Parse).ToArray();
            var r = new Rectangle(p[0], p[1], p[2], p[3]);
            if (Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(Rectangle.Inflate(r, -80, -80)))) Bounds = r;
            if (p[4] == 1) WindowState = FormWindowState.Maximized;
        }
        catch (Exception) { /* premier lancement */ }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (FormBorderStyle != FormBorderStyle.None)
        {
            var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            try { File.WriteAllText(boundsFile, string.Join(" ", b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized ? 1 : 0)); } catch (IOException) { }
        }
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        closed = true;
        view.Dispose();
        try { if (engine != null && !engine.HasExited) { engine.StandardInput.Close(); if (!engine.WaitForExit(3000)) engine.Kill(); } } catch (Exception) { }
        base.OnFormClosed(e);
    }
}

/// Le début de l'animation du lancement : le clap s'ouvre. La fenêtre le dessine elle-même, sur un fil à part, pour qu'il parte dès le clic.
/// Le tracé vient de public\js\ouverture.js, et la position finale est celle où la page prend la suite.
class Curtain : Control
{
    readonly GraphicsPath body = new GraphicsPath(), arm = new GraphicsPath();
    readonly bool still = !Native.AnimationsOn();
    readonly object gate = new object();
    volatile bool stop; volatile Action released; Thread thread; IntPtr window; Bitmap image; int width, height;

    public Curtain()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.Opaque, true);
        Dock = DockStyle.Fill;
        try
        {
            string js = File.ReadAllText(Path.Combine(Program.App, "public", "js", "ouverture.js"));
            Trace(js, "N", body); Trace(js, "BARRE", body); Trace(js, "BRAS", arm);
        }
        catch (Exception) { /* un écran noir suffit */ }
    }

    static void Trace(string js, string name, GraphicsPath to)
    {
        foreach (Match part in Regex.Matches(Regex.Match(js, "const " + name + " = '([^']+)'").Groups[1].Value, "M([^Z]+)Z"))
            to.AddPolygon(part.Groups[1].Value.Split('L').Select(p => p.Trim().Split(' ')).Select(p => new PointF(float.Parse(p[0], CultureInfo.InvariantCulture), float.Parse(p[1], CultureInfo.InvariantCulture))).ToArray());
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Color.Black);
        lock (gate) if (image != null) e.Graphics.DrawImageUnscaled(image, (width - image.Width) / 2, (height - image.Height) / 2);
    }
    protected override void OnSizeChanged(EventArgs e) { base.OnSizeChanged(e); width = ClientSize.Width; height = ClientSize.Height; Invalidate(); }

    public void Play() { window = Handle; FindForm().Refresh(); thread = new Thread(Loop) { IsBackground = true }; thread.Start(); }
    public void Release(Action then) { released = then; }
    public void Stop() { stop = true; if (thread != null) thread.Join(200); }

    void Loop()
    {
        var clock = Stopwatch.StartNew(); double calm = -1;
        try
        {
            while (!stop)
            {
                double t = still ? 1000 : clock.Elapsed.TotalMilliseconds, open = 1 - Math.Pow(1 - Math.Min(1, t / 440), 4);
                // Si l'affichage tarde, le clap respire doucement au lieu de rester figé.
                double wait = still ? 0 : Math.Max(0, t - 900), breath = Math.Sin(wait / 1500 * 2 * Math.PI) * Math.Min(1, wait / 500);
                if (released != null && t >= 440 && calm < 0) calm = t;
                double left = calm < 0 ? 1 : wait == 0 ? 0 : Math.Max(0, 1 - (t - calm) / 160);
                breath *= left;
                float small = Math.Min(width, height), size = small * .92f * (float)(.36 + .16 * open + .008 * breath);
                int side = Math.Max(16, (int)(small * .64f));
                lock (gate)
                {
                    if (image == null || image.Width != side) { if (image != null) image.Dispose(); image = new Bitmap(side, side, PixelFormat.Format32bppPArgb); }
                    using (var g = Graphics.FromImage(image))
                    {
                        int light = (int)(255 * Math.Min(1, t / 240));
                        g.Clear(Color.Black); g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        // Même cadre que dans la page : viewBox="102 46 1047 1047", bras articulé en 345, 357.
                        g.TranslateTransform((width - (width - side) / 2 * 2) / 2f, (height - (height - side) / 2 * 2) / 2f); g.ScaleTransform(size / 1047, size / 1047); g.TranslateTransform(-625.5f, -569.5f);
                        using (var white = new SolidBrush(Color.FromArgb(light, light, light)))
                        {
                            g.FillPath(white, body);
                            g.TranslateTransform(345, 357); g.RotateTransform((float)(-17.5 * open + 2.4 * breath)); g.TranslateTransform(-345, -357);
                            g.FillPath(white, arm);
                        }
                    }
                    using (var w = Graphics.FromHwnd(window)) w.DrawImageUnscaled(image, (width - side) / 2, (height - side) / 2);
                }
                if (calm >= 0 && left == 0) { var then = released; if (then != null) { released = null; calm = double.MaxValue; BeginInvoke(then); } }
                if (Native.DwmFlush() != 0) Thread.Sleep(15);
            }
        }
        catch (Exception) { /* la fenêtre se ferme */ }
        finally { lock (gate) if (image != null) { image.Dispose(); image = null; } }
    }
}

static class Native
{
    [DllImport("dwmapi.dll")] public static extern int DwmFlush();
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action, uint p, ref int value, uint f);
    /// « Effets d'animation » dans les réglages de Windows.
    public static bool AnimationsOn() { int on = 1; return !SystemParametersInfo(0x1042, 0, ref on, 0) || on != 0; }
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetSystemMetricsForDpi(int i, uint dpi);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref Margins m);
    [DllImport("shell32.dll")] static extern IntPtr SHAppBarMessage(uint message, ref AppBar data);
    [StructLayout(LayoutKind.Sequential)] struct AppBar { public int Size; public IntPtr Window; public uint Callback, Edge; public Rect Area; public IntPtr Param; }
    public static bool TaskbarAutoHides() { var d = new AppBar(); d.Size = Marshal.SizeOf(typeof(AppBar)); return (SHAppBarMessage(4, ref d).ToInt64() & 1) != 0; }
    [StructLayout(LayoutKind.Sequential)] public struct Margins { public int Left, Right, Top, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);

    /// Déjà ouvert : on ramène la fenêtre existante au premier plan.
    public static void ShowOther()
    {
        var me = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcessesByName(me.ProcessName))
            if (p.Id != me.Id && p.MainWindowHandle != IntPtr.Zero) { if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
    }
}

/// Sélecteur de dossier moderne de Windows.
static class FolderPicker
{
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class Dialog { }

    [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(uint n, IntPtr types); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
        void Advise(IntPtr events, out uint cookie); void Unadvise(uint cookie);
        void SetOptions(uint o); void GetOptions(out uint o);
        void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(out IShellItem i); void GetCurrentSelection(out IShellItem i);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetResult(out IShellItem i);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem
    {
        void BindToHandler(IntPtr ctx, ref Guid handler, ref Guid iid, out IntPtr o); void GetParent(out IShellItem i);
        void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string s);
    }

    public static string Show(IntPtr owner, string title)
    {
        var d = (IFileDialog)new Dialog();
        uint o;
        d.GetOptions(out o);
        d.SetOptions(o | 0x20 | 0x40); // dossiers, présents sur un disque
        d.SetTitle(title);
        d.SetOkButtonLabel("Choisir ce dossier");
        if (d.Show(owner) != 0) return null;
        IShellItem item;
        d.GetResult(out item);
        string path;
        item.GetDisplayName(0x80058000, out path);
        return path;
    }
}
