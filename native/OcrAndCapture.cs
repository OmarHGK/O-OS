using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace OosBridge
{
    internal sealed class OcrAndCapture
    {
        private const uint SHGFI_SYSICONINDEX = 0x000004000;
        private const uint SHGFI_USEFILEATTRIBUTES = 0x000000010;
        private const uint FILE_ATTRIBUTE_NORMAL = 0x00000080;
        private const int SHIL_EXTRALARGE = 0x2;
        private const int SHIL_JUMBO = 0x4;
        private const int ILD_TRANSPARENT = 0x00000001;
        private const uint PW_RENDERFULLCONTENT = 0x00000002;

        private static readonly Guid IID_IImageList = new Guid("46EB5926-582E-4017-9FDF-E8998DAA0950");

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct SHFILEINFO
        {
            public IntPtr hIcon;
            public int iIcon;
            public uint dwAttributes;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string szDisplayName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)]
            public string szTypeName;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

        [ComImport]
        [Guid("46EB5926-582E-4017-9FDF-E8998DAA0950")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IImageList
        {
            [PreserveSig] int Add(IntPtr hbmImage, IntPtr hbmMask, ref int pi);
            [PreserveSig] int ReplaceIcon(int i, IntPtr hicon, ref int pi);
            [PreserveSig] int SetOverlayImage(int iImage, int iOverlay);
            [PreserveSig] int Replace(int i, IntPtr hbmImage, IntPtr hbmMask);
            [PreserveSig] int AddMasked(IntPtr hbmImage, int crMask, ref int pi);
            [PreserveSig] int Draw(IntPtr pimldp);
            [PreserveSig] int Remove(int i);
            [PreserveSig] int GetIcon(int i, int flags, out IntPtr picon);
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);

        [DllImport("shell32.dll", EntryPoint = "#727")]
        private static extern int SHGetImageList(int iImageList, ref Guid riid, out IImageList ppv);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool DestroyIcon(IntPtr hIcon);

        [DllImport("user32.dll")]
        private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);

        private readonly string _iconCacheDir;

        public OcrAndCapture()
        {
            _iconCacheDir = BridgeUtil.GetAppDataSubdir("icon-cache");
        }

        public string GetCachedIconPathIfExists(string targetPath, int size)
        {
            if (string.IsNullOrWhiteSpace(targetPath)) return null;
            string p = BuildCachePath(targetPath, size);
            return File.Exists(p) ? p : null;
        }

        public string ExtractIcon(string targetPath, int size)
        {
            if (string.IsNullOrWhiteSpace(targetPath)) return null;
            int normalizedSize = size == 48 ? 48 : 256;
            string cachePath = BuildCachePath(targetPath, normalizedSize);

            if (File.Exists(cachePath))
            {
                try
                {
                    if (new FileInfo(cachePath).Length > 0) return cachePath;
                }
                catch { }
            }

            try
            {
                using (Bitmap bmp = ExtractShellIconBitmap(targetPath, normalizedSize))
                {
                    if (bmp != null)
                    {
                        string tmp = cachePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
                        bmp.Save(tmp, ImageFormat.Png);
                        try
                        {
                            if (File.Exists(cachePath)) File.Delete(cachePath);
                            File.Move(tmp, cachePath);
                        }
                        catch
                        {
                            try { File.Delete(tmp); } catch { }
                        }
                        if (File.Exists(cachePath)) return cachePath;
                    }
                }
            }
            catch
            {
            }

            // Fallback: ExtractAssociatedIcon
            try
            {
                if (File.Exists(targetPath))
                {
                    using (Icon ico = Icon.ExtractAssociatedIcon(targetPath))
                    {
                        if (ico != null)
                        {
                            using (Bitmap bmp = ico.ToBitmap())
                            {
                                bmp.Save(cachePath, ImageFormat.Png);
                                return cachePath;
                            }
                        }
                    }
                }
            }
            catch
            {
            }

            return null;
        }

        private static Bitmap ExtractShellIconBitmap(string path, int size)
        {
            SHFILEINFO shfi = new SHFILEINFO();
            uint flags = SHGFI_SYSICONINDEX;
            if (!File.Exists(path) && !Directory.Exists(path))
            {
                flags |= SHGFI_USEFILEATTRIBUTES;
            }

            IntPtr res = SHGetFileInfo(path, FILE_ATTRIBUTE_NORMAL, ref shfi, (uint)Marshal.SizeOf(typeof(SHFILEINFO)), flags);
            if (res == IntPtr.Zero && shfi.iIcon == 0)
            {
                return null;
            }

            int shil = size <= 48 ? SHIL_EXTRALARGE : SHIL_JUMBO;
            Guid iid = IID_IImageList;
            IImageList imgList = null;
            IntPtr hIcon = IntPtr.Zero;

            try
            {
                int hr = SHGetImageList(shil, ref iid, out imgList);
                if (hr != 0 || imgList == null)
                {
                    hr = SHGetImageList(SHIL_EXTRALARGE, ref iid, out imgList);
                    if (hr != 0 || imgList == null) return null;
                }

                hr = imgList.GetIcon(shfi.iIcon, ILD_TRANSPARENT, out hIcon);
                if (hr != 0 || hIcon == IntPtr.Zero) return null;

                using (Icon ico = Icon.FromHandle(hIcon))
                {
                    Bitmap raw = ico.ToBitmap();
                    if (shil == SHIL_JUMBO)
                    {
                        Bitmap cropped = TrimTinyTopLeftJumbo(raw);
                        if (!ReferenceEquals(cropped, raw))
                        {
                            raw.Dispose();
                            return cropped;
                        }
                    }
                    return raw;
                }
            }
            finally
            {
                if (hIcon != IntPtr.Zero) DestroyIcon(hIcon);
                if (imgList != null) Marshal.ReleaseComObject(imgList);
            }
        }

        private static Bitmap TrimTinyTopLeftJumbo(Bitmap raw)
        {
            // Windows 10 SHIL_JUMBO puts legacy 32/48px icons in the top-left corner of a 256x256 canvas.
            if (raw.Width < 128 || raw.Height < 128) return raw;

            int maxX = 0;
            int maxY = 0;
            for (int y = 0; y < raw.Height; y += 4)
            {
                for (int x = 0; x < raw.Width; x += 4)
                {
                    if (raw.GetPixel(x, y).A > 12)
                    {
                        if (x > maxX) maxX = x;
                        if (y > maxY) maxY = y;
                    }
                }
            }

            if (maxX > 0 && maxY > 0 && maxX < 72 && maxY < 72)
            {
                int side = Math.Max(maxX + 4, maxY + 4);
                if (side > 64) side = 64;
                if (side < 32) side = 32;
                var crop = new Bitmap(side, side, PixelFormat.Format32bppArgb);
                using (var g = Graphics.FromImage(crop))
                {
                    g.DrawImage(raw, new Rectangle(0, 0, side, side), new Rectangle(0, 0, side, side), GraphicsUnit.Pixel);
                }
                return crop;
            }
            return raw;
        }

        private string BuildCachePath(string targetPath, int size)
        {
            string key = targetPath.Trim().ToLowerInvariant() + "|" + size;
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(key));
                var sb = new StringBuilder(32);
                for (int i = 0; i < 16; i++) sb.Append(hash[i].ToString("x2"));
                return Path.Combine(_iconCacheDir, sb.ToString() + ".png");
            }
        }

        public string CaptureWindowThumbnail(IntPtr hwnd, int maxWidth, int maxHeight)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return null;
            if (maxWidth <= 0) maxWidth = 360;
            if (maxHeight <= 0) maxHeight = 220;

            try
            {
                WindowManager.RECT rect = WindowManager.GetBestWindowRect(hwnd);
                int w = rect.Width;
                int h = rect.Height;
                if (w < 16 || h < 16) return null;

                using (var full = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                {
                    bool captured = false;
                    using (var g = Graphics.FromImage(full))
                    {
                        IntPtr hdc = g.GetHdc();
                        try
                        {
                            captured = PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT);
                            if (!captured)
                            {
                                captured = PrintWindow(hwnd, hdc, 0);
                            }
                        }
                        finally
                        {
                            g.ReleaseHdc(hdc);
                        }
                    }

                    if (!captured) return null;

                    double scale = Math.Min((double)maxWidth / w, (double)maxHeight / h);
                    if (scale > 1.0) scale = 1.0;
                    int tw = Math.Max(1, (int)Math.Round(w * scale));
                    int th = Math.Max(1, (int)Math.Round(h * scale));

                    using (var thumb = new Bitmap(tw, th, PixelFormat.Format24bppRgb))
                    {
                        using (var g = Graphics.FromImage(thumb))
                        {
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.CompositingQuality = CompositingQuality.HighQuality;
                            g.DrawImage(full, 0, 0, tw, th);
                        }

                        using (var ms = new MemoryStream())
                        {
                            ImageCodecInfo jpg = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.MimeType == "image/jpeg");
                            if (jpg != null)
                            {
                                using (var ep = new EncoderParameters(1))
                                {
                                    ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 82L);
                                    thumb.Save(ms, jpg, ep);
                                }
                                return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
                            }
                            else
                            {
                                thumb.Save(ms, ImageFormat.Png);
                                return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                            }
                        }
                    }
                }
            }
            catch
            {
                return null;
            }
        }

        public Dictionary<string, object> CaptureRegionOcr(bool copyToClipboard, Action<string> setClipboardText)
        {
            Rectangle selected = Rectangle.Empty;
            bool cancelled = true;

            try
            {
                using (var form = new SnipOverlayForm())
                {
                    if (form.ShowDialog() == DialogResult.OK && form.SelectedRegion.Width >= 8 && form.SelectedRegion.Height >= 8)
                    {
                        selected = form.SelectedRegion;
                        cancelled = false;
                    }
                }
            }
            catch
            {
                cancelled = true;
            }

            if (cancelled)
            {
                return new Dictionary<string, object>
                {
                    { "text", string.Empty },
                    { "lines", new List<string>() },
                    { "copiedToClipboard", false },
                    { "cancelled", true }
                };
            }

            using (var bmp = new Bitmap(selected.Width, selected.Height, PixelFormat.Format32bppArgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(selected.Left, selected.Top, 0, 0, selected.Size, CopyPixelOperation.SourceCopy);
                }

                return RunWinRtOcr(bmp, copyToClipboard, setClipboardText);
            }
        }

        private static Dictionary<string, object> RunWinRtOcr(Bitmap bmp, bool copyToClipboard, Action<string> setClipboardText)
        {
            var lines = new List<string>();
            string fullText = string.Empty;
            string language = string.Empty;
            bool copied = false;

            try
            {
                var engine = OcrEngine.TryCreateFromUserProfileLanguages();
                if (engine != null)
                {
                    if (engine.RecognizerLanguage != null)
                    {
                        language = engine.RecognizerLanguage.LanguageTag;
                    }

                    using (var pngMs = new MemoryStream())
                    {
                        bmp.Save(pngMs, ImageFormat.Png);
                        byte[] pngBytes = pngMs.ToArray();

                        using (var ras = new InMemoryRandomAccessStream())
                        {
                            using (var dw = new DataWriter(ras.GetOutputStreamAt(0)))
                            {
                                dw.WriteBytes(pngBytes);
                                WinRtAwait.Wait(dw.StoreAsync(), 8000);
                                WinRtAwait.Wait(dw.FlushAsync(), 8000);
                                dw.DetachStream();
                            }

                            var decoder = WinRtAwait.Wait(BitmapDecoder.CreateAsync(ras), 8000);
                            using (var softBmp = WinRtAwait.Wait(decoder.GetSoftwareBitmapAsync(), 8000))
                            {
                                var ocrRes = WinRtAwait.Wait(engine.RecognizeAsync(softBmp), 15000);
                                if (ocrRes != null)
                                {
                                    fullText = ocrRes.Text ?? string.Empty;
                                    if (ocrRes.Lines != null)
                                    {
                                        foreach (var line in ocrRes.Lines)
                                        {
                                            if (line != null && !string.IsNullOrEmpty(line.Text))
                                            {
                                                lines.Add(line.Text);
                                            }
                                        }
                                    }
                                    if (lines.Count > 0)
                                    {
                                        fullText = string.Join(Environment.NewLine, lines.ToArray());
                                    }
                                }
                            }
                        }
                    }
                }
            }
            catch
            {
            }

            if (copyToClipboard && !string.IsNullOrEmpty(fullText) && setClipboardText != null)
            {
                try
                {
                    setClipboardText(fullText);
                    copied = true;
                }
                catch { }
            }

            return new Dictionary<string, object>
            {
                { "text", fullText },
                { "lines", lines },
                { "language", language },
                { "copiedToClipboard", copied },
                { "cancelled", false }
            };
        }

        public Dictionary<string, object> PickColor(bool copyToClipboard, Action<string> setClipboardText)
        {
            Color picked = Color.Empty;
            bool cancelled = true;

            try
            {
                Rectangle vScreen = SystemInformation.VirtualScreen;
                using (var snapshot = new Bitmap(vScreen.Width, vScreen.Height, PixelFormat.Format24bppRgb))
                {
                    using (var g = Graphics.FromImage(snapshot))
                    {
                        g.CopyFromScreen(vScreen.Left, vScreen.Top, 0, 0, vScreen.Size, CopyPixelOperation.SourceCopy);
                    }

                    using (var form = new ColorPickerOverlayForm(snapshot, vScreen))
                    {
                        if (form.ShowDialog() == DialogResult.OK)
                        {
                            picked = form.PickedColor;
                            cancelled = false;
                        }
                    }
                }
            }
            catch
            {
                // Fallback direct GetCursorPos + GetPixel sample
                try
                {
                    POINT pt;
                    if (GetCursorPos(out pt))
                    {
                        IntPtr hdc = GetDC(IntPtr.Zero);
                        if (hdc != IntPtr.Zero)
                        {
                            uint pixel = GetPixel(hdc, pt.X, pt.Y);
                            ReleaseDC(IntPtr.Zero, hdc);
                            picked = Color.FromArgb((int)(pixel & 0xFF), (int)((pixel >> 8) & 0xFF), (int)((pixel >> 16) & 0xFF));
                            cancelled = false;
                        }
                    }
                }
                catch { }
            }

            if (cancelled)
            {
                return new Dictionary<string, object>
                {
                    { "hex", "#000000" },
                    { "rgb", new Dictionary<string, object> { { "r", 0 }, { "g", 0 }, { "b", 0 } } },
                    { "copiedToClipboard", false },
                    { "cancelled", true }
                };
            }

            string hex = string.Format("#{0:X2}{1:X2}{2:X2}", picked.R, picked.G, picked.B);
            bool copied = false;
            if (copyToClipboard && setClipboardText != null)
            {
                try
                {
                    setClipboardText(hex);
                    copied = true;
                }
                catch { }
            }

            return new Dictionary<string, object>
            {
                { "hex", hex },
                { "rgb", new Dictionary<string, object> { { "r", (int)picked.R }, { "g", (int)picked.G }, { "b", (int)picked.B } } },
                { "copiedToClipboard", copied },
                { "cancelled", false }
            };
        }

        private sealed class SnipOverlayForm : Form
        {
            private Point _start;
            private Point _current;
            private bool _dragging;
            public Rectangle SelectedRegion { get; private set; }

            public SnipOverlayForm()
            {
                Rectangle vs = SystemInformation.VirtualScreen;
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                Bounds = vs;
                TopMost = true;
                ShowInTaskbar = false;
                DoubleBuffered = true;
                BackColor = Color.FromArgb(14, 16, 22);
                Opacity = 0.28;
                Cursor = Cursors.Cross;
                KeyPreview = true;
            }

            protected override void OnKeyDown(KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape)
                {
                    DialogResult = DialogResult.Cancel;
                    Close();
                }
                base.OnKeyDown(e);
            }

            protected override void OnMouseDown(MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Right)
                {
                    DialogResult = DialogResult.Cancel;
                    Close();
                    return;
                }
                if (e.Button == MouseButtons.Left)
                {
                    _dragging = true;
                    _start = e.Location;
                    _current = e.Location;
                    Invalidate();
                }
                base.OnMouseDown(e);
            }

            protected override void OnMouseMove(MouseEventArgs e)
            {
                if (_dragging)
                {
                    _current = e.Location;
                    Invalidate();
                }
                base.OnMouseMove(e);
            }

            protected override void OnMouseUp(MouseEventArgs e)
            {
                if (_dragging && e.Button == MouseButtons.Left)
                {
                    _dragging = false;
                    Rectangle local = GetNormalizedRect(_start, e.Location);
                    SelectedRegion = new Rectangle(Left + local.Left, Top + local.Top, local.Width, local.Height);
                    DialogResult = (local.Width >= 8 && local.Height >= 8) ? DialogResult.OK : DialogResult.Cancel;
                    Close();
                }
                base.OnMouseUp(e);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                base.OnPaint(e);
                if (_dragging)
                {
                    Rectangle r = GetNormalizedRect(_start, _current);
                    using (var pen = new Pen(Color.FromArgb(10, 132, 255), 2f))
                    using (var brush = new SolidBrush(Color.FromArgb(60, 10, 132, 255)))
                    {
                        e.Graphics.FillRectangle(brush, r);
                        e.Graphics.DrawRectangle(pen, r);
                    }
                }
            }

            private static Rectangle GetNormalizedRect(Point a, Point b)
            {
                return new Rectangle(
                    Math.Min(a.X, b.X),
                    Math.Min(a.Y, b.Y),
                    Math.Abs(a.X - b.X),
                    Math.Abs(a.Y - b.Y));
            }
        }

        private sealed class ColorPickerOverlayForm : Form
        {
            private readonly Bitmap _snapshot;
            private readonly Rectangle _vScreen;
            private Point _mousePos;
            public Color PickedColor { get; private set; }

            public ColorPickerOverlayForm(Bitmap snapshot, Rectangle vScreen)
            {
                _snapshot = snapshot;
                _vScreen = vScreen;
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                Bounds = vScreen;
                TopMost = true;
                ShowInTaskbar = false;
                DoubleBuffered = true;
                Cursor = Cursors.Cross;
                KeyPreview = true;
                _mousePos = new Point(Cursor.Position.X - vScreen.Left, Cursor.Position.Y - vScreen.Top);
            }

            protected override void OnKeyDown(KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape)
                {
                    DialogResult = DialogResult.Cancel;
                    Close();
                }
                base.OnKeyDown(e);
            }

            protected override void OnMouseMove(MouseEventArgs e)
            {
                _mousePos = e.Location;
                Invalidate();
                base.OnMouseMove(e);
            }

            protected override void OnMouseDown(MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Right)
                {
                    DialogResult = DialogResult.Cancel;
                    Close();
                    return;
                }
                if (e.Button == MouseButtons.Left)
                {
                    PickedColor = SampleSafe(e.X, e.Y);
                    DialogResult = DialogResult.OK;
                    Close();
                }
                base.OnMouseDown(e);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                Graphics g = e.Graphics;
                g.DrawImageUnscaled(_snapshot, 0, 0);

                Color c = SampleSafe(_mousePos.X, _mousePos.Y);
                string hex = string.Format("#{0:X2}{1:X2}{2:X2}", c.R, c.G, c.B);

                int loupeSize = 96;
                int offsetX = _mousePos.X + 20;
                int offsetY = _mousePos.Y + 20;
                if (offsetX + loupeSize > Width) offsetX = _mousePos.X - loupeSize - 20;
                if (offsetY + loupeSize + 28 > Height) offsetY = _mousePos.Y - loupeSize - 40;

                // Magnified 11x11 pixel grid around cursor
                int sampleRad = 5;
                Rectangle srcRect = new Rectangle(
                    Math.Max(0, Math.Min(_snapshot.Width - 11, _mousePos.X - sampleRad)),
                    Math.Max(0, Math.Min(_snapshot.Height - 11, _mousePos.Y - sampleRad)),
                    11,
                    11);
                Rectangle dstRect = new Rectangle(offsetX, offsetY, loupeSize, loupeSize);

                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(_snapshot, dstRect, srcRect, GraphicsUnit.Pixel);

                using (var borderPen = new Pen(Color.White, 2f))
                {
                    g.DrawRectangle(borderPen, dstRect);
                }

                // Center crosshair pixel box
                int cell = loupeSize / 11;
                using (var centerPen = new Pen(Color.FromArgb(10, 132, 255), 2f))
                {
                    g.DrawRectangle(centerPen, offsetX + 5 * cell, offsetY + 5 * cell, cell, cell);
                }

                // HEX pill below loupe
                Rectangle pillRect = new Rectangle(offsetX, offsetY + loupeSize + 4, loupeSize, 24);
                using (var pillBg = new SolidBrush(Color.FromArgb(225, 16, 18, 26)))
                using (var swatch = new SolidBrush(c))
                using (var font = new Font("Consolas", 9.5f, FontStyle.Bold))
                {
                    g.FillRectangle(pillBg, pillRect);
                    g.FillRectangle(swatch, offsetX + 5, offsetY + loupeSize + 9, 14, 14);
                    g.DrawString(hex, font, Brushes.White, offsetX + 24, offsetY + loupeSize + 8);
                }
            }

            private Color SampleSafe(int x, int y)
            {
                int cx = Math.Max(0, Math.Min(_snapshot.Width - 1, x));
                int cy = Math.Max(0, Math.Min(_snapshot.Height - 1, y));
                return _snapshot.GetPixel(cx, cy);
            }
        }
    }
}
