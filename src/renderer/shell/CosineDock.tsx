import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  NativeAppViewName,
  WindowInfo,
  WindowLayoutMode,
} from '@shared/ipc-types';
import { DEFAULT_SETTINGS, type OosSettings } from '@shared/settings-schema';
import { CosineDockSolver } from '../lib/spring';
import {
  AppIconTile,
  cleanExeLabel,
  getOos,
  NATIVE_OOS_APPS,
  type NativeDockAppId,
  toAssetUrl,
} from '../lib/oos-helpers';

interface DockEntry {
  key: string;
  name: string;
  nativeId?: NativeDockAppId;
  exe?: string;
  exePath?: string;
  iconPath?: string | null;
  windows: WindowInfo[];
  status: 'active' | 'minimized' | 'idle';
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

export function CosineDock(): React.ReactElement {
  const oos = getOos();

  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);
  const [windows, setWindows] = useState<WindowInfo[]>(() => (oos ? [] : FALLBACK_WINDOWS));
  const [layoutMode, setLayoutMode] = useState<WindowLayoutMode>('desktop');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dockSummoned, setDockSummoned] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [iconCache, setIconCache] = useState<Record<string, string>>({});

  const solver = useMemo(
    () =>
      new CosineDockSolver({
        lerp: 0.2,
        influenceRadius: 125,
        maxScale: DEFAULT_SETTINGS.dockMagnification,
        maxLift: 22,
      }),
    []
  );
  const dockRef = useRef<HTMLElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const summonLeaveTimerRef = useRef<number | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
  const requestedIconsRef = useRef<Set<string>>(new Set());
  const ignoringMouseRef = useRef<boolean>(false);

  useEffect(() => {
    solver.setMaxScale(settings.dockMagnification);
  }, [solver, settings.dockMagnification]);

  useEffect(() => {
    solver.setPaused(isFullscreen);
  }, [solver, isFullscreen]);

  useEffect(() => {
    return () => {
      solver.dispose();
      if (summonLeaveTimerRef.current !== null) {
        window.clearTimeout(summonLeaveTimerRef.current);
      }
      if (hoverClearTimerRef.current !== null) {
        window.clearTimeout(hoverClearTimerRef.current);
      }
    };
  }, []);

  // Hydrate live windows, settings, layout mode & fullscreen state
  useEffect(() => {
    if (!oos) return;

    void oos.shell.getSettings().then(setSettings).catch(() => {});
    void oos.windows
      .list({ includeMinimized: true, includeThumbnails: false })
      .then(setWindows)
      .catch(() => {});
    void oos.system
      .getFullscreenState()
      .then((fs) => setIsFullscreen(fs.isFullscreen))
      .catch(() => {});

    const unsubs = [
      oos.onEvent('settings.changed', setSettings),
      oos.onEvent('window.listChanged', ({ windows: next }) => setWindows(next)),
      oos.onEvent('window.foreground', (fg) => {
        setWindows((prev) =>
          prev.map((w) => ({ ...w, isForeground: w.hwnd === fg.hwnd }))
        );
      }),
      oos.onEvent('window.minimized', ({ hwnd, isMinimized }) => {
        setWindows((prev) =>
          prev.map((w) => (w.hwnd === hwnd ? { ...w, isMinimized } : w))
        );
      }),
      oos.onEvent('layout.changed', ({ mode }) => {
        setLayoutMode(mode);
        if (mode === 'desktop' || mode === 'minimized') {
          setDockSummoned(false);
        }
      }),
      oos.onEvent('system.fullscreenChanged', ({ isFullscreen: fs }) => {
        setIsFullscreen(fs);
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [oos]);

  // Lazily extract 256x256 Jumbo icons for running Windows apps missing iconPath
  useEffect(() => {
    if (!oos) return;
    for (const win of windows) {
      if (win.iconPath || !win.exePath) continue;
      if (requestedIconsRef.current.has(win.exePath)) continue;
      requestedIconsRef.current.add(win.exePath);
      const target = win.exePath;
      void oos.system
        .extractIcon(target)
        .then((extracted) => {
          if (extracted) {
            setIconCache((prev) => ({ ...prev, [target]: extracted }));
          }
        })
        .catch(() => {});
    }
  }, [oos, windows]);

  // Capture live window thumbnails lazily when hovering an app or for minimized tray items
  const requestThumbnail = useCallback(
    (hwnd: string) => {
      if (!oos) return;
      void oos.windows
        .getThumbnail(hwnd)
        .then((dataUrl) => {
          if (dataUrl) {
            setThumbnails((prev) => (prev[hwnd] === dataUrl ? prev : { ...prev, [hwnd]: dataUrl }));
          }
        })
        .catch(() => {});
    },
    [oos]
  );

  // Build unified Dock entries: pinned native O-OS apps + running Windows apps
  const { dockEntries, minimizedWindows } = useMemo(() => {
    const entries: DockEntry[] = [];
    const nativePinnedIds: NativeDockAppId[] =
      settings.pinnedDockApps.length > 0
        ? (settings.pinnedDockApps.filter((id): id is NativeDockAppId =>
            NATIVE_OOS_APPS.some((a) => a.id === id)
          ) as NativeDockAppId[])
        : ['finder', 'notes', 'calculator', 'activity-settings', 'launchpad'];

    const pinnedNativeSet = new Set<string>(nativePinnedIds);

    for (const id of nativePinnedIds) {
      const spec = NATIVE_OOS_APPS.find((a) => a.id === id);
      if (!spec) continue;
      entries.push({
        key: `native:${id}`,
        name: spec.name,
        nativeId: id,
        windows: [],
        status: 'idle',
      });
    }

    // Group non-O-OS Windows by exe name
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

    groups.forEach((groupWins, exeLower) => {
      const primary = groupWins[0];
      const hasVisible = groupWins.some((w) => !w.isMinimized);
      const anyMinimized = groupWins.some((w) => w.isMinimized);
      const resolvedIcon =
        primary.iconPath || (primary.exePath ? iconCache[primary.exePath] : undefined);

      entries.push({
        key: `exe:${exeLower}`,
        name: cleanExeLabel(primary.exe),
        exe: primary.exe,
        exePath: primary.exePath,
        iconPath: resolvedIcon,
        windows: groupWins,
        status: hasVisible ? 'active' : anyMinimized ? 'minimized' : 'idle',
      });
    });

    const minWins = windows.filter((w) => w.isMinimized);
    return { dockEntries: entries, minimizedWindows: minWins };
  }, [settings.pinnedDockApps, windows, iconCache]);

  // Pre-fetch thumbnails for minimized windows in the right-side tray
  useEffect(() => {
    for (const win of minimizedWindows) {
      if (!win.thumbnailDataUrl && !thumbnails[win.hwnd]) {
        requestThumbnail(win.hwnd);
      }
    }
  }, [minimizedWindows, thumbnails, requestThumbnail]);

  // Smart Auto-Dissolve in Split View or Maximized mode
  const isTucked =
    settings.dockAutoDissolve &&
    (layoutMode === 'split' || layoutMode === 'maximized');
  const isDockVisible = !isTucked || dockSummoned;

  // Transparent click-through coordination so corners & upper region never block clicks
  useEffect(() => {
    if (!oos) return;
    const setIgnore = (ignore: boolean) => {
      if (ignoringMouseRef.current === ignore) return;
      ignoringMouseRef.current = ignore;
      void oos.appWindow.setIgnoreMouseEvents(ignore, true).catch(() => {});
    };

    const onMouseMove = (e: MouseEvent) => {
      const dockRect = dockRef.current?.getBoundingClientRect();
      const threadRect = threadRef.current?.getBoundingClientRect();

      const overThread =
        threadRect &&
        e.clientX >= threadRect.left - 36 &&
        e.clientX <= threadRect.right + 36 &&
        e.clientY >= threadRect.top - 12;

      const overDockOrPopover =
        isDockVisible &&
        dockRect &&
        e.clientX >= dockRect.left - 18 &&
        e.clientX <= dockRect.right + 18 &&
        e.clientY >= dockRect.top - (hoveredKey ? 185 : 28);

      setIgnore(!(overThread || overDockOrPopover));
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      setIgnore(false);
    };
  }, [oos, isDockVisible, hoveredKey]);

  const handleSummonEnter = () => {
    if (summonLeaveTimerRef.current !== null) {
      window.clearTimeout(summonLeaveTimerRef.current);
      summonLeaveTimerRef.current = null;
    }
    if (!dockSummoned) {
      setDockSummoned(true);
      if (oos) void oos.shell.setDockHovered(true).catch(() => {});
    }
  };

  const handleSummonLeave = () => {
    solver.setPointerX(null);
    if (hoverClearTimerRef.current !== null) window.clearTimeout(hoverClearTimerRef.current);
    hoverClearTimerRef.current = window.setTimeout(() => setHoveredKey(null), 160);

    if (isTucked) {
      if (summonLeaveTimerRef.current !== null) {
        window.clearTimeout(summonLeaveTimerRef.current);
      }
      summonLeaveTimerRef.current = window.setTimeout(() => {
        setDockSummoned(false);
        if (oos) void oos.shell.setDockHovered(false).catch(() => {});
      }, 280);
    }
  };

  const handleSlotEnter = (entry: DockEntry) => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
    setHoveredKey(entry.key);
    for (const w of entry.windows) {
      requestThumbnail(w.hwnd);
    }
  };

  const handleEntryClick = (entry: DockEntry) => {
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
      const target = entry.windows[0];
      if (!oos) return;
      if (target.isMinimized) {
        void oos.windows.restore(target.hwnd).then(() => oos.windows.focus(target.hwnd)).catch(() => {});
      } else {
        void oos.windows.focus(target.hwnd).catch(() => {});
      }
      return;
    }

    if (entry.exePath && oos) {
      void oos.system.launchApp(entry.exePath).catch(() => {});
    }
  };

  const handleRestoreWindow = (e: React.MouseEvent, win: WindowInfo) => {
    e.stopPropagation();
    if (!oos) {
      setWindows((prev) =>
        prev.map((w) => (w.hwnd === win.hwnd ? { ...w, isMinimized: false } : w))
      );
      return;
    }
    if (win.isMinimized) {
      void oos.windows.restore(win.hwnd).then(() => oos.windows.focus(win.hwnd)).catch(() => {});
    } else {
      void oos.windows.focus(win.hwnd).catch(() => {});
    }
    setHoveredKey(null);
  };

  const handleCloseWindow = (e: React.MouseEvent, hwnd: string) => {
    e.stopPropagation();
    setWindows((prev) => prev.filter((w) => w.hwnd !== hwnd));
    if (oos) {
      void oos.windows.close(hwnd).catch(() => {});
    }
  };

  if (isFullscreen) {
    return <div className="pointer-events-none h-full w-full opacity-0" />;
  }

  const slotSizePx = Math.max(36, Math.min(54, settings.dockIconSizePx || 44));

  return (
    <div
      className="pointer-events-none relative flex h-full w-full items-end justify-center pb-3 select-none"
    >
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

      {/* Main Floating Cosine-Wave Glass Dock + Right-Side Minimized Thumbnail Tray */}
      <nav
        ref={dockRef}
        aria-label="O-OS Dock"
        onMouseEnter={handleSummonEnter}
        onMouseMove={(e) => solver.setPointerX(e.clientX)}
        onMouseLeave={handleSummonLeave}
        className="dock-pill relative flex items-end gap-2 rounded-[22px] px-3 py-2"
        style={{
          pointerEvents: isDockVisible ? 'auto' : 'none',
          opacity: isDockVisible ? 1 : 0,
          transform: isDockVisible
            ? 'translate3d(0, 0, 0) scale(1)'
            : 'translate3d(0, 64px, 0) scale(0.92)',
          filter: isDockVisible ? 'blur(0px)' : 'blur(6px)',
          transition:
            'opacity 380ms cubic-bezier(0.16, 1, 0.3, 1), transform 460ms cubic-bezier(0.16, 1, 0.3, 1), filter 360ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {dockEntries.map((entry) => {
          const isHovered = hoveredKey === entry.key;
          return (
            <DockSlotItem
              key={entry.key}
              id={entry.key}
              widthPx={slotSizePx}
              solver={solver}
              onMouseEnter={() => handleSlotEnter(entry)}
              popover={
                entry.windows.length > 0 ? (
                  <div
                    className="glass absolute bottom-[66px] left-1/2 z-50 w-[290px] max-w-[340px] space-y-2 rounded-[20px] p-2.5 text-[12px]"
                    style={{
                      opacity: isHovered ? 1 : 0,
                      pointerEvents: isHovered ? 'auto' : 'none',
                      transform: isHovered
                        ? 'translate(-50%, 0) scale(1)'
                        : 'translate(-50%, 8px) scale(0.96)',
                      transition:
                        'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1), transform 240ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  >
                    <div className="flex items-center justify-between px-1">
                      <span className="truncate font-medium text-white/92">{entry.name}</span>
                      <span className="mono text-[11px] text-white/42">
                        {entry.windows.length} {entry.windows.length === 1 ? 'win' : 'wins'}
                      </span>
                    </div>
                    <div
                      className={`grid gap-2 ${
                        entry.windows.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {entry.windows.slice(0, 4).map((win) => {
                        const previewSrc =
                          thumbnails[win.hwnd] || toAssetUrl(win.thumbnailDataUrl);
                        return (
                          <div
                            key={win.hwnd}
                            role="button"
                            tabIndex={0}
                            onClick={(e) => handleRestoreWindow(e, win)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleRestoreWindow(
                                  e as unknown as React.MouseEvent,
                                  win
                                );
                              }
                            }}
                            className="group/card cursor-pointer space-y-1.5 rounded-xl border border-white/[0.09] bg-white/[0.05] p-1.5 transition hover:border-white/25 hover:bg-white/[0.10]"
                          >
                            <div className="flex items-center justify-between gap-1 px-0.5">
                              <span className="truncate text-[11px] text-white/85">
                                {win.title || entry.name}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleCloseWindow(e, win.hwnd)}
                                className="rounded p-0.5 text-white/38 transition hover:bg-white/15 hover:text-white"
                                title="Close window"
                              >
                                <X className="h-3 w-3" strokeWidth={1.8} />
                              </button>
                            </div>
                            <div className="aspect-[16/10] w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#0a0d15]">
                              {previewSrc ? (
                                <img
                                  src={previewSrc}
                                  alt={win.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full flex-col justify-center gap-1.5 p-2.5">
                                  <div className="h-1.5 w-12 rounded bg-white/25" />
                                  <div className="h-1.5 w-20 rounded bg-white/12" />
                                  <div className="h-1.5 w-14 rounded bg-white/10" />
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div
                    className="glass pointer-events-none absolute bottom-[62px] left-1/2 z-50 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] text-white/92"
                    style={{
                      opacity: isHovered ? 1 : 0,
                      transform: isHovered
                        ? 'translate(-50%, 0) scale(1)'
                        : 'translate(-50%, 6px) scale(0.95)',
                      transition:
                        'opacity 200ms cubic-bezier(0.16, 1, 0.3, 1), transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  >
                    {entry.name}
                  </div>
                )
              }
              indicator={
                entry.status === 'active' ? (
                  <span
                    className="mt-1 h-[2.5px] w-2.5 rounded-full bg-white/92"
                    style={{ boxShadow: '0 0 8px rgba(255, 255, 255, 0.72)' }}
                    title="Active"
                  />
                ) : entry.status === 'minimized' ? (
                  <span
                    className="mt-1 h-[5px] w-[5px] rounded-full border border-white/70 bg-transparent"
                    title="Minimized"
                  />
                ) : (
                  <span className="mt-1 h-[2.5px] w-1" />
                )
              }
            >
              <button
                type="button"
                onClick={() => handleEntryClick(entry)}
                className="block cursor-pointer outline-none"
                aria-label={entry.name}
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

        {/* Authentic Right-Side Minimized Window Thumbnail Tray */}
        {minimizedWindows.length > 0 && (
          <>
            <div className="mx-1 mb-2 h-8 w-px shrink-0 bg-white/15" />
            {minimizedWindows.slice(0, 6).map((win) => {
              const key = `min:${win.hwnd}`;
              const isHovered = hoveredKey === key;
              const thumbSrc =
                thumbnails[win.hwnd] || toAssetUrl(win.thumbnailDataUrl);

              return (
                <DockSlotItem
                  key={key}
                  id={key}
                  widthPx={52}
                  solver={solver}
                  onMouseEnter={() => {
                    if (hoverClearTimerRef.current !== null) {
                      window.clearTimeout(hoverClearTimerRef.current);
                    }
                    setHoveredKey(key);
                    requestThumbnail(win.hwnd);
                  }}
                  popover={
                    <div
                      className="glass pointer-events-none absolute bottom-[62px] left-1/2 z-50 max-w-[220px] truncate whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] text-white/92"
                      style={{
                        opacity: isHovered ? 1 : 0,
                        transform: isHovered
                          ? 'translate(-50%, 0) scale(1)'
                          : 'translate(-50%, 6px) scale(0.95)',
                        transition:
                          'opacity 200ms cubic-bezier(0.16, 1, 0.3, 1), transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      {win.title || cleanExeLabel(win.exe)} · Restore
                    </div>
                  }
                  indicator={
                    <span
                      className="mt-1 h-[5px] w-[5px] rounded-full border border-white/65 bg-transparent"
                      title="Minimized window"
                    />
                  }
                >
                  <button
                    type="button"
                    onClick={(e) => handleRestoreWindow(e, win)}
                    className="relative flex h-[36px] w-[48px] cursor-pointer flex-col justify-center overflow-hidden rounded-[9px] border border-white/20 bg-[#121622] shadow-[0_8px_18px_rgba(0,0,0,0.5)] outline-none"
                    title={`Restore ${win.title || cleanExeLabel(win.exe)}`}
                  >
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={win.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col gap-1 p-1.5">
                        <span className="h-1 w-6 rounded bg-white/35" />
                        <span className="h-1 w-8 rounded bg-white/20" />
                        <span className="h-1 w-5 rounded bg-white/14" />
                      </div>
                    )}
                    {(win.iconPath || (win.exePath && iconCache[win.exePath])) && (
                      <img
                        src={
                          toAssetUrl(
                            win.iconPath || (win.exePath ? iconCache[win.exePath] : null)
                          ) ?? undefined
                        }
                        alt=""
                        className="absolute right-1 bottom-1 h-3.5 w-3.5 rounded-[3px] bg-black/60 object-contain p-[1px]"
                      />
                    )}
                  </button>
                </DockSlotItem>
              );
            })}
          </>
        )}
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
      className="relative flex h-[48px] flex-col items-center justify-end"
      style={{ width: `${widthPx}px` }}
    >
      {popover}
      <div ref={iconRef} className="will-change-transform">
        {children}
      </div>
      {indicator}
    </div>
  );
}
