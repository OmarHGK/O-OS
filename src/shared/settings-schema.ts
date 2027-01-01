import type { AmbientSoundState, HookConfig } from './ipc-types';

export interface WallpaperPreset {
  id: string;
  name: string;
  subtitle: string;
  gradientCss: string;
  swatchCss: string;
  luminance: number;
}

/**
 * Refined Sequoia Glass Obsidian atmospheric twilight presets.
 * Pure nocturnal architectural depth — zero neon borders or oversaturated gradients.
 */
export const WALLPAPER_PRESETS: readonly WallpaperPreset[] = [
  {
    id: 'sequoia-twilight',
    name: 'Sequoia Twilight',
    subtitle: 'Nocturnal Slate & Deep Indigo',
    gradientCss:
      'radial-gradient(ellipse 92% 62% at 58% 16%, rgba(52, 82, 122, 0.36), transparent 64%), radial-gradient(ellipse 72% 54% at 22% 76%, rgba(30, 56, 78, 0.38), transparent 62%), radial-gradient(ellipse 52% 44% at 86% 84%, rgba(68, 52, 88, 0.24), transparent 60%), linear-gradient(180deg, #0D1422 0%, #090E17 50%, #05070B 100%)',
    swatchCss: 'linear-gradient(135deg, #284266 0%, #111C2D 55%, #05070B 100%)',
    luminance: 0.14,
  },
  {
    id: 'obsidian-mist',
    name: 'Obsidian Mist',
    subtitle: 'Monochrome Graphite Fog',
    gradientCss:
      'radial-gradient(ellipse 80% 55% at 48% 20%, rgba(74, 82, 98, 0.28), transparent 65%), radial-gradient(ellipse 65% 50% at 75% 80%, rgba(42, 47, 58, 0.32), transparent 62%), linear-gradient(180deg, #10131A 0%, #0A0C11 54%, #050608 100%)',
    swatchCss: 'linear-gradient(135deg, #353B47 0%, #14171F 55%, #06070A 100%)',
    luminance: 0.12,
  },
  {
    id: 'fjord-dusk',
    name: 'Fjord Dusk',
    subtitle: 'Muted Northern Pine & Slate',
    gradientCss:
      'radial-gradient(ellipse 88% 58% at 62% 18%, rgba(40, 74, 78, 0.34), transparent 64%), radial-gradient(ellipse 68% 52% at 24% 78%, rgba(24, 48, 58, 0.36), transparent 62%), linear-gradient(180deg, #0C171B 0%, #081014 52%, #05080A 100%)',
    swatchCss: 'linear-gradient(135deg, #26484C 0%, #102026 55%, #05080A 100%)',
    luminance: 0.13,
  },
  {
    id: 'alpine-ink',
    name: 'Alpine Ink',
    subtitle: 'High-Altitude Midnight Ridges',
    gradientCss:
      'radial-gradient(ellipse 85% 50% at 50% 10%, rgba(62, 68, 92, 0.30), transparent 62%), radial-gradient(ellipse 70% 50% at 20% 85%, rgba(34, 38, 54, 0.32), transparent 62%), linear-gradient(180deg, #0F121D 0%, #080A11 52%, #040508 100%)',
    swatchCss: 'linear-gradient(135deg, #323850 0%, #121523 55%, #040508 100%)',
    luminance: 0.11,
  },
  {
    id: 'pacific-dusk',
    name: 'Pacific Dusk',
    subtitle: 'Coastal Slate & Muted Dusk Horizon',
    gradientCss:
      'radial-gradient(ellipse 86% 52% at 68% 24%, rgba(86, 66, 64, 0.24), transparent 64%), radial-gradient(ellipse 74% 54% at 26% 74%, rgba(34, 52, 72, 0.34), transparent 62%), linear-gradient(180deg, #131620 0%, #0B0E16 54%, #05070B 100%)',
    swatchCss: 'linear-gradient(135deg, #4B3C3D 0%, #192231 55%, #05070B 100%)',
    luminance: 0.15,
  },
] as const;

export interface WeatherLocationConfig {
  name: string;
  latitude: number;
  longitude: number;
  autoDetect: boolean;
}

export interface PinnedExternalApp {
  id: string;
  name: string;
  targetPath: string;
  exe?: string;
  arguments?: string;
  workingDir?: string;
  iconPath?: string;
}

export interface OosSettings {
  glassBlurPx: number;
  glassAlpha: number;
  autoCalibrateGlass: boolean;
  wallpaperPresetId: string;
  useSystemWallpaper: boolean;
  hideWindowsTaskbar: boolean;
  reserveMenuBarWorkArea: boolean;
  menuBarHeightPx: number;
  wingPinned: boolean;
  dockAutoDissolve: boolean;
  dockIconSizePx: number;
  dockMagnification: number;
  pinnedDockApps: string[];
  pinnedExternalApps: PinnedExternalApp[];
  opticalFocusSoftening: boolean;
  forceDarkTitlebars: boolean;
  splitGapPx: number;
  defaultSplitRatio: number;
  weatherLocation: WeatherLocationConfig;
  temperatureUnit: 'C' | 'F';
  clock24Hour: boolean;
  hooks: HookConfig;
  ambientSound: AmbientSoundState;
  launchAtLogin: boolean;
  showDesktopStacks: boolean;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export const DEFAULT_SETTINGS: OosSettings = {
  glassBlurPx: 40,
  glassAlpha: 0.92,
  autoCalibrateGlass: true,
  wallpaperPresetId: 'sequoia-twilight',
  useSystemWallpaper: true,
  hideWindowsTaskbar: true,
  reserveMenuBarWorkArea: false,
  menuBarHeightPx: 28,
  wingPinned: false,
  dockAutoDissolve: true,
  dockIconSizePx: 44,
  dockMagnification: 1.38,
  pinnedDockApps: ['finder', 'notes', 'calculator', 'activity-settings', 'launchpad'],
  pinnedExternalApps: [],
  opticalFocusSoftening: true,
  forceDarkTitlebars: true,
  splitGapPx: 12,
  defaultSplitRatio: 50,
  weatherLocation: {
    name: 'Local',
    latitude: 30.0444,
    longitude: 31.2357,
    autoDetect: true,
  },
  temperatureUnit: 'C',
  clock24Hour: false,
  hooks: {
    interceptAltTab: true,
    interceptSoloWin: true,
    interceptWinE: true,
    interceptWinV: true,
    interceptWinArrows: true,
    interceptCtrlShiftEsc: true,
    interceptAltSpace: true,
    interceptAltWorkspaces: true,
  },
  ambientSound: {
    enabled: false,
    preset: 'rain',
    volume: 0.45,
  },
  launchAtLogin: false,
  showDesktopStacks: true,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function mergeSettings(
  base: OosSettings,
  patch?: DeepPartial<OosSettings>
): OosSettings {
  if (!patch) {
    return {
      ...base,
      pinnedDockApps: [...base.pinnedDockApps],
      pinnedExternalApps: (base.pinnedExternalApps ?? []).map((a) => ({ ...a })),
      weatherLocation: { ...base.weatherLocation },
      hooks: { ...base.hooks },
      ambientSound: { ...base.ambientSound },
    };
  }

  const next: OosSettings = {
    ...base,
    ...patch,
    glassBlurPx: clamp(patch.glassBlurPx ?? base.glassBlurPx, 16, 64),
    glassAlpha: clamp(patch.glassAlpha ?? base.glassAlpha, 0.5, 0.96),
    menuBarHeightPx: clamp(patch.menuBarHeightPx ?? base.menuBarHeightPx, 24, 36),
    dockIconSizePx: clamp(patch.dockIconSizePx ?? base.dockIconSizePx, 36, 56),
    dockMagnification: clamp(patch.dockMagnification ?? base.dockMagnification, 1.0, 1.6),
    splitGapPx: clamp(patch.splitGapPx ?? base.splitGapPx, 0, 24),
    defaultSplitRatio: clamp(patch.defaultSplitRatio ?? base.defaultSplitRatio, 25, 75),
    pinnedDockApps: Array.isArray(patch.pinnedDockApps)
      ? [...patch.pinnedDockApps]
      : [...base.pinnedDockApps],
    pinnedExternalApps: Array.isArray(patch.pinnedExternalApps)
      ? patch.pinnedExternalApps
          .filter(
            (a): a is PinnedExternalApp =>
              Boolean(a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.targetPath === 'string')
          )
          .map((a) => ({ ...a }))
      : (base.pinnedExternalApps ?? []).map((a) => ({ ...a })),
    weatherLocation: {
      ...base.weatherLocation,
      ...(patch.weatherLocation ?? {}),
    },
    hooks: {
      ...base.hooks,
      ...(patch.hooks ?? {}),
    },
    ambientSound: {
      ...base.ambientSound,
      ...(patch.ambientSound ?? {}),
      volume: clamp(
        patch.ambientSound?.volume ?? base.ambientSound.volume,
        0,
        1
      ),
    },
  };

  return next;
}
