# O-OS

> **A native-feeling, minimalist Glass Obsidian shell & core app suite for Windows 10** — uniting macOS Sequoia's visual calm, Windows' native power, and Linux/Hyprland's effortless spatial tiling without patching a single Windows system file.

![O-OS Glass Obsidian Concept](references/desktop_aesthetic_concept.jpg)

---

## Philosophy

Most Windows customization tools either install fragile `explorer.exe` / `.msstyles` patches that break on updates, or bolt noisy, cluttered widgets onto an unchanged OS.

**O-OS** takes a clean systems-engineering approach:
- **Zero Windows system-file patching:** `explorer.exe`, system DLLs, `.msstyles`, and anti-cheat-sensitive layers are never modified.
- **Native Win32 / DWM / WinRT integration:** One persistent, compiled 64-bit C# daemon (`o-os-bridge.exe`, `< 1ms` NDJSON JSON-RPC) delivers real hardware DWM Acrylic blur, instant push events (`SetWinEventHook`), WinRT media & offline OCR, Core Audio per-app volume mixing, 256×256 Jumbo app icons, and atomic dual-window split resizing (`DeferWindowPos`).
- **Cohesive Native App Suite:** Instead of trying to skin stock Windows 10 utilities, O-OS ships with theme-matching native glass replacements for File Explorer, Quick Look / Media Viewer, Activity Monitor & Settings, Notes, and Calculator.
- **100% Safe & Reversible:** Stock Windows taskbar (`Shell_TrayWnd`) and original display WorkArea (`SPI_SETWORKAREA`) are guaranteed to restore on clean exit, parent crash (`--parent-pid` watchdog), tray menu click, or global emergency hotkey (`Ctrl+Alt+Shift+R`).

---

## Core Surfaces & Signature Features

### 1. Shell Architecture
- **28px Translucent Menu Bar + Named Workspaces (`Alt+1 / 2 / 3`):** Active app title, instant Hyprland-style virtual workspaces (`1 · Work`, `2 · Study`, `3 · Chill`), Search, Visual Switcher, Control Center, and tabular-nums `JetBrains Mono` Clock.
- **Fused Living Dynamic Island + Magnetic Drop Pocket:**
  - Real-time 60fps harmonic audio waveform (`<canvas>` dual-sine enveloped by `sin(π·x/w)`) + album-art-reactive subtle ambient glow (WinRT SMTC for Chrome, YouTube, Spotify, Edge, VLC).
  - **Magnetic Drop Pocket:** Drag files, screenshots, or links straight into the Island to carry them effortlessly across workspaces — with native OS drag-out into Chrome, Discord, VS Code, or Explorer.
  - **Hardware Shortcut Micro-HUD:** Native Windows volume and media-skip keys pulse a crisp live HUD directly inside the Island.
  - **Built-in Focus Timer & 1-Tap Tiling (`50/50 · 68/32 · Swap ⇄ · Max · Min`).**
- **Strict Line-Triggered Left Utility Wing (`4px × 58px` centered edge handle inside a `16×74` hit zone):**
  - Only opens when deliberately hovering the centered left handle — never blocks top-left window controls or app sidebars.
  - Contains a 1-line Glance Header (`Weather · CPU · RAM · Pin`), searchable **Live Clipboard History**, **Auto-Watched Recent Downloads & Screenshots** (drag straight out or send to Pocket), **4 Offline Native Micro-Tools** (`WinRT OCR Snap`, `Color Picker`, `25m Focus Timer`, `Procedural Ambient Rain`), and a persistent auto-saved **Scratchpad** synced with O-OS Notes.
- **Cosine-Wave Disappearing Glass Dock:**
  - 60fps spring-interpolated proximity magnification (`lerp 0.20`, `125px` radius, `1.38×` peak scale, `22px` lift) with Retina-sharp 256×256 native icons.
  - Glass hover live window previews (`PrintWindow` thumbnails) + authentic right-side **Minimized Window Thumbnail Tray**.
  - **Smart Auto-Dissolve:** Folds cleanly into a `3px × 92px` glass bottom edge thread in **Split View** and **Maximized** mode (zero bottom taskbar eating workspace height; glide cursor to bottom edge to summon).
- **Living Center Split Seam:**
  - Hover the gutter between two split windows for 1-click `⇄ Swap`, `½` (`50/50`), `⅔` (`68/32`), or drag smoothly at 60Hz to resize both real Windows apps atomically (`DeferWindowPos`).
- **Control Center with Native Per-App Audio Mixer:**
  - Adjust Chrome, Spotify, Discord, and Master volumes independently (`IAudioSessionManager2`), toggle procedural offline Ambient Sound (`Rain`, `Brown Noise`, `Ambient Pad`), tune live Glass Opacity & Blur, switch Sequoia Wallpaper presets, and pin the Utility Wing.
- **Pre-Warmed Global Overlays (`< 8ms` reveal):**
  - **Spotlight (`Alt+Space`):** Fuzzy app launcher, open-window switcher, instant math & unit converter (`evaluateMath`), Clipboard & Drop Pocket search, and system commands.
  - **Visual Window-Level `Alt+Tab` Switcher:** Frosted carousel with live window thumbnails across workspaces, quick close (`W`), and minimize (`M`).
  - **Glass Launchpad (`Win` / Dock trigger):** Clean full-screen frosted application grid — zero Windows 10 live tiles or Bing ads.

### 2. Built-In O-OS Native App Suite
1. **O-OS Finder (`Win+E`):** Frosted DWM Acrylic sidebar, tabbed browsing, **macOS Miller Columns** + **List** + **Icon Grid**, live fuzzy filter, inline rename (`F2`), copy/cut/paste, Recycle Bin trash, Open in VS Code / Terminal, Spacebar Quick Look, and drag-to-Island Pocket.
2. **O-OS Quick Look & Media Viewer (`Spacebar`):** Instant frosted glass previewer for Images, Videos, Audio, PDFs, syntax-clean line-numbered Code, and rendered/raw Markdown.
3. **O-OS Activity Monitor & System Settings (`Ctrl+Shift+Esc`):** Live CPU/RAM/Disk/Network telemetry with monochrome SVG sparklines, sortable process table with 1-click End Task, and unified Appearance/Glass, Shell/Workspaces, Audio/Ambient, and Shortcuts/Safety settings.
4. **O-OS Notes:** Minimal glass Markdown & plain-text editor (`Edit` / `Split` / `Preview`) with interactive checklists and bidirectional live sync with the Utility Wing Scratchpad.
5. **O-OS Calculator:** Braun × macOS dark glass Basic, Scientific, and Unit Converter (`Length`, `Mass`, `Temp`, `Data`, `px ↔ rem`) with physical keyboard input and history tape.

---

## Keyboard Shortcuts

Every shortcut below (except the permanent Emergency Restore failsafe) can be individually toggled in **Activity Monitor & Settings → Shortcuts & Safety**:

| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + Alt + Shift + R`** | **Emergency Restore (Always Active):** Immediately restores Windows Taskbar (`Shell_TrayWnd`), original WorkArea, and all hidden workspace windows |
| `Alt + Space` | Toggle **Spotlight** search, launcher, calculator & unit converter |
| `Alt + Tab` | Open **Visual Window Switcher** (`Tab`/`Arrows` navigate, `Enter` focus, `W` close, `M` minimize, `Esc` dismiss) |
| `Win` (solo tap) | Toggle **Glass Launchpad** |
| `Alt + 1` / `Alt + 2` / `Alt + 3` | Switch Named Virtual Workspaces (`1 · Work`, `2 · Study`, `3 · Chill`) |
| `Win + E` | Open **O-OS Finder** |
| `Win + V` | Toggle **Left Utility Wing** (Clipboard History, Recent Files, Micro-Tools, Scratchpad) |
| `Win + Left` / `Win + Right` | Tile focused window into Left / Right **Gapped Split View** |
| `Win + Up` / `Win + Down` | Maximize or restore/minimize focused window |
| `Ctrl + Shift + Esc` | Open **O-OS Activity Monitor & System Settings** |
| `Spacebar` *(in Finder)* | Open **O-OS Quick Look** on selected file |
| `Volume Up/Down/Mute` & `Media Keys` | Pulse live **Dynamic Island Hardware Micro-HUD** |

---

## Prerequisites & Quick Start (Windows 10 x64)

### Requirements
- **Windows 10 (64-bit, Build 19041+)** with built-in `.NET Framework 4.x` (`csc.exe` at `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` — zero external C#/.NET SDK downloads required)
- **Node.js 20+** and **pnpm** (`corepack enable` or `npm i -g pnpm`)

### Install, Build & Run

```powershell
# 1. Install dependencies
pnpm install

# 2. Compile the 64-bit native Win32/DWM/WinRT bridge (native/bin/o-os-bridge.exe)
pnpm run build:bridge

# 3. Verify types, unit tests, and production bundle
pnpm run typecheck
pnpm test
pnpm run build

# 4. Run in development mode (Vite HMR + Electron + native bridge)
pnpm dev

# 5. Or launch the compiled production Electron shell directly
pnpm exec electron .

# 6. Package Windows x64 Portable EXE + NSIS Installer into release/
pnpm run dist
```

### All npm/pnpm Scripts

| Script | Description |
| :--- | :--- |
| `pnpm run build:bridge` | Compiles all 9 C# bridge modules via built-in 64-bit `csc.exe` into `native/bin/o-os-bridge.exe` |
| `pnpm run typecheck` | Runs strict TypeScript checks for both renderer (`tsconfig.json`) and main/preload (`tsconfig.main.json`) |
| `pnpm test` | Runs the Vitest unit & integration test suite (`tests/`) |
| `pnpm run build:main` | Compiles Electron main & preload TypeScript to `dist-electron/` |
| `pnpm run build:renderer` | Builds the React 19 + Tailwind CSS v4 renderer bundle to `dist/` |
| `pnpm run build` | Runs `build:main` + `build:renderer` |
| `pnpm dev` | Builds main/preload, starts Vite on `:5173`, and launches Electron |
| `pnpm run dist` | Builds bridge + main + renderer and packages Windows x64 Portable & NSIS installer under `release/` |

---

## Architecture & Native Bridge

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Native OS Bridge** | 64-bit C# (`native/*.cs` → `o-os-bridge.exe` via `csc.exe` + `Windows.Media.winmd`) | Persistent NDJSON JSON-RPC daemon (`< 1ms` IPC): 43 typed commands & 15 real-time push events (`SetWinEventHook`, `WH_KEYBOARD_LL`, DWM Acrylic, WinRT SMTC & OCR, Core Audio COM, `SHGetImageList` 256×256 icons, `FileSystemWatcher`, clipboard listener, parent-PID crash watchdog) |
| **Electron Main & Preload** | Electron + TypeScript (`src/main/`, `src/preload/`) | Pre-warmed frameless transparent window pool (`< 8ms` overlay reveal), typed 85-channel IPC bridge (`src/shared/ipc-types.ts`), multiplexed renderer event bus, atomic JSON store (`%APPDATA%/O-OS/`), real FS ops & native OS `startDrag`, Open-Meteo weather client, system tray |
| **Renderer Shell & Apps** | React 19 + TypeScript + Vite + Tailwind CSS v4 + Lucide (`src/renderer/`) | GPU-composited spring physics (`CosineDockSolver`), 60fps harmonic canvas audio wave, procedural Web Audio ambient DSP, bundled `@fontsource/inter` + `@fontsource/jetbrains-mono`, 5 native Glass Obsidian apps |
| **Tests** | Vitest (`tests/`) | Protocol framing, math/unit evaluator & fuzzy matcher, atomic store/clipboard/pocket persistence, real FS operations, and weather service caching |

---

## Repository Structure

```text
O-OS/
├── README.md
├── package.json
├── electron-builder.yml
├── scripts/
│   └── dev.mjs                             # Dev orchestrator (tsc main + Vite + Electron)
├── docs/
│   ├── IMPLEMENTATION_PLAN.md              # Full architecture, milestones & swarm work-split
│   ├── DESIGN_SYSTEM.md                    # Strict visual spec, typography, tokens & anti-vibecode rules
│   ├── NATIVE_BRIDGE_SPEC.md               # Complete C# Win32/DWM/WinRT daemon & JSON-RPC spec
│   └── GIT_AND_DELIVERY_RULES.md           # Mandatory git push, README & verification rules
├── references/
│   ├── o_os_shell_prototype.html           # Finalized interactive shell prototype
│   ├── o_os_finder_and_apps_prototype.html # Finalized O-OS Finder & Native Suite prototype
│   ├── window_states_spec.html             # Maximized, Minimized, Split & Snap Layouts spec
│   └── desktop_aesthetic_concept.jpg       # Glass Obsidian visual target render
├── native/                                 # 64-bit C# Win32/DWM/WinRT daemon (zero external SDKs)
│   ├── build-bridge.ps1                    # csc.exe x64 compiler script -> native/bin/o-os-bridge.exe
│   ├── Program.cs                          # NDJSON stdin/stdout RPC router & --parent-pid watchdog
│   ├── Protocol.cs                         # Zero-dependency JSON serializer/parser & helpers
│   ├── WindowManager.cs                    # SetWinEventHook, DeferWindowPos tiling, taskbar/WorkArea restore
│   ├── AcrylicHelper.cs                    # SetWindowCompositionAttribute DWM Acrylic & wallpaper luminance
│   ├── MediaBridge.cs                      # WinRT SMTC media controls, artwork & dominant RGB aura
│   ├── AudioMixer.cs                       # Core Audio COM master & per-app IAudioSessionManager2 mixer
│   ├── InputHooks.cs                       # WH_KEYBOARD_LL shortcuts + permanent Ctrl+Alt+Shift+R failsafe
│   ├── SystemWatchers.cs                   # Clipboard listener, Downloads/Screenshots watcher, telemetry, icons
│   └── OcrAndCapture.cs                    # Offline WinRT OCR region snap & screen eyedropper
├── src/
│   ├── shared/                             # Shared IPC contracts, settings schema, math & fuzzy matcher
│   ├── preload/                            # Context-isolated window.oos API with multiplexed event bus
│   ├── main/                               # BridgeClient, WindowPool, WorkspaceManager, Store, Fs, Weather, Tray
│   └── renderer/
│       ├── lib/                            # Spring/CosineDockSolver, Web Audio DSP, Sequoia SVG helpers
│       ├── shell/                          # MenuBar+Island, UtilityWing, CosineDock, SplitSeam, CC, Spotlight, AltTab, Launchpad
│       ├── apps/                           # Finder, QuickLook, ActivitySettings, Notes, Calculator
│       └── styles/                         # Glass Obsidian tokens & bundled Inter + JetBrains Mono CSS
└── tests/                                  # Vitest unit & integration test suite
```

---

## Safety Guarantees

- **Zero System Patching:** Never modifies `explorer.exe`, system DLLs, `.msstyles`, or registry theme hooks.
- **Guaranteed Taskbar & WorkArea Restore:** Restores `Shell_TrayWnd` and original `SPI_SETWORKAREA` on clean exit, `SIGINT`/`SIGTERM`, unhandled exception, parent-PID watchdog crash detection, tray menu click, and the permanent global hotkey **`Ctrl+Alt+Shift+R`**.
- **Fullscreen / Gaming Zero-Overhead Mode:** Automatically hides shell overlays and pauses canvas/spring animations (`~0%` CPU) whenever a fullscreen game or video is active.

---

## Documentation

- [Implementation Plan & Swarm Blueprint](docs/IMPLEMENTATION_PLAN.md)
- [Design System & Motion Spec](docs/DESIGN_SYSTEM.md)
- [Native Win32/WinRT Bridge Specification](docs/NATIVE_BRIDGE_SPEC.md)
- [Git & Delivery Rules](docs/GIT_AND_DELIVERY_RULES.md)

---

**Repository:** <https://github.com/OmarHGK/O-OS.git>
