import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Pin,
  PinOff,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  InstalledApp,
  NativeAppViewName,
  WindowInfo,
  WindowLayoutMode,
} from '@shared/ipc-types';
import {
  DEFAULT_SETTINGS,
  type OosSettings,
  type PinnedExternalApp,
} from '@shared/settings-schema';
import { fuzzyFilter } from '@shared/math-fuzzy';
import { CosineDockSolver } from '../lib/spring';
import {
  AppIconTile,
  cleanExeLabel,
  getOos,
  NATIVE_OOS_APPS,
  type NativeDockAppId,
} from '../lib/oos-helpers';

interface DockEntry {
  key: string;
  name: string;
  nativeId?: NativeDockAppId;
  pinnedExternal?: PinnedExternalApp;
  isPinned: boolean;
  exe?: string;
  exePath?: string;
  iconPath?: string | null;
  windows: WindowInfo[];
  status: 'active' | 'minimized' | 'idle';
  isForeground: boolean;
}

interface ContextMenuState {
  entry: DockEntry;
  x: number;
}

const FALLBACK_WINDOWS: WindowInfo[] = [
  {
    hwnd: '0x1001',
    title: 'O-OS — Visual Studio Code',
    exe: 'Code.exe',
    pid: 4120,
    isMinimized: false,
    isMaximized: false,
    isFullscreen: false,
    isVisible: true,
    isForeground: true,
    rect: { x: 12, y: 36, w: 940, h: 980 },
  },
  {
    hwnd: '0x1002',
    title: 'GitHub — O-OS Pull Requests',
    exe: 'chrome.exe',
    pid: 5104,
    isMinimized: true,
    isMaximized: false,
    isFullscreen: false,
    isVisible: true,
    rect: { x: 964, y: 36, w: 940, h: 980 },
  },
];

function extractExeName(targetPath?: string): string {
  if (!targetPath) return '';
  const parts = targetPath.replace(/\//g, '\\').split('\\');
  return (parts[parts.length - 1] || '').toLowerCase();
}

function normalizeMatchKey(exe?: string, targetPath?: string): string {
  const fromExe = (exe || '').trim().toLowerCase();
  if (fromExe) return fromExe;
  const fromPath = extractExeName(targetPath);
  return fromPath.replace(/\.lnk$/i, '');
}

export function CosineDock(): React.ReactElement {
  const oos = getOos();

  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);
  const [windows, setWindows] = useState<WindowInfo[]>(() => (oos ? [] : FALLBACK_WINDOWS));
  const [layoutMode, setLayoutMode] = useState<WindowLayoutMode>('desktop');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dockSummoned, setDockSummoned] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [iconCache, setIconCache] = useState<Record<string, string>>({});

  // Effortless Add/Pin App Picker & Right-Click Context Menu
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [installedApps, setInstalledApps] = useState<InstalledApp[]>([]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dragOverDock, setDragOverDock] = useState(false);

  const solver = useMemo(
    () =>
      new CosineDockSolver({
        lerp: 0.2,
        influenceRadius: 125,
        maxScale: DEFAULT_SETTINGS.dockMagnification,
        maxLift: 20,
      }),
    []
  );

  const dockRef = useRef<HTMLElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);
  const summonLeaveTimerRef = useRef<number | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
  const requestedIconsRef = useRef<Set<string>>(new Set());
  // Matches window-pool.ts initial setIgnoreMouseEvents(true, { forward: true })!
  const ignoringMouseRef = useRef<boolean>(true);

  useEffect(() => {
    solver.setMaxScale(settings.dockMagnification);
  }, [solver, settings.dockMagnification]);

  useEffect(() => {
    solver.setPaused(isFullscreen || pickerOpen || contextMenu !== null);
  }, [solver, isFullscreen, pickerOpen, contextMenu]);

  useEffect(() => {
    return () => {
      solver.dispose();
      if (summonLeaveTimerRef.current !== null) window.clearTimeout(summonLeaveTimerRef.current);
      if (hoverClearTimerRef.current !== null) window.clearTimeout(hoverClearTimerRef.current);
    };
  }, [solver]);

  // Hydrate live windows, settings, layout mode & fullscreen state
  useEffect(() => {
    if (!oos) return;

    void oos.shell.getSettings().then(setSettings).catch(() => {});
    void oos.shell
      .getWorkspaces()
      .then((res) => {
        const activeWs = res.workspaces.find((w) => w.id === res.activeWorkspaceId);
        if (activeWs) setLayoutMode(activeWs.layoutMode);
      })
      .catch(() => {});
    void oos.windows
      .list({ includeMinimized: true, includeThumbnails: false })
      .then(setWindows)
      .catch(() => {});
    void oos.system
      .getFullscreenState()
      .then((fs) => setIsFullscreen(fs.isFullscreen))
      .catch(() => {});

    const resetTransientDockState = () => {
      if (summonLeaveTimerRef.current !== null) {
        window.clearTimeout(summonLeaveTimerRef.current);
        summonLeaveTimerRef.current = null;
      }
      if (hoverClearTimerRef.current !== null) {
        window.clearTimeout(hoverClearTimerRef.current);
        hoverClearTimerRef.current = null;
      }
      setPickerOpen(false);
      setContextMenu(null);
      setHoveredKey(null);
      setDockSummoned(false);
      solver.setPointerX(null);
      ignoringMouseRef.current = true;
      void oos.appWindow.setIgnoreMouseEvents(true, true).catch(() => {});
    };

    const unsubs = [
      oos.onEvent('settings.changed', setSettings),
      oos.onEvent('window.listChanged', ({ windows: next }) => setWindows(next)),
      oos.onEvent('window.foreground', (fg) => {
        const fgHwnd = fg?.hwnd ?? '';
        setWindows((prev) =>
          prev.map((w) => ({ ...w, isForeground: Boolean(fgHwnd) && w.hwnd === fgHwnd }))
        );
      }),
      oos.onEvent('window.minimized', ({ hwnd, isMinimized }) => {
        setWindows((prev) =>
          prev.map((w) => (w.hwnd === hwnd ? { ...w, isMinimized } : w))
        );
      }),
      oos.onEvent('layout.changed', ({ mode }) => {
        setLayoutMode(mode);
        if (mode === 'maximized' || mode === 'fullscreen') {
          resetTransientDockState();
        } else if (mode === 'desktop' || mode === 'minimized') {
          setDockSummoned(false);
        }
      }),
      oos.onEvent('system.fullscreenChanged', ({ isFullscreen: fs }) => {
        setIsFullscreen(fs);
        if (fs) {
          resetTransientDockState();
        }
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [oos, solver]);

  // Load installed apps whenever picker opens
  useEffect(() => {
    if (!pickerOpen) return;
    if (oos) {
      void oos.system.listInstalledApps().then(setInstalledApps).catch(() => {});
    }
    const raf = requestAnimationFrame(() => pickerInputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [pickerOpen, oos]);

  // Smart Auto-Dissolve in Split View (Maximized & Fullscreen hide Dock completely in WindowPool)
  const isTucked =
    settings.dockAutoDissolve &&
    layoutMode === 'split' &&
    !pickerOpen &&
    contextMenu === null;
  const isDockVisible = !isTucked || dockSummoned;

  // Expand Dock BrowserWindow height to 420px ONLY when Pin-App picker or right-click menu is open.
  // Split View thread summon undissolves to the fixed 128px base Dock canvas (expanded = false).
  const isOverlayOpen = pickerOpen || contextMenu !== null;
  const isSummonedOrOverlay = isOverlayOpen || (isTucked && dockSummoned);

  useEffect(() => {
    if (!oos) return;
    void oos.shell.setDockHovered(isSummonedOrOverlay, isOverlayOpen).catch(() => {});
  }, [oos, isSummonedOrOverlay, isOverlayOpen]);

  // Dismiss picker/menu on Escape
  useEffect(() => {
    if (!pickerOpen && !contextMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickerOpen(false);
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen, contextMenu]);

  // Lazily extract 256x256 Jumbo icons for running Windows apps & pinned external apps
  useEffect(() => {
    if (!oos) return;
    const targets: string[] = [];
    for (const win of windows) {
      if (!win.iconPath && win.exePath) targets.push(win.exePath);
    }
    for (const ext of settings.pinnedExternalApps ?? []) {
      if (!ext.iconPath && ext.targetPath) targets.push(ext.targetPath);
    }
    for (const target of targets) {
      if (requestedIconsRef.current.has(target)) continue;
      requestedIconsRef.current.add(target);
      void oos.system
        .extractIcon(target)
        .then((extracted) => {
          if (extracted) {
            setIconCache((prev) => ({ ...prev, [target]: extracted }));
          }
        })
        .catch(() => {});
    }
  }, [oos, windows, settings.pinnedExternalApps]);

  // Persist pinned apps cleanly via settings
  const savePinnedState = useCallback(
    (nextNative: string[], nextExternal: PinnedExternalApp[]) => {
      setSettings((prev) => ({
        ...prev,
        pinnedDockApps: nextNative,
        pinnedExternalApps: nextExternal,
      }));
      if (oos) {
        void oos.shell
          .updateSettings({
            pinnedDockApps: nextNative,
            pinnedExternalApps: nextExternal,
          })
          .catch(() => {});
      }
    },
    [oos]
  );

  const togglePinNative = useCallback(
    (nativeId: NativeDockAppId) => {
      const current = settings.pinnedDockApps ?? [];
      const exists = current.includes(nativeId);
      const next = exists
        ? current.filter((id) => id !== nativeId)
        : [...current, nativeId];
      savePinnedState(next, settings.pinnedExternalApps ?? []);
    },
    [settings.pinnedDockApps, settings.pinnedExternalApps, savePinnedState]
  );

  const isExternalPinned = useCallback(
    (targetPath?: string, exe?: string): boolean => {
      const targetLower = (targetPath || '').toLowerCase();
      const exeLower = normalizeMatchKey(exe, targetPath);
      return (settings.pinnedExternalApps ?? []).some(
        (p) =>
          (targetLower && p.targetPath.toLowerCase() === targetLower) ||
          (exeLower && normalizeMatchKey(p.exe, p.targetPath) === exeLower)
      );
    },
    [settings.pinnedExternalApps]
  );

  const pinExternalApp = useCallback(
    (app: PinnedExternalApp) => {
      const current = settings.pinnedExternalApps ?? [];
      const exeLower = normalizeMatchKey(app.exe, app.targetPath);
      const targetLower = app.targetPath.toLowerCase();
      if (
        current.some(
          (p) =>
            p.targetPath.toLowerCase() === targetLower ||
            (exeLower && normalizeMatchKey(p.exe, p.targetPath) === exeLower)
        )
      ) {
        return;
      }
      savePinnedState(settings.pinnedDockApps, [...current, app]);
    },
    [settings.pinnedDockApps, settings.pinnedExternalApps, savePinnedState]
  );

  const unpinExternalApp = useCallback(
    (targetPath?: string, exe?: string) => {
      const targetLower = (targetPath || '').toLowerCase();
      const exeLower = normalizeMatchKey(exe, targetPath);
      const next = (settings.pinnedExternalApps ?? []).filter(
        (p) =>
          !(
            (targetLower && p.targetPath.toLowerCase() === targetLower) ||
            (exeLower && normalizeMatchKey(p.exe, p.targetPath) === exeLower)
          )
      );
      savePinnedState(settings.pinnedDockApps, next);
    },
    [settings.pinnedDockApps, settings.pinnedExternalApps, savePinnedState]
  );

  const movePinnedEntry = useCallback(
    (entry: DockEntry, direction: -1 | 1) => {
      if (entry.nativeId) {
        const list = [...settings.pinnedDockApps];
        const idx = list.indexOf(entry.nativeId);
        const swapIdx = idx + direction;
        if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
        [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
        savePinnedState(list, settings.pinnedExternalApps ?? []);
        return;
      }
      if (entry.pinnedExternal) {
        const list = [...(settings.pinnedExternalApps ?? [])];
        const idx = list.findIndex((p) => p.id === entry.pinnedExternal?.id);
        const swapIdx = idx + direction;
        if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
        [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
        savePinnedState(settings.pinnedDockApps, list);
      }
    },
    [settings.pinnedDockApps, settings.pinnedExternalApps, savePinnedState]
  );

  // Build clean 1-icon-per-app Dock entries:
  // Pinned apps (O-OS native + pinned external Windows apps) separated from unpinned running Windows apps
  const { pinnedEntries, runningUnpinnedEntries } = useMemo(() => {
    const pinned: DockEntry[] = [];
    const runningUnpinned: DockEntry[] = [];

    const nativePinnedIds: NativeDockAppId[] = (settings.pinnedDockApps ?? []).filter(
      (id): id is NativeDockAppId => NATIVE_OOS_APPS.some((a) => a.id === id)
    );

    const pinnedNativeSet = new Set<string>(nativePinnedIds);
    for (const id of nativePinnedIds) {
      const spec = NATIVE_OOS_APPS.find((a) => a.id === id);
      if (!spec) continue;
      pinned.push({
        key: `native:${id}`,
        name: spec.name,
        nativeId: id,
        isPinned: true,
        windows: [],
        status: 'idle',
        isForeground: false,
      });
    }

    // Group non-O-OS live windows strictly 1 icon per app (by lowercase exe name)
    const groups = new Map<string, WindowInfo[]>();
    for (const win of windows) {
      const exeLower = (win.exe || '').toLowerCase();
      if (!exeLower || exeLower === 'electron.exe' || exeLower === 'o-os.exe') {
        continue;
      }
      if (pinnedNativeSet.has(exeLower)) continue;
      const list = groups.get(exeLower) ?? [];
      list.push(win);
      groups.set(exeLower, list);
    }

    const claimedExeKeys = new Set<string>();

    // Add pinned external Windows apps (merged with matching running windows)
    for (const ext of settings.pinnedExternalApps ?? []) {
      const matchKey = normalizeMatchKey(ext.exe, ext.targetPath);
      const matchingWins =
        (matchKey ? groups.get(matchKey) : undefined) ??
        (matchKey && !matchKey.endsWith('.exe') ? groups.get(`${matchKey}.exe`) : undefined) ??
        [];
      if (matchingWins.length > 0) {
        claimedExeKeys.add((matchingWins[0].exe || '').toLowerCase());
      }
      const hasVisible = matchingWins.some((w) => !w.isMinimized);
      const anyMinimized = matchingWins.some((w) => w.isMinimized);
      const isForeground = matchingWins.some((w) => w.isForeground && !w.isMinimized);
      const primary = matchingWins[0];
      const resolvedIcon =
        ext.iconPath ||
        primary?.iconPath ||
        iconCache[ext.targetPath] ||
        (primary?.exePath ? iconCache[primary.exePath] : undefined);

      pinned.push({
        key: `pinned:${ext.id}`,
        name: ext.name,
        pinnedExternal: ext,
        isPinned: true,
        exe: ext.exe || primary?.exe,
        exePath: ext.targetPath,
        iconPath: resolvedIcon,
        windows: matchingWins,
        status: hasVisible ? 'active' : anyMinimized ? 'minimized' : 'idle',
        isForeground,
      });
    }

    // Append remaining unpinned running Windows apps
    groups.forEach((groupWins, exeLower) => {
      if (claimedExeKeys.has(exeLower)) return;
      const primary = groupWins[0];
      const hasVisible = groupWins.some((w) => !w.isMinimized);
      const anyMinimized = groupWins.some((w) => w.isMinimized);
      const isForeground = groupWins.some((w) => w.isForeground && !w.isMinimized);
      const resolvedIcon =
        primary.iconPath || (primary.exePath ? iconCache[primary.exePath] : undefined);

      runningUnpinned.push({
        key: `exe:${exeLower}`,
        name: cleanExeLabel(primary.exe),
        isPinned: false,
        exe: primary.exe,
        exePath: primary.exePath,
        iconPath: resolvedIcon,
        windows: groupWins,
        status: hasVisible ? 'active' : anyMinimized ? 'minimized' : 'idle',
        isForeground,
      });
    });

    return { pinnedEntries: pinned, runningUnpinnedEntries: runningUnpinned };
  }, [settings.pinnedDockApps, settings.pinnedExternalApps, windows, iconCache]);

  // Strict transparent click-through so empty canvas around Dock NEVER blocks clicks on underlying apps
  useEffect(() => {
    if (!oos) return;
    const setIgnore = (ignore: boolean) => {
      if (ignoringMouseRef.current === ignore) return;
      ignoringMouseRef.current = ignore;
      void oos.appWindow.setIgnoreMouseEvents(ignore, true).catch(() => {});
    };

    const hitRect = (rect: DOMRect | undefined, x: number, y: number, padX = 6, padTop = 6, padBottom = 6) => {
      if (!rect) return false;
      return (
        x >= rect.left - padX &&
        x <= rect.right + padX &&
        y >= rect.top - padTop &&
        y <= rect.bottom + padBottom
      );
    };

    const onMouseMove = (e: MouseEvent) => {
      const x = e.clientX;
      const y = e.clientY;

      const overThread =
        isTucked &&
        !dockSummoned &&
        hitRect(threadRef.current?.getBoundingClientRect(), x, y, 24, 10, 6);

      const overPicker =
        pickerOpen && hitRect(pickerRef.current?.getBoundingClientRect(), x, y, 8, 8, 12);

      const overMenu =
        contextMenu !== null &&
        hitRect(menuRef.current?.getBoundingClientRect(), x, y, 8, 8, 12);

      const overDock =
        isDockVisible &&
        hitRect(dockRef.current?.getBoundingClientRect(), x, y, 12, 34, 14);

      setIgnore(!(overThread || overDock || overPicker || overMenu));
    };

    const onMouseLeave = () => {
      solver.setPointerX(null);
      setHoveredKey(null);
      if (!pickerOpen && contextMenu === null) {
        setIgnore(true);
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [oos, solver, isTucked, dockSummoned, isDockVisible, pickerOpen, contextMenu]);

  const handleSummonEnter = () => {
    if (summonLeaveTimerRef.current !== null) {
      window.clearTimeout(summonLeaveTimerRef.current);
      summonLeaveTimerRef.current = null;
    }
    if (isTucked && !dockSummoned) {
      setDockSummoned(true);
    }
  };

  const handleSummonLeave = () => {
    solver.setPointerX(null);
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
    setHoveredKey(null);

    if (isTucked && !pickerOpen && contextMenu === null) {
      if (summonLeaveTimerRef.current !== null) {
        window.clearTimeout(summonLeaveTimerRef.current);
      }
      summonLeaveTimerRef.current = window.setTimeout(() => {
        setDockSummoned(false);
      }, 280);
    }
  };

  const handleSlotEnter = (entryKey: string) => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
    setHoveredKey(entryKey);
  };

  const handleEntryClick = (entry: DockEntry) => {
    setContextMenu(null);
    if (entry.nativeId) {
      if (!oos) return;
      if (entry.nativeId === 'launchpad') {
        void oos.shell.toggleOverlay('launchpad').catch(() => {});
      } else {
        void oos.shell.openNativeApp(entry.nativeId as NativeAppViewName).catch(() => {});
      }
      return;
    }

    if (entry.windows.length > 0) {
      if (!oos) return;
      // Classic Dock toggle: foreground -> minimize; background -> focus; minimized -> restore & focus
      const foregroundWin = entry.windows.find((w) => w.isForeground && !w.isMinimized);
      if (foregroundWin) {
        void oos.windows.minimize(foregroundWin.hwnd).catch(() => {});
        return;
      }
      const visibleWin = entry.windows.find((w) => !w.isMinimized);
      if (visibleWin) {
        void oos.windows.focus(visibleWin.hwnd).catch(() => {});
        return;
      }
      const target = entry.windows[0];
      void oos.windows
        .restore(target.hwnd)
        .then(() => oos.windows.focus(target.hwnd))
        .catch(() => {});
      return;
    }

    if (entry.pinnedExternal && oos) {
      void oos.system
        .launchApp(
          entry.pinnedExternal.targetPath,
          entry.pinnedExternal.arguments,
          entry.pinnedExternal.workingDir
        )
        .catch(() => {});
      return;
    }

    if (entry.exePath && oos) {
      void oos.system.launchApp(entry.exePath).catch(() => {});
    }
  };

  const handleEntryContextMenu = (e: React.MouseEvent, entry: DockEntry) => {
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(false);
    setHoveredKey(null);
    setContextMenu({ entry, x: e.clientX });
  };

  const handleCloseWindow = (e: React.MouseEvent, hwnd: string) => {
    e.stopPropagation();
    setWindows((prev) => prev.filter((w) => w.hwnd !== hwnd));
    if (oos) {
      void oos.windows.close(hwnd).catch(() => {});
    }
  };

  // Drag-and-drop .exe / .lnk straight onto the Dock to pin!
  const handleDockDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragOverDock) setDragOverDock(true);
  };

  const handleDockDragLeave = () => {
    setDragOverDock(false);
  };

  const handleDockDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverDock(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    for (const file of files) {
      const fPath = (file as unknown as { path?: string }).path;
      if (!fPath) continue;
      if (!/\.(exe|lnk|bat|cmd|msc)$/i.test(fPath)) continue;
      const base = file.name.replace(/\.(exe|lnk|bat|cmd|msc)$/i, '');
      pinExternalApp({
        id: `drop:${fPath.toLowerCase()}`,
        name: base || cleanExeLabel(file.name),
        targetPath: fPath,
        exe: fPath.toLowerCase().endsWith('.exe') ? extractExeName(fPath) : undefined,
      });
    }
  };

  // Filtered list for the "+ Add App to Dock" glass picker
  const pickerApps = useMemo(() => {
    const externalList = installedApps.filter((a) => !a.isNativeOos);
    if (!pickerQuery.trim()) return externalList.slice(0, 48);
    return fuzzyFilter(externalList, pickerQuery, (a) => [a.name, a.category ?? ''])
      .map((h) => h.item)
      .slice(0, 48);
  }, [installedApps, pickerQuery]);

  if (isFullscreen) {
    return <div className="pointer-events-none h-full w-full opacity-0" />;
  }

  const slotSizePx = Math.max(36, Math.min(54, settings.dockIconSizePx || 44));

  return (
    <div
      className="pointer-events-none relative flex h-full w-full items-end justify-center pb-3 select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setContextMenu(null);
          setPickerOpen(false);
        }
      }}
    >
      {/* Effortless "+ Add App to Dock" Frosted Picker Popover */}
      {pickerOpen && (
        <div
          ref={pickerRef}
          className="glass pointer-events-auto fixed bottom-[86px] left-1/2 z-50 flex w-[420px] max-w-[92vw] -translate-x-1/2 flex-col overflow-hidden rounded-[22px] text-[12px]"
          style={{
            maxHeight: '320px',
            animation: 'oosFadeUp 200ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <div className="flex items-center justify-between border-b border-white/[0.12] px-3.5 py-2.5">
            <span className="font-medium text-white/95">Pin Apps to Dock</span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-white/75 transition hover:bg-white/12 hover:text-white"
              aria-label="Close app picker"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
          </div>

          <div className="border-b border-white/[0.10] px-3 py-2">
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.14] bg-white/[0.08] px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-white/68" strokeWidth={1.7} />
              <input
                ref={pickerInputRef}
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search installed apps (Chrome, VS Code, Discord...)"
                className="w-full bg-transparent text-[12px] text-white/95 placeholder-white/55 outline-none select-text"
              />
            </div>
          </div>

          <div className="col-scroll flex-1 space-y-3 overflow-y-auto p-3">
            {/* Built-in O-OS Native Apps */}
            {!pickerQuery.trim() && (
              <div className="space-y-1.5">
                <div className="px-1 text-[11px] font-medium uppercase tracking-wider text-white/65">
                  O-OS Apps
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {NATIVE_OOS_APPS.map((app) => {
                    const pinned = (settings.pinnedDockApps ?? []).includes(app.id);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => togglePinNative(app.id)}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.12] bg-white/[0.06] px-2.5 py-1.5 text-left transition hover:bg-white/[0.14]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <AppIconTile
                            name={app.name}
                            nativeId={app.id}
                            sizeClass="w-6 h-6 shrink-0"
                            roundedClass="rounded-[7px]"
                          />
                          <span className="truncate text-white/95">{app.name}</span>
                        </div>
                        {pinned ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-white/95" strokeWidth={2} />
                        ) : (
                          <Plus className="h-3.5 w-3.5 shrink-0 text-white/65" strokeWidth={1.8} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Installed Windows Start Menu Apps */}
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-medium uppercase tracking-wider text-white/65">
                Installed Windows Apps
              </div>
              {pickerApps.length === 0 ? (
                <div className="px-2 py-4 text-center text-white/65">
                  No matching installed apps found. You can also right-click any running app on the Dock or drag an .exe onto the Dock.
                </div>
              ) : (
                <div className="space-y-1">
                  {pickerApps.map((app) => {
                    const pinned = isExternalPinned(app.targetPath);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => {
                          if (pinned) {
                            unpinExternalApp(app.targetPath);
                          } else {
                            pinExternalApp({
                              id: app.id,
                              name: app.name,
                              targetPath: app.targetPath,
                              exe: app.targetPath.toLowerCase().endsWith('.exe')
                                ? extractExeName(app.targetPath)
                                : undefined,
                              arguments: app.arguments,
                              workingDir: app.workingDir,
                              iconPath: app.iconPath,
                            });
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-transparent px-2.5 py-1.5 text-left transition hover:border-white/[0.08] hover:bg-white/[0.08]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AppIconTile
                            name={app.name}
                            iconPath={app.iconPath}
                            sizeClass="w-7 h-7 shrink-0"
                            roundedClass="rounded-[8px]"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-white/95">{app.name}</div>
                            {app.category && (
                              <div className="truncate text-[11px] text-white/62">
                                {app.category}
                              </div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                            pinned
                              ? 'bg-white/20 text-white'
                              : 'bg-white/[0.10] text-white/80'
                          }`}
                        >
                          {pinned ? (
                            <>
                              <Check className="h-3 w-3" strokeWidth={2} /> Pinned
                            </>
                          ) : (
                            <>
                              <Pin className="h-3 w-3" strokeWidth={1.8} /> Pin
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Right-Click Dock Item Glass Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          className="glass pointer-events-auto fixed bottom-[86px] z-50 w-[196px] -translate-x-1/2 space-y-0.5 rounded-[16px] p-1.5 text-[12px]"
          style={{ left: `${Math.max(110, Math.min(window.innerWidth - 110, contextMenu.x))}px` }}
        >
          <div className="truncate border-b border-white/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-white/75">
            {contextMenu.entry.name}
          </div>

          {contextMenu.entry.isPinned ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (contextMenu.entry.nativeId) {
                    togglePinNative(contextMenu.entry.nativeId);
                  } else {
                    unpinExternalApp(contextMenu.entry.exePath, contextMenu.entry.exe);
                  }
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/90 transition hover:bg-white/12"
              >
                <PinOff className="h-3.5 w-3.5 text-white/65" strokeWidth={1.7} />
                Unpin from Dock
              </button>
              <button
                type="button"
                onClick={() => {
                  movePinnedEntry(contextMenu.entry, -1);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/85 transition hover:bg-white/12"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-white/60" strokeWidth={1.7} />
                Move Left
              </button>
              <button
                type="button"
                onClick={() => {
                  movePinnedEntry(contextMenu.entry, 1);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/85 transition hover:bg-white/12"
              >
                <ArrowRight className="h-3.5 w-3.5 text-white/60" strokeWidth={1.7} />
                Move Right
              </button>
            </>
          ) : (
            contextMenu.entry.exePath && (
              <button
                type="button"
                onClick={() => {
                  pinExternalApp({
                    id: `pin:${(contextMenu.entry.exe || contextMenu.entry.exePath || '').toLowerCase()}`,
                    name: contextMenu.entry.name,
                    targetPath: contextMenu.entry.exePath!,
                    exe: contextMenu.entry.exe,
                    iconPath: contextMenu.entry.iconPath ?? undefined,
                  });
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/95 transition hover:bg-white/12"
              >
                <Pin className="h-3.5 w-3.5 text-white/80" strokeWidth={1.7} />
                Pin to Dock
              </button>
            )
          )}

          {contextMenu.entry.exePath && (
            <button
              type="button"
              onClick={() => {
                if (oos) {
                  void oos.system
                    .launchApp(
                      contextMenu.entry.pinnedExternal?.targetPath ?? contextMenu.entry.exePath!,
                      contextMenu.entry.pinnedExternal?.arguments,
                      contextMenu.entry.pinnedExternal?.workingDir
                    )
                    .catch(() => {});
                }
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/85 transition hover:bg-white/12"
            >
              <ExternalLink className="h-3.5 w-3.5 text-white/60" strokeWidth={1.7} />
              Open New Window
            </button>
          )}

          {contextMenu.entry.windows.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                handleCloseWindow(e, contextMenu.entry.windows[0].hwnd);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[#ff8b85] transition hover:bg-white/12"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              Close Window
            </button>
          )}
        </div>
      )}

      {/* 3px × 92px Auto-Dissolved Glass Bottom Edge Thread (Hover to Summon!) */}
      <div
        ref={threadRef}
        onMouseEnter={handleSummonEnter}
        className="pointer-events-auto fixed bottom-0 left-1/2 z-40 flex h-[22px] w-[180px] -translate-x-1/2 cursor-pointer items-end justify-center pb-[6px]"
        style={{
          pointerEvents: isTucked && !dockSummoned ? 'auto' : 'none',
        }}
      >
        <div
          className="h-[3px] w-[92px] rounded-full transition-all duration-300"
          style={{
            background: 'rgba(244, 245, 248, 0.38)',
            boxShadow: '0 0 12px rgba(255, 255, 255, 0.28)',
            opacity: isTucked && !dockSummoned ? 1 : 0,
            transform: isTucked && !dockSummoned ? 'scaleX(1)' : 'scaleX(0.6)',
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        />
      </div>

      {/* Main Floating Cosine-Wave Smoked Obsidian Dock (1 crisp icon per app) */}
      <nav
        ref={dockRef}
        aria-label="O-OS Dock"
        onMouseEnter={handleSummonEnter}
        onMouseMove={(e) => solver.setPointerX(e.clientX)}
        onMouseLeave={handleSummonLeave}
        onDragOver={handleDockDragOver}
        onDragLeave={handleDockDragLeave}
        onDrop={handleDockDrop}
        className="dock-pill relative flex items-end gap-2 rounded-[22px] px-3 py-2"
        style={{
          pointerEvents: isDockVisible ? 'auto' : 'none',
          opacity: isDockVisible ? 1 : 0,
          borderColor: dragOverDock ? 'rgba(255, 255, 255, 0.48)' : undefined,
          transform: isDockVisible
            ? 'translate3d(0, 0, 0) scale(1)'
            : 'translate3d(0, 64px, 0) scale(0.92)',
          filter: isDockVisible ? 'blur(0px)' : 'blur(6px)',
          transition:
            'opacity 380ms cubic-bezier(0.16, 1, 0.3, 1), transform 460ms cubic-bezier(0.16, 1, 0.3, 1), filter 360ms cubic-bezier(0.16, 1, 0.3, 1), border-color 180ms ease',
        }}
      >
        {/* Pinned Apps (O-OS native + pinned external Windows apps) */}
        {pinnedEntries.map((entry) => {
          const isHovered = hoveredKey === entry.key && !pickerOpen && !contextMenu;
          return (
            <DockSlotItem
              key={entry.key}
              id={entry.key}
              widthPx={slotSizePx}
              solver={solver}
              onMouseEnter={() => handleSlotEnter(entry.key)}
              popover={
                <div
                  className="glass pointer-events-none absolute bottom-[62px] left-1/2 z-50 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-medium text-white/95"
                  style={{
                    opacity: isHovered ? 1 : 0,
                    transform: isHovered
                      ? 'translate(-50%, 0) scale(1)'
                      : 'translate(-50%, 6px) scale(0.95)',
                    transition:
                      'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  {entry.name}
                </div>
              }
              indicator={
                <div className="flex h-[8px] items-center justify-center">
                  {entry.isForeground ? (
                    <span
                      className="h-[3.5px] w-3.5 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.95)]"
                      title="Active window"
                    />
                  ) : entry.status === 'active' ? (
                    <span
                      className="h-[4px] w-[4px] rounded-full bg-white/90"
                      title="Running"
                    />
                  ) : entry.status === 'minimized' ? (
                    <span
                      className="h-[4px] w-[4px] rounded-full bg-amber-300/90"
                      title="Minimized"
                    />
                  ) : null}
                </div>
              }
            >
              <button
                type="button"
                onClick={() => handleEntryClick(entry)}
                onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                className="block cursor-pointer outline-none"
                aria-label={entry.name}
                title={`${entry.name} (Right-click for options)`}
              >
                <AppIconTile
                  name={entry.name}
                  nativeId={entry.nativeId}
                  iconPath={entry.iconPath}
                  sizeClass="w-[40px] h-[40px]"
                  roundedClass="rounded-[12px]"
                />
              </button>
            </DockSlotItem>
          );
        })}

        {/* Crisp 1px vertical divider between pinned apps and unpinned running Windows apps */}
        {pinnedEntries.length > 0 && runningUnpinnedEntries.length > 0 && (
          <div className="mx-0.5 mb-[8px] h-7 w-px shrink-0 bg-white/22" />
        )}

        {/* Unpinned Running Windows Apps (strictly 1 icon per app) */}
        {runningUnpinnedEntries.map((entry) => {
          const isHovered = hoveredKey === entry.key && !pickerOpen && !contextMenu;
          return (
            <DockSlotItem
              key={entry.key}
              id={entry.key}
              widthPx={slotSizePx}
              solver={solver}
              onMouseEnter={() => handleSlotEnter(entry.key)}
              popover={
                <div
                  className="glass pointer-events-none absolute bottom-[62px] left-1/2 z-50 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-medium text-white/95"
                  style={{
                    opacity: isHovered ? 1 : 0,
                    transform: isHovered
                      ? 'translate(-50%, 0) scale(1)'
                      : 'translate(-50%, 6px) scale(0.95)',
                    transition:
                      'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  {entry.name}
                </div>
              }
              indicator={
                <div className="flex h-[8px] items-center justify-center">
                  {entry.isForeground ? (
                    <span
                      className="h-[3.5px] w-3.5 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.95)]"
                      title="Active window"
                    />
                  ) : entry.status === 'active' ? (
                    <span
                      className="h-[4px] w-[4px] rounded-full bg-white/90"
                      title="Running"
                    />
                  ) : entry.status === 'minimized' ? (
                    <span
                      className="h-[4px] w-[4px] rounded-full bg-amber-300/90"
                      title="Minimized"
                    />
                  ) : null}
                </div>
              }
            >
              <button
                type="button"
                onClick={() => handleEntryClick(entry)}
                onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                className="block cursor-pointer outline-none"
                aria-label={entry.name}
                title={`${entry.name} (Right-click to pin)`}
              >
                <AppIconTile
                  name={entry.name}
                  nativeId={entry.nativeId}
                  iconPath={entry.iconPath}
                  sizeClass="w-[40px] h-[40px]"
                  roundedClass="rounded-[12px]"
                />
              </button>
            </DockSlotItem>
          );
        })}

        {/* Effortless "+ Add App to Dock" Trigger */}
        <div className="mx-0.5 mb-[8px] h-7 w-px shrink-0 bg-white/22" />
        <DockSlotItem
          id="dock:add-app"
          widthPx={slotSizePx}
          solver={solver}
          onMouseEnter={() => handleSlotEnter('dock:add-app')}
          popover={
            <div
              className="glass pointer-events-none absolute bottom-[62px] left-1/2 z-50 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-medium text-white/95"
              style={{
                opacity: hoveredKey === 'dock:add-app' && !pickerOpen ? 1 : 0,
                transform:
                  hoveredKey === 'dock:add-app' && !pickerOpen
                    ? 'translate(-50%, 0) scale(1)'
                    : 'translate(-50%, 6px) scale(0.95)',
                transition:
                  'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              Pin Apps to Dock
            </div>
          }
          indicator={<div className="h-[8px]" />}
        >
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              setPickerOpen((v) => !v);
            }}
            className={`flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-[12px] border transition outline-none ${
              pickerOpen
                ? 'border-white/35 bg-white/22 text-white'
                : 'border-white/22 bg-white/[0.12] text-white/92 hover:border-white/34 hover:bg-white/[0.18] hover:text-white'
            }`}
            aria-label="Pin apps to Dock"
            title="Pin Apps to Dock"
          >
            <Plus className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </DockSlotItem>
      </nav>
    </div>
  );
}

function DockSlotItem({
  id,
  widthPx,
  solver,
  onMouseEnter,
  popover,
  indicator,
  children,
}: {
  id: string;
  widthPx: number;
  solver: CosineDockSolver;
  onMouseEnter: () => void;
  popover: React.ReactNode;
  indicator: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const iconRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    solver.register(id, slotRef.current, iconRef.current);
    return () => solver.unregister(id);
  }, [solver, id]);

  return (
    <div
      ref={slotRef}
      onMouseEnter={onMouseEnter}
      className="relative flex h-[50px] flex-col items-center justify-end"
      style={{ width: `${widthPx}px` }}
    >
      {popover}
      <div ref={iconRef} className="origin-bottom will-change-transform">
        {children}
      </div>
      {indicator}
    </div>
  );
}
