import React, { useCallback, useEffect, useState } from 'react';
import { Minus, X } from 'lucide-react';
import type { WindowInfo, WorkspaceId } from '@shared/ipc-types';
import { AppIconTile, cleanExeLabel, getOos, toAssetUrl } from '../lib/oos-helpers';

const FALLBACK_WINDOWS: WindowInfo[] = [
  {
    hwnd: '0x2001',
    title: 'O-OS — Visual Studio Code',
    exe: 'Code.exe',
    pid: 4120,
    isMinimized: false,
    isMaximized: false,
    isFullscreen: false,
    isVisible: true,
    isForeground: true,
    rect: { x: 12, y: 36, w: 940, h: 980 },
    workspaceId: 'work',
  },
  {
    hwnd: '0x2002',
    title: 'Architecture Notes — Study',
    exe: 'Obsidian.exe',
    pid: 5190,
    isMinimized: false,
    isMaximized: false,
    isFullscreen: false,
    isVisible: true,
    rect: { x: 964, y: 36, w: 940, h: 980 },
    workspaceId: 'study',
  },
  {
    hwnd: '0x2003',
    title: 'YouTube Music — Midnight City',
    exe: 'chrome.exe',
    pid: 6200,
    isMinimized: true,
    isMaximized: false,
    isFullscreen: false,
    isVisible: true,
    rect: { x: 0, y: 28, w: 1920, h: 1052 },
    workspaceId: 'chill',
  },
];

function workspaceBadge(id?: WorkspaceId): string {
  if (id === 'study') return 'WS 2 · Study';
  if (id === 'chill') return 'WS 3 · Chill';
  return 'WS 1 · Work';
}

export function AltTabSwitcher(): React.ReactElement {
  const oos = getOos();

  const [entered, setEntered] = useState(false);
  const [windows, setWindows] = useState<WindowInfo[]>(() => (oos ? [] : FALLBACK_WINDOWS));
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const closeSwitcher = useCallback(() => {
    if (oos) {
      void oos.shell.closeOverlay('alt-tab').catch(() => {});
    }
  }, [oos]);

  const hydrate = useCallback(() => {
    if (!oos) return;
    void oos.windows
      .list({ includeThumbnails: true, includeMinimized: true })
      .then((list) => {
        setWindows(list);
        setSelectedIndex(list.length > 1 ? 1 : 0);
        for (const win of list) {
          if (win.thumbnailDataUrl) {
            setThumbs((prev) => ({ ...prev, [win.hwnd]: win.thumbnailDataUrl! }));
          } else {
            void oos.windows
              .getThumbnail(win.hwnd)
              .then((url) => {
                if (url) setThumbs((prev) => ({ ...prev, [win.hwnd]: url }));
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});
  }, [oos]);

  useEffect(() => {
    hydrate();
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [hydrate]);

  const activateWindow = useCallback(
    async (win: WindowInfo | undefined) => {
      if (!win) {
        closeSwitcher();
        return;
      }
      if (oos) {
        if (win.workspaceId) {
          await oos.shell.switchWorkspace(win.workspaceId).catch(() => {});
        }
        if (win.isMinimized) {
          await oos.windows.restore(win.hwnd).catch(() => {});
        }
        await oos.windows.focus(win.hwnd).catch(() => {});
      }
      closeSwitcher();
    },
    [oos, closeSwitcher]
  );

  const handleCloseWindow = useCallback(
    (win: WindowInfo) => {
      setWindows((prev) => {
        const next = prev.filter((w) => w.hwnd !== win.hwnd);
        setSelectedIndex((i) => Math.min(i, Math.max(0, next.length - 1)));
        return next;
      });
      if (oos) {
        void oos.windows.close(win.hwnd).catch(() => {});
      }
    },
    [oos]
  );

  const handleToggleMinimize = useCallback(
    (win: WindowInfo) => {
      const nextMin = !win.isMinimized;
      setWindows((prev) =>
        prev.map((w) => (w.hwnd === win.hwnd ? { ...w, isMinimized: nextMin } : w))
      );
      if (oos) {
        if (nextMin) {
          void oos.windows.minimize(win.hwnd).catch(() => {});
        } else {
          void oos.windows.restore(win.hwnd).catch(() => {});
        }
      }
    },
    [oos]
  );

  useEffect(() => {
    if (!oos) return;
    const unsubs = [
      oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
        if (view !== 'alt-tab') return;
        if (visible) {
          hydrate();
          setEntered(false);
          requestAnimationFrame(() => setEntered(true));
        } else {
          setEntered(false);
        }
      }),
      oos.onEvent('shortcut.triggered', ({ action }) => {
        if (action === 'alt_tab') {
          setSelectedIndex((i) => (windows.length > 0 ? (i + 1) % windows.length : 0));
        } else if (action === 'alt_tab_reverse') {
          setSelectedIndex((i) =>
            windows.length > 0 ? (i - 1 + windows.length) % windows.length : 0
          );
        }
      }),
      oos.onEvent('window.listChanged', ({ windows: next }) => {
        setWindows(next);
        setSelectedIndex((i) => Math.min(i, Math.max(0, next.length - 1)));
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [oos, hydrate, windows.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSwitcher();
        return;
      }
      if (windows.length === 0) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          setSelectedIndex((i) => (i - 1 + windows.length) % windows.length);
        } else {
          setSelectedIndex((i) => (i + 1) % windows.length);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % windows.length);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + windows.length) % windows.length);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        void activateWindow(windows[selectedIndex]);
        return;
      }
      if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        const target = windows[selectedIndex];
        if (target) handleCloseWindow(target);
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const target = windows[selectedIndex];
        if (target) handleToggleMinimize(target);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [windows, selectedIndex, activateWindow, closeSwitcher, handleCloseWindow, handleToggleMinimize]);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeSwitcher();
      }}
      className="flex h-full w-full items-center justify-center bg-black/42 p-6 backdrop-blur-md select-none"
      style={{
        opacity: entered ? 1 : 0,
        transition: 'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <div
        className="glass w-full max-w-4xl space-y-4 rounded-[26px] p-5"
        style={{
          transform: entered ? 'scale(1)' : 'scale(0.96)',
          transition: 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <div className="flex items-center justify-between px-1 text-[12px]">
          <span className="font-medium text-white/75">
            Visual Window Switcher · All Workspaces
          </span>
          <div className="mono flex items-center gap-3 text-[11px] text-white/45">
            <span>Tab / ←→ Select</span>
            <span>W Close</span>
            <span>M Minimize</span>
            <span>↵ Focus</span>
          </div>
        </div>

        {windows.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-white/42">
            No open application windows
          </div>
        ) : (
          <div className="grid max-h-[62vh] grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {windows.map((win, idx) => {
              const selected = idx === selectedIndex;
              const thumbSrc = thumbs[win.hwnd] || toAssetUrl(win.thumbnailDataUrl);
              const appLabel = cleanExeLabel(win.exe);

              return (
                <div
                  key={win.hwnd}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => void activateWindow(win)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void activateWindow(win);
                  }}
                  className={`group cursor-pointer space-y-2.5 rounded-2xl border p-3 text-left transition ${
                    selected
                      ? 'border-white/30 bg-white/[0.12] shadow-[0_14px_34px_rgba(0,0,0,0.45)]'
                      : 'border-white/[0.07] bg-white/[0.04] hover:border-white/16 hover:bg-white/[0.08]'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <AppIconTile
                        name={appLabel}
                        iconPath={win.iconPath}
                        sizeClass="w-6 h-6"
                        roundedClass="rounded-[7px]"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-medium text-white/94">
                          {win.title || appLabel}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-white/42">
                          <span className="truncate">{appLabel}</span>
                          {win.isMinimized && (
                            <span className="mono rounded-full bg-white/10 px-1.5 text-[10px] text-white/65">
                              Min
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleMinimize(win);
                        }}
                        className="rounded-md p-1 text-white/40 transition hover:bg-white/14 hover:text-white"
                        title={win.isMinimized ? 'Restore (M)' : 'Minimize (M)'}
                      >
                        <Minus className="h-3 w-3" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseWindow(win);
                        }}
                        className="rounded-md p-1 text-white/40 transition hover:bg-white/14 hover:text-white"
                        title="Close window (W)"
                      >
                        <X className="h-3 w-3" strokeWidth={1.8} />
                      </button>
                    </div>
                  </div>

                  {/* Live PrintWindow Thumbnail Frame */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-white/[0.09] bg-[#0a0d15]">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={win.title}
                        className={`h-full w-full object-cover transition ${
                          win.isMinimized ? 'opacity-60' : 'opacity-100'
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col justify-center gap-2 p-4">
                        <div className="h-2 w-16 rounded bg-white/25" />
                        <div className="h-2 w-28 rounded bg-white/14" />
                        <div className="h-2 w-20 rounded bg-white/10" />
                      </div>
                    )}
                    <span className="mono absolute right-2 bottom-2 rounded-full border border-white/12 bg-black/65 px-2 py-0.5 text-[10px] text-white/75 backdrop-blur-md">
                      {workspaceBadge(win.workspaceId)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
