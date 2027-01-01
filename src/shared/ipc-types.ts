import type { OosSettings } from './settings-schema';

// ============================================================================
// Shared Geometry & Core Domain Models
// ============================================================================

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type ShellViewName =
  | 'menubar'
  | 'wing-handle'
  | 'wing-panel'
  | 'dock'
  | 'split-seam'
  | 'control-center'
  | 'spotlight'
  | 'alt-tab'
  | 'launchpad'
  | 'finder'
  | 'quick-look'
  | 'activity-settings'
  | 'notes'
  | 'calculator';

export type OverlayViewName =
  | 'spotlight'
  | 'alt-tab'
  | 'launchpad'
  | 'control-center'
  | 'wing-panel';

export type NativeAppViewName =
  | 'finder'
  | 'quick-look'
  | 'activity-settings'
  | 'notes'
  | 'calculator';

export type WindowLayoutMode =
  | 'desktop'
  | 'split'
  | 'maximized'
  | 'minimized'
  | 'fullscreen';

export type WorkspaceId = 'work' | 'study' | 'chill';

export interface WorkspaceInfo {
  id: WorkspaceId;
  index: 1 | 2 | 3;
  name: string;
  hwnds: string[];
  splitLeftHwnd: string | null;
  splitRightHwnd: string | null;
  splitRatio: number;
  layoutMode: WindowLayoutMode;
}

export interface WindowInfo {
  hwnd: string;
  title: string;
  exe: string;
  exePath?: string;
  pid: number;
  className?: string;
  isMinimized: boolean;
  isMaximized: boolean;
  isFullscreen: boolean;
  isVisible: boolean;
  isForeground?: boolean;
  rect: Rect;
  iconPath?: string;
  thumbnailDataUrl?: string;
  workspaceId?: WorkspaceId;
}

export type MediaPlaybackStatus =
  | 'Playing'
  | 'Paused'
  | 'Stopped'
  | 'Closed'
  | 'Changing'
  | 'Opened'
  | 'Unknown';

export interface MediaState {
  available: boolean;
  title: string;
  artist: string;
  albumTitle: string;
  sourceApp: string;
  playbackStatus: MediaPlaybackStatus;
  thumbnailDataUrl: string | null;
  dominantRgb: RgbColor | null;
  positionSec?: number;
  durationSec?: number;
  updatedAt: number;
}

export interface AudioAppSession {
  pid: number;
  processName: string;
  displayName: string;
  volume: number;
  muted: boolean;
  peak?: number;
  iconPath?: string;
}

export interface AudioState {
  masterVolume: number;
  masterMuted: boolean;
  deviceName?: string;
  sessions: AudioAppSession[];
}

export type ClipboardItemKind = 'text' | 'link' | 'code' | 'image' | 'ocr' | 'color';

export interface ClipboardItem {
  id: string;
  kind: ClipboardItemKind;
  text: string;
  preview?: string;
  imagePath?: string;
  pinned: boolean;
  createdAt: number;
}

export type PocketItemKind = 'file' | 'folder' | 'image' | 'link' | 'text' | 'snippet';

export interface PocketItem {
  id: string;
  name: string;
  kind: PocketItemKind;
  path?: string;
  content?: string;
  sizeBytes?: number;
  mimeType?: string;
  previewDataUrl?: string;
  createdAt: number;
}

export type FsEntryKind = 'file' | 'directory' | 'symlink';

export interface FsEntry {
  name: string;
  path: string;
  kind: FsEntryKind;
  extension: string;
  sizeBytes: number;
  modifiedAt: number;
  createdAt: number;
  isHidden: boolean;
  iconPath?: string;
}

export type FsSpecialFolder =
  | 'desktop'
  | 'documents'
  | 'downloads'
  | 'pictures'
  | 'screenshots'
  | 'music'
  | 'videos'
  | 'home'
  | 'drives';

export interface FsQuickLocation {
  id: FsSpecialFolder | string;
  name: string;
  path: string;
}

export interface NoteDoc {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  isScratchpad?: boolean;
  updatedAt: number;
  createdAt: number;
}

export interface WeatherData {
  temperatureC: number;
  apparentTemperatureC: number;
  weatherCode: number;
  condition: string;
  isDay: boolean;
  humidityPct: number;
  windKph: number;
  locationName: string;
  latitude: number;
  longitude: number;
  updatedAt: number;
}

export interface SystemTelemetry {
  cpuPct: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramPct: number;
  diskPct: number;
  netDownBytesPerSec: number;
  netUpBytesPerSec: number;
  uptimeSec: number;
  timestamp: number;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  title?: string;
  exePath?: string;
  cpuPct: number;
  memoryMb: number;
  threads?: number;
  responding?: boolean;
}

export interface InstalledApp {
  id: string;
  name: string;
  targetPath: string;
  shortcutPath?: string;
  arguments?: string;
  workingDir?: string;
  iconPath?: string;
  category?: string;
  isNativeOos?: boolean;
  oosView?: NativeAppViewName;
}

export type HardwareHudKey =
  | 'volume_up'
  | 'volume_down'
  | 'volume_mute'
  | 'media_play_pause'
  | 'media_next'
  | 'media_prev';

export interface HardwareHudEvent {
  key: HardwareHudKey;
  volume?: number;
  muted?: boolean;
  trackTitle?: string;
  trackArtist?: string;
  playbackStatus?: MediaPlaybackStatus;
  timestamp: number;
}

export interface WallpaperLuminance {
  wallpaperPath: string;
  topLuminance: number;
  bottomLuminance: number;
  overallLuminance: number;
  recommendedGlassAlpha: number;
}

export type WatchedFolderKind = 'downloads' | 'screenshots' | 'desktop';

export interface WatchedFileEvent {
  folder: WatchedFolderKind;
  changeType: 'created' | 'changed' | 'deleted' | 'renamed';
  path: string;
  oldPath?: string;
  name: string;
  sizeBytes?: number;
  timestamp: number;
}

export interface OcrResult {
  text: string;
  lines: string[];
  language?: string;
  copiedToClipboard: boolean;
  cancelled?: boolean;
}

export interface ColorPickResult {
  hex: string;
  rgb: RgbColor;
  copiedToClipboard: boolean;
  cancelled?: boolean;
}

export interface FocusTimerState {
  active: boolean;
  paused: boolean;
  durationSec: number;
  remainingSec: number;
  label?: string;
}

export type AmbientSoundPreset = 'rain' | 'brown-noise' | 'warm-pad';

export interface AmbientSoundState {
  enabled: boolean;
  preset: AmbientSoundPreset;
  volume: number;
}

export type ShortcutAction =
  | 'spotlight'
  | 'alt_tab'
  | 'alt_tab_reverse'
  | 'launchpad'
  | 'finder'
  | 'clipboard_wing'
  | 'activity_monitor'
  | 'tile_left'
  | 'tile_right'
  | 'maximize'
  | 'minimize'
  | 'workspace_1'
  | 'workspace_2'
  | 'workspace_3'
  | 'emergency_restore';

export interface ShortcutTriggerEvent {
  action: ShortcutAction;
  timestamp: number;
}

export interface HookConfig {
  interceptAltTab: boolean;
  interceptSoloWin: boolean;
  interceptWinE: boolean;
  interceptWinV: boolean;
  interceptWinArrows: boolean;
  interceptCtrlShiftEsc: boolean;
  interceptAltSpace: boolean;
  interceptAltWorkspaces: boolean;
}

export interface FullscreenState {
  isFullscreen: boolean;
  hwnd?: string;
  exe?: string;
}

// ============================================================================
// NDJSON Bridge Protocol (Electron Main <-> o-os-bridge.exe)
// ============================================================================

export type AcrylicAccentState = 'acrylic' | 'blur' | 'transparent' | 'disabled';

export interface BridgeCommandMap {
  // Lifecycle / Health
  'system.ping': {
    params: undefined | Record<string, never>;
    result: { pong: true; version: string; pid: number };
  };

  // Section A: Hardware Acrylic, Dark Titlebars, Wallpaper Luminance
  'acrylic.apply': {
    params: {
      hwnd: string;
      tintColor?: string;
      accentState?: AcrylicAccentState;
    };
    result: { applied: boolean };
  };
  'window.setDarkTitlebar': {
    params: { hwnd: string; enabled: boolean };
    result: { applied: boolean };
  };
  'window.setAcrylicDragSafe': {
    params: { hwnd: string; enabled: boolean };
    result: { applied: boolean };
  };
  'wallpaper.getLuminance': {
    params: undefined | Record<string, never>;
    result: WallpaperLuminance;
  };

  // Section B: Window Tracking, Atomic Tiling, Workspaces, Safe Taskbar & WorkArea
  'window.list': {
    params: undefined | { includeThumbnails?: boolean; includeMinimized?: boolean };
    result: { windows: WindowInfo[] };
  };
  'window.focus': {
    params: { hwnd: string };
    result: { focused: boolean };
  };
  'window.minimize': {
    params: { hwnd: string };
    result: { minimized: boolean };
  };
  'window.maximize': {
    params: { hwnd: string };
    result: { maximized: boolean };
  };
  'window.restore': {
    params: { hwnd: string };
    result: { restored: boolean };
  };
  'window.close': {
    params: { hwnd: string };
    result: { closed: boolean };
  };
  'window.setRect': {
    params: { hwnd: string; rect: Rect; activate?: boolean };
    result: { moved: boolean };
  };
  'window.splitResize': {
    params: {
      leftHwnd: string;
      leftRect: Rect;
      rightHwnd: string;
      rightRect: Rect;
    };
    result: { resized: boolean };
  };
  'window.setBatchVisibility': {
    params: { showHwnds: string[]; hideHwnds: string[] };
    result: { shown: number; hidden: number };
  };
  'window.getThumbnail': {
    params: { hwnd: string; maxWidth?: number; maxHeight?: number };
    result: { hwnd: string; dataUrl: string | null };
  };
  'window.setOpacity': {
    params: { hwnd: string; opacity: number };
    result: { applied: boolean };
  };
  'taskbar.setVisible': {
    params: { visible: boolean };
    result: { visible: boolean };
  };
  'workarea.reserve': {
    params: { top: number; bottom?: number; left?: number; right?: number };
    result: { applied: boolean; workArea: Rect; originalWorkArea: Rect };
  };
  'workarea.restore': {
    params: undefined | Record<string, never>;
    result: { restored: boolean; workArea: Rect };
  };
  'system.restoreAll': {
    params: undefined | Record<string, never>;
    result: { restored: boolean };
  };

  // Section C: WinRT SMTC Media
  'media.getState': {
    params: undefined | Record<string, never>;
    result: MediaState;
  };
  'media.playPause': {
    params: undefined | Record<string, never>;
    result: { ok: boolean };
  };
  'media.next': {
    params: undefined | Record<string, never>;
    result: { ok: boolean };
  };
  'media.prev': {
    params: undefined | Record<string, never>;
    result: { ok: boolean };
  };

  // Section D: Windows Core Audio Master & Per-App Volume Mixer
  'audio.getState': {
    params: undefined | Record<string, never>;
    result: AudioState;
  };
  'audio.setMasterVolume': {
    params: { volume: number };
    result: { volume: number };
  };
  'audio.setMasterMute': {
    params: { muted: boolean };
    result: { muted: boolean };
  };
  'audio.setAppVolume': {
    params: { pid: number; volume: number };
    result: { pid: number; volume: number };
  };
  'audio.setAppMute': {
    params: { pid: number; muted: boolean };
    result: { pid: number; muted: boolean };
  };

  // Section E: Global Keyboard & Hardware Hooks
  'hooks.configure': {
    params: Partial<HookConfig>;
    result: { config: HookConfig };
  };
  'hooks.getConfig': {
    params: undefined | Record<string, never>;
    result: { config: HookConfig };
  };

  // Section F: Watchers, Icons, OCR, Color Picker, Fullscreen, Telemetry, Processes, Apps
  'clipboard.getCurrent': {
    params: undefined | Record<string, never>;
    result: { item: ClipboardItem | null };
  };
  'clipboard.setText': {
    params: { text: string };
    result: { copied: boolean };
  };
  'watchers.listRecent': {
    params: undefined | { folder?: WatchedFolderKind; limit?: number };
    result: { files: FsEntry[] };
  };
  'icons.extract': {
    params: { targetPath: string; size?: 48 | 256 };
    result: { iconPath: string | null };
  };
  'ocr.captureRegion': {
    params: undefined | { copyToClipboard?: boolean };
    result: OcrResult;
  };
  'color.pick': {
    params: undefined | { copyToClipboard?: boolean };
    result: ColorPickResult;
  };
  'system.getFullscreenState': {
    params: undefined | Record<string, never>;
    result: FullscreenState;
  };
  'system.getTelemetry': {
    params: undefined | Record<string, never>;
    result: SystemTelemetry;
  };
  'system.listProcesses': {
    params: undefined | { limit?: number };
    result: { processes: ProcessInfo[] };
  };
  'system.killProcess': {
    params: { pid: number };
    result: { killed: boolean };
  };
  'apps.listInstalled': {
    params: undefined | { refresh?: boolean };
    result: { apps: InstalledApp[] };
  };
  'apps.launch': {
    params: { targetPath: string; arguments?: string; workingDir?: string };
    result: { launched: boolean; pid?: number };
  };
}

export type BridgeCommandName = keyof BridgeCommandMap;

export interface BridgeRequest<K extends BridgeCommandName = BridgeCommandName> {
  id: number;
  cmd: K;
  params?: BridgeCommandMap[K]['params'];
}

export interface BridgeSuccessResponse<T = unknown> {
  id: number;
  ok: true;
  result: T;
}

export interface BridgeErrorResponse {
  id: number;
  ok: false;
  error: string;
  code?: string;
}

export type BridgeResponse<T = unknown> =
  | BridgeSuccessResponse<T>
  | BridgeErrorResponse;

export interface BridgeEventMap {
  'bridge.ready': { version: string; pid: number; workArea: Rect };
  'wallpaper.luminance': WallpaperLuminance;
  'window.foreground': WindowInfo;
  'window.listChanged': { windows: WindowInfo[] };
  'window.locationChanged': {
    hwnd: string;
    rect: Rect;
    isMaximized: boolean;
    isMinimized: boolean;
  };
  'window.minimized': { hwnd: string; isMinimized: boolean };
  'media.changed': MediaState;
  'audio.volumeChanged': AudioState;
  'hud.hardwareKey': HardwareHudEvent;
  'shortcut.triggered': ShortcutTriggerEvent;
  'clipboard.changed': ClipboardItem;
  'watcher.fileEvent': WatchedFileEvent;
  'system.fullscreenChanged': FullscreenState;
  'system.telemetry': SystemTelemetry;
  'system.emergencyRestore': { reason: string; timestamp: number };
}

export type BridgeEventName = keyof BridgeEventMap;

export interface BridgeEvent<K extends BridgeEventName = BridgeEventName> {
  event: K;
  data: BridgeEventMap[K];
}

export type BridgeIncomingMessage = BridgeResponse | BridgeEvent;

export function isBridgeResponse(value: unknown): value is BridgeResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'number' || typeof record.ok !== 'boolean') return false;
  if (record.ok === true) return 'result' in record;
  return typeof record.error === 'string';
}

export function isBridgeEvent(value: unknown): value is BridgeEvent {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.event === 'string' &&
    !('id' in record) &&
    'data' in record
  );
}

export function serializeBridgeRequest<K extends BridgeCommandName>(
  id: number,
  cmd: K,
  params?: BridgeCommandMap[K]['params']
): string {
  const payload: BridgeRequest<K> =
    params === undefined ? { id, cmd } : { id, cmd, params };
  return `${JSON.stringify(payload)}\n`;
}

export function parseBridgeLine(line: string): BridgeIncomingMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isBridgeResponse(parsed) || isBridgeEvent(parsed)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

// ============================================================================
// Renderer Event Bus (Bridge Push Events + Main Orchestrator Events)
// ============================================================================

export interface OosEventMap extends BridgeEventMap {
  'settings.changed': OosSettings;
  'workspaces.changed': {
    activeWorkspaceId: WorkspaceId;
    workspaces: WorkspaceInfo[];
  };
  'layout.changed': {
    mode: WindowLayoutMode;
    splitRatio: number;
    leftHwnd: string | null;
    rightHwnd: string | null;
  };
  'pocket.changed': { items: PocketItem[] };
  'clipboard.listChanged': { items: ClipboardItem[] };
  'notes.changed': { notes: NoteDoc[] };
  'focusTimer.changed': FocusTimerState;
  'ambientSound.changed': AmbientSoundState;
  'overlay.visibilityChanged': { view: OverlayViewName; visible: boolean };
  'wing.pinChanged': { pinned: boolean };
  'quickLook.openFile': { filePath: string };
  'weather.updated': WeatherData;
}

export type OosEventName = keyof OosEventMap;

// ============================================================================
// Electron IPC Channel Constants (Single Source of Truth: Preload <-> Main)
// ============================================================================

export const IPC_CHANNELS = {
  // Event broadcast channel (Main -> Renderer)
  EVENT_PUSH: 'oos:event',

  // shell
  SHELL_GET_SETTINGS: 'oos:shell:getSettings',
  SHELL_UPDATE_SETTINGS: 'oos:shell:updateSettings',
  SHELL_GET_WORKSPACES: 'oos:shell:getWorkspaces',
  SHELL_SWITCH_WORKSPACE: 'oos:shell:switchWorkspace',
  SHELL_OPEN_OVERLAY: 'oos:shell:openOverlay',
  SHELL_CLOSE_OVERLAY: 'oos:shell:closeOverlay',
  SHELL_TOGGLE_OVERLAY: 'oos:shell:toggleOverlay',
  SHELL_SET_WING_PINNED: 'oos:shell:setWingPinned',
  SHELL_SET_ISLAND_EXPANDED: 'oos:shell:setIslandExpanded',
  SHELL_SET_DOCK_HOVERED: 'oos:shell:setDockHovered',
  SHELL_OPEN_NATIVE_APP: 'oos:shell:openNativeApp',
  SHELL_SET_FOCUS_TIMER: 'oos:shell:setFocusTimer',
  SHELL_GET_FOCUS_TIMER: 'oos:shell:getFocusTimer',
  SHELL_SET_AMBIENT_SOUND: 'oos:shell:setAmbientSound',
  SHELL_GET_AMBIENT_SOUND: 'oos:shell:getAmbientSound',
  SHELL_RESTORE_STOCK_WINDOWS: 'oos:shell:restoreStockWindows',
  SHELL_QUIT: 'oos:shell:quit',

  // windows
  WINDOWS_LIST: 'oos:windows:list',
  WINDOWS_FOCUS: 'oos:windows:focus',
  WINDOWS_MINIMIZE: 'oos:windows:minimize',
  WINDOWS_MAXIMIZE: 'oos:windows:maximize',
  WINDOWS_RESTORE: 'oos:windows:restore',
  WINDOWS_CLOSE: 'oos:windows:close',
  WINDOWS_TILE: 'oos:windows:tile',
  WINDOWS_SPLIT_RESIZE: 'oos:windows:splitResize',
  WINDOWS_GET_THUMBNAIL: 'oos:windows:getThumbnail',
  WINDOWS_SET_LAYOUT_MODE: 'oos:windows:setLayoutMode',

  // media
  MEDIA_GET_STATE: 'oos:media:getState',
  MEDIA_PLAY_PAUSE: 'oos:media:playPause',
  MEDIA_NEXT: 'oos:media:next',
  MEDIA_PREV: 'oos:media:prev',

  // audio
  AUDIO_GET_STATE: 'oos:audio:getState',
  AUDIO_SET_MASTER_VOLUME: 'oos:audio:setMasterVolume',
  AUDIO_SET_MASTER_MUTE: 'oos:audio:setMasterMute',
  AUDIO_SET_APP_VOLUME: 'oos:audio:setAppVolume',
  AUDIO_SET_APP_MUTE: 'oos:audio:setAppMute',

  // clipboard
  CLIPBOARD_LIST: 'oos:clipboard:list',
  CLIPBOARD_COPY_TEXT: 'oos:clipboard:copyText',
  CLIPBOARD_TOGGLE_PIN: 'oos:clipboard:togglePin',
  CLIPBOARD_REMOVE: 'oos:clipboard:remove',
  CLIPBOARD_CLEAR_UNPINNED: 'oos:clipboard:clearUnpinned',

  // pocket
  POCKET_LIST: 'oos:pocket:list',
  POCKET_ADD_FILES: 'oos:pocket:addFiles',
  POCKET_ADD_SNIPPET: 'oos:pocket:addSnippet',
  POCKET_REMOVE: 'oos:pocket:remove',
  POCKET_CLEAR: 'oos:pocket:clear',
  POCKET_START_DRAG: 'oos:pocket:startDrag',

  // fs
  FS_GET_LOCATIONS: 'oos:fs:getLocations',
  FS_LIST_DIR: 'oos:fs:listDir',
  FS_STAT: 'oos:fs:stat',
  FS_READ_TEXT: 'oos:fs:readText',
  FS_OPEN_PATH: 'oos:fs:openPath',
  FS_OPEN_IN_CODE: 'oos:fs:openInCode',
  FS_OPEN_IN_TERMINAL: 'oos:fs:openInTerminal',
  FS_RENAME: 'oos:fs:rename',
  FS_CREATE_FOLDER: 'oos:fs:createFolder',
  FS_COPY: 'oos:fs:copy',
  FS_MOVE: 'oos:fs:move',
  FS_TRASH: 'oos:fs:trash',
  FS_REVEAL_IN_EXPLORER: 'oos:fs:revealInExplorer',
  FS_START_NATIVE_DRAG: 'oos:fs:startNativeDrag',
  FS_LIST_RECENT_WATCHED: 'oos:fs:listRecentWatched',

  // notes
  NOTES_LIST: 'oos:notes:list',
  NOTES_GET_SCRATCHPAD: 'oos:notes:getScratchpad',
  NOTES_SAVE_SCRATCHPAD: 'oos:notes:saveScratchpad',
  NOTES_CREATE: 'oos:notes:create',
  NOTES_UPDATE: 'oos:notes:update',
  NOTES_REMOVE: 'oos:notes:remove',

  // weather
  WEATHER_GET_CURRENT: 'oos:weather:getCurrent',

  // system
  SYSTEM_GET_TELEMETRY: 'oos:system:getTelemetry',
  SYSTEM_LIST_PROCESSES: 'oos:system:listProcesses',
  SYSTEM_KILL_PROCESS: 'oos:system:killProcess',
  SYSTEM_LIST_INSTALLED_APPS: 'oos:system:listInstalledApps',
  SYSTEM_LAUNCH_APP: 'oos:system:launchApp',
  SYSTEM_EXTRACT_ICON: 'oos:system:extractIcon',
  SYSTEM_RUN_OCR_CAPTURE: 'oos:system:runOcrCapture',
  SYSTEM_PICK_COLOR: 'oos:system:pickColor',
  SYSTEM_GET_WALLPAPER_LUMINANCE: 'oos:system:getWallpaperLuminance',
  SYSTEM_GET_FULLSCREEN_STATE: 'oos:system:getFullscreenState',

  // appWindow (controls for the caller's own BrowserWindow)
  APP_WINDOW_MINIMIZE: 'oos:appWindow:minimize',
  APP_WINDOW_TOGGLE_MAXIMIZE: 'oos:appWindow:toggleMaximize',
  APP_WINDOW_CLOSE: 'oos:appWindow:close',
  APP_WINDOW_SET_DRAG_SAFE: 'oos:appWindow:setDragSafe',
  APP_WINDOW_SET_IGNORE_MOUSE: 'oos:appWindow:setIgnoreMouse',
  APP_WINDOW_SET_BOUNDS: 'oos:appWindow:setBounds',
} as const;

export type IpcChannelName = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

// ============================================================================
// Renderer window.oos API Contract
// ============================================================================

export type TileAction = '50/50' | '68/32' | 'swap' | 'max' | 'min' | 'desktop';

export interface OosApi {
  shell: {
    getSettings: () => Promise<OosSettings>;
    updateSettings: (patch: Partial<OosSettings>) => Promise<OosSettings>;
    getWorkspaces: () => Promise<{
      activeWorkspaceId: WorkspaceId;
      workspaces: WorkspaceInfo[];
    }>;
    switchWorkspace: (id: WorkspaceId) => Promise<WorkspaceInfo>;
    openOverlay: (view: OverlayViewName) => Promise<void>;
    closeOverlay: (view: OverlayViewName) => Promise<void>;
    toggleOverlay: (view: OverlayViewName) => Promise<boolean>;
    setWingPinned: (pinned: boolean) => Promise<boolean>;
    setIslandExpanded: (expanded: boolean, height?: number, width?: number) => Promise<void>;
    setDockHovered: (hovered: boolean, expanded?: boolean) => Promise<void>;
    openNativeApp: (
      app: NativeAppViewName,
      payload?: Record<string, unknown>
    ) => Promise<void>;
    setFocusTimer: (state: Partial<FocusTimerState>) => Promise<FocusTimerState>;
    getFocusTimer: () => Promise<FocusTimerState>;
    setAmbientSound: (state: Partial<AmbientSoundState>) => Promise<AmbientSoundState>;
    getAmbientSound: () => Promise<AmbientSoundState>;
    restoreStockWindows: () => Promise<{ restored: boolean }>;
    quit: () => Promise<void>;
  };

  windows: {
    list: (options?: {
      includeThumbnails?: boolean;
      includeMinimized?: boolean;
    }) => Promise<WindowInfo[]>;
    focus: (hwnd: string) => Promise<boolean>;
    minimize: (hwnd: string) => Promise<boolean>;
    maximize: (hwnd: string) => Promise<boolean>;
    restore: (hwnd: string) => Promise<boolean>;
    close: (hwnd: string) => Promise<boolean>;
    tile: (action: TileAction, ratio?: number) => Promise<void>;
    splitResize: (ratioPct: number) => Promise<void>;
    getThumbnail: (hwnd: string) => Promise<string | null>;
    setLayoutMode: (mode: WindowLayoutMode) => Promise<void>;
  };

  media: {
    getState: () => Promise<MediaState>;
    playPause: () => Promise<void>;
    next: () => Promise<void>;
    prev: () => Promise<void>;
  };

  audio: {
    getState: () => Promise<AudioState>;
    setMasterVolume: (volume: number) => Promise<number>;
    setMasterMute: (muted: boolean) => Promise<boolean>;
    setAppVolume: (pid: number, volume: number) => Promise<number>;
    setAppMute: (pid: number, muted: boolean) => Promise<boolean>;
  };

  clipboard: {
    list: () => Promise<ClipboardItem[]>;
    copyText: (text: string) => Promise<boolean>;
    togglePin: (id: string) => Promise<ClipboardItem | null>;
    remove: (id: string) => Promise<boolean>;
    clearUnpinned: () => Promise<void>;
  };

  pocket: {
    list: () => Promise<PocketItem[]>;
    addFiles: (paths: string[]) => Promise<PocketItem[]>;
    addSnippet: (
      name: string,
      content: string,
      kind?: PocketItemKind
    ) => Promise<PocketItem>;
    remove: (id: string) => Promise<boolean>;
    clear: () => Promise<void>;
    startDrag: (id: string) => void;
  };

  fs: {
    getLocations: () => Promise<FsQuickLocation[]>;
    listDir: (dirPath: string, options?: { showHidden?: boolean }) => Promise<FsEntry[]>;
    stat: (targetPath: string) => Promise<FsEntry | null>;
    readText: (filePath: string, maxBytes?: number) => Promise<string>;
    openPath: (targetPath: string) => Promise<boolean>;
    openInCode: (targetPath: string) => Promise<boolean>;
    openInTerminal: (dirPath: string) => Promise<boolean>;
    rename: (oldPath: string, newName: string) => Promise<FsEntry>;
    createFolder: (parentDir: string, name: string) => Promise<FsEntry>;
    copy: (paths: string[], destDir: string) => Promise<FsEntry[]>;
    move: (paths: string[], destDir: string) => Promise<FsEntry[]>;
    trash: (paths: string[]) => Promise<boolean>;
    revealInExplorer: (targetPath: string) => Promise<void>;
    startNativeDrag: (filePath: string) => void;
    listRecentWatched: (folder?: WatchedFolderKind, limit?: number) => Promise<FsEntry[]>;
  };

  notes: {
    list: () => Promise<NoteDoc[]>;
    getScratchpad: () => Promise<NoteDoc>;
    saveScratchpad: (content: string) => Promise<NoteDoc>;
    create: (title?: string, content?: string) => Promise<NoteDoc>;
    update: (
      id: string,
      patch: Partial<Pick<NoteDoc, 'title' | 'content' | 'pinned'>>
    ) => Promise<NoteDoc | null>;
    remove: (id: string) => Promise<boolean>;
  };

  weather: {
    getCurrent: (forceRefresh?: boolean) => Promise<WeatherData | null>;
  };

  system: {
    getTelemetry: () => Promise<SystemTelemetry>;
    listProcesses: (limit?: number) => Promise<ProcessInfo[]>;
    killProcess: (pid: number) => Promise<boolean>;
    listInstalledApps: (refresh?: boolean) => Promise<InstalledApp[]>;
    launchApp: (
      targetPath: string,
      args?: string,
      workingDir?: string
    ) => Promise<boolean>;
    extractIcon: (targetPath: string) => Promise<string | null>;
    runOcrCapture: () => Promise<OcrResult>;
    pickColor: () => Promise<ColorPickResult>;
    getWallpaperLuminance: () => Promise<WallpaperLuminance>;
    getFullscreenState: () => Promise<FullscreenState>;
  };

  appWindow: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    setDragSafe: (dragging: boolean) => Promise<void>;
    setIgnoreMouseEvents: (ignore: boolean, forward?: boolean) => Promise<void>;
    setBounds: (rect: Partial<Rect>) => Promise<void>;
  };

  onEvent: <K extends OosEventName>(
    event: K,
    listener: (payload: OosEventMap[K]) => void
  ) => () => void;
}
