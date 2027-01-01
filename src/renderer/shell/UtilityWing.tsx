import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowUpRight,
  Check,
  CloudRain,
  Code2,
  Copy,
  Image as ImageIcon,
  Inbox,
  Link2,
  Pin,
  PinOff,
  Pipette,
  ScanText,
  Search,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  AmbientSoundState,
  ClipboardItem,
  ClipboardItemKind,
  ColorPickResult,
  FocusTimerState,
  FsEntry,
  SystemTelemetry,
  WeatherData,
} from '@shared/ipc-types';
import { fuzzyFilter } from '@shared/math-fuzzy';
import { ambientDsp } from '../lib/audio-dsp';
import {
  formatCountdown,
  formatRelativeTime,
  getOos,
} from '../lib/oos-helpers';

// ============================================================================
// 1. Strict Centered 4px × 58px Glass Handle (Never Full-Height!)
// ============================================================================

export function UtilityWingHandle(): React.ReactElement {
  const oos = getOos();
  const [hovered, setHovered] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    if (!oos) return;
    const unsubs = [
      oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
        if (view === 'wing-panel') setPanelOpen(visible);
      }),
      oos.onEvent('wing.pinChanged', ({ pinned }) => {
        if (pinned) setPanelOpen(true);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [oos]);

  const triggerWing = () => {
    if (oos) {
      void oos.shell.openOverlay('wing-panel').catch(() => {});
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Open Utility Wing"
      title="Hover or click to open Utility Wing"
      onMouseEnter={() => {
        setHovered(true);
        triggerWing();
      }}
      onMouseLeave={() => setHovered(false)}
      onClick={triggerWing}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerWing();
        }
      }}
      className="flex h-full w-full cursor-pointer items-center justify-start pl-[5px] outline-none"
    >
      <div
        className="rounded-full transition-all duration-300"
        style={{
          width: hovered ? '4.5px' : '4px',
          height: hovered ? '66px' : '58px',
          background: hovered ? 'rgba(244, 245, 248, 0.78)' : 'rgba(244, 245, 248, 0.32)',
          boxShadow: hovered ? '0 0 14px rgba(255, 255, 255, 0.32)' : 'none',
          opacity: panelOpen ? 0 : 1,
          transform: panelOpen ? 'translateX(-8px)' : 'translateX(0)',
          transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
    </div>
  );
}

// ============================================================================
// 2. 5-Card Staggered Obsidian Glass Utility Wing Panel
// ============================================================================

const FALLBACK_CLIPS: ClipboardItem[] = [
  {
    id: 'c1',
    kind: 'code',
    text: 'SetWindowCompositionAttribute(hwnd, ref data)',
    pinned: true,
    createdAt: Date.now() - 120_000,
  },
  {
    id: 'c2',
    kind: 'link',
    text: 'https://github.com/OmarHGK/O-OS',
    pinned: false,
    createdAt: Date.now() - 420_000,
  },
  {
    id: 'c3',
    kind: 'text',
    text: 'M/M/1 Queueing: L = λ / (μ - λ)',
    pinned: false,
    createdAt: Date.now() - 960_000,
  },
];

const FALLBACK_FILES: FsEntry[] = [
  {
    name: 'Screenshot_1748.png',
    path: 'C:\\Users\\Omar\\Pictures\\Screenshots\\Screenshot_1748.png',
    kind: 'file',
    extension: 'png',
    sizeBytes: 642_000,
    modifiedAt: Date.now() - 120_000,
    createdAt: Date.now() - 120_000,
    isHidden: false,
  },
  {
    name: 'HW4_Solutions.pdf',
    path: 'C:\\Users\\Omar\\Downloads\\HW4_Solutions.pdf',
    kind: 'file',
    extension: 'pdf',
    sizeBytes: 2_310_000,
    modifiedAt: Date.now() - 840_000,
    createdAt: Date.now() - 840_000,
    isHidden: false,
  },
  {
    name: 'dataset_clean.csv',
    path: 'C:\\Users\\Omar\\Downloads\\dataset_clean.csv',
    kind: 'file',
    extension: 'csv',
    sizeBytes: 412_000,
    modifiedAt: Date.now() - 3_600_000,
    createdAt: Date.now() - 3_600_000,
    isHidden: false,
  },
  {
    name: 'lecture_clip.mp4',
    path: 'C:\\Users\\Omar\\Downloads\\lecture_clip.mp4',
    kind: 'file',
    extension: 'mp4',
    sizeBytes: 18_500_000,
    modifiedAt: Date.now() - 10_800_000,
    createdAt: Date.now() - 10_800_000,
    isHidden: false,
  },
];

const FALLBACK_WEATHER: WeatherData = {
  temperatureC: 22,
  apparentTemperatureC: 21,
  weatherCode: 0,
  condition: 'Clear',
  isDay: false,
  humidityPct: 48,
  windKph: 11,
  locationName: 'Cairo',
  latitude: 30.0444,
  longitude: 31.2357,
  updatedAt: Date.now(),
};

const FALLBACK_TELEMETRY: SystemTelemetry = {
  cpuPct: 14,
  ramUsedMb: 9_830,
  ramTotalMb: 16_384,
  ramPct: 60,
  diskPct: 44,
  netDownBytesPerSec: 0,
  netUpBytesPerSec: 0,
  uptimeSec: 12_400,
  timestamp: Date.now(),
};

function ClipboardKindIcon({ kind }: { kind: ClipboardItemKind }): React.ReactElement {
  switch (kind) {
    case 'code':
      return <Code2 className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
    case 'link':
      return <Link2 className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
    case 'ocr':
      return <ScanText className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
    case 'color':
      return <Pipette className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
    default:
      return <AlignLeft className="h-3.5 w-3.5 shrink-0 text-white/55" strokeWidth={1.6} />;
  }
}

function fileBadgeStyle(ext: string): { label: string; className: string } {
  const clean = ext.replace(/^\./, '').toUpperCase().slice(0, 4) || 'FILE';
  if (clean === 'PDF') {
    return { label: clean, className: 'bg-rose-500/18 border-rose-300/25 text-rose-200' };
  }
  if (clean === 'CSV' || clean === 'XLSX') {
    return {
      label: clean,
      className: 'bg-emerald-500/18 border-emerald-300/25 text-emerald-200',
    };
  }
  if (clean === 'MP4' || clean === 'MOV' || clean === 'MKV') {
    return { label: clean, className: 'bg-sky-500/18 border-sky-300/25 text-sky-200' };
  }
  if (clean === 'PNG' || clean === 'JPG' || clean === 'JPEG' || clean === 'WEBP') {
    return { label: clean, className: 'bg-white/12 border-white/20 text-white/85' };
  }
  return { label: clean, className: 'bg-white/[0.08] border-white/14 text-white/75' };
}

export function UtilityWingPanel(): React.ReactElement {
  const oos = getOos();

  const [entered, setEntered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [weather, setWeather] = useState<WeatherData | null>(() =>
    oos ? null : FALLBACK_WEATHER
  );
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(() =>
    oos ? null : FALLBACK_TELEMETRY
  );

  // Clipboard state
  const [clips, setClips] = useState<ClipboardItem[]>(() => (oos ? [] : FALLBACK_CLIPS));
  const [clipQuery, setClipQuery] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Recent watched files
  const [recentFiles, setRecentFiles] = useState<FsEntry[]>(() =>
    oos ? [] : FALLBACK_FILES
  );

  // Micro-tools state
  const [ocrBusy, setOcrBusy] = useState(false);
  const [pickedColor, setPickedColor] = useState<ColorPickResult | null>(null);
  const [focusTimer, setFocusTimer] = useState<FocusTimerState>({
    active: false,
    paused: false,
    durationSec: 25 * 60,
    remainingSec: 25 * 60,
  });
  const [ambient, setAmbient] = useState<AmbientSoundState>({
    enabled: false,
    preset: 'rain',
    volume: 0.45,
  });

  // Scratchpad state
  const [scratchpad, setScratchpad] = useState(
    oos ? '' : 'Hover strictly the centered left line — top-left close buttons stay free.'
  );
  const [scratchpadId, setScratchpadId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');

  const closeTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const scratchpadDirtyRef = useRef(false);

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 1700);
  }, []);

  // Trigger staggered card entrance on mount
  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Hydrate live data + subscribe to push events
  useEffect(() => {
    if (!oos) return;

    void oos.shell
      .getSettings()
      .then((s) => {
        setPinned(s.wingPinned);
        setTempUnit(s.temperatureUnit);
        setAmbient(s.ambientSound);
      })
      .catch(() => {});
    void oos.weather.getCurrent().then((w) => w && setWeather(w)).catch(() => {});
    void oos.system.getTelemetry().then(setTelemetry).catch(() => {});
    void oos.clipboard.list().then(setClips).catch(() => {});
    void oos.fs.listRecentWatched(undefined, 8).then(setRecentFiles).catch(() => {});
    void oos.shell.getFocusTimer().then(setFocusTimer).catch(() => {});
    void oos.shell.getAmbientSound().then(setAmbient).catch(() => {});
    void oos.notes
      .getScratchpad()
      .then((doc) => {
        if (doc) {
          setScratchpad(doc.content);
          setScratchpadId(doc.id);
        }
      })
      .catch(() => {});

    const unsubs = [
      oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
        if (view !== 'wing-panel') return;
        if (visible) {
          setEntered(false);
          requestAnimationFrame(() => setEntered(true));
          void oos.clipboard.list().then(setClips).catch(() => {});
          void oos.fs.listRecentWatched(undefined, 8).then(setRecentFiles).catch(() => {});
        } else {
          setEntered(false);
        }
      }),
      oos.onEvent('wing.pinChanged', ({ pinned: nextPinned }) => {
        setPinned(nextPinned);
      }),
      oos.onEvent('settings.changed', (s) => {
        setPinned(s.wingPinned);
        setTempUnit(s.temperatureUnit);
      }),
      oos.onEvent('weather.updated', setWeather),
      oos.onEvent('system.telemetry', setTelemetry),
      oos.onEvent('clipboard.listChanged', ({ items }) => setClips(items)),
      oos.onEvent('clipboard.changed', (item) => {
        setClips((prev) => [item, ...prev.filter((c) => c.id !== item.id)].slice(0, 40));
      }),
      oos.onEvent('watcher.fileEvent', () => {
        void oos.fs.listRecentWatched(undefined, 8).then(setRecentFiles).catch(() => {});
      }),
      oos.onEvent('focusTimer.changed', setFocusTimer),
      oos.onEvent('ambientSound.changed', setAmbient),
      oos.onEvent('notes.changed', ({ notes }) => {
        const sp = notes.find((n) => n.isScratchpad);
        if (sp && !scratchpadDirtyRef.current) {
          setScratchpad(sp.content);
          setScratchpadId(sp.id);
        }
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [oos]);

  // Local Focus Timer tick for live readout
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

  // Close on Escape unless pinned
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pinned && oos) {
        void oos.shell.closeOverlay('wing-panel').catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [oos, pinned]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleMouseEnter = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMouseLeave = () => {
    if (pinned || !oos) return;
    closeTimerRef.current = window.setTimeout(() => {
      void oos.shell.closeOverlay('wing-panel').catch(() => {});
    }, 240);
  };

  const handleTogglePin = () => {
    const next = !pinned;
    setPinned(next);
    if (oos) {
      void oos.shell.setWingPinned(next).catch(() => {});
    }
  };

  // Clipboard actions
  const filteredClips = useMemo(() => {
    const sorted = [...clips].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
    if (!clipQuery.trim()) return sorted.slice(0, 6);
    return fuzzyFilter(sorted, clipQuery, (item) => [item.text, item.kind])
      .slice(0, 6)
      .map((h) => h.item);
  }, [clips, clipQuery]);

  const handleCopyClip = async (item: ClipboardItem) => {
    if (oos) {
      await oos.clipboard.copyText(item.text).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(item.text).catch(() => {});
    }
    flashToast('Copied');
  };

  const handlePinClip = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setClips((prev) =>
      prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
    );
    if (oos) {
      await oos.clipboard.togglePin(id).catch(() => {});
    }
  };

  const handleRemoveClip = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setClips((prev) => prev.filter((c) => c.id !== id));
    if (oos) {
      await oos.clipboard.remove(id).catch(() => {});
    }
  };

  // Recent file actions
  const handleSendToPocket = async (e: React.MouseEvent, file: FsEntry) => {
    e.stopPropagation();
    if (oos) {
      await oos.pocket.addFiles([file.path]).catch(() => {});
    }
    flashToast('Sent to Island');
  };

  const handleQuickLookFile = (file: FsEntry) => {
    if (oos) {
      void oos.shell.openNativeApp('quick-look', { filePath: file.path }).catch(() => {});
    }
  };

  const handleDragRecentFile = (e: React.DragEvent, file: FsEntry) => {
    if (oos) {
      e.preventDefault();
      oos.fs.startNativeDrag(file.path);
      return;
    }
    e.dataTransfer.setData('text/plain', file.path || file.name);
  };

  // 4 Offline Micro-Tools
  const handleOcrSnap = async () => {
    if (ocrBusy) return;
    setOcrBusy(true);
    try {
      if (oos) {
        const res = await oos.system.runOcrCapture();
        if (res.cancelled) {
          flashToast('OCR cancelled');
        } else if (res.text.trim()) {
          flashToast('OCR copied');
        } else {
          flashToast('No text found');
        }
      } else {
        const sample: ClipboardItem = {
          id: `ocr-${Date.now()}`,
          kind: 'ocr',
          text: 'Offline WinRT OCR ready (preview)',
          pinned: false,
          createdAt: Date.now(),
        };
        setClips((prev) => [sample, ...prev]);
        flashToast('OCR copied');
      }
    } catch {
      flashToast('OCR unavailable');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleColorPick = async () => {
    try {
      if (oos) {
        const res = await oos.system.pickColor();
        if (!res.cancelled && res.hex) {
          setPickedColor(res);
          flashToast(`Copied ${res.hex}`);
        }
      } else {
        const sample: ColorPickResult = {
          hex: '#111C2D',
          rgb: { r: 17, g: 28, b: 45 },
          copiedToClipboard: true,
        };
        setPickedColor(sample);
        flashToast('Copied #111C2D');
      }
    } catch {
      flashToast('Picker failed');
    }
  };

  const handleToggleTimer = () => {
    const next: FocusTimerState = focusTimer.active
      ? {
          ...focusTimer,
          active: false,
          paused: false,
          remainingSec: focusTimer.durationSec || 25 * 60,
        }
      : {
          ...focusTimer,
          active: true,
          paused: false,
          durationSec: 25 * 60,
          remainingSec: 25 * 60,
        };
    setFocusTimer(next);
    if (oos) {
      void oos.shell.setFocusTimer(next).catch(() => {});
    }
    flashToast(next.active ? '25m Focus started' : 'Focus stopped');
  };

  const handleToggleRain = () => {
    const next: AmbientSoundState = {
      ...ambient,
      enabled: !ambient.enabled,
      preset: ambient.preset || 'rain',
    };
    setAmbient(next);
    if (oos) {
      void oos.shell.setAmbientSound(next).catch(() => {});
    } else {
      void ambientDsp.syncState(next.enabled, next.preset, next.volume);
    }
    flashToast(next.enabled ? 'Ambient Rain On' : 'Ambient Rain Off');
  };

  // Debounced Scratchpad auto-save
  const handleScratchpadChange = (value: string) => {
    setScratchpad(value);
    scratchpadDirtyRef.current = true;
    setSaveState('saving');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      if (oos) {
        void oos.notes
          .saveScratchpad(value)
          .then((doc) => {
            setScratchpadId(doc.id);
            setSaveState('saved');
            scratchpadDirtyRef.current = false;
          })
          .catch(() => {
            setSaveState('saved');
            scratchpadDirtyRef.current = false;
          });
      } else {
        setSaveState('saved');
        scratchpadDirtyRef.current = false;
      }
    }, 450);
  };

  const cardStyle = (index: number): React.CSSProperties => ({
    opacity: entered ? 1 : 0,
    transform: entered ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(-28px, 0, 0) scale(0.96)',
    filter: entered ? 'blur(0px)' : 'blur(8px)',
    transition:
      'opacity 360ms cubic-bezier(0.16, 1, 0.3, 1), transform 460ms cubic-bezier(0.16, 1, 0.3, 1), filter 360ms cubic-bezier(0.16, 1, 0.3, 1)',
    transitionDelay: entered ? `${10 + index * 30}ms` : '0ms',
  });

  const displayTemp = weather
    ? tempUnit === 'F'
      ? `${Math.round((weather.temperatureC * 9) / 5 + 32)}°`
      : `${Math.round(weather.temperatureC)}°`
    : '--°';
  const cpuPct = telemetry ? `${Math.round(telemetry.cpuPct)}%` : '--%';
  const ramGb = telemetry ? `${(telemetry.ramUsedMb / 1024).toFixed(1)}G` : '--G';

  return (
    <aside
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="flex h-full w-full flex-col justify-center gap-2.5 px-2 py-2 select-none"
    >
      {/* Card 1: 1-Line Glance Header (Weather · CPU % · RAM GB · Pin) */}
      <div
        style={cardStyle(0)}
        className="glass flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-[12px]"
      >
        <div className="flex min-w-0 items-center gap-2 text-white/80">
          <span className="mono font-medium text-white">
            {displayTemp}
          </span>
          <span className="max-w-[74px] truncate text-white/75">
            {weather?.locationName || 'Local'}
          </span>
          <span className="text-white/20">·</span>
          <span className="text-white/50">
            CPU <span className="mono text-white/90">{cpuPct}</span>
          </span>
          <span className="text-white/50">
            RAM <span className="mono text-white/90">{ramGb}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={handleTogglePin}
          className={
            pinned
              ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[12px] font-medium text-black transition'
              : 'inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[12px] text-white/75 transition hover:bg-white/18 hover:text-white'
          }
          title={pinned ? 'Unpin Utility Wing' : 'Pin Utility Wing open'}
        >
          {pinned ? (
            <PinOff className="h-3 w-3" strokeWidth={1.8} />
          ) : (
            <Pin className="h-3 w-3" strokeWidth={1.8} />
          )}
          {pinned ? 'Pinned' : 'Pin'}
        </button>
      </div>

      {/* Card 2: Live Clipboard History */}
      <div
        style={cardStyle(1)}
        className="glass space-y-2 rounded-[20px] p-3.5 text-[12px]"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-white/82">Clipboard History</span>
          <span
            className="mono text-[11px] text-emerald-300 transition-opacity duration-200"
            style={{ opacity: toastMsg ? 1 : 0 }}
          >
            {toastMsg || 'Ready'}
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.04] px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-white/40" strokeWidth={1.6} />
          <input
            type="text"
            value={clipQuery}
            onChange={(e) => setClipQuery(e.target.value)}
            placeholder="Filter clipboard..."
            className="w-full bg-transparent text-[12px] text-white/90 placeholder-white/35 outline-none"
          />
        </div>

        <div className="max-h-[136px] space-y-1 overflow-y-auto pr-0.5">
          {filteredClips.length === 0 ? (
            <div className="py-3 text-center text-white/38">
              {clipQuery ? 'No matching clipboard items' : 'Copy text or links to capture'}
            </div>
          ) : (
            filteredClips.map((item) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => void handleCopyClip(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCopyClip(item);
                }}
                className="group flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-white/[0.045] px-2.5 py-1.5 transition hover:bg-white/[0.11]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ClipboardKindIcon kind={item.kind} />
                  <span className="truncate text-white/88">{item.text}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => void handlePinClip(e, item.id)}
                    className={`rounded-md p-1 transition ${
                      item.pinned
                        ? 'text-white'
                        : 'text-white/30 opacity-0 hover:bg-white/10 hover:text-white group-hover:opacity-100'
                    }`}
                    title={item.pinned ? 'Unpin item' : 'Pin item'}
                  >
                    <Pin className="h-3 w-3" strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => void handleRemoveClip(e, item.id)}
                    className="rounded-md p-1 text-white/30 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100"
                    title="Delete item"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Card 3: Auto-Watched Recent Downloads & Screenshots */}
      <div
        style={cardStyle(2)}
        className="glass space-y-2 rounded-[20px] p-3.5 text-[12px]"
      >
        <div className="flex items-center justify-between text-white/45">
          <span className="font-medium text-white/82">Recent Downloads &amp; Shots</span>
          <span className="text-[11px] text-white/40">Drag or Click</span>
        </div>

        <div className="max-h-[126px] space-y-1 overflow-y-auto pr-0.5">
          {recentFiles.length === 0 ? (
            <div className="py-3 text-center text-white/38">
              Watching Downloads &amp; Screenshots
            </div>
          ) : (
            recentFiles.slice(0, 6).map((file) => {
              const badge = fileBadgeStyle(file.extension);
              return (
                <div
                  key={file.path}
                  draggable
                  onDragStart={(e) => handleDragRecentFile(e, file)}
                  onClick={() => handleQuickLookFile(file)}
                  className="group flex cursor-grab items-center justify-between gap-2 rounded-xl bg-white/[0.045] px-2 py-1.5 transition hover:bg-white/[0.11] active:cursor-grabbing"
                  title="Click for Quick Look · Drag into any app"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`mono flex h-7 w-9 shrink-0 items-center justify-center rounded-lg border text-[10px] font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-white/90">{file.name}</div>
                      <div className="mono text-[11px] text-white/38">
                        {formatRelativeTime(file.modifiedAt)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => void handleSendToPocket(e, file)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/55 opacity-0 transition hover:bg-white/18 hover:text-white group-hover:opacity-100"
                    title="Send to Island Drop Pocket"
                  >
                    <Inbox className="h-3.5 w-3.5" strokeWidth={1.65} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Card 4: 4 Offline Native Micro-Tools */}
      <div style={cardStyle(3)} className="glass space-y-2 rounded-[20px] p-3 text-[12px]">
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <button
            type="button"
            onClick={() => void handleOcrSnap()}
            disabled={ocrBusy}
            className="flex flex-col items-center gap-1 rounded-xl bg-white/[0.05] px-1 py-2 transition hover:bg-white/[0.13] disabled:opacity-50"
            title="Offline WinRT Screen-to-Text OCR"
          >
            <ScanText className="h-4 w-4 text-white/85" strokeWidth={1.65} />
            <span className="text-white/78">{ocrBusy ? '...' : 'OCR'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleColorPick()}
            className="flex flex-col items-center gap-1 rounded-xl bg-white/[0.05] px-1 py-2 transition hover:bg-white/[0.13]"
            title="Screen Color Eyedropper"
          >
            <Pipette className="h-4 w-4 text-white/85" strokeWidth={1.65} />
            <span className="text-white/78">Color</span>
          </button>

          <button
            type="button"
            onClick={handleToggleTimer}
            className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 transition ${
              focusTimer.active
                ? 'bg-white/20 text-white'
                : 'bg-white/[0.05] text-white/78 hover:bg-white/[0.13]'
            }`}
            title="25m Focus Timer (synced with Island)"
          >
            <Timer className="h-4 w-4 text-white/90" strokeWidth={1.65} />
            <span className="mono text-[12px]">
              {focusTimer.active ? formatCountdown(focusTimer.remainingSec) : '25m'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleRain}
            className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 transition ${
              ambient.enabled
                ? 'bg-white/20 text-white'
                : 'bg-white/[0.05] text-white/78 hover:bg-white/[0.13]'
            }`}
            title="Procedural Offline Ambient Rain"
          >
            <CloudRain className="h-4 w-4 text-white/90" strokeWidth={1.65} />
            <span>Rain</span>
          </button>
        </div>

        {/* Live Color Picker Result Strip */}
        {pickedColor && (
          <div className="flex items-center justify-between rounded-xl bg-white/[0.06] px-2.5 py-1.5">
            <div className="flex items-center gap-2">
              <span
                className="h-4 w-4 rounded-md border border-white/25"
                style={{ backgroundColor: pickedColor.hex }}
              />
              <span className="mono text-[12px] text-white/90">{pickedColor.hex}</span>
              <span className="mono text-[11px] text-white/40">
                {pickedColor.rgb.r},{pickedColor.rgb.g},{pickedColor.rgb.b}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (oos) {
                  void oos.clipboard.copyText(pickedColor.hex).catch(() => {});
                } else if (navigator.clipboard) {
                  void navigator.clipboard.writeText(pickedColor.hex).catch(() => {});
                }
                flashToast(`Copied ${pickedColor.hex}`);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-[11px] text-white/85 transition hover:bg-white/18"
            >
              <Copy className="h-3 w-3" strokeWidth={1.6} />
              Copy
            </button>
          </div>
        )}
      </div>

      {/* Card 5: Persistent Auto-Saved Scratchpad */}
      <div
        style={cardStyle(4)}
        className="glass space-y-1.5 rounded-[20px] p-3.5 text-[12px]"
      >
        <div className="flex items-center justify-between">
          <span className="font-medium text-white/82">Scratchpad</span>
          <div className="flex items-center gap-2">
            <span className="mono inline-flex items-center gap-1 text-[11px] text-white/42">
              {saveState === 'saved' ? (
                <>
                  <Check className="h-3 w-3 text-white/50" strokeWidth={1.8} />
                  Synced
                </>
              ) : (
                'Saving...'
              )}
            </span>
            <button
              type="button"
              onClick={() =>
                oos?.shell.openNativeApp(
                  'notes',
                  scratchpadId ? { noteId: scratchpadId } : { scratchpad: true }
                )
              }
              className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-white/75 transition hover:bg-white/16 hover:text-white"
            >
              Notes
              <ArrowUpRight className="h-3 w-3" strokeWidth={1.7} />
            </button>
          </div>
        </div>
        <textarea
          value={scratchpad}
          onChange={(e) => handleScratchpadChange(e.target.value)}
          rows={3}
          placeholder="Quick thoughts, commands, or notes — synced live with O-OS Notes..."
          className="w-full resize-none bg-transparent text-[12px] leading-relaxed text-white/84 placeholder-white/30 outline-none"
        />
      </div>
    </aside>
  );
}
