import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard as electronClipboard,
  ipcMain,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  IPC_CHANNELS,
  type AmbientSoundState,
  type AudioState,
  type ClipboardItem,
  type ColorPickResult,
  type FocusTimerState,
  type FullscreenState,
  type InstalledApp,
  type MediaState,
  type NativeAppViewName,
  type NoteDoc,
  type OcrResult,
  type OverlayViewName,
  type PocketItemKind,
  type Rect,
  type ShortcutTriggerEvent,
  type SystemTelemetry,
  type TileAction,
  type WallpaperLuminance,
  type WatchedFolderKind,
  type WindowLayoutMode,
  type WorkspaceId,
} from '../shared/ipc-types';
import {
  WALLPAPER_PRESETS,
  type DeepPartial,
  type OosSettings,
} from '../shared/settings-schema';
import { BridgeClient } from './bridge-client';
import { FsService } from './fs-service';
import { OosStore } from './store';
import { OosTray } from './tray';
import { WeatherService } from './weather-service';
import { getWindowHwndHex, WindowPool } from './window-pool';
import { WorkspaceManager } from './workspace-manager';

const BUILTIN_OOS_APPS: readonly InstalledApp[] = [
  {
    id: 'oos-finder',
    name: 'O-OS Finder',
    targetPath: 'oos://finder',
    category: 'O-OS Suite',
    isNativeOos: true,
    oosView: 'finder',
  },
  {
    id: 'oos-notes',
    name: 'O-OS Notes',
    targetPath: 'oos://notes',
    category: 'O-OS Suite',
    isNativeOos: true,
    oosView: 'notes',
  },
  {
    id: 'oos-calculator',
    name: 'O-OS Calculator',
    targetPath: 'oos://calculator',
    category: 'O-OS Suite',
    isNativeOos: true,
    oosView: 'calculator',
  },
  {
    id: 'oos-activity-settings',
    name: 'Activity Monitor & Settings',
    targetPath: 'oos://activity-settings',
    category: 'O-OS Suite',
    isNativeOos: true,
    oosView: 'activity-settings',
  },
];

function createEmptyMediaState(): MediaState {
  return {
    available: false,
    title: '',
    artist: '',
    albumTitle: '',
    sourceApp: '',
    playbackStatus: 'Stopped',
    thumbnailDataUrl: null,
    dominantRgb: null,
    updatedAt: Date.now(),
  };
}

function createFallbackTelemetry(): SystemTelemetry {
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  const usedMb = Math.max(0, totalMb - freeMb);
  const ramPct = totalMb > 0 ? Math.round((usedMb / totalMb) * 100) : 0;
  return {
    cpuPct: 0,
    ramUsedMb: usedMb,
    ramTotalMb: totalMb,
    ramPct,
    diskPct: 0,
    netDownBytesPerSec: 0,
    netUpBytesPerSec: 0,
    uptimeSec: Math.round(os.uptime()),
    timestamp: Date.now(),
  };
}

class OosMainApp {
  private readonly store: OosStore;
  private readonly bridge: BridgeClient;
  private readonly fsService: FsService;
  private readonly weatherService: WeatherService;
  private readonly windowPool: WindowPool;
  private readonly workspaceManager: WorkspaceManager;
  private readonly tray: OosTray;

  private focusTimer: FocusTimerState = {
    active: false,
    paused: false,
    durationSec: 25 * 60,
    remainingSec: 25 * 60,
    label: 'Focus',
  };
  private focusInterval: ReturnType<typeof setInterval> | null = null;
  private weatherInterval: ReturnType<typeof setInterval> | null = null;

  private lastFullscreenState: FullscreenState = { isFullscreen: false };
  private cachedApps: InstalledApp[] = [...BUILTIN_OOS_APPS];
  private isCleaningUp = false;
  private isQuitting = false;

  constructor() {
    this.store = new OosStore();
    this.bridge = new BridgeClient();
    this.fsService = new FsService();
    this.weatherService = new WeatherService();

    this.windowPool = new WindowPool(this.bridge, () => this.store.getSettings());

    this.workspaceManager = new WorkspaceManager(this.bridge, this.store, {
      getDisplayBounds: () => this.windowPool.getPrimaryDisplayBounds(),
      getSettings: () => this.store.getSettings(),
      onWorkspacesChanged: (state) => {
        this.windowPool.broadcast('workspaces.changed', state);
      },
      onLayoutChanged: (layout) => {
        this.windowPool.updateLayout(layout.mode, layout.seamCenterX);
        this.windowPool.broadcast('layout.changed', {
          mode: layout.mode,
          splitRatio: layout.splitRatio,
          leftHwnd: layout.leftHwnd,
          rightHwnd: layout.rightHwnd,
        });
      },
    });

    this.tray = new OosTray({
      onOpenFinder: () => this.windowPool.openNativeApp('finder'),
      onOpenActivitySettings: () =>
        this.windowPool.openNativeApp('activity-settings'),
      onOpenNotes: () => this.windowPool.openNativeApp('notes'),
      onOpenCalculator: () => this.windowPool.openNativeApp('calculator'),
      onToggleUtilityWing: () => this.windowPool.toggleOverlay('wing-panel'),
      onToggleControlCenter: () => this.windowPool.toggleOverlay('control-center'),
      onToggleWindowsTaskbar: () => {
        const current = this.store.getSettings();
        void this.applySettingsUpdate({
          hideWindowsTaskbar: !current.hideWindowsTaskbar,
        });
      },
      isTaskbarHidden: () => this.store.getSettings().hideWindowsTaskbar,
      onEmergencyRestore: () => {
        void this.restoreStockWindows();
      },
      onQuit: () => {
        void this.gracefulQuit();
      },
    });
  }

  start(): void {
    this.registerIpcHandlers();
    this.wireBridgeEvents();
    this.wireLifecycleGuards();

    this.windowPool.initShellPool();
    this.tray.init();
    this.bridge.start();

    // Prime weather and schedule 15-minute refresh
    void this.refreshWeather(false);
    this.weatherInterval = setInterval(() => {
      void this.refreshWeather(false);
    }, 15 * 60 * 1000);
  }

  focusOnSecondInstance(): void {
    this.windowPool.openOverlay('spotlight');
  }

  private async refreshWeather(forceRefresh: boolean) {
    const settings = this.store.getSettings();
    const data = await this.weatherService.getCurrent(
      settings.weatherLocation,
      forceRefresh
    );
    if (data) {
      this.windowPool.broadcast('weather.updated', data);
    }
    return data;
  }

  private async applyBridgeSettings(settings: OosSettings): Promise<{
    workAreaApplied: boolean;
    workArea?: Rect;
  }> {
    if (!this.bridge.isConnected) {
      return { workAreaApplied: false };
    }

    await this.bridge.callSafe('hooks.configure', settings.hooks);

    // Hide/show stock Windows taskbar FIRST so Explorer doesn't overwrite SPI_SETWORKAREA afterwards
    await this.bridge.callSafe('taskbar.setVisible', {
      visible: !settings.hideWindowsTaskbar,
    });

    let workAreaApplied = false;
    let workArea: Rect | undefined;

    if (settings.reserveMenuBarWorkArea) {
      const res = await this.bridge.callSafe('workarea.reserve', {
        top: settings.menuBarHeightPx,
        bottom: 0,
        left: 0,
        right: 0,
      });
      workAreaApplied = Boolean(res?.applied);
      workArea = res?.workArea;
    } else {
      const res = await this.bridge.callSafe('workarea.restore');
      workArea = res?.workArea;
    }

    return { workAreaApplied, workArea };
  }

  private async applySettingsUpdate(
    patch: DeepPartial<OosSettings>
  ): Promise<OosSettings> {
    const prev = this.store.getSettings();
    const next = this.store.updateSettings(patch);

    this.windowPool.broadcast('settings.changed', next);

    if (patch.wingPinned !== undefined && patch.wingPinned !== prev.wingPinned) {
      this.windowPool.broadcast('wing.pinChanged', { pinned: next.wingPinned });
    }
    if (patch.ambientSound !== undefined) {
      this.windowPool.broadcast('ambientSound.changed', next.ambientSound);
    }
    if (
      patch.menuBarHeightPx !== undefined ||
      patch.splitGapPx !== undefined ||
      patch.dockAutoDissolve !== undefined
    ) {
      this.windowPool.repositionAllShellWindows();
      this.workspaceManager.recomputeLayoutMode(true);
    }
    if (
      patch.hideWindowsTaskbar !== undefined ||
      patch.reserveMenuBarWorkArea !== undefined ||
      patch.menuBarHeightPx !== undefined ||
      patch.hooks !== undefined
    ) {
      await this.applyBridgeSettings(next);
      this.tray.refreshMenu();
    }
    if (patch.launchAtLogin !== undefined && app.isPackaged) {
      try {
        app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
      } catch {
        // ignore if disallowed by policy
      }
    }
    if (patch.weatherLocation !== undefined) {
      this.weatherService.clearCache();
      void this.refreshWeather(true);
    }

    return next;
  }

  private wireBridgeEvents(): void {
    // Forward all BridgeEventMap push events directly to all renderer windows
    this.bridge.onAnyBridgeEvent((evt) => {
      this.windowPool.broadcast(evt.event, evt.data);
    });

    this.bridge.onBridgeEvent('bridge.ready', async (readyData) => {
      const settings = this.store.getSettings();
      const applied = await this.applyBridgeSettings(settings);
      const wa = applied.workArea ?? readyData.workArea;
      console.info(
        `[o-os:main] bridge.ready v${readyData.version} (pid=${readyData.pid}) | workAreaReserved=${applied.workAreaApplied} (${wa.x},${wa.y} ${wa.w}x${wa.h}) | taskbarHidden=${settings.hideWindowsTaskbar}`
      );
      await this.windowPool.applyAcrylicToAll();

      const listRes = await this.bridge.callSafe('window.list', {
        includeMinimized: true,
        includeThumbnails: false,
      });
      if (listRes?.windows) {
        this.workspaceManager.syncWindowList(listRes.windows);
      }

      const fsState = await this.bridge.callSafe('system.getFullscreenState');
      if (fsState) {
        this.lastFullscreenState = fsState;
        this.windowPool.setFullscreen(fsState.isFullscreen);
        this.workspaceManager.setFullscreen(fsState.isFullscreen);
      }

      const lum = await this.bridge.callSafe('wallpaper.getLuminance');
      if (lum) {
        this.windowPool.broadcast('wallpaper.luminance', lum);
      }
    });

    this.bridge.onBridgeEvent('window.listChanged', (data) => {
      if (Array.isArray(data.windows)) {
        this.workspaceManager.syncWindowList(data.windows);
      }
    });

    this.bridge.onBridgeEvent('window.foreground', (win) => {
      this.workspaceManager.handleForegroundWindow(win);
      const settings = this.store.getSettings();
      if (settings.forceDarkTitlebars && win.pid !== process.pid) {
        void this.bridge.callSafe('window.setDarkTitlebar', {
          hwnd: win.hwnd,
          enabled: true,
        });
      }
    });

    this.bridge.onBridgeEvent('window.minimized', (data) => {
      this.workspaceManager.handleWindowMinimized(data.hwnd, data.isMinimized);
    });

    this.bridge.onBridgeEvent('window.locationChanged', (data) => {
      this.workspaceManager.handleWindowLocationChanged(data);
    });

    this.bridge.onBridgeEvent('clipboard.changed', (item: ClipboardItem) => {
      this.store.addClipboardItem(item);
      this.windowPool.broadcast('clipboard.listChanged', {
        items: this.store.getClipboardItems(),
      });
    });

    this.bridge.onBridgeEvent('system.fullscreenChanged', (state) => {
      const exeLower = (state.exe || '').toLowerCase();
      if (
        state.isFullscreen &&
        (exeLower === 'o-os.exe' || exeLower === 'electron.exe' || exeLower === 'o-os-bridge.exe')
      ) {
        return;
      }
      this.lastFullscreenState = state;
      this.windowPool.setFullscreen(state.isFullscreen);
      this.workspaceManager.setFullscreen(state.isFullscreen);
    });

    this.bridge.onBridgeEvent('shortcut.triggered', (evt: ShortcutTriggerEvent) => {
      void this.handleShortcut(evt);
    });

    this.bridge.onBridgeEvent('system.emergencyRestore', () => {
      const updated = this.store.updateSettings({
        hideWindowsTaskbar: false,
        reserveMenuBarWorkArea: false,
      });
      this.windowPool.broadcast('settings.changed', updated);
      this.tray.refreshMenu();
    });
  }

  private async handleShortcut(evt: ShortcutTriggerEvent): Promise<void> {
    switch (evt.action) {
      case 'spotlight':
        this.windowPool.toggleOverlay('spotlight');
        break;
      case 'alt_tab':
      case 'alt_tab_reverse':
        this.windowPool.openOverlay('alt-tab');
        break;
      case 'launchpad':
        this.windowPool.toggleOverlay('launchpad');
        break;
      case 'finder':
        this.windowPool.openNativeApp('finder');
        break;
      case 'clipboard_wing':
        this.windowPool.openOverlay('wing-panel');
        break;
      case 'activity_monitor':
        this.windowPool.openNativeApp('activity-settings');
        break;
      case 'tile_left':
        await this.workspaceManager.tileSide('left');
        break;
      case 'tile_right':
        await this.workspaceManager.tileSide('right');
        break;
      case 'maximize':
        await this.workspaceManager.tile('max');
        break;
      case 'minimize':
        await this.workspaceManager.tile('min');
        break;
      case 'workspace_1':
        await this.workspaceManager.switchWorkspace('work');
        break;
      case 'workspace_2':
        await this.workspaceManager.switchWorkspace('study');
        break;
      case 'workspace_3':
        await this.workspaceManager.switchWorkspace('chill');
        break;
      case 'emergency_restore':
        await this.restoreStockWindows();
        break;
    }
  }

  private updateFocusTimer(patch: Partial<FocusTimerState>): FocusTimerState {
    const prev = this.focusTimer;
    const durationSec =
      typeof patch.durationSec === 'number' && patch.durationSec > 0
        ? Math.round(patch.durationSec)
        : prev.durationSec;

    let remainingSec =
      typeof patch.remainingSec === 'number' && patch.remainingSec >= 0
        ? Math.round(patch.remainingSec)
        : prev.remainingSec;

    // Reset remaining time if starting fresh from 0 or changing duration while inactive
    if (patch.active === true && !prev.active && remainingSec <= 0) {
      remainingSec = durationSec;
    } else if (
      patch.durationSec !== undefined &&
      patch.remainingSec === undefined &&
      !prev.active
    ) {
      remainingSec = durationSec;
    }

    this.focusTimer = {
      active: patch.active ?? prev.active,
      paused: patch.paused ?? prev.paused,
      durationSec,
      remainingSec,
      label: patch.label ?? prev.label,
    };

    this.syncFocusTimerTicker();
    this.windowPool.broadcast('focusTimer.changed', { ...this.focusTimer });
    return { ...this.focusTimer };
  }

  private syncFocusTimerTicker(): void {
    const shouldTick = this.focusTimer.active && !this.focusTimer.paused;
    if (shouldTick && !this.focusInterval) {
      this.focusInterval = setInterval(() => {
        if (!this.focusTimer.active || this.focusTimer.paused) {
          this.stopFocusTimerTicker();
          return;
        }
        this.focusTimer.remainingSec = Math.max(0, this.focusTimer.remainingSec - 1);
        if (this.focusTimer.remainingSec === 0) {
          this.focusTimer.active = false;
          this.focusTimer.paused = false;
          this.stopFocusTimerTicker();
        }
        this.windowPool.broadcast('focusTimer.changed', { ...this.focusTimer });
      }, 1000);
    } else if (!shouldTick && this.focusInterval) {
      this.stopFocusTimerTicker();
    }
  }

  private stopFocusTimerTicker(): void {
    if (this.focusInterval) {
      clearInterval(this.focusInterval);
      this.focusInterval = null;
    }
  }

  async restoreStockWindows(): Promise<{ restored: boolean }> {
    await this.workspaceManager.restoreAllWorkspaceWindows();
    const res = await this.bridge.callSafe('system.restoreAll', undefined, 2000);
    const updated = this.store.updateSettings({
      hideWindowsTaskbar: false,
      reserveMenuBarWorkArea: false,
    });
    this.windowPool.broadcast('settings.changed', updated);
    this.tray.refreshMenu();
    return { restored: res?.restored ?? true };
  }

  private async cleanupBeforeExit(): Promise<void> {
    if (this.isCleaningUp) return;
    this.isCleaningUp = true;

    this.stopFocusTimerTicker();
    if (this.weatherInterval) {
      clearInterval(this.weatherInterval);
      this.weatherInterval = null;
    }

    try {
      await this.workspaceManager.restoreAllWorkspaceWindows();
    } catch {
      // ignore
    }

    try {
      await this.bridge.shutdown();
    } catch {
      this.bridge.forceRestoreSync();
    }

    this.tray.destroy();
    this.windowPool.destroyAll();
  }

  async gracefulQuit(): Promise<void> {
    if (this.isQuitting) return;
    this.isQuitting = true;
    await this.cleanupBeforeExit();
    app.quit();
  }

  private wireLifecycleGuards(): void {
    app.on('before-quit', (event) => {
      if (!this.isCleaningUp) {
        event.preventDefault();
        void this.gracefulQuit();
      }
    });

    app.on('will-quit', () => {
      this.bridge.forceRestoreSync();
      this.tray.destroy();
    });

    const handleSignal = () => {
      this.bridge.forceRestoreSync();
      void this.cleanupBeforeExit().finally(() => {
        process.exit(0);
      });
    };

    process.on('SIGINT', handleSignal);
    process.on('SIGTERM', handleSignal);

    process.on('uncaughtException', (err) => {
      console.error('[o-os:main] Uncaught exception — restoring stock Windows state:', err);
      this.bridge.forceRestoreSync();
      void this.cleanupBeforeExit().finally(() => {
        process.exit(1);
      });
    });

    process.on('unhandledRejection', (reason) => {
      console.error('[o-os:main] Unhandled promise rejection:', reason);
    });
  }

  private getSenderWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
    return BrowserWindow.fromWebContents(event.sender);
  }

  private registerIpcHandlers(): void {
    // ------------------------------------------------------------------------
    // shell (17 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.SHELL_GET_SETTINGS, () =>
      this.store.getSettings()
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_UPDATE_SETTINGS,
      (_e, patch: Partial<OosSettings>) => this.applySettingsUpdate(patch)
    );

    ipcMain.handle(IPC_CHANNELS.SHELL_GET_WORKSPACES, () =>
      this.workspaceManager.getState()
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SWITCH_WORKSPACE,
      (_e, id: WorkspaceId) => this.workspaceManager.switchWorkspace(id)
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_OPEN_OVERLAY,
      (_e, view: OverlayViewName) => {
        this.windowPool.openOverlay(view);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_CLOSE_OVERLAY,
      (_e, view: OverlayViewName) => {
        this.windowPool.closeOverlay(view);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_TOGGLE_OVERLAY,
      (_e, view: OverlayViewName) => this.windowPool.toggleOverlay(view)
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SET_WING_PINNED,
      async (_e, pinned: boolean) => {
        const next = await this.applySettingsUpdate({ wingPinned: Boolean(pinned) });
        if (next.wingPinned) {
          this.windowPool.openOverlay('wing-panel');
        }
        return next.wingPinned;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SET_ISLAND_EXPANDED,
      (_e, expanded: boolean, height?: number) => {
        this.windowPool.setIslandExpanded(Boolean(expanded), height);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SET_DOCK_HOVERED,
      (_e, hovered: boolean) => {
        this.windowPool.setDockHovered(Boolean(hovered));
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_OPEN_NATIVE_APP,
      (_e, appName: NativeAppViewName, payload?: Record<string, unknown>) => {
        this.windowPool.openNativeApp(appName, payload);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SET_FOCUS_TIMER,
      (_e, state: Partial<FocusTimerState>) => this.updateFocusTimer(state)
    );

    ipcMain.handle(IPC_CHANNELS.SHELL_GET_FOCUS_TIMER, () => ({
      ...this.focusTimer,
    }));

    ipcMain.handle(
      IPC_CHANNELS.SHELL_SET_AMBIENT_SOUND,
      async (_e, state: Partial<AmbientSoundState>) => {
        const next = await this.applySettingsUpdate({ ambientSound: state });
        return next.ambientSound;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SHELL_GET_AMBIENT_SOUND,
      () => this.store.getSettings().ambientSound
    );

    ipcMain.handle(IPC_CHANNELS.SHELL_RESTORE_STOCK_WINDOWS, () =>
      this.restoreStockWindows()
    );

    ipcMain.handle(IPC_CHANNELS.SHELL_QUIT, () => this.gracefulQuit());

    // ------------------------------------------------------------------------
    // windows (10 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(
      IPC_CHANNELS.WINDOWS_LIST,
      async (
        _e,
        options?: { includeThumbnails?: boolean; includeMinimized?: boolean }
      ) => {
        const res = await this.bridge.callSafe('window.list', options);
        if (res?.windows) {
          return this.workspaceManager.syncWindowList(res.windows);
        }
        return this.workspaceManager.getTrackedWindows();
      }
    );

    ipcMain.handle(IPC_CHANNELS.WINDOWS_FOCUS, async (_e, hwnd: string) => {
      const res = await this.bridge.callSafe('window.focus', { hwnd });
      return res?.focused ?? false;
    });

    ipcMain.handle(IPC_CHANNELS.WINDOWS_MINIMIZE, async (_e, hwnd: string) => {
      const res = await this.bridge.callSafe('window.minimize', { hwnd });
      return res?.minimized ?? false;
    });

    ipcMain.handle(IPC_CHANNELS.WINDOWS_MAXIMIZE, async (_e, hwnd: string) => {
      const res = await this.bridge.callSafe('window.maximize', { hwnd });
      return res?.maximized ?? false;
    });

    ipcMain.handle(IPC_CHANNELS.WINDOWS_RESTORE, async (_e, hwnd: string) => {
      const res = await this.bridge.callSafe('window.restore', { hwnd });
      return res?.restored ?? false;
    });

    ipcMain.handle(IPC_CHANNELS.WINDOWS_CLOSE, async (_e, hwnd: string) => {
      const res = await this.bridge.callSafe('window.close', { hwnd });
      return res?.closed ?? false;
    });

    ipcMain.handle(
      IPC_CHANNELS.WINDOWS_TILE,
      (_e, action: TileAction, ratio?: number) =>
        this.workspaceManager.tile(action, ratio)
    );

    ipcMain.handle(
      IPC_CHANNELS.WINDOWS_SPLIT_RESIZE,
      (_e, ratioPct: number) => this.workspaceManager.resizeSplit(ratioPct)
    );

    ipcMain.handle(
      IPC_CHANNELS.WINDOWS_GET_THUMBNAIL,
      async (_e, hwnd: string) => {
        const res = await this.bridge.callSafe('window.getThumbnail', {
          hwnd,
          maxWidth: 320,
          maxHeight: 200,
        });
        return res?.dataUrl ?? null;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.WINDOWS_SET_LAYOUT_MODE,
      (_e, mode: WindowLayoutMode) => {
        this.workspaceManager.setLayoutMode(mode);
      }
    );

    // ------------------------------------------------------------------------
    // media (4 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.MEDIA_GET_STATE, async () => {
      const res = await this.bridge.callSafe('media.getState');
      return res ?? createEmptyMediaState();
    });

    ipcMain.handle(IPC_CHANNELS.MEDIA_PLAY_PAUSE, async () => {
      await this.bridge.callSafe('media.playPause');
    });

    ipcMain.handle(IPC_CHANNELS.MEDIA_NEXT, async () => {
      await this.bridge.callSafe('media.next');
    });

    ipcMain.handle(IPC_CHANNELS.MEDIA_PREV, async () => {
      await this.bridge.callSafe('media.prev');
    });

    // ------------------------------------------------------------------------
    // audio (5 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.AUDIO_GET_STATE, async (): Promise<AudioState> => {
      const res = await this.bridge.callSafe('audio.getState');
      return (
        res ?? {
          masterVolume: 0.75,
          masterMuted: false,
          sessions: [],
        }
      );
    });

    ipcMain.handle(
      IPC_CHANNELS.AUDIO_SET_MASTER_VOLUME,
      async (_e, volume: number) => {
        const clamped = Math.min(1, Math.max(0, volume));
        const res = await this.bridge.callSafe('audio.setMasterVolume', {
          volume: clamped,
        });
        return res?.volume ?? clamped;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.AUDIO_SET_MASTER_MUTE,
      async (_e, muted: boolean) => {
        const res = await this.bridge.callSafe('audio.setMasterMute', {
          muted: Boolean(muted),
        });
        return res?.muted ?? Boolean(muted);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.AUDIO_SET_APP_VOLUME,
      async (_e, pid: number, volume: number) => {
        const clamped = Math.min(1, Math.max(0, volume));
        const res = await this.bridge.callSafe('audio.setAppVolume', {
          pid,
          volume: clamped,
        });
        return res?.volume ?? clamped;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.AUDIO_SET_APP_MUTE,
      async (_e, pid: number, muted: boolean) => {
        const res = await this.bridge.callSafe('audio.setAppMute', {
          pid,
          muted: Boolean(muted),
        });
        return res?.muted ?? Boolean(muted);
      }
    );

    // ------------------------------------------------------------------------
    // clipboard (5 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.CLIPBOARD_LIST, () =>
      this.store.getClipboardItems()
    );

    ipcMain.handle(
      IPC_CHANNELS.CLIPBOARD_COPY_TEXT,
      async (_e, text: string) => {
        try {
          electronClipboard.writeText(text);
        } catch {
          // ignore
        }
        await this.bridge.callSafe('clipboard.setText', { text });
        this.store.addClipboardItem(text);
        this.windowPool.broadcast('clipboard.listChanged', {
          items: this.store.getClipboardItems(),
        });
        return true;
      }
    );

    ipcMain.handle(IPC_CHANNELS.CLIPBOARD_TOGGLE_PIN, (_e, id: string) => {
      const updated = this.store.toggleClipboardPin(id);
      this.windowPool.broadcast('clipboard.listChanged', {
        items: this.store.getClipboardItems(),
      });
      return updated;
    });

    ipcMain.handle(IPC_CHANNELS.CLIPBOARD_REMOVE, (_e, id: string) => {
      const removed = this.store.removeClipboardItem(id);
      if (removed) {
        this.windowPool.broadcast('clipboard.listChanged', {
          items: this.store.getClipboardItems(),
        });
      }
      return removed;
    });

    ipcMain.handle(IPC_CHANNELS.CLIPBOARD_CLEAR_UNPINNED, () => {
      this.store.clearUnpinnedClipboard();
      this.windowPool.broadcast('clipboard.listChanged', {
        items: this.store.getClipboardItems(),
      });
    });

    // ------------------------------------------------------------------------
    // pocket (6 channels: 5 invoke + 1 send)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.POCKET_LIST, () => this.store.getPocketItems());

    ipcMain.handle(IPC_CHANNELS.POCKET_ADD_FILES, (_e, paths: string[]) => {
      const added = this.store.addPocketFiles(paths);
      this.windowPool.broadcast('pocket.changed', {
        items: this.store.getPocketItems(),
      });
      return added;
    });

    ipcMain.handle(
      IPC_CHANNELS.POCKET_ADD_SNIPPET,
      (_e, name: string, content: string, kind?: PocketItemKind) => {
        const added = this.store.addPocketSnippet(name, content, kind);
        this.windowPool.broadcast('pocket.changed', {
          items: this.store.getPocketItems(),
        });
        return added;
      }
    );

    ipcMain.handle(IPC_CHANNELS.POCKET_REMOVE, (_e, id: string) => {
      const removed = this.store.removePocketItem(id);
      if (removed) {
        this.windowPool.broadcast('pocket.changed', {
          items: this.store.getPocketItems(),
        });
      }
      return removed;
    });

    ipcMain.handle(IPC_CHANNELS.POCKET_CLEAR, () => {
      this.store.clearPocket();
      this.windowPool.broadcast('pocket.changed', { items: [] });
    });

    ipcMain.on(IPC_CHANNELS.POCKET_START_DRAG, (event, id: string) => {
      const item = this.store.getPocketItemById(id);
      if (!item) return;

      if (item.path && fs.existsSync(item.path)) {
        this.fsService.startNativeDrag(event.sender, item.path);
        return;
      }

      if (typeof item.content === 'string') {
        try {
          const dragDir = path.join(this.store.baseDir, 'pocket-drag');
          fs.mkdirSync(dragDir, { recursive: true });
          const safeBase = (item.name || 'snippet')
            .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
            .slice(0, 64);
          const tempFile = path.join(
            dragDir,
            safeBase.endsWith('.txt') ? safeBase : `${safeBase}.txt`
          );
          fs.writeFileSync(tempFile, item.content, 'utf8');
          this.fsService.startNativeDrag(event.sender, tempFile);
        } catch {
          // ignore
        }
      }
    });

    // ------------------------------------------------------------------------
    // fs (15 channels: 14 invoke + 1 send)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.FS_GET_LOCATIONS, () =>
      this.fsService.getLocations()
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_LIST_DIR,
      (_e, dirPath: string, options?: { showHidden?: boolean }) =>
        this.fsService.listDir(dirPath, options)
    );

    ipcMain.handle(IPC_CHANNELS.FS_STAT, (_e, targetPath: string) =>
      this.fsService.stat(targetPath)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_READ_TEXT,
      (_e, filePath: string, maxBytes?: number) =>
        this.fsService.readText(filePath, maxBytes)
    );

    ipcMain.handle(IPC_CHANNELS.FS_OPEN_PATH, (_e, targetPath: string) =>
      this.fsService.openPath(targetPath)
    );

    ipcMain.handle(IPC_CHANNELS.FS_OPEN_IN_CODE, (_e, targetPath: string) =>
      this.fsService.openInVSCode(targetPath)
    );

    ipcMain.handle(IPC_CHANNELS.FS_OPEN_IN_TERMINAL, (_e, dirPath: string) =>
      this.fsService.openInTerminal(dirPath)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_RENAME,
      (_e, oldPath: string, newName: string) =>
        this.fsService.rename(oldPath, newName)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_CREATE_FOLDER,
      (_e, parentDir: string, name: string) =>
        this.fsService.createFolder(parentDir, name)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_COPY,
      (_e, paths: string[], destDir: string) =>
        this.fsService.copy(paths, destDir)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_MOVE,
      (_e, paths: string[], destDir: string) =>
        this.fsService.move(paths, destDir)
    );

    ipcMain.handle(IPC_CHANNELS.FS_TRASH, (_e, paths: string[]) =>
      this.fsService.deleteToTrash(paths)
    );

    ipcMain.handle(
      IPC_CHANNELS.FS_REVEAL_IN_EXPLORER,
      (_e, targetPath: string) => {
        this.fsService.revealInExplorer(targetPath);
      }
    );

    ipcMain.on(IPC_CHANNELS.FS_START_NATIVE_DRAG, (event, filePath: string) => {
      this.fsService.startNativeDrag(event.sender, filePath);
    });

    ipcMain.handle(
      IPC_CHANNELS.FS_LIST_RECENT_WATCHED,
      async (_e, folder?: WatchedFolderKind, limit?: number) => {
        const res = await this.bridge.callSafe('watchers.listRecent', {
          folder,
          limit,
        });
        if (res?.files && res.files.length > 0) {
          return res.files;
        }
        return this.fsService.listRecentWatched(folder, limit);
      }
    );

    // ------------------------------------------------------------------------
    // notes (6 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.NOTES_LIST, () => this.store.listNotes());

    ipcMain.handle(IPC_CHANNELS.NOTES_GET_SCRATCHPAD, () =>
      this.store.getScratchpad()
    );

    ipcMain.handle(
      IPC_CHANNELS.NOTES_SAVE_SCRATCHPAD,
      (_e, content: string) => {
        const pad = this.store.saveScratchpad(content);
        this.windowPool.broadcast('notes.changed', {
          notes: this.store.listNotes(),
        });
        return pad;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.NOTES_CREATE,
      (_e, title?: string, content?: string) => {
        const note = this.store.createNote(title, content);
        this.windowPool.broadcast('notes.changed', {
          notes: this.store.listNotes(),
        });
        return note;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.NOTES_UPDATE,
      (
        _e,
        id: string,
        patch: Partial<Pick<NoteDoc, 'title' | 'content' | 'pinned'>>
      ) => {
        const updated = this.store.updateNote(id, patch);
        if (updated) {
          this.windowPool.broadcast('notes.changed', {
            notes: this.store.listNotes(),
          });
        }
        return updated;
      }
    );

    ipcMain.handle(IPC_CHANNELS.NOTES_REMOVE, (_e, id: string) => {
      const removed = this.store.removeNote(id);
      if (removed) {
        this.windowPool.broadcast('notes.changed', {
          notes: this.store.listNotes(),
        });
      }
      return removed;
    });

    // ------------------------------------------------------------------------
    // weather (1 channel)
    // ------------------------------------------------------------------------
    ipcMain.handle(
      IPC_CHANNELS.WEATHER_GET_CURRENT,
      (_e, forceRefresh?: boolean) => this.refreshWeather(Boolean(forceRefresh))
    );

    // ------------------------------------------------------------------------
    // system (10 channels)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_TELEMETRY, async () => {
      const res = await this.bridge.callSafe('system.getTelemetry');
      return res ?? createFallbackTelemetry();
    });

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_LIST_PROCESSES,
      async (_e, limit?: number) => {
        const res = await this.bridge.callSafe('system.listProcesses', { limit });
        return res?.processes ?? [];
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_KILL_PROCESS,
      async (_e, pid: number) => {
        const res = await this.bridge.callSafe('system.killProcess', { pid });
        return res?.killed ?? false;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_LIST_INSTALLED_APPS,
      async (_e, refresh?: boolean) => {
        if (!refresh && this.cachedApps.length > BUILTIN_OOS_APPS.length) {
          return this.cachedApps;
        }
        const res = await this.bridge.callSafe(
          'apps.listInstalled',
          { refresh },
          10_000
        );
        const external = res?.apps ?? [];
        const merged: InstalledApp[] = [...BUILTIN_OOS_APPS];
        const seen = new Set(merged.map((a) => a.id));
        for (const appItem of external) {
          if (!seen.has(appItem.id)) {
            seen.add(appItem.id);
            merged.push(appItem);
          }
        }
        this.cachedApps = merged;
        return merged;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_LAUNCH_APP,
      async (_e, targetPath: string, args?: string, workingDir?: string) => {
        if (targetPath.startsWith('oos://')) {
          const view = targetPath.slice('oos://'.length) as NativeAppViewName;
          this.windowPool.openNativeApp(view);
          return true;
        }
        const res = await this.bridge.callSafe('apps.launch', {
          targetPath,
          arguments: args,
          workingDir,
        });
        if (res?.launched) return true;
        return this.fsService.openPath(targetPath);
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_EXTRACT_ICON,
      async (_e, targetPath: string) => {
        const res = await this.bridge.callSafe('icons.extract', {
          targetPath,
          size: 256,
        });
        return res?.iconPath ?? null;
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_RUN_OCR_CAPTURE,
      async (): Promise<OcrResult> => {
        const res = await this.bridge.callSafe(
          'ocr.captureRegion',
          { copyToClipboard: true },
          60_000
        );
        if (res) {
          if (res.text && !res.cancelled) {
            this.store.addClipboardItem({
              text: res.text,
              kind: 'ocr',
            });
            this.windowPool.broadcast('clipboard.listChanged', {
              items: this.store.getClipboardItems(),
            });
          }
          return res;
        }
        return {
          text: '',
          lines: [],
          copiedToClipboard: false,
          cancelled: true,
        };
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_PICK_COLOR,
      async (): Promise<ColorPickResult> => {
        const res = await this.bridge.callSafe(
          'color.pick',
          { copyToClipboard: true },
          60_000
        );
        if (res) {
          if (res.hex && !res.cancelled) {
            this.store.addClipboardItem({
              text: res.hex,
              kind: 'color',
            });
            this.windowPool.broadcast('clipboard.listChanged', {
              items: this.store.getClipboardItems(),
            });
          }
          return res;
        }
        return {
          hex: '#000000',
          rgb: { r: 0, g: 0, b: 0 },
          copiedToClipboard: false,
          cancelled: true,
        };
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_GET_WALLPAPER_LUMINANCE,
      async (): Promise<WallpaperLuminance> => {
        const res = await this.bridge.callSafe('wallpaper.getLuminance');
        if (res) return res;
        const presetId = this.store.getSettings().wallpaperPresetId;
        const preset =
          WALLPAPER_PRESETS.find((p) => p.id === presetId) ?? WALLPAPER_PRESETS[0];
        return {
          wallpaperPath: '',
          topLuminance: preset.luminance,
          bottomLuminance: preset.luminance,
          overallLuminance: preset.luminance,
          recommendedGlassAlpha: 0.6,
        };
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.SYSTEM_GET_FULLSCREEN_STATE,
      async (): Promise<FullscreenState> => {
        const res = await this.bridge.callSafe('system.getFullscreenState');
        if (res) {
          this.lastFullscreenState = res;
          return res;
        }
        return this.lastFullscreenState;
      }
    );

    // ------------------------------------------------------------------------
    // appWindow (6 channels — operates on sender's own BrowserWindow)
    // ------------------------------------------------------------------------
    ipcMain.handle(IPC_CHANNELS.APP_WINDOW_MINIMIZE, (event) => {
      const win = this.getSenderWindow(event);
      if (win && !win.isDestroyed()) {
        win.minimize();
      }
    });

    ipcMain.handle(IPC_CHANNELS.APP_WINDOW_TOGGLE_MAXIMIZE, (event) => {
      const win = this.getSenderWindow(event);
      if (win && !win.isDestroyed()) {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
      }
    });

    ipcMain.handle(IPC_CHANNELS.APP_WINDOW_CLOSE, (event) => {
      const win = this.getSenderWindow(event);
      if (win && !win.isDestroyed()) {
        win.close();
      }
    });

    ipcMain.handle(
      IPC_CHANNELS.APP_WINDOW_SET_DRAG_SAFE,
      async (event, dragging: boolean) => {
        const win = this.getSenderWindow(event);
        if (!win) return;
        const hwnd = getWindowHwndHex(win);
        if (!hwnd) return;
        await this.bridge.callSafe('window.setAcrylicDragSafe', {
          hwnd,
          enabled: Boolean(dragging),
        });
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.APP_WINDOW_SET_IGNORE_MOUSE,
      (event, ignore: boolean, forward = true) => {
        const win = this.getSenderWindow(event);
        if (win && !win.isDestroyed()) {
          win.setIgnoreMouseEvents(Boolean(ignore), { forward: Boolean(forward) });
        }
      }
    );

    ipcMain.handle(
      IPC_CHANNELS.APP_WINDOW_SET_BOUNDS,
      (event, rect: Partial<Rect>) => {
        const win = this.getSenderWindow(event);
        if (!win || win.isDestroyed()) return;
        const current = win.getBounds();
        win.setBounds(
          {
            x: rect.x !== undefined ? Math.round(rect.x) : current.x,
            y: rect.y !== undefined ? Math.round(rect.y) : current.y,
            width:
              rect.w !== undefined ? Math.max(1, Math.round(rect.w)) : current.width,
            height:
              rect.h !== undefined ? Math.max(1, Math.round(rect.h)) : current.height,
          },
          false
        );
      }
    );
  }
}

// ============================================================================
// Bootstrap with Single-Instance Lock
// ============================================================================

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let oosApp: OosMainApp | null = null;

  app.on('second-instance', () => {
    oosApp?.focusOnSecondInstance();
  });

  app.on('window-all-closed', () => {
    // Keep O-OS shell alive in tray while pre-warmed overlays exist; exit only on explicit quit
  });

  void app.whenReady().then(() => {
    oosApp = new OosMainApp();
    oosApp.start();
  });
}
