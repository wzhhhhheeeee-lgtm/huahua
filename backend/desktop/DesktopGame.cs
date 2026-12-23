using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class DesktopGame : Form
{
    private const float StepMs = 1000f / 60, MoveSpeed = 4, Jump = -12, DesktopJump = -14, Gravity = .6f, MaxFall = 20;
    private const int JumpBufferSteps = 8, CoyoteSteps = 5;
    private const int HeroHeight = 64, HalfGap = 34, HoldMs = 1000;
    private const int SwRestore = 9, SwMaximize = 3;
    private const int RecycleBinOffset = 125, RecycleBinFallback = 48;
    private const string RecycleBinName = "回收站", RecycleBinKey = "#recycle-bin";
    private const float DesktopGap = 96, FitMargin = 32, FitMinWidth = 480, FitMinHeight = 320;
    private static readonly Color Ink = Color.FromArgb(15, 21, 34);
    private static readonly Color Sky = Color.FromArgb(125, 211, 252), Gold = Color.FromArgb(251, 191, 36);
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 15 };
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private readonly Font font = new Font("Microsoft YaHei UI", 10);
    private readonly Rectangle screenBounds = Screen.PrimaryScreen.Bounds;
    private readonly HashSet<Keys> accepted = new HashSet<Keys>();
    private readonly Dictionary<string, LocalBlock> localBlocks = new Dictionary<string, LocalBlock>();
    private IList<DesktopItem> items = new List<DesktopItem>();
    private float stageHeight, stageLeftInset, stageRightInset, stageBottomInset;
    private IntPtr browser;
    private Rectangle arrangedRect;
    private bool arranged, arrangedZoomed;
    private Bitmap sprite, carriedIcon;
    private LayeredSurface overlay;
    private float scale = 1, x, y, vx, vy, propAnchor;
    private int facing = 1;
    private bool positioned, grounded, outside, returned, windowWasFocused, tabVisible, waitingForSpace;
    private bool fallingThroughGap;
    private int jumpBuffer, coyoteTime;
    private bool browserFocused, browserLeft, browserRight, browserJump, browserReset, browserDrop, browserCarry;
    private int inputSequence, previousJump, previousReset, previousDrop, previousCarry;
    private long lastTick, lastFrame, lastInput, nextRead, windowSearchStarted = -1, holdAt = -1, noticeUntil;
    private double stepDebt;
    private DesktopItem carried, focused, standingOn;
    private string identity, notice;
    private Rectangle workArea;
    private Font binFont;
    private SizeF binLabelSize;
    private float binLabelScale;

    private sealed class LocalBlock : IDisposable
    {
        internal Point Source, Position;
        internal Bitmap Icon;
        public void Dispose() { if (Icon != null) Icon.Dispose(); }
    }

    [STAThread]
    internal static void Main(string[] args)
    {
        if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware();
        if (args.Length == 1 && args[0] == "--inspect")
        {
            Console.WriteLine("Desktop icon count: " + DesktopItems.Read(1).Count);
            return;
        }
        if (Screen.AllScreens.Length != 1)
        {
            Console.WriteLine("single-screen");
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var game = new DesktopGame())
        using (var context = new ApplicationContext())
        {
            game.FormClosed += delegate { context.ExitThread(); };
            var pipe = new Thread(game.ReadCommands) { IsBackground = true };
            GC.KeepAlive(game.Handle);
            game.timer.Start();
            pipe.Start();
            Application.Run(context);
        }
    }

    private DesktopGame()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = new Rectangle(screenBounds.Location, new Size(1, 1));
        workArea = Screen.PrimaryScreen.WorkingArea;
        ShowInTaskbar = false;
        TopMost = true;
        timer.Tick += TickGame;
    }

    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams
    {
        get
        {
            var parameters = base.CreateParams;
            parameters.ExStyle |= 0x80 | LayeredSurface.WindowStyle;
            return parameters;
        }
    }

    private void ReadCommands()
    {
        try
        {
            for (string line; (line = Console.ReadLine()) != null;)
            {
                string message = line;
                BeginInvoke((Action)(() => Receive(message)));
            }
            BeginInvoke((Action)Close);
        }
        catch (InvalidOperationException) { }
    }

    private void Receive(string line)
    {
        try
        {
            if (line == "stop") { Close(); return; }
            if (line.StartsWith("input "))
            {
                ReadInput(line);
                return;
            }
            if (line.StartsWith("sprite "))
            {
                using (var data = new MemoryStream(Convert.FromBase64String(line.Substring(7))))
                using (var image = Image.FromStream(data))
                    sprite = new Bitmap(image);
                return;
            }
            if (!line.StartsWith("frame ")) return;
            var f = line.Substring(6).Split(' ').Select(n => float.Parse(n, CultureInfo.InvariantCulture)).ToArray();
            if (browser == IntPtr.Zero)
            {
                if (windowSearchStarted < 0) windowSearchStarted = clock.ElapsedMilliseconds;
                browser = FindBrowser(f);
                if (browser == IntPtr.Zero)
                {
                    if (clock.ElapsedMilliseconds - windowSearchStarted >= 2200)
                    {
                        Console.WriteLine("no-window");
                        Close();
                    }
                    return;
                }
                scale = GetDpiForWindow(browser) / 96f;
                if (scale <= 0) scale = f[4];
            }
            // The browser supplies viewport insets. The live HWND supplies the screen position.
            stageHeight = f[3] * scale;
            stageLeftInset = ChromeInset(f[0] - f[5]);
            stageRightInset = ChromeInset(f[5] + f[7] - f[0] - f[2]);
            stageBottomInset = ChromeInset(f[6] + f[8] - f[1] - f[3]);
            tabVisible = f[9] != 0;
            lastFrame = clock.ElapsedMilliseconds;
            if (positioned) return;
            ArrangeBrowserWindow();
            Reset();
            positioned = true;
            waitingForSpace = !HasDesktopSpace(CurrentStage);
            if (!waitingForSpace) PresentOverlay();
            Console.WriteLine(waitingForSpace ? "no-space" : "inside");
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(e.Message);
            Close();
        }
    }

    private float ChromeInset(float value) { return Math.Max(0, Math.Min(32, value)) * scale; }

    // Native companion-side window arrangement: when the browser window is maximized or leaves
    // no desktop below, restore/reposition it so the hero can drop onto the desktop. The original
    // state is remembered and restored when the session ends.
    private void ArrangeBrowserWindow()
    {
        if (arranged || !IsWindow(browser) || IsIconic(browser)) return;
        if (HasDesktopSpace(CurrentStage)) return;
        var original = WindowBounds(browser);
        if (original.Width <= 0 || original.Height <= 0) return;
        arrangedZoomed = IsZoomed(browser);
        arrangedRect = original;
        if (arrangedZoomed)
        {
            ShowWindow(browser, SwRestore);
            Thread.Sleep(80);
        }
        var current = WindowBounds(browser);
        if (current.Width <= 0 || current.Height <= 0) return;
        float gap = DesktopGap * scale;
        float maxWidth = Math.Max(1, workArea.Right - workArea.Left - FitMargin * scale);
        float maxHeight = Math.Max(1, workArea.Bottom - workArea.Top - gap);
        float width = Math.Min(Math.Max(current.Width, FitMinWidth * scale), maxWidth);
        float height = Math.Min(Math.Max(current.Height, Math.Min(FitMinHeight * scale, maxHeight)), maxHeight);
        float left = Math.Min(Math.Max(current.Left, workArea.Left), Math.Max(workArea.Left, workArea.Right - width));
        float top = workArea.Bottom - gap - height;
        MoveWindow(browser, (int)Math.Round(left), (int)Math.Round(top), (int)Math.Round(width), (int)Math.Round(height), true);
        arranged = true;
        Console.WriteLine("arranged");
    }

    private void RestoreBrowserWindow()
    {
        if (!arranged) return;
        arranged = false;
        if (!IsWindow(browser)) return;
        if (arrangedZoomed) ShowWindow(browser, SwMaximize);
        else MoveWindow(browser, arrangedRect.Left, arrangedRect.Top, arrangedRect.Width, arrangedRect.Height, true);
    }

    private void ReadInput(string line)
    {
        var values = line.Substring(6).Split(' ').Select(value => int.Parse(value, CultureInfo.InvariantCulture)).ToArray();
        if (values[0] <= inputSequence) return;
        inputSequence = values[0];
        lastInput = clock.ElapsedMilliseconds;
        browserFocused = values[1] != 0;
        browserLeft = browserFocused && values[2] != 0;
        browserRight = browserFocused && values[3] != 0;
        if (browserFocused)
        {
            browserJump |= values[4] > previousJump;
            browserReset |= values[5] > previousReset;
            browserDrop |= values[6] > previousDrop;
            browserCarry |= values[7] > previousCarry;
        }
        else browserJump = browserReset = browserDrop = browserCarry = false;
        previousJump = values[4];
        previousReset = values[5];
        previousDrop = values[6];
        previousCarry = values[7];
    }

    private static IntPtr FindBrowser(float[] frame)
    {
        var expected = new RectangleF(frame[5], frame[6], frame[7], frame[8]);
        IntPtr result = IntPtr.Zero;
        IntPtr foreground = GetForegroundWindow();
        float best = 96;
        EnumWindows(delegate(IntPtr hwnd, IntPtr data)
        {
            if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;
            var cls = new StringBuilder(64);
            GetClassName(hwnd, cls, cls.Capacity);
            if (!cls.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return true;
            NativeRect bounds;
            if (!GetWindowRect(hwnd, out bounds)) return true;
            float unit = GetDpiForWindow(hwnd) / 96f;
            if (unit <= 0) unit = frame[4];
            float delta = Math.Abs(bounds.Left / unit - expected.Left) + Math.Abs(bounds.Top / unit - expected.Top) +
                Math.Abs(bounds.Right / unit - expected.Right) + Math.Abs(bounds.Bottom / unit - expected.Bottom);
            if (delta < best || (delta == best && hwnd == foreground))
            {
                best = delta;
                result = hwnd;
            }
            return true;
        }, IntPtr.Zero);
        return result;
    }

    private RectangleF CurrentStage
    {
        get
        {
            NativeRect current;
            if (!GetWindowRect(browser, out current)) return RectangleF.Empty;
            float bottom = current.Bottom - stageBottomInset;
            return RectangleF.FromLTRB(current.Left + stageLeftInset, Math.Max(current.Top, bottom - stageHeight),
                current.Right - stageRightInset, bottom);
        }
    }

    private float Center(RectangleF rect) { return rect.Left + rect.Width / 2; }
    private float Floor(RectangleF rect) { return rect.Bottom - 15 * scale; }
    private bool AtGap(RectangleF rect, float px) { return Math.Abs(Center(rect) - px) <= HalfGap * scale; }
    private bool HasDesktopSpace(RectangleF rect)
    {
        return rect.Width > 2 * HalfGap * scale && !IsZoomed(browser) &&
            workArea.Bottom - rect.Bottom >= 74 * scale &&
            Center(rect) >= workArea.Left + HalfGap * scale && Center(rect) <= workArea.Right - HalfGap * scale;
    }

    private void Reset()
    {
        var rect = CurrentStage;
        x = Center(rect) - 75 * scale;
        y = Floor(rect);
        vx = vy = 0;
        grounded = true;
        jumpBuffer = coyoteTime = 0;
        facing = 1;
        outside = returned = fallingThroughGap = false;
        focused = standingOn = null;
        Drop();
        notice = null;
    }

    private void Drop()
    {
        carried = null;
        if (carriedIcon != null)
        {
            carriedIcon.Dispose();
            carriedIcon = null;
        }
        identity = null;
        holdAt = -1;
    }

    private bool HasNativeControl()
    {
        IntPtr foreground = GetForegroundWindow();
        return tabVisible && (foreground == browser || foreground == Handle) &&
            !Down(Keys.LButton) && !Down(Keys.ControlKey) && !Down(Keys.Menu) &&
            !Down(Keys.LWin) && !Down(Keys.RWin);
    }

    private void TickGame(object sender, EventArgs e)
    {
        if (!positioned) return;
        long now = clock.ElapsedMilliseconds;
        if (!IsWindow(browser) || now - lastFrame > 11000) { Close(); return; }
        var rect = CurrentStage;
        if (!outside && !returned && !fallingThroughGap)
        {
            bool blocked = !HasDesktopSpace(rect);
            if (blocked != waitingForSpace)
            {
                waitingForSpace = blocked;
                Reset();
                Console.WriteLine(blocked ? "no-space" : "inside");
            }
        }
        if (IsIconic(browser) || !tabVisible || waitingForSpace || OtherAppIsForeground())
        {
            windowWasFocused = false;
            holdAt = -1;
            jumpBuffer = coyoteTime = 0;
            stepDebt = 0;
            lastTick = now;
            browserJump = browserReset = browserDrop = browserCarry = false;
            if (Visible) Hide();
            return;
        }
        bool nativeControl = HasNativeControl();
        bool pageControl = browserFocused && now - lastInput < 1200 && GetForegroundWindow() != Handle;
        if (nativeControl && !pageControl && !windowWasFocused)
        {
            accepted.Clear();
            foreach (Keys key in GameKeys)
                if (Down(key)) accepted.Add(key);
        }
        windowWasFocused = nativeControl && !pageControl;
        if (outside && now >= nextRead)
        {
            RefreshDesktop();
            workArea = Screen.PrimaryScreen.WorkingArea;
            nextRead = now + 350;
        }
        double elapsed = Math.Min(50, now - lastTick);
        lastTick = now;
        if (!outside && grounded)
        {
            x = Math.Max(rect.Left + 12 * scale, Math.Min(rect.Right - 12 * scale, x));
            y = Floor(rect);
        }
        if (!nativeControl && !pageControl && !fallingThroughGap)
        {
            holdAt = -1;
            jumpBuffer = coyoteTime = 0;
            stepDebt = 0;
            PresentOverlay();
            return;
        }
        if (nativeControl && !pageControl && Pressed(Keys.Escape)) { Console.WriteLine("exit"); Close(); return; }
        bool reset = pageControl ? browserReset : nativeControl && Pressed(Keys.R);
        bool drop = pageControl && browserDrop && !outside && !returned && !fallingThroughGap;
        bool jump = pageControl ? browserJump : nativeControl && Pressed(Keys.Space);
        bool carry = pageControl ? browserCarry : nativeControl && Pressed(Keys.F);
        browserJump = browserReset = browserDrop = browserCarry = false;
        if (reset)
        {
            Reset();
            Console.WriteLine("inside");
            PresentOverlay();
            return;
        }
        bool left = pageControl ? browserLeft : nativeControl && (Held(Keys.A) | Held(Keys.Left));
        bool right = pageControl ? browserRight : nativeControl && (Held(Keys.D) | Held(Keys.Right));
        vx = left == right ? 0 : (left ? -MoveSpeed : MoveSpeed) * scale;
        if (drop)
        {
            x = Center(rect);
            y = Floor(rect);
            vx = vy = 0;
            fallingThroughGap = true;
        }
        if (vx != 0) facing = Math.Sign(vx);
        if (jump) jumpBuffer = JumpBufferSteps;

        stepDebt += elapsed;
        while (stepDebt >= StepMs)
        {
            stepDebt -= StepMs;
            Step(rect);
        }
        if (outside && (nativeControl || pageControl)) Interact(now, carry, nativeControl);
        else holdAt = -1;
        PresentOverlay();
    }

    private static readonly Keys[] GameKeys = { Keys.A, Keys.D, Keys.Left, Keys.Right, Keys.Space, Keys.E, Keys.F, Keys.R, Keys.Escape };
    private static bool Down(Keys key) { return (GetAsyncKeyState((int)key) & 0x8000) != 0; }
    private bool Held(Keys key)
    {
        if (!Down(key)) { accepted.Remove(key); return false; }
        return !accepted.Contains(key);
    }

    private bool Pressed(Keys key)
    {
        return Held(key) && accepted.Add(key);
    }

    private int RecycleBinSize
    {
        get { return items.Count > 0 ? items[0].Bounds.Width : Math.Max(1, (int)Math.Round(RecycleBinFallback * scale)); }
    }

    private Font RecycleBinFont
    {
        get
        {
            if (binFont == null || binLabelScale != scale) MeasureRecycleBinLabel();
            return binFont;
        }
    }

    private SizeF RecycleBinLabelSize
    {
        get
        {
            if (binFont == null || binLabelScale != scale) MeasureRecycleBinLabel();
            return binLabelSize;
        }
    }

    private void MeasureRecycleBinLabel()
    {
        if (binFont != null) binFont.Dispose();
        binLabelScale = scale;
        binFont = new Font("Microsoft YaHei UI", 9f * scale, FontStyle.Regular, GraphicsUnit.Point);
        SizeF measured;
        using (var image = new Bitmap(1, 1))
        using (var graphics = Graphics.FromImage(image))
            measured = graphics.MeasureString(RecycleBinName, binFont);
        binLabelSize = new SizeF(Math.Max(RecycleBinSize, measured.Width + 6 * scale), measured.Height + 4 * scale);
    }

    private DesktopItem RecycleBin
    {
        get
        {
            int size = RecycleBinSize;
            var label = RecycleBinLabelSize;
            float left = Math.Max(workArea.Left + 4 * scale,
                Math.Min(propAnchor + RecycleBinOffset * scale, workArea.Right - size - 4 * scale));
            float top = workArea.Bottom - label.Height - size - 4 * scale;
            return new DesktopItem
            {
                Name = RecycleBinName,
                Key = RecycleBinKey,
                Bounds = new Rectangle((int)Math.Round(left), (int)Math.Round(top), size, size),
            };
        }
    }

    private RectangleF RecycleBinLabel(DesktopItem bin)
    {
        var size = RecycleBinLabelSize;
        float centered = bin.Bounds.Left + bin.Bounds.Width / 2f - size.Width / 2f;
        float left = Math.Max(workArea.Left + 2 * scale, Math.Min(centered, workArea.Right - size.Width - 2 * scale));
        return new RectangleF(left, bin.Bounds.Bottom + 2 * scale, size.Width, size.Height);
    }

    private void Step(RectangleF rect)
    {
        if (fallingThroughGap) coyoteTime = 0;
        else if (grounded) coyoteTime = CoyoteSteps;
        else if (coyoteTime > 0) coyoteTime--;
        if (jumpBuffer > 0)
        {
            jumpBuffer--;
            if (coyoteTime > 0)
            {
                vy = (outside ? DesktopJump : Jump) * scale;
                jumpBuffer = coyoteTime = 0;
            }
        }

        float oldY = y;
        var limits = outside ? screenBounds : Rectangle.Round(rect);
        x = Math.Max(limits.Left + 11 * scale, Math.Min(limits.Right - 11 * scale, x + vx));
        vy = Math.Min(vy + Gravity * scale, MaxFall * scale);
        y += vy;
        grounded = false;
        standingOn = null;
        if (!outside)
        {
            if (vy >= 0 && y >= Floor(rect) && !fallingThroughGap)
            {
                if (!returned && AtGap(rect, x)) fallingThroughGap = true;
                else Land(Floor(rect));
            }
            if (fallingThroughGap && y >= rect.Bottom)
            {
                fallingThroughGap = false;
                outside = true;
                propAnchor = Math.Max(workArea.Left + 56 * scale, Math.Min(workArea.Right - 158 * scale, x));
                RefreshDesktop();
                nextRead = clock.ElapsedMilliseconds + 350;
                Console.WriteLine("outside");
            }
            return;
        }
        if (vy < 0 && oldY >= rect.Bottom && y <= rect.Bottom && AtGap(rect, x))
        {
            outside = false;
            returned = true;
            Drop();
            Land(Floor(rect));
            Console.WriteLine("returned");
            return;
        }
        if (vy < 0) return;
        float surface = workArea.Bottom;
        Rectangle browserBounds = GetBrowserBounds();
        foreach (var item in Platforms())
        {
            var b = item.Bounds;
            if (oldY <= b.Top && y >= b.Top && b.Top < surface &&
                CanLandOn(b, browserBounds, x, 8 * scale))
            {
                surface = b.Top;
                standingOn = item;
            }
        }
        if (y >= surface) Land(surface);
    }

    private void Land(float height) { y = height; vy = 0; grounded = true; }

    internal static bool CanLandOn(Rectangle block, Rectangle browserBounds, float center, float halfWidth)
    {
        float left = Math.Max(block.Left, center - halfWidth);
        float right = Math.Min(block.Right, center + halfWidth);
        if (left >= right) return false;
        return block.Top < browserBounds.Top || block.Top >= browserBounds.Bottom ||
            left < browserBounds.Left || right > browserBounds.Right;
    }

    private float Distance(DesktopItem item)
    {
        float dx = x - (item.Bounds.Left + item.Bounds.Width / 2f);
        float dy = y - (item.Bounds.Top + item.Bounds.Height / 2f);
        return dx * dx + dy * dy;
    }

    private IEnumerable<DesktopItem> Interactables()
    {
        return items.Where(item => item.Path != null || item.Bin).Concat(new[] { RecycleBin });
    }

    private bool IsAtRecycleBin()
    {
        if (focused != null && (focused.Bin || focused.Key == RecycleBinKey)) return true;
        if (carried == null) return false;
        var held = HeldBlockBounds();
        return Interactables().Any(item =>
            (item.Bin || item.Key == RecycleBinKey) && item.Bounds.IntersectsWith(held));
    }

    private IEnumerable<DesktopItem> Platforms()
    {
        return items.Where(item => item.CanCarry)
            .Where(item => carried == null || item.Key != carried.Key);
    }

    private Rectangle GetBrowserBounds()
    {
        NativeRect visible;
        return DwmGetWindowAttribute(browser, 9, out visible, Marshal.SizeOf(typeof(NativeRect))) == 0
            ? Rectangle.FromLTRB(visible.Left, visible.Top, visible.Right, visible.Bottom)
            : WindowBounds(browser);
    }

    private static Rectangle WindowBounds(IntPtr window)
    {
        NativeRect bounds;
        return GetWindowRect(window, out bounds)
            ? Rectangle.FromLTRB(bounds.Left, bounds.Top, bounds.Right, bounds.Bottom) : Rectangle.Empty;
    }

    private static string WindowClass(IntPtr window)
    {
        var className = new StringBuilder(64);
        GetClassName(window, className, className.Capacity);
        return className.ToString();
    }

    private static bool IsDesktopWindow(IntPtr window)
    {
        var name = WindowClass(window);
        return name == "Progman" || name == "WorkerW";
    }

    private bool OtherAppIsForeground()
    {
        var foreground = GetForegroundWindow();
        return foreground != IntPtr.Zero && foreground != browser &&
            foreground != Handle && !IsDesktopWindow(foreground);
    }

    private void RefreshDesktop()
    {
        items = DesktopItems.Read(scale);
        foreach (var pair in localBlocks.ToArray())
        {
            var item = items.FirstOrDefault(entry => entry.Key == pair.Key);
            if (item == null || item.Bounds.Location != pair.Value.Source)
            {
                pair.Value.Dispose();
                localBlocks.Remove(pair.Key);
                continue;
            }
            item.Bounds.Location = pair.Value.Position;
        }
    }

    private void Interact(long now, bool carry, bool nativeControl)
    {
        float radius = 63 * scale;
        string shown = focused == null ? null : focused.Key;
        var targets = Interactables().Where(item => Distance(item) <= radius * radius && (carried == null || item.Key != carried.Key));
        if (carried != null) targets = targets.Where(item => item.Bin || item.Key == RecycleBinKey);
        focused = targets.OrderBy(item => standingOn != null && item.Key == standingOn.Key ? 0 : 1)
            .ThenBy(Distance).ThenBy(item => item.Key, StringComparer.Ordinal).FirstOrDefault();
        bool open = nativeControl && Pressed(Keys.E);
        if (shown != (focused == null ? null : focused.Key))
        {
            holdAt = -1;
            open = false;
        }
        bool atBin = IsAtRecycleBin();
        if (carry)
        {
            if (carried != null)
            {
                if (atBin && carried.CanRecycle)
                {
                    ConfirmRecycle();
                    return;
                }
                PlaceCarried();
            }
            else if (focused != null && focused.CanCarry) Carry(focused);
        }
        if (nativeControl && carried != null && carried.CanRecycle &&
            atBin && !carry && Down(Keys.E) && (holdAt >= 0 || open))
        {
            if (holdAt < 0) holdAt = now;
            if (now - holdAt >= HoldMs) ConfirmRecycle();
            return;
        }
        holdAt = -1;
        if (!open || carried != null || focused == null) return;
        if (focused.Path == null) return;
        OpenItem(focused);
        // Keep a held interaction key consumed while the game loses foreground focus.
        accepted.Add(Keys.E);
        jumpBuffer = 0;
    }

    private void Carry(DesktopItem item)
    {
        string fileIdentity = item.Path == null ? null : DesktopItems.Identity(item.Path);
        if (item.Path != null && fileIdentity == null) { Say("该桌面项目当前无法搬运"); return; }
        carried = item;
        identity = fileIdentity;
        carriedIcon = item.Path == null || item.Folder ? null : GetItemIcon(item.Path);
        focused = null;
    }

    private Rectangle HeldBlockBounds()
    {
        int size = carried.Bounds.Width;
        float center = x + facing * (HeroHeight * scale * .29f + size / 2f);
        int left = (int)Math.Round(center - size / 2f);
        int top = (int)Math.Round(y - HeroHeight * scale * .55f - size / 2f);
        return new Rectangle(Math.Max(workArea.Left, Math.Min(left, workArea.Right - size)),
            Math.Max(workArea.Top, Math.Min(top, workArea.Bottom - size)), size, size);
    }

    private void PlaceCarried()
    {
        var position = HeldBlockBounds();
        if (position.IntersectsWith(GetBrowserBounds()) || Platforms().Any(item => item.Bounds.IntersectsWith(position)))
        {
            Say("这里已有方块，移到空处再按 F");
            return;
        }
        var result = DesktopItems.Position(carried, identity, position.Location, scale);
        if (result == DesktopPlacement.Missing)
        {
            Drop();
            Say("桌面项目已变化，无法放下");
            return;
        }
        LocalBlock last;
        Point source = carried.Bounds.Location;
        if (localBlocks.TryGetValue(carried.Key, out last))
        {
            source = last.Source;
            last.Dispose();
            localBlocks.Remove(carried.Key);
        }
        if (result != DesktopPlacement.Moved)
        {
            localBlocks.Add(carried.Key, new LocalBlock { Source = source, Position = position.Location, Icon = carriedIcon });
            carriedIcon = null;
            Say(result == DesktopPlacement.AutoArrange ? "桌面开启了自动排列，方块已在本局移位" : "方块已在本局移位");
        }
        Drop();
        RefreshDesktop();
        nextRead = clock.ElapsedMilliseconds + 350;
    }

    private static Bitmap GetItemIcon(string path)
    {
        if (Directory.Exists(path)) return null;
        try
        {
            using (var icon = Icon.ExtractAssociatedIcon(path))
                return icon == null ? null : icon.ToBitmap();
        }
        catch (ArgumentException) { return null; }
        catch (ExternalException) { return null; }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    private void OpenItem(DesktopItem target)
    {
        // Resolve the path again from Explorer before performing the user action.
        if (!DesktopItems.Read(scale).Any(item => item.Key == target.Key && item.Path == target.Path))
        {
            Say("桌面项目已移动");
            return;
        }
        try { Process.Start(new ProcessStartInfo(target.Path) { UseShellExecute = true, Verb = "open", ErrorDialog = false }); }
        catch (System.ComponentModel.Win32Exception) { Say("Windows 无法打开这个项目"); }
        catch (InvalidOperationException) { Say("Windows 无法打开这个项目"); }
    }

    private void ConfirmRecycle()
    {
        var target = carried;
        string expected = identity;
        string name = target.Name;
        Drop();
        if (!DesktopItems.Read(scale).Any(item => item.Key == target.Key && item.Path == target.Path && item.CanRecycle) ||
            !Recycle.Send(target.Path, expected))
        {
            Say("项目已变化，或 Windows 无法将其移入回收站");
            return;
        }
        nextRead = 0;
        Say("已把「" + name + "」扔进 Windows 回收站，可在回收站还原");
    }

    private void Say(string message) { notice = message; noticeUntil = clock.ElapsedMilliseconds + 3400; }

    private void PresentOverlay()
    {
        if (OtherAppIsForeground())
        {
            if (Visible) Hide();
            return;
        }
        try
        {
            var stage = CurrentStage;
            var label = GetLabel();
            var labelBounds = GetLabelBounds(label);
            using (var shape = BuildPaintRegion(stage, labelBounds))
            using (var identity = new Matrix())
            {
                var rectangles = shape.GetRegionScans(identity);
                if (rectangles.Length == 0)
                {
                    if (Visible) Hide();
                    return;
                }
                var extents = rectangles.Aggregate(RectangleF.Union);
                var view = Rectangle.FromLTRB((int)Math.Floor(extents.Left), (int)Math.Floor(extents.Top),
                    (int)Math.Ceiling(extents.Right), (int)Math.Ceiling(extents.Bottom));
                var surfaceSize = overlay == null ? Size.Empty : overlay.Size;
                // Round up to reuse the bitmap as the character and windows move.
                const int tile = 64;
                var size = new Size((view.Width + tile - 1) / tile * tile, (view.Height + tile - 1) / tile * tile);
                if (size != surfaceSize)
                {
                    if (overlay != null) overlay.Dispose();
                    overlay = null;
                    overlay = new LayeredSurface(size);
                }
                shape.Translate(-view.Left, -view.Top);
                overlay.Present(Handle, view.Location, shape,
                    graphics => PaintOverlay(graphics, view.Location, stage, label, labelBounds));
                if (!Visible) Show();
            }
        }
        catch (System.ComponentModel.Win32Exception error)
        {
            Console.Error.WriteLine(error.Message);
            Close();
        }
    }

    private Region BuildPaintRegion(RectangleF stage, RectangleF labelBounds)
    {
        var shape = new Region();
        shape.MakeEmpty();
        if (!outside) shape.Union(RectangleF.FromLTRB(stage.Left, Floor(stage) - 3 * scale, stage.Right, Floor(stage) + 3 * scale));
        shape.Union(RectangleF.FromLTRB(Center(stage) - HalfGap * scale, stage.Bottom - 6 * scale,
            Center(stage) + HalfGap * scale, stage.Bottom));
        shape.Union(HeroBounds());
        int margin = (int)Math.Ceiling(6 * scale);
        if (carried != null) shape.Union(Rectangle.Inflate(HeldBlockBounds(), margin, margin));
        if (!labelBounds.IsEmpty) shape.Union(labelBounds);
        if (outside)
        {
            foreach (var block in Platforms()) shape.Union(Rectangle.Inflate(block.Bounds, margin, margin));
            var bin = RecycleBin;
            shape.Union(Rectangle.Inflate(bin.Bounds, margin, margin));
            shape.Union(RecycleBinLabel(bin));
        }
        shape.Intersect(screenBounds);
        var browserBounds = GetBrowserBounds();
        using (var inBrowser = shape.Clone())
        {
            inBrowser.Intersect(browserBounds);
            shape.Exclude(browserBounds);
            // Windows behind the browser can cover desktop elements, but not the game inside it.
            bool aboveBrowser = true;
            EnumWindows(delegate(IntPtr window, IntPtr data)
            {
                if (window == browser) aboveBrowser = false;
                else if (window != Handle && IsWindowVisible(window) && !IsIconic(window) &&
                    !IsDesktopWindow(window) && !IsCloaked(window) && !IsTransparentOverlay(window))
                {
                    var occupied = WindowBounds(window);
                    shape.Exclude(occupied);
                    if (aboveBrowser) inBrowser.Exclude(occupied);
                }
                return true;
            }, IntPtr.Zero);
            shape.Union(inBrowser);
        }
        return shape;
    }

    private RectangleF HeroBounds()
    {
        return new RectangleF(x - HeroHeight * scale / 2, y - HeroHeight * scale, HeroHeight * scale, HeroHeight * scale);
    }

    private void PaintOverlay(Graphics g, Point origin, RectangleF rect, string label, RectangleF labelBounds)
    {
        g.TranslateTransform(-origin.X, -origin.Y);
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        if (!outside)
        {
            using (var beam = new Pen(Sky, 4 * scale))
            {
                g.DrawLine(beam, rect.Left, Floor(rect), Center(rect) - HalfGap * scale, Floor(rect));
                g.DrawLine(beam, Center(rect) + HalfGap * scale, Floor(rect), rect.Right, Floor(rect));
            }
        }
        using (var marker = new Pen(returned ? Color.PaleGreen : Gold, 4 * scale))
            g.DrawLine(marker, Center(rect) - HalfGap * scale, rect.Bottom - 3 * scale, Center(rect) + HalfGap * scale, rect.Bottom - 3 * scale);
        if (outside)
        {
            g.ExcludeClip(GetBrowserBounds());
            foreach (var item in items)
            {
                if (!item.CanCarry || (carried != null && carried.Key == item.Key)) continue;
                LocalBlock local;
                bool moved = localBlocks.TryGetValue(item.Key, out local);
                bool selected = standingOn != null && standingOn.Key == item.Key;
                if (!moved && !selected) continue;
                PaintItem(g, item, item.Bounds, moved ? local.Icon : null, moved, selected);
            }
            var bin = RecycleBin;
            PaintRecycleBin(g, bin, RecycleBinLabel(bin));
        }
        if (sprite != null)
        {
            var target = HeroBounds();
            if (facing > 0) g.DrawImage(sprite, target);
            else g.DrawImage(sprite, new[] { new PointF(target.Right, target.Top), new PointF(target.Left, target.Top), new PointF(target.Right, target.Bottom) });
        }
        if (carried != null)
            PaintItem(g, carried, HeldBlockBounds(), carriedIcon, true, true);
        if (!labelBounds.IsEmpty) PaintLabel(g, label, labelBounds);
    }

    private string GetLabel()
    {
        if (clock.ElapsedMilliseconds < noticeUntil) return notice;
        if (!HasNativeControl() && (!browserFocused || clock.ElapsedMilliseconds - lastInput >= 1200))
            return "已暂停 · 点击角色继续";
        if (!outside) return null;
        if (carried != null)
        {
            string held = carried.Shortcut ? "快捷方式「" + carried.Name + "」" : "「" + carried.Name + "」";
            if (!carried.CanRecycle) return "抱着" + held + "   F 放下";
            bool atBin = IsAtRecycleBin();
            if (atBin) return "F 把" + held + "扔进回收站";
            return "抱着" + held + "   F 放下";
        }
        if (focused == null) return null;
        if (standingOn != null && standingOn.Key == focused.Key && focused.CanCarry)
            return focused.Name + "   F 抱起方块   E 打开";
        if (focused.Key == RecycleBinKey || focused.Bin) return RecycleBinName;
        if (focused.Path == null) return focused.Name;
        return focused.Name + "   E 打开" + (focused.CanCarry ? "   F 抱起" : "");
    }

    private void PaintItem(Graphics g, DesktopItem item, Rectangle bounds, Bitmap icon, bool lifted, bool selected)
    {
        if (lifted)
        {
            PaintLiftShadow(g, bounds);
            if (icon != null) g.DrawImage(icon, bounds);
            else
            {
                var area = bounds;
                int inset = Math.Max(2, (int)Math.Round(3 * scale));
                area.Inflate(-inset, -inset);
                PaintPlaceholder(g, area, item != null && item.Folder);
            }
        }
        if (selected) PaintRing(g, bounds, Gold);
    }

    private void PaintLiftShadow(Graphics g, Rectangle bounds)
    {
        float height = Math.Max(3f, 7 * scale);
        using (var shadow = new SolidBrush(Color.FromArgb(55, 15, 21, 34)))
            g.FillEllipse(shadow, bounds.Left + bounds.Width * .12f, bounds.Bottom - height, bounds.Width * .76f, height);
    }

    private void PaintRing(Graphics g, Rectangle bounds, Color color)
    {
        float inflate = 3 * scale;
        var rect = new RectangleF(bounds.Left - inflate, bounds.Top - inflate,
            bounds.Width + 2 * inflate, bounds.Height + 2 * inflate);
        using (var path = RoundedRectangle(rect, Math.Max(4f, 8 * scale)))
        using (var glow = new Pen(Color.FromArgb(55, color), Math.Max(4f, 6 * scale)))
        using (var ring = new Pen(Color.FromArgb(235, color), Math.Max(1.5f, 2 * scale)))
        {
            g.DrawPath(glow, path);
            g.DrawPath(ring, path);
        }
    }

    private static GraphicsPath RoundedRectangle(RectangleF rect, float radius)
    {
        var path = new GraphicsPath();
        float diameter = Math.Max(1f, Math.Min(radius * 2, Math.Min(rect.Width, rect.Height)));
        path.AddArc(rect.Left, rect.Top, diameter, diameter, 180, 90);
        path.AddArc(rect.Right - diameter, rect.Top, diameter, diameter, 270, 90);
        path.AddArc(rect.Right - diameter, rect.Bottom - diameter, diameter, diameter, 0, 90);
        path.AddArc(rect.Left, rect.Bottom - diameter, diameter, diameter, 90, 90);
        path.CloseFigure();
        return path;
    }

    private void PaintPlaceholder(Graphics g, Rectangle area, bool folder)
    {
        if (area.Width < 4 || area.Height < 4) return;
        int line = Math.Max(1, (int)Math.Round(2 * scale));
        using (var pen = new Pen(Ink, line))
        {
            if (folder)
            {
                int tab = Math.Max(2 * line, area.Height / 6);
                var tabArea = new Rectangle(area.Left + 2 * line, area.Top + tab / 2, Math.Max(6 * line, area.Width / 2), tab);
                var body = new Rectangle(area.Left + 2 * line, area.Top + tab, area.Width - 4 * line, area.Height - tab - 2 * line);
                using (var brush = new SolidBrush(Gold))
                {
                    g.FillRectangle(brush, tabArea);
                    g.FillRectangle(brush, body);
                }
                g.DrawRectangle(pen, tabArea);
                g.DrawRectangle(pen, body);
                return;
            }
            var sheet = new Rectangle(area.Left + area.Width / 4, area.Top + line, area.Width / 2, area.Height - 2 * line);
            if (sheet.Width < 2 || sheet.Height < 2) return;
            using (var brush = new SolidBrush(Color.White))
                g.FillRectangle(brush, sheet);
            g.DrawRectangle(pen, sheet);
            int corner = Math.Max(3, sheet.Width / 3);
            g.DrawLine(pen, sheet.Right - corner, sheet.Top, sheet.Right, sheet.Top + corner);
            using (var text = new Pen(Color.FromArgb(110, 15, 21, 34), Math.Max(1f, line / 2f)))
            {
                for (int i = 0; i < 3; i++)
                {
                    int yLine = sheet.Top + sheet.Height * (i + 2) / 6;
                    g.DrawLine(text, sheet.Left + 3 * line, yLine, sheet.Right - 3 * line, yLine);
                }
            }
        }
    }

    private void PaintRecycleBin(Graphics g, DesktopItem bin, RectangleF label)
    {
        PaintBinIcon(g, bin.Bounds, focused != null && focused.Key == RecycleBinKey);
        PaintBinLabel(g, RecycleBinFont, RecycleBinName, label, scale);
    }

    internal static void PaintBinIcon(Graphics g, Rectangle bounds, bool selected)
    {
        float k = bounds.Width / 48f;
        float left = bounds.Left, top = bounds.Top;
        var smoothing = g.SmoothingMode;
        var offset = g.PixelOffsetMode;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        try
        {
            float line = Math.Max(1.1f, 2.2f * k);
            using (var shadow = new SolidBrush(Color.FromArgb(selected ? 80 : 42, 15, 21, 34)))
                g.FillEllipse(shadow, left + 8 * k, top + 40 * k, 32 * k, 5 * k);

            using (var pen = new Pen(Ink, line))
                g.DrawArc(pen, left + 18 * k, top + 3 * k, 12 * k, 12 * k, 190, 160);

            var lid = new RectangleF(left + 6 * k, top + 9 * k, 36 * k, 5 * k);
            using (var path = RoundedBar(lid))
            using (var brush = new LinearGradientBrush(new PointF(0, lid.Top), new PointF(0, lid.Bottom),
                Color.FromArgb(253, 224, 71), Color.FromArgb(245, 158, 11)))
            using (var pen = new Pen(Ink, line))
            {
                g.FillPath(brush, path);
                g.DrawPath(pen, path);
            }

            using (var body = new GraphicsPath())
            {
                body.AddLine(left + 10 * k, top + 15 * k, left + 38 * k, top + 15 * k);
                body.AddLine(left + 35.5f * k, top + 41 * k, left + 12.5f * k, top + 41 * k);
                body.CloseFigure();
                using (var brush = new LinearGradientBrush(new PointF(left + 10 * k, top + 15 * k),
                    new PointF(left + 38 * k, top + 41 * k), Color.FromArgb(250, 253, 255), Color.FromArgb(125, 211, 252)))
                    g.FillPath(brush, body);
                using (var pen = new Pen(Ink, line)) g.DrawPath(pen, body);
            }

            using (var rib = new Pen(Color.FromArgb(110, 15, 21, 34), Math.Max(1f, 1.2f * k)))
            {
                g.DrawLine(rib, left + 18 * k, top + 19 * k, left + 17 * k, top + 38 * k);
                g.DrawLine(rib, left + 24 * k, top + 19 * k, left + 24 * k, top + 39 * k);
                g.DrawLine(rib, left + 30 * k, top + 19 * k, left + 31 * k, top + 38 * k);
            }
        }
        finally
        {
            g.SmoothingMode = smoothing;
            g.PixelOffsetMode = offset;
        }
    }

    internal static void PaintBinLabel(Graphics g, Font font, string text, RectangleF tag, float scale)
    {
        using (var shadow = new SolidBrush(Color.FromArgb(185, 8, 18, 30)))
        using (var fill = new SolidBrush(Color.White))
        using (var format = new StringFormat())
        {
            format.Alignment = StringAlignment.Center;
            format.LineAlignment = StringAlignment.Center;
            format.FormatFlags = StringFormatFlags.NoWrap;
            var offsets = new[] { new PointF(-1.2f, 0), new PointF(1.2f, 0), new PointF(0, -1.2f), new PointF(0, 1.6f) };
            foreach (var point in offsets)
            {
                var shifted = new RectangleF(tag.Left + point.X * scale, tag.Top + point.Y * scale, tag.Width, tag.Height);
                g.DrawString(text, font, shadow, shifted, format);
            }
            g.DrawString(text, font, fill, tag, format);
        }
    }

    private static GraphicsPath RoundedBar(RectangleF rect)
    {
        var path = new GraphicsPath();
        float diameter = rect.Height;
        path.AddArc(rect.Left, rect.Top, diameter, diameter, 90, 180);
        path.AddArc(rect.Right - diameter, rect.Top, diameter, diameter, 270, 180);
        path.CloseFigure();
        return path;
    }

    private RectangleF GetLabelBounds(string label)
    {
        if (String.IsNullOrEmpty(label)) return RectangleF.Empty;
        int maxWidth = Math.Min(screenBounds.Width - 20, (int)(410 * scale));
        var size = TextRenderer.MeasureText(label, font, new Size(maxWidth, 0), TextFormatFlags.WordBreak);
        float width = Math.Min(maxWidth, size.Width) + 14;
        float height = size.Height + 16;
        float left = Math.Max(screenBounds.Left + 2, Math.Min(screenBounds.Right - width - 2, x - width / 2));
        float top = Math.Max(screenBounds.Top, y - HeroHeight * scale - height - 7);
        return new RectangleF(left, top, width, height);
    }

    private void PaintLabel(Graphics g, string label, RectangleF tag)
    {
        using (var fill = new SolidBrush(Ink))
        using (var text = new SolidBrush(Color.White))
        {
            g.FillRectangle(fill, tag);
            g.DrawString(label, font, text, new RectangleF(tag.Left + 7, tag.Top + 4, tag.Width - 14, tag.Height - 5));
            if (holdAt >= 0)
            {
                using (var progress = new SolidBrush(Gold))
                    g.FillRectangle(progress, tag.Left, tag.Bottom - 3, tag.Width * Math.Min(1f, (clock.ElapsedMilliseconds - holdAt) / (float)HoldMs), 3);
            }
        }
    }

    protected override void WndProc(ref Message message)
    {
        const int HitTest = 0x84;
        if (message.Msg == HitTest && positioned)
        {
            int p = message.LParam.ToInt32();
            int px = (short)(p & 0xffff), py = (short)(p >> 16);
            bool hero = Math.Abs(px - x) <= HeroHeight * scale / 2 && py >= y - HeroHeight * scale && py <= y;
            message.Result = new IntPtr(hero ? 1 : -1);
            return;
        }
        base.WndProc(ref message);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        RestoreBrowserWindow();
        base.OnFormClosed(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            timer.Dispose();
            font.Dispose();
            if (binFont != null) binFont.Dispose();
            Drop();
            foreach (var block in localBlocks.Values) block.Dispose();
            localBlocks.Clear();
            if (sprite != null) sprite.Dispose();
            if (overlay != null) overlay.Dispose();
        }
        base.Dispose(disposing);
    }

    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr hwnd);
    private delegate bool EnumWindow(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindow callback, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out NativeRect rect);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out NativeRect rect, int size);
    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")]
    private static extern int GetDwmFlag(IntPtr hwnd, int attribute, out int value, int size);

    private static bool IsCloaked(IntPtr window)
    {
        int cloaked;
        return GetDwmFlag(window, 14, out cloaked, sizeof(int)) == 0 && cloaked != 0;
    }

    private static bool IsTransparentOverlay(IntPtr window)
    {
        const int ExStyle = -20, Transparent = 0x20, UseAlpha = 0x2;
        int style = GetWindowLong(window, ExStyle);
        if ((style & LayeredSurface.WindowStyle) == 0) return false;
        if ((style & Transparent) != 0) return true;

        uint colorKey, flags;
        byte alpha;
        return GetLayeredWindowAttributes(window, out colorKey, out alpha, out flags) && (flags & UseAlpha) != 0 && alpha == 0;
    }

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")]
    private static extern bool GetLayeredWindowAttributes(IntPtr window, out uint colorKey, out byte alpha, out uint flags);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] private static extern bool MoveWindow(IntPtr hwnd, int x, int y, int width, int height, bool repaint);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
}
