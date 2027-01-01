using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace OosBridge
{
    internal static class Program
    {
        private const string BridgeVersion = "1.0.0";
        private static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        private static BridgeIo _io;
        private static AcrylicHelper _acrylic;
        private static OcrAndCapture _capture;
        private static WindowManager _windows;
        private static MediaBridge _media;
        private static AudioMixer _audio;
        private static InputHooks _hooks;
        private static SystemWatchers _watchers;

        private static Control _uiInvoker;
        private static readonly ManualResetEventSlim _uiReady = new ManualResetEventSlim(false);
        private static int _shutdownStarted;

        [MTAThread]
        public static int Main(string[] args)
        {
            EnablePerMonitorDpi();

            int parentPid = ParseParentPid(args);
            _io = new BridgeIo();
            _acrylic = new AcrylicHelper();
            _capture = new OcrAndCapture();
            _windows = new WindowManager(_io, _capture, parentPid);
            _media = new MediaBridge(_io);
            _audio = new AudioMixer(_io, _capture);
            _watchers = new SystemWatchers(_io, _windows, _capture);
            _hooks = new InputHooks(_io, _audio, _media, TriggerEmergencyRestore);

            // Mandatory crash-safe exit guards
            AppDomain.CurrentDomain.UnhandledException += delegate
            {
                PerformShutdownCleanup("unhandled_exception");
            };
            AppDomain.CurrentDomain.ProcessExit += delegate
            {
                PerformShutdownCleanup("process_exit");
            };
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                PerformShutdownCleanup("cancel_keypress");
                Environment.Exit(0);
            };

            // Start mandatory parent-PID watchdog thread
            if (parentPid > 0)
            {
                StartParentWatchdog(parentPid);
            }

            // Start dedicated STA Win32 message-pump thread for SetWinEventHook, clipboard listener, and overlays
            var uiThread = new Thread(RunUiMessageLoop);
            uiThread.Name = "OosUiMessageThread";
            uiThread.SetApartmentState(ApartmentState.STA);
            uiThread.IsBackground = true;
            uiThread.Start();
            _uiReady.Wait(3000);

            // Start native subsystems
            _audio.Start();
            _media.StartAsync();
            _hooks.Start();
            _watchers.StartWatchers();

            // Emit bridge.ready immediately
            _io.SendEvent("bridge.ready", new Dictionary<string, object>
            {
                { "version", BridgeVersion },
                { "pid", Process.GetCurrentProcess().Id },
                { "workArea", _windows.GetCurrentWorkAreaDict() }
            });

            // Emit initial wallpaper luminance asynchronously
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    _io.SendEvent("wallpaper.luminance", _acrylic.GetWallpaperLuminance());
                }
                catch { }
            });

            // NDJSON stdin command loop
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    HandleRequestLine(line);
                }
            }
            catch
            {
            }
            finally
            {
                PerformShutdownCleanup("stdin_closed");
            }

            return 0;
        }

        private static void EnablePerMonitorDpi()
        {
            try
            {
                if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))
                    return;
            }
            catch { }

            try { SetProcessDPIAware(); } catch { }
        }

        private static int ParseParentPid(string[] args)
        {
            if (args == null) return 0;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (string.Equals(a, "--parent-pid", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    int pid;
                    if (int.TryParse(args[i + 1], out pid) && pid > 0) return pid;
                }
                else if (a.StartsWith("--parent-pid=", StringComparison.OrdinalIgnoreCase))
                {
                    int pid;
                    if (int.TryParse(a.Substring("--parent-pid=".Length), out pid) && pid > 0) return pid;
                }
            }
            return 0;
        }

        private static void StartParentWatchdog(int parentPid)
        {
            var t = new Thread(delegate()
            {
                try
                {
                    using (Process parent = Process.GetProcessById(parentPid))
                    {
                        parent.WaitForExit();
                    }
                }
                catch
                {
                    // Parent already exited
                }

                PerformShutdownCleanup("parent_exited");
                Environment.Exit(0);
            });
            t.Name = "OosParentWatchdog";
            t.IsBackground = true;
            t.Start();
        }

        private static void RunUiMessageLoop()
        {
            try
            {
                Application.EnableVisualStyles();
                _uiInvoker = new Control();
                IntPtr forceHandle = _uiInvoker.Handle;
                if (forceHandle == IntPtr.Zero) { }

                _windows.InstallHooksOnCurrentMessageThread();
                _watchers.InstallClipboardOnMessageThread();
                _uiReady.Set();

                Application.Run();
            }
            catch
            {
                _uiReady.Set();
            }
        }

        private static void TriggerEmergencyRestore(string reason)
        {
            try
            {
                _windows.RestoreAll();
            }
            catch { }

            try
            {
                _io.SendEvent("system.emergencyRestore", new Dictionary<string, object>
                {
                    { "reason", reason ?? "emergency" },
                    { "timestamp", BridgeUtil.NowMs() }
                });
            }
            catch { }
        }

        private static void PerformShutdownCleanup(string reason)
        {
            if (Interlocked.Exchange(ref _shutdownStarted, 1) != 0)
                return;

            // Step 1: Always restore stock Windows taskbar, WorkArea, and hidden HWNDs immediately
            try { if (_windows != null) _windows.RestoreAll(); } catch { }
            try { if (_hooks != null) _hooks.Dispose(); } catch { }
            try { if (_windows != null) _windows.Dispose(); } catch { }

            try
            {
                if (_uiInvoker != null && _uiInvoker.IsHandleCreated)
                {
                    _uiInvoker.BeginInvoke(new Action(delegate
                    {
                        try { if (_watchers != null) _watchers.DisposeClipboardOnMessageThread(); } catch { }
                        try { Application.ExitThread(); } catch { }
                    }));
                }
            }
            catch { }

            try { if (_watchers != null) _watchers.Dispose(); } catch { }
            try { if (_media != null) _media.Dispose(); } catch { }
            try { if (_audio != null) _audio.Dispose(); } catch { }
        }

        private static T RunOnStaUi<T>(Func<T> func)
        {
            if (_uiInvoker != null && _uiInvoker.IsHandleCreated && _uiInvoker.InvokeRequired)
            {
                return (T)_uiInvoker.Invoke(func);
            }
            return func();
        }

        private static void HandleRequestLine(string line)
        {
            Dictionary<string, object> req;
            try
            {
                req = _io.ParseLine(line);
            }
            catch
            {
                return;
            }

            if (req == null || !req.ContainsKey("id") || !req.ContainsKey("cmd"))
                return;

            long id;
            try
            {
                id = Convert.ToInt64(req["id"]);
            }
            catch
            {
                return;
            }

            string cmd = BridgeUtil.GetString(req, "cmd", string.Empty);
            Dictionary<string, object> p = BridgeUtil.GetDict(req, "params");

            // Interactive UI commands (OCR snip, color picker) run asynchronously so stdin stays responsive
            if (cmd == "ocr.captureRegion" || cmd == "color.pick")
            {
                ThreadPool.QueueUserWorkItem(delegate
                {
                    DispatchCommandSafe(id, cmd, p);
                });
                return;
            }

            DispatchCommandSafe(id, cmd, p);
        }

        private static void DispatchCommandSafe(long id, string cmd, Dictionary<string, object> p)
        {
            try
            {
                object result = DispatchCommand(cmd, p);
                _io.SendResponse(id, result);
            }
            catch (UnknownCommandException uce)
            {
                _io.SendError(id, uce.Message, "UNKNOWN_COMMAND");
            }
            catch (Exception ex)
            {
                _io.SendError(id, ex.Message, "BRIDGE_ERROR");
            }
        }

        private static object DispatchCommand(string cmd, Dictionary<string, object> p)
        {
            switch (cmd)
            {
                // Lifecycle / Health
                case "system.ping":
                    return new Dictionary<string, object>
                    {
                        { "pong", true },
                        { "version", BridgeVersion },
                        { "pid", Process.GetCurrentProcess().Id }
                    };

                // Section A: Hardware Acrylic, Dark Titlebars, Wallpaper Luminance
                case "acrylic.apply":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    string tint = BridgeUtil.GetString(p, "tintColor", null);
                    string state = BridgeUtil.GetString(p, "accentState", "acrylic");
                    return new Dictionary<string, object> { { "applied", _acrylic.ApplyAcrylic(hwnd, tint, state) } };
                }

                case "window.setDarkTitlebar":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    bool enabled = BridgeUtil.GetBool(p, "enabled", true);
                    return new Dictionary<string, object> { { "applied", _acrylic.SetDarkTitlebar(hwnd, enabled) } };
                }

                case "window.setAcrylicDragSafe":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    bool enabled = BridgeUtil.GetBool(p, "enabled", false);
                    return new Dictionary<string, object> { { "applied", _acrylic.SetAcrylicDragSafe(hwnd, enabled) } };
                }

                case "wallpaper.getLuminance":
                    return _acrylic.GetWallpaperLuminance();

                // Section B: Window Tracking, Atomic Tiling, Workspaces, Safe Taskbar & WorkArea
                case "window.list":
                {
                    bool includeThumbs = BridgeUtil.GetBool(p, "includeThumbnails", false);
                    bool includeMin = BridgeUtil.GetBool(p, "includeMinimized", true);
                    return new Dictionary<string, object>
                    {
                        { "windows", _windows.ListWindows(includeThumbs, includeMin) }
                    };
                }

                case "window.focus":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    return new Dictionary<string, object> { { "focused", _windows.FocusWindow(hwnd) } };
                }

                case "window.minimize":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    return new Dictionary<string, object> { { "minimized", _windows.MinimizeWindow(hwnd) } };
                }

                case "window.maximize":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    return new Dictionary<string, object> { { "maximized", _windows.MaximizeWindow(hwnd) } };
                }

                case "window.restore":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    return new Dictionary<string, object> { { "restored", _windows.RestoreWindow(hwnd) } };
                }

                case "window.close":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    return new Dictionary<string, object> { { "closed", _windows.CloseWindow(hwnd) } };
                }

                case "window.setRect":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    var r = BridgeUtil.GetDict(p, "rect");
                    bool activate = BridgeUtil.GetBool(p, "activate", false);
                    if (r == null) return new Dictionary<string, object> { { "moved", false } };
                    bool moved = _windows.SetWindowRect(
                        hwnd,
                        BridgeUtil.GetInt(r, "x", 0),
                        BridgeUtil.GetInt(r, "y", 0),
                        BridgeUtil.GetInt(r, "w", 800),
                        BridgeUtil.GetInt(r, "h", 600),
                        activate);
                    return new Dictionary<string, object> { { "moved", moved } };
                }

                case "window.splitResize":
                {
                    IntPtr leftHwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("leftHwnd") ? p["leftHwnd"] : null);
                    IntPtr rightHwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("rightHwnd") ? p["rightHwnd"] : null);
                    var lr = BridgeUtil.GetDict(p, "leftRect");
                    var rr = BridgeUtil.GetDict(p, "rightRect");
                    if (lr == null || rr == null) return new Dictionary<string, object> { { "resized", false } };
                    bool resized = _windows.SplitResize(
                        leftHwnd,
                        BridgeUtil.GetInt(lr, "x", 0),
                        BridgeUtil.GetInt(lr, "y", 0),
                        BridgeUtil.GetInt(lr, "w", 640),
                        BridgeUtil.GetInt(lr, "h", 600),
                        rightHwnd,
                        BridgeUtil.GetInt(rr, "x", 640),
                        BridgeUtil.GetInt(rr, "y", 0),
                        BridgeUtil.GetInt(rr, "w", 640),
                        BridgeUtil.GetInt(rr, "h", 600));
                    return new Dictionary<string, object> { { "resized", resized } };
                }

                case "window.setBatchVisibility":
                {
                    var showList = BridgeUtil.GetStringList(p, "showHwnds");
                    var hideList = BridgeUtil.GetStringList(p, "hideHwnds");
                    return _windows.SetBatchVisibility(showList, hideList);
                }

                case "window.getThumbnail":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    int maxW = BridgeUtil.GetInt(p, "maxWidth", 360);
                    int maxH = BridgeUtil.GetInt(p, "maxHeight", 220);
                    string dataUrl = _capture.CaptureWindowThumbnail(hwnd, maxW, maxH);
                    return new Dictionary<string, object>
                    {
                        { "hwnd", BridgeUtil.FormatHwnd(hwnd) },
                        { "dataUrl", dataUrl }
                    };
                }

                case "window.setOpacity":
                {
                    IntPtr hwnd = BridgeUtil.ParseHwnd(p != null && p.ContainsKey("hwnd") ? p["hwnd"] : null);
                    double opacity = BridgeUtil.GetDouble(p, "opacity", 1.0);
                    return new Dictionary<string, object> { { "applied", _windows.SetWindowOpacity(hwnd, opacity) } };
                }

                case "taskbar.setVisible":
                {
                    bool visible = BridgeUtil.GetBool(p, "visible", true);
                    return new Dictionary<string, object> { { "visible", _windows.SetTaskbarVisible(visible) } };
                }

                case "workarea.reserve":
                {
                    int top = BridgeUtil.GetInt(p, "top", 0);
                    int bottom = BridgeUtil.GetInt(p, "bottom", 0);
                    int left = BridgeUtil.GetInt(p, "left", 0);
                    int right = BridgeUtil.GetInt(p, "right", 0);
                    return _windows.ReserveWorkArea(top, bottom, left, right);
                }

                case "workarea.restore":
                    return _windows.RestoreWorkArea();

                case "system.restoreAll":
                    return new Dictionary<string, object> { { "restored", _windows.RestoreAll() } };

                // Section C: WinRT SMTC Media
                case "media.getState":
                    return _media.GetState();

                case "media.playPause":
                    return new Dictionary<string, object> { { "ok", _media.PlayPause() } };

                case "media.next":
                    return new Dictionary<string, object> { { "ok", _media.Next() } };

                case "media.prev":
                    return new Dictionary<string, object> { { "ok", _media.Prev() } };

                // Section D: Windows Core Audio Master & Per-App Volume Mixer
                case "audio.getState":
                    return _audio.GetState();

                case "audio.setMasterVolume":
                {
                    double vol = BridgeUtil.GetDouble(p, "volume", 0.5);
                    return new Dictionary<string, object> { { "volume", _audio.SetMasterVolume(vol) } };
                }

                case "audio.setMasterMute":
                {
                    bool muted = BridgeUtil.GetBool(p, "muted", false);
                    return new Dictionary<string, object> { { "muted", _audio.SetMasterMute(muted) } };
                }

                case "audio.setAppVolume":
                {
                    int pid = BridgeUtil.GetInt(p, "pid", 0);
                    double vol = BridgeUtil.GetDouble(p, "volume", 1.0);
                    return new Dictionary<string, object>
                    {
                        { "pid", pid },
                        { "volume", _audio.SetAppVolume(pid, vol) }
                    };
                }

                case "audio.setAppMute":
                {
                    int pid = BridgeUtil.GetInt(p, "pid", 0);
                    bool muted = BridgeUtil.GetBool(p, "muted", false);
                    return new Dictionary<string, object>
                    {
                        { "pid", pid },
                        { "muted", _audio.SetAppMute(pid, muted) }
                    };
                }

                // Section E: Global Keyboard & Hardware Hooks
                case "hooks.configure":
                    return new Dictionary<string, object> { { "config", _hooks.Configure(p) } };

                case "hooks.getConfig":
                    return new Dictionary<string, object> { { "config", _hooks.GetConfig() } };

                // Section F: Watchers, Icons, OCR, Color Picker, Fullscreen, Telemetry, Processes, Apps
                case "clipboard.getCurrent":
                {
                    var item = RunOnStaUi(delegate { return _watchers.ReadClipboardOnStaThread(); });
                    if (item == null) item = _watchers.GetLastClipboardItem();
                    return new Dictionary<string, object> { { "item", item } };
                }

                case "clipboard.setText":
                {
                    string text = BridgeUtil.GetString(p, "text", string.Empty);
                    bool copied = RunOnStaUi(delegate
                    {
                        try
                        {
                            if (!string.IsNullOrEmpty(text)) Clipboard.SetText(text);
                            else Clipboard.Clear();
                            return true;
                        }
                        catch
                        {
                            return false;
                        }
                    });
                    return new Dictionary<string, object> { { "copied", copied } };
                }

                case "watchers.listRecent":
                {
                    string folder = BridgeUtil.GetString(p, "folder", null);
                    int limit = BridgeUtil.GetInt(p, "limit", 25);
                    return new Dictionary<string, object> { { "files", _watchers.ListRecentFiles(folder, limit) } };
                }

                case "icons.extract":
                {
                    string targetPath = BridgeUtil.GetString(p, "targetPath", string.Empty);
                    int size = BridgeUtil.GetInt(p, "size", 256);
                    string iconPath = _capture.ExtractIcon(targetPath, size);
                    return new Dictionary<string, object> { { "iconPath", iconPath } };
                }

                case "ocr.captureRegion":
                {
                    bool copy = BridgeUtil.GetBool(p, "copyToClipboard", true);
                    return RunOnStaUi(delegate
                    {
                        return _capture.CaptureRegionOcr(copy, delegate(string txt)
                        {
                            if (!string.IsNullOrEmpty(txt)) Clipboard.SetText(txt);
                        });
                    });
                }

                case "color.pick":
                {
                    bool copy = BridgeUtil.GetBool(p, "copyToClipboard", true);
                    return RunOnStaUi(delegate
                    {
                        return _capture.PickColor(copy, delegate(string hex)
                        {
                            if (!string.IsNullOrEmpty(hex)) Clipboard.SetText(hex);
                        });
                    });
                }

                case "system.getFullscreenState":
                    return _watchers.GetFullscreenState();

                case "system.getTelemetry":
                    return _watchers.GetTelemetry();

                case "system.listProcesses":
                {
                    int limit = BridgeUtil.GetInt(p, "limit", 60);
                    return new Dictionary<string, object> { { "processes", _watchers.ListProcesses(limit) } };
                }

                case "system.killProcess":
                {
                    int pid = BridgeUtil.GetInt(p, "pid", 0);
                    return new Dictionary<string, object> { { "killed", _watchers.KillProcess(pid) } };
                }

                case "apps.listInstalled":
                {
                    bool refresh = BridgeUtil.GetBool(p, "refresh", false);
                    return new Dictionary<string, object> { { "apps", _watchers.ListInstalledApps(refresh) } };
                }

                case "apps.launch":
                {
                    string targetPath = BridgeUtil.GetString(p, "targetPath", string.Empty);
                    string arguments = BridgeUtil.GetString(p, "arguments", null);
                    string workingDir = BridgeUtil.GetString(p, "workingDir", null);
                    return _watchers.LaunchApp(targetPath, arguments, workingDir);
                }

                default:
                    throw new UnknownCommandException("Unknown bridge command: " + cmd);
            }
        }

        private sealed class UnknownCommandException : Exception
        {
            public UnknownCommandException(string msg) : base(msg) { }
        }
    }
}
