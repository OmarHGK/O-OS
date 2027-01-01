import React, { useEffect, useState } from 'react';
import {
  CloudRain,
  Eye,
  LayoutPanelLeft,
  Monitor,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind,
  Waves,
} from 'lucide-react';
import type {
  AmbientSoundPreset,
  AmbientSoundState,
  AudioState,
} from '@shared/ipc-types';
import {
  DEFAULT_SETTINGS,
  WALLPAPER_PRESETS,
  type OosSettings,
} from '@shared/settings-schema';
import { ambientDsp } from '../lib/audio-dsp';
import {
  AppIconTile,
  cleanExeLabel,
  getOos,
  normalizeVolumeScalar,
} from '../lib/oos-helpers';

const FALLBACK_AUDIO: AudioState = {
  masterVolume: 0.68,
  masterMuted: false,
  deviceName: 'Speakers (Realtek High Definition Audio)',
  sessions: [
    { pid: 1204, processName: 'chrome.exe', displayName: 'Chrome', volume: 0.72, muted: false },
    { pid: 2410, processName: 'Spotify.exe', displayName: 'Spotify', volume: 0.54, muted: false },
    { pid: 3892, processName: 'Discord.exe', displayName: 'Discord', volume: 0.85, muted: false },
  ],
};

const AMBIENT_MODES: ReadonlyArray<{
  preset: AmbientSoundPreset;
  label: string;
  icon: 'rain' | 'brown' | 'pad';
}> = [
  { preset: 'rain', label: 'Rain', icon: 'rain' },
  { preset: 'brown-noise', label: 'Brown', icon: 'brown' },
  { preset: 'warm-pad', label: 'Pad', icon: 'pad' },
];

export function ControlCenter(): React.ReactElement {
  const oos = getOos();

  const [entered, setEntered] = useState(false);
  const [settings, setSettings] = useState<OosSettings>(DEFAULT_SETTINGS);
  const [audio, setAudio] = useState<AudioState>(() =>
    oos ? { masterVolume: 0.7, masterMuted: false, sessions: [] } : FALLBACK_AUDIO
  );
  const [ambient, setAmbient] = useState<AmbientSoundState>(DEFAULT_SETTINGS.ambientSound);
  const [restoreDone, setRestoreDone] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!oos) return;

    const hydrate = () => {
      void oos.shell.getSettings().then(setSettings).catch(() => {});
      void oos.audio.getState().then(setAudio).catch(() => {});
      void oos.shell.getAmbientSound().then(setAmbient).catch(() => {});
    };

    hydrate();

    const unsubs = [
      oos.onEvent('settings.changed', setSettings),
      oos.onEvent('audio.volumeChanged', setAudio),
      oos.onEvent('ambientSound.changed', setAmbient),
      oos.onEvent('wing.pinChanged', ({ pinned }) => {
        setSettings((prev) => ({ ...prev, wingPinned: pinned }));
      }),
      oos.onEvent('overlay.visibilityChanged', ({ view, visible }) => {
        if (view !== 'control-center') return;
        if (visible) {
          setEntered(false);
          hydrate();
          requestAnimationFrame(() => setEntered(true));
        } else {
          setEntered(false);
        }
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [oos]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && oos) {
        void oos.shell.closeOverlay('control-center').catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [oos]);

  const updateSettingsPatch = (patch: Partial<OosSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      document.documentElement.style.setProperty('--glass-blur', `${next.glassBlurPx}px`);
      document.documentElement.style.setProperty('--glass-alpha', String(next.glassAlpha));
      return next;
    });
    if (oos) {
      void oos.shell.updateSettings(patch).catch(() => {});
    }
  };

  // Core Audio controls
  const handleMasterVolume = (scalar: number) => {
    setAudio((prev) => ({ ...prev, masterVolume: scalar, masterMuted: false }));
    if (oos) {
      void oos.audio.setMasterVolume(scalar).catch(() => {});
    }
  };

  const handleMasterMute = () => {
    const nextMuted = !audio.masterMuted;
    setAudio((prev) => ({ ...prev, masterMuted: nextMuted }));
    if (oos) {
      void oos.audio.setMasterMute(nextMuted).catch(() => {});
    }
  };

  const handleAppVolume = (pid: number, scalar: number) => {
    setAudio((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.pid === pid ? { ...s, volume: scalar, muted: false } : s
      ),
    }));
    if (oos) {
      void oos.audio.setAppVolume(pid, scalar).catch(() => {});
    }
  };

  const handleAppMute = (pid: number, muted: boolean) => {
    setAudio((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => (s.pid === pid ? { ...s, muted } : s)),
    }));
    if (oos) {
      void oos.audio.setAppMute(pid, muted).catch(() => {});
    }
  };

  // Ambient Sound controls
  const updateAmbient = (patch: Partial<AmbientSoundState>) => {
    const next: AmbientSoundState = { ...ambient, ...patch };
    setAmbient(next);
    if (oos) {
      void oos.shell.setAmbientSound(next).catch(() => {});
    } else {
      void ambientDsp.syncState(next.enabled, next.preset, next.volume);
    }
  };

  const handleEmergencyRestore = async () => {
    if (oos) {
      await oos.shell.restoreStockWindows().catch(() => {});
    }
    setRestoreDone(true);
    window.setTimeout(() => setRestoreDone(false), 2400);
  };

  const masterScalar = normalizeVolumeScalar(audio.masterVolume);
  const masterPct = Math.round(masterScalar * 100);

  return (
    <div
      className="flex h-full w-full items-start justify-end p-2.5 select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && oos) {
          void oos.shell.closeOverlay('control-center').catch(() => {});
        }
      }}
    >
      <aside
        className="glass max-h-full w-[320px] space-y-2.5 overflow-y-auto rounded-[22px] p-3.5 text-[12px]"
        style={{
          opacity: entered ? 1 : 0,
          transform: entered ? 'translate3d(0,0,0) scale(1)' : 'translate3d(0,-10px,0) scale(0.96)',
          filter: entered ? 'blur(0px)' : 'blur(6px)',
          transition:
            'opacity 320ms cubic-bezier(0.16, 1, 0.3, 1), transform 380ms cubic-bezier(0.16, 1, 0.3, 1), filter 300ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Section 1: Real Windows Core Audio Per-App Volume Mixer */}
        <section className="space-y-2.5 rounded-2xl bg-white/[0.05] p-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-white/85">Audio Mixer</span>
            <span className="mono text-[11px] text-white/50">
              {audio.masterMuted ? 'Muted' : `Master ${masterPct}%`}
            </span>
          </div>

          {/* Master Slider */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleMasterMute}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition ${
                audio.masterMuted
                  ? 'bg-white/18 text-white'
                  : 'bg-white/[0.08] text-white/85 hover:bg-white/16'
              }`}
              title={audio.masterMuted ? 'Unmute Master' : 'Mute Master'}
            >
              {audio.masterMuted || masterPct === 0 ? (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.7} />
              ) : (
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={audio.masterMuted ? 0 : masterPct}
              onChange={(e) => handleMasterVolume(Number(e.target.value) / 100)}
              className="flex-1"
              aria-label="Master Volume"
            />
            <span className="mono w-8 text-right text-[11px] text-white/70">
              {audio.masterMuted ? '0%' : `${masterPct}%`}
            </span>
          </div>

          {/* Per-App Audio Sessions */}
          {audio.sessions.length > 0 ? (
            <div className="space-y-2 border-t border-white/[0.06] pt-2">
              {audio.sessions.map((session) => {
                const appScalar = normalizeVolumeScalar(session.volume);
                const appPct = Math.round(appScalar * 100);
                const label = session.displayName || cleanExeLabel(session.processName);
                return (
                  <div key={session.pid} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAppMute(session.pid, !session.muted)}
                      className="shrink-0 opacity-90 transition hover:opacity-100"
                      title={session.muted ? `Unmute ${label}` : `Mute ${label}`}
                    >
                      <AppIconTile
                        name={label}
                        iconPath={session.iconPath}
                        sizeClass="w-6 h-6"
                        roundedClass="rounded-[7px]"
                      />
                    </button>
                    <span
                      className={`w-[62px] truncate text-[12px] ${
                        session.muted ? 'text-white/35 line-through' : 'text-white/82'
                      }`}
                    >
                      {label}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={session.muted ? 0 : appPct}
                      onChange={(e) =>
                        handleAppVolume(session.pid, Number(e.target.value) / 100)
                      }
                      className="flex-1"
                      aria-label={`${label} Volume`}
                    />
                    <span className="mono w-8 text-right text-[11px] text-white/50">
                      {session.muted ? '0%' : `${appPct}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="border-t border-white/[0.06] pt-2 text-center text-[11px] text-white/38">
              No active app audio streams detected
            </div>
          )}
        </section>

        {/* Section 2: Procedural Ambient Sound Synthesizer */}
        <section className="space-y-2.5 rounded-2xl bg-white/[0.05] p-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-white/85">Ambient Sound</span>
            <button
              type="button"
              onClick={() => updateAmbient({ enabled: !ambient.enabled })}
              className={
                ambient.enabled
                  ? 'rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-black transition'
                  : 'rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-white/75 transition hover:bg-white/18 hover:text-white'
              }
            >
              {ambient.enabled ? 'Playing' : 'Off'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {AMBIENT_MODES.map((m) => {
              const selected = ambient.preset === m.preset;
              return (
                <button
                  key={m.preset}
                  type="button"
                  onClick={() =>
                    updateAmbient({
                      preset: m.preset,
                      enabled: selected ? !ambient.enabled : true,
                    })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[12px] transition ${
                    selected && ambient.enabled
                      ? 'bg-white/18 font-medium text-white'
                      : selected
                        ? 'bg-white/10 text-white/85'
                        : 'bg-white/[0.04] text-white/55 hover:bg-white/[0.09] hover:text-white/85'
                  }`}
                >
                  {m.icon === 'rain' && <CloudRain className="h-3.5 w-3.5" strokeWidth={1.65} />}
                  {m.icon === 'brown' && <Wind className="h-3.5 w-3.5" strokeWidth={1.65} />}
                  {m.icon === 'pad' && <Waves className="h-3.5 w-3.5" strokeWidth={1.65} />}
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] text-white/50">Level</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambient.volume * 100)}
              onChange={(e) => updateAmbient({ volume: Number(e.target.value) / 100 })}
              className="flex-1"
              aria-label="Ambient Sound Volume"
            />
            <span className="mono w-8 text-right text-[11px] text-white/55">
              {Math.round(ambient.volume * 100)}%
            </span>
          </div>
        </section>

        {/* Section 3: Glass Frost Opacity & Blur + Sequoia Wallpaper Presets */}
        <section className="space-y-2.5 rounded-2xl bg-white/[0.05] p-3">
          <div className="font-medium text-white/85">Glass &amp; Atmosphere</div>

          <div className="flex items-center gap-2.5">
            <span className="w-[54px] text-[12px] text-white/55">Opacity</span>
            <input
              type="range"
              min={35}
              max={88}
              value={Math.round(settings.glassAlpha * 100)}
              onChange={(e) =>
                updateSettingsPatch({ glassAlpha: Number(e.target.value) / 100 })
              }
              className="flex-1"
              aria-label="Glass Opacity"
            />
            <span className="mono w-8 text-right text-[11px] text-white/55">
              {Math.round(settings.glassAlpha * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="w-[54px] text-[12px] text-white/55">Blur</span>
            <input
              type="range"
              min={16}
              max={64}
              value={Math.round(settings.glassBlurPx)}
              onChange={(e) =>
                updateSettingsPatch({ glassBlurPx: Number(e.target.value) })
              }
              className="flex-1"
              aria-label="Glass Blur"
            />
            <span className="mono w-8 text-right text-[11px] text-white/55">
              {Math.round(settings.glassBlurPx)}px
            </span>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[11px] text-white/48">
              <span>Sequoia Presets</span>
              <span className="truncate text-white/70">
                {WALLPAPER_PRESETS.find((p) => p.id === settings.wallpaperPresetId)?.name ??
                  'Sequoia Twilight'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {WALLPAPER_PRESETS.map((preset) => {
                const active = settings.wallpaperPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateSettingsPatch({
                        wallpaperPresetId: preset.id,
                        useSystemWallpaper: false,
                      })
                    }
                    className={`h-8 rounded-xl border transition ${
                      active
                        ? 'scale-[1.03] border-white/80 shadow-[0_0_0_1px_rgba(255,255,255,0.45)]'
                        : 'border-white/15 opacity-75 hover:opacity-100'
                    }`}
                    style={{ background: preset.swatchCss }}
                    title={`${preset.name} — ${preset.subtitle}`}
                  />
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Shell Toggles (Optical Focus, Hide Taskbar, Pin Wing) */}
        <section className="space-y-1.5 rounded-2xl bg-white/[0.05] p-2.5">
          <ToggleRow
            icon={<Eye className="h-3.5 w-3.5" strokeWidth={1.65} />}
            label="Optical Focus Softening"
            checked={settings.opticalFocusSoftening}
            onToggle={() =>
              updateSettingsPatch({
                opticalFocusSoftening: !settings.opticalFocusSoftening,
              })
            }
          />
          <ToggleRow
            icon={<Monitor className="h-3.5 w-3.5" strokeWidth={1.65} />}
            label="Hide Windows Taskbar"
            checked={settings.hideWindowsTaskbar}
            onToggle={() =>
              updateSettingsPatch({
                hideWindowsTaskbar: !settings.hideWindowsTaskbar,
              })
            }
          />
          <ToggleRow
            icon={<LayoutPanelLeft className="h-3.5 w-3.5" strokeWidth={1.65} />}
            label="Pin Utility Wing"
            checked={settings.wingPinned}
            onToggle={() => {
              const next = !settings.wingPinned;
              setSettings((prev) => ({ ...prev, wingPinned: next }));
              if (oos) {
                void oos.shell.setWingPinned(next).catch(() => {});
              }
            }}
          />
        </section>

        {/* Section 5: Safe Emergency Restore */}
        <button
          type="button"
          onClick={() => void handleEmergencyRestore()}
          className="flex w-full items-center justify-between rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[12px] text-white/75 transition hover:bg-white/[0.11] hover:text-white"
          title="Restores stock Windows taskbar, original WorkArea, and all workspace windows (Ctrl+Alt+Shift+R)"
        >
          <span className="inline-flex items-center gap-2">
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.65} />
            {restoreDone ? 'Stock Windows Restored' : 'Emergency Restore Taskbar'}
          </span>
          <span className="mono text-[11px] text-white/38">Ctrl+Alt+⇧+R</span>
        </button>
      </aside>
    </div>
  );
}

function ToggleRow({
  icon,
  label,
  checked,
  onToggle,
}: {
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.06]"
    >
      <span className="inline-flex items-center gap-2 text-white/82">
        <span className="text-white/55">{icon}</span>
        {label}
      </span>
      <span
        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-white/85' : 'bg-white/15'
        }`}
      >
        <span
          className="h-3 w-3 rounded-full shadow transition-transform duration-200"
          style={{
            background: checked ? '#090b10' : 'rgba(244,245,248,0.85)',
            transform: checked ? 'translateX(14px)' : 'translateX(2px)',
          }}
        />
      </span>
    </button>
  );
}
