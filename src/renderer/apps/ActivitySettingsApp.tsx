import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Cpu,
  HardDrive,
  Keyboard,
  Layers,
  MemoryStick,
  Network,
  Palette,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sliders,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AmbientSoundPreset,
  AudioState,
  HookConfig,
  ProcessInfo,
  SystemTelemetry,
  WorkspaceId,
  WorkspaceInfo,
} from '@shared/ipc-types';
import {
  DEFAULT_SETTINGS,
  WALLPAPER_PRESETS,
  type OosSettings,
} from '@shared/settings-schema';
import { fuzzyFilter } from '@shared/math-fuzzy';
import { ToggleSwitch, TrafficLights } from './shared';

// ============================================================================
// Types & Fallbacks
// ============================================================================

type ActiveSection = 'activity' | 'appearance' | 'shell' | 'audio' | 'shortcuts';
type ProcessSortKey = 'name' | 'pid' | 'cpuPct' | 'memoryMb';

const SPARKLINE_LEN = 32;

const FALLBACK_TELEMETRY: SystemTelemetry = {
  cpuPct: 16.4,
  ramUsedMb: 6960,
  ramTotalMb: 16384,
  ramPct: 42.5,
  diskPct: 11.2,
  netDownBytesPerSec: 428 * 1024,
  netUpBytesPerSec: 64 * 1024,
  uptimeSec: 18420,
  timestamp: Date.now(),
};

const FALLBACK_PROCESSES: ProcessInfo[] = [
  { pid: 14820, name: 'chrome.exe', title: 'Google Chrome', cpuPct: 6.2, memoryMb: 1420, responding: true },
  { pid: 11204, name: 'Code.exe', title: 'Visual Studio Code', cpuPct: 4.1, memoryMb: 890, responding: true },
  { pid: 9412, name: 'Spotify.exe', title: 'Spotify', cpuPct: 1.8, memoryMb: 265, responding: true },
  { pid: 8320, name: 'Discord.exe', title: 'Discord', cpuPct: 1.1, memoryMb: 342, responding: true },
  { pid: 4108, name: 'electron.exe', title: 'O-OS Shell', cpuPct: 0.7, memoryMb: 104, responding: true },
  { pid: 4112, name: 'o-os-bridge.exe', title: 'O-OS Native Bridge (C#)', cpuPct: 0.2, memoryMb: 14, responding: true },
  { pid: 2210, name: 'WindowsTerminal.exe', title: 'Windows Terminal', cpuPct: 0.1, memoryMb: 48, responding: true },
];

const FALLBACK_AUDIO: AudioState = {
  masterVolume: 0.68,
  masterMuted: false,
  deviceName: 'Speakers (Realtek High Definition Audio)',
  sessions: [
    { pid: 14820, processName: 'chrome.exe', displayName: 'Google Chrome', volume: 0.82, muted: false },
    { pid: 9412, processName: 'Spotify.exe', displayName: 'Spotify', volume: 0.64, muted: false },
    { pid: 8320, processName: 'Discord.exe', displayName: 'Discord', volume: 0.9, muted: false },
  ],
};

const FALLBACK_WORKSPACES: WorkspaceInfo[] = [
  { id: 'work', index: 1, name: 'Work', hwnds: [], splitLeftHwnd: null, splitRightHwnd: null, splitRatio: 50, layoutMode: 'desktop' },
  { id: 'study', index: 2, name: 'Study', hwnds: [], splitLeftHwnd: null, splitRightHwnd: null, splitRatio: 50, layoutMode: 'desktop' },
  { id: 'chill', index: 3, name: 'Chill', hwnds: [], splitLeftHwnd: null, splitRightHwnd: null, splitRatio: 50, layoutMode: 'desktop' },
];

const SHORTCUT_ITEMS: ReadonlyArray<{
  key: keyof HookConfig;
  combo: string;
  label: string;
  description: string;
}> = [
  { key: 'interceptAltTab', combo: 'Alt + Tab', label: 'Visual Window Switcher', description: 'Live glass carousel across workspaces' },
  { key: 'interceptSoloWin', combo: 'Win', label: 'Glass Launchpad', description: 'Solo Windows key tap opens Launchpad' },
  { key: 'interceptWinE', combo: 'Win + E', label: 'O-OS Finder', description: 'Opens O-OS Finder instead of Explorer' },
  { key: 'interceptWinV', combo: 'Win + V', label: 'Clipboard Utility Wing', description: 'Summons left Utility Wing clipboard history' },
  { key: 'interceptWinArrows', combo: 'Win + Arrows', label: 'Gapped Window Tiling', description: 'Split View 50/50, 68/32, maximize & restore' },
  { key: 'interceptCtrlShiftEsc', combo: 'Ctrl + Shift + Esc', label: 'O-OS Activity Monitor', description: 'Opens O-OS Process Manager & Settings' },
  { key: 'interceptAltSpace', combo: 'Alt + Space', label: 'Spotlight Search', description: 'Instant fuzzy apps, files, math & Pocket' },
  { key: 'interceptAltWorkspaces', combo: 'Alt + 1 / 2 / 3', label: 'Named Virtual Workspaces', description: 'Switch instantly between Work, Study & Chill' },
];

function resolveInitialSection(): ActiveSection {
  const params = new URLSearchParams(window.location.search);
  const tab = (params.get('tab') ?? params.get('section') ?? 'activity').toLowerCase();
  if (tab === 'settings' || tab === 'appearance') return 'appearance';
  if (tab === 'shell' || tab === 'workspaces') return 'shell';
  if (tab === 'audio' || tab === 'ambient') return 'audio';
  if (tab === 'shortcuts' || tab === 'safety') return 'shortcuts';
  return 'activity';
}

function formatNetRate(bytesPerSec: number): string {
  const kb = bytesPerSec / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB/s`;
  return `${Math.round(kb)} KB/s`;
}

// Minimalist Monochrome SVG Sparkline (Zero Neon)
function Sparkline({
  data,
  maxVal = 100,
}: {
  data: number[];
  maxVal?: number;
}): React.ReactElement {
  const width = 140;
  const height = 30;
  const points = data.length > 1 ? data : [0, ...data];
  const peak = Math.max(maxVal, ...points, 1);

  const coords = points.map((v, idx) => {
    const x = (idx / Math.max(1, points.length - 1)) * width;
    const y = height - Math.max(2, (Math.min(v, peak) / peak) * (height - 4));
    return { x, y };
  });

  const lineD = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="mt-2 h-7 w-full overflow-visible"
    >
      <path d={areaD} fill="rgba(244, 245, 248, 0.06)" />
      <path
        d={lineD}
        fill="none"
        stroke="rgba(244, 245, 248, 0.65)"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ============================================================================
// Main Component
// ============================================================================

export function ActivitySettingsApp(): React.ReactElement {
  const isElectron = typeof window !== 'undefined' && Boolean(window.oos);

  const [section, setSection] = useState<ActiveSection>(() => resolveInitialSection());

  // Telemetry & Processes
  const [telemetry, setTelemetry] = useState<SystemTelemetry>(FALLBACK_TELEMETRY);
  const [cpuHistory, setCpuHistory] = useState<number[]>(() => [14, 15, 18, 16, 15, 17, 16.4]);
  const [ramHistory, setRamHistory] = useState<number[]>(() => [41, 41.5, 42, 42.2, 42.1, 42.4, 42.5]);
  const [diskHistory, setDiskHistory] = useState<number[]>(() => [8, 12, 9, 14, 10, 11, 11.2]);
  const [netHistory, setNetHistory] = useState<number[]>(() => [180, 260, 310, 290, 410, 390, 492]);

  const [processes, setProcesses] = useState<ProcessInfo[]>(FALLBACK_PROCESSES);
  const [procQuery, setProcQuery] = useState('');
  const [procSort, setProcSort] = useState<ProcessSortKey>('cpuPct');
  const [procSortDir, setProcSortDir] = useState<'asc' | 'desc'>('desc');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [procMessage, setProcMessage] = useState<string | null>(null);

  // Settings, Workspaces & Audio
  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>(FALLBACK_WORKSPACES);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<WorkspaceId>('work');
  const [workspaceLabels, setWorkspaceLabels] = useState<Record<WorkspaceId, string>>(() => {
    try {
      const saved = window.localStorage.getItem('oos.workspaceNames');
      if (saved) return JSON.parse(saved) as Record<WorkspaceId, string>;
    } catch {
      // ignore
    }
    return { work: 'Work', study: 'Study', chill: 'Chill' };
  });
  const [audio, setAudio] = useState<AudioState>(FALLBACK_AUDIO);
  const [restoring, setRestoring] = useState(false);
  const [restoreDone, setRestoreDone] = useState(false);

  const msgTimerRef = useRef<number | null>(null);

  const pushTelemetryPoint = useCallback((t: SystemTelemetry) => {
    setTelemetry(t);
    setCpuHistory((prev) => [...prev.slice(-(SPARKLINE_LEN - 1)), t.cpuPct]);
    setRamHistory((prev) => [...prev.slice(-(SPARKLINE_LEN - 1)), t.ramPct]);
    setDiskHistory((prev) => [...prev.slice(-(SPARKLINE_LEN - 1)), t.diskPct]);
    setNetHistory((prev) => [
      ...prev.slice(-(SPARKLINE_LEN - 1)),
      Math.round((t.netDownBytesPerSec + t.netUpBytesPerSec) / 1024),
    ]);
  }, []);

  const flashProcMessage = useCallback((msg: string) => {
    setProcMessage(msg);
    if (msgTimerRef.current) window.clearTimeout(msgTimerRef.current);
    msgTimerRef.current = window.setTimeout(() => setProcMessage(null), 2800);
  }, []);

  const fetchProcesses = useCallback(async () => {
    if (!isElectron || !window.oos?.system) return;
    try {
      const list = await window.oos.system.listProcesses(120);
      if (Array.isArray(list)) setProcesses(list);
    } catch {
      // keep previous list
    }
  }, [isElectron]);

  // Initial load + live event subscriptions
  useEffect(() => {
    if (!isElectron || !window.oos) return;

    void window.oos.shell.getSettings().then(setSettings).catch(() => {});
    void window.oos.shell
      .getWorkspaces()
      .then((ws) => {
        setWorkspaces(ws.workspaces);
        setActiveWorkspaceId(ws.activeWorkspaceId);
      })
      .catch(() => {});
    void window.oos.audio.getState().then(setAudio).catch(() => {});
    void window.oos.system.getTelemetry().then(pushTelemetryPoint).catch(() => {});
    void fetchProcesses();

    const unsubs = [
      window.oos.onEvent('settings.changed', setSettings),
      window.oos.onEvent('system.telemetry', pushTelemetryPoint),
      window.oos.onEvent('audio.volumeChanged', setAudio),
      window.oos.onEvent('workspaces.changed', (ws) => {
        setWorkspaces(ws.workspaces);
        setActiveWorkspaceId(ws.activeWorkspaceId);
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isElectron, pushTelemetryPoint, fetchProcesses]);

  // Periodic polling while Activity Monitor is visible & auto-refresh is enabled
  useEffect(() => {
    if (section !== 'activity' || !autoRefresh) return;
    const id = window.setInterval(() => {
      if (isElectron && window.oos?.system) {
        void window.oos.system.getTelemetry().then(pushTelemetryPoint).catch(() => {});
        void fetchProcesses();
      } else {
        // Gentle preview drift when running outside Electron
        pushTelemetryPoint({
          ...FALLBACK_TELEMETRY,
          cpuPct: Number((14 + Math.random() * 6).toFixed(1)),
          ramPct: Number((41.5 + Math.random() * 1.5).toFixed(1)),
          diskPct: Number((8 + Math.random() * 8).toFixed(1)),
          netDownBytesPerSec: Math.round((250 + Math.random() * 350) * 1024),
          netUpBytesPerSec: Math.round((40 + Math.random() * 80) * 1024),
          timestamp: Date.now(),
        });
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [section, autoRefresh, isElectron, pushTelemetryPoint, fetchProcesses]);

  // Settings updater
  const updateSetting = useCallback(
    (patch: Partial<OosSettings>) => {
      setSettings((prev) => ({
        ...prev,
        ...patch,
        hooks: patch.hooks ? { ...prev.hooks, ...patch.hooks } : prev.hooks,
        ambientSound: patch.ambientSound
          ? { ...prev.ambientSound, ...patch.ambientSound }
          : prev.ambientSound,
      }));
      if (isElectron && window.oos?.shell) {
        void window.oos.shell.updateSettings(patch).then(setSettings).catch(() => {});
      }
    },
    [isElectron]
  );

  const updateHook = useCallback(
    (key: keyof HookConfig, value: boolean) => {
      const nextHooks: HookConfig = { ...settings.hooks, [key]: value };
      updateSetting({ hooks: nextHooks });
    },
    [settings.hooks, updateSetting]
  );

  const handleEndTask = useCallback(
    async (proc: ProcessInfo) => {
      setKillingPid(proc.pid);
      try {
        if (isElectron && window.oos?.system) {
          const ok = await window.oos.system.killProcess(proc.pid);
          if (ok) {
            setProcesses((prev) => prev.filter((p) => p.pid !== proc.pid));
            flashProcMessage(`Terminated ${proc.name} (PID ${proc.pid})`);
          } else {
            flashProcMessage(`Could not terminate ${proc.name} (elevated/protected)`);
          }
        } else {
          setProcesses((prev) => prev.filter((p) => p.pid !== proc.pid));
          flashProcMessage(`Terminated ${proc.name} (preview)`);
        }
      } catch {
        flashProcMessage(`Failed to terminate ${proc.name}`);
      } finally {
        setKillingPid(null);
      }
    },
    [isElectron, flashProcMessage]
  );

  const handleEmergencyRestore = useCallback(async () => {
    setRestoring(true);
    setRestoreDone(false);
    try {
      if (isElectron && window.oos?.shell) {
        await window.oos.shell.restoreStockWindows();
      }
      setRestoreDone(true);
      setTimeout(() => setRestoreDone(false), 3200);
    } finally {
      setRestoring(false);
    }
  }, [isElectron]);

  const handleWorkspaceLabelChange = (id: WorkspaceId, name: string): void => {
    const next = { ...workspaceLabels, [id]: name };
    setWorkspaceLabels(next);
    try {
      window.localStorage.setItem('oos.workspaceNames', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  // Filtered & sorted processes
  const visibleProcesses = useMemo(() => {
    const base = procQuery.trim()
      ? fuzzyFilter(processes, procQuery, (p) => [p.name, p.title ?? '', String(p.pid)]).map(
          (h) => h.item
        )
      : [...processes];

    if (procQuery.trim()) return base;

    base.sort((a, b) => {
      let cmp = 0;
      if (procSort === 'name') cmp = a.name.localeCompare(b.name);
      else if (procSort === 'pid') cmp = a.pid - b.pid;
      else if (procSort === 'cpuPct') cmp = a.cpuPct - b.cpuPct;
      else if (procSort === 'memoryMb') cmp = a.memoryMb - b.memoryMb;
      return procSortDir === 'asc' ? cmp : -cmp;
    });

    return base;
  }, [processes, procQuery, procSort, procSortDir]);

  const toggleProcSort = (key: ProcessSortKey): void => {
    if (procSort === key) {
      setProcSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setProcSort(key);
      setProcSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const navItems: Array<{
    id: ActiveSection;
    group: 'monitor' | 'settings';
    label: string;
    Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  }> = [
    { id: 'activity', group: 'monitor', label: 'Activity Monitor', Icon: Activity },
    { id: 'appearance', group: 'settings', label: 'Appearance & Glass', Icon: Palette },
    { id: 'shell', group: 'settings', label: 'Shell & Workspaces', Icon: Layers },
    { id: 'audio', group: 'settings', label: 'Audio & Ambient', Icon: Volume2 },
    { id: 'shortcuts', group: 'settings', label: 'Shortcuts & Safety', Icon: Keyboard },
  ];

  const sectionTitle = navItems.find((n) => n.id === section)?.label ?? 'Activity Monitor';

  return (
    <div className="glass flex h-full w-full flex-col overflow-hidden rounded-[16px] text-white/90">
      {/* ==================== TITLEBAR ==================== */}
      <header className="drag-region flex h-11 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#11141e]/85 px-4 text-[12px]">
        <div className="flex items-center gap-3">
          <TrafficLights />
          <span className="font-semibold text-white">{sectionTitle}</span>
        </div>
        <div className="mono hidden text-white/40 sm:block">
          Ctrl+Shift+Esc · O-OS System Console
        </div>
      </header>

      {/* ==================== BODY: FROSTED SIDEBAR + CONTENT ==================== */}
      <div className="flex min-h-0 flex-1">
        <aside className="app-sidebar flex w-52 shrink-0 flex-col justify-between overflow-y-auto p-3 text-[12px]">
          <div className="space-y-4">
            <div className="space-y-0.5">
              <div className="px-2 pb-1 font-medium text-white/38">Monitor</div>
              {navItems
                .filter((i) => i.group === 'monitor')
                .map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSection(id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      section === id
                        ? 'bg-white/[0.12] font-medium text-white'
                        : 'text-white/65 hover:bg-white/[0.06] hover:text-white/90'
                    }`}
                  >
                    <Icon size={14} strokeWidth={1.65} />
                    <span>{label}</span>
                  </button>
                ))}
            </div>

            <div className="space-y-0.5">
              <div className="px-2 pb-1 font-medium text-white/38">System Settings</div>
              {navItems
                .filter((i) => i.group === 'settings')
                .map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSection(id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      section === id
                        ? 'bg-white/[0.12] font-medium text-white'
                        : 'text-white/65 hover:bg-white/[0.06] hover:text-white/90'
                    }`}
                  >
                    <Icon size={14} strokeWidth={1.65} />
                    <span>{label}</span>
                  </button>
                ))}
            </div>
          </div>

          {/* Permanent Safety Footer Shortcut Reminder */}
          <div className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5 text-[12px]">
            <div className="flex items-center gap-1.5 font-medium text-white/75">
              <ShieldAlert size={13} strokeWidth={1.65} className="text-[#febc2e]" />
              <span>Emergency Restore</span>
            </div>
            <div className="mono mt-1 text-[11px] text-white/45">Ctrl + Alt + Shift + R</div>
          </div>
        </aside>

        {/* Main Content Canvas */}
        <main className="app-body flex-1 overflow-y-auto p-5 text-[12px]">
          {/* ==================== SECTION 1: ACTIVITY MONITOR ==================== */}
          {section === 'activity' && (
            <div className="mx-auto max-w-4xl space-y-5">
              {/* 4 Live Telemetry Summary Cards with Sparklines */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                  <div className="flex items-center justify-between text-white/45">
                    <span>CPU Usage</span>
                    <Cpu size={14} strokeWidth={1.6} />
                  </div>
                  <div className="mono mt-1 text-[22px] font-light text-white">
                    {telemetry.cpuPct.toFixed(1)}%
                  </div>
                  <Sparkline data={cpuHistory} maxVal={100} />
                </div>

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                  <div className="flex items-center justify-between text-white/45">
                    <span>Memory</span>
                    <MemoryStick size={14} strokeWidth={1.6} />
                  </div>
                  <div className="mono mt-1 text-[22px] font-light text-white">
                    {(telemetry.ramUsedMb / 1024).toFixed(1)}{' '}
                    <span className="text-[13px] text-white/45">
                      / {(telemetry.ramTotalMb / 1024).toFixed(0)} GB
                    </span>
                  </div>
                  <Sparkline data={ramHistory} maxVal={100} />
                </div>

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                  <div className="flex items-center justify-between text-white/45">
                    <span>Disk Activity</span>
                    <HardDrive size={14} strokeWidth={1.6} />
                  </div>
                  <div className="mono mt-1 text-[22px] font-light text-white">
                    {telemetry.diskPct.toFixed(0)}%
                  </div>
                  <Sparkline data={diskHistory} maxVal={100} />
                </div>

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                  <div className="flex items-center justify-between text-white/45">
                    <span>Network</span>
                    <Network size={14} strokeWidth={1.6} />
                  </div>
                  <div className="mono mt-1 flex items-baseline gap-2 text-[14px] text-white">
                    <span>↓ {formatNetRate(telemetry.netDownBytesPerSec)}</span>
                    <span className="text-[12px] text-white/45">
                      ↑ {formatNetRate(telemetry.netUpBytesPerSec)}
                    </span>
                  </div>
                  <Sparkline data={netHistory} maxVal={Math.max(500, ...netHistory)} />
                </div>
              </div>

              {/* Process Controls Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex w-60 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
                    <Search size={13} className="text-white/40" />
                    <input
                      value={procQuery}
                      onChange={(e) => setProcQuery(e.target.value)}
                      placeholder="Filter processes or PID..."
                      className="w-full bg-transparent text-[12px] text-white placeholder-white/35 outline-none"
                    />
                    {procQuery && (
                      <button
                        type="button"
                        onClick={() => setProcQuery('')}
                        className="text-white/40 hover:text-white"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                  <span className="mono text-white/45">{visibleProcesses.length} processes</span>
                </div>

                <div className="flex items-center gap-2">
                  {procMessage && <span className="text-white/65">{procMessage}</span>}
                  <button
                    type="button"
                    onClick={() => setAutoRefresh((r) => !r)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition ${
                      autoRefresh
                        ? 'border-white/15 bg-white/[0.08] text-white'
                        : 'border-white/[0.07] bg-white/[0.03] text-white/55 hover:text-white'
                    }`}
                  >
                    {autoRefresh ? <Pause size={12} /> : <Play size={12} />}
                    <span>{autoRefresh ? 'Live' : 'Paused'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void fetchProcesses()}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 py-1.5 text-white/80 transition hover:bg-white/[0.12] hover:text-white"
                  >
                    <RefreshCw size={12} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Sortable Process Table */}
              <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02]">
                <div className="grid grid-cols-12 border-b border-white/[0.06] bg-white/[0.04] px-4 py-2 font-medium text-white/45">
                  {(
                    [
                      { key: 'name', label: 'Process Name', cls: 'col-span-5 justify-start' },
                      { key: 'pid', label: 'PID', cls: 'col-span-2 justify-end' },
                      { key: 'cpuPct', label: 'CPU %', cls: 'col-span-2 justify-end' },
                      { key: 'memoryMb', label: 'Memory', cls: 'col-span-2 justify-end' },
                    ] as const
                  ).map(({ key, label, cls }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleProcSort(key)}
                      className={`flex items-center gap-1 transition hover:text-white/85 ${cls}`}
                    >
                      <span>{label}</span>
                      {procSort === key &&
                        (procSortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  ))}
                  <div className="col-span-1 text-right">Task</div>
                </div>

                <div className="max-h-[340px] divide-y divide-white/[0.045] overflow-y-auto">
                  {visibleProcesses.map((proc) => {
                    const isOosNative =
                      proc.name.toLowerCase().includes('o-os') ||
                      (proc.title ?? '').toLowerCase().includes('o-os');
                    return (
                      <div
                        key={proc.pid}
                        className="grid grid-cols-12 items-center px-4 py-2.5 transition hover:bg-white/[0.035]"
                      >
                        <div className="col-span-5 min-w-0 pr-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`truncate font-medium ${
                                isOosNative ? 'text-emerald-300' : 'text-white/90'
                              }`}
                            >
                              {proc.title || proc.name}
                            </span>
                            {isOosNative && (
                              <span className="mono shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] text-emerald-200">
                                Native
                              </span>
                            )}
                          </div>
                          {proc.title && proc.title !== proc.name && (
                            <div className="mono truncate text-[11px] text-white/35">
                              {proc.name}
                            </div>
                          )}
                        </div>
                        <div className="mono col-span-2 text-right text-white/50">{proc.pid}</div>
                        <div className="mono col-span-2 text-right text-white/85">
                          {proc.cpuPct.toFixed(1)}%
                        </div>
                        <div className="mono col-span-2 text-right text-white/65">
                          {Math.round(proc.memoryMb).toLocaleString()} MB
                        </div>
                        <div className="col-span-1 text-right">
                          {isOosNative ? (
                            <span className="text-white/30">—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={killingPid === proc.pid}
                              onClick={() => void handleEndTask(proc)}
                              className="rounded-md bg-white/[0.07] px-2 py-1 text-[12px] text-white/80 transition hover:bg-rose-500/30 hover:text-rose-100 disabled:opacity-40"
                            >
                              End
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== SECTION 2: APPEARANCE & GLASS ==================== */}
          {section === 'appearance' && (
            <div className="mx-auto max-w-3xl space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                  Appearance &amp; Glass
                </h2>
                <p className="mt-0.5 text-white/45">
                  Calibrate native Windows 10 DWM Acrylic translucency and Sequoia atmospheric surfaces.
                </p>
              </div>

              {/* Glass Sliders */}
              <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white/90">Glass Frost Alpha</span>
                    <span className="mono text-white/65">
                      {Math.round(settings.glassAlpha * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.88}
                    step={0.01}
                    value={settings.glassAlpha}
                    onChange={(e) => updateSetting({ glassAlpha: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div className="space-y-2 border-t border-white/[0.06] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white/90">Glass Blur Radius</span>
                    <span className="mono text-white/65">{settings.glassBlurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={16}
                    max={64}
                    step={2}
                    value={settings.glassBlurPx}
                    onChange={(e) => updateSetting({ glassBlurPx: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Optical Depth Focus Softening</div>
                    <div className="text-white/45">
                      Subtly softens unfocused windows (auto-disabled for fullscreen games &amp; video)
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.opticalFocusSoftening}
                    onChange={(v) => updateSetting({ opticalFocusSoftening: v })}
                    ariaLabel="Optical Depth Focus Softening"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Force Dark Win32 Titlebars</div>
                    <div className="text-white/45">
                      Applies DWMWA_USE_IMMERSIVE_DARK_MODE to native third-party apps
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.forceDarkTitlebars}
                    onChange={(v) => updateSetting({ forceDarkTitlebars: v })}
                    ariaLabel="Force Dark Titlebars"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Auto-Calibrate Glass to Wallpaper</div>
                    <div className="text-white/45">
                      Dynamically balances opacity from sampled wallpaper luminance
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.autoCalibrateGlass}
                    onChange={(v) => updateSetting({ autoCalibrateGlass: v })}
                    ariaLabel="Auto-Calibrate Glass"
                  />
                </div>
              </div>

              {/* 5 Sequoia Twilight Wallpaper Presets */}
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-white/90">Sequoia Twilight Wallpapers</div>
                    <div className="text-white/45">
                      Monochrome architectural atmospheric backdrops
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-white/60">
                    <span>Use System Wallpaper</span>
                    <ToggleSwitch
                      checked={settings.useSystemWallpaper}
                      onChange={(v) => updateSetting({ useSystemWallpaper: v })}
                      ariaLabel="Use System Wallpaper"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3 md:grid-cols-5">
                  {WALLPAPER_PRESETS.map((preset) => {
                    const selected = settings.wallpaperPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateSetting({
                            wallpaperPresetId: preset.id,
                            useSystemWallpaper: false,
                          })
                        }
                        className={`group flex flex-col overflow-hidden rounded-xl border text-left transition ${
                          selected
                            ? 'border-white/60 bg-white/[0.08]'
                            : 'border-white/[0.08] bg-white/[0.02] hover:border-white/25'
                        }`}
                      >
                        <div
                          className="relative h-16 w-full"
                          style={{ background: preset.gradientCss }}
                        >
                          {selected && (
                            <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black">
                              <Check size={12} strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <div className="p-2">
                          <div className="truncate font-medium text-white/90">{preset.name}</div>
                          <div className="truncate text-[11px] text-white/40">{preset.subtitle}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== SECTION 3: SHELL & WORKSPACES ==================== */}
          {section === 'shell' && (
            <div className="mx-auto max-w-3xl space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                  Shell &amp; Workspaces
                </h2>
                <p className="mt-0.5 text-white/45">
                  Configure Windows Taskbar integration, Utility Wing pinning, Split View spacing, and virtual workspaces.
                </p>
              </div>

              <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-white/90">Hide Windows Taskbar</div>
                    <div className="text-white/45">
                      Safely hides stock taskbar while O-OS is running (auto-restored on exit or crash)
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.hideWindowsTaskbar}
                    onChange={(v) => updateSetting({ hideWindowsTaskbar: v })}
                    ariaLabel="Hide Windows Taskbar"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Pin Utility Wing</div>
                    <div className="text-white/45">
                      Keep the left-edge Clipboard, Downloads &amp; Scratchpad drawer open
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.wingPinned}
                    onChange={(v) => {
                      updateSetting({ wingPinned: v });
                      void window.oos?.shell.setWingPinned(v).catch(() => {});
                    }}
                    ariaLabel="Pin Utility Wing"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Auto-Dissolve Dock in Split / Maximized</div>
                    <div className="text-white/45">
                      Folds bottom Dock into a 3px glass thread so apps use 97% of vertical height
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.dockAutoDissolve}
                    onChange={(v) => updateSetting({ dockAutoDissolve: v })}
                    ariaLabel="Auto-Dissolve Dock"
                  />
                </div>

                <div className="space-y-2 border-t border-white/[0.06] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white/90">Split View Gap</span>
                    <span className="mono text-white/65">{settings.splitGapPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={2}
                    value={settings.splitGapPx}
                    onChange={(e) => updateSetting({ splitGapPx: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <div>
                    <div className="font-medium text-white/90">Launch O-OS at Windows Startup</div>
                    <div className="text-white/45">
                      Start the glass shell automatically when you sign in
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.launchAtLogin}
                    onChange={(v) => updateSetting({ launchAtLogin: v })}
                    ariaLabel="Launch at Startup"
                  />
                </div>
              </div>

              {/* Workspace Names */}
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="font-medium text-white/90">Named Virtual Workspaces</div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {workspaces.map((ws) => {
                    const isActive = ws.id === activeWorkspaceId;
                    return (
                      <div
                        key={ws.id}
                        className={`rounded-xl border p-3 transition ${
                          isActive
                            ? 'border-white/30 bg-white/[0.08]'
                            : 'border-white/[0.07] bg-white/[0.02]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-white/45">
                          <span className="mono">Alt + {ws.index}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveWorkspaceId(ws.id);
                              void window.oos?.shell.switchWorkspace(ws.id).catch(() => {});
                            }}
                            className={`rounded px-1.5 py-0.5 text-[11px] transition ${
                              isActive
                                ? 'bg-white text-black font-medium'
                                : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.15]'
                            }`}
                          >
                            {isActive ? 'Active' : 'Switch'}
                          </button>
                        </div>
                        <input
                          value={workspaceLabels[ws.id] ?? ws.name}
                          onChange={(e) => handleWorkspaceLabelChange(ws.id, e.target.value)}
                          className="mt-2 w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-white/30"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== SECTION 4: AUDIO & AMBIENT ==================== */}
          {section === 'audio' && (
            <div className="mx-auto max-w-3xl space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                  Audio &amp; Ambient
                </h2>
                <p className="mt-0.5 text-white/45">
                  Windows Core Audio master &amp; per-application mixer plus procedural focus soundscapes.
                </p>
              </div>

              {/* Master & Per-App Mixer */}
              <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-medium text-white/90">
                    <Sliders size={14} strokeWidth={1.65} />
                    <span>Windows Audio Mixer</span>
                  </div>
                  {audio.deviceName && (
                    <span className="truncate text-white/40">{audio.deviceName}</span>
                  )}
                </div>

                {/* Master Volume */}
                <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !audio.masterMuted;
                      setAudio((prev) => ({ ...prev, masterMuted: next }));
                      void window.oos?.audio.setMasterMute(next).catch(() => {});
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white/85 hover:bg-white/[0.15]"
                  >
                    {audio.masterMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>
                  <span className="w-32 shrink-0 font-medium text-white">Master Output</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={audio.masterMuted ? 0 : audio.masterVolume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setAudio((prev) => ({ ...prev, masterVolume: val, masterMuted: false }));
                      void window.oos?.audio.setMasterVolume(val).catch(() => {});
                    }}
                    className="flex-1"
                  />
                  <span className="mono w-10 text-right text-white/75">
                    {audio.masterMuted ? 'Mute' : `${Math.round(audio.masterVolume * 100)}%`}
                  </span>
                </div>

                {/* Per-App Sessions */}
                <div className="space-y-2">
                  {audio.sessions.length === 0 ? (
                    <div className="py-4 text-center text-white/40">
                      No active application audio sessions
                    </div>
                  ) : (
                    audio.sessions.map((sess) => (
                      <div
                        key={sess.pid}
                        className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const nextMuted = !sess.muted;
                            setAudio((prev) => ({
                              ...prev,
                              sessions: prev.sessions.map((s) =>
                                s.pid === sess.pid ? { ...s, muted: nextMuted } : s
                              ),
                            }));
                            void window.oos?.audio.setAppMute(sess.pid, nextMuted).catch(() => {});
                          }}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/75 hover:bg-white/[0.12]"
                        >
                          {sess.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                        </button>
                        <div className="w-32 shrink-0 truncate">
                          <div className="truncate font-medium text-white/85">
                            {sess.displayName || sess.processName}
                          </div>
                          <div className="mono text-[11px] text-white/35">PID {sess.pid}</div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={sess.muted ? 0 : sess.volume}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setAudio((prev) => ({
                              ...prev,
                              sessions: prev.sessions.map((s) =>
                                s.pid === sess.pid ? { ...s, volume: val, muted: false } : s
                              ),
                            }));
                            void window.oos?.audio.setAppVolume(sess.pid, val).catch(() => {});
                          }}
                          className="flex-1"
                        />
                        <span className="mono w-10 text-right text-white/65">
                          {sess.muted ? 'Mute' : `${Math.round(sess.volume * 100)}%`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Ambient Soundscape */}
              <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-white/90">Offline Procedural Ambient Sound</div>
                    <div className="text-white/45">
                      Real-time Web Audio synthesizer with zero audio files or network usage
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.ambientSound.enabled}
                    onChange={(enabled) => {
                      const next = { ...settings.ambientSound, enabled };
                      updateSetting({ ambientSound: next });
                      void window.oos?.shell.setAmbientSound(next).catch(() => {});
                    }}
                    ariaLabel="Enable Ambient Sound"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'rain', label: 'Soft Rain' },
                      { id: 'brown-noise', label: 'Brown Noise' },
                      { id: 'warm-pad', label: 'Warm Pad' },
                    ] as ReadonlyArray<{ id: AmbientSoundPreset; label: string }>
                  ).map((p) => {
                    const active = settings.ambientSound.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const next = { ...settings.ambientSound, preset: p.id };
                          updateSetting({ ambientSound: next });
                          void window.oos?.shell.setAmbientSound(next).catch(() => {});
                        }}
                        className={`rounded-xl border px-3 py-2 text-center font-medium transition ${
                          active
                            ? 'border-white/35 bg-white/[0.13] text-white'
                            : 'border-white/[0.07] bg-white/[0.02] text-white/60 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-white/75">
                    <span>Ambient Volume</span>
                    <span className="mono">{Math.round(settings.ambientSound.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={settings.ambientSound.volume}
                    onChange={(e) => {
                      const next = { ...settings.ambientSound, volume: Number(e.target.value) };
                      updateSetting({ ambientSound: next });
                      void window.oos?.shell.setAmbientSound(next).catch(() => {});
                    }}
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ==================== SECTION 5: SHORTCUTS & SAFETY ==================== */}
          {section === 'shortcuts' && (
            <div className="mx-auto max-w-3xl space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                  Shortcuts &amp; Safety
                </h2>
                <p className="mt-0.5 text-white/45">
                  Control individual low-level keyboard hooks. Emergency Restore can never be disabled.
                </p>
              </div>

              {/* Permanent Non-Disableable Emergency Restore Panel */}
              <div className="rounded-2xl border border-[#febc2e]/30 bg-[#febc2e]/[0.06] p-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-white">
                      <AlertTriangle size={15} className="text-[#febc2e]" />
                      <span>Permanent Emergency Restore</span>
                      <span className="mono rounded bg-white/10 px-2 py-0.5 text-[11px] text-white/90">
                        Ctrl + Alt + Shift + R
                      </span>
                    </div>
                    <p className="max-w-lg leading-relaxed text-white/65">
                      Always active and non-disableable. Immediately restores the stock Windows 10
                      Taskbar, resets WorkArea bounds, and releases all window overrides.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleEmergencyRestore()}
                    className="flex shrink-0 items-center gap-2 rounded-xl bg-white px-3.5 py-2 font-medium text-black transition hover:opacity-90 disabled:opacity-50"
                  >
                    {restoreDone ? <Check size={14} /> : <RotateCcw size={14} />}
                    <span>
                      {restoreDone
                        ? 'Taskbar & WorkArea Restored'
                        : restoring
                          ? 'Restoring...'
                          : 'Restore Windows Taskbar & WorkArea Now'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Individual Hook Toggles */}
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-white/[0.03]">
                {SHORTCUT_ITEMS.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-medium text-white/90">{item.label}</span>
                        <kbd className="mono rounded-md border border-white/[0.09] bg-black/35 px-2 py-0.5 text-[11px] text-white/75">
                          {item.combo}
                        </kbd>
                      </div>
                      <div className="mt-0.5 text-white/45">{item.description}</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.hooks[item.key]}
                      onChange={(v) => updateHook(item.key, v)}
                      ariaLabel={item.label}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
