using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace OosBridge
{
    internal sealed class WindowManager : IDisposable
    {
        private const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
        private const uint EVENT_SYSTEM_MINIMIZESTART = 0x0016;
        private const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
        private const uint EVENT_OBJECT_CREATE = 0x8000;
        private const uint EVENT_OBJECT_DESTROY = 0x8001;
        private const uint EVENT_OBJECT_SHOW = 0x8002;
        private const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
        private const uint EVENT_OBJECT_NAMECHANGE = 0x800C;

        private const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        private const uint WINEVENT_SKIPOWNPROCESS = 0x0002;
        private const int OBJID_WINDOW = 0;

        private const int GWL_STYLE = -16;
        private const int GWL_EXSTYLE = -20;
        private const long WS_CAPTION = 0x00C00000L;
        private const long WS_THICKFRAME = 0x00040000L;
        private const long WS_EX_TOPMOST = 0x00000008L;
        private const long WS_EX_TOOLWINDOW = 0x00000080L;
        private const long WS_EX_APPWINDOW = 0x00040000L;
        private const long WS_EX_LAYERED = 0x00080000L;
        private const long WS_EX_NOACTIVATE = 0x08000000L;

        private const uint GW_OWNER = 4;
        private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        private const int DWMWA_CLOAKED = 14;

        private const int SW_HIDE = 0;
        private const int SW_SHOWNORMAL = 1;
        private const int SW_SHOWMINIMIZED = 2;
        private const int SW_SHOWMAXIMIZED = 3;
        private const int SW_SHOWNOACTIVATE = 4;
        private const int SW_SHOW = 5;
        private const int SW_MINIMIZE = 6;
        private const int SW_RESTORE = 9;

        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_SHOWWINDOW = 0x0040;

        private const uint WM_CLOSE = 0x0010;
        private const uint LWA_ALPHA = 0x00000002;

        private const uint SPI_SETWORKAREA = 0x002F;
        private const uint SPI_GETWORKAREA = 0x0030;
        private const uint SPIF_SENDCHANGE = 0x0002;

        private const uint ABM_GETSTATE = 0x00000004;
        private const uint ABM_SETSTATE = 0x0000000A;
        private const int ABS_AUTOHIDE = 0x00000001;

        [StructLayout(LayoutKind.Sequential)]
        private struct APPBARDATA
        {
            public int cbSize;
            public IntPtr hWnd;
            public uint uCallbackMessage;
            public uint uEdge;
            public RECT rc;
            public IntPtr lParam;
        }

        [DllImport("shell32.dll", CallingConvention = CallingConvention.StdCall)]
        private static extern UIntPtr SHAppBarMessage(uint dwMessage, ref APPBARDATA pData);

        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;

            public int Width { get { return Right - Left; } }
            public int Height { get { return Bottom - Top; } }
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        private delegate void WinEventDelegate(
            IntPtr hWinEventHook,
            uint eventType,
            IntPtr hwnd,
            int idObject,
            int idChild,
            uint dwEventThread,
            uint dwmsEventTime);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool EnableWindow(IntPtr hWnd, bool bEnable);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr BeginDeferWindowPos(int nNumWindows);

        [DllImport("user32.dll")]
        private static extern IntPtr DeferWindowPos(IntPtr hWinPosInfo, IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern bool EndDeferWindowPos(IntPtr hWinPosInfo);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref RECT pvParam, uint fWinIni);

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(
            uint eventMin,
            uint eventMax,
            IntPtr hmodWinEventProc,
            WinEventDelegate lpfnWinEventProc,
            uint idProcess,
            uint idThread,
            uint dwFlags);

        [DllImport("user32.dll")]
        private static extern bool UnhookWinEvent(IntPtr hWinEventHook);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref uint lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private readonly BridgeIo _io;
        private readonly OcrAndCapture _capture;
        private readonly uint _ownPid;
        private readonly uint _parentPid;

        private readonly object _stateLock = new object();
        private readonly HashSet<IntPtr> _hiddenByWorkspace = new HashSet<IntPtr>();
        private readonly HashSet<IntPtr> _softenedWindows = new HashSet<IntPtr>();
        private RECT _originalWorkArea;
        private bool _workAreaModified;
        private bool _taskbarHidden;
        private bool _taskbarStateSaved;
        private int _originalTaskbarState;

        public bool IsOwnOrParentPid(uint pid)
        {
            if (pid == 0) return false;
            return pid == _ownPid || (_parentPid != 0 && pid == _parentPid);
        }

        private readonly List<IntPtr> _hooks = new List<IntPtr>();
        private WinEventDelegate _winEventProc;

        private long _lastLocationEmitMs;
        private IntPtr _lastLocationHwnd = IntPtr.Zero;
        private bool _lastLocationIsMax;
        private bool _lastLocationIsMin;
        private System.Threading.Timer _listChangedDebounce;
        private volatile bool _disposed;

        public WindowManager(BridgeIo io, OcrAndCapture capture, int parentPid)
        {
            _io = io;
            _capture = capture;
            _ownPid = (uint)Process.GetCurrentProcess().Id;
            _parentPid = parentPid > 0 ? (uint)parentPid : 0u;

            if (!SystemParametersInfo(SPI_GETWORKAREA, 0, ref _originalWorkArea, 0))
            {
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                _originalWorkArea = new RECT { Left = wa.Left, Top = wa.Top, Right = wa.Right, Bottom = wa.Bottom };
            }
        }

        public Dictionary<string, object> GetCurrentWorkAreaDict()
        {
            RECT current = new RECT();
            if (!SystemParametersInfo(SPI_GETWORKAREA, 0, ref current, 0))
            {
                current = _originalWorkArea;
            }
            return BridgeUtil.MakeRect(current.Left, current.Top, current.Width, current.Height);
        }

        public void InstallHooksOnCurrentMessageThread()
        {
            _winEventProc = new WinEventDelegate(OnWinEvent);

            AddHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND);
            AddHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND);
            AddHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_SHOW);
            AddHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_NAMECHANGE);
        }

        private void AddHook(uint minEvt, uint maxEvt)
        {
            IntPtr h = SetWinEventHook(minEvt, maxEvt, IntPtr.Zero, _winEventProc, 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
            if (h != IntPtr.Zero)
            {
                lock (_stateLock)
                {
                    _hooks.Add(h);
                }
            }
        }

        public void UninstallHooks()
        {
            lock (_stateLock)
            {
                foreach (IntPtr h in _hooks)
                {
                    try { UnhookWinEvent(h); } catch { }
                }
                _hooks.Clear();
            }
        }

        private void OnWinEvent(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
        {
            if (_disposed || hwnd == IntPtr.Zero || idObject != OBJID_WINDOW || idChild != 0)
                return;

            try
            {
                if (eventType == EVENT_SYSTEM_FOREGROUND)
                {
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        string cls = GetWindowClassName(hwnd);
                        if (cls == "Progman" || cls == "WorkerW")
                        {
                            Rectangle bounds = Screen.PrimaryScreen.Bounds;
                            _io.SendEvent("window.foreground", new Dictionary<string, object>
                            {
                                { "hwnd", "0x0" },
                                { "title", "Desktop" },
                                { "exe", string.Empty },
                                { "pid", 0 },
                                { "className", cls },
                                { "isMinimized", false },
                                { "isMaximized", false },
                                { "isFullscreen", false },
                                { "isVisible", true },
                                { "isForeground", true },
                                { "rect", BridgeUtil.MakeRect(bounds.Left, bounds.Top, bounds.Width, bounds.Height) }
                            });
                            return;
                        }

                        var info = BuildWindowInfo(hwnd, false, hwnd);
                        if (info != null)
                        {
                            _io.SendEvent("window.foreground", info);
                        }
                    });
                    return;
                }

                if (eventType == EVENT_OBJECT_SHOW)
                {
                    bool shouldHide;
                    lock (_stateLock) { shouldHide = _taskbarHidden; }
                    if (shouldHide)
                    {
                        string cls = GetWindowClassName(hwnd);
                        if (cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd")
                        {
                            EnableWindow(hwnd, false);
                            ShowWindowAsync(hwnd, SW_HIDE);
                            return;
                        }
                        if (cls == "Button" && string.Equals(GetWindowTitle(hwnd), "Start", StringComparison.Ordinal))
                        {
                            EnableWindow(hwnd, false);
                            ShowWindowAsync(hwnd, SW_HIDE);
                            return;
                        }
                    }
                    return;
                }

                if (eventType == EVENT_SYSTEM_MINIMIZESTART || eventType == EVENT_SYSTEM_MINIMIZEEND)
                {
                    bool isMin = eventType == EVENT_SYSTEM_MINIMIZESTART;
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        _io.SendEvent("window.minimized", new Dictionary<string, object>
                        {
                            { "hwnd", BridgeUtil.FormatHwnd(hwnd) },
                            { "isMinimized", isMin }
                        });
                    });
                    ScheduleListChanged();
                    return;
                }

                if (eventType == EVENT_OBJECT_LOCATIONCHANGE)
                {
                    long now = BridgeUtil.NowMs();
                    IntPtr fg = GetForegroundWindow();
                    if (hwnd != fg && hwnd != _lastLocationHwnd)
                        return;

                    bool isMax = IsZoomed(hwnd);
                    bool isMin = IsIconic(hwnd);
                    bool stateChanged = hwnd != _lastLocationHwnd ||
                                        isMax != _lastLocationIsMax ||
                                        isMin != _lastLocationIsMin;
                    if (!stateChanged && now - _lastLocationEmitMs < 16)
                        return;

                    _lastLocationEmitMs = now;
                    _lastLocationHwnd = hwnd;
                    _lastLocationIsMax = isMax;
                    _lastLocationIsMin = isMin;

                    RECT r = GetBestWindowRect(hwnd);
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        _io.SendEvent("window.locationChanged", new Dictionary<string, object>
                        {
                            { "hwnd", BridgeUtil.FormatHwnd(hwnd) },
                            { "rect", BridgeUtil.MakeRect(r.Left, r.Top, r.Width, r.Height) },
                            { "isMaximized", isMax },
                            { "isMinimized", isMin }
                        });
                    });
                    return;
                }

                if (eventType == EVENT_OBJECT_CREATE || eventType == EVENT_OBJECT_DESTROY || eventType == EVENT_OBJECT_NAMECHANGE)
                {
                    if (eventType == EVENT_OBJECT_DESTROY || IsTaskbarEligibleWindow(hwnd, true))
                    {
                        ScheduleListChanged();
                    }
                }
            }
            catch
            {
            }
        }

        private void ScheduleListChanged()
        {
            if (_disposed) return;
            lock (_stateLock)
            {
                if (_listChangedDebounce == null)
                {
                    _listChangedDebounce = new System.Threading.Timer(OnListChangedTimer, null, 150, Timeout.Infinite);
                }
                else
                {
                    _listChangedDebounce.Change(150, Timeout.Infinite);
                }
            }
        }

        private void OnListChangedTimer(object state)
        {
            if (_disposed) return;
            try
            {
                var list = ListWindows(false, true);
                _io.SendEvent("window.listChanged", new Dictionary<string, object>
                {
                    { "windows", list }
                });
            }
            catch
            {
            }
        }

        public List<Dictionary<string, object>> ListWindows(bool includeThumbnails, bool includeMinimized)
        {
            var results = new List<Dictionary<string, object>>();
            IntPtr fg = GetForegroundWindow();

            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                try
                {
                    if (!IsTaskbarEligibleWindow(hwnd, includeMinimized))
                        return true;

                    var info = BuildWindowInfo(hwnd, includeThumbnails, fg);
                    if (info != null)
                    {
                        results.Add(info);
                    }
                }
                catch
                {
                }
                return true;
            }, IntPtr.Zero);

            return results;
        }

        public bool IsTaskbarEligibleWindow(IntPtr hwnd, bool includeMinimized)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            if (!IsWindowVisible(hwnd)) return false;
            if (!includeMinimized && IsIconic(hwnd)) return false;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid == 0 || pid == _ownPid) return false;
            if (_parentPid != 0 && pid == _parentPid) return false;

            int cloaked = 0;
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int))) == 0 && cloaked != 0)
            {
                return false;
            }

            long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
            bool isAppWindow = (exStyle & WS_EX_APPWINDOW) != 0;
            bool isToolWindow = (exStyle & WS_EX_TOOLWINDOW) != 0;
            bool isNoActivate = (exStyle & WS_EX_NOACTIVATE) != 0;

            if (isToolWindow && !isAppWindow) return false;
            if (isNoActivate && !isAppWindow) return false;

            IntPtr owner = GetWindow(hwnd, GW_OWNER);
            if (owner != IntPtr.Zero && !isAppWindow) return false;

            int titleLen = GetWindowTextLength(hwnd);
            if (titleLen <= 0) return false;

            string cls = GetWindowClassName(hwnd);
            if (cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "Progman" || cls == "WorkerW" || cls == "Windows.UI.Core.CoreWindow")
            {
                return false;
            }

            RECT rect;
            if (GetWindowRect(hwnd, out rect))
            {
                if (!IsIconic(hwnd) && (rect.Width <= 1 || rect.Height <= 1))
                    return false;
            }

            return true;
        }

        public Dictionary<string, object> BuildWindowInfo(IntPtr hwnd, bool includeThumbnail, IntPtr fgHwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return null;

            string title = GetWindowTitle(hwnd);
            if (string.IsNullOrEmpty(title)) return null;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid == 0) return null;

            string exePath = GetProcessExePath(pid);
            string exeName = string.Empty;
            if (!string.IsNullOrEmpty(exePath))
            {
                exeName = Path.GetFileName(exePath);
            }
            else
            {
                try
                {
                    using (var p = Process.GetProcessById((int)pid))
                    {
                        exeName = p.ProcessName + ".exe";
                    }
                }
                catch
                {
                    exeName = "unknown.exe";
                }
            }

            string cls = GetWindowClassName(hwnd);
            bool isMin = IsIconic(hwnd);
            bool isMax = IsZoomed(hwnd);
            bool isVis = IsWindowVisible(hwnd);
            RECT r = GetBestWindowRect(hwnd);
            bool isFull = IsWindowFullscreen(hwnd, r, cls, pid);

            var dict = new Dictionary<string, object>
            {
                { "hwnd", BridgeUtil.FormatHwnd(hwnd) },
                { "title", title },
                { "exe", exeName },
                { "pid", (int)pid },
                { "className", cls },
                { "isMinimized", isMin },
                { "isMaximized", isMax },
                { "isFullscreen", isFull },
                { "isVisible", isVis },
                { "isForeground", hwnd == fgHwnd },
                { "rect", BridgeUtil.MakeRect(r.Left, r.Top, r.Width, r.Height) }
            };

            if (!string.IsNullOrEmpty(exePath))
            {
                dict["exePath"] = exePath;
                string cachedIcon = _capture.GetCachedIconPathIfExists(exePath, 256);
                if (!string.IsNullOrEmpty(cachedIcon))
                {
                    dict["iconPath"] = cachedIcon;
                }
            }

            if (includeThumbnail && !isMin)
            {
                string thumb = _capture.CaptureWindowThumbnail(hwnd, 320, 200);
                if (!string.IsNullOrEmpty(thumb))
                {
                    dict["thumbnailDataUrl"] = thumb;
                }
            }

            return dict;
        }

        public bool IsWindowFullscreen(IntPtr hwnd, RECT rect, string cls, uint pid)
        {
            if (hwnd == IntPtr.Zero || IsIconic(hwnd) || !IsWindowVisible(hwnd)) return false;
            if (IsZoomed(hwnd)) return false;
            if (pid == _ownPid || (_parentPid != 0 && pid == _parentPid)) return false;
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd") return false;

            Screen scr = Screen.FromHandle(hwnd);
            Rectangle bounds = scr.Bounds;
            bool coversMonitor = rect.Left <= bounds.Left + 2 && rect.Top <= bounds.Top + 2 &&
                                 rect.Right >= bounds.Right - 2 && rect.Bottom >= bounds.Bottom - 2;
            if (!coversMonitor) return false;

            long style = GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64();
            long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
            bool hasCaption = (style & WS_CAPTION) == WS_CAPTION;
            bool hasThickFrame = (style & WS_THICKFRAME) != 0;
            bool isTopMost = (exStyle & WS_EX_TOPMOST) != 0;
            return !hasCaption || !hasThickFrame || isTopMost;
        }

        public bool FocusWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;

            if (IsIconic(hwnd))
            {
                ShowWindow(hwnd, SW_RESTORE);
            }
            else if (!IsWindowVisible(hwnd))
            {
                ShowWindow(hwnd, SW_SHOW);
            }

            if (SetForegroundWindow(hwnd))
            {
                BringWindowToTop(hwnd);
                return true;
            }

            // Fallback via AttachThreadInput to bypass Windows foreground lock
            IntPtr fg = GetForegroundWindow();
            uint unused;
            uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out unused) : 0u;
            uint targetThread = GetWindowThreadProcessId(hwnd, out unused);
            uint curThread = GetCurrentThreadId();

            bool attachedFg = false;
            bool attachedTarget = false;
            try
            {
                if (fgThread != 0 && fgThread != curThread)
                    attachedFg = AttachThreadInput(curThread, fgThread, true);
                if (targetThread != 0 && targetThread != curThread)
                    attachedTarget = AttachThreadInput(curThread, targetThread, true);

                BringWindowToTop(hwnd);
                SetForegroundWindow(hwnd);
                return GetForegroundWindow() == hwnd;
            }
            finally
            {
                if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
                if (attachedFg) AttachThreadInput(curThread, fgThread, false);
            }
        }

        public bool MinimizeWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            return ShowWindowAsync(hwnd, SW_MINIMIZE);
        }

        public bool MaximizeWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            return ShowWindowAsync(hwnd, SW_SHOWMAXIMIZED);
        }

        public bool RestoreWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            return ShowWindowAsync(hwnd, SW_RESTORE);
        }

        public bool CloseWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            return PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }

        public bool SetWindowRect(IntPtr hwnd, int x, int y, int w, int h, bool activate)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;
            if (IsZoomed(hwnd) || IsIconic(hwnd))
            {
                ShowWindow(hwnd, SW_RESTORE);
            }

            RECT adjusted = CompensateDwmFrame(hwnd, x, y, w, h);
            uint flags = SWP_NOZORDER | SWP_SHOWWINDOW;
            if (!activate) flags |= SWP_NOACTIVATE;

            bool ok = SetWindowPos(hwnd, IntPtr.Zero, adjusted.Left, adjusted.Top, adjusted.Width, adjusted.Height, flags);
            if (ok && activate)
            {
                FocusWindow(hwnd);
            }
            return ok;
        }

        public bool SplitResize(IntPtr leftHwnd, int lx, int ly, int lw, int lh, IntPtr rightHwnd, int rx, int ry, int rw, int rh)
        {
            if (leftHwnd == IntPtr.Zero || rightHwnd == IntPtr.Zero) return false;
            if (!IsWindow(leftHwnd) || !IsWindow(rightHwnd)) return false;

            if (IsZoomed(leftHwnd) || IsIconic(leftHwnd)) ShowWindow(leftHwnd, SW_RESTORE);
            if (IsZoomed(rightHwnd) || IsIconic(rightHwnd)) ShowWindow(rightHwnd, SW_RESTORE);

            RECT adjLeft = CompensateDwmFrame(leftHwnd, lx, ly, lw, lh);
            RECT adjRight = CompensateDwmFrame(rightHwnd, rx, ry, rw, rh);

            IntPtr hdwp = BeginDeferWindowPos(2);
            if (hdwp == IntPtr.Zero)
            {
                bool a = SetWindowPos(leftHwnd, IntPtr.Zero, adjLeft.Left, adjLeft.Top, adjLeft.Width, adjLeft.Height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                bool b = SetWindowPos(rightHwnd, IntPtr.Zero, adjRight.Left, adjRight.Top, adjRight.Width, adjRight.Height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                return a && b;
            }

            uint flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW;
            hdwp = DeferWindowPos(hdwp, leftHwnd, IntPtr.Zero, adjLeft.Left, adjLeft.Top, adjLeft.Width, adjLeft.Height, flags);
            if (hdwp != IntPtr.Zero)
            {
                hdwp = DeferWindowPos(hdwp, rightHwnd, IntPtr.Zero, adjRight.Left, adjRight.Top, adjRight.Width, adjRight.Height, flags);
            }
            if (hdwp == IntPtr.Zero) return false;

            return EndDeferWindowPos(hdwp);
        }

        public Dictionary<string, object> SetBatchVisibility(List<string> showHwnds, List<string> hideHwnds)
        {
            int shown = 0;
            int hidden = 0;

            if (hideHwnds != null)
            {
                foreach (string s in hideHwnds)
                {
                    IntPtr h = BridgeUtil.ParseHwnd(s);
                    if (h != IntPtr.Zero && IsWindow(h))
                    {
                        if (ShowWindowAsync(h, SW_HIDE))
                        {
                            hidden++;
                            lock (_stateLock) { _hiddenByWorkspace.Add(h); }
                        }
                    }
                }
            }

            if (showHwnds != null)
            {
                foreach (string s in showHwnds)
                {
                    IntPtr h = BridgeUtil.ParseHwnd(s);
                    if (h != IntPtr.Zero && IsWindow(h))
                    {
                        if (ShowWindowAsync(h, SW_SHOWNOACTIVATE))
                        {
                            shown++;
                        }
                        lock (_stateLock) { _hiddenByWorkspace.Remove(h); }
                    }
                }
            }

            return new Dictionary<string, object>
            {
                { "shown", shown },
                { "hidden", hidden }
            };
        }

        public bool SetWindowOpacity(IntPtr hwnd, double opacity)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return false;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            string cls = GetWindowClassName(hwnd);
            RECT r = GetBestWindowRect(hwnd);

            // Auto-exclude fullscreen / game windows from opacity softening
            if (IsWindowFullscreen(hwnd, r, cls, pid))
            {
                return false;
            }

            if (opacity < 0.1) opacity = 0.1;
            if (opacity > 1.0) opacity = 1.0;

            long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
            if ((exStyle & WS_EX_LAYERED) == 0)
            {
                SetWindowLongPtr(hwnd, GWL_EXSTYLE, new IntPtr(exStyle | WS_EX_LAYERED));
            }

            byte alpha = (byte)Math.Round(opacity * 255.0);
            bool ok = SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);
            if (ok)
            {
                lock (_stateLock)
                {
                    if (alpha < 255) _softenedWindows.Add(hwnd);
                    else _softenedWindows.Remove(hwnd);
                }
            }
            return ok;
        }

        public bool SetTaskbarVisible(bool visible)
        {
            int cmd = visible ? SW_SHOW : SW_HIDE;

            // Clear hidden flag before showing so EVENT_OBJECT_SHOW / watchdog cannot race and re-hide it
            if (visible)
            {
                lock (_stateLock)
                {
                    _taskbarHidden = false;
                }
            }

            IntPtr primary = FindWindow("Shell_TrayWnd", null);

            // Release/restore Explorer's bottom 40px taskbar AppBar reservation via ABS_AUTOHIDE
            // so maximized windows span 100% full height with zero desktop gap, and disable the
            // tray HWND so bottom-edge hover for the O-OS Dock never wakes Windows taskbar.
            if (primary != IntPtr.Zero)
            {
                try
                {
                    if (!visible)
                    {
                        APPBARDATA getData = new APPBARDATA
                        {
                            cbSize = Marshal.SizeOf(typeof(APPBARDATA)),
                            hWnd = primary
                        };
                        lock (_stateLock)
                        {
                            if (!_taskbarStateSaved)
                            {
                                _originalTaskbarState = (int)SHAppBarMessage(ABM_GETSTATE, ref getData).ToUInt64();
                                _taskbarStateSaved = true;
                            }
                        }

                        APPBARDATA setHide = new APPBARDATA
                        {
                            cbSize = Marshal.SizeOf(typeof(APPBARDATA)),
                            hWnd = primary,
                            lParam = (IntPtr)ABS_AUTOHIDE
                        };
                        SHAppBarMessage(ABM_SETSTATE, ref setHide);
                    }
                    else
                    {
                        bool shouldRestoreState = false;
                        int origState = 0;
                        lock (_stateLock)
                        {
                            if (_taskbarStateSaved)
                            {
                                shouldRestoreState = true;
                                origState = _originalTaskbarState;
                                _taskbarStateSaved = false;
                            }
                        }
                        if (shouldRestoreState)
                        {
                            APPBARDATA setRestore = new APPBARDATA
                            {
                                cbSize = Marshal.SizeOf(typeof(APPBARDATA)),
                                hWnd = primary,
                                lParam = (IntPtr)origState
                            };
                            SHAppBarMessage(ABM_SETSTATE, ref setRestore);
                        }
                    }
                }
                catch { }

                EnableWindow(primary, visible);
                ShowWindow(primary, cmd);
            }

            // Hide/show standalone Windows 10 Start button if present so it never floats crookedly
            IntPtr startBtn = FindWindow("Button", "Start");
            if (startBtn != IntPtr.Zero)
            {
                EnableWindow(startBtn, visible);
                ShowWindow(startBtn, cmd);
            }

            // Handle secondary monitor taskbars if present
            IntPtr secondary = IntPtr.Zero;
            while ((secondary = FindWindowEx(IntPtr.Zero, secondary, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero)
            {
                EnableWindow(secondary, visible);
                ShowWindow(secondary, cmd);
            }

            if (!visible)
            {
                lock (_stateLock)
                {
                    _taskbarHidden = true;
                }
            }
            return visible;
        }

        public void EnsureTaskbarHidden()
        {
            bool shouldHide;
            lock (_stateLock) { shouldHide = _taskbarHidden; }
            if (!shouldHide) return;

            try
            {
                IntPtr primary = FindWindow("Shell_TrayWnd", null);
                if (primary != IntPtr.Zero && IsWindowVisible(primary))
                {
                    EnableWindow(primary, false);
                    ShowWindow(primary, SW_HIDE);
                }

                IntPtr startBtn = FindWindow("Button", "Start");
                if (startBtn != IntPtr.Zero && IsWindowVisible(startBtn))
                {
                    EnableWindow(startBtn, false);
                    ShowWindow(startBtn, SW_HIDE);
                }

                IntPtr secondary = IntPtr.Zero;
                while ((secondary = FindWindowEx(IntPtr.Zero, secondary, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero)
                {
                    if (IsWindowVisible(secondary))
                    {
                        EnableWindow(secondary, false);
                        ShowWindow(secondary, SW_HIDE);
                    }
                }
            }
            catch
            {
            }
        }

        public Dictionary<string, object> ReserveWorkArea(int top, int bottom, int left, int right)
        {
            // Safe no-op: never register a phantom AppBar or force-resize user windows.
            // Maximized and fullscreen apps natively fill 100% of the screen while O-OS shrinks to Island-Only mode.
            bool wasModified;
            lock (_stateLock) { wasModified = _workAreaModified; }
            if (wasModified)
            {
                RestoreWorkArea();
            }

            return new Dictionary<string, object>
            {
                { "applied", false },
                { "workArea", GetCurrentWorkAreaDict() },
                { "originalWorkArea", BridgeUtil.MakeRect(_originalWorkArea.Left, _originalWorkArea.Top, _originalWorkArea.Width, _originalWorkArea.Height) }
            };
        }

        public Dictionary<string, object> RestoreWorkArea()
        {
            bool shouldRestore;
            lock (_stateLock) { shouldRestore = _workAreaModified; }

            bool restored = false;
            if (shouldRestore)
            {
                RECT orig = _originalWorkArea;
                restored = SystemParametersInfo(SPI_SETWORKAREA, 0, ref orig, SPIF_SENDCHANGE);
                lock (_stateLock)
                {
                    if (restored)
                    {
                        _workAreaModified = false;
                    }
                }
            }

            return new Dictionary<string, object>
            {
                { "restored", restored },
                { "workArea", GetCurrentWorkAreaDict() }
            };
        }

        public bool RestoreAll()
        {
            bool anyOk = true;
            try
            {
                // 1. Always restore stock Windows taskbar (re-enable + show + restore ABM_SETSTATE)
                SetTaskbarVisible(true);
            }
            catch { anyOk = false; }

            try
            {
                // 2. Restore cached original WorkArea only if it was ever modified
                bool shouldRestoreWa;
                lock (_stateLock) { shouldRestoreWa = _workAreaModified; }
                if (shouldRestoreWa)
                {
                    RestoreWorkArea();
                }
            }
            catch { anyOk = false; }

            // 3. Always unhide every workspace-hidden HWND
            List<IntPtr> toShow;
            List<IntPtr> toOpaque;
            lock (_stateLock)
            {
                toShow = new List<IntPtr>(_hiddenByWorkspace);
                _hiddenByWorkspace.Clear();
                toOpaque = new List<IntPtr>(_softenedWindows);
                _softenedWindows.Clear();
            }

            foreach (IntPtr h in toShow)
            {
                try
                {
                    if (IsWindow(h)) ShowWindowAsync(h, SW_SHOWNOACTIVATE);
                }
                catch { }
            }

            foreach (IntPtr h in toOpaque)
            {
                try
                {
                    if (IsWindow(h)) SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
                }
                catch { }
            }

            return anyOk;
        }

        private RECT CompensateDwmFrame(IntPtr hwnd, int x, int y, int w, int h)
        {
            RECT winRect;
            RECT extRect;
            if (GetWindowRect(hwnd, out winRect) &&
                DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out extRect, Marshal.SizeOf(typeof(RECT))) == 0)
            {
                int leftBorder = extRect.Left - winRect.Left;
                int topBorder = extRect.Top - winRect.Top;
                int rightBorder = winRect.Right - extRect.Right;
                int bottomBorder = winRect.Bottom - extRect.Bottom;

                if (leftBorder >= 0 && leftBorder <= 20 && rightBorder >= 0 && rightBorder <= 20 &&
                    topBorder >= 0 && topBorder <= 20 && bottomBorder >= 0 && bottomBorder <= 20)
                {
                    return new RECT
                    {
                        Left = x - leftBorder,
                        Top = y - topBorder,
                        Right = x + w + rightBorder,
                        Bottom = y + h + bottomBorder
                    };
                }
            }
            return new RECT { Left = x, Top = y, Right = x + w, Bottom = y + h };
        }

        public static RECT GetBestWindowRect(IntPtr hwnd)
        {
            RECT ext;
            if (!IsIconic(hwnd) &&
                DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out ext, Marshal.SizeOf(typeof(RECT))) == 0 &&
                ext.Width > 0 && ext.Height > 0)
            {
                return ext;
            }
            RECT raw;
            GetWindowRect(hwnd, out raw);
            return raw;
        }

        public static string GetWindowTitle(IntPtr hwnd)
        {
            int len = GetWindowTextLength(hwnd);
            if (len <= 0) return string.Empty;
            var sb = new StringBuilder(len + 2);
            GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        public static string GetWindowClassName(IntPtr hwnd)
        {
            var sb = new StringBuilder(256);
            int len = GetClassName(hwnd, sb, sb.Capacity);
            return len > 0 ? sb.ToString(0, len) : string.Empty;
        }

        public static string GetProcessExePath(uint pid)
        {
            IntPtr hProc = IntPtr.Zero;
            try
            {
                hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (hProc == IntPtr.Zero) return null;
                var sb = new StringBuilder(1024);
                uint size = (uint)sb.Capacity;
                if (QueryFullProcessImageName(hProc, 0, sb, ref size))
                {
                    return sb.ToString(0, (int)size);
                }
            }
            catch
            {
            }
            finally
            {
                if (hProc != IntPtr.Zero) CloseHandle(hProc);
            }
            return null;
        }

        public void Dispose()
        {
            _disposed = true;
            UninstallHooks();
            lock (_stateLock)
            {
                if (_listChangedDebounce != null)
                {
                    _listChangedDebounce.Dispose();
                    _listChangedDebounce = null;
                }
            }
        }
    }
}
