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
        private const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
        private const uint EVENT_OBJECT_NAMECHANGE = 0x800C;

        private const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        private const uint WINEVENT_SKIPOWNPROCESS = 0x0002;
        private const int OBJID_WINDOW = 0;

        private const int GWL_STYLE = -16;
        private const int GWL_EXSTYLE = -20;
        private const long WS_CAPTION = 0x00C00000L;
        private const long WS_THICKFRAME = 0x00040000L;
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
        private const uint SWP_ASYNCWINDOWPOS = 0x4000;

        private const uint WM_CLOSE = 0x0010;
        private const uint LWA_ALPHA = 0x00000002;

        private const uint SPI_SETWORKAREA = 0x002F;
        private const uint SPI_GETWORKAREA = 0x0030;
        private const uint SPIF_SENDCHANGE = 0x0002;
        private const uint SWP_NOSIZE = 0x0001;

        private const uint ABM_NEW = 0x00000000;
        private const uint ABM_REMOVE = 0x00000001;
        private const uint ABM_QUERYPOS = 0x00000002;
        private const uint ABM_SETPOS = 0x00000003;
        private const uint ABM_GETSTATE = 0x00000004;
        private const uint ABM_SETSTATE = 0x0000000A;
        private const uint ABE_TOP = 1;
        private const int ABS_AUTOHIDE = 0x00000001;
        private const uint WM_USER_APPBAR = 0x0400 + 77;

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
        private int _reservedTopInset;
        private IntPtr _appBarHwnd = IntPtr.Zero;
        private Form _appBarHost;
        private bool _appBarRegistered;

        public bool IsOwnOrParentPid(uint pid)
        {
            if (pid == 0) return false;
            return pid == _ownPid || (_parentPid != 0 && pid == _parentPid);
        }

        private readonly List<IntPtr> _hooks = new List<IntPtr>();
        private WinEventDelegate _winEventProc;

        private long _lastLocationEmitMs;
        private IntPtr _lastLocationHwnd = IntPtr.Zero;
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
            AddHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_DESTROY);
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
                        var info = BuildWindowInfo(hwnd, false, hwnd);
                        if (info != null)
                        {
                            _io.SendEvent("window.foreground", info);
                        }
                    });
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
                    if (now - _lastLocationEmitMs < 16)
                        return;

                    _lastLocationEmitMs = now;
                    _lastLocationHwnd = hwnd;

                    RECT r = GetBestWindowRect(hwnd);
                    bool isMax = IsZoomed(hwnd);
                    bool isMin = IsIconic(hwnd);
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
            if (pid == _ownPid || (_parentPid != 0 && pid == _parentPid)) return false;
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd") return false;

            Screen scr = Screen.FromHandle(hwnd);
            Rectangle bounds = scr.Bounds;
            bool coversMonitor = rect.Left <= bounds.Left && rect.Top <= bounds.Top &&
                                 rect.Right >= bounds.Right && rect.Bottom >= bounds.Bottom;
            if (!coversMonitor) return false;

            long style = GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64();
            bool hasCaption = (style & WS_CAPTION) == WS_CAPTION;
            bool hasThickFrame = (style & WS_THICKFRAME) != 0;
            return !hasCaption || !hasThickFrame;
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
            IntPtr primary = FindWindow("Shell_TrayWnd", null);

            // Release/restore Explorer's bottom 40px taskbar AppBar reservation via ABS_AUTOHIDE
            // so maximized windows span 100% full height down to y=1080 with zero desktop gap!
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

                ShowWindow(primary, cmd);
            }

            // Hide standalone Windows 10 Start button if present so it never floats crookedly
            IntPtr startBtn = FindWindow("Button", "Start");
            if (startBtn != IntPtr.Zero)
            {
                ShowWindow(startBtn, cmd);
            }

            // Handle secondary monitor taskbars if present
            IntPtr secondary = IntPtr.Zero;
            while ((secondary = FindWindowEx(IntPtr.Zero, secondary, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero)
            {
                ShowWindow(secondary, cmd);
            }

            lock (_stateLock)
            {
                _taskbarHidden = !visible;
            }
            return visible;
        }

        private void RegisterOrUpdateTopAppBar(Rectangle screenBounds, int topHeight)
        {
            if (topHeight <= 0)
            {
                UnregisterTopAppBar();
                return;
            }

            try
            {
                if (_appBarHost == null || _appBarHost.IsDisposed)
                {
                    _appBarHost = new Form
                    {
                        FormBorderStyle = FormBorderStyle.None,
                        ShowInTaskbar = false,
                        StartPosition = FormStartPosition.Manual,
                        Location = new Point(-32000, -32000),
                        Size = new Size(1, 1),
                        Opacity = 0.0
                    };
                    _appBarHwnd = _appBarHost.Handle;
                }

                APPBARDATA abd = new APPBARDATA();
                abd.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
                abd.hWnd = _appBarHwnd;
                abd.uCallbackMessage = WM_USER_APPBAR;
                abd.uEdge = ABE_TOP;

                if (!_appBarRegistered)
                {
                    SHAppBarMessage(ABM_NEW, ref abd);
                    _appBarRegistered = true;
                }

                abd.rc = new RECT
                {
                    Left = screenBounds.Left,
                    Top = screenBounds.Top,
                    Right = screenBounds.Right,
                    Bottom = screenBounds.Top + topHeight
                };
                SHAppBarMessage(ABM_QUERYPOS, ref abd);
                abd.rc.Bottom = abd.rc.Top + topHeight;
                SHAppBarMessage(ABM_SETPOS, ref abd);
            }
            catch
            {
                // Fall back cleanly to SPI_SETWORKAREA below
            }
        }

        private void UnregisterTopAppBar()
        {
            try
            {
                if (_appBarRegistered && _appBarHwnd != IntPtr.Zero)
                {
                    APPBARDATA abd = new APPBARDATA
                    {
                        cbSize = Marshal.SizeOf(typeof(APPBARDATA)),
                        hWnd = _appBarHwnd
                    };
                    SHAppBarMessage(ABM_REMOVE, ref abd);
                }
            }
            catch
            {
            }
            finally
            {
                _appBarRegistered = false;
                if (_appBarHost != null && !_appBarHost.IsDisposed)
                {
                    try { _appBarHost.Dispose(); } catch { }
                }
                _appBarHost = null;
                _appBarHwnd = IntPtr.Zero;
            }
        }

        private void PushOverlappingWindowsBelowTopBar(int minTopY, RECT workArea)
        {
            if (minTopY <= 0) return;

            try
            {
                Rectangle screenBounds = Screen.PrimaryScreen.Bounds;
                EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
                {
                    if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;

                    uint pid;
                    GetWindowThreadProcessId(hwnd, out pid);
                    if (pid == _ownPid || (_parentPid != 0 && pid == _parentPid)) return true;

                    string cls = GetWindowClassName(hwnd);
                    if (cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" ||
                        cls == "Progman" || cls == "WorkerW" || cls == "Windows.UI.Core.CoreWindow")
                    {
                        return true;
                    }

                    long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
                    if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;

                    RECT best = GetBestWindowRect(hwnd);
                    // Skip true fullscreen windows (games/videos)
                    if (best.Left <= screenBounds.Left + 2 && best.Top <= screenBounds.Top + 2 &&
                        best.Right >= screenBounds.Right - 2 && best.Bottom >= screenBounds.Bottom - 2 &&
                        !IsZoomed(hwnd))
                    {
                        return true;
                    }

                    if (IsZoomed(hwnd))
                    {
                        // Re-snap maximized windows that overlap the top bar OR have a bottom gap from old 40px taskbar
                        bool overlapsTop = best.Top < minTopY - 2;
                        bool shortBottom = best.Bottom < workArea.Bottom - 16;
                        if (overlapsTop || shortBottom)
                        {
                            ShowWindow(hwnd, SW_RESTORE);
                            ShowWindow(hwnd, SW_SHOWMAXIMIZED);
                        }
                    }
                    else if (best.Top < minTopY && best.Width > 120 && best.Height > 80)
                    {
                        RECT raw;
                        if (GetWindowRect(hwnd, out raw))
                        {
                            int deltaY = minTopY - best.Top;
                            int newY = raw.Top + deltaY;
                            int maxH = Math.Max(200, workArea.Height);
                            if (best.Height > maxH)
                            {
                                RECT comp = CompensateDwmFrame(hwnd, best.Left, minTopY, best.Width, maxH);
                                SetWindowPos(hwnd, IntPtr.Zero, comp.Left, comp.Top, comp.Width, comp.Height,
                                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
                            }
                            else
                            {
                                SetWindowPos(hwnd, IntPtr.Zero, raw.Left, newY, 0, 0,
                                    SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
                            }
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            }
            catch
            {
            }
        }

        public Dictionary<string, object> ReserveWorkArea(int top, int bottom, int left, int right)
        {
            Rectangle screenBounds = Screen.PrimaryScreen.Bounds;
            int safeTop = Math.Max(0, top);
            RECT target = new RECT
            {
                Left = screenBounds.Left + Math.Max(0, left),
                Top = screenBounds.Top + safeTop,
                Right = screenBounds.Right - Math.Max(0, right),
                Bottom = screenBounds.Bottom - Math.Max(0, bottom)
            };

            if (target.Width < 320 || target.Height < 240)
            {
                return new Dictionary<string, object>
                {
                    { "applied", false },
                    { "workArea", GetCurrentWorkAreaDict() },
                    { "originalWorkArea", BridgeUtil.MakeRect(_originalWorkArea.Left, _originalWorkArea.Top, _originalWorkArea.Width, _originalWorkArea.Height) }
                };
            }

            // 1. Register official Windows Top AppBar so Explorer respects the 28px MenuBar and won't reset Top=0
            RegisterOrUpdateTopAppBar(screenBounds, safeTop);

            // 2. Also set SPI_SETWORKAREA so apps reclaim full bottom height when taskbar is hidden
            bool applied = SystemParametersInfo(SPI_SETWORKAREA, 0, ref target, SPIF_SENDCHANGE);
            if (applied || _appBarRegistered)
            {
                lock (_stateLock)
                {
                    _workAreaModified = true;
                    _reservedTopInset = safeTop;
                }
                // Brief settle so Explorer finishes processing ABM_SETPOS + SPI_SETWORKAREA before re-snapping
                Thread.Sleep(60);
                // 3. Push any already-open maximized or overlapping windows cleanly into the full WorkArea
                PushOverlappingWindowsBelowTopBar(target.Top, target);
            }

            return new Dictionary<string, object>
            {
                { "applied", applied || _appBarRegistered },
                { "workArea", GetCurrentWorkAreaDict() },
                { "originalWorkArea", BridgeUtil.MakeRect(_originalWorkArea.Left, _originalWorkArea.Top, _originalWorkArea.Width, _originalWorkArea.Height) }
            };
        }

        public Dictionary<string, object> RestoreWorkArea()
        {
            UnregisterTopAppBar();
            RECT orig = _originalWorkArea;
            bool restored = SystemParametersInfo(SPI_SETWORKAREA, 0, ref orig, SPIF_SENDCHANGE);
            lock (_stateLock)
            {
                if (restored)
                {
                    _workAreaModified = false;
                    _reservedTopInset = 0;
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
                // 1. Always restore stock Windows taskbar
                SetTaskbarVisible(true);
            }
            catch { anyOk = false; }

            try
            {
                // 2. Always restore cached original WorkArea if modified (or safely ensure it's restored)
                bool shouldRestoreWa;
                lock (_stateLock) { shouldRestoreWa = _workAreaModified; }
                if (shouldRestoreWa || _taskbarHidden)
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
            UnregisterTopAppBar();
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
