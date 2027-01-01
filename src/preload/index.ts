import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  IPC_CHANNELS,
  type AmbientSoundState,
  type FocusTimerState,
  type NativeAppViewName,
  type NoteDoc,
  type OosApi,
  type OosEventMap,
  type OosEventName,
  type OverlayViewName,
  type PocketItemKind,
  type Rect,
  type TileAction,
  type WatchedFolderKind,
  type WindowLayoutMode,
  type WorkspaceId,
} from '../shared/ipc-types';
import type { OosSettings } from '../shared/settings-schema';

interface PushedEventEnvelope<K extends OosEventName = OosEventName> {
  event: K;
  payload: OosEventMap[K];
}

type AnyEventListener = (payload: unknown) => void;

const eventListeners = new Map<OosEventName, Set<AnyEventListener>>();
let ipcEventBound = false;

function dispatchPushedEvent(
  _ipcEvent: IpcRendererEvent,
  envelope: PushedEventEnvelope
): void {
  if (!envelope || typeof envelope.event !== 'string') return;
  const listeners = eventListeners.get(envelope.event);
  if (!listeners || listeners.size === 0) return;
  for (const listener of Array.from(listeners)) {
    try {
      listener(envelope.payload);
    } catch (err) {
      console.error(`[o-os:preload] Listener error for "${envelope.event}":`, err);
    }
  }
}

function ensureIpcEventListener(): void {
  if (ipcEventBound) return;
  ipcEventBound = true;
  ipcRenderer.on(IPC_CHANNELS.EVENT_PUSH, dispatchPushedEvent);
}

const oosApi: OosApi = {
  shell: {
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SHELL_GET_SETTINGS),
    updateSettings: (patch: Partial<OosSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_UPDATE_SETTINGS, patch),
    getWorkspaces: () => ipcRenderer.invoke(IPC_CHANNELS.SHELL_GET_WORKSPACES),
    switchWorkspace: (id: WorkspaceId) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SWITCH_WORKSPACE, id),
    openOverlay: (view: OverlayViewName) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_OVERLAY, view),
    closeOverlay: (view: OverlayViewName) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_CLOSE_OVERLAY, view),
    toggleOverlay: (view: OverlayViewName) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_TOGGLE_OVERLAY, view),
    setWingPinned: (pinned: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SET_WING_PINNED, pinned),
    setIslandExpanded: (expanded: boolean, height?: number, width?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SET_ISLAND_EXPANDED, expanded, height, width),
    setDockHovered: (hovered: boolean, expanded?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SET_DOCK_HOVERED, hovered, expanded),
    openNativeApp: (app: NativeAppViewName, payload?: Record<string, unknown>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_NATIVE_APP, app, payload),
    setFocusTimer: (state: Partial<FocusTimerState>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SET_FOCUS_TIMER, state),
    getFocusTimer: () => ipcRenderer.invoke(IPC_CHANNELS.SHELL_GET_FOCUS_TIMER),
    setAmbientSound: (state: Partial<AmbientSoundState>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_SET_AMBIENT_SOUND, state),
    getAmbientSound: () => ipcRenderer.invoke(IPC_CHANNELS.SHELL_GET_AMBIENT_SOUND),
    restoreStockWindows: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_RESTORE_STOCK_WINDOWS),
    quit: () => ipcRenderer.invoke(IPC_CHANNELS.SHELL_QUIT),
  },

  windows: {
    list: (options?: { includeThumbnails?: boolean; includeMinimized?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_LIST, options),
    focus: (hwnd: string) => ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_FOCUS, hwnd),
    minimize: (hwnd: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_MINIMIZE, hwnd),
    maximize: (hwnd: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_MAXIMIZE, hwnd),
    restore: (hwnd: string) => ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_RESTORE, hwnd),
    close: (hwnd: string) => ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_CLOSE, hwnd),
    tile: (action: TileAction, ratio?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_TILE, action, ratio),
    splitResize: (ratioPct: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_SPLIT_RESIZE, ratioPct),
    getThumbnail: (hwnd: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_GET_THUMBNAIL, hwnd),
    setLayoutMode: (mode: WindowLayoutMode) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOWS_SET_LAYOUT_MODE, mode),
  },

  media: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_GET_STATE),
    playPause: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_PLAY_PAUSE),
    next: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_NEXT),
    prev: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_PREV),
  },

  audio: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.AUDIO_GET_STATE),
    setMasterVolume: (volume: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_MASTER_VOLUME, volume),
    setMasterMute: (muted: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_MASTER_MUTE, muted),
    setAppVolume: (pid: number, volume: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_APP_VOLUME, pid, volume),
    setAppMute: (pid: number, muted: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_APP_MUTE, pid, muted),
  },

  clipboard: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_LIST),
    copyText: (text: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_COPY_TEXT, text),
    togglePin: (id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_TOGGLE_PIN, id),
    remove: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_REMOVE, id),
    clearUnpinned: () =>
      ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_CLEAR_UNPINNED),
  },

  pocket: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.POCKET_LIST),
    addFiles: (paths: string[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.POCKET_ADD_FILES, paths),
    addSnippet: (name: string, content: string, kind?: PocketItemKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.POCKET_ADD_SNIPPET, name, content, kind),
    remove: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.POCKET_REMOVE, id),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.POCKET_CLEAR),
    startDrag: (id: string) => ipcRenderer.send(IPC_CHANNELS.POCKET_START_DRAG, id),
  },

  fs: {
    getLocations: () => ipcRenderer.invoke(IPC_CHANNELS.FS_GET_LOCATIONS),
    listDir: (dirPath: string, options?: { showHidden?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_LIST_DIR, dirPath, options),
    stat: (targetPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_STAT, targetPath),
    readText: (filePath: string, maxBytes?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_READ_TEXT, filePath, maxBytes),
    openPath: (targetPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_OPEN_PATH, targetPath),
    openInCode: (targetPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_OPEN_IN_CODE, targetPath),
    openInTerminal: (dirPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_OPEN_IN_TERMINAL, dirPath),
    rename: (oldPath: string, newName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_RENAME, oldPath, newName),
    createFolder: (parentDir: string, name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_CREATE_FOLDER, parentDir, name),
    copy: (paths: string[], destDir: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_COPY, paths, destDir),
    move: (paths: string[], destDir: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_MOVE, paths, destDir),
    trash: (paths: string[]) => ipcRenderer.invoke(IPC_CHANNELS.FS_TRASH, paths),
    revealInExplorer: (targetPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_REVEAL_IN_EXPLORER, targetPath),
    startNativeDrag: (filePath: string) =>
      ipcRenderer.send(IPC_CHANNELS.FS_START_NATIVE_DRAG, filePath),
    listRecentWatched: (folder?: WatchedFolderKind, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_LIST_RECENT_WATCHED, folder, limit),
  },

  notes: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.NOTES_LIST),
    getScratchpad: () => ipcRenderer.invoke(IPC_CHANNELS.NOTES_GET_SCRATCHPAD),
    saveScratchpad: (content: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_SAVE_SCRATCHPAD, content),
    create: (title?: string, content?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_CREATE, title, content),
    update: (
      id: string,
      patch: Partial<Pick<NoteDoc, 'title' | 'content' | 'pinned'>>
    ) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_UPDATE, id, patch),
    remove: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_REMOVE, id),
  },

  weather: {
    getCurrent: (forceRefresh?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.WEATHER_GET_CURRENT, forceRefresh),
  },

  system: {
    getTelemetry: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_TELEMETRY),
    listProcesses: (limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_LIST_PROCESSES, limit),
    killProcess: (pid: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_KILL_PROCESS, pid),
    listInstalledApps: (refresh?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_LIST_INSTALLED_APPS, refresh),
    launchApp: (targetPath: string, args?: string, workingDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_LAUNCH_APP, targetPath, args, workingDir),
    extractIcon: (targetPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_EXTRACT_ICON, targetPath),
    runOcrCapture: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_RUN_OCR_CAPTURE),
    pickColor: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_PICK_COLOR),
    getWallpaperLuminance: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_WALLPAPER_LUMINANCE),
    getFullscreenState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_FULLSCREEN_STATE),
  },

  appWindow: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_TOGGLE_MAXIMIZE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_CLOSE),
    setDragSafe: (dragging: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_SET_DRAG_SAFE, dragging),
    setIgnoreMouseEvents: (ignore: boolean, forward?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_SET_IGNORE_MOUSE, ignore, forward),
    setBounds: (rect: Partial<Rect>) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_SET_BOUNDS, rect),
  },

  onEvent: <K extends OosEventName>(
    event: K,
    listener: (payload: OosEventMap[K]) => void
  ): (() => void) => {
    ensureIpcEventListener();
    let listeners = eventListeners.get(event);
    if (!listeners) {
      listeners = new Set<AnyEventListener>();
      eventListeners.set(event, listeners);
    }
    const wrapped: AnyEventListener = (payload) => {
      listener(payload as OosEventMap[K]);
    };
    listeners.add(wrapped);
    return () => {
      const current = eventListeners.get(event);
      if (!current) return;
      current.delete(wrapped);
      if (current.size === 0) {
        eventListeners.delete(event);
      }
    };
  },
};

contextBridge.exposeInMainWorld('oos', oosApi);
