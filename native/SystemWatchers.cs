using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net.NetworkInformation;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace OosBridge
{
    internal sealed class SystemWatchers : IDisposable
    {
        private const int WM_CLIPBOARDUPDATE = 0x031D;
        private static readonly IntPtr HWND_MESSAGE = new IntPtr(-3);

        private const int QUNS_BUSY = 2;
        private const int QUNS_RUNNING_D3D_FULL_SCREEN = 3;
        private const int QUNS_PRESENTATION_MODE = 4;

        [StructLayout(LayoutKind.Sequential)]
        private struct FILETIME
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
            public ulong ToUInt64() { return ((ulong)dwHighDateTime << 32) | dwLowDateTime; }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MEMORYSTATUSEX
        {
            public uint dwLength;
            public uint dwMemoryLoad;
            public ulong ullTotalPhys;
            public ulong ullAvailPhys;
            public ulong ullTotalPageFile;
            public ulong ullAvailPageFile;
            public ulong ullTotalVirtual;
            public ulong ullAvailVirtual;
            public ulong ullAvailExtendedVirtual;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool AddClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int pquns);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetSystemTimes(out FILETIME lpIdleTime, out FILETIME lpKernelTime, out FILETIME lpUserTime);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

        [DllImport("kernel32.dll")]
        private static extern ulong GetTickCount64();

        private sealed class ClipboardMessageWindow : NativeWindow, IDisposable
        {
            private readonly Action _onClipboardChanged;
            private bool _listening;

            public ClipboardMessageWindow(Action onClipboardChanged)
            {
                _onClipboardChanged = onClipboardChanged;
                var cp = new CreateParams();
                cp.Parent = HWND_MESSAGE;
                cp.Caption = "OosClipboardListener";
                CreateHandle(cp);
                _listening = AddClipboardFormatListener(Handle);
            }

            protected override void WndProc(ref Message m)
            {
                if (m.Msg == WM_CLIPBOARDUPDATE)
                {
                    if (_onClipboardChanged != null)
                    {
                        _onClipboardChanged();
                    }
                    return;
                }
                base.WndProc(ref m);
            }

            public void Dispose()
            {
                if (Handle != IntPtr.Zero)
                {
                    if (_listening)
                    {
                        try { RemoveClipboardFormatListener(Handle); } catch { }
                        _listening = false;
                    }
                    try { DestroyHandle(); } catch { }
                }
            }
        }

        private readonly BridgeIo _io;
        private readonly WindowManager _windows;
        private readonly OcrAndCapture _capture;
        private readonly string _clipImgDir;

        private ClipboardMessageWindow _clipWindow;
        private readonly List<FileSystemWatcher> _fsWatchers = new List<FileSystemWatcher>();
        private readonly Dictionary<string, string> _watchedFolders = new Dictionary<string, string>();

        private readonly object _clipLock = new object();
        private Dictionary<string, object> _lastClipboardItem;
        private string _lastClipboardHash = string.Empty;

        // Telemetry state
        private readonly object _telemetryLock = new object();
        private ulong _prevIdle;
        private ulong _prevKernel;
        private ulong _prevUser;
        private bool _hasCpuSample;
        private long _prevNetDownBytes;
        private long _prevNetUpBytes;
        private long _prevNetSampleMs;
        private bool _hasNetSample;
        private readonly Dictionary<int, KeyValuePair<double, long>> _procCpuSamples = new Dictionary<int, KeyValuePair<double, long>>();

        // Fullscreen state
        private volatile bool _isFullscreen;
        private string _lastFullscreenHwnd = string.Empty;
        private System.Threading.Timer _pollTimer;
        private int _telemetryTick;

        // Installed apps cache
        private readonly object _appsLock = new object();
        private List<Dictionary<string, object>> _cachedApps;

        private volatile bool _disposed;

        private static readonly Regex HexColorRegex = new Regex(@"^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$", RegexOptions.Compiled);
        private static readonly Regex RgbColorRegex = new Regex(@"^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+", RegexOptions.Compiled | RegexOptions.IgnoreCase);

        public SystemWatchers(BridgeIo io, WindowManager windows, OcrAndCapture capture)
        {
            _io = io;
            _windows = windows;
            _capture = capture;
            _clipImgDir = BridgeUtil.GetAppDataSubdir("clipboard-images");

            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            _watchedFolders["downloads"] = Path.Combine(userProfile, "Downloads");
            _watchedFolders["screenshots"] = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "Screenshots");
            _watchedFolders["desktop"] = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        }

        public void InstallClipboardOnMessageThread()
        {
            try
            {
                _clipWindow = new ClipboardMessageWindow(OnClipboardUpdate);
            }
            catch
            {
            }
        }

        public void StartWatchers()
        {
            // Prime CPU & network deltas
            SampleSystemTimes(out _prevIdle, out _prevKernel, out _prevUser);
            _hasCpuSample = true;
            SampleNetworkBytes(out _prevNetDownBytes, out _prevNetUpBytes);
            _prevNetSampleMs = BridgeUtil.NowMs();
            _hasNetSample = true;

            foreach (var kv in _watchedFolders)
            {
                AttachFolderWatcher(kv.Key, kv.Value);
            }

            _pollTimer = new System.Threading.Timer(OnPollTick, null, 1000, 1000);
        }

        private void AttachFolderWatcher(string folderKind, string dirPath)
        {
            try
            {
                if (string.IsNullOrEmpty(dirPath) || !Directory.Exists(dirPath)) return;

                var fsw = new FileSystemWatcher(dirPath);
                fsw.IncludeSubdirectories = false;
                fsw.NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size;

                fsw.Created += delegate(object s, FileSystemEventArgs e) { EmitFileEvent(folderKind, "created", e.FullPath, null, e.Name); };
                fsw.Changed += delegate(object s, FileSystemEventArgs e) { EmitFileEvent(folderKind, "changed", e.FullPath, null, e.Name); };
                fsw.Deleted += delegate(object s, FileSystemEventArgs e) { EmitFileEvent(folderKind, "deleted", e.FullPath, null, e.Name); };
                fsw.Renamed += delegate(object s, RenamedEventArgs e) { EmitFileEvent(folderKind, "renamed", e.FullPath, e.OldFullPath, e.Name); };

                fsw.EnableRaisingEvents = true;
                _fsWatchers.Add(fsw);
            }
            catch
            {
            }
        }

        private void EmitFileEvent(string folderKind, string changeType, string fullPath, string oldPath, string name)
        {
            if (_disposed) return;
            var payload = new Dictionary<string, object>
            {
                { "folder", folderKind },
                { "changeType", changeType },
                { "path", fullPath ?? string.Empty },
                { "name", name ?? Path.GetFileName(fullPath ?? string.Empty) },
                { "timestamp", BridgeUtil.NowMs() }
            };
            if (!string.IsNullOrEmpty(oldPath)) payload["oldPath"] = oldPath;
            try
            {
                if (changeType != "deleted" && File.Exists(fullPath))
                {
                    payload["sizeBytes"] = new FileInfo(fullPath).Length;
                }
            }
            catch { }

            _io.SendEvent("watcher.fileEvent", payload);
        }

        private void OnClipboardUpdate()
        {
            if (_disposed) return;
            try
            {
                var item = ReadClipboardOnStaThread();
                if (item == null) return;

                string hash = BridgeUtil.GetString(item, "kind", "") + "|" +
                              BridgeUtil.GetString(item, "text", "") + "|" +
                              BridgeUtil.GetString(item, "imagePath", "");

                lock (_clipLock)
                {
                    if (hash == _lastClipboardHash) return;
                    _lastClipboardHash = hash;
                    _lastClipboardItem = item;
                }

                _io.SendEvent("clipboard.changed", item);
            }
            catch
            {
            }
        }

        public Dictionary<string, object> ReadClipboardOnStaThread()
        {
            for (int attempt = 0; attempt < 4; attempt++)
            {
                try
                {
                    if (Clipboard.ContainsText())
                    {
                        string text = Clipboard.GetText();
                        if (string.IsNullOrEmpty(text)) return null;

                        string kind = ClassifyClipboardText(text);
                        string preview = text.Length > 240 ? text.Substring(0, 240) : text;
                        return new Dictionary<string, object>
                        {
                            { "id", "clip-" + BridgeUtil.NowMs() + "-" + Guid.NewGuid().ToString("N").Substring(0, 6) },
                            { "kind", kind },
                            { "text", text },
                            { "preview", preview },
                            { "pinned", false },
                            { "createdAt", BridgeUtil.NowMs() }
                        };
                    }

                    if (Clipboard.ContainsImage())
                    {
                        using (Image img = Clipboard.GetImage())
                        {
                            if (img != null)
                            {
                                long ts = BridgeUtil.NowMs();
                                string imgPath = Path.Combine(_clipImgDir, "clip_" + ts + ".png");
                                img.Save(imgPath, ImageFormat.Png);
                                string label = string.Format("[Image {0}x{1}]", img.Width, img.Height);
                                return new Dictionary<string, object>
                                {
                                    { "id", "clip-" + ts + "-" + Guid.NewGuid().ToString("N").Substring(0, 6) },
                                    { "kind", "image" },
                                    { "text", label },
                                    { "preview", label },
                                    { "imagePath", imgPath },
                                    { "pinned", false },
                                    { "createdAt", ts }
                                };
                            }
                        }
                    }
                    return null;
                }
                catch
                {
                    Thread.Sleep(25);
                }
            }
            return null;
        }

        public Dictionary<string, object> GetLastClipboardItem()
        {
            lock (_clipLock)
            {
                return _lastClipboardItem;
            }
        }

        private static string ClassifyClipboardText(string text)
        {
            string trimmed = text.Trim();
            if ((trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                 trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) &&
                trimmed.IndexOf('\n') < 0 && trimmed.IndexOf(' ') < 0)
            {
                return "link";
            }
            if (HexColorRegex.IsMatch(trimmed) || RgbColorRegex.IsMatch(trimmed))
            {
                return "color";
            }
            if (trimmed.Contains("function ") || trimmed.Contains("const ") || trimmed.Contains("import ") ||
                trimmed.Contains("=>") || trimmed.Contains("public class ") || trimmed.Contains("def ") ||
                (trimmed.Contains("{") && trimmed.Contains("}") && trimmed.Contains("\n")))
            {
                return "code";
            }
            return "text";
        }

        public List<Dictionary<string, object>> ListRecentFiles(string folderFilter, int limit)
        {
            if (limit <= 0) limit = 25;
            var entries = new List<FileSystemInfo>();

            foreach (var kv in _watchedFolders)
            {
                if (!string.IsNullOrEmpty(folderFilter) && !string.Equals(kv.Key, folderFilter, StringComparison.OrdinalIgnoreCase))
                    continue;
                if (!Directory.Exists(kv.Value)) continue;

                try
                {
                    var dir = new DirectoryInfo(kv.Value);
                    foreach (FileSystemInfo fsi in dir.GetFileSystemInfos())
                    {
                        if ((fsi.Attributes & FileAttributes.System) != 0) continue;
                        entries.Add(fsi);
                    }
                }
                catch { }
            }

            entries.Sort(delegate(FileSystemInfo a, FileSystemInfo b)
            {
                return b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc);
            });

            var result = new List<Dictionary<string, object>>();
            for (int i = 0; i < entries.Count && result.Count < limit; i++)
            {
                FileSystemInfo fsi = entries[i];
                bool isDir = (fsi.Attributes & FileAttributes.Directory) != 0;
                bool isSym = (fsi.Attributes & FileAttributes.ReparsePoint) != 0;
                bool isHidden = (fsi.Attributes & FileAttributes.Hidden) != 0;
                long size = 0;
                if (!isDir)
                {
                    try { size = ((FileInfo)fsi).Length; } catch { }
                }

                var d = new Dictionary<string, object>
                {
                    { "name", fsi.Name },
                    { "path", fsi.FullName },
                    { "kind", isSym ? "symlink" : (isDir ? "directory" : "file") },
                    { "extension", isDir ? string.Empty : (fsi.Extension ?? string.Empty).ToLowerInvariant() },
                    { "sizeBytes", size },
                    { "modifiedAt", BridgeUtil.ToUnixMs(fsi.LastWriteTimeUtc) },
                    { "createdAt", BridgeUtil.ToUnixMs(fsi.CreationTimeUtc) },
                    { "isHidden", isHidden }
                };
                result.Add(d);
            }

            return result;
        }

        private void OnPollTick(object state)
        {
            if (_disposed) return;

            try
            {
                var fs = GetFullscreenState();
                bool nowFs = BridgeUtil.GetBool(fs, "isFullscreen", false);
                string nowHwnd = BridgeUtil.GetString(fs, "hwnd", "");

                if (nowFs != _isFullscreen || (nowFs && nowHwnd != _lastFullscreenHwnd))
                {
                    _isFullscreen = nowFs;
                    _lastFullscreenHwnd = nowHwnd;
                    _io.SendEvent("system.fullscreenChanged", fs);
                }

                // Pause periodic telemetry push when fullscreen game/video is active (~0% CPU)
                _telemetryTick++;
                if (!_isFullscreen && (_telemetryTick % 2 == 0))
                {
                    var tele = GetTelemetry();
                    _io.SendEvent("system.telemetry", tele);
                }
            }
            catch
            {
            }
        }

        public Dictionary<string, object> GetFullscreenState()
        {
            bool isFs = false;
            IntPtr fg = GetForegroundWindow();
            uint pid = 0;
            string exe = null;

            // CRITICAL: NEVER treat O-OS's own overlays (Launchpad, Spotlight, Finder, etc.) as a fullscreen game!
            if (fg != IntPtr.Zero)
            {
                GetWindowThreadProcessId(fg, out pid);
                if (pid != 0)
                {
                    if (_windows.IsOwnOrParentPid(pid))
                    {
                        return new Dictionary<string, object> { { "isFullscreen", false } };
                    }
                    string fgExePath = WindowManager.GetProcessExePath(pid);
                    exe = !string.IsNullOrEmpty(fgExePath) ? Path.GetFileName(fgExePath) : null;
                    if (!string.IsNullOrEmpty(exe) &&
                        (string.Equals(exe, "O-OS.exe", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(exe, "o-os-bridge.exe", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(exe, "electron.exe", StringComparison.OrdinalIgnoreCase)))
                    {
                        return new Dictionary<string, object> { { "isFullscreen", false } };
                    }
                }
            }

            try
            {
                int quns;
                if (SHQueryUserNotificationState(out quns) == 0)
                {
                    if (quns == QUNS_RUNNING_D3D_FULL_SCREEN || quns == QUNS_PRESENTATION_MODE)
                    {
                        isFs = true;
                    }
                    else if (quns == QUNS_BUSY && fg != IntPtr.Zero)
                    {
                        string fgCls = WindowManager.GetWindowClassName(fg);
                        if (fgCls != "Progman" && fgCls != "WorkerW" &&
                            fgCls != "Shell_TrayWnd" && fgCls != "Shell_SecondaryTrayWnd")
                        {
                            isFs = true;
                        }
                    }
                }
            }
            catch { }

            if (fg != IntPtr.Zero)
            {
                string cls = WindowManager.GetWindowClassName(fg);
                WindowManager.RECT r = WindowManager.GetBestWindowRect(fg);
                if (_windows.IsWindowFullscreen(fg, r, cls, pid))
                {
                    isFs = true;
                }
            }

            var res = new Dictionary<string, object>
            {
                { "isFullscreen", isFs }
            };
            if (isFs && fg != IntPtr.Zero)
            {
                res["hwnd"] = BridgeUtil.FormatHwnd(fg);
                if (!string.IsNullOrEmpty(exe)) res["exe"] = exe;
            }
            return res;
        }

        public Dictionary<string, object> GetTelemetry()
        {
            double cpuPct = 0.0;
            double ramUsedMb = 0.0;
            double ramTotalMb = 0.0;
            double ramPct = 0.0;
            double diskPct = 0.0;
            double netDown = 0.0;
            double netUp = 0.0;
            long uptimeSec = (long)(GetTickCount64() / 1000UL);

            lock (_telemetryLock)
            {
                ulong idle, kernel, user;
                if (SampleSystemTimes(out idle, out kernel, out user))
                {
                    if (_hasCpuSample)
                    {
                        ulong dIdle = idle - _prevIdle;
                        ulong dKernel = kernel - _prevKernel;
                        ulong dUser = user - _prevUser;
                        ulong total = dKernel + dUser;
                        if (total > 0)
                        {
                            double busy = (double)(total - dIdle) * 100.0 / (double)total;
                            cpuPct = Math.Max(0.0, Math.Min(100.0, busy));
                        }
                    }
                    _prevIdle = idle;
                    _prevKernel = kernel;
                    _prevUser = user;
                    _hasCpuSample = true;
                }

                long downBytes, upBytes;
                long nowMs = BridgeUtil.NowMs();
                SampleNetworkBytes(out downBytes, out upBytes);
                if (_hasNetSample && nowMs > _prevNetSampleMs)
                {
                    double dtSec = (nowMs - _prevNetSampleMs) / 1000.0;
                    if (dtSec > 0.05)
                    {
                        netDown = Math.Max(0.0, (downBytes - _prevNetDownBytes) / dtSec);
                        netUp = Math.Max(0.0, (upBytes - _prevNetUpBytes) / dtSec);
                    }
                }
                _prevNetDownBytes = downBytes;
                _prevNetUpBytes = upBytes;
                _prevNetSampleMs = nowMs;
                _hasNetSample = true;
            }

            try
            {
                var mem = new MEMORYSTATUSEX();
                mem.dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
                if (GlobalMemoryStatusEx(ref mem))
                {
                    ramTotalMb = mem.ullTotalPhys / (1024.0 * 1024.0);
                    ramUsedMb = (mem.ullTotalPhys - mem.ullAvailPhys) / (1024.0 * 1024.0);
                    ramPct = mem.ullTotalPhys > 0 ? (ramUsedMb * 100.0 / ramTotalMb) : 0.0;
                }
            }
            catch { }

            try
            {
                string sysRoot = Path.GetPathRoot(Environment.SystemDirectory);
                var di = new DriveInfo(sysRoot);
                if (di.IsReady && di.TotalSize > 0)
                {
                    diskPct = ((double)(di.TotalSize - di.AvailableFreeSpace) * 100.0) / (double)di.TotalSize;
                }
            }
            catch { }

            return new Dictionary<string, object>
            {
                { "cpuPct", Math.Round(cpuPct, 1) },
                { "ramUsedMb", Math.Round(ramUsedMb, 1) },
                { "ramTotalMb", Math.Round(ramTotalMb, 1) },
                { "ramPct", Math.Round(ramPct, 1) },
                { "diskPct", Math.Round(diskPct, 1) },
                { "netDownBytesPerSec", Math.Round(netDown, 1) },
                { "netUpBytesPerSec", Math.Round(netUp, 1) },
                { "uptimeSec", uptimeSec },
                { "timestamp", BridgeUtil.NowMs() }
            };
        }

        private static bool SampleSystemTimes(out ulong idle, out ulong kernel, out ulong user)
        {
            FILETIME ftIdle, ftKernel, ftUser;
            if (GetSystemTimes(out ftIdle, out ftKernel, out ftUser))
            {
                idle = ftIdle.ToUInt64();
                kernel = ftKernel.ToUInt64();
                user = ftUser.ToUInt64();
                return true;
            }
            idle = kernel = user = 0;
            return false;
        }

        private static void SampleNetworkBytes(out long downBytes, out long upBytes)
        {
            downBytes = 0;
            upBytes = 0;
            try
            {
                NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                foreach (NetworkInterface nic in nics)
                {
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel)
                        continue;
                    try
                    {
                        IPv4InterfaceStatistics stats = nic.GetIPv4Statistics();
                        downBytes += stats.BytesReceived;
                        upBytes += stats.BytesSent;
                    }
                    catch { }
                }
            }
            catch { }
        }

        public List<Dictionary<string, object>> ListProcesses(int limit)
        {
            if (limit <= 0) limit = 60;
            long nowMs = BridgeUtil.NowMs();
            int cpuCount = Math.Max(1, Environment.ProcessorCount);
            var list = new List<Dictionary<string, object>>();
            var activePids = new HashSet<int>();

            Process[] procs = Process.GetProcesses();
            foreach (Process p in procs)
            {
                try
                {
                    int pid = p.Id;
                    if (pid == 0) continue;
                    activePids.Add(pid);

                    double memMb = p.WorkingSet64 / (1024.0 * 1024.0);
                    double cpuPct = 0.0;
                    try
                    {
                        double totalMs = p.TotalProcessorTime.TotalMilliseconds;
                        lock (_telemetryLock)
                        {
                            KeyValuePair<double, long> prev;
                            if (_procCpuSamples.TryGetValue(pid, out prev) && nowMs > prev.Value)
                            {
                                double dt = nowMs - prev.Value;
                                double dCpu = totalMs - prev.Key;
                                if (dt > 0 && dCpu >= 0)
                                {
                                    cpuPct = Math.Min(100.0, (dCpu / (dt * cpuCount)) * 100.0);
                                }
                            }
                            _procCpuSamples[pid] = new KeyValuePair<double, long>(totalMs, nowMs);
                        }
                    }
                    catch { }

                    string title = string.Empty;
                    try { title = p.MainWindowTitle ?? string.Empty; } catch { }
                    string exePath = WindowManager.GetProcessExePath((uint)pid);
                    int threads = 0;
                    try { threads = p.Threads.Count; } catch { }
                    bool responding = true;
                    try { responding = p.Responding; } catch { }

                    var d = new Dictionary<string, object>
                    {
                        { "pid", pid },
                        { "name", p.ProcessName + ".exe" },
                        { "cpuPct", Math.Round(cpuPct, 1) },
                        { "memoryMb", Math.Round(memMb, 1) },
                        { "threads", threads },
                        { "responding", responding }
                    };
                    if (!string.IsNullOrEmpty(title)) d["title"] = title;
                    if (!string.IsNullOrEmpty(exePath)) d["exePath"] = exePath;
                    list.Add(d);
                }
                catch { }
                finally
                {
                    try { p.Dispose(); } catch { }
                }
            }

            // Prune dead PIDs from CPU delta cache
            lock (_telemetryLock)
            {
                var stale = new List<int>();
                foreach (int pid in _procCpuSamples.Keys)
                {
                    if (!activePids.Contains(pid)) stale.Add(pid);
                }
                foreach (int pid in stale) _procCpuSamples.Remove(pid);
            }

            list.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                double ca = BridgeUtil.GetDouble(a, "cpuPct", 0);
                double cb = BridgeUtil.GetDouble(b, "cpuPct", 0);
                int cmp = cb.CompareTo(ca);
                if (cmp != 0) return cmp;
                double ma = BridgeUtil.GetDouble(a, "memoryMb", 0);
                double mb = BridgeUtil.GetDouble(b, "memoryMb", 0);
                return mb.CompareTo(ma);
            });

            if (list.Count > limit)
            {
                list.RemoveRange(limit, list.Count - limit);
            }
            return list;
        }

        public bool KillProcess(int pid)
        {
            if (pid <= 4) return false;
            try
            {
                using (Process p = Process.GetProcessById(pid))
                {
                    p.Kill();
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public List<Dictionary<string, object>> ListInstalledApps(bool refresh)
        {
            lock (_appsLock)
            {
                if (!refresh && _cachedApps != null)
                {
                    return _cachedApps;
                }
            }

            var apps = new List<Dictionary<string, object>>();
            var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            string commonStart = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                @"Microsoft\Windows\Start Menu\Programs");
            string userStart = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                @"Microsoft\Windows\Start Menu\Programs");

            object wshShell = null;
            try
            {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                if (t != null) wshShell = Activator.CreateInstance(t);
            }
            catch { }

            string[] roots = new[] { commonStart, userStart };
            foreach (string root in roots)
            {
                if (!Directory.Exists(root)) continue;
                ScanStartMenuDir(root, root, wshShell, seenNames, apps);
            }

            if (wshShell != null)
            {
                try { Marshal.ReleaseComObject(wshShell); } catch { }
            }

            apps.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                return string.Compare(
                    BridgeUtil.GetString(a, "name", ""),
                    BridgeUtil.GetString(b, "name", ""),
                    StringComparison.OrdinalIgnoreCase);
            });

            lock (_appsLock)
            {
                _cachedApps = apps;
            }
            return apps;
        }

        private void ScanStartMenuDir(string root, string currentDir, object wshShell, HashSet<string> seenNames, List<Dictionary<string, object>> apps)
        {
            string[] files;
            try { files = Directory.GetFiles(currentDir, "*.lnk"); }
            catch { return; }

            foreach (string lnk in files)
            {
                try
                {
                    string name = Path.GetFileNameWithoutExtension(lnk);
                    if (string.IsNullOrWhiteSpace(name)) continue;
                    string lower = name.ToLowerInvariant();
                    if (lower.Contains("uninstall") || lower.Contains("readme") || lower.Contains("help") || lower.Contains("manual") || lower.Contains("website"))
                        continue;

                    string target = null;
                    string args = null;
                    string workDir = null;

                    if (wshShell != null)
                    {
                        object sc = null;
                        try
                        {
                            sc = wshShell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, wshShell, new object[] { lnk });
                            if (sc != null)
                            {
                                target = sc.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null) as string;
                                args = sc.GetType().InvokeMember("Arguments", BindingFlags.GetProperty, null, sc, null) as string;
                                workDir = sc.GetType().InvokeMember("WorkingDirectory", BindingFlags.GetProperty, null, sc, null) as string;
                            }
                        }
                        finally
                        {
                            if (sc != null) try { Marshal.ReleaseComObject(sc); } catch { }
                        }
                    }

                    if (string.IsNullOrWhiteSpace(target)) target = lnk;
                    if (target.EndsWith(".url", StringComparison.OrdinalIgnoreCase) ||
                        target.EndsWith(".chm", StringComparison.OrdinalIgnoreCase) ||
                        target.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) ||
                        target.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (seenNames.Contains(name)) continue;
                    seenNames.Add(name);

                    string rel = currentDir.Length > root.Length ? currentDir.Substring(root.Length).Trim('\\') : string.Empty;
                    string category = string.IsNullOrEmpty(rel) ? "Apps" : rel.Split('\\')[0];

                    string iconSource = File.Exists(target) ? target : lnk;
                    string cachedIcon = _capture.GetCachedIconPathIfExists(iconSource, 256);

                    var app = new Dictionary<string, object>
                    {
                        { "id", "app-" + Math.Abs((name + "|" + target).ToLowerInvariant().GetHashCode()) },
                        { "name", name },
                        { "targetPath", target },
                        { "shortcutPath", lnk },
                        { "category", category }
                    };
                    if (!string.IsNullOrEmpty(args)) app["arguments"] = args;
                    if (!string.IsNullOrEmpty(workDir)) app["workingDir"] = workDir;
                    if (!string.IsNullOrEmpty(cachedIcon)) app["iconPath"] = cachedIcon;

                    apps.Add(app);
                }
                catch { }
            }

            string[] subdirs;
            try { subdirs = Directory.GetDirectories(currentDir); }
            catch { return; }

            foreach (string sub in subdirs)
            {
                ScanStartMenuDir(root, sub, wshShell, seenNames, apps);
            }
        }

        public Dictionary<string, object> LaunchApp(string targetPath, string arguments, string workingDir)
        {
            if (string.IsNullOrWhiteSpace(targetPath))
            {
                return new Dictionary<string, object> { { "launched", false } };
            }

            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = targetPath,
                    Arguments = arguments ?? string.Empty,
                    UseShellExecute = true
                };
                if (!string.IsNullOrEmpty(workingDir) && Directory.Exists(workingDir))
                {
                    psi.WorkingDirectory = workingDir;
                }
                Process p = Process.Start(psi);
                var res = new Dictionary<string, object> { { "launched", true } };
                if (p != null)
                {
                    try { res["pid"] = p.Id; } catch { }
                    try { p.Dispose(); } catch { }
                }
                return res;
            }
            catch
            {
                return new Dictionary<string, object> { { "launched", false } };
            }
        }

        public void DisposeClipboardOnMessageThread()
        {
            if (_clipWindow != null)
            {
                try { _clipWindow.Dispose(); } catch { }
                _clipWindow = null;
            }
        }

        public void Dispose()
        {
            _disposed = true;
            if (_pollTimer != null)
            {
                try { _pollTimer.Dispose(); } catch { }
                _pollTimer = null;
            }
            foreach (var fsw in _fsWatchers)
            {
                try
                {
                    fsw.EnableRaisingEvents = false;
                    fsw.Dispose();
                }
                catch { }
            }
            _fsWatchers.Clear();
        }
    }
}
