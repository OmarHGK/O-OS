import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, screen, type BrowserWindowConstructorOptions } from 'electron';
import {
  IPC_CHANNELS,
  type NativeAppViewName,
  type OosEventMap,
  type OosEventName,
  type OverlayViewName,
  type Rect,
  type ShellViewName,
  type WindowLayoutMode,
} from '../shared/ipc-types';
import type { OosSettings } from '../shared/settings-schema';
import type { BridgeClient } from './bridge-client';

const PREWARMED_SHELL_VIEWS: readonly ShellViewName[] = [
  'menubar',
  'wing-handle',
  'wing-panel',
  'dock',
  'split-seam',
  'control-center',
  'spotlight',
  'alt-tab',
  'launchpad',
  'quick-look',
];

const BLUR_DISMISS_OVERLAYS = new Set<OverlayViewName>([
  'spotlight',
  'alt-tab',
  'control-center',
  'wing-panel',
]);

const NATIVE_APP_SIZES: Record<
  Exclude<NativeAppViewName, 'quick-look'>,
  { width: number; height: number; minWidth: number; minHeight: number; title: string }
> = {
  finder: {
    width: 1080,
    height: 700,
    minWidth: 780,
    minHeight: 500,
    title: 'O-OS Finder',
  },
  'activity-settings': {
    width: 980,
    height: 680,
    minWidth: 760,
    minHeight: 520,
    title: 'O-OS Activity & Settings',
  },
  notes: {
    width: 860,
    height: 620,
    minWidth: 540,
    minHeight: 420,
    title: 'O-OS Notes',
  },
  calculator: {
    width: 360,
    height: 540,
    minWidth: 320,
    minHeight: 480,
    title: 'O-OS Calculator',
  },
};

export function getWindowHwndHex(win: BrowserWindow): string | null {
  if (!win || win.isDestroyed()) return null;
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) {
      const val = buf.readBigUInt64LE(0);
      return `0x${val.toString(16).toUpperCase().padStart(16, '0')}`;
    }
    if (buf.length >= 4) {
      const val = buf.readUInt32LE(0);
      return `0x${val.toString(16).toUpperCase().padStart(8, '0')}`;
    }
    return null;
  } catch {
    return null;
  }
}

export class WindowPool {
  private readonly bridge: BridgeClient;
  private readonly getSettings: () => OosSettings;

  private readonly shellWindows = new Map<ShellViewName, BrowserWindow>();
  private readonly nativeAppWindows = new Map<NativeAppViewName, BrowserWindow>();
  private readonly overlayVisibility = new Map<OverlayViewName, boolean>();

  private islandExpanded = false;
  private islandExpandedHeight = 182;
  private islandExpandedWidth = 408;
  private dockHovered = false;
  private dockOverlayOpen = false;
  private layoutMode: WindowLayoutMode = 'desktop';
  private seamCenterX: number | null = null;
  private isFullscreen = false;
  private shuttingDown = false;

  private isIslandOnlyMode(): boolean {
    return (
      this.isFullscreen ||
      this.layoutMode === 'maximized' ||
      this.layoutMode === 'fullscreen'
    );
  }

  constructor(bridge: BridgeClient, getSettings: () => OosSettings) {
    this.bridge = bridge;
    this.getSettings = getSettings;
  }

  getPrimaryDisplayBounds(): Rect {
    const primary = screen.getPrimaryDisplay();
    const { x, y, width, height } = primary.bounds;
    return { x, y, w: width, h: height };
  }

  private getPreloadPath(): string {
    return path.resolve(__dirname, '../preload/index.js');
  }

  private getRendererUrl(view: ShellViewName): string {
    const devUrl = process.env.O_OS_DEV_URL;
    if (devUrl) {
      const base = devUrl.endsWith('/') ? devUrl.slice(0, -1) : devUrl;
      return `${base}/?view=${encodeURIComponent(view)}`;
    }
    const indexHtml = path.resolve(__dirname, '../../dist/index.html');
    return `${pathToFileURL(indexHtml).toString()}?view=${encodeURIComponent(view)}`;
  }

  private buildBaseWebPreferences(): BrowserWindowConstructorOptions['webPreferences'] {
    return {
      preload: this.getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    };
  }

  private computeShellBounds(view: ShellViewName): Rect {
    const b = this.getPrimaryDisplayBounds();
    const settings = this.getSettings();
    const menuH = settings.menuBarHeightPx;
    const gap = settings.splitGapPx;

    switch (view) {
      case 'menubar': {
        if (this.isIslandOnlyMode()) {
          if (!this.islandExpanded) {
            const w = 256;
            const h = 30;
            return {
              x: b.x + Math.round((b.w - w) / 2),
              y: b.y,
              w,
              h,
            };
          }
          const w = Math.min(Math.max(256, b.w - 32), Math.max(256, this.islandExpandedWidth));
          const h = Math.min(Math.round(b.h * 0.72), Math.max(30, this.islandExpandedHeight));
          return {
            x: b.x + Math.round((b.w - w) / 2),
            y: b.y,
            w,
            h,
          };
        }
        return {
          x: b.x,
          y: b.y,
          w: b.w,
          h: this.islandExpanded ? Math.max(menuH, this.islandExpandedHeight) : menuH,
        };
      }

      case 'wing-handle':
        // Strict centered 16x74 pill handle ONLY — never full-height!
        return {
          x: b.x,
          y: b.y + Math.round((b.h - 74) / 2),
          w: 16,
          h: 74,
        };

      case 'wing-panel': {
        const h = Math.min(760, Math.max(480, b.h - 80));
        return {
          x: b.x + 12,
          y: b.y + Math.round((b.h - h) / 2),
          w: 326,
          h,
        };
      }

      case 'dock': {
        const dissolved =
          settings.dockAutoDissolve &&
          this.layoutMode === 'split' &&
          !this.dockHovered &&
          !this.dockOverlayOpen;
        if (dissolved) {
          const w = 220;
          const h = 22;
          return {
            x: b.x + Math.round((b.w - w) / 2),
            y: b.y + b.h - h,
            w,
            h,
          };
        }
        const w = Math.min(1260, b.w - 32);
        // Base 128px canvas fits magnified icons + tooltips with zero window resize;
        // expand to 420px ONLY when dockOverlayOpen is true for Add-App picker or right-click menu.
        const h = this.dockOverlayOpen ? 420 : 128;
        return {
          x: b.x + Math.round((b.w - w) / 2),
          y: b.y + b.h - h,
          w,
          h,
        };
      }

      case 'split-seam': {
        const seamW = Math.max(gap + 36, 48);
        const centerX =
          this.seamCenterX ?? b.x + Math.round(b.w / 2);
        return {
          x: Math.round(centerX - seamW / 2),
          y: b.y + menuH + gap,
          w: seamW,
          h: Math.max(240, b.h - menuH - gap * 2),
        };
      }

      case 'control-center': {
        const w = 368;
        const h = Math.min(640, b.h - menuH - 32);
        return {
          x: b.x + b.w - w - 12,
          y: b.y + menuH + 8,
          w,
          h,
        };
      }

      case 'spotlight': {
        const w = 680;
        const h = 520;
        return {
          x: b.x + Math.round((b.w - w) / 2),
          y: b.y + Math.round(b.h * 0.16),
          w,
          h,
        };
      }

      case 'alt-tab': {
        const w = Math.min(1060, b.w - 80);
        const h = 360;
        return {
          x: b.x + Math.round((b.w - w) / 2),
          y: b.y + Math.round((b.h - h) / 2),
          w,
          h,
        };
      }

      case 'launchpad':
        return { x: b.x, y: b.y, w: b.w, h: b.h };

      case 'quick-look': {
        const w = Math.min(920, b.w - 120);
        const h = Math.min(660, b.h - 120);
        return {
          x: b.x + Math.round((b.w - w) / 2),
          y: b.y + Math.round((b.h - h) / 2),
          w,
          h,
        };
      }

      default:
        return { x: b.x + 120, y: b.y + 80, w: 960, h: 640 };
    }
  }

  private setWindowRect(win: BrowserWindow, rect: Rect): void {
    if (win.isDestroyed()) return;
    win.setBounds(
      {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(1, Math.round(rect.w)),
        height: Math.max(1, Math.round(rect.h)),
      },
      false
    );
  }

  async applyAcrylic(
    win: BrowserWindow,
    tintColor = '#A80A0D14',
    accentState: 'acrylic' | 'blur' | 'transparent' | 'disabled' = 'acrylic'
  ): Promise<void> {
    const hwnd = getWindowHwndHex(win);
    if (!hwnd) return;
    await this.bridge.callSafe('acrylic.apply', {
      hwnd,
      tintColor,
      accentState,
    });
  }

  async applyAcrylicToAll(): Promise<void> {
    const acrylicViews = new Set<ShellViewName>([
      'wing-panel',
      'control-center',
      'spotlight',
      'alt-tab',
      'launchpad',
      'quick-look',
    ]);

    for (const [view, win] of this.shellWindows.entries()) {
      if (acrylicViews.has(view) && !win.isDestroyed()) {
        await this.applyAcrylic(win);
      }
    }
    for (const win of this.nativeAppWindows.values()) {
      if (!win.isDestroyed()) {
        await this.applyAcrylic(win, '#CC0B0F17', 'acrylic');
      }
    }
  }

  initShellPool(): void {
    for (const view of PREWARMED_SHELL_VIEWS) {
      this.createShellWindow(view);
    }

    screen.on('display-metrics-changed', () => {
      this.repositionAllShellWindows();
    });
  }

  private createShellWindow(view: ShellViewName): BrowserWindow {
    const rect = this.computeShellBounds(view);
    const isPersistentVisible =
      view === 'menubar' || view === 'wing-handle' || view === 'dock';
    const isQuickLook = view === 'quick-look';
    const isFocusable = view !== 'wing-handle' && view !== 'split-seam';

    const win = new BrowserWindow({
      x: rect.x,
      y: rect.y,
      width: rect.w,
      height: rect.h,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      skipTaskbar: !isQuickLook,
      resizable: isQuickLook,
      movable: isQuickLook,
      minimizable: isQuickLook,
      maximizable: isQuickLook,
      focusable: isFocusable,
      alwaysOnTop: !isQuickLook,
      show: false,
      webPreferences: this.buildBaseWebPreferences(),
    });

    if (!isQuickLook) {
      const level: 'floating' | 'pop-up-menu' | 'screen-saver' =
        view === 'menubar'
          ? 'pop-up-menu'
          : this.isOverlayView(view)
            ? 'screen-saver'
            : 'floating';
      win.setAlwaysOnTop(true, level);
      win.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: view === 'menubar',
      });
    }

    // Start Dock and Split Seam in strict click-through mode from frame 0 so transparent regions NEVER block underlying apps!
    if (view === 'dock' || view === 'split-seam') {
      win.setIgnoreMouseEvents(true, { forward: true });
    }

    // Keep pre-warmed overlays alive across close events for <8ms re-show
    win.on('close', (event) => {
      if (!this.shuttingDown) {
        event.preventDefault();
        win.hide();
        if (this.isOverlayView(view)) {
          this.overlayVisibility.set(view, false);
          this.broadcast('overlay.visibilityChanged', { view, visible: false });
        }
      }
    });

    if (this.isOverlayView(view) && BLUR_DISMISS_OVERLAYS.has(view)) {
      win.on('blur', () => {
        if (view === 'wing-panel' && this.getSettings().wingPinned) {
          return;
        }
        if (win.isVisible()) {
          this.closeOverlay(view);
        }
      });
    }

    win.once('ready-to-show', () => {
      if (view === 'menubar') {
        this.setWindowRect(win, this.computeShellBounds('menubar'));
        if (this.isIslandOnlyMode()) {
          win.setIgnoreMouseEvents(false);
        }
        win.showInactive();
      } else if (isPersistentVisible && !this.isIslandOnlyMode()) {
        this.setWindowRect(win, this.computeShellBounds(view));
        win.showInactive();
      }
    });

    void win.loadURL(this.getRendererUrl(view));
    this.shellWindows.set(view, win);

    if (this.isOverlayView(view)) {
      this.overlayVisibility.set(view, false);
    }

    return win;
  }

  private isOverlayView(view: ShellViewName): view is OverlayViewName {
    return (
      view === 'spotlight' ||
      view === 'alt-tab' ||
      view === 'launchpad' ||
      view === 'control-center' ||
      view === 'wing-panel'
    );
  }

  repositionAllShellWindows(): void {
    for (const [view, win] of this.shellWindows.entries()) {
      if (win.isDestroyed()) continue;
      if (view === 'quick-look') continue;
      this.setWindowRect(win, this.computeShellBounds(view));
    }
    this.syncShellChromeVisibility();
  }

  getShellWindow(view: ShellViewName): BrowserWindow | undefined {
    const win = this.shellWindows.get(view);
    return win && !win.isDestroyed() ? win : undefined;
  }

  openOverlay(view: OverlayViewName): void {
    if (this.isFullscreen) return;
    const win = this.getShellWindow(view);
    if (!win) return;

    // Close mutually exclusive modal overlays when opening another
    const modalGroup: OverlayViewName[] = ['spotlight', 'alt-tab', 'launchpad', 'control-center'];
    if (modalGroup.includes(view)) {
      for (const other of modalGroup) {
        if (other !== view && this.overlayVisibility.get(other)) {
          this.closeOverlay(other);
        }
      }
    }

    this.setWindowRect(win, this.computeShellBounds(view));
    win.show();
    win.focus();
    this.overlayVisibility.set(view, true);
    this.broadcast('overlay.visibilityChanged', { view, visible: true });
  }

  closeOverlay(view: OverlayViewName): void {
    const win = this.getShellWindow(view);
    if (!win) return;
    if (win.isVisible()) {
      win.hide();
    }
    if (this.overlayVisibility.get(view) !== false) {
      this.overlayVisibility.set(view, false);
      this.broadcast('overlay.visibilityChanged', { view, visible: false });
    }
  }

  toggleOverlay(view: OverlayViewName): boolean {
    const isVisible = Boolean(this.overlayVisibility.get(view));
    if (isVisible) {
      this.closeOverlay(view);
      return false;
    }
    this.openOverlay(view);
    return true;
  }

  setIslandExpanded(expanded: boolean, height?: number, width?: number): void {
    this.islandExpanded = expanded;
    const display = this.getPrimaryDisplayBounds();
    const minH = this.isIslandOnlyMode() ? 30 : this.getSettings().menuBarHeightPx;

    if (typeof height === 'number' && Number.isFinite(height)) {
      this.islandExpandedHeight = Math.min(
        Math.round(display.h * 0.72),
        Math.max(minH, Math.round(height))
      );
    } else if (expanded) {
      this.islandExpandedHeight = 182;
    }

    if (typeof width === 'number' && Number.isFinite(width)) {
      this.islandExpandedWidth = Math.min(
        Math.max(256, display.w - 32),
        Math.max(256, Math.round(width))
      );
    } else if (expanded) {
      // Safe defaults: 290x58 for compact HUD, 408x182 for expanded Island
      this.islandExpandedWidth = this.islandExpandedHeight <= 72 ? 290 : 408;
    }

    const menubar = this.getShellWindow('menubar');
    if (menubar) {
      this.setWindowRect(menubar, this.computeShellBounds('menubar'));
      if (this.isIslandOnlyMode()) {
        menubar.setIgnoreMouseEvents(false);
      } else if (expanded) {
        // Immediately enable click-through on expanded transparent flanks until cursor hits the bar or Island
        menubar.setIgnoreMouseEvents(true, { forward: true });
      } else {
        menubar.setIgnoreMouseEvents(false);
      }
    }
  }

  setDockHovered(hovered: boolean, expanded?: boolean): void {
    const nextHovered = Boolean(hovered);
    const nextExpanded =
      typeof expanded === 'boolean' ? expanded : nextHovered;
    if (
      this.dockHovered === nextHovered &&
      this.dockOverlayOpen === nextExpanded
    ) {
      return;
    }
    this.dockHovered = nextHovered;
    this.dockOverlayOpen = nextExpanded;
    if (this.isIslandOnlyMode()) return;
    const dock = this.getShellWindow('dock');
    if (dock) {
      this.setWindowRect(dock, this.computeShellBounds('dock'));
    }
  }

  private syncShellChromeVisibility(): void {
    const islandOnly = this.isIslandOnlyMode();
    const menubar = this.getShellWindow('menubar');
    const wingHandle = this.getShellWindow('wing-handle');
    const dock = this.getShellWindow('dock');
    const seam = this.getShellWindow('split-seam');

    if (islandOnly) {
      this.dockHovered = false;
      this.dockOverlayOpen = false;

      if (wingHandle && wingHandle.isVisible()) {
        wingHandle.hide();
      }
      if (dock && dock.isVisible()) {
        dock.hide();
      }
      if (seam && seam.isVisible()) {
        seam.hide();
      }

      // Close modal overlays only on true fullscreen (keep Launchpad/Spotlight/Alt+Tab usable over maximized apps)
      if (this.isFullscreen) {
        const overlays: OverlayViewName[] = [
          'wing-panel',
          'control-center',
          'spotlight',
          'alt-tab',
          'launchpad',
        ];
        for (const overlay of overlays) {
          this.closeOverlay(overlay);
        }
      }

      if (menubar) {
        this.setWindowRect(menubar, this.computeShellBounds('menubar'));
        menubar.setIgnoreMouseEvents(false);
        menubar.setAlwaysOnTop(true, 'pop-up-menu');
        menubar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        if (!menubar.isVisible()) {
          menubar.showInactive();
        }
      }
      return;
    }

    // Normal desktop / split / minimized mode: restore full-width MenuBar, Wing Handle, and Dock
    if (menubar) {
      this.setWindowRect(menubar, this.computeShellBounds('menubar'));
      if (this.islandExpanded) {
        menubar.setIgnoreMouseEvents(true, { forward: true });
      } else {
        menubar.setIgnoreMouseEvents(false);
      }
      if (!menubar.isVisible()) {
        menubar.showInactive();
      }
    }

    if (wingHandle) {
      this.setWindowRect(wingHandle, this.computeShellBounds('wing-handle'));
      if (!wingHandle.isVisible()) {
        wingHandle.showInactive();
      }
    }

    if (dock) {
      this.setWindowRect(dock, this.computeShellBounds('dock'));
      if (!dock.isVisible()) {
        dock.showInactive();
      }
    }

    if (seam) {
      if (this.layoutMode === 'split') {
        this.setWindowRect(seam, this.computeShellBounds('split-seam'));
        if (!seam.isVisible()) {
          seam.showInactive();
        }
      } else if (seam.isVisible()) {
        seam.hide();
      }
    }

    if (this.getSettings().wingPinned) {
      const wing = this.getShellWindow('wing-panel');
      if (wing && !wing.isVisible()) {
        this.setWindowRect(wing, this.computeShellBounds('wing-panel'));
        wing.showInactive();
        this.overlayVisibility.set('wing-panel', true);
      }
    }
  }

  updateLayout(mode: WindowLayoutMode, seamCenterX: number | null): void {
    this.layoutMode = mode;
    this.seamCenterX = seamCenterX;
    this.syncShellChromeVisibility();
  }

  setFullscreen(isFullscreen: boolean): void {
    if (this.isFullscreen === isFullscreen) return;
    this.isFullscreen = isFullscreen;
    this.syncShellChromeVisibility();
  }

  openNativeApp(
    appName: NativeAppViewName,
    payload?: Record<string, unknown>
  ): BrowserWindow {
    if (appName === 'quick-look') {
      const ql =
        this.getShellWindow('quick-look') ?? this.createShellWindow('quick-look');
      const filePath =
        payload && typeof payload.filePath === 'string' ? payload.filePath : null;
      if (filePath) {
        this.broadcast('quickLook.openFile', { filePath });
      }
      ql.show();
      ql.focus();
      return ql;
    }

    const existing = this.nativeAppWindows.get(appName);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return existing;
    }

    const spec = NATIVE_APP_SIZES[appName];
    const b = this.getPrimaryDisplayBounds();
    const x = b.x + Math.round((b.w - spec.width) / 2);
    const y = b.y + Math.round((b.h - spec.height) / 2);

    const win = new BrowserWindow({
      title: spec.title,
      x,
      y,
      width: spec.width,
      height: spec.height,
      minWidth: spec.minWidth,
      minHeight: spec.minHeight,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: true,
      minimizable: true,
      maximizable: true,
      skipTaskbar: false,
      show: false,
      webPreferences: this.buildBaseWebPreferences(),
    });

    win.once('ready-to-show', () => {
      win.show();
      win.focus();
      void this.applyAcrylic(win, '#CC0B0F17', 'acrylic');
    });

    win.on('closed', () => {
      if (this.nativeAppWindows.get(appName) === win) {
        this.nativeAppWindows.delete(appName);
      }
    });

    void win.loadURL(this.getRendererUrl(appName));
    this.nativeAppWindows.set(appName, win);
    return win;
  }

  broadcast<K extends OosEventName>(event: K, payload: OosEventMap[K]): void {
    const envelope = { event, payload };
    const seen = new Set<number>();

    const sendTo = (win: BrowserWindow) => {
      if (win.isDestroyed() || seen.has(win.id)) return;
      seen.add(win.id);
      const wc = win.webContents;
      if (wc && !wc.isDestroyed()) {
        wc.send(IPC_CHANNELS.EVENT_PUSH, envelope);
      }
    };

    for (const win of this.shellWindows.values()) {
      sendTo(win);
    }
    for (const win of this.nativeAppWindows.values()) {
      sendTo(win);
    }
  }

  destroyAll(): void {
    this.shuttingDown = true;
    for (const win of this.shellWindows.values()) {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
    this.shellWindows.clear();

    for (const win of this.nativeAppWindows.values()) {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
    this.nativeAppWindows.clear();
  }
}
