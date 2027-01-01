# O-OS — Design System & Visual Engineering Specification

> **Prime Directive:** Minimalistic, tactile, calm, and unmistakably native — **NEVER "AI vibecoded."** Every surface must feel like Apple Sequoia × Teenage Engineering × Linear craftsmanship running natively on Windows 10.

---

## 1. Strict Anti-Patterns (NEVER DO THESE)

1. **NO glowing cyan/purple neon borders or rainbow gradients** around windows, cards, or progress bars.
2. **NO stock Windows emojis** (`🌐`, `📁`, `🔍`, `⚙️`) anywhere in the UI. Use crisp `1.5px–1.7px` geometric Lucide/custom SVGs and real extracted `256×256` Windows `.exe` icons.
3. **NO giant lock-screen clock in the middle of the desktop.** The desktop must feel like an authentic, unobstructed **macOS Sequoia workspace** (open wallpaper + clean right-aligned Desktop Stacks/Folders).
4. **NO full-height left-edge hover traps.** The Left Utility Wing MUST trigger **strictly** on the centered `4px × 58px` glass line (`y = 50%`), leaving top-left window controls and bottom-left corners 100% unobstructed.
5. **NO bottom Dock blocking Split View or Maximized windows.** In both Split View and Maximized mode, the Dock MUST smoothly dissolve to a `3px` glass edge thread at the bottom (summonable on mouse hover to the bottom edge).
6. **NO redundant chrome:** Never duplicate clocks, bars, or telemetry widgets in two visible places simultaneously.
7. **NO abrupt `display: none` popping:** Every overlay, window state, Wing card, and Dock transition must use choreographed GPU opacity + transform + blur spring physics.
8. **NO fallback to flat Windows 10 Segoe UI:** Bundle **Inter / Geist** + **JetBrains Mono** locally via `@fontsource` / WOFF2.

---

## 2. Typography System

- **UI & Display:** `Geist` or `Inter` (bundled locally), tight optical tracking (`-0.012em` body, `-0.03em` titles), crisp weights (`300` light display, `400` regular body, `500` medium emphasis, `600` active app title).
- **Telemetry, Clocks, File Sizes, Shortcuts & Code:** `JetBrains Mono` (bundled locally) with strict `font-variant-numeric: tabular-nums` so numbers never jitter horizontally.
- **Minimum Font Size:** `12px` for standard UI labels (`11px` allowed only for compact file-type micro-badges inside Finder icons).
- **Ink Hierarchy (Pure Monochrome Discipline):**
  - Primary ink: `rgba(244, 245, 248, 0.94)`
  - Secondary ink: `rgba(244, 245, 248, 0.60)`
  - Tertiary / Muted ink: `rgba(244, 245, 248, 0.36)`
  - **Color enters ONLY from real content:** live album artwork, authentic app icons, macOS-style traffic light dots (`#ff5f57`, `#febc2e`, `#28c840`), file-type badges, and subtle system status dots.

---

## 3. Glass Surface & Depth Tokens

Paired with native Windows 10 DWM Acrylic (`SetWindowCompositionAttribute`):

| Surface | Fill | Specular Rim | Shadow / Depth |
| :--- | :--- | :--- | :--- |
| **Menu Bar (`28px`)** | `rgba(11, 14, 21, 0.50)` | Bottom `1px rgba(255,255,255,0.065)` | Hardware DWM Acrylic |
| **Dynamic Island** | `rgba(5, 6, 9, 0.94)` | `1px rgba(255,255,255,0.095)` (top none) | `0 14px 40px rgba(0,0,0,0.65)` + subtle album-art aura (`rgba(r,g,b,0.22)`) |
| **Glass Panels (Wing, Dock, CC, Spotlight, Alt+Tab)** | `rgba(17, 20, 28, 0.60)` | `1px rgba(255,255,255,0.095)` + `inset 0 1px 0 rgba(255,255,255,0.16)` | `0 28px 74px rgba(0,0,0,0.56)` |
| **Native App Frosted Sidebar (Finder / Notes)** | `rgba(12, 15, 22, 0.54)` | Right `1px rgba(255,255,255,0.07)` | Hardware DWM Acrylic |
| **Native App Content Canvas** | `rgba(15, 17, 24, 0.90)` | Inner hairline dividers `rgba(255,255,255,0.06)` | Clean high-legibility matte obsidian |

### Optical Depth Focus (Real Windows & Native Apps)
- **Focused Window:** `brightness(1.0)`, crisp natural ambient shadow, subtle `1px rgba(255,255,255,0.10)` edge.
- **Unfocused Window (Optional Softening):** `opacity: 0.93` (or subtle luminance softening), auto-disabled for fullscreen apps, games, and video players.

---

## 4. Exact Motion & Physics Curves

- **Primary Spring Ease:** `cubic-bezier(0.16, 1, 0.3, 1)` (`360ms–480ms` for window/drawer reveals, `220ms` for popovers).
- **Dynamic Island Morph:** `cubic-bezier(0.22, 1, 0.36, 1)` (`460ms` width/height/radius morph).
- **Staggered Utility Wing Cards:** `30ms` stagger per card (`opacity 0 → 1`, `translateX(-28px) → 0`, `blur(8px) → 0`).
- **Cosine-Wave Dock Magnification:** Real `requestAnimationFrame` spring solver (`lerp 0.20`), influence radius `125px`, max scale `1.38x`, max lift `22px`, continuous `cos²` curve across neighboring icons.
- **Dynamic Island Audio Wave:** Real 60fps `<canvas>` dual-sine harmonic curve enveloped by `sin(π·x/w)`, smoothly flattening to a `0.1` amplitude hairline when paused.

---

## 5. Exact Window-State Behavioral Rules

| State | Menu Bar (`28px`) | Dynamic Island | Bottom Dock | Focus / Layout |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop** | Visible (`y: 0..28`) | Compact notch (`242×28px`), expands on click/drag | Visible, 60fps cosine wave | Unobstructed wallpaper + right-aligned Desktop Stacks |
| **Split View (`50/50` / `68/32`)** | Visible (`y: 0..28`) | Compact notch; expands to Media / Pocket / Tile | **Auto-dissolved** to `3px` bottom thread (hover to summon) | `12px` margins + **Living Center Split Seam** (drag + hover `⇄ / ½ / ⅔`) |
| **Maximized** | Visible (`y: 0..28`, reserved via `SPI_SETWORKAREA`) | Compact notch (never clips browser tabs!) | **Auto-dissolved** to `3px` bottom thread | App uses `100%` width × `(1080 - 28)px` height |
| **Minimized** | Visible | Compact notch | Visible with **right-side Minimized Window Thumbnail Tray** + hollow ring under minimized app icon | Click thumbnail or hover preview popover to restore |
| **Fullscreen (Games / Video)** | **Hidden** | **Hidden** | **Hidden** | **0% overhead pause** — all timers, canvas loops, and overlays suspended |
