// Installateur de Nexus Films. Avec des fichiers à la fin du .exe : il installe. Sans : il désinstalle.
// Tout va dans le dossier de l'utilisateur : pas besoin d'être administrateur.
// Compilé avec MISE_A_JOUR : « Mettre à jour Nexus.exe », qui remplace seulement l'application d'un Nexus déjà installé.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

#if MISE_A_JOUR
[assembly: AssemblyTitle("Mise à jour de Nexus Films")]
#else
[assembly: AssemblyTitle("Installateur de Nexus Films")]
#endif
[assembly: AssemblyProduct("Nexus Films")]

static class Setup
{
    // Numero.cs est écrit par fabriquer.mjs, d'après app/lib/version.json.
    public const string Version = Numero.Version, Exe = "Nexus Films.exe", Remover = "Désinstaller Nexus.exe";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\NexusFilms";
    public static string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Nexus Films");
#if MISE_A_JOUR
    public static readonly bool Update = true;
#else
    public static readonly bool Update = false;
#endif
    public static bool Links = true; // raccourcis et liste des applications de Windows
    static readonly string Me = Assembly.GetExecutingAssembly().Location;

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = false, wipe = false, reopen = false;
        if (Update)
        {
            var known = Registry.GetValue(@"HKEY_CURRENT_USER\" + Key, "InstallLocation", null) as string;
            if (!string.IsNullOrEmpty(known)) Folder = known;
        }
        foreach (var a in args)
        {
            if (a == "/silencieux") silent = true;
            if (a == "/sans-raccourcis") Links = false;
            if (a == "/relancer") reopen = true; // demandé par Nexus lui-même : il se rouvre, même si la mise à jour a raté
            if (a == "/effacer-donnees") wipe = true;
            if (a.StartsWith("/dossier=", StringComparison.Ordinal)) Folder = Path.GetFullPath(a.Substring(9).Trim('"'));
        }
        bool install = Update || HasFiles();
        if (!install && !args.Contains("/deplace"))
        {
            // Un programme ne peut pas effacer son propre fichier : on continue depuis une copie temporaire.
            Folder = args.Any(a => a.StartsWith("/dossier=", StringComparison.Ordinal)) ? Folder : Path.GetDirectoryName(Me);
            string copy = Path.Combine(Path.GetTempPath(), "Nexus-desinstallation.exe");
            File.Copy(Me, copy, true);
            Process.Start(new ProcessStartInfo(copy, string.Join(" ", args.Where(a => !a.StartsWith("/dossier=", StringComparison.Ordinal))) + " /deplace \"/dossier=" + Folder + "\"") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
            return 0;
        }
        if (silent)
        {
            try { if (install) Install(true, delegate { }); else Remove(wipe); return 0; }
            catch (Exception e) { File.WriteAllText(Path.Combine(Path.GetTempPath(), "nexus-installation.txt"), e.ToString()); return 1; }
            finally { string exe = Path.Combine(Folder, Exe); if (reopen && File.Exists(exe)) Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Folder }); }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Window(install));
        return 0;
    }

    static BinaryReader Open(out long table, out long first)
    {
        var r = new BinaryReader(File.OpenRead(Me), Encoding.UTF8);
        table = first = 0;
        if (r.BaseStream.Length < 24) return r;
        r.BaseStream.Position = r.BaseStream.Length - 24;
        first = r.ReadInt64(); table = r.ReadInt64();
        if (Encoding.ASCII.GetString(r.ReadBytes(8)) != "NEXUSPAQ") table = 0;
        return r;
    }
    static bool HasFiles() { long t, f; using (Open(out t, out f)) return t > 0; }

    /// Nexus est-il installé ici, avec ses programmes (Node.js et FFmpeg) ? La mise à jour ne les contient pas.
    public static bool Installed() { return File.Exists(Path.Combine(Folder, Exe)) && File.Exists(Path.Combine(Folder, "app", "server.js")) && File.Exists(Path.Combine(Folder, "app", "bin", "node.exe")); }

    /// Remplace l'application et garde « data » et « app\bin ». Au moindre problème, l'ancienne version est remise en place.
    static void Swap(string fresh)
    {
        string app = Path.Combine(Folder, "app"), old = Path.Combine(Folder, "ancien"), exe = Path.Combine(Folder, Exe), oldExe = Path.Combine(old, Exe);
        if (Directory.Exists(old)) Directory.Delete(old, true);
        // Le moteur de Nexus, ou l'antivirus, peut garder le dossier occupé un instant après la fermeture.
        for (int n = 0; ; n++) try { Directory.Move(app, old); break; } catch (IOException) { if (n >= 25) throw; System.Threading.Thread.Sleep(300); }
        try
        {
            File.Move(exe, oldExe);
            Directory.Move(Path.Combine(old, "bin"), Path.Combine(fresh, "app", "bin"));
            File.Move(Path.Combine(fresh, Exe), exe);
            Directory.Move(Path.Combine(fresh, "app"), app);
        }
        catch (Exception)
        {
            foreach (var bin in new[] { Path.Combine(fresh, "app", "bin"), Path.Combine(app, "bin") }) if (Directory.Exists(bin) && !Directory.Exists(Path.Combine(old, "bin"))) Directory.Move(bin, Path.Combine(old, "bin"));
            if (File.Exists(oldExe)) { File.Delete(exe); File.Move(oldExe, exe); }
            if (Directory.Exists(app)) Directory.Delete(app, true);
            Directory.Move(old, app);
            throw;
        }
        try { Directory.Delete(old, true); Directory.Delete(fresh, true); } catch (Exception) { /* restes sans importance, effacés la prochaine fois */ }
    }

    public static void Install(bool desktop, Action<double> progress)
    {
        if (Update && !Installed()) throw new Exception("Nexus n'est pas installé sur cet ordinateur. Utilise plutôt « Installer Nexus ».");
        string fresh = Path.Combine(Folder, "nouveau");
        CloseNexus();
        Directory.CreateDirectory(Folder);
        if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
        long table, first;
        using (var r = Open(out table, out first))
        {
            r.BaseStream.Position = table;
            int n = r.ReadInt32();
            var names = new string[n]; var sizes = new long[n];
            for (int i = 0; i < n; i++) { names[i] = r.ReadString(); sizes[i] = r.ReadInt64(); }
            int count = r.ReadInt32();
            var raw = new int[count]; var packed = new int[count];
            for (int i = 0; i < count; i++) { raw[i] = r.ReadInt32(); packed[i] = r.ReadInt32(); }
            long total = sizes.Sum(), done = 0;
            if (new DriveInfo(Path.GetPathRoot(Folder)).AvailableFreeSpace < total + (200L << 20)) throw new Exception("Il n'y a pas assez de place sur le disque : il faut environ " + (total >> 20) + " Mo.");
            string root = Path.GetFullPath(fresh) + "\\";
            int file = 0; long left = 0; FileStream o = null;
            r.BaseStream.Position = first;
            try
            {
                for (int c = 0; c < count; c++)
                {
                    var data = Lzms.Unpack(r.ReadBytes(packed[c]), raw[c]);
                    int at = 0;
                    while (at < data.Length || (file < n && o == null && sizes[file] == 0))
                    {
                        if (o == null)
                        {
                            string to = Path.GetFullPath(root + names[file]);
                            if (!to.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Exception("Fichier inattendu.");
                            Directory.CreateDirectory(Path.GetDirectoryName(to));
                            o = File.Create(to); left = sizes[file];
                        }
                        int take = (int)Math.Min(left, data.Length - at);
                        o.Write(data, at, take); at += take; left -= take; done += take;
                        if (left == 0) { o.Dispose(); o = null; file++; }
                        progress(0.96 * done / total);
                    }
                }
            }
            finally { if (o != null) o.Dispose(); }
            if (file != n) throw new Exception("Le fichier d'installation est incomplet. Télécharge-le à nouveau.");
        }
        if (Update)
        {
            Swap(fresh);
            if (Links) using (var k = Registry.CurrentUser.OpenSubKey(Key, true)) if (k != null) k.SetValue("DisplayVersion", Version);
            progress(1);
            return;
        }
        // Tout est prêt : on remplace l'ancienne version d'un coup. Le dossier « data » n'est jamais touché.
        foreach (var d in new[] { "app", "Licences" }) if (Directory.Exists(Path.Combine(Folder, d))) Directory.Delete(Path.Combine(Folder, d), true);
        foreach (var d in Directory.GetDirectories(fresh)) Directory.Move(d, Path.Combine(Folder, Path.GetFileName(d)));
        foreach (var f in Directory.GetFiles(fresh)) { string to = Path.Combine(Folder, Path.GetFileName(f)); File.Delete(to); File.Move(f, to); }
        Directory.Delete(fresh, true);
        // Le désinstallateur est ce même programme, sans les fichiers.
        using (var s = File.OpenRead(Me)) using (var d = File.Create(Path.Combine(Folder, Remover)))
        {
            var head = new byte[first]; int got = 0;
            while (got < head.Length) got += s.Read(head, got, head.Length - got);
            d.Write(head, 0, head.Length);
        }
        if (Links)
        {
            if (desktop) Link(Environment.SpecialFolder.DesktopDirectory);
            Link(Environment.SpecialFolder.Programs);
            using (var k = Registry.CurrentUser.CreateSubKey(Key))
            {
                string exe = Path.Combine(Folder, Exe), un = Path.Combine(Folder, Remover);
                k.SetValue("DisplayName", "Nexus Films"); k.SetValue("DisplayVersion", Version); k.SetValue("Publisher", "Nexus");
                k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", Folder); k.SetValue("UninstallString", "\"" + un + "\"");
                k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
                k.SetValue("EstimatedSize", (int)(Directory.GetFiles(Folder, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) >> 10));
            }
        }
        progress(1);
    }

    /// Raccourci « Nexus ». S'il en existe déjà un vers une autre copie de Nexus, on le laisse et on en crée un second.
    static void Link(Environment.SpecialFolder where)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        string exe = Path.Combine(Folder, Exe), dir = Environment.GetFolderPath(where), file = Path.Combine(dir, "Nexus.lnk");
        if (File.Exists(file))
        {
            string old = shell.CreateShortcut(file).TargetPath;
            if (!Same(old, exe) && File.Exists(old)) file = Path.Combine(dir, "Nexus (installé).lnk");
        }
        dynamic s = shell.CreateShortcut(file);
        s.TargetPath = exe; s.WorkingDirectory = Folder; s.IconLocation = exe + ",0"; s.Description = "Nexus Films"; s.Save();
    }
    static bool Same(string a, string b) { return string.Equals(a, b, StringComparison.OrdinalIgnoreCase); }

    public static void Remove(bool wipe)
    {
        // Sécurité : seulement un dossier où Nexus est vraiment installé, et seulement ses propres fichiers.
        if (!File.Exists(Path.Combine(Folder, Exe)) || !File.Exists(Path.Combine(Folder, "app", "server.js")) || !File.Exists(Path.Combine(Folder, Remover))) throw new Exception("Nexus n'est pas installé dans ce dossier.");
        CloseNexus();
        System.Threading.Thread.Sleep(600);
        foreach (var d in wipe ? new[] { "app", "Licences", "nouveau", "data" } : new[] { "app", "Licences", "nouveau" }) if (Directory.Exists(Path.Combine(Folder, d))) Directory.Delete(Path.Combine(Folder, d), true);
        foreach (var f in new[] { Exe, Remover }) File.Delete(Path.Combine(Folder, f));
        if (!Directory.EnumerateFileSystemEntries(Folder).Any()) Directory.Delete(Folder);
        if (!Links) return;
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (var w in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
            foreach (var n in new[] { "Nexus.lnk", "Nexus (installé).lnk" })
            {
                string file = Path.Combine(Environment.GetFolderPath(w), n);
                if (File.Exists(file) && Same((string)shell.CreateShortcut(file).TargetPath, Path.Combine(Folder, Exe))) File.Delete(file);
            }
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
    }

    /// Ferme Nexus s'il est ouvert depuis ce dossier, et seulement celui-là.
    static void CloseNexus()
    {
        string exe = Path.Combine(Folder, Exe);
        foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Exe)))
        {
            string path;
            try { path = p.MainModule.FileName; } catch (Exception) { continue; }
            if (!Same(path, exe)) continue;
            p.CloseMainWindow();
            if (!p.WaitForExit(8000)) throw new Exception("Nexus est ouvert. Ferme-le, puis réessaie.");
        }
    }

    public static bool HasWebView()
    {
        const string id = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        foreach (var k in new[] { @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\" + id, @"HKEY_LOCAL_MACHINE\SOFTWARE\" + id, @"HKEY_CURRENT_USER\Software\" + id })
        {
            var v = Registry.GetValue(k, "pv", null) as string;
            if (!string.IsNullOrEmpty(v) && v != "0.0.0.0") return true;
        }
        return false;
    }
}

static class Look
{
    public static readonly Color Back = Color.FromArgb(16, 17, 22), Raise = Color.FromArgb(44, 46, 56), Text = Color.FromArgb(245, 245, 247), Dim = Color.FromArgb(172, 172, 182), Gold = Color.FromArgb(255, 201, 61);
    public static GraphicsPath Round(RectangleF r, float d)
    {
        var p = new GraphicsPath();
        d = Math.Min(d, Math.Min(r.Width, r.Height));
        p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
}

class Pill : Button
{
    public bool Main; bool over;
    public Pill() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); Cursor = Cursors.Hand; }
    protected override void OnMouseEnter(EventArgs e) { over = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { over = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.Clear(Look.Back); g.SmoothingMode = SmoothingMode.AntiAlias;
        var r = new RectangleF(2, 2, Width - 4, Height - 4);
        using (var p = Look.Round(r, Height)) using (var b = new SolidBrush(Main ? (over ? Color.White : Look.Text) : (over ? ControlPaint.Light(Look.Raise, .2f) : Look.Raise))) g.FillPath(b, p);
        if (Focused && ShowFocusCues) using (var p = Look.Round(new RectangleF(.5f, .5f, Width - 1.5f, Height - 1.5f), Height)) using (var pen = new Pen(Look.Gold, 1.5f)) g.DrawPath(pen, p);
        TextRenderer.DrawText(g, Text, Font, ClientRectangle, Main ? Color.FromArgb(8, 8, 8) : Look.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }
}

class Tick : CheckBox
{
    public Tick() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); Cursor = Cursors.Hand; AutoSize = false; }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.Clear(Look.Back); g.SmoothingMode = SmoothingMode.AntiAlias;
        float s = Font.Height, y = (Height - s) / 2f;
        using (var p = Look.Round(new RectangleF(1, y, s, s), s * .5f))
        {
            using (var b = new SolidBrush(Checked ? Look.Text : Look.Raise)) g.FillPath(b, p);
            if (Focused && ShowFocusCues) using (var pen = new Pen(Look.Gold, 2)) g.DrawPath(pen, p);
        }
        if (Checked) using (var pen = new Pen(Color.FromArgb(8, 8, 8), s * .13f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
            g.DrawLines(pen, new[] { new PointF(1 + s * .26f, y + s * .52f), new PointF(1 + s * .44f, y + s * .69f), new PointF(1 + s * .76f, y + s * .33f) });
        TextRenderer.DrawText(g, Text, Font, new Rectangle((int)(s * 1.5f), 0, Width - (int)(s * 1.5f), Height), Look.Text, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.WordBreak);
    }
}

class Bar : Control
{
    double value;
    public Bar() { SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true); }
    public double Value { get { return value; } set { this.value = value; Invalidate(); } }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.Clear(Look.Back); g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var p = Look.Round(new RectangleF(0, 0, Width - 1, Height - 1), Height)) using (var b = new SolidBrush(Look.Raise)) g.FillPath(b, p);
        if (value > 0) using (var p = Look.Round(new RectangleF(0, 0, Math.Max(Height, (float)((Width - 1) * value)), Height - 1), Height)) using (var b = new SolidBrush(Look.Gold)) g.FillPath(b, p);
    }
}

class Window : Form
{
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int size);
    readonly Label title = new Label(), text = new Label();
    readonly Pill go = new Pill { Main = true }, quit = new Pill();
    readonly Tick option = new Tick();
    readonly Bar bar = new Bar { Visible = false };
    readonly bool install;
    bool busy;

    public Window(bool install)
    {
        this.install = install;
        Text = Setup.Update ? "Mettre à jour Nexus" : install ? "Installer Nexus" : "Désinstaller Nexus";
        AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Segoe UI", 10.5f); BackColor = Look.Back; ForeColor = Look.Text;
        FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(520, 400);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var logo = new PictureBox { SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(36, 34, 72, 72) };
        logo.Image = Image.FromStream(Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"));
        title.Font = new Font("Segoe UI", 20f, FontStyle.Bold); title.Bounds = new Rectangle(32, 122, 456, 42);
        text.ForeColor = Look.Dim; text.Bounds = new Rectangle(36, 168, 448, 96);
        option.Bounds = new Rectangle(36, 270, 448, 32);
        bar.Bounds = new Rectangle(36, 282, 448, 10);
        go.Bounds = new Rectangle(36, 326, 168, 44); quit.Bounds = new Rectangle(214, 326, 130, 44);
        go.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
        Controls.AddRange(new Control[] { logo, title, text, option, bar, go, quit });
        AcceptButton = go; CancelButton = quit;
        quit.Click += delegate { Close(); };
        bool update = install && File.Exists(Path.Combine(Setup.Folder, Setup.Exe));
        if (install)
        {
            title.Text = update ? "Mettre Nexus à jour" : "Installer Nexus";
            text.Text = update ? "La nouvelle version remplace l'ancienne. Tes films vus, ta liste et ton profil sont gardés."
                : "Tous tes films au même endroit : Nexus te dit sur quelle appli les trouver, et les ouvre pour toi.\n\nIl faut environ 700 Mo de place sur le disque.";
            option.Text = "Mettre un raccourci sur le Bureau"; option.Checked = true;
            go.Text = update ? "Mettre à jour" : "Installer";
            if (Setup.Update)
            {
                option.Visible = false;
                title.Text = "Mettre Nexus à jour";
                text.Text = "Seule l'application change. Tes films vus, ta liste, tes favoris, ton profil et ta clé TMDB restent en place.\n\nSi Nexus est ouvert, il va se fermer.";
                go.Text = "Mettre à jour";
                if (!Setup.Installed())
                {
                    title.Text = "Nexus n'est pas installé";
                    text.Text = "Ce programme met à jour un Nexus déjà installé, et n'en a pas trouvé sur cet ordinateur.\n\nPour l'installer, utilise « Installer Nexus ».";
                    go.Visible = false;
                }
            }
        }
        else
        {
            title.Text = "Désinstaller Nexus";
            text.Text = "Nexus va être retiré de cet ordinateur. Tes fichiers de films ne sont pas touchés.\n\nSans cocher la case, tes données restent, et tu les retrouves si tu réinstalles Nexus.";
            option.Text = "Effacer aussi mes films vus, ma liste et mon profil";
            go.Text = "Désinstaller";
        }
        quit.Text = "Annuler";
        go.Click += Run;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1, caption = 0x00161110;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
        DwmSetWindowAttribute(Handle, 35, ref caption, 4);
    }
    protected override void OnFormClosing(FormClosingEventArgs e) { if (busy && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; base.OnFormClosing(e); }

    async void Run(object sender, EventArgs e)
    {
        busy = true; go.Visible = quit.Visible = option.Visible = false; bar.Visible = install; bar.Value = 0;
        title.Text = Setup.Update ? "Mise à jour…" : install ? "Installation…" : "Désinstallation…"; text.Text = install ? "Ça prend moins d'une minute." : "";
        bool ticked = option.Checked; string error = null; int shown = -1;
        try
        {
            await Task.Run(() =>
            {
                if (!install) { Setup.Remove(ticked); return; }
                Setup.Install(ticked, v => { int k = (int)(v * 300); if (k != shown) { shown = k; BeginInvoke((Action)delegate { bar.Value = v; }); } });
            });
        }
        catch (Exception x) { error = x.Message; }
        busy = false; bar.Visible = false; quit.Visible = true; quit.Text = "Fermer";
        if (error != null) { title.Text = "Ça n'a pas marché"; text.Text = error; go.Text = "Réessayer"; go.Visible = true; option.Visible = !Setup.Update; return; }
        go.Click -= Run;
        if (!install) { title.Text = "Nexus est désinstallé"; text.Text = ticked ? "" : "Tes données sont gardées dans :\n" + Path.Combine(Setup.Folder, "data"); return; }
        title.Text = Setup.Update ? "Nexus est à jour" : "Nexus est installé"; go.Visible = true;
        if (Setup.HasWebView())
        {
            text.Text = Setup.Update ? "Tes films vus, ta liste et ton profil sont toujours là." : "Tu le retrouves dans le menu Démarrer" + (ticked ? " et sur ton Bureau." : ".");
            go.Text = "Ouvrir Nexus";
            go.Click += delegate { Process.Start(new ProcessStartInfo(Path.Combine(Setup.Folder, Setup.Exe)) { UseShellExecute = true, WorkingDirectory = Setup.Folder }); Close(); };
        }
        else
        {
            text.Text = "Il manque encore un composant gratuit de Microsoft (WebView2) pour afficher Nexus. Télécharge-le et installe-le, puis ouvre Nexus depuis le menu Démarrer.";
            go.Text = "Le télécharger";
            go.Click += delegate { Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true }); };
        }
        go.Focus();
    }
}
