import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Calculator,
  Clipboard,
  Command,
  Copy,
  Inbox,
  Search,
} from 'lucide-react';
import type {
  ClipboardItem,
  InstalledApp,
  NativeAppViewName,
  PocketItem,
  WindowInfo,
} from '@shared/ipc-types';
import { evaluateMath, fuzzyFilter } from '@shared/math-fuzzy';
import {
  AppIconTile,
  cleanExeLabel,
  getOos,
  NATIVE_OOS_APPS,
  type NativeDockAppId,
} from '../lib/oos-helpers';

type ResultCategory = 'Apps' | 'Windows' | 'Pocket' | 'Clipboard' | 'Commands';

interface SpotlightResult {
  id: string;
  category: ResultCategory;
  title: string;
  subtitle: string;
  searchFields: string[];
  iconPath?: string | null;
  nativeId?: NativeDockAppId;
  run: () => void;
}

const FALLBACK_APPS: InstalledApp[] = [
  { id: 'vscode', name: 'Visual Studio Code', targetPath: 'Code.exe', category: 'Development' },
  { id: 'chrome', name: 'Google Chrome', targetPath: 'chrome.exe', category: 'Browser' },
  { id: 'wt', name: 'Windows Terminal', targetPath: 'wt.exe', category: 'Developer' },
];

export function Spotlight(): React.ReactElement {
  const oos = getOos();

  const [entered, setEntered] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedMath, setCopiedMath] = useState(false);

  const [apps, setApps] = useState<InstalledApp[]>(() => (oos ? [] : FALLBACK_APPS));
  const [windows, setWindows] = useState<WindowInfo[]>([]);
  const [clips, setClips] = useState<ClipboardItem[]>([]);
  const [pocket, setPocket] = useState<PocketItem[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const closeOverlay = useCallback(() => {
    setQuery('');
    setSelectedIndex(0);
    if (oos) {
      void oos.shell.closeOverlay('spotlight').catch(() => {});
    }
  }, [oos]);

  const hydrateData = useCallback(() => {
    if (!oos) return;
    void oos.system.listInstalledApps().then(setApps).catch(() => {});
    void oos.windows.list({ includeMinimized: true }).then(setWindows).catch(() => {});
    void oos.clipboard.list().then(setClips).catch(() => {});
    void oos.pocket.list().then(setPocket).catch(() => {});
  }, [oos]);

  useEffect(() => {
    hydrateData();
    const raf = requestAnimationFrame(() => {
      setEntered(true);
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [hydrateData]);

  useEffect(() => {
    if (!oos) return;
    const unsubs = [
      oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
        if (view !== 'spotlight') return;
        if (visible) {
          setQuery('');
          setSelectedIndex(0);
          setCopiedMath(false);
          hydrateData();
          setEntered(false);
          requestAnimationFrame(() => {
            setEntered(true);
            inputRef.current?.focus();
            inputRef.current?.select();
          });
        } else {
          setEntered(false);
        }
      }),
      oos.onEvent('window.listChanged', ({ windows: next }) => setWindows(next)),
      oos.onEvent('clipboard.listChanged', ({ items }) => setClips(items)),
      oos.onEvent('pocket.changed', ({ items }) => setPocket(items)),
    ];
    return () => unsubs.forEach((u) => u());
  }, [oos, hydrateData]);

  // Live Math & Unit Conversion Hero Card
  const mathEval = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    // Only treat as math when query has an operator, parens, %, leading '=', function call, or unit conversion keyword
    const looksLikeMath =
      trimmed.startsWith('=') ||
      /[+\-*/^×÷%()]/.test(trimmed) ||
      /\b(to|in|of)\b/i.test(trimmed);
    if (!looksLikeMath) return null;
    const res = evaluateMath(trimmed);
    return res.ok ? res : null;
  }, [query]);

  // Unified searchable catalog
  const allEntries = useMemo<SpotlightResult[]>(() => {
    const items: SpotlightResult[] = [];

    // Built-in O-OS Native Apps
    for (const nativeApp of NATIVE_OOS_APPS) {
      items.push({
        id: `native:${nativeApp.id}`,
        category: 'Apps',
        title: `O-OS ${nativeApp.name}`,
        subtitle: `Built-in · ${nativeApp.category}`,
        searchFields: [nativeApp.name, `O-OS ${nativeApp.name}`, nativeApp.category],
        nativeId: nativeApp.id,
        run: () => {
          closeOverlay();
          if (!oos) return;
          if (nativeApp.id === 'launchpad') {
            void oos.shell.openOverlay('launchpad').catch(() => {});
          } else {
            void oos.shell.openNativeApp(nativeApp.id as NativeAppViewName).catch(() => {});
          }
        },
      });
    }

    // Open Windows
    for (const win of windows) {
      const appName = cleanExeLabel(win.exe);
      items.push({
        id: `win:${win.hwnd}`,
        category: 'Windows',
        title: win.title || appName,
        subtitle: `${appName}${win.isMinimized ? ' · Minimized' : ''}${
          win.workspaceId ? ` · ${win.workspaceId}` : ''
        }`,
        searchFields: [win.title || appName, appName, win.exe],
        iconPath: win.iconPath,
        run: () => {
          closeOverlay();
          if (!oos) return;
          if (win.isMinimized) {
            void oos.windows.restore(win.hwnd).then(() => oos.windows.focus(win.hwnd)).catch(() => {});
          } else {
            void oos.windows.focus(win.hwnd).catch(() => {});
          }
        },
      });
    }

    // Installed Windows Apps
    for (const app of apps) {
      if (app.isNativeOos) continue;
      items.push({
        id: `app:${app.id}`,
        category: 'Apps',
        title: app.name,
        subtitle: app.category || 'Application',
        searchFields: [app.name, app.category || '', app.targetPath],
        iconPath: app.iconPath,
        run: () => {
          closeOverlay();
          if (oos) {
            void oos.system
              .launchApp(app.targetPath, app.arguments, app.workingDir)
              .catch(() => {});
          }
        },
      });
    }

    // Drop Pocket Items
    for (const p of pocket) {
      items.push({
        id: `pocket:${p.id}`,
        category: 'Pocket',
        title: p.name,
        subtitle: `Drop Pocket · ${p.kind}`,
        searchFields: [p.name, p.path || '', p.content || ''],
        run: () => {
          closeOverlay();
          if (!oos) return;
          if (p.path) {
            void oos.shell.openNativeApp('quick-look', { filePath: p.path }).catch(() => {});
          } else if (p.content) {
            void oos.clipboard.copyText(p.content).catch(() => {});
          }
        },
      });
    }

    // Clipboard History
    for (const c of clips.slice(0, 15)) {
      items.push({
        id: `clip:${c.id}`,
        category: 'Clipboard',
        title: c.text.replace(/\s+/g, ' ').slice(0, 72),
        subtitle: `Clipboard · ${c.kind} · Copy`,
        searchFields: [c.text, c.kind],
        run: () => {
          if (oos) {
            void oos.clipboard.copyText(c.text).catch(() => {});
          } else if (navigator.clipboard) {
            void navigator.clipboard.writeText(c.text).catch(() => {});
          }
          closeOverlay();
        },
      });
    }

    // System Commands
    const commands: Array<{
      id: string;
      title: string;
      subtitle: string;
      keywords: string;
      run: () => void;
    }> = [
      {
        id: 'cmd:ws-work',
        title: 'Switch to Workspace 1 · Work',
        subtitle: 'Alt+1',
        keywords: 'workspace 1 work switch',
        run: () => {
          closeOverlay();
          void oos?.shell.switchWorkspace('work');
        },
      },
      {
        id: 'cmd:ws-study',
        title: 'Switch to Workspace 2 · Study',
        subtitle: 'Alt+2',
        keywords: 'workspace 2 study switch',
        run: () => {
          closeOverlay();
          void oos?.shell.switchWorkspace('study');
        },
      },
      {
        id: 'cmd:ws-chill',
        title: 'Switch to Workspace 3 · Chill',
        subtitle: 'Alt+3',
        keywords: 'workspace 3 chill switch',
        run: () => {
          closeOverlay();
          void oos?.shell.switchWorkspace('chill');
        },
      },
      {
        id: 'cmd:tile-50',
        title: 'Split View 50 / 50',
        subtitle: 'Tile active windows',
        keywords: 'tile split 50 50 half',
        run: () => {
          closeOverlay();
          void oos?.windows.tile('50/50', 50);
        },
      },
      {
        id: 'cmd:tile-68',
        title: 'Split View 68 / 32 Focus',
        subtitle: 'Tile active windows',
        keywords: 'tile split 68 32 focus',
        run: () => {
          closeOverlay();
          void oos?.windows.tile('68/32', 68);
        },
      },
      {
        id: 'cmd:cc',
        title: 'Open Control Center',
        subtitle: 'Per-App Audio & Glass',
        keywords: 'control center volume mixer audio glass',
        run: () => {
          closeOverlay();
          void oos?.shell.openOverlay('control-center');
        },
      },
      {
        id: 'cmd:wing',
        title: 'Open Utility Wing',
        subtitle: 'Clipboard, OCR, Color, Scratchpad',
        keywords: 'utility wing clipboard scratchpad',
        run: () => {
          closeOverlay();
          void oos?.shell.openOverlay('wing-panel');
        },
      },
      {
        id: 'cmd:ocr',
        title: 'Offline WinRT OCR Snap',
        subtitle: 'Capture screen region to text',
        keywords: 'ocr capture text screenshot',
        run: () => {
          closeOverlay();
          void oos?.system.runOcrCapture();
        },
      },
      {
        id: 'cmd:color',
        title: 'Screen Color Picker',
        subtitle: 'Sample pixel HEX color',
        keywords: 'color picker eyedropper hex',
        run: () => {
          closeOverlay();
          void oos?.system.pickColor();
        },
      },
      {
        id: 'cmd:restore',
        title: 'Emergency Restore Windows Taskbar',
        subtitle: 'Ctrl+Alt+Shift+R',
        keywords: 'emergency restore taskbar workarea reset',
        run: () => {
          closeOverlay();
          void oos?.shell.restoreStockWindows();
        },
      },
    ];

    for (const cmd of commands) {
      items.push({
        id: cmd.id,
        category: 'Commands',
        title: cmd.title,
        subtitle: cmd.subtitle,
        searchFields: [cmd.title, cmd.keywords],
        run: cmd.run,
      });
    }

    return items;
  }, [apps, windows, pocket, clips, oos, closeOverlay]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) {
      return allEntries.slice(0, 10);
    }
    return fuzzyFilter(allEntries, q, (item) => item.searchFields)
      .slice(0, 14)
      .map((hit) => hit.item);
  }, [allEntries, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, filtered.length]);

  const copyMathResult = useCallback(() => {
    if (!mathEval) return;
    if (oos) {
      void oos.clipboard.copyText(mathEval.formatted).catch(() => {});
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(mathEval.formatted).catch(() => {});
    }
    setCopiedMath(true);
    window.setTimeout(() => {
      closeOverlay();
    }, 320);
  }, [mathEval, oos, closeOverlay]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeOverlay();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((i) => (i + 1) % filtered.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((i) => (i - 1 + filtered.length) % filtered.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (mathEval && filtered.length === 0) {
        copyMathResult();
      } else if (filtered[selectedIndex]) {
        filtered[selectedIndex].run();
      } else if (mathEval) {
        copyMathResult();
      }
    }
  };

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-spot-idx="${selectedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeOverlay();
      }}
      onKeyDown={handleKeyDown}
      className="flex h-full w-full items-start justify-center bg-black/32 px-4 pt-[15vh] backdrop-blur-sm select-none"
      style={{
        opacity: entered ? 1 : 0,
        transition: 'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <div
        className="glass w-full max-w-[580px] overflow-hidden rounded-[22px]"
        style={{
          transform: entered ? 'translate3d(0,0,0) scale(1)' : 'translate3d(0,-12px,0) scale(0.97)',
          transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-white/50" strokeWidth={1.8} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps, windows, calculate (24*60, 10km to mi), Pocket, or Clipboard..."
            className="w-full bg-transparent text-[14px] text-white/95 placeholder-white/35 outline-none"
          />
          <span className="mono shrink-0 rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[11px] text-white/45">
            ESC
          </span>
        </div>

        {/* Live Math / Unit Converter Hero Card */}
        {mathEval && (
          <div className="border-b border-white/[0.07] bg-white/[0.03] px-4 py-3">
            <button
              type="button"
              onClick={copyMathResult}
              className="flex w-full items-center justify-between gap-4 rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3 text-left transition hover:bg-white/[0.11]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/85">
                  <Calculator className="h-4 w-4" strokeWidth={1.7} />
                </div>
                <div className="min-w-0">
                  <div className="mono truncate text-[11px] text-white/45">
                    {mathEval.expression} =
                  </div>
                  <div className="mono truncate text-[22px] font-medium tracking-tight text-white">
                    {mathEval.formatted}
                  </div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 text-[12px] text-white/85">
                <Copy className="h-3.5 w-3.5" strokeWidth={1.65} />
                {copiedMath ? 'Copied' : 'Copy'}
              </span>
            </button>
          </div>
        )}

        {/* Filtered Results */}
        <div
          ref={listRef}
          className="max-h-[370px] space-y-0.5 overflow-y-auto p-2 text-[12px]"
        >
          {filtered.length === 0 && !mathEval ? (
            <div className="py-10 text-center text-white/40">
              No matching apps, windows, clipboard items, or commands
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-spot-idx={idx}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => item.run()}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                    active
                      ? 'bg-white/[0.12] text-white'
                      : 'text-white/80 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.nativeId || item.iconPath ? (
                      <AppIconTile
                        name={item.title}
                        nativeId={item.nativeId}
                        iconPath={item.iconPath}
                        sizeClass="w-7 h-7"
                        roundedClass="rounded-[8px]"
                      />
                    ) : (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-white/10 bg-white/[0.06] text-white/70">
                        {item.category === 'Windows' && (
                          <AppWindow className="h-3.5 w-3.5" strokeWidth={1.65} />
                        )}
                        {item.category === 'Pocket' && (
                          <Inbox className="h-3.5 w-3.5" strokeWidth={1.65} />
                        )}
                        {item.category === 'Clipboard' && (
                          <Clipboard className="h-3.5 w-3.5" strokeWidth={1.65} />
                        )}
                        {(item.category === 'Commands' || item.category === 'Apps') && (
                          <Command className="h-3.5 w-3.5" strokeWidth={1.65} />
                        )}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="truncate font-medium text-white/92">{item.title}</div>
                      <div className="truncate text-[11px] text-white/45">{item.subtitle}</div>
                    </div>
                  </div>

                  <span className="mono shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/45">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Key Hints */}
        <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2 text-[11px] text-white/38">
          <div className="flex items-center gap-3">
            <span>
              <span className="mono text-white/60">↑↓</span> Navigate
            </span>
            <span>
              <span className="mono text-white/60">↵</span> Open / Copy
            </span>
          </div>
          <span className="mono">O-OS Spotlight</span>
        </div>
      </div>
    </div>
  );
}
