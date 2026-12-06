param(
    [int]$IdleTimeoutMs = 60000
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Web.Extensions

$csharp = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace DshNotifyOverlay
{
    internal static class NativeMethods
    {
        public const int WS_EX_TOPMOST = 0x00000008;
        public const int WS_EX_TOOLWINDOW = 0x00000080;
        public const int WS_EX_LAYERED = 0x00080000;
        public const int WS_EX_NOACTIVATE = 0x08000000;
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_SHOWWINDOW = 0x0040;
        public const int SW_SHOW = 5;
        public const int SW_RESTORE = 9;
        public const byte AC_SRC_OVER = 0x00;
        public const byte AC_SRC_ALPHA = 0x01;
        public const int ULW_ALPHA = 0x02;
        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT
        {
            public int X;
            public int Y;
            public POINT(int x, int y) { X = x; Y = y; }
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SIZE
        {
            public int CX;
            public int CY;
            public SIZE(int cx, int cy) { CX = cx; CY = cy; }
        }

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        public struct BLENDFUNCTION
        {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pptSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);

        [DllImport("user32.dll")]
        public static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        public static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        public static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteObject(IntPtr hObject);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        private static Bitmap _cachedAppIcon;
        private static bool _iconLoaded;

        public static Bitmap GetAppIcon(int parentPid)
        {
            if (_iconLoaded) return _cachedAppIcon;
            _iconLoaded = true;
            string exePath = null;
            if (parentPid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById(parentPid))
                    {
                        if (p != null && p.MainModule != null) exePath = p.MainModule.FileName;
                    }
                }
                catch { }
            }
            if (string.IsNullOrEmpty(exePath))
            {
                try
                {
                    Process[] procs = Process.GetProcessesByName("DeepSeek Harness");
                    try
                    {
                        for (int i = 0; i < procs.Length; i++)
                        {
                            try
                            {
                                if (procs[i].MainModule != null)
                                {
                                    exePath = procs[i].MainModule.FileName;
                                    break;
                                }
                            }
                            catch { }
                        }
                    }
                    finally
                    {
                        for (int i = 0; i < procs.Length; i++) { try { procs[i].Dispose(); } catch { } }
                    }
                }
                catch { }
            }
            if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath))
            {
                try
                {
                    using (Icon ico = Icon.ExtractAssociatedIcon(exePath))
                    {
                        if (ico != null)
                        {
                            _cachedAppIcon = ico.ToBitmap();
                        }
                    }
                }
                catch { }
            }
            return _cachedAppIcon;
        }

        public static void EnableDpiAwareness()
        {
            try
            {
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        public static void EnsureTopMost(IntPtr handle)
        {
            if (handle == IntPtr.Zero) return;
            SetWindowPos(handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }

        public static void ApplyLayeredBitmap(IntPtr hWnd, Bitmap bitmap, int left, int top)
        {
            if (hWnd == IntPtr.Zero || bitmap == null) return;
            IntPtr screenDc = GetDC(IntPtr.Zero);
            IntPtr memDc = CreateCompatibleDC(screenDc);
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;
            try
            {
                hBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
                oldBitmap = SelectObject(memDc, hBitmap);
                SIZE size = new SIZE(bitmap.Width, bitmap.Height);
                POINT src = new POINT(0, 0);
                POINT dst = new POINT(left, top);
                BLENDFUNCTION blend = new BLENDFUNCTION
                {
                    BlendOp = AC_SRC_OVER,
                    BlendFlags = 0,
                    SourceConstantAlpha = 255,
                    AlphaFormat = AC_SRC_ALPHA
                };
                UpdateLayeredWindow(hWnd, screenDc, ref dst, ref size, memDc, ref src, 0, ref blend, ULW_ALPHA);
            }
            finally
            {
                if (oldBitmap != IntPtr.Zero) SelectObject(memDc, oldBitmap);
                if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
                if (memDc != IntPtr.Zero) DeleteDC(memDc);
                if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
            }
        }

        public static void ActivateHarnessWindow(int parentPid)
        {
            IntPtr target = FindHarnessWindow(parentPid);
            if (target == IntPtr.Zero) return;

            try
            {
                bool visible = IsWindowVisible(target);
                bool iconic = IsIconic(target);
                IntPtr fg = GetForegroundWindow();

                if (visible && !iconic && fg == target) return;

                if (iconic)
                {
                    ShowWindow(target, SW_RESTORE);
                }
                else if (!visible)
                {
                    ShowWindow(target, SW_SHOW);
                }

                uint curThread = GetCurrentThreadId();
                uint fgPid;
                uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
                uint targetPid;
                uint targetThread = GetWindowThreadProcessId(target, out targetPid);

                bool attachedFg = false;
                bool attachedTarget = false;
                try
                {
                    if (fgThread != 0 && fgThread != curThread)
                    {
                        attachedFg = AttachThreadInput(curThread, fgThread, true);
                    }
                    if (targetThread != 0 && targetThread != curThread && targetThread != fgThread)
                    {
                        attachedTarget = AttachThreadInput(curThread, targetThread, true);
                    }
                    BringWindowToTop(target);
                    SetForegroundWindow(target);
                }
                finally
                {
                    if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
                    if (attachedFg) AttachThreadInput(curThread, fgThread, false);
                }
            }
            catch { }
        }

        private static IntPtr FindChromeWindowForPid(uint targetPid)
        {
            IntPtr visibleMatch = IntPtr.Zero;
            IntPtr hiddenMatch = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid != targetPid) return true;
                StringBuilder cls = new StringBuilder(64);
                GetClassName(hWnd, cls, cls.Capacity);
                if (cls.ToString() == "Chrome_WidgetWin_1")
                {
                    if (IsWindowVisible(hWnd))
                    {
                        visibleMatch = hWnd;
                        return false;
                    }
                    if (hiddenMatch == IntPtr.Zero) hiddenMatch = hWnd;
                }
                return true;
            }, IntPtr.Zero);
            return visibleMatch != IntPtr.Zero ? visibleMatch : hiddenMatch;
        }

        private static IntPtr FindHarnessWindow(int parentPid)
        {
            if (parentPid > 0)
            {
                IntPtr byParent = FindChromeWindowForPid((uint)parentPid);
                if (byParent != IntPtr.Zero) return byParent;
            }

            try
            {
                Process[] procs = Process.GetProcessesByName("DeepSeek Harness");
                try
                {
                    for (int i = 0; i < procs.Length; i++)
                    {
                        IntPtr found = FindChromeWindowForPid((uint)procs[i].Id);
                        if (found != IntPtr.Zero) return found;
                    }
                }
                finally
                {
                    for (int i = 0; i < procs.Length; i++) { try { procs[i].Dispose(); } catch { } }
                }
            }
            catch { }

            return IntPtr.Zero;
        }
    }

    internal sealed class ThemePalette
    {
        public Color Background;
        public Color HoverBackground;
        public Color Border;
        public Color TitleText;
        public Color BodyText;
        public Color MetaText;
        public Color CloseHoverBackground;
        public Color Accent;
        public Color BadgeFill;
        public Color ShadowColor;
        public Color ActionButtonFill;
        public Color ActionButtonHover;
        public Color BrandFallback;

        public static ThemePalette Create(string theme, string kind)
        {
            bool light = string.Equals(theme, "light", StringComparison.OrdinalIgnoreCase);
            ThemePalette p = new ThemePalette();
            if (light)
            {
                p.Background = Color.FromArgb(255, 255, 255, 255);
                p.HoverBackground = Color.FromArgb(255, 249, 250, 251);
                p.Border = Color.FromArgb(20, 15, 17, 21);
                p.TitleText = Color.FromArgb(255, 15, 17, 21);
                p.BodyText = Color.FromArgb(255, 92, 98, 106);
                p.MetaText = Color.FromArgb(255, 134, 140, 148);
                p.CloseHoverBackground = Color.FromArgb(255, 241, 243, 245);
                p.ShadowColor = Color.FromArgb(20, 15, 17, 21);
                p.ActionButtonFill = Color.FromArgb(255, 241, 243, 245);
                p.ActionButtonHover = Color.FromArgb(255, 231, 234, 240);
                p.BrandFallback = Color.FromArgb(255, 65, 118, 230);
            }
            else
            {
                p.Background = Color.FromArgb(255, 42, 43, 46);
                p.HoverBackground = Color.FromArgb(255, 50, 51, 55);
                p.Border = Color.FromArgb(26, 255, 255, 255);
                p.TitleText = Color.FromArgb(255, 248, 250, 252);
                p.BodyText = Color.FromArgb(255, 180, 185, 194);
                p.MetaText = Color.FromArgb(255, 136, 142, 152);
                p.CloseHoverBackground = Color.FromArgb(255, 66, 68, 74);
                p.ShadowColor = Color.FromArgb(42, 0, 0, 0);
                p.ActionButtonFill = Color.FromArgb(255, 58, 60, 65);
                p.ActionButtonHover = Color.FromArgb(255, 72, 75, 82);
                p.BrandFallback = Color.FromArgb(255, 102, 152, 255);
            }

            if (string.Equals(kind, "error", StringComparison.OrdinalIgnoreCase))
            {
                p.Accent = light ? Color.FromArgb(255, 220, 38, 38) : Color.FromArgb(255, 242, 90, 90);
                p.BadgeFill = light ? Color.FromArgb(255, 254, 236, 236) : Color.FromArgb(255, 74, 42, 44);
            }
            else if (string.Equals(kind, "approval", StringComparison.OrdinalIgnoreCase))
            {
                p.Accent = light ? Color.FromArgb(255, 217, 119, 6) : Color.FromArgb(255, 247, 173, 49);
                p.BadgeFill = light ? Color.FromArgb(255, 254, 243, 224) : Color.FromArgb(255, 66, 56, 39);
            }
            else if (string.Equals(kind, "question", StringComparison.OrdinalIgnoreCase))
            {
                p.Accent = light ? Color.FromArgb(255, 65, 118, 230) : Color.FromArgb(255, 122, 170, 255);
                p.BadgeFill = light ? Color.FromArgb(255, 235, 242, 254) : Color.FromArgb(255, 45, 56, 76);
            }
            else
            {
                p.Accent = light ? Color.FromArgb(255, 22, 163, 74) : Color.FromArgb(255, 78, 209, 126);
                p.BadgeFill = light ? Color.FromArgb(255, 232, 250, 239) : Color.FromArgb(255, 39, 62, 48);
            }
            return p;
        }
    }

    internal sealed class ToastItem
    {
        public string Key;
        public string Id;
        public string SessionId;
        public string Kind;
        public string Badge;
        public string Title;
        public string Body;
        public string TimeText;
        public bool Persistent;
        public string Theme;
        public string Locale;
        public int ParentPid;
        public int RemainingMs;
    }

    internal abstract class LayeredNoActivateForm : Form
    {
        protected float ScaleFactor = 1.0f;
        protected int ShadowPad;
        private int _lastX;
        private int _lastY;
        private bool _rendered;
        protected bool SurfaceDirty = true;

        public int VisualWidth { get { return Width - ShadowPad * 2; } }
        public int VisualHeight { get { return Height - ShadowPad * 2; } }

        protected LayeredNoActivateForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            TopMost = true;
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_TOPMOST
                    | NativeMethods.WS_EX_TOOLWINDOW
                    | NativeMethods.WS_EX_LAYERED
                    | NativeMethods.WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected int Px(float logical)
        {
            return (int)Math.Round(logical * ScaleFactor);
        }

        protected void RefreshScale()
        {
            using (Graphics g = CreateGraphics())
            {
                ScaleFactor = Math.Max(1.0f, g.DpiX / 96.0f);
            }
            ShadowPad = Px(10);
        }

        protected static GraphicsPath RoundedRect(RectangleF bounds, float radius)
        {
            float d = Math.Min(radius * 2f, Math.Min(bounds.Width, bounds.Height));
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        protected void DrawSoftShadow(Graphics g, RectangleF cardRect, float radius, Color baseShadow)
        {
            int layers = 3;
            for (int i = layers; i >= 1; i--)
            {
                float spread = Px(i * 1.4f);
                float yOffset = Px(i * 0.9f);
                int alpha = Math.Max(2, (int)Math.Round(baseShadow.A * (1.0 - (double)i / (layers + 1.2)) * 0.42));
                RectangleF r = new RectangleF(
                    cardRect.X - spread * 0.8f,
                    cardRect.Y - spread * 0.25f + yOffset,
                    cardRect.Width + spread * 1.6f,
                    cardRect.Height + spread * 1.2f
                );
                using (GraphicsPath sp = RoundedRect(r, radius + spread * 0.4f))
                using (SolidBrush sb = new SolidBrush(Color.FromArgb(alpha, baseShadow.R, baseShadow.G, baseShadow.B)))
                {
                    g.FillPath(sb, sp);
                }
            }
        }

        // Pixel-center 1px stroke so HighQuality offset mode renders a crisp hairline.
        protected static void DrawHairlineBorder(Graphics g, RectangleF cardRect, float radius, Color borderColor)
        {
            RectangleF borderRect = new RectangleF(cardRect.X + 0.5f, cardRect.Y + 0.5f, cardRect.Width - 1f, cardRect.Height - 1f);
            using (GraphicsPath borderPath = RoundedRect(borderRect, Math.Max(1f, radius - 0.5f)))
            using (Pen borderPen = new Pen(borderColor, 1f))
            {
                g.DrawPath(borderPen, borderPath);
            }
        }

        // Render native ClearType text via an opaque 24bppRgb scratch bitmap and copy into 32bppPArgb (preserving Alpha=255).
        protected static void DrawClearTypeText(Graphics target, string text, Font font, Rectangle rect, Color foreColor, Color backColor, TextFormatFlags flags)
        {
            if (string.IsNullOrEmpty(text) || rect.Width <= 0 || rect.Height <= 0) return;
            using (Bitmap scratch = new Bitmap(rect.Width, rect.Height, PixelFormat.Format24bppRgb))
            {
                using (Graphics sg = Graphics.FromImage(scratch))
                {
                    sg.Clear(backColor);
                    TextRenderer.DrawText(sg, text, font, new Rectangle(0, 0, rect.Width, rect.Height), foreColor, backColor, flags);
                }
                CompositingMode prev = target.CompositingMode;
                target.CompositingMode = CompositingMode.SourceCopy;
                target.DrawImageUnscaled(scratch, rect.X, rect.Y);
                target.CompositingMode = prev;
            }
        }

        protected abstract void RenderSurface(Graphics g, RectangleF cardRect);

        protected void RedrawLayered()
        {
            if (IsDisposed || Width <= 0 || Height <= 0) return;
            if (!IsHandleCreated) CreateHandle();
            using (Bitmap bmp = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.Transparent);
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;

                    RectangleF cardRect = new RectangleF(
                        ShadowPad,
                        ShadowPad,
                        Width - ShadowPad * 2,
                        Height - ShadowPad * 2
                    );
                    RenderSurface(g, cardRect);
                }
                NativeMethods.ApplyLayeredBitmap(Handle, bmp, _lastX, _lastY);
                _rendered = true;
                SurfaceDirty = false;
            }
        }

        public void ShowVisualAt(int visualX, int visualY)
        {
            int nextX = visualX - ShadowPad;
            int nextY = visualY - ShadowPad;
            bool moved = nextX != _lastX || nextY != _lastY;
            _lastX = nextX;
            _lastY = nextY;
            if (moved || !Visible)
            {
                Location = new Point(_lastX, _lastY);
            }
            if (!Visible)
            {
                Show();
            }
            if (!_rendered || SurfaceDirty)
            {
                RedrawLayered();
            }
            NativeMethods.SetWindowPos(Handle, NativeMethods.HWND_TOPMOST, _lastX, _lastY, Width, Height, NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
        }
    }

    internal sealed class ToastCardForm : LayeredNoActivateForm
    {
        private ToastItem _item;
        private bool _hoverCard;
        private bool _hoverClose;
        private Rectangle _cardHitRect;
        private Rectangle _closeRect;
        private readonly Action<ToastItem> _onClick;
        private readonly Action<ToastItem> _onDismiss;

        public bool IsHovered { get { return _hoverCard; } }
        public ToastItem Item { get { return _item; } }

        public ToastCardForm(ToastItem item, Action<ToastItem> onClick, Action<ToastItem> onDismiss)
        {
            _item = item;
            _onClick = onClick;
            _onDismiss = onDismiss;
            RefreshScale();
            int cardW = Px(368);
            int cardH = Px(116);
            Width = cardW + ShadowPad * 2;
            Height = cardH + ShadowPad * 2;
            _cardHitRect = new Rectangle(ShadowPad, ShadowPad, cardW, cardH);
            _closeRect = new Rectangle(ShadowPad + cardW - Px(33), ShadowPad + Px(11), Px(22), Px(22));
        }

        public void UpdateItem(ToastItem item)
        {
            _item = item;
            SurfaceDirty = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            bool inCard = _cardHitRect.Contains(e.Location);
            bool overClose = _closeRect.Contains(e.Location);
            if (_hoverCard != inCard || _hoverClose != overClose)
            {
                _hoverCard = inCard;
                _hoverClose = overClose;
                Cursor = inCard ? Cursors.Hand : Cursors.Default;
                RedrawLayered();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (_hoverCard || _hoverClose)
            {
                _hoverCard = false;
                _hoverClose = false;
                Cursor = Cursors.Default;
                RedrawLayered();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            if (!_cardHitRect.Contains(e.Location)) return;
            if (_closeRect.Contains(e.Location))
            {
                _onDismiss(_item);
            }
            else
            {
                _onClick(_item);
            }
        }

        protected override void RenderSurface(Graphics g, RectangleF cardRect)
        {
            ThemePalette pal = ThemePalette.Create(_item.Theme, _item.Kind);
            Color cardBg = _hoverCard ? pal.HoverBackground : pal.Background;
            float radius = Px(12);

            DrawSoftShadow(g, cardRect, radius, pal.ShadowColor);

            using (GraphicsPath bgPath = RoundedRect(cardRect, radius))
            using (SolidBrush bgBrush = new SolidBrush(cardBg))
            {
                g.FillPath(bgBrush, bgPath);
            }
            DrawHairlineBorder(g, cardRect, radius, pal.Border);

            int padX = Px(15);
            int left = (int)cardRect.X + padX;
            int topY = (int)cardRect.Y + Px(12);
            int headerH = Px(20);

            using (Font brandFont = new Font("Microsoft YaHei UI", Px(11.5f), FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font badgeFont = new Font("Microsoft YaHei UI", Px(11f), FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font titleFont = new Font("Microsoft YaHei UI", Px(13.5f), FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font bodyFont = new Font("Microsoft YaHei UI", Px(12.5f), FontStyle.Regular, GraphicsUnit.Pixel))
            using (SolidBrush accentBrush = new SolidBrush(pal.Accent))
            using (SolidBrush badgeBgBrush = new SolidBrush(pal.BadgeFill))
            {
                // App identity: DeepSeek Harness icon + name + timestamp
                int iconSize = Px(16);
                int iconY = topY + (headerH - iconSize) / 2;
                Bitmap appIcon = NativeMethods.GetAppIcon(_item.ParentPid);
                if (appIcon != null)
                {
                    g.DrawImage(appIcon, new Rectangle(left, iconY, iconSize, iconSize));
                }
                else
                {
                    using (GraphicsPath iconPath = RoundedRect(new RectangleF(left, iconY, iconSize, iconSize), Px(4)))
                    using (SolidBrush fb = new SolidBrush(pal.BrandFallback))
                    {
                        g.FillPath(fb, iconPath);
                    }
                }

                string headerLabel = "DeepSeek Harness";
                if (!string.IsNullOrEmpty(_item.TimeText))
                {
                    headerLabel = headerLabel + " \u00b7 " + _item.TimeText;
                }

                // Status pill: keep SourceCopy text strictly inside the flat span so rounded arcs stay sharp.
                string badgeText = _item.Badge ?? "";
                TextFormatFlags singleFlags = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
                TextFormatFlags measureFlags = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
                Size badgeMeasured = TextRenderer.MeasureText(badgeText, badgeFont, new Size(Px(160), headerH), measureFlags);
                int dotSize = Px(6);
                int pillH = headerH;
                int pillPadL = Px(9);
                int dotGap = Px(5);
                int pillPadR = Math.Max(Px(10), (int)Math.Ceiling(pillH / 2.0));
                int badgeTextW = badgeMeasured.Width + Px(4);
                int pillW = Math.Min(Px(140), pillPadL + dotSize + dotGap + badgeTextW + pillPadR);
                int pillX = _closeRect.Left - pillW - Px(6);
                RectangleF pillRect = new RectangleF(pillX, topY, pillW, pillH);
                using (GraphicsPath pillPath = RoundedRect(pillRect, pillH / 2f))
                {
                    g.FillPath(badgeBgBrush, pillPath);
                }
                g.FillEllipse(accentBrush, pillX + pillPadL, topY + (pillH - dotSize) / 2f, dotSize, dotSize);
                int badgeTextX = pillX + pillPadL + dotSize + dotGap;
                int availBadgeW = Math.Max(1, pillX + pillW - pillPadR - badgeTextX);
                Rectangle badgeTextRect = new Rectangle(badgeTextX, topY + Px(1), availBadgeW, Math.Max(1, pillH - Px(2)));
                DrawClearTypeText(g, badgeText, badgeFont, badgeTextRect, pal.Accent, pal.BadgeFill, singleFlags);

                int brandX = left + iconSize + Px(7);
                int brandW = Math.Max(1, pillX - brandX - Px(8));
                DrawClearTypeText(g, headerLabel, brandFont, new Rectangle(brandX, topY, brandW, headerH), pal.MetaText, cardBg, singleFlags);

                // Close button
                if (_hoverClose)
                {
                    using (GraphicsPath closeBg = RoundedRect(new RectangleF(_closeRect.X, _closeRect.Y, _closeRect.Width, _closeRect.Height), Px(6)))
                    using (SolidBrush cb = new SolidBrush(pal.CloseHoverBackground))
                    {
                        g.FillPath(cb, closeBg);
                    }
                }
                using (Pen xPen = new Pen(_hoverClose ? pal.TitleText : pal.MetaText, Math.Max(1.3f, 1.3f * ScaleFactor)))
                {
                    xPen.StartCap = LineCap.Round;
                    xPen.EndCap = LineCap.Round;
                    float pad = Px(7f);
                    g.DrawLine(xPen, _closeRect.Left + pad, _closeRect.Top + pad, _closeRect.Right - pad, _closeRect.Bottom - pad);
                    g.DrawLine(xPen, _closeRect.Right - pad, _closeRect.Top + pad, _closeRect.Left + pad, _closeRect.Bottom - pad);
                }

                // Session title (1 line ClearType crisp)
                int textW = (int)cardRect.Width - padX * 2;
                int titleY = (int)cardRect.Y + Px(40);
                DrawClearTypeText(g, _item.Title ?? "", titleFont, new Rectangle(left, titleY, textW, Px(22)), pal.TitleText, cardBg, singleFlags);

                // Body summary (up to 2 full lines, TextBoxControl suppresses partial 3rd-line clipping)
                int bodyY = (int)cardRect.Y + Px(65);
                int lineH = TextRenderer.MeasureText("Ag\u4e2d", bodyFont, new Size(textW, Px(100)), measureFlags).Height;
                int maxBodyH = Math.Max(Px(20), (int)cardRect.Bottom - bodyY - Px(11));
                int bodyH = Math.Min(maxBodyH, lineH * 2 + Px(2));
                TextFormatFlags bodyFlags = TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
                DrawClearTypeText(g, _item.Body ?? "", bodyFont, new Rectangle(left, bodyY, textW, bodyH), pal.BodyText, cardBg, bodyFlags);
            }
        }
    }

    internal sealed class SummaryBarForm : LayeredNoActivateForm
    {
        private string _theme = "dark";
        private string _text = "";
        private string _clearText = "";
        private bool _hoverClear;
        private Rectangle _clearRect;
        private readonly Action _onClearAll;

        public SummaryBarForm(Action onClearAll)
        {
            _onClearAll = onClearAll;
            Cursor = Cursors.Default;
            RefreshScale();
            int barW = Px(368);
            int barH = Px(36);
            Width = barW + ShadowPad * 2;
            Height = barH + ShadowPad * 2;
            _clearRect = new Rectangle(ShadowPad + barW - Px(86), ShadowPad + Px(6), Px(76), barH - Px(12));
        }

        public void UpdateSummary(string theme, string text, string clearText)
        {
            if (_theme == theme && _text == text && _clearText == clearText) return;
            _theme = theme;
            _text = text;
            _clearText = clearText;
            SurfaceDirty = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            bool over = _clearRect.Contains(e.Location);
            if (over != _hoverClear)
            {
                _hoverClear = over;
                Cursor = over ? Cursors.Hand : Cursors.Default;
                RedrawLayered();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (_hoverClear)
            {
                _hoverClear = false;
                Cursor = Cursors.Default;
                RedrawLayered();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button == MouseButtons.Left && _clearRect.Contains(e.Location)) _onClearAll();
        }

        protected override void RenderSurface(Graphics g, RectangleF cardRect)
        {
            ThemePalette pal = ThemePalette.Create(_theme, "question");
            float radius = Px(10);
            DrawSoftShadow(g, cardRect, radius, pal.ShadowColor);

            using (GraphicsPath bgPath = RoundedRect(cardRect, radius))
            using (SolidBrush bg = new SolidBrush(pal.Background))
            {
                g.FillPath(bg, bgPath);
            }
            DrawHairlineBorder(g, cardRect, radius, pal.Border);

            Color btnBgColor = _hoverClear ? pal.ActionButtonHover : pal.ActionButtonFill;
            using (GraphicsPath btnPath = RoundedRect(new RectangleF(_clearRect.X, _clearRect.Y, _clearRect.Width, _clearRect.Height), Px(6)))
            using (SolidBrush btnBg = new SolidBrush(btnBgColor))
            {
                g.FillPath(btnBg, btnPath);
            }

            using (Font f = new Font("Microsoft YaHei UI", Px(12f), FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font fb = new Font("Microsoft YaHei UI", Px(11.5f), FontStyle.Bold, GraphicsUnit.Pixel))
            {
                TextFormatFlags leftFlags = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
                TextFormatFlags centerFlags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

                Rectangle textRect = new Rectangle((int)cardRect.X + Px(15), (int)cardRect.Y + Px(4), Math.Max(1, _clearRect.Left - (int)cardRect.X - Px(21)), (int)cardRect.Height - Px(8));
                DrawClearTypeText(g, _text, f, textRect, pal.BodyText, pal.Background, leftFlags);

                Rectangle btnTextRect = new Rectangle(_clearRect.X + Px(6), _clearRect.Y + Px(2), Math.Max(1, _clearRect.Width - Px(12)), Math.Max(1, _clearRect.Height - Px(4)));
                DrawClearTypeText(g, _clearText, fb, btnTextRect, pal.TitleText, btnBgColor, centerFlags);
            }
        }
    }

    internal sealed class ToastManager : ApplicationContext
    {
        private const int MaxVisibleCards = 4;
        private const int DefaultAutoCloseMs = 6000;
        private const int TickIntervalMs = 200;
        private const int TopMostIntervalMs = 2000;

        private readonly Control _invoker;
        private readonly List<ToastItem> _items = new List<ToastItem>();
        private readonly Dictionary<string, ToastCardForm> _cards = new Dictionary<string, ToastCardForm>();
        private SummaryBarForm _summaryBar;
        private readonly System.Windows.Forms.Timer _tickTimer;
        private readonly System.Windows.Forms.Timer _topMostTimer;
        private readonly System.Windows.Forms.Timer _idleTimer;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly object _stdoutLock = new object();
        private volatile bool _shuttingDown;

        public ToastManager(int idleTimeoutMs)
        {
            _invoker = new Control();
            _invoker.CreateControl();

            _tickTimer = new System.Windows.Forms.Timer { Interval = TickIntervalMs };
            _tickTimer.Tick += OnTick;

            _topMostTimer = new System.Windows.Forms.Timer { Interval = TopMostIntervalMs };
            _topMostTimer.Tick += OnEnsureTopMost;

            _idleTimer = new System.Windows.Forms.Timer { Interval = Math.Max(5000, idleTimeoutMs) };
            _idleTimer.Tick += delegate { Shutdown(); };
            _idleTimer.Start();

            Thread reader = new Thread(ReadStdinLoop);
            reader.IsBackground = true;
            reader.Start();

            Emit(new Dictionary<string, object> { { "type", "ready" } });
        }

        private void Emit(Dictionary<string, object> payload)
        {
            try
            {
                string line = _json.Serialize(payload);
                lock (_stdoutLock)
                {
                    Console.Out.WriteLine(line);
                    Console.Out.Flush();
                }
            }
            catch { }
        }

        private void ReadStdinLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    string captured = line;
                    if (_shuttingDown) break;
                    try
                    {
                        _invoker.BeginInvoke((MethodInvoker)delegate { HandleCommand(captured); });
                    }
                    catch
                    {
                        break;
                    }
                }
            }
            catch { }
            finally
            {
                if (!_shuttingDown)
                {
                    try { _invoker.BeginInvoke((MethodInvoker)delegate { Shutdown(); }); } catch { }
                }
            }
        }

        private static string GetStr(Dictionary<string, object> d, string key, string fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null) return Convert.ToString(v);
            return fallback;
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null)
            {
                try { return Convert.ToBoolean(v); } catch { }
            }
            return fallback;
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null)
            {
                try { return Convert.ToInt32(v); } catch { }
            }
            return fallback;
        }

        private void HandleCommand(string raw)
        {
            Dictionary<string, object> msg;
            try
            {
                msg = _json.Deserialize<Dictionary<string, object>>(raw);
            }
            catch
            {
                return;
            }
            if (msg == null) return;

            string cmd = GetStr(msg, "cmd", "");
            if (cmd == "quit")
            {
                Shutdown();
                return;
            }
            if (cmd == "dismissAll")
            {
                DismissAll(false);
                return;
            }
            if (cmd == "dismiss")
            {
                string sid = GetStr(msg, "sessionId", "");
                if (!string.IsNullOrEmpty(sid)) RemoveByKey(sid, false);
                return;
            }
            if (cmd == "show")
            {
                ShowOrUpdate(msg);
            }
        }

        private void ShowOrUpdate(Dictionary<string, object> msg)
        {
            string id = GetStr(msg, "id", Guid.NewGuid().ToString("N"));
            string sessionId = GetStr(msg, "sessionId", "");
            string key = !string.IsNullOrEmpty(sessionId) ? sessionId : ("id:" + id);
            ToastItem item = new ToastItem
            {
                Key = key,
                Id = id,
                SessionId = sessionId,
                Kind = GetStr(msg, "kind", "completed"),
                Badge = GetStr(msg, "badge", ""),
                Title = GetStr(msg, "title", ""),
                Body = GetStr(msg, "body", ""),
                TimeText = GetStr(msg, "timeText", ""),
                Persistent = GetBool(msg, "persistent", true),
                Theme = GetStr(msg, "theme", "dark"),
                Locale = GetStr(msg, "locale", "zh"),
                ParentPid = GetInt(msg, "parentPid", 0),
                RemainingMs = DefaultAutoCloseMs
            };

            int idx = -1;
            for (int i = 0; i < _items.Count; i++)
            {
                if (_items[i].Key == key) { idx = i; break; }
            }

            if (idx >= 0)
            {
                _items.RemoveAt(idx);
                _items.Add(item);
                ToastCardForm existingForm;
                if (_cards.TryGetValue(key, out existingForm))
                {
                    existingForm.UpdateItem(item);
                }
            }
            else
            {
                _items.Add(item);
            }

            LayoutVisible();
            SyncTimers();
        }

        private void OnCardClicked(ToastItem item)
        {
            RemoveByKey(item.Key, false);
            NativeMethods.ActivateHarnessWindow(item.ParentPid);
            Emit(new Dictionary<string, object>
            {
                { "type", "clicked" },
                { "sessionId", item.SessionId ?? "" }
            });
        }

        private void OnCardDismissed(ToastItem item)
        {
            RemoveByKey(item.Key, true);
        }

        private void RemoveByKey(string key, bool emitEvent)
        {
            string sessionId = "";
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                if (_items[i].Key == key)
                {
                    sessionId = _items[i].SessionId ?? "";
                    _items.RemoveAt(i);
                    break;
                }
            }

            ToastCardForm card;
            if (_cards.TryGetValue(key, out card))
            {
                _cards.Remove(key);
                try { card.Close(); card.Dispose(); } catch { }
            }

            LayoutVisible();
            SyncTimers();

            if (emitEvent)
            {
                Emit(new Dictionary<string, object>
                {
                    { "type", "dismissed" },
                    { "sessionId", sessionId }
                });
            }
        }

        private void DismissAll(bool emitEvent)
        {
            List<string> sessionIds = new List<string>();
            for (int i = 0; i < _items.Count; i++)
            {
                sessionIds.Add(_items[i].SessionId ?? "");
            }
            _items.Clear();

            foreach (ToastCardForm card in _cards.Values)
            {
                try { card.Close(); card.Dispose(); } catch { }
            }
            _cards.Clear();

            if (_summaryBar != null)
            {
                try { _summaryBar.Hide(); } catch { }
            }

            SyncTimers();

            if (emitEvent)
            {
                for (int i = 0; i < sessionIds.Count; i++)
                {
                    Emit(new Dictionary<string, object>
                    {
                        { "type", "dismissed" },
                        { "sessionId", sessionIds[i] }
                    });
                }
            }
        }

        private void LayoutVisible()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            float scale = 1.0f;
            using (Graphics g = _invoker.CreateGraphics())
            {
                scale = Math.Max(1.0f, g.DpiX / 96.0f);
            }
            int margin = (int)Math.Round(16 * scale);
            int gap = (int)Math.Round(10 * scale);
            int estCardH = (int)Math.Round(116 * scale);
            int estSummaryH = (int)Math.Round(36 * scale);
            int availH = Math.Max(estCardH, area.Height - margin * 2 - (_items.Count >= 2 ? (estSummaryH + gap) : 0));
            int maxFit = Math.Max(1, Math.Min(MaxVisibleCards, (availH + gap) / (estCardH + gap)));

            int start = Math.Max(0, _items.Count - maxFit);
            HashSet<string> visibleKeys = new HashSet<string>();
            for (int i = start; i < _items.Count; i++)
            {
                visibleKeys.Add(_items[i].Key);
            }

            List<string> toDispose = new List<string>();
            foreach (string key in _cards.Keys)
            {
                if (!visibleKeys.Contains(key)) toDispose.Add(key);
            }
            for (int i = 0; i < toDispose.Count; i++)
            {
                ToastCardForm f = _cards[toDispose[i]];
                _cards.Remove(toDispose[i]);
                try { f.Close(); f.Dispose(); } catch { }
            }

            int curBottom = area.Bottom - margin;

            for (int i = _items.Count - 1; i >= start; i--)
            {
                ToastItem item = _items[i];
                ToastCardForm card;
                if (!_cards.TryGetValue(item.Key, out card))
                {
                    card = new ToastCardForm(item, OnCardClicked, OnCardDismissed);
                    _cards[item.Key] = card;
                }
                int x = Math.Max(area.Left + margin, area.Right - margin - card.VisualWidth);
                int y = Math.Max(area.Top + margin, curBottom - card.VisualHeight);
                card.ShowVisualAt(x, y);
                curBottom = y - gap;
            }

            if (_items.Count >= 2)
            {
                if (_summaryBar == null)
                {
                    _summaryBar = new SummaryBarForm(delegate { DismissAll(true); });
                }
                ToastItem latest = _items[_items.Count - 1];
                bool en = string.Equals(latest.Locale, "en", StringComparison.OrdinalIgnoreCase);
                int hidden = Math.Max(0, _items.Count - maxFit);
                string text;
                if (hidden > 0)
                {
                    text = en ? ("+" + hidden + " more notifications") : ("\u8fd8\u6709 " + hidden + " \u6761\u901a\u77e5");
                }
                else
                {
                    text = en ? (_items.Count + " notifications") : (_items.Count + " \u6761\u901a\u77e5");
                }
                string clearText = en ? "Clear all" : "\u5168\u90e8\u6e05\u9664";
                _summaryBar.UpdateSummary(latest.Theme, text, clearText);
                int sx = Math.Max(area.Left + margin, area.Right - margin - _summaryBar.VisualWidth);
                int sy = Math.Max(area.Top + margin, curBottom - _summaryBar.VisualHeight);
                _summaryBar.ShowVisualAt(sx, sy);
            }
            else if (_summaryBar != null && _summaryBar.Visible)
            {
                _summaryBar.Hide();
            }
        }

        private void OnTick(object sender, EventArgs e)
        {
            List<string> expired = new List<string>();
            for (int i = 0; i < _items.Count; i++)
            {
                ToastItem item = _items[i];
                if (item.Persistent) continue;
                ToastCardForm card;
                if (!_cards.TryGetValue(item.Key, out card)) continue;
                if (card.IsHovered) continue;
                item.RemainingMs -= TickIntervalMs;
                if (item.RemainingMs <= 0) expired.Add(item.Key);
            }
            for (int i = 0; i < expired.Count; i++)
            {
                RemoveByKey(expired[i], true);
            }
        }

        private void OnEnsureTopMost(object sender, EventArgs e)
        {
            foreach (ToastCardForm card in _cards.Values)
            {
                if (card.Visible) NativeMethods.EnsureTopMost(card.Handle);
            }
            if (_summaryBar != null && _summaryBar.Visible)
            {
                NativeMethods.EnsureTopMost(_summaryBar.Handle);
            }
        }

        private void SyncTimers()
        {
            bool hasActive = _items.Count > 0;
            bool hasExpiring = false;
            for (int i = 0; i < _items.Count; i++)
            {
                if (!_items[i].Persistent) { hasExpiring = true; break; }
            }

            if (hasExpiring && !_tickTimer.Enabled) _tickTimer.Start();
            else if (!hasExpiring && _tickTimer.Enabled) _tickTimer.Stop();

            if (hasActive && !_topMostTimer.Enabled) _topMostTimer.Start();
            else if (!hasActive && _topMostTimer.Enabled) _topMostTimer.Stop();

            if (hasActive)
            {
                _idleTimer.Stop();
            }
            else
            {
                _idleTimer.Stop();
                _idleTimer.Start();
            }
        }

        private void Shutdown()
        {
            if (_shuttingDown) return;
            _shuttingDown = true;
            _tickTimer.Stop();
            _topMostTimer.Stop();
            _idleTimer.Stop();
            DismissAll(false);
            if (_summaryBar != null)
            {
                try { _summaryBar.Close(); _summaryBar.Dispose(); } catch { }
                _summaryBar = null;
            }
            try { _tickTimer.Dispose(); } catch { }
            try { _topMostTimer.Dispose(); } catch { }
            try { _idleTimer.Dispose(); } catch { }
            try { _invoker.Dispose(); } catch { }
            ExitThread();
        }
    }

    public static class DshNotifyHost
    {
        public static void Run(int idleTimeoutMs)
        {
            NativeMethods.EnableDpiAwareness();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new ToastManager(idleTimeoutMs));
        }
    }
}
'@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Windows.Forms, System.Drawing, System.Web.Extensions
[DshNotifyOverlay.DshNotifyHost]::Run($IdleTimeoutMs)
