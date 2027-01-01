# O-OS — Native Win32 / DWM / WinRT Bridge Specification (`o-os-bridge.exe`)

## 1. Build & Compilation Strategy (Zero External SDK Required)

Confirmed installed on target Windows 10 Build `19045`:
- Compiler: `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`
- WinRT Metadata: `C:\Windows\System32\WinMetadata\Windows.Media.winmd`, `Windows.Graphics.winmd`, `Windows.Storage.winmd`, `Windows.Foundation.winmd`
- Runtime Bridge: `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll`

Compile a single self-contained 64-bit executable (`native/bin/o-os-bridge.exe`) with `native/build-bridge.ps1` using `/platform:x64 /optimize+`.

---

## 2. Architecture: Single Persistent Daemon + Push Events

**NEVER spawn PowerShell or short-lived executables on timers.**
Electron spawns **one** long-lived `o-os-bridge.exe` process at startup and communicates over **newline-delimited JSON (NDJSON)** on `stdin` (commands/requests) and `stdout` (responses + unsolicited push events).

```jsonc
// Request (Electron -> Bridge)
{ "id": 42, "cmd": "audio.setAppVolume", "params": { "pid": 12840, "volume": 0.65 } }

// Response (Bridge -> Electron)
{ "id": 42, "ok": true, "result": { "volume": 0.65 } }

// Push Event (Bridge -> Electron, id omitted)
{ "event": "window.foreground", "data": { "hwnd": "0x001A04B2", "title": "Visual Studio Code", "exe": "Code.exe", "isMaximized": false, "isFullscreen": false, "rect": { "x": 12, "y": 36, "w": 942, "h": 1032 } } }
```

---

## 3. Required Native Modules & Exact Windows APIs

### A. Real Hardware Glass & Wallpaper Luminance (`AcrylicHelper.cs`)
- `SetWindowCompositionAttribute(hwnd, ACCENT_ENABLE_ACRYLICBLURBEHIND, tintColor)` for Menu Bar, Dynamic Island, Utility Wing, Dock, Control Center, Spotlight, `Alt+Tab`, Launchpad, and Native App sidebars.
- `DwmSetWindowAttribute(hwnd, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, 1)` to force dark titlebars on stubborn Win32 windows.
- `SystemParametersInfo(SPI_GETDESKWALLPAPER)` → sample wallpaper top/bottom luminance once on startup/change and emit `wallpaper.luminance` so the UI auto-calibrates frosted glass contrast.
- Helper command `window.setAcrylicDragSafe(hwnd, enabled)` to pause Win10 acrylic during active window drags and re-enable on mouse-up (eliminating Win10 acrylic drag stutter).

### B. Push Window Tracking, Atomic Tiling & Safe Taskbar (`WindowManager.cs`)
- `SetWinEventHook` on:
  - `EVENT_SYSTEM_FOREGROUND`
  - `EVENT_OBJECT_LOCATIONCHANGE` (throttled cleanly to 60Hz for foreground/split windows)
  - `EVENT_SYSTEM_MINIMIZESTART` / `EVENT_SYSTEM_MINIMIZEEND`
  - `EVENT_OBJECT_CREATE` / `EVENT_OBJECT_DESTROY` / `EVENT_OBJECT_NAMECHANGE`
- `EnumWindows` + `IsWindowVisible` + `DwmGetWindowAttribute(DWMWA_CLOAKED)` to list real taskbar-eligible open windows with minimized state, rect, process name, and PID.
- **Atomic Split Resizing:** `BeginDeferWindowPos` → `DeferWindowPos` (left HWND + right HWND) → `EndDeferWindowPos` so dragging the Living Center Split Seam moves both real Windows apps in one atomic frame.
- **Virtual Workspaces (`1 · Work`, `2 · Study`, `3 · Chill`):** Fast HWND-group show/hide (`ShowWindowAsync`) with guaranteed restore of all hidden HWNDs on exit!
- **WorkArea Reservation:** `SystemParametersInfo(SPI_SETWORKAREA, 0, { left: 0, top: 28, right: 1920, bottom: 1080 }, SPIF_SENDCHANGE)` — ALWAYS caches the original `WorkArea` before changing it!
- **Safe Taskbar Toggle:** `FindWindow("Shell_TrayWnd", null)` + `ShowWindow(SW_HIDE / SW_SHOW)`.
- **MANDATORY CRASH-SAFE GUARD:**
  - `o-os-bridge.exe` monitors parent Electron PID (`Process.GetProcessById(parentPid).WaitForExit()`). If Electron crashes or is killed forcefully, `o-os-bridge.exe` **IMMEDIATELY restores `Shell_TrayWnd`, restores the original `WorkArea`, unhides any workspace-hidden windows, removes keyboard hooks, and exits cleanly.**

### C. Media Now Playing (`MediaBridge.cs`)
- WinRT `GlobalSystemMediaTransportControlsSessionManager.RequestAsync()`.
- Subscribes to `CurrentSessionChanged`, `MediaPropertiesChanged`, and `PlaybackInfoChanged`.
- Extracts `Title`, `Artist`, `AlbumTitle`, `SourceAppUserModelId`, `PlaybackStatus`, and base64 thumbnail image (plus dominant RGB aura color computed right in C#!).
- Commands: `media.playPause`, `media.next`, `media.prev`.

### D. Native Per-App Audio Mixer (`AudioMixer.cs`)
- Windows Core Audio COM interfaces: `IMMDeviceEnumerator`, `IAudioEndpointVolume` (Master volume/mute), and `IAudioSessionManager2` + `ISimpleAudioVolume` (enumerate active audio sessions like `chrome.exe`, `Spotify.exe`, `Discord.exe`, get/set per-app volume & mute).
- Emits real-time `audio.volumeChanged` events whenever hardware volume keys or apps change volume so the **Dynamic Island Micro-HUD** wakes instantaneously.

### E. Global Keyboard & Hardware Shortcut Hooks (`InputHooks.cs`)
- Low-level `WH_KEYBOARD_LL` hook (installed safely on a dedicated Win32 message-pump thread):
  - **Hardware Media & Volume Keys (`VK_VOLUME_UP`, `VK_VOLUME_DOWN`, `VK_VOLUME_MUTE`, `VK_MEDIA_PLAY_PAUSE`, `VK_MEDIA_NEXT_TRACK`, `VK_MEDIA_PREV_TRACK`):** Pass through natively AND emit `hud.hardwareKey` to wake the Dynamic Island micro-HUD.
  - **Toggleable Shell Hooks:**
    - `Alt+Tab` / `Alt+Shift+Tab` → Visual Window Switcher (instant pass-through when disabled).
    - Solo `Win` tap (only when no second key is pressed before key-up!) → O-OS Launchpad; preserves `Win+D`, `Win+L`, `Win+Shift+S`, etc. natively!
    - `Win+E` → O-OS Finder (toggleable).
    - `Win+V` → Open Utility Wing focused on Clipboard History.
    - `Win+Left / Right / Up / Down` → O-OS Gapped Split / Maximize / Minimize.
    - `Ctrl+Shift+Esc` → O-OS Activity Monitor (toggleable).
    - `Alt+Space` → Spotlight; `Alt+1 / 2 / 3` → Workspaces.
    - **`Ctrl+Alt+Shift+R` (ALWAYS ACTIVE, NON-DISABLEABLE):** Emergency restore stock Windows taskbar + WorkArea + all hidden windows immediately!

### F. System Watchers, Icons, Thumbnails & Offline OCR (`SystemWatchers.cs`, `OcrAndCapture.cs`)
- **Clipboard:** Native `AddClipboardFormatListener` on a hidden message-only HWND — pushes text, links, code, and saved PNG paths for copied images.
- **Downloads & Screenshots Watcher:** `FileSystemWatcher` on `%USERPROFILE%\Downloads`, `%USERPROFILE%\Pictures\Screenshots`, and `%USERPROFILE%\Desktop` — pushes instant file updates to the Wing and Desktop Stacks.
- **256×256 Jumbo Icons:** `SHGetFileInfo(SHGFI_SYSICONINDEX)` + `SHGetImageList(SHIL_JUMBO)` → cached crisp PNGs in `%APPDATA%/O-OS/icon-cache/`.
- **Window Preview Captures:** `PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT)` downscaled cleanly to JPEG/PNG data URIs for Dock hover previews, Minimized Thumbnail Tray, and `Alt+Tab` carousel.
- **Offline WinRT OCR:** Screen region capture → `Windows.Media.Ocr.OcrEngine.TryCreateFromUserProfileLanguages()` → returns extracted text + copies straight to clipboard (zero API keys, 100% offline!).
- **Color Picker:** `GetCursorPos` + `GetPixel` magnified loupe → returns `#HEX` on click.
- **Fullscreen Detection:** Checks `SHQueryUserNotificationState` (`QUNS_BUSY` / `QUNS_RUNNING_D3D_FULL_SCREEN`) + foreground window covering full primary monitor bounds → pushes `system.fullscreenChanged` so O-OS drops to ~0% CPU during games/videos.
- **Process List & Telemetry:** Live CPU %, RAM used/total, Disk %, Network Down/Up bytes/s, and top processes (`Process.GetProcesses()` + `Kill()` for Activity Monitor).
- **Installed Start Menu Apps:** Indexes `%ProgramData%\Microsoft\Windows\Start Menu\Programs` and `%APPDATA%\Microsoft\Windows\Start Menu\Programs` (`.lnk` targets + Jumbo icons) for Launchpad and Spotlight.
