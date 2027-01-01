using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace OosBridge
{
    internal sealed class InputHooks : IDisposable
    {
        private const int WH_KEYBOARD_LL = 13;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_KEYUP = 0x0101;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_SYSKEYUP = 0x0105;
        private const uint WM_QUIT = 0x0012;

        private const uint LLKHF_INJECTED = 0x10;
        private const uint KEYEVENTF_KEYUP = 0x0002;

        private const int VK_TAB = 0x09;
        private const int VK_SHIFT = 0x10;
        private const int VK_CONTROL = 0x11;
        private const int VK_MENU = 0x12; // Alt
        private const int VK_ESCAPE = 0x1B;
        private const int VK_SPACE = 0x20;
        private const int VK_LEFT = 0x25;
        private const int VK_UP = 0x26;
        private const int VK_RIGHT = 0x27;
        private const int VK_DOWN = 0x28;
        private const int VK_1 = 0x31;
        private const int VK_2 = 0x32;
        private const int VK_3 = 0x33;
        private const int VK_E = 0x45;
        private const int VK_R = 0x52;
        private const int VK_V = 0x56;
        private const int VK_LWIN = 0x5B;
        private const int VK_RWIN = 0x5C;
        private const int VK_LSHIFT = 0xA0;
        private const int VK_RSHIFT = 0xA1;
        private const int VK_LCONTROL = 0xA2;
        private const int VK_RCONTROL = 0xA3;
        private const int VK_LMENU = 0xA4;
        private const int VK_RMENU = 0xA5;

        private const int VK_VOLUME_MUTE = 0xAD;
        private const int VK_VOLUME_DOWN = 0xAE;
        private const int VK_VOLUME_UP = 0xAF;
        private const int VK_MEDIA_NEXT_TRACK = 0xB0;
        private const int VK_MEDIA_PREV_TRACK = 0xB1;
        private const int VK_MEDIA_PLAY_PAUSE = 0xB3;
        private const byte VK_DUMMY_MASK = 0xFF;

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public IntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public int ptX;
            public int ptY;
        }

        private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        private static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        private static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern IntPtr DispatchMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern bool PostThreadMessage(uint idThread, uint msg, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        private readonly BridgeIo _io;
        private readonly AudioMixer _audio;
        private readonly MediaBridge _media;
        private readonly Action<string> _onEmergencyRestore;

        private readonly object _cfgLock = new object();
        private bool _interceptAltTab;
        private bool _interceptSoloWin;
        private bool _interceptWinE;
        private bool _interceptWinV;
        private bool _interceptWinArrows;
        private bool _interceptCtrlShiftEsc;
        private bool _interceptAltSpace;
        private bool _interceptAltWorkspaces;

        // Solo Win tracking state (accessed only on hook thread)
        private bool _winDown;
        private bool _winUsedWithOtherKey;
        private bool _suppressNextWinUpStartMenu;

        private Thread _hookThread;
        private uint _hookThreadId;
        private IntPtr _hookHandle = IntPtr.Zero;
        private LowLevelKeyboardProc _hookProc;
        private volatile bool _disposed;

        public InputHooks(BridgeIo io, AudioMixer audio, MediaBridge media, Action<string> onEmergencyRestore)
        {
            _io = io;
            _audio = audio;
            _media = media;
            _onEmergencyRestore = onEmergencyRestore;
        }

        public void Start()
        {
            _hookThread = new Thread(HookThreadMain);
            _hookThread.Name = "OosKeyboardHookThread";
            _hookThread.IsBackground = true;
            _hookThread.Start();
        }

        private void HookThreadMain()
        {
            _hookThreadId = GetCurrentThreadId();
            _hookProc = new LowLevelKeyboardProc(KeyboardHookCallback);

            IntPtr hMod = IntPtr.Zero;
            try
            {
                using (Process curProc = Process.GetCurrentProcess())
                using (ProcessModule curMod = curProc.MainModule)
                {
                    if (curMod != null) hMod = GetModuleHandle(curMod.ModuleName);
                }
            }
            catch
            {
            }

            _hookHandle = SetWindowsHookEx(WH_KEYBOARD_LL, _hookProc, hMod, 0);
            if (_hookHandle == IntPtr.Zero) return;

            MSG msg;
            while (!_disposed && GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }

            if (_hookHandle != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookHandle);
                _hookHandle = IntPtr.Zero;
            }
        }

        public Dictionary<string, object> Configure(Dictionary<string, object> p)
        {
            lock (_cfgLock)
            {
                if (p != null)
                {
                    if (p.ContainsKey("interceptAltTab")) _interceptAltTab = BridgeUtil.GetBool(p, "interceptAltTab", _interceptAltTab);
                    if (p.ContainsKey("interceptSoloWin")) _interceptSoloWin = BridgeUtil.GetBool(p, "interceptSoloWin", _interceptSoloWin);
                    if (p.ContainsKey("interceptWinE")) _interceptWinE = BridgeUtil.GetBool(p, "interceptWinE", _interceptWinE);
                    if (p.ContainsKey("interceptWinV")) _interceptWinV = BridgeUtil.GetBool(p, "interceptWinV", _interceptWinV);
                    if (p.ContainsKey("interceptWinArrows")) _interceptWinArrows = BridgeUtil.GetBool(p, "interceptWinArrows", _interceptWinArrows);
                    if (p.ContainsKey("interceptCtrlShiftEsc")) _interceptCtrlShiftEsc = BridgeUtil.GetBool(p, "interceptCtrlShiftEsc", _interceptCtrlShiftEsc);
                    if (p.ContainsKey("interceptAltSpace")) _interceptAltSpace = BridgeUtil.GetBool(p, "interceptAltSpace", _interceptAltSpace);
                    if (p.ContainsKey("interceptAltWorkspaces")) _interceptAltWorkspaces = BridgeUtil.GetBool(p, "interceptAltWorkspaces", _interceptAltWorkspaces);
                }
                return GetConfigLocked();
            }
        }

        public Dictionary<string, object> GetConfig()
        {
            lock (_cfgLock)
            {
                return GetConfigLocked();
            }
        }

        private Dictionary<string, object> GetConfigLocked()
        {
            return new Dictionary<string, object>
            {
                { "interceptAltTab", _interceptAltTab },
                { "interceptSoloWin", _interceptSoloWin },
                { "interceptWinE", _interceptWinE },
                { "interceptWinV", _interceptWinV },
                { "interceptWinArrows", _interceptWinArrows },
                { "interceptCtrlShiftEsc", _interceptCtrlShiftEsc },
                { "interceptAltSpace", _interceptAltSpace },
                { "interceptAltWorkspaces", _interceptAltWorkspaces }
            };
        }

        private static bool IsKeyDown(int vk)
        {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        private IntPtr KeyboardHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode < 0 || _disposed)
            {
                return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
            }

            try
            {
                var kb = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));

                // Never intercept our own injected mask key
                if ((kb.flags & LLKHF_INJECTED) != 0)
                {
                    return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                }

                int msg = wParam.ToInt32();
                bool isDown = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                bool isUp = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                int vk = (int)kb.vkCode;

                bool ctrlDown = IsKeyDown(VK_CONTROL) || IsKeyDown(VK_LCONTROL) || IsKeyDown(VK_RCONTROL);
                bool altDown = IsKeyDown(VK_MENU) || IsKeyDown(VK_LMENU) || IsKeyDown(VK_RMENU);
                bool shiftDown = IsKeyDown(VK_SHIFT) || IsKeyDown(VK_LSHIFT) || IsKeyDown(VK_RSHIFT);
                bool winKey = vk == VK_LWIN || vk == VK_RWIN;

                // 1. ALWAYS-ACTIVE NON-DISABLEABLE EMERGENCY RESTORE: Ctrl+Alt+Shift+R
                if (isDown && vk == VK_R && ctrlDown && altDown && shiftDown)
                {
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        try
                        {
                            if (_onEmergencyRestore != null)
                            {
                                _onEmergencyRestore("hotkey:Ctrl+Alt+Shift+R");
                            }
                            EmitShortcut("emergency_restore");
                        }
                        catch { }
                    });
                    return (IntPtr)1;
                }

                // 2. Hardware volume & media keys: ALWAYS pass through natively + emit hud.hardwareKey
                if (isDown)
                {
                    string hwKey = MapHardwareHudKey(vk);
                    if (hwKey != null)
                    {
                        string captured = hwKey;
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            EmitHardwareHudEvent(captured);
                        });
                        return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                    }
                }

                // Snapshot toggle flags without blocking
                bool cAltTab, cSoloWin, cWinE, cWinV, cWinArrows, cCtrlShiftEsc, cAltSpace, cAltWs;
                lock (_cfgLock)
                {
                    cAltTab = _interceptAltTab;
                    cSoloWin = _interceptSoloWin;
                    cWinE = _interceptWinE;
                    cWinV = _interceptWinV;
                    cWinArrows = _interceptWinArrows;
                    cCtrlShiftEsc = _interceptCtrlShiftEsc;
                    cAltSpace = _interceptAltSpace;
                    cAltWs = _interceptAltWorkspaces;
                }

                // 3. Track Win key state for clean Solo Win tap & Win+<key> combos
                if (winKey)
                {
                    if (isDown)
                    {
                        if (!_winDown)
                        {
                            _winDown = true;
                            _winUsedWithOtherKey = false;
                            _suppressNextWinUpStartMenu = false;
                        }
                    }
                    else if (isUp)
                    {
                        bool wasSolo = _winDown && !_winUsedWithOtherKey;
                        bool suppressMenu = _suppressNextWinUpStartMenu || (wasSolo && cSoloWin);
                        _winDown = false;
                        _winUsedWithOtherKey = false;
                        _suppressNextWinUpStartMenu = false;

                        if (suppressMenu)
                        {
                            // Mask Start Menu activation cleanly while letting Windows see Win key release
                            keybd_event(VK_DUMMY_MASK, 0, 0, UIntPtr.Zero);
                            keybd_event(VK_DUMMY_MASK, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                        }

                        if (wasSolo && cSoloWin)
                        {
                            EmitShortcutAsync("launchpad");
                        }
                    }
                    return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                }

                if (_winDown && isDown)
                {
                    _winUsedWithOtherKey = true;

                    if (cWinE && vk == VK_E && !ctrlDown && !altDown && !shiftDown)
                    {
                        _suppressNextWinUpStartMenu = true;
                        EmitShortcutAsync("finder");
                        return (IntPtr)1;
                    }
                    if (cWinV && vk == VK_V && !ctrlDown && !altDown && !shiftDown)
                    {
                        _suppressNextWinUpStartMenu = true;
                        EmitShortcutAsync("clipboard_wing");
                        return (IntPtr)1;
                    }
                    if (cWinArrows && !ctrlDown && !altDown && !shiftDown)
                    {
                        if (vk == VK_LEFT) { _suppressNextWinUpStartMenu = true; EmitShortcutAsync("tile_left"); return (IntPtr)1; }
                        if (vk == VK_RIGHT) { _suppressNextWinUpStartMenu = true; EmitShortcutAsync("tile_right"); return (IntPtr)1; }
                        if (vk == VK_UP) { _suppressNextWinUpStartMenu = true; EmitShortcutAsync("maximize"); return (IntPtr)1; }
                        if (vk == VK_DOWN) { _suppressNextWinUpStartMenu = true; EmitShortcutAsync("minimize"); return (IntPtr)1; }
                    }
                    // All other Win+ combos (Win+D, Win+L, Win+Shift+S, etc.) pass through untouched!
                    return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                }

                // 4. Non-Win toggleable shortcuts
                if (isDown)
                {
                    if (cAltTab && altDown && !ctrlDown && vk == VK_TAB)
                    {
                        EmitShortcutAsync(shiftDown ? "alt_tab_reverse" : "alt_tab");
                        return (IntPtr)1;
                    }

                    if (cCtrlShiftEsc && ctrlDown && shiftDown && !altDown && vk == VK_ESCAPE)
                    {
                        EmitShortcutAsync("activity_monitor");
                        return (IntPtr)1;
                    }

                    if (cAltSpace && altDown && !ctrlDown && !shiftDown && vk == VK_SPACE)
                    {
                        EmitShortcutAsync("spotlight");
                        return (IntPtr)1;
                    }

                    if (cAltWs && altDown && !ctrlDown && !shiftDown)
                    {
                        if (vk == VK_1) { EmitShortcutAsync("workspace_1"); return (IntPtr)1; }
                        if (vk == VK_2) { EmitShortcutAsync("workspace_2"); return (IntPtr)1; }
                        if (vk == VK_3) { EmitShortcutAsync("workspace_3"); return (IntPtr)1; }
                    }
                }
            }
            catch
            {
            }

            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        private static string MapHardwareHudKey(int vk)
        {
            switch (vk)
            {
                case VK_VOLUME_UP: return "volume_up";
                case VK_VOLUME_DOWN: return "volume_down";
                case VK_VOLUME_MUTE: return "volume_mute";
                case VK_MEDIA_PLAY_PAUSE: return "media_play_pause";
                case VK_MEDIA_NEXT_TRACK: return "media_next";
                case VK_MEDIA_PREV_TRACK: return "media_prev";
                default: return null;
            }
        }

        private void EmitHardwareHudEvent(string key)
        {
            try
            {
                // Slight delay on volume keys so Windows finishes applying the step before we sample
                if (key.StartsWith("volume_")) Thread.Sleep(25);

                var data = new Dictionary<string, object>
                {
                    { "key", key },
                    { "timestamp", BridgeUtil.NowMs() }
                };

                if (key.StartsWith("volume_") && _audio != null)
                {
                    double vol;
                    bool muted;
                    _audio.GetQuickMasterVolume(out vol, out muted);
                    data["volume"] = vol;
                    data["muted"] = muted;
                }
                else if (key.StartsWith("media_") && _media != null)
                {
                    var ms = _media.GetCachedStateSnapshot();
                    if (ms != null)
                    {
                        string title = BridgeUtil.GetString(ms, "title", "");
                        string artist = BridgeUtil.GetString(ms, "artist", "");
                        string status = BridgeUtil.GetString(ms, "playbackStatus", "Unknown");
                        if (!string.IsNullOrEmpty(title)) data["trackTitle"] = title;
                        if (!string.IsNullOrEmpty(artist)) data["trackArtist"] = artist;
                        data["playbackStatus"] = status;
                    }
                }

                _io.SendEvent("hud.hardwareKey", data);
            }
            catch
            {
            }
        }

        private void EmitShortcutAsync(string action)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                EmitShortcut(action);
            });
        }

        private void EmitShortcut(string action)
        {
            _io.SendEvent("shortcut.triggered", new Dictionary<string, object>
            {
                { "action", action },
                { "timestamp", BridgeUtil.NowMs() }
            });
        }

        public void Dispose()
        {
            _disposed = true;
            if (_hookThreadId != 0)
            {
                try { PostThreadMessage(_hookThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero); } catch { }
            }
            if (_hookHandle != IntPtr.Zero)
            {
                try { UnhookWindowsHookEx(_hookHandle); } catch { }
                _hookHandle = IntPtr.Zero;
            }
        }
    }
}
