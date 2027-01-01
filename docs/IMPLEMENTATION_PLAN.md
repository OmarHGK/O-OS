# O-OS — Master Implementation Plan & Swarm Blueprint

> **Target Machine (Verified):** Microsoft Windows 10 Enterprise (Version `10.0.19045` / 22H2), `1920×1080` primary display.  
> **Installed Toolchains (Verified):** Node `v26.12.1`, pnpm `12.29.0`, npm `11.20.0`, Git `2.54.0`, Python `3.15.3`, built-in 64-bit C# compiler `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`, and `C:\Windows\System32\WinMetadata\Windows.Media.winmd`. *(No Rust/Cargo or .NET SDK installed — compile native C# bridge directly with built-in `csc.exe`.)*  
> **Git Remote (MANDATORY):** `https://github.com/OmarHGK/O-OS.git` — **Every milestone and update MUST be committed and pushed.**

---

## 1. Product Vision (Locked-In)

**O-OS** upgrades Windows 10 into a breathtaking, ultra-minimal, daily-driver **Sequoia-inspired Glass Obsidian OS** without patching `explorer.exe` or Windows `.msstyles`. It fuses what macOS, Windows, and Linux/Hyprland users all want into one cohesive native experience:

1. **28px Translucent Menu Bar + Named Virtual Workspaces (`1 · Work`, `2 · Study`, `3 · Chill`, `Alt+1/2/3`)**
2. **Fused Living Dynamic Island + Magnetic Drop Pocket:**
   - 60fps real harmonic `<canvas>` audio waveform + subtle album-art-reactive ambient glow (real WinRT SMTC).
   - **Magnetic Drop Pocket:** Drag files, screenshots, or clipboard links into the Island to carry across workspaces; native OS drag-out (`webContents.startDrag`) drops files directly into Chrome, Discord, VS Code, or Explorer.
   - **Hardware Shortcut Micro-HUD:** Real Windows Volume & Media Skip/Play/Pause keys pulse a crisp live HUD directly inside the Island.
   - **Live Focus Timer** + **1-Tap Tiling (`50/50 · 68/32 · Swap ⇄ · Max · Min`)**.
3. **Line-Triggered Left Utility Wing (`4px × 58px` centered handle ONLY — never blocks top-left close buttons!):**
   - 1-line Glance Header (`Weather · CPU · RAM · Pin`) — free Open-Meteo API, zero paid keys.
   - **Live Clipboard History** (`AddClipboardFormatListener` — text, code, links, images; 1-click copy & pin).
   - **Auto-Watched Recent Downloads & Screenshots** (`FileSystemWatcher` — native drag-out straight into apps or Island Pocket).
   - **4 Offline Native Micro-Tools:** `Offline WinRT OCR Snap` (`Windows.Media.Ocr`), `Color Picker` (eyedropper → `#HEX`), `25m Focus Timer` (ticks in Island), and `Ambient Rain` (procedural Web Audio DSP).
   - **Persistent Auto-Saved Scratchpad** (live-synced with O-OS Notes).
4. **Cosine-Wave Disappearing Glass Dock:**
   - True 60fps `requestAnimationFrame` cosine-wave proximity magnification.
   - Retina-sharp **256×256 native `.exe` icons** (`SHGetImageList(SHIL_JUMBO)`).
   - Distinct active glowing pill vs. minimized hollow ring + **Glass Hover Window Preview Popovers** + authentic **Right-Side Minimized Window Thumbnail Tray**.
   - **Smart Auto-Dissolve:** Folds cleanly into a `3px` glass bottom edge thread in **Split View** and **Maximized** mode (zero bottom taskbar eating workspace height; glide cursor to bottom edge to summon).
5. **Living Center Split Seam + Safe Window Management:**
   - Proper WorkArea reservation (`SPI_SETWORKAREA`, `top = 28px`, `bottom = 1080px`) so maximized apps never get clipped tabs and use 97% of the screen.
   - Dragging the center seam between two split windows calls atomic Win32 **`DeferWindowPos`** to resize both real apps simultaneously with zero flicker; hovering center blooms a whisper pill for `⇄ Swap`, `½ (50/50)`, and `⅔ (68/32)`.
   - Forced dark titlebars (`DWMWA_USE_IMMERSIVE_DARK_MODE`) + optional subtle optical luminance softening on inactive windows (auto-excluded for fullscreen/games).
6. **Control Center (Per-App Volume Mixer):**
   - Real Windows Core Audio **`IAudioSessionManager2`** per-app sliders (Chrome, Spotify, Discord, Master), Ambient Rain toggle, live Glass Frost slider, Wallpaper selector, and Wing pin.
7. **Pre-Warmed Global Overlays (`< 8ms` reveal):**
   - **Spotlight (`Alt+Space`):** Fuzzy installed-app search, open-window switcher, live math calculator, Clipboard & Drop Pocket search, system commands.
   - **Visual Window-Level `Alt+Tab` Carousel:** Live window thumbnails across workspaces + quick close (`W`) / minimize (`M`).
   - **Glass Launchpad (`Win` solo tap / Dock icon):** Full-screen frosted application launcher with zero ads/live tiles.
8. **Built-In O-OS Native App Suite (Replaces Stock Windows 10 Utilities):**
   - **O-OS Finder (`Win+E`):** Frosted DWM Acrylic sidebar, tabs, **Miller Columns** + **List** + **Icon Grid**, live filter, real filesystem ops (open, rename, copy/paste, Recycle Bin, Open in VS Code / Terminal), and drag-to-Island Pocket.
   - **O-OS Quick Look & Media Viewer (`Spacebar` / double-click):** Instant glass previewer for Images, Videos, PDFs, Code, and Markdown.
   - **O-OS Activity Monitor & System Settings (`Ctrl+Shift+Esc`):** Live CPU/RAM process table with 1-click End Task + unified O-OS configuration.
   - **O-OS Notes:** Minimal glass Markdown & plain-text editor synced with the Wing Scratchpad.
   - **O-OS Calculator:** Braun/macOS dark glass scientific calculator & unit converter.

---

## 2. Visual References (Included in `references/`)

Every agent MUST inspect these finalized reference files before writing UI code:
- `references/o_os_shell_prototype.html` — Master interactive reference for the 28px Menu Bar, Workspaces, Living Dynamic Island + Magnetic Drop Pocket, Line-Triggered Utility Wing, Living Center Split Seam, Per-App Audio Control Center, Cosine Dock + Minimized Tray, Spotlight, Visual `Alt+Tab`, and Launchpad.
- `references/o_os_finder_and_apps_prototype.html` — Master interactive reference for O-OS Finder (Miller Columns, List, Grid, Tabs, Spacebar Quick Look, Drag-to-Island), Activity Monitor, Notes, Calculator, and Hardware Media/Volume HUD.
- `references/window_states_spec.html` — Exact behavior spec for Maximized, Minimized, Split View, Snap Layouts (`Win+Z`), and Typography.
- `references/desktop_aesthetic_concept.jpg` — Atmospheric Glass Obsidian lighting & tonal depth target.

---

## 3. Recommended Codebase Architecture

```text
O-OS/
├── package.json                    # pnpm scripts: dev, build, build:bridge, test, typecheck, dist
├── tsconfig.json
├── tsconfig.main.json
├── vite.config.ts
├── electron-builder.yml
├── native/
│   ├── build-bridge.ps1            # Compiles o-os-bridge.exe via built-in csc.exe + WinMetadata
│   ├── Program.cs                  # Entrypoint & JSON-RPC stdin/stdout loop
│   ├── WindowManager.cs            # SetWinEventHook, EnumWindows, DeferWindowPos, WorkArea, Safe Taskbar, Dark Titlebars
│   ├── AcrylicHelper.cs            # SetWindowCompositionAttribute + Wallpaper luminance sampling
│   ├── MediaBridge.cs              # WinRT SMTC (Now Playing + album art + playback controls)
│   ├── AudioMixer.cs               # Core Audio IAudioSessionManager2 (Master + Per-App volume)
│   ├── InputHooks.cs               # Safe WH_KEYBOARD_LL (Alt+Tab, solo Win key, media/volume HUD, Win+E, Win+V, Win+Arrows, emergency Ctrl+Alt+Shift+R)
│   ├── SystemWatchers.cs           # AddClipboardFormatListener, FileSystemWatcher (Downloads/Screenshots), Telemetry, Process List, Fullscreen Detect
│   ├── OcrAndCapture.cs            # Offline WinRT Windows.Media.Ocr + Color Picker + Window Thumbnails + SHIL_JUMBO 256x256 Icons
│   └── bin/o-os-bridge.exe         # Compiled 64-bit native helper
├── src/
│   ├── shared/
│   │   ├── ipc-types.ts            # Strongly typed contracts between Bridge ↔ Main ↔ Renderer
│   │   ├── settings-schema.ts      # Persisted O-OS configuration & defaults
│   │   └── math-fuzzy.ts           # Pure fuzzy matcher + safe math evaluator (unit-tested)
│   ├── main/
│   │   ├── index.ts                # App lifecycle, single-instance lock, crash/exit safe-restore guard
│   │   ├── bridge-client.ts        # Spawns & communicates with persistent o-os-bridge.exe
│   │   ├── window-pool.ts          # Pre-warmed transparent BrowserWindow pool (MenuBar, Island, WingHandle, WingPanel, Dock, Seam, ControlCenter, Spotlight, AltTab, Launchpad, QuickLook, NativeApps)
│   │   ├── workspace-manager.ts    # Named Virtual Workspaces (Work / Study / Chill) & split/tile orchestration
│   │   ├── fs-service.ts           # Real Node filesystem operations, Recycle Bin, thumbnails, native startDrag
│   │   ├── weather-service.ts      # Zero-API Open-Meteo weather client with caching
│   │   ├── store.ts                # Atomic JSON persistence (%APPDATA%/O-OS/) for settings, notes, clipboard, pocket
│   │   └── tray.ts                 # Windows System Tray with emergency Restore Taskbar & Quit
│   ├── preload/
│   │   └── index.ts                # Strict contextBridge API (`window.oos`)
│   └── renderer/
│       ├── main.tsx                # Multi-route hash/query router for pooled shell windows
│       ├── styles/
│       │   ├── tokens.css          # Bundled Geist/Inter + JetBrains Mono fonts, Glass Obsidian variables
│       │   └── index.css
│       ├── lib/
│       │   ├── audio-dsp.ts        # Procedural offline Web Audio API synthesizer (Rain, Brown Noise, Warm Pad)
│       │   └── spring.ts           # 60fps rAF spring physics & cosine dock solver
│       ├── shell/
│       │   ├── MenuBar.tsx         # 28px Sequoia Menu Bar + Workspaces + Fused Dynamic Island & Drop Pocket
│       │   ├── UtilityWing.tsx     # Strict 4x58px centered handle + Clipboard, Downloads, OCR, Color, Timer, Rain, Scratchpad
│       │   ├── CosineDock.tsx      # 256x256 Jumbo icons, cosine wave, hover previews, right-side Minimized Tray, auto-dissolve
│       │   ├── SplitSeam.tsx       # Living Center Split Seam (drag resize + Swap + 50/50 + 68/32)
│       │   ├── ControlCenter.tsx   # Real Per-App Volume Mixer, Ambient Rain, Glass Frost, Wallpaper, Wing pin
│       │   ├── Spotlight.tsx       # Alt+Space fuzzy launcher, calculator, Pocket/Clipboard search
│       │   ├── AltTabSwitcher.tsx  # Visual window-level carousel across workspaces
│       │   └── Launchpad.tsx       # Frosted full-screen application launcher
│       └── apps/
│           ├── FinderApp.tsx       # O-OS Finder (Frosted Sidebar, Tabs, Miller Columns, List, Grid, Spacebar Quick Look, Drag-to-Island)
│           ├── QuickLookApp.tsx    # Instant Glass viewer for Images, Videos, PDFs, Code, Markdown
│           ├── ActivitySettingsApp.tsx # Live Process Manager (End Task) + O-OS System Settings
│           ├── NotesApp.tsx        # Minimal Markdown/text editor synced with Wing Scratchpad
│           └── CalculatorApp.tsx   # Braun/macOS dark glass calculator & unit converter
└── tests/
    ├── bridge-protocol.test.ts
    ├── math-fuzzy.test.ts
    ├── store-and-pocket.test.ts
    ├── fs-service.test.ts
    └── weather-service.test.ts
```

---

## 4. Recommended Swarm Sharding Plan (Zero Merge Conflicts)

When running `/swarm` inside `D:\O-OS`, split work into **5 clean, non-overlapping ownership lanes**:

1. **`scaffold-core` (Phase 1 Foundation — Coordinator or Worker 1):**
   - Initialize `package.json` (Electron, React 19, Vite, TypeScript, Tailwind, Lucide, Vitest, bundled `@fontsource/inter` or `@fontsource/geist` + `@fontsource/jetbrains-mono`), `tsconfig*`, `vite.config.ts`, `src/shared/*`, `src/preload/index.ts`, and `src/renderer/styles/*`.
   - Push initial scaffold commit to `origin`.
2. **`native-bridge` (Worker 2 — owns `native/`):**
   - Build and compile `native/o-os-bridge.exe` via `native/build-bridge.ps1` using built-in `csc.exe` + `Windows.Media.winmd`.
   - Implement & live-test every native module on Windows 10 Build 19045: DWM Acrylic, `SetWinEventHook`, SMTC media + artwork, Core Audio per-app mixer, `AddClipboardFormatListener`, `FileSystemWatcher`, `SHIL_JUMBO` 256×256 icons, `DeferWindowPos`, `SPI_SETWORKAREA`, offline WinRT OCR, keyboard hooks, and guaranteed safe restore.
3. **`electron-main` (Worker 3 — owns `src/main/`):**
   - Implement `bridge-client.ts`, pre-warmed `window-pool.ts`, `workspace-manager.ts`, `fs-service.ts` (including native `startDrag`), `weather-service.ts`, `store.ts`, `tray.ts`, and crash-safe exit/restore handlers.
4. **`shell-ui` (Worker 4 — owns `src/renderer/shell/` & `src/renderer/lib/`):**
   - Implement `MenuBar.tsx` + Fused Living Dynamic Island (60fps harmonic canvas wave + Drop Pocket + Hardware HUD), `UtilityWing.tsx` (strict 4×58px line trigger), `CosineDock.tsx` (60fps cosine wave + Minimized Tray + auto-dissolve), `SplitSeam.tsx`, `ControlCenter.tsx` (Per-App Audio), `Spotlight.tsx`, `AltTabSwitcher.tsx`, `Launchpad.tsx`, and `audio-dsp.ts`.
5. **`native-apps` (Worker 5 — owns `src/renderer/apps/`):**
   - Implement `FinderApp.tsx` (Miller Columns, List, Grid, Tabs, Spacebar Quick Look, real FS ops, Drag-to-Island), `QuickLookApp.tsx`, `ActivitySettingsApp.tsx`, `NotesApp.tsx`, and `CalculatorApp.tsx`.
6. **`qa-release` (Final Verification & Packaging):**
   - Run full `tsc --noEmit`, `vitest run`, `vite build`, compile `o-os-bridge.exe`, launch live Electron shell on Windows 10, verify every module & safe taskbar restore, package portable Windows build (`electron-builder`), polish `README.md` with real screenshots/instructions, and push final release commit to `https://github.com/OmarHGK/O-OS.git`.
