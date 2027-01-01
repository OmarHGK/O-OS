import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pin, Search, X } from 'lucide-react';
import type { InstalledApp, NativeAppViewName } from '@shared/ipc-types';
import { DEFAULT_SETTINGS, type OosSettings } from '@shared/settings-schema';
import { fuzzyFilter } from '@shared/math-fuzzy';
import {
  AppIconTile,
  getOos,
  NATIVE_OOS_APPS,
  type NativeDockAppId,
} from '../lib/oos-helpers';

interface LaunchpadTile {
  id: string;
  name: string;
  category: string;
  nativeId?: NativeDockAppId;
  targetPath?: string;
  arguments?: string;
  workingDir?: string;
  iconPath?: string;
}

const FALLBACK_INSTALLED: InstalledApp[] = [
  { id: 'vscode', name: 'Visual Studio Code', targetPath: 'Code.exe', category: 'Development' },
  { id: 'chrome', name: 'Google Chrome', targetPath: 'chrome.exe', category: 'Internet' },
  { id: 'terminal', name: 'Windows Terminal', targetPath: 'wt.exe', category: 'Development' },
  { id: 'spotify', name: 'Spotify', targetPath: 'Spotify.exe', category: 'Media' },
  { id: 'discord', name: 'Discord', targetPath: 'Discord.exe', category: 'Communication' },
];

const PAGE_SIZE = 24;

export function Launchpad(): React.ReactElement {
  const oos = getOos();

  const [entered, setEntered] = useState(false);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [page, setPage] = useState(0);
  const [installedApps, setInstalledApps] = useState<InstalledApp[]>(() =>
    oos ? [] : FALLBACK_INSTALLED
  );
  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);

  const searchRef = useRef<HTMLInputElement | null>(null);

  const dismiss = useCallback(() => {
    setQuery('');
    setPage(0);
    if (oos) {
      void oos.shell.closeOverlay('launchpad').catch(() => {});
    }
  }, [oos]);

  const hydrate = useCallback(() => {
    if (!oos) return;
    void oos.system.listInstalledApps().then(setInstalledApps).catch(() => {});
    void oos.shell.getSettings().then(setSettings).catch(() => {});
  }, [oos]);

  useEffect(() => {
    if (!oos) return;
    return oos.onEvent('settings.changed', setSettings);
  }, [oos]);

  const isTilePinned = useCallback(
    (tile: LaunchpadTile): boolean => {
      if (tile.nativeId) {
        return (settings.pinnedDockApps ?? []).includes(tile.nativeId);
      }
      if (!tile.targetPath) return false;
      const lower = tile.targetPath.toLowerCase();
      return (settings.pinnedExternalApps ?? []).some(
        (p) => p.targetPath.toLowerCase() === lower
      );
    },
    [settings.pinnedDockApps, settings.pinnedExternalApps]
  );

  const togglePinTile = useCallback(
    (e: React.MouseEvent, tile: LaunchpadTile) => {
      e.preventDefault();
      e.stopPropagation();
      if (!oos) return;
      if (tile.nativeId) {
        const cur = settings.pinnedDockApps ?? [];
        const next = cur.includes(tile.nativeId)
          ? cur.filter((id) => id !== tile.nativeId)
          : [...cur, tile.nativeId];
        void oos.shell.updateSettings({ pinnedDockApps: next }).catch(() => {});
        return;
      }
      if (!tile.targetPath) return;
      const lower = tile.targetPath.toLowerCase();
      const curExt = settings.pinnedExternalApps ?? [];
      const exists = curExt.some((p) => p.targetPath.toLowerCase() === lower);
      const nextExt = exists
        ? curExt.filter((p) => p.targetPath.toLowerCase() !== lower)
        : [
            ...curExt,
            {
              id: tile.id,
              name: tile.name,
              targetPath: tile.targetPath,
              arguments: tile.arguments,
              workingDir: tile.workingDir,
              iconPath: tile.iconPath,
            },
          ];
      void oos.shell.updateSettings({ pinnedExternalApps: nextExt }).catch(() => {});
    },
    [oos, settings.pinnedDockApps, settings.pinnedExternalApps]
  );

  useEffect(() => {
    hydrate();
    const raf = requestAnimationFrame(() => {
      setEntered(true);
      searchRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [hydrate]);

  useEffect(() => {
    if (!oos) return;
    const unsub = oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
      if (view !== 'launchpad') return;
      if (visible) {
        setQuery('');
        setActiveCategory('All');
        setPage(0);
        hydrate();
        setEntered(false);
        requestAnimationFrame(() => {
          setEntered(true);
          searchRef.current?.focus();
        });
      } else {
        setEntered(false);
      }
    });
    return () => unsub();
  }, [oos, hydrate]);

  // Native O-OS apps pinned FIRST, followed by installed Windows apps
  const allTiles = useMemo<LaunchpadTile[]>(() => {
    const pinnedNative: LaunchpadTile[] = NATIVE_OOS_APPS.filter(
      (a) => a.id !== 'launchpad'
    ).map((a) => ({
      id: `native:${a.id}`,
      name: a.name,
      category: 'O-OS',
      nativeId: a.id,
    }));

    const external: LaunchpadTile[] = installedApps
      .filter((a) => !a.isNativeOos)
      .map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category || 'Apps',
        targetPath: a.targetPath,
        arguments: a.arguments,
        workingDir: a.workingDir,
        iconPath: a.iconPath,
      }));

    return [...pinnedNative, ...external];
  }, [installedApps]);

  const categories = useMemo(() => {
    const unique = new Set<string>(['All', 'O-OS']);
    for (const tile of allTiles) {
      if (tile.category) unique.add(tile.category);
    }
    return Array.from(unique).slice(0, 7);
  }, [allTiles]);

  const filteredTiles = useMemo(() => {
    const base =
      activeCategory === 'All'
        ? allTiles
        : allTiles.filter((t) => t.category === activeCategory);
    if (!query.trim()) return base;
    return fuzzyFilter(base, query, (t) => [t.name, t.category]).map((h) => h.item);
  }, [allTiles, activeCategory, query]);

  const totalPages = Math.max(1, Math.ceil(filteredTiles.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages - 1);
  const visibleTiles = filteredTiles.slice(
    clampedPage * PAGE_SIZE,
    (clampedPage + 1) * PAGE_SIZE
  );

  useEffect(() => {
    setPage(0);
  }, [query, activeCategory]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
        return;
      }
      if (document.activeElement !== searchRef.current) {
        if (e.key === 'ArrowRight' && clampedPage < totalPages - 1) {
          setPage((p) => p + 1);
        } else if (e.key === 'ArrowLeft' && clampedPage > 0) {
          setPage((p) => p - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismiss, clampedPage, totalPages]);

  const handleLaunch = (tile: LaunchpadTile) => {
    dismiss();
    if (!oos) return;
    if (tile.nativeId && tile.nativeId !== 'launchpad') {
      void oos.shell.openNativeApp(tile.nativeId as NativeAppViewName).catch(() => {});
      return;
    }
    if (tile.targetPath) {
      void oos.system
        .launchApp(tile.targetPath, tile.arguments, tile.workingDir)
        .catch(() => {});
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
      className="flex h-full w-full flex-col items-center justify-between bg-[#06080e]/78 px-8 pt-12 pb-10 backdrop-blur-2xl select-none"
      style={{
        opacity: entered ? 1 : 0,
        transform: entered ? 'scale(1)' : 'scale(1.04)',
        transition:
          'opacity 300ms cubic-bezier(0.16, 1, 0.3, 1), transform 380ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Top Monochrome Search & Category Filter */}
      <div className="flex w-full max-w-3xl flex-col items-center gap-4">
        <div className="glass flex w-full max-w-[340px] items-center gap-2.5 rounded-full px-4 py-2">
          <Search className="h-4 w-4 shrink-0 text-white/65" strokeWidth={1.7} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && visibleTiles[0]) {
                handleLaunch(visibleTiles[0]);
              }
            }}
            placeholder="Search applications..."
            className="w-full bg-transparent text-[13px] text-white/95 placeholder-white/55 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-full p-0.5 text-white/65 transition hover:text-white"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5 text-[12px]">
          {categories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-full px-3 py-1 transition ${
                  active
                    ? 'bg-white/20 font-medium text-white'
                    : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14] hover:text-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Application Grid */}
      <div
        className="relative flex w-full max-w-5xl flex-1 items-center justify-center py-6"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) dismiss();
        }}
      >
        {totalPages > 1 && clampedPage > 0 && (
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="glass mr-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/14 hover:text-white"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.7} />
          </button>
        )}

        {visibleTiles.length === 0 ? (
          <div className="text-[13px] text-white/45">No matching applications</div>
        ) : (
          <div className="grid w-full grid-cols-3 gap-x-6 gap-y-7 sm:grid-cols-4 md:grid-cols-6">
            {visibleTiles.map((tile) => {
              const pinned = isTilePinned(tile);
              return (
                <div
                  key={tile.id}
                  onContextMenu={(e) => togglePinTile(e, tile)}
                  className="group relative flex flex-col items-center gap-2.5 rounded-2xl p-2 transition hover:bg-white/[0.05]"
                >
                  <button
                    type="button"
                    onClick={(e) => togglePinTile(e, tile)}
                    className={`absolute top-1.5 right-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition ${
                      pinned
                        ? 'border-white/25 bg-white/18 text-white opacity-100'
                        : 'border-white/12 bg-black/50 text-white/70 opacity-0 group-hover:opacity-100 hover:bg-white/15 hover:text-white'
                    }`}
                    title={pinned ? 'Unpin from Dock' : 'Pin to Dock'}
                    aria-label={pinned ? `Unpin ${tile.name} from Dock` : `Pin ${tile.name} to Dock`}
                  >
                    <Pin className="h-3 w-3" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLaunch(tile)}
                    className="flex flex-col items-center gap-2.5 outline-none active:scale-[0.96]"
                  >
                    <div className="transition-transform duration-200 group-hover:scale-105">
                      <AppIconTile
                        name={tile.name}
                        nativeId={tile.nativeId}
                        iconPath={tile.iconPath}
                        sizeClass="w-16 h-16"
                        roundedClass="rounded-[16px]"
                      />
                    </div>
                    <span className="max-w-[112px] truncate text-center text-[12px] font-medium text-white/88 group-hover:text-white">
                      {tile.name}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && clampedPage < totalPages - 1 && (
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="glass ml-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/14 hover:text-white"
            aria-label="Next page"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.7} />
          </button>
        )}
      </div>

      {/* Bottom Pagination Dots & Dismiss Hint */}
      <div className="flex flex-col items-center gap-2.5">
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            {Array.from({ length: totalPages }, (_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setPage(idx)}
                aria-label={`Page ${idx + 1}`}
                className={`h-2 rounded-full transition-all duration-200 ${
                  idx === clampedPage
                    ? 'w-5 bg-white/90'
                    : 'w-2 bg-white/25 hover:bg-white/45'
                }`}
              />
            ))}
          </div>
        )}
        <div className="mono text-[11px] text-white/60">
          Press ESC or click outside to close
        </div>
      </div>
    </div>
  );
}
