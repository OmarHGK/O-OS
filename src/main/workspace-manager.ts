import type {
  Rect,
  TileAction,
  WindowInfo,
  WindowLayoutMode,
  WorkspaceId,
  WorkspaceInfo,
} from '../shared/ipc-types';
import type { OosSettings } from '../shared/settings-schema';
import type { BridgeClient } from './bridge-client';
import type { OosStore, PersistedWorkspacesState } from './store';

export interface LayoutChangePayload {
  mode: WindowLayoutMode;
  splitRatio: number;
  leftHwnd: string | null;
  rightHwnd: string | null;
  seamCenterX: number | null;
}

export interface WorkspaceManagerCallbacks {
  getDisplayBounds: () => Rect;
  getSettings: () => OosSettings;
  onWorkspacesChanged: (state: PersistedWorkspacesState) => void;
  onLayoutChanged: (layout: LayoutChangePayload) => void;
}

export class WorkspaceManager {
  private readonly bridge: BridgeClient;
  private readonly store: OosStore;
  private readonly callbacks: WorkspaceManagerCallbacks;

  private activeWorkspaceId: WorkspaceId;
  private workspaces: WorkspaceInfo[];
  private trackedWindows = new Map<string, WindowInfo>();
  private foregroundHwnd: string | null = null;
  private isFullscreen = false;
  private lastLayoutKey = '';

  constructor(
    bridge: BridgeClient,
    store: OosStore,
    callbacks: WorkspaceManagerCallbacks
  ) {
    this.bridge = bridge;
    this.store = store;
    this.callbacks = callbacks;

    const initial = store.getWorkspacesState();
    this.activeWorkspaceId = initial.activeWorkspaceId;
    this.workspaces = initial.workspaces;
  }

  getState(): PersistedWorkspacesState {
    return {
      activeWorkspaceId: this.activeWorkspaceId,
      workspaces: this.workspaces.map((ws) => ({
        ...ws,
        hwnds: [...ws.hwnds],
      })),
    };
  }

  getActiveWorkspace(): WorkspaceInfo {
    const found = this.workspaces.find((ws) => ws.id === this.activeWorkspaceId);
    return found ?? this.workspaces[0];
  }

  getTrackedWindows(): WindowInfo[] {
    return Array.from(this.trackedWindows.values()).map((win) => ({ ...win }));
  }

  private isExternalWindow(win: WindowInfo): boolean {
    return win.pid !== process.pid;
  }

  private persistAndEmitWorkspaces(): void {
    const state = this.getState();
    this.store.saveWorkspacesState(state);
    this.callbacks.onWorkspacesChanged(state);
  }

  private findWorkspaceForHwnd(hwnd: string): WorkspaceInfo | undefined {
    return this.workspaces.find((ws) => ws.hwnds.includes(hwnd));
  }

  syncWindowList(windows: WindowInfo[]): WindowInfo[] {
    const activeWs = this.getActiveWorkspace();
    const liveExternal = new Set<string>();
    const nextMap = new Map<string, WindowInfo>();

    for (const rawWin of windows) {
      if (!this.isExternalWindow(rawWin)) {
        continue;
      }
      liveExternal.add(rawWin.hwnd);
      let owner = this.findWorkspaceForHwnd(rawWin.hwnd);
      if (!owner) {
        activeWs.hwnds.push(rawWin.hwnd);
        owner = activeWs;
      }

      const enriched: WindowInfo = {
        ...rawWin,
        workspaceId: owner.id,
        isForeground: rawWin.hwnd === this.foregroundHwnd || rawWin.isForeground,
      };
      if (rawWin.isForeground) {
        this.foregroundHwnd = rawWin.hwnd;
      }
      nextMap.set(rawWin.hwnd, enriched);
    }

    if (this.foregroundHwnd && !liveExternal.has(this.foregroundHwnd)) {
      this.foregroundHwnd = null;
    }

    // Prune closed windows from workspaces & split slots
    let changed = false;
    for (const ws of this.workspaces) {
      const beforeLen = ws.hwnds.length;
      ws.hwnds = ws.hwnds.filter((h) => liveExternal.has(h));
      if (ws.hwnds.length !== beforeLen) {
        changed = true;
      }
      if (ws.splitLeftHwnd && !liveExternal.has(ws.splitLeftHwnd)) {
        ws.splitLeftHwnd = null;
        changed = true;
      }
      if (ws.splitRightHwnd && !liveExternal.has(ws.splitRightHwnd)) {
        ws.splitRightHwnd = null;
        changed = true;
      }
    }

    this.trackedWindows = nextMap;

    if (changed) {
      this.persistAndEmitWorkspaces();
    }
    this.recomputeLayoutMode();
    return this.getTrackedWindows();
  }

  handleForegroundWindow(win: WindowInfo): void {
    const isDesktopFocus =
      win.hwnd === '0x0' ||
      win.hwnd === '0x00000000' ||
      win.hwnd === '0x0000000000000000' ||
      win.className === 'Progman' ||
      win.className === 'WorkerW' ||
      (win.pid === 0 && !win.exe);

    if (isDesktopFocus) {
      this.foregroundHwnd = null;
      for (const existing of this.trackedWindows.values()) {
        existing.isForeground = false;
      }
      this.recomputeLayoutMode();
      return;
    }

    if (!this.isExternalWindow(win)) {
      return;
    }

    this.foregroundHwnd = win.hwnd;
    let owner = this.findWorkspaceForHwnd(win.hwnd);
    if (!owner) {
      owner = this.getActiveWorkspace();
      owner.hwnds.push(win.hwnd);
      this.persistAndEmitWorkspaces();
    }

    for (const existing of this.trackedWindows.values()) {
      existing.isForeground = existing.hwnd === win.hwnd;
    }
    this.trackedWindows.set(win.hwnd, {
      ...win,
      isForeground: true,
      workspaceId: owner.id,
    });

    this.recomputeLayoutMode();
  }

  handleWindowMinimized(hwnd: string, isMinimized: boolean): void {
    const existing = this.trackedWindows.get(hwnd);
    if (existing) {
      existing.isMinimized = isMinimized;
    }
    this.recomputeLayoutMode();
  }

  handleWindowLocationChanged(data: {
    hwnd: string;
    rect: Rect;
    isMaximized: boolean;
    isMinimized: boolean;
  }): void {
    const existing = this.trackedWindows.get(data.hwnd);
    if (existing) {
      existing.rect = data.rect;
      existing.isMaximized = data.isMaximized;
      existing.isMinimized = data.isMinimized;
    }
    this.recomputeLayoutMode();
  }

  setFullscreen(isFullscreen: boolean): void {
    if (this.isFullscreen === isFullscreen) return;
    this.isFullscreen = isFullscreen;
    this.recomputeLayoutMode();
  }

  async switchWorkspace(targetId: WorkspaceId): Promise<WorkspaceInfo> {
    const target = this.workspaces.find((ws) => ws.id === targetId);
    if (!target) {
      return { ...this.getActiveWorkspace(), hwnds: [...this.getActiveWorkspace().hwnds] };
    }

    if (target.id === this.activeWorkspaceId) {
      this.recomputeLayoutMode(true);
      return { ...target, hwnds: [...target.hwnds] };
    }

    const previous = this.getActiveWorkspace();
    const targetSet = new Set(target.hwnds);

    const hideHwnds = previous.hwnds.filter(
      (hwnd) => !targetSet.has(hwnd) && this.trackedWindows.has(hwnd)
    );
    const showHwnds = target.hwnds.filter((hwnd) => this.trackedWindows.has(hwnd));

    this.activeWorkspaceId = target.id;
    await this.bridge.callSafe('window.setBatchVisibility', {
      showHwnds,
      hideHwnds,
    });

    // Focus top window in newly activated workspace if one exists
    const focusCandidate = showHwnds.find((hwnd) => {
      const info = this.trackedWindows.get(hwnd);
      return info && !info.isMinimized;
    });
    if (focusCandidate) {
      await this.bridge.callSafe('window.focus', { hwnd: focusCandidate });
    }

    this.persistAndEmitWorkspaces();
    this.recomputeLayoutMode(true);
    return { ...target, hwnds: [...target.hwnds] };
  }

  private computeSplitGeometry(ratioPct: number): {
    leftRect: Rect;
    rightRect: Rect;
    seamCenterX: number;
  } {
    const display = this.callbacks.getDisplayBounds();
    const settings = this.callbacks.getSettings();
    const topBar = settings.menuBarHeightPx;
    const gap = settings.splitGapPx;
    const clampedRatio = Math.min(75, Math.max(25, ratioPct));

    const usableW = Math.max(400, display.w - gap * 3);
    const usableH = Math.max(300, display.h - topBar - gap * 2);
    const leftW = Math.round(usableW * (clampedRatio / 100));
    const rightW = usableW - leftW;

    const topY = display.y + topBar + gap;
    const leftRect: Rect = {
      x: display.x + gap,
      y: topY,
      w: leftW,
      h: usableH,
    };
    const rightRect: Rect = {
      x: display.x + gap + leftW + gap,
      y: topY,
      w: rightW,
      h: usableH,
    };
    const seamCenterX = display.x + gap + leftW + Math.round(gap / 2);

    return { leftRect, rightRect, seamCenterX };
  }

  private pickSplitCandidates(ws: WorkspaceInfo): [string | null, string | null] {
    const candidates: string[] = [];

    if (
      this.foregroundHwnd &&
      this.trackedWindows.has(this.foregroundHwnd) &&
      !this.trackedWindows.get(this.foregroundHwnd)?.isMinimized
    ) {
      candidates.push(this.foregroundHwnd);
    }

    for (const hwnd of [ws.splitLeftHwnd, ws.splitRightHwnd, ...ws.hwnds]) {
      if (!hwnd || candidates.includes(hwnd)) continue;
      const info = this.trackedWindows.get(hwnd);
      if (info && !info.isMinimized) {
        candidates.push(hwnd);
      }
      if (candidates.length >= 2) break;
    }

    // Fallback to any tracked external non-minimized window if workspace list is still warming up
    if (candidates.length < 2) {
      for (const info of this.trackedWindows.values()) {
        if (!info.isMinimized && !candidates.includes(info.hwnd)) {
          candidates.push(info.hwnd);
          if (candidates.length >= 2) break;
        }
      }
    }

    return [candidates[0] ?? null, candidates[1] ?? null];
  }

  async tile(action: TileAction, ratio?: number): Promise<void> {
    const ws = this.getActiveWorkspace();

    if (action === 'desktop') {
      ws.splitLeftHwnd = null;
      ws.splitRightHwnd = null;
      ws.layoutMode = 'desktop';
      this.persistAndEmitWorkspaces();
      this.recomputeLayoutMode(true);
      return;
    }

    if (action === 'max') {
      const target = this.foregroundHwnd ?? ws.hwnds[0] ?? null;
      ws.splitLeftHwnd = null;
      ws.splitRightHwnd = null;
      ws.layoutMode = 'maximized';
      if (target) {
        await this.bridge.callSafe('window.maximize', { hwnd: target });
      }
      this.persistAndEmitWorkspaces();
      this.recomputeLayoutMode(true);
      return;
    }

    if (action === 'min') {
      const target = this.foregroundHwnd ?? ws.hwnds[0] ?? null;
      if (target) {
        if (ws.splitLeftHwnd === target) ws.splitLeftHwnd = null;
        if (ws.splitRightHwnd === target) ws.splitRightHwnd = null;
        await this.bridge.callSafe('window.minimize', { hwnd: target });
      }
      this.persistAndEmitWorkspaces();
      this.recomputeLayoutMode(true);
      return;
    }

    if (action === 'swap') {
      const prevLeft = ws.splitLeftHwnd;
      ws.splitLeftHwnd = ws.splitRightHwnd;
      ws.splitRightHwnd = prevLeft;
      await this.resizeSplit(ws.splitRatio);
      return;
    }

    // '50/50' or '68/32'
    const targetRatio =
      typeof ratio === 'number' && Number.isFinite(ratio)
        ? Math.min(75, Math.max(25, ratio))
        : action === '68/32'
          ? 68
          : 50;

    let left = ws.splitLeftHwnd;
    let right = ws.splitRightHwnd;
    if (
      !left ||
      !right ||
      !this.trackedWindows.has(left) ||
      !this.trackedWindows.has(right)
    ) {
      const [first, second] = this.pickSplitCandidates(ws);
      left = first;
      right = second;
    }

    ws.splitLeftHwnd = left;
    ws.splitRightHwnd = right;
    ws.splitRatio = targetRatio;
    ws.layoutMode = left && right ? 'split' : 'desktop';

    const { leftRect, rightRect } = this.computeSplitGeometry(targetRatio);
    if (left && right) {
      await this.bridge.callSafe('window.restore', { hwnd: left });
      await this.bridge.callSafe('window.restore', { hwnd: right });
      await this.bridge.callSafe('window.splitResize', {
        leftHwnd: left,
        leftRect,
        rightHwnd: right,
        rightRect,
      });
    } else if (left) {
      await this.bridge.callSafe('window.restore', { hwnd: left });
      await this.bridge.callSafe('window.setRect', {
        hwnd: left,
        rect: leftRect,
        activate: true,
      });
    }

    this.persistAndEmitWorkspaces();
    this.recomputeLayoutMode(true);
  }

  async tileSide(side: 'left' | 'right'): Promise<void> {
    const ws = this.getActiveWorkspace();
    const target = this.foregroundHwnd ?? ws.hwnds[0] ?? null;
    if (!target) return;

    const ratio = ws.splitRatio || this.callbacks.getSettings().defaultSplitRatio;
    const { leftRect, rightRect } = this.computeSplitGeometry(ratio);

    if (side === 'left') {
      ws.splitLeftHwnd = target;
      if (ws.splitRightHwnd === target) {
        ws.splitRightHwnd = null;
      }
      await this.bridge.callSafe('window.restore', { hwnd: target });
      if (ws.splitRightHwnd && this.trackedWindows.has(ws.splitRightHwnd)) {
        await this.bridge.callSafe('window.splitResize', {
          leftHwnd: target,
          leftRect,
          rightHwnd: ws.splitRightHwnd,
          rightRect,
        });
      } else {
        await this.bridge.callSafe('window.setRect', {
          hwnd: target,
          rect: leftRect,
          activate: true,
        });
      }
    } else {
      ws.splitRightHwnd = target;
      if (ws.splitLeftHwnd === target) {
        ws.splitLeftHwnd = null;
      }
      await this.bridge.callSafe('window.restore', { hwnd: target });
      if (ws.splitLeftHwnd && this.trackedWindows.has(ws.splitLeftHwnd)) {
        await this.bridge.callSafe('window.splitResize', {
          leftHwnd: ws.splitLeftHwnd,
          leftRect,
          rightHwnd: target,
          rightRect,
        });
      } else {
        await this.bridge.callSafe('window.setRect', {
          hwnd: target,
          rect: rightRect,
          activate: true,
        });
      }
    }

    this.persistAndEmitWorkspaces();
    this.recomputeLayoutMode(true);
  }

  async resizeSplit(ratioPct: number): Promise<void> {
    const ws = this.getActiveWorkspace();
    const clamped = Math.min(75, Math.max(25, Math.round(ratioPct * 10) / 10));
    ws.splitRatio = clamped;

    const { leftRect, rightRect } = this.computeSplitGeometry(clamped);

    if (ws.splitLeftHwnd && ws.splitRightHwnd) {
      await this.bridge.callSafe('window.splitResize', {
        leftHwnd: ws.splitLeftHwnd,
        leftRect,
        rightHwnd: ws.splitRightHwnd,
        rightRect,
      });
    } else if (ws.splitLeftHwnd) {
      await this.bridge.callSafe('window.setRect', {
        hwnd: ws.splitLeftHwnd,
        rect: leftRect,
      });
    } else if (ws.splitRightHwnd) {
      await this.bridge.callSafe('window.setRect', {
        hwnd: ws.splitRightHwnd,
        rect: rightRect,
      });
    }

    this.persistAndEmitWorkspaces();
    this.recomputeLayoutMode(true);
  }

  setLayoutMode(mode: WindowLayoutMode): void {
    const ws = this.getActiveWorkspace();
    ws.layoutMode = mode;
    if (mode !== 'split') {
      ws.splitLeftHwnd = null;
      ws.splitRightHwnd = null;
    }
    this.persistAndEmitWorkspaces();
    this.emitLayoutState(mode, ws);
  }

  recomputeLayoutMode(forceEmit = false): WindowLayoutMode {
    const ws = this.getActiveWorkspace();
    let mode: WindowLayoutMode = 'desktop';

    if (this.isFullscreen) {
      mode = 'fullscreen';
    } else if (ws.splitLeftHwnd && ws.splitRightHwnd) {
      const left = this.trackedWindows.get(ws.splitLeftHwnd);
      const right = this.trackedWindows.get(ws.splitRightHwnd);
      if (left && right && !left.isMinimized && !right.isMinimized) {
        mode = 'split';
      }
    }

    if (mode === 'desktop') {
      const fg = this.foregroundHwnd
        ? this.trackedWindows.get(this.foregroundHwnd)
        : undefined;
      if (fg && fg.isFullscreen) {
        mode = 'fullscreen';
      } else if (fg && fg.isMaximized && !fg.isMinimized) {
        mode = 'maximized';
      } else if (ws.hwnds.length > 0) {
        const wsInfos = ws.hwnds
          .map((h) => this.trackedWindows.get(h))
          .filter((w): w is WindowInfo => Boolean(w));
        if (wsInfos.length > 0 && wsInfos.every((w) => w.isMinimized)) {
          mode = 'minimized';
        }
      }
    }

    ws.layoutMode = mode;
    const { seamCenterX } = this.computeSplitGeometry(ws.splitRatio);
    const key = `${mode}|${ws.splitRatio}|${ws.splitLeftHwnd ?? ''}|${ws.splitRightHwnd ?? ''}`;
    if (forceEmit || key !== this.lastLayoutKey) {
      this.lastLayoutKey = key;
      this.callbacks.onLayoutChanged({
        mode,
        splitRatio: ws.splitRatio,
        leftHwnd: ws.splitLeftHwnd,
        rightHwnd: ws.splitRightHwnd,
        seamCenterX: mode === 'split' ? seamCenterX : null,
      });
    }

    return mode;
  }

  private emitLayoutState(mode: WindowLayoutMode, ws: WorkspaceInfo): void {
    const { seamCenterX } = this.computeSplitGeometry(ws.splitRatio);
    const key = `${mode}|${ws.splitRatio}|${ws.splitLeftHwnd ?? ''}|${ws.splitRightHwnd ?? ''}`;
    this.lastLayoutKey = key;
    this.callbacks.onLayoutChanged({
      mode,
      splitRatio: ws.splitRatio,
      leftHwnd: ws.splitLeftHwnd,
      rightHwnd: ws.splitRightHwnd,
      seamCenterX: mode === 'split' ? seamCenterX : null,
    });
  }

  async restoreAllWorkspaceWindows(): Promise<void> {
    const allHwnds = new Set<string>();
    for (const ws of this.workspaces) {
      for (const hwnd of ws.hwnds) {
        allHwnds.add(hwnd);
      }
    }
    for (const hwnd of this.trackedWindows.keys()) {
      allHwnds.add(hwnd);
    }
    if (allHwnds.size > 0) {
      await this.bridge.callSafe('window.setBatchVisibility', {
        showHwnds: Array.from(allHwnds),
        hideHwnds: [],
      });
    }
  }
}
