import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Folder,
  Image as ImageIcon,
  Layers,
  Link2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Timer,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  FocusTimerState,
  HardwareHudEvent,
  MediaState,
  PocketItem,
  TileAction,
  WindowLayoutMode,
  WorkspaceId,
  WorkspaceInfo,
} from '@shared/ipc-types';
import { DEFAULT_SETTINGS, type OosSettings } from '@shared/settings-schema';
import { ambientDsp } from '../lib/audio-dsp';
import {
  cleanExeLabel,
  formatBytes,
  formatCountdown,
  getOos,
  normalizeVolumeScalar,
  toAssetUrl,
} from '../lib/oos-helpers';

type IslandTab = 'media' | 'pocket' | 'tile';

const FALLBACK_WORKSPACES: WorkspaceInfo[] = [
  {
    id: 'work',
    index: 1,
    name: 'Work',
    hwnds: [],
    splitLeftHwnd: null,
    splitRightHwnd: null,
    splitRatio: 50,
    layoutMode: 'desktop',
  },
  {
    id: 'study',
    index: 2,
    name: 'Study',
    hwnds: [],
    splitLeftHwnd: null,
    splitRightHwnd: null,
    splitRatio: 50,
    layoutMode: 'desktop',
  },
  {
    id: 'chill',
    index: 3,
    name: 'Chill',
    hwnds: [],
    splitLeftHwnd: null,
    splitRightHwnd: null,
    splitRatio: 50,
    layoutMode: 'desktop',
  },
];

const FALLBACK_MEDIA: MediaState = {
  available: true,
  title: 'Midnight City',
  artist: 'M83',
  albumTitle: 'Hurry Up, We Are Dreaming',
  sourceApp: 'System Media',
  playbackStatus: 'Paused',
  thumbnailDataUrl: null,
  dominantRgb: { r: 56, g: 132, b: 204 },
  updatedAt: Date.now(),
};

const FALLBACK_POCKET: PocketItem[] = [
  {
    id: 'preview-1',
    name: 'Notes_Summary.md',
    kind: 'file',
    sizeBytes: 18420,
    createdAt: Date.now() - 120000,
  },
  {
    id: 'preview-2',
    name: 'https://github.com/OmarHGK/O-OS',
    kind: 'link',
    content: 'https://github.com/OmarHGK/O-OS',
    createdAt: Date.now() - 480000,
  },
];

const FALLBACK_TIMER: FocusTimerState = {
  active: false,
  paused: false,
  durationSec: 25 * 60,
  remainingSec: 25 * 60,
};

const EXPANDED_ISLAND_HEIGHT = 174;
const HUD_ISLAND_HEIGHT = 56;

function formatClockTime(date: Date, clock24Hour: boolean): string {
  return date.toLocaleTimeString([], {
    hour: clock24Hour ? '2-digit' : 'numeric',
    minute: '2-digit',
    hour12: !clock24Hour,
  });
}

function formatClockDate(date: Date): string {
  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function MenuBar(): React.ReactElement {
  const oos = getOos();

  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [layoutMode, setLayoutMode] = useState<WindowLayoutMode>('desktop');
  const [activeAppName, setActiveAppName] = useState('Desktop');
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<WorkspaceId>('work');
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>(FALLBACK_WORKSPACES);
  const [now, setNow] = useState<Date>(() => new Date());

  // Dynamic Island state
  const [islandExpanded, setIslandExpanded] = useState(false);
  const [islandTab, setIslandTab] = useState<IslandTab>('media');
  const [dropMagnet, setDropMagnet] = useState(false);
  const [media, setMedia] = useState<MediaState>(() =>
    oos
      ? {
          available: false,
          title: '',
          artist: '',
          albumTitle: '',
          sourceApp: '',
          playbackStatus: 'Closed',
          thumbnailDataUrl: null,
          dominantRgb: null,
          updatedAt: Date.now(),
        }
      : FALLBACK_MEDIA
  );
  const [pocket, setPocket] = useState<PocketItem[]>(() => (oos ? [] : FALLBACK_POCKET));
  const [focusTimer, setFocusTimer] = useState<FocusTimerState>(FALLBACK_TIMER);
  const [hudEvent, setHudEvent] = useState<HardwareHudEvent | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const islandRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLElement | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const lastVolumeRef = useRef<number | null>(null);
  const ignoringMouseRef = useRef<boolean>(false);

  const isPlaying = media.playbackStatus === 'Playing';
  isPlayingRef.current = isPlaying;

  // Trigger Hardware Micro-HUD inside Island for 1.8s
  const showHardwareHud = useCallback((evt: HardwareHudEvent) => {
    setHudEvent(evt);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = window.setTimeout(() => {
      setHudEvent(null);
      hudTimerRef.current = null;
    }, 1800);
  }, []);

  // Island-only mode when active app is maximized or fullscreen (no full-width bar blocking tabs)
  const islandOnly = isFullscreen || layoutMode === 'maximized' || layoutMode === 'fullscreen';

  const islandWidth = islandExpanded ? 396 : hudEvent ? 278 : 242;
  const islandHeight = islandExpanded
    ? EXPANDED_ISLAND_HEIGHT
    : hudEvent
      ? HUD_ISLAND_HEIGHT
      : 28;
  const effectiveExpandedHeight = islandOnly ? islandHeight + 2 : islandHeight;
  const effectiveExpandedWidth = islandWidth + 12;
  const isSurfaceExtended = islandExpanded || hudEvent !== null || dropMagnet;

  useEffect(() => {
    if (!oos) return;
    void oos.shell
      .setIslandExpanded(
        isSurfaceExtended,
        effectiveExpandedHeight,
        effectiveExpandedWidth
      )
      .catch(() => {});
  }, [oos, isSurfaceExtended, effectiveExpandedHeight, effectiveExpandedWidth, islandOnly]);

  // Transparent click-through below the 28px bar when Island is expanded/extended in desktop/split mode.
  // In islandOnly mode the BrowserWindow itself is shrunk tightly around the pill, so keep mouse interactive!
  useEffect(() => {
    if (!oos) return;
    const setIgnore = (ignore: boolean) => {
      if (ignoringMouseRef.current === ignore) return;
      ignoringMouseRef.current = ignore;
      void oos.appWindow.setIgnoreMouseEvents(ignore, true).catch(() => {});
    };

    if (islandOnly || !isSurfaceExtended) {
      ignoringMouseRef.current = false;
      void oos.appWindow.setIgnoreMouseEvents(false, true).catch(() => {});
      return;
    }

    // Start in click-through when expanded so left/right flanks below 28px never swallow clicks
    setIgnore(true);

    const onMouseMove = (e: MouseEvent) => {
      const barH = settings.menuBarHeightPx || 28;
      if (e.clientY <= barH) {
        setIgnore(false);
        return;
      }
      const islRect = islandRef.current?.getBoundingClientRect();
      if (
        islRect &&
        e.clientX >= islRect.left - 4 &&
        e.clientX <= islRect.right + 4 &&
        e.clientY >= islRect.top &&
        e.clientY <= islRect.bottom + 4
      ) {
        setIgnore(false);
      } else {
        setIgnore(true);
      }
    };

    const onMouseLeave = () => {
      setIgnore(true);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      ignoringMouseRef.current = false;
      void oos.appWindow.setIgnoreMouseEvents(false, true).catch(() => {});
    };
  }, [oos, islandOnly, isSurfaceExtended, settings.menuBarHeightPx]);

  // Initial data hydration & IPC event subscriptions
  useEffect(() => {
    if (!oos) return;

    void oos.shell.getSettings().then(setSettings).catch(() => {});
    void oos.shell
      .getWorkspaces()
      .then((res) => {
        setActiveWorkspaceId(res.activeWorkspaceId);
        if (res.workspaces.length > 0) {
          setWorkspaces(res.workspaces);
          const activeWs = res.workspaces.find((w) => w.id === res.activeWorkspaceId);
          if (activeWs) setLayoutMode(activeWs.layoutMode);
        }
      })
      .catch(() => {});
    void oos.media.getState().then(setMedia).catch(() => {});
    void oos.pocket.list().then(setPocket).catch(() => {});
    void oos.shell.getFocusTimer().then(setFocusTimer).catch(() => {});
    void oos.system
      .getFullscreenState()
      .then((fs) => setIsFullscreen(fs.isFullscreen))
      .catch(() => {});
    void oos.shell
      .getAmbientSound()
      .then((amb) => {
        void ambientDsp.syncState(amb.enabled, amb.preset, amb.volume);
      })
      .catch(() => {});

    const unsubs = [
      oos.onEvent('settings.changed', (next) => {
        setSettings(next);
      }),
      oos.onEvent('workspaces.changed', (payload) => {
        setActiveWorkspaceId(payload.activeWorkspaceId);
        if (payload.workspaces.length > 0) {
          setWorkspaces(payload.workspaces);
          const activeWs = payload.workspaces.find((w) => w.id === payload.activeWorkspaceId);
          if (activeWs) setLayoutMode(activeWs.layoutMode);
        }
      }),
      oos.onEvent('layout.changed', ({ mode }) => {
        setLayoutMode(mode);
      }),
      oos.onEvent('window.foreground', (win) => {
        if (!win || (!win.title && !win.exe)) {
          setActiveAppName('Desktop');
          return;
        }
        const label = win.exe ? cleanExeLabel(win.exe) : win.title;
        setActiveAppName(label || 'Desktop');
      }),
      oos.onEvent('media.changed', (nextMedia) => {
        setMedia(nextMedia);
      }),
      oos.onEvent('pocket.changed', ({ items }) => {
        setPocket(items);
      }),
      oos.onEvent('focusTimer.changed', (timer) => {
        setFocusTimer(timer);
      }),
      oos.onEvent('hud.hardwareKey', (evt) => {
        showHardwareHud(evt);
      }),
      oos.onEvent('audio.volumeChanged', (audio) => {
        const vol = normalizeVolumeScalar(audio.masterVolume);
        if (lastVolumeRef.current !== null && Math.abs(lastVolumeRef.current - vol) > 0.005) {
          showHardwareHud({
            key: audio.masterMuted
              ? 'volume_mute'
              : vol >= lastVolumeRef.current
                ? 'volume_up'
                : 'volume_down',
            volume: vol,
            muted: audio.masterMuted,
            timestamp: Date.now(),
          });
        }
        lastVolumeRef.current = vol;
      }),
      oos.onEvent('system.fullscreenChanged', (fs) => {
        setIsFullscreen(fs.isFullscreen);
        if (fs.isFullscreen) {
          setIslandExpanded(false);
        }
      }),
      oos.onEvent('ambientSound.changed', (amb) => {
        void ambientDsp.syncState(amb.enabled, amb.preset, amb.volume);
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [oos, showHardwareHud]);

  // Clock ticker (paused when full-width Menu Bar is hidden in island-only mode)
  useEffect(() => {
    if (islandOnly) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, [islandOnly]);

  // Local 1s Focus Timer tick when active & not paused (runs in island-only too!)
  useEffect(() => {
    if (!focusTimer.active || focusTimer.paused) return;
    const id = window.setInterval(() => {
      setFocusTimer((prev) => {
        if (!prev.active || prev.paused) return prev;
        if (prev.remainingSec <= 1) {
          return { ...prev, active: false, remainingSec: prev.durationSec };
        }
        return { ...prev, remainingSec: prev.remainingSec - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [focusTimer.active, focusTimer.paused]);

  // 60fps Dual-Sine Harmonic Canvas Waveform (paused when fullscreen & collapsed to save CPU in games/videos)
  const waveformPaused = isFullscreen && !islandExpanded;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 30;
    const height = 14;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let phase = 0;
    let amp = isPlayingRef.current ? 1 : 0.1;

    const renderWave = (currentAmp: number, currentPhase: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.beginPath();
      const midY = height / 2;
      for (let x = 0; x <= width; x++) {
        const env = Math.sin((x / width) * Math.PI);
        const primary = Math.sin(x * 0.42 + currentPhase) * 3.6;
        const harmonic = Math.sin(x * 0.82 - currentPhase * 1.45) * 1.15;
        const y = midY + (primary + harmonic) * env * currentAmp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isPlayingRef.current
        ? 'rgba(250, 251, 255, 0.94)'
        : 'rgba(226, 232, 245, 0.55)';
      ctx.lineWidth = 1.35;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    if (waveformPaused) {
      renderWave(isPlayingRef.current ? 0.55 : 0.1, 0);
      return;
    }

    const draw = () => {
      const targetAmp = isPlayingRef.current ? 1 : 0.1;
      amp += (targetAmp - amp) * 0.1;
      phase += isPlayingRef.current ? 0.115 : 0.035;
      renderWave(amp, phase);
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [waveformPaused]);

  // Collapse Island on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && islandExpanded) {
        setIslandExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [islandExpanded]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      if (hoverCloseTimerRef.current !== null) window.clearTimeout(hoverCloseTimerRef.current);
    };
  }, []);

  // Album-art-reactive subtle ambient glow (rgba(r,g,b,0.22))
  const islandAura = useMemo(() => {
    if (media.dominantRgb && (media.available || media.title)) {
      const { r, g, b } = media.dominantRgb;
      return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0.22)`;
    }
    return 'rgba(255, 255, 255, 0.06)';
  }, [media.dominantRgb, media.available, media.title]);

  const handleWorkspaceClick = (id: WorkspaceId) => {
    setActiveWorkspaceId(id);
    if (oos) {
      void oos.shell.switchWorkspace(id).catch(() => {});
    }
  };

  const handlePlayPause = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (oos) {
      void oos.media.playPause().catch(() => {});
    } else {
      setMedia((prev) => ({
        ...prev,
        playbackStatus: prev.playbackStatus === 'Playing' ? 'Paused' : 'Playing',
      }));
    }
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (oos) {
      void oos.media.next().catch(() => {});
    }
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (oos) {
      void oos.media.prev().catch(() => {});
    }
  };

  const handleTile = (e: React.MouseEvent, action: TileAction) => {
    e.stopPropagation();
    if (oos) {
      void oos.windows.tile(action).catch(() => {});
    }
    setIslandExpanded(false);
  };

  const handleToggleTimer = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: FocusTimerState = focusTimer.active
      ? {
          ...focusTimer,
          active: false,
          paused: false,
          remainingSec: focusTimer.durationSec,
        }
      : {
          ...focusTimer,
          active: true,
          paused: false,
          remainingSec: focusTimer.durationSec || 25 * 60,
        };
    setFocusTimer(next);
    if (oos) {
      void oos.shell.setFocusTimer(next).catch(() => {});
    }
  };

  // Magnetic Drop Pocket drag/drop handlers
  const handleIslandDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    setDropMagnet(true);
    setIslandTab('pocket');
    setIslandExpanded(true);
  };

  const handleIslandDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dropMagnet) setDropMagnet(true);
  };

  const handleIslandDragLeave = (e: React.DragEvent) => {
    if (islandRef.current && islandRef.current.contains(e.relatedTarget as Node | null)) {
      return;
    }
    setDropMagnet(false);
  };

  const handleIslandDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropMagnet(false);
    setIslandTab('pocket');
    setIslandExpanded(true);

    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
    const filePaths = droppedFiles
      .map((f) => (f as File & { path?: string }).path)
      .filter((p): p is string => Boolean(p && p.trim().length > 0));

    if (filePaths.length > 0) {
      if (oos) {
        try {
          const updated = await oos.pocket.addFiles(filePaths);
          setPocket(updated);
        } catch {
          // Ignore error
        }
      } else {
        const added: PocketItem[] = filePaths.map((p, idx) => ({
          id: `drop-${Date.now()}-${idx}`,
          name: p.split(/[\\/]/).pop() || p,
          kind: 'file',
          path: p,
          createdAt: Date.now(),
        }));
        setPocket((prev) => [...added, ...prev]);
      }
      return;
    }

    const uri = e.dataTransfer.getData('text/uri-list').trim();
    const plain = e.dataTransfer.getData('text/plain').trim();
    const textPayload = uri || plain;
    if (!textPayload) return;

    const isUrl = /^https?:\/\//i.test(textPayload);
    const label = isUrl
      ? textPayload.replace(/^https?:\/\//i, '').slice(0, 42)
      : textPayload.slice(0, 42);

    if (oos) {
      try {
        const item = await oos.pocket.addSnippet(
          label,
          textPayload,
          isUrl ? 'link' : 'text'
        );
        setPocket((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
      } catch {
        // Ignore error
      }
    } else {
      const localItem: PocketItem = {
        id: `snip-${Date.now()}`,
        name: label,
        kind: isUrl ? 'link' : 'text',
        content: textPayload,
        createdAt: Date.now(),
      };
      setPocket((prev) => [localItem, ...prev]);
    }
  };

  const handlePocketDragOut = (e: React.DragEvent, item: PocketItem) => {
    if (oos && item.path) {
      e.preventDefault();
      oos.pocket.startDrag(item.id);
      return;
    }
    e.dataTransfer.setData('text/plain', item.content || item.path || item.name);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handlePocketRemove = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setPocket((prev) => prev.filter((item) => item.id !== id));
    if (oos) {
      void oos.pocket.remove(id).catch(() => {});
    }
  };

  const handlePocketClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPocket([]);
    if (oos) {
      void oos.pocket.clear().catch(() => {});
    }
  };

  const handleIslandMouseEnter = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const handleIslandMouseLeave = () => {
    if (!islandExpanded || dropMagnet) return;
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setIslandExpanded(false);
    }, 340);
  };

  const thumbUrl = toAssetUrl(media.thumbnailDataUrl);
  const hasTrack = Boolean(media.available && media.title);
  const compactTitle = hasTrack
    ? media.title
    : pocket.length > 0
      ? `Drop Pocket (${pocket.length})`
      : 'O-OS Island';

  const islandRadius = islandExpanded ? '0 0 26px 26px' : hudEvent ? '0 0 20px 20px' : '0 0 16px 16px';
  const islandPadding = islandExpanded ? '10px 16px 12px 16px' : hudEvent ? '5px 14px 8px 14px' : '3px 12px';

  const hudVolPct = Math.round(normalizeVolumeScalar(hudEvent?.volume ?? 0) * 100);
  const isHudVolume =
    hudEvent?.key === 'volume_up' ||
    hudEvent?.key === 'volume_down' ||
    hudEvent?.key === 'volume_mute';

  return (
    <div className="relative h-full w-full select-none">
      {/* 28px High-Contrast Smoked Obsidian Menu Bar (hidden in maximized & fullscreen so only Dynamic Island shows) */}
      {!islandOnly && (
        <header ref={barRef} className="menubar fixed top-0 left-0 right-0 z-40">
          {/* Left: Brand + Active Foreground App + Virtual Workspaces */}
          <div className="flex h-full min-w-0 items-center gap-2.5 text-white/95">
            <button
              type="button"
              onClick={() => oos?.shell.toggleOverlay('launchpad')}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white/90 transition hover:bg-white/12 hover:text-white"
              title="Apps & Launchpad (Win)"
              aria-label="Apps and Launchpad"
            >
              <svg className="h-[13px] w-[13px] block" viewBox="0 0 16 16" fill="currentColor">
                <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2" />
                <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2" />
                <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2" />
                <rect x="9" y="9" width="5.5" height="5.5" rx="1.2" />
              </svg>
            </button>

            <span className="max-w-[160px] truncate text-[12px] font-semibold leading-none tracking-[-0.02em] text-white/95">
              {activeAppName}
            </span>

            <span className="h-3 w-px bg-white/20" />

            <nav
              aria-label="Virtual Workspaces"
              className="flex items-center gap-0.5 rounded-full border border-white/[0.12] bg-white/[0.08] p-[2px] text-[12px] leading-none"
            >
              {workspaces.map((ws) => {
                const active = ws.id === activeWorkspaceId;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => handleWorkspaceClick(ws.id)}
                    className={
                      active
                        ? 'flex h-[18px] items-center rounded-full bg-white/20 px-2.5 font-medium leading-none text-white transition'
                        : 'flex h-[18px] items-center rounded-full px-2.5 leading-none text-white/75 transition hover:text-white'
                    }
                  >
                    <span className="mono mr-1">{ws.index}</span>· {ws.name}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Search, Visual Switcher, Control Center, Date & Tabular Clock */}
          <div className="flex items-center gap-2 text-white/90">
            <button
              type="button"
              onClick={() => oos?.shell.toggleOverlay('spotlight')}
              className="flex h-6 w-6 items-center justify-center rounded-md text-white/82 transition hover:bg-white/12 hover:text-white"
              title="Spotlight Search (Alt+Space)"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>

            <button
              type="button"
              onClick={() => oos?.shell.toggleOverlay('alt-tab')}
              className="flex h-6 w-6 items-center justify-center rounded-md text-white/82 transition hover:bg-white/12 hover:text-white"
              title="Visual Window Switcher (Alt+Tab)"
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.65} />
            </button>

            <button
              type="button"
              onClick={() => oos?.shell.toggleOverlay('control-center')}
              className="flex h-6 w-6 items-center justify-center rounded-md text-white/82 transition hover:bg-white/12 hover:text-white"
              title="Control Center & Per-App Audio"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.65} />
            </button>

            <span className="h-3 w-px bg-white/20" />

            <span className="text-[12px] text-white/82">{formatClockDate(now)}</span>
            <span className="mono text-[12px] font-medium text-white/95">
              {formatClockTime(now, settings.clock24Hour)}
            </span>
          </div>
        </header>
      )}

      {/* Fused Living Dynamic Island + Magnetic Drop Pocket + Hardware Micro-HUD */}
      <div className="pointer-events-none fixed top-0 left-1/2 z-50 -translate-x-1/2">
        <div
          ref={islandRef}
          role="region"
          aria-label="Dynamic Island"
          onClick={() => setIslandExpanded((v) => !v)}
          onMouseEnter={handleIslandMouseEnter}
          onMouseLeave={handleIslandMouseLeave}
          onDragEnter={handleIslandDragEnter}
          onDragOver={handleIslandDragOver}
          onDragLeave={handleIslandDragLeave}
          onDrop={(e) => {
            void handleIslandDrop(e);
          }}
          className={`island pointer-events-auto flex cursor-pointer flex-col justify-between ${
            dropMagnet ? 'drop-magnet' : ''
          }`}
          style={
            {
              width: `${islandWidth}px`,
              height: `${islandHeight}px`,
              borderRadius: islandRadius,
              padding: islandPadding,
              '--island-aura': islandAura,
            } as React.CSSProperties
          }
        >
          {/* Compact Top Notch Row */}
          <div className="flex h-[22px] shrink-0 items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt=""
                  className="h-3.5 w-3.5 shrink-0 rounded-[4px] object-cover"
                />
              ) : (
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-[4px] border border-white/15"
                  style={{
                    background: hasTrack
                      ? `linear-gradient(135deg, ${islandAura.replace('0.22', '0.85')}, #141926)`
                      : 'linear-gradient(135deg, rgba(255,255,255,0.22), rgba(255,255,255,0.06))',
                  }}
                />
              )}
              <span className="truncate text-[12px] font-medium text-white/95">
                {dropMagnet ? 'Drop to Stash in Pocket' : compactTitle}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {focusTimer.active && (
                <button
                  type="button"
                  onClick={handleToggleTimer}
                  className="mono rounded-full bg-amber-400/18 px-1.5 py-0 text-[11px] text-amber-200 transition hover:bg-amber-400/28"
                  title="Focus Timer active (click to stop)"
                >
                  {formatCountdown(focusTimer.remainingSec)}
                </button>
              )}
              {pocket.length > 0 && (
                <span
                  className="num rounded-full bg-white/14 px-1.5 py-0 text-[11px] font-medium text-white/90"
                  title="Items stashed in Drop Pocket"
                >
                  {pocket.length}
                </span>
              )}
              <canvas
                ref={canvasRef}
                width={30}
                height={14}
                className="h-[14px] w-[30px] shrink-0"
              />
            </div>
          </div>

          {/* Hardware Volume / Media Micro-HUD (shown for 1.8s when collapsed) */}
          {!islandExpanded && hudEvent && (
            <div className="mt-1.5 flex items-center gap-2.5 text-[12px]">
              {isHudVolume ? (
                <>
                  <span className="text-white/80">
                    {hudEvent.muted || hudVolPct === 0 ? (
                      <VolumeX className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : hudVolPct < 45 ? (
                      <Volume1 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                  </span>
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/14">
                    <div
                      className="h-full rounded-full bg-white/90 transition-[width] duration-100"
                      style={{ width: `${hudEvent.muted ? 0 : hudVolPct}%` }}
                    />
                  </div>
                  <span className="mono w-9 text-right text-[12px] text-white/85">
                    {hudEvent.muted ? 'Mute' : `${hudVolPct}%`}
                  </span>
                </>
              ) : (
                <div className="flex w-full items-center justify-between text-white/85">
                  <span className="flex items-center gap-1.5 truncate">
                    {hudEvent.key === 'media_next' && (
                      <SkipForward className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    )}
                    {hudEvent.key === 'media_prev' && (
                      <SkipBack className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    )}
                    {hudEvent.key === 'media_play_pause' &&
                      (hudEvent.playbackStatus === 'Playing' ? (
                        <Play className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                      ) : (
                        <Pause className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                      ))}
                    <span className="truncate">
                      {hudEvent.trackTitle || media.title || 'Media Control'}
                    </span>
                  </span>
                  <span className="mono shrink-0 text-white/70">
                    {hudEvent.key === 'media_next'
                      ? 'Next'
                      : hudEvent.key === 'media_prev'
                        ? 'Prev'
                        : hudEvent.playbackStatus || 'Media'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Expanded Portal Body: Media · Drop Pocket · Instant Tiling */}
          <div
            className="flex flex-1 flex-col justify-between pt-2.5 transition-opacity duration-300"
            style={{
              opacity: islandExpanded ? 1 : 0,
              pointerEvents: islandExpanded ? 'auto' : 'none',
            }}
          >
            {/* Portal Tab Switcher + Focus Timer Quick Toggle */}
            <div className="flex items-center justify-between text-[12px]">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'media', label: 'Media' },
                    { id: 'pocket', label: `Pocket (${pocket.length})` },
                    { id: 'tile', label: 'Tile' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIslandTab(tab.id);
                    }}
                    className={
                      islandTab === tab.id
                        ? 'rounded-full bg-white/20 px-2.5 py-0.5 font-medium text-white transition'
                        : 'rounded-full px-2.5 py-0.5 text-white/75 transition hover:text-white'
                    }
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleToggleTimer}
                className={`mono flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition ${
                  focusTimer.active
                    ? 'bg-amber-400/22 text-amber-200'
                    : 'bg-white/[0.10] text-white/75 hover:bg-white/16 hover:text-white'
                }`}
                title="Toggle 25m Focus Timer"
              >
                <Timer className="h-3 w-3" strokeWidth={1.6} />
                {focusTimer.active ? formatCountdown(focusTimer.remainingSec) : '25m'}
              </button>
            </div>

            {/* Tab A: Media Now Playing */}
            {islandTab === 'media' && (
              <div className="flex items-center justify-between gap-3 py-1">
                <div className="flex min-w-0 items-center gap-3">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={media.title}
                      className="h-11 w-11 shrink-0 rounded-xl border border-white/10 object-cover shadow-lg"
                    />
                  ) : (
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 shadow-lg"
                      style={{
                        background:
                          'linear-gradient(145deg, rgba(45,62,88,0.85), rgba(14,18,28,0.95))',
                      }}
                    >
                      <Play className="h-4 w-4 text-white/60" strokeWidth={1.6} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-white/95">
                      {hasTrack ? media.title : 'Nothing Playing'}
                    </div>
                    <div className="truncate text-[12px] text-white/72">
                      {hasTrack
                        ? [media.artist, media.sourceApp].filter(Boolean).join(' · ')
                        : 'Play Spotify, YouTube, or local media'}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-white/75 transition hover:bg-white/12 hover:text-white"
                    title="Previous track"
                  >
                    <SkipBack className="h-3.5 w-3.5 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={handlePlayPause}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black transition hover:bg-white/90"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-white/75 transition hover:bg-white/12 hover:text-white"
                    title="Next track"
                  >
                    <SkipForward className="h-3.5 w-3.5 fill-current" />
                  </button>
                </div>
              </div>
            )}

            {/* Tab B: Magnetic Drop Pocket */}
            {islandTab === 'pocket' && (
              <div className="flex flex-col gap-1.5 py-0.5 text-[12px]">
                {pocket.length === 0 ? (
                  <div className="flex h-[74px] flex-col items-center justify-center rounded-xl border border-dashed border-white/22 bg-white/[0.05] px-3 text-center text-white/75">
                    <span>Drop files, images, or links here</span>
                    <span className="mt-0.5 text-[11px] text-white/58">
                      Carry across Workspaces &amp; drag straight into apps
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="max-h-[68px] space-y-1 overflow-y-auto pr-0.5">
                      {pocket.map((item) => (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={(e) => handlePocketDragOut(e, item)}
                          onClick={(e) => e.stopPropagation()}
                          className="group flex cursor-grab items-center justify-between gap-2 rounded-xl bg-white/[0.06] px-2.5 py-1.5 transition hover:bg-white/[0.11] active:cursor-grabbing"
                          title="Drag out to any app or desktop"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {item.kind === 'folder' ? (
                              <Folder className="h-3.5 w-3.5 shrink-0 text-white/60" strokeWidth={1.6} />
                            ) : item.kind === 'image' ? (
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-white/60" strokeWidth={1.6} />
                            ) : item.kind === 'link' ? (
                              <Link2 className="h-3.5 w-3.5 shrink-0 text-white/60" strokeWidth={1.6} />
                            ) : (
                              <FileText className="h-3.5 w-3.5 shrink-0 text-white/60" strokeWidth={1.6} />
                            )}
                            <span className="truncate text-white/90">{item.name}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {item.sizeBytes !== undefined && (
                              <span className="mono text-[11px] text-white/62">
                                {formatBytes(item.sizeBytes)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => handlePocketRemove(e, item.id)}
                              className="rounded-md p-0.5 text-white/65 transition hover:bg-white/12 hover:text-white"
                              title="Remove from Pocket"
                            >
                              <X className="h-3 w-3" strokeWidth={1.8} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between px-0.5 text-[11px] text-white/62">
                      <span>Drag chip out to drop into any app</span>
                      <button
                        type="button"
                        onClick={handlePocketClear}
                        className="inline-flex items-center gap-1 text-white/72 transition hover:text-white"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.6} />
                        Clear
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Tab C: Instant 1-Tap Tiling */}
            {islandTab === 'tile' && (
              <div className="flex flex-col gap-2 py-1 text-[12px]">
                <div className="flex items-center justify-between gap-1.5">
                  {(
                    [
                      { action: '50/50', label: '50 / 50' },
                      { action: '68/32', label: '68 / 32' },
                      { action: 'swap', label: 'Swap ⇄' },
                      { action: 'max', label: 'Max' },
                      { action: 'min', label: 'Min' },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.action}
                      type="button"
                      onClick={(e) => handleTile(e, btn.action)}
                      className="flex-1 rounded-xl bg-white/[0.08] py-2 font-medium text-white/90 transition hover:bg-white/[0.17] active:scale-[0.98]"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
                <div className="text-center text-[11px] text-white/62">
                  Atomic Win32 tiling with 12px Sequoia breathing gaps
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
