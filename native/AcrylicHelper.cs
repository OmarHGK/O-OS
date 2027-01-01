using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace OosBridge
{
    internal sealed class AcrylicHelper
    {
        private const int WCA_ACCENT_POLICY = 19;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1 = 19;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const uint SPI_GETDESKWALLPAPER = 0x0073;
        private const int COLOR_DESKTOP = 1;

        private enum AccentState
        {
            ACCENT_DISABLED = 0,
            ACCENT_ENABLE_GRADIENT = 1,
            ACCENT_ENABLE_TRANSPARENTGRADIENT = 2,
            ACCENT_ENABLE_BLURBEHIND = 3,
            ACCENT_ENABLE_ACRYLICBLURBEHIND = 4,
            ACCENT_INVALID_STATE = 5
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct AccentPolicy
        {
            public AccentState AccentState;
            public uint AccentFlags;
            public uint GradientColor;
            public uint AnimationId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct WindowCompositionAttributeData
        {
            public int Attribute;
            public IntPtr Data;
            public int SizeOfData;
        }

        [DllImport("user32.dll")]
        private static extern int SetWindowCompositionAttribute(IntPtr hwnd, ref WindowCompositionAttributeData data);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, StringBuilder pvParam, uint fWinIni);

        [DllImport("user32.dll")]
        private static extern uint GetSysColor(int nIndex);

        private sealed class SavedAccent
        {
            public AccentState State;
            public uint AbgrColor;
        }

        private readonly object _lock = new object();
        private readonly Dictionary<IntPtr, SavedAccent> _savedAccents = new Dictionary<IntPtr, SavedAccent>();

        public bool ApplyAcrylic(IntPtr hwnd, string tintColor, string accentStateName)
        {
            if (hwnd == IntPtr.Zero) return false;

            AccentState state = ParseAccentState(accentStateName);
            uint abgr = ParseTintToAbgr(tintColor, 0x9912141Au); // subtle obsidian default

            bool ok = SetAccentInternal(hwnd, state, abgr);
            if (ok)
            {
                lock (_lock)
                {
                    _savedAccents[hwnd] = new SavedAccent { State = state, AbgrColor = abgr };
                }
            }
            return ok;
        }

        public bool SetAcrylicDragSafe(IntPtr hwnd, bool dragActive)
        {
            if (hwnd == IntPtr.Zero) return false;

            SavedAccent saved = null;
            lock (_lock)
            {
                _savedAccents.TryGetValue(hwnd, out saved);
            }

            if (dragActive)
            {
                // Pause Win10 Acrylic during drag to eliminate desktop compositor stutter.
                uint color = saved != null ? saved.AbgrColor : 0xCC12141Au;
                return SetAccentInternal(hwnd, AccentState.ACCENT_ENABLE_BLURBEHIND, color);
            }
            else
            {
                if (saved != null)
                {
                    return SetAccentInternal(hwnd, saved.State, saved.AbgrColor);
                }
                return SetAccentInternal(hwnd, AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND, 0x9912141Au);
            }
        }

        public bool SetDarkTitlebar(IntPtr hwnd, bool enabled)
        {
            if (hwnd == IntPtr.Zero) return false;
            int val = enabled ? 1 : 0;
            int hr = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref val, Marshal.SizeOf(typeof(int)));
            if (hr != 0)
            {
                hr = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1, ref val, Marshal.SizeOf(typeof(int)));
            }
            return hr == 0;
        }

        public Dictionary<string, object> GetWallpaperLuminance()
        {
            string wallpaperPath = GetCurrentWallpaperPath();
            double topLum = 0.14;
            double bottomLum = 0.14;
            double overallLum = 0.14;

            if (!string.IsNullOrEmpty(wallpaperPath) && File.Exists(wallpaperPath))
            {
                try
                {
                    using (var fs = new FileStream(wallpaperPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    using (var img = Image.FromStream(fs, false, false))
                    using (var bmp = new Bitmap(img, new Size(96, 54)))
                    {
                        double topSum = 0;
                        int topCount = 0;
                        double botSum = 0;
                        int botCount = 0;
                        double allSum = 0;
                        int allCount = 0;

                        int topEnd = Math.Max(1, (int)(bmp.Height * 0.18));
                        int botStart = Math.Min(bmp.Height - 1, (int)(bmp.Height * 0.82));

                        for (int y = 0; y < bmp.Height; y++)
                        {
                            for (int x = 0; x < bmp.Width; x++)
                            {
                                Color c = bmp.GetPixel(x, y);
                                double lum = (0.2126 * c.R + 0.7152 * c.G + 0.0722 * c.B) / 255.0;
                                allSum += lum;
                                allCount++;
                                if (y < topEnd)
                                {
                                    topSum += lum;
                                    topCount++;
                                }
                                if (y >= botStart)
                                {
                                    botSum += lum;
                                    botCount++;
                                }
                            }
                        }

                        if (allCount > 0) overallLum = allSum / allCount;
                        if (topCount > 0) topLum = topSum / topCount;
                        if (botCount > 0) bottomLum = botSum / botCount;
                    }
                }
                catch
                {
                    SampleDesktopColorFallback(out topLum, out bottomLum, out overallLum);
                }
            }
            else
            {
                SampleDesktopColorFallback(out topLum, out bottomLum, out overallLum);
            }

            // Bright wallpaper => denser obsidian glass; dark wallpaper => lighter crystalline glass
            double recommendedAlpha = 0.50 + overallLum * 0.30;
            if (recommendedAlpha < 0.44) recommendedAlpha = 0.44;
            if (recommendedAlpha > 0.84) recommendedAlpha = 0.84;

            return new Dictionary<string, object>
            {
                { "wallpaperPath", wallpaperPath ?? string.Empty },
                { "topLuminance", Math.Round(topLum, 4) },
                { "bottomLuminance", Math.Round(bottomLum, 4) },
                { "overallLuminance", Math.Round(overallLum, 4) },
                { "recommendedGlassAlpha", Math.Round(recommendedAlpha, 3) }
            };
        }

        private static void SampleDesktopColorFallback(out double topLum, out double bottomLum, out double overallLum)
        {
            uint col = GetSysColor(COLOR_DESKTOP);
            byte r = (byte)(col & 0xFF);
            byte g = (byte)((col >> 8) & 0xFF);
            byte b = (byte)((col >> 16) & 0xFF);
            double lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;
            topLum = lum;
            bottomLum = lum;
            overallLum = lum;
        }

        private static string GetCurrentWallpaperPath()
        {
            try
            {
                var sb = new StringBuilder(1024);
                if (SystemParametersInfo(SPI_GETDESKWALLPAPER, (uint)sb.Capacity, sb, 0))
                {
                    return sb.ToString().TrimEnd('\0');
                }
            }
            catch
            {
            }
            return string.Empty;
        }

        private static AccentState ParseAccentState(string name)
        {
            if (string.IsNullOrEmpty(name)) return AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND;
            switch (name.Trim().ToLowerInvariant())
            {
                case "acrylic":
                    return AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND;
                case "blur":
                    return AccentState.ACCENT_ENABLE_BLURBEHIND;
                case "transparent":
                    return AccentState.ACCENT_ENABLE_TRANSPARENTGRADIENT;
                case "disabled":
                    return AccentState.ACCENT_DISABLED;
                default:
                    return AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND;
            }
        }

        private static uint ParseTintToAbgr(string hex, uint fallbackAbgr)
        {
            if (string.IsNullOrWhiteSpace(hex)) return fallbackAbgr;
            string s = hex.Trim();
            if (s.StartsWith("#")) s = s.Substring(1);
            else if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase)) s = s.Substring(2);

            try
            {
                if (s.Length == 6)
                {
                    byte r = byte.Parse(s.Substring(0, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte g = byte.Parse(s.Substring(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte b = byte.Parse(s.Substring(4, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte a = 0xAA;
                    return ((uint)a << 24) | ((uint)b << 16) | ((uint)g << 8) | r;
                }
                if (s.Length == 8)
                {
                    // Interpret #AARRGGBB (standard Win32 / CSS-ARGB hex)
                    byte a = byte.Parse(s.Substring(0, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte r = byte.Parse(s.Substring(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte g = byte.Parse(s.Substring(4, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte b = byte.Parse(s.Substring(6, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    // Acrylic requires alpha >= 1 to render tint cleanly on Win10 19045
                    if (a == 0) a = 1;
                    return ((uint)a << 24) | ((uint)b << 16) | ((uint)g << 8) | r;
                }
            }
            catch
            {
            }
            return fallbackAbgr;
        }

        private static bool SetAccentInternal(IntPtr hwnd, AccentState state, uint abgrColor)
        {
            IntPtr accentPtr = IntPtr.Zero;
            try
            {
                var policy = new AccentPolicy
                {
                    AccentState = state,
                    AccentFlags = (state == AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND || state == AccentState.ACCENT_ENABLE_BLURBEHIND) ? 2u : 0u,
                    GradientColor = abgrColor,
                    AnimationId = 0
                };

                int size = Marshal.SizeOf(typeof(AccentPolicy));
                accentPtr = Marshal.AllocHGlobal(size);
                Marshal.StructureToPtr(policy, accentPtr, false);

                var data = new WindowCompositionAttributeData
                {
                    Attribute = WCA_ACCENT_POLICY,
                    Data = accentPtr,
                    SizeOfData = size
                };

                int res = SetWindowCompositionAttribute(hwnd, ref data);
                return res != 0;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (accentPtr != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(accentPtr);
                }
            }
        }
    }
}
