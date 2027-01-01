# O-OS

> **A native-feeling, minimalist Glass Obsidian shell & core app suite for Windows 10** — uniting macOS Sequoia's visual calm, Windows' native power, and Linux/Hyprland's effortless spatial tiling without patching a single Windows system file.

![O-OS Glass Obsidian Concept](references/desktop_aesthetic_concept.jpg)

---

## Philosophy

Most Windows customization tools either install fragile `explorer.exe` / `.msstyles` patches that break on updates, or bolt noisy, cluttered widgets onto an unchanged OS.

**O-OS** takes a clean systems-engineering approach:
- **Zero Windows system-file patching:** `explorer.exe`, system DLLs, and anti-cheat-sensitive layers are never modified.
- **Native Win32 / DWM / WinRT integration:** One persistent, compiled 64-bit C# daemon (`o-os-bridge.exe`, `< 1ms` IPC) delivers real hardware DWM Acrylic blur, instant push events (`SetWinEventHook`), WinRT media & offline OCR, Core Audio per-app volume mixing, 256×256 Jumbo app icons, and atomic dual-window split resizing (`DeferWindowPos`).
- **Cohesive Native App Suite:** Instead of trying to skin stock Windows 10 utilities, O-OS ships with theme-matching native glass replacements for File Explorer, Photos/Quick Look, Task Manager/Settings, Notepad, and Calculator.
- **100% Safe & Reversible:** Stock Windows taskbar and original display WorkArea are guaranteed to restore on exit, crash, tray menu, or global emergency hotkey (`Ctrl+Alt+Shift+R`).

---

## Core Surfaces & Signature Features

### 1. Shell Architecture
- **28px Translucent Menu Bar + Named Workspaces (`Alt+1 / 2 / 3`):** Active app title, instant Hyprland-style virtual workspaces (`1 · Work`, `2 · Study`, `3 · Chill`), Search, Visual Switcher, Control Center, and Clock.
- **Fused Living Dynamic Island + Magnetic Drop Pocket:**
  - Real-time 60fps harmonic audio waveform + album-art-reactive subtle ambient glow (WinRT SMTC for Chrome, YouTube, Spotify, Edge, VLC).
  - **Magnetic Drop Pocket:** Drag files, screenshots, or links straight into the Island to carry them effortlessly across workspaces — with native OS drag-out into Chrome, Discord, VS Code, or Explorer.
  - **Hardware Shortcut Micro-HUD:** Native Windows volume and media-skip keys pulse a crisp live HUD directly inside the Island.
  - **Built-in Focus Timer & 1-Tap Tiling (`50/50 · 68/32 · Swap ⇄ · Max · Min`).**
- **Strict Line-Triggered Left Utility Wing (`4px × 58px` centered edge handle):**
  - Only opens when deliberately hovering the centered left handle — never blocks top-left close buttons or sidebars.
  - Contains a 1-line Glance Header (`Weather · CPU · RAM`), **Live Clipboard History**, **Auto-Watched Recent Downloads & Screenshots** (drag straight out!), **4 Offline Native Micro-Tools** (`WinRT OCR Snap`, `Color Picker`, `25m Focus Timer`, `Ambient Rain`), and a persistent auto-saved **Scratchpad**.
- **Cosine-Wave Disappearing Glass Dock:**
  - 60fps spring-interpolated proximity magnification with Retina-sharp 256×256 native icons.
  - Hover live window previews + authentic right-side **Minimized Window Thumbnail Tray**.
  - **Smart Auto-Dissolve:** Folds cleanly into a `3px` glass bottom edge thread in **Split View** and **Maximized** mode (zero bottom taskbar eating workspace height; glide cursor to bottom edge to summon).
- **Living Center Split Seam:**
  - Hover the gutter between two split windows for 1-click `⇄ Swap`, `50/50`, `68/32`, or drag smoothly to resize both real Windows apps atomically (`DeferWindowPos`).
- **Control Center with Native Per-App Audio Mixer:**
  - Adjust Chrome, Spotify, Discord, and Master volumes independently (`IAudioSessionManager2`), toggle Ambient Rain, adjust live Glass Frost, and pin the Utility Wing.
- **Pre-Warmed Global Overlays (`< 8ms` reveal):**
  - **Spotlight (`Alt+Space`):** Fuzzy app launcher, open-window switcher, instant calculator, Clipboard & Drop Pocket search, system commands.
  - **Visual Window-Level `Alt+Tab` Switcher:** Frosted carousel with live window previews across workspaces + quick close (`W`).
  - **Glass Launchpad (`Win` / Dock trigger):** Clean full-screen frosted application grid — zero Windows 10 live tiles or Bing ads.

### 2. Built-In O-OS Native App Suite
1. **O-OS Finder (`Win+E`):** Frosted DWM Acrylic sidebar, tabbed browsing, **macOS Miller Columns** + **List** + **Icon Grid**, live filter, real file operations, Open in VS Code / Terminal, and drag-to-Island Pocket.
2. **O-OS Quick Look & Media Viewer (`Spacebar`):** Instant frosted glass previewer for Images, Videos, PDFs, Code, and Markdown.
3. **O-OS Activity Monitor & System Settings (`Ctrl+Shift+Esc`):** Live CPU/RAM process table with 1-click End Task + unified Glass Frost, Wallpaper, Per-App Audio, Shortcut, and Startup settings.
4. **O-OS Notes:** Minimal glass Markdown & plain-text editor automatically synced with the Wing Scratchpad.
5. **O-OS Calculator:** Clean Braun/macOS dark glass scientific calculator & unit converter.

---

## Architecture & Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Native OS Bridge** | C# 64-bit (`o-os-bridge.exe` via built-in `csc.exe` + `Windows.Media.winmd`) | Push-event Win32/DWM/WinRT daemon (`< 1ms` JSON-RPC) |
| **Desktop Shell** | Electron + TypeScript (Pre-warmed multi-window pool) | Transparent frameless glass windows, System Tray, IPC, native `startDrag` |
| **Renderer UI** | React 19 + TypeScript + Vite + Tailwind CSS + Lucide | GPU-composited spring physics, harmonic canvas waves, bundled Geist/Inter + JetBrains Mono |
| **Persistence** | Local JSON / SQLite (`%APPDATA%/O-OS/`) | Settings, clipboard history, Drop Pocket, Scratchpad/Notes, pinned apps, workspaces |

---

## Repository Structure

```text
O-OS/
├── README.md
├── docs/
│   ├── IMPLEMENTATION_PLAN.md      # Full architecture, milestones & swarm work-split
│   ├── DESIGN_SYSTEM.md            # Strict visual spec, typography, tokens & anti-vibecode rules
│   ├── NATIVE_BRIDGE_SPEC.md       # Complete C# Win32/DWM/WinRT daemon & JSON-RPC spec
│   └── GIT_AND_DELIVERY_RULES.md   # Mandatory git push, README & verification rules
├── references/
│   ├── o_os_shell_prototype.html           # Finalized interactive shell prototype
│   ├── o_os_finder_and_apps_prototype.html # Finalized O-OS Finder & Native Suite prototype
│   ├── window_states_spec.html             # Maximized, Minimized, Split & Snap Layouts spec
│   └── desktop_aesthetic_concept.jpg       # Glass Obsidian visual target render
├── native/                         # (To be built) C# Win32/DWM/WinRT bridge source & build script
├── src/                            # (To be built) Electron main, preload, shared types, React renderer
└── tests/                          # (To be built) Vitest unit & integration suites
```

---

## Safety Guarantees

- **Zero System Patching:** Never modifies `explorer.exe`, system DLLs, or registry theme hooks.
- **Guaranteed Taskbar & WorkArea Restore:** Restores `Shell_TrayWnd` and original `SPI_SETWORKAREA` on clean exit, unhandled exception, tray menu click, and emergency global hotkey `Ctrl+Alt+Shift+R`.
- **Fullscreen / Gaming Zero-Overhead Mode:** Automatically hides overlays and pauses animations (`~0%` CPU) whenever a fullscreen game or video is active.

---

## Documentation

- [Implementation Plan & Swarm Blueprint](docs/IMPLEMENTATION_PLAN.md)
- [Design System & Motion Spec](docs/DESIGN_SYSTEM.md)
- [Native Win32/WinRT Bridge Specification](docs/NATIVE_BRIDGE_SPEC.md)
- [Git & Delivery Rules](docs/GIT_AND_DELIVERY_RULES.md)

---

**Repository:** <https://github.com/OmarHGK/O-OS.git>
