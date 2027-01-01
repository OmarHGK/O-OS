import React from 'react';
import type { NativeAppViewName, OosApi } from '@shared/ipc-types';

/**
 * Safe window.oos accessor — returns null cleanly in standalone Vite preview.
 */
export function getOos(): OosApi | null {
  if (typeof window !== 'undefined' && window.oos) {
    return window.oos;
  }
  return null;
}

/**
 * Converts a local Windows path or URL into a browser-safe src URL.
 */
export function toAssetUrl(rawPath?: string | null): string | null {
  if (!rawPath) return null;
  if (
    rawPath.startsWith('data:') ||
    rawPath.startsWith('file://') ||
    rawPath.startsWith('http://') ||
    rawPath.startsWith('https://') ||
    rawPath.startsWith('blob:')
  ) {
    return rawPath;
  }
  const normalized = rawPath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return `file:///${encodeURI(normalized)}`;
  }
  return `file://${encodeURI(normalized)}`;
}

/**
 * Normalizes volume values that may arrive as 0..1 scalar or 0..100 percentage.
 */
export function normalizeVolumeScalar(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > 1) return Math.min(1, Math.max(0, value / 100));
  return Math.min(1, Math.max(0, value));
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function cleanExeLabel(exe: string): string {
  const base = exe.replace(/\.exe$/i, '');
  if (!base) return 'App';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

// ============================================================================
// Built-In O-OS Native App Icon Tiles (Pure Geometric SVG — Zero Emojis!)
// ============================================================================

export type NativeDockAppId = NativeAppViewName | 'launchpad';

export interface NativeAppSpec {
  id: NativeDockAppId;
  name: string;
  category: string;
  background: string;
}

export const NATIVE_OOS_APPS: readonly NativeAppSpec[] = [
  {
    id: 'finder',
    name: 'Finder',
    category: 'System',
    background: 'linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%)',
  },
  {
    id: 'notes',
    name: 'Notes',
    category: 'Productivity',
    background: 'linear-gradient(180deg, #d97706 0%, #92400e 100%)',
  },
  {
    id: 'calculator',
    name: 'Calculator',
    category: 'Utilities',
    background: 'linear-gradient(180deg, #333845 0%, #161922 100%)',
  },
  {
    id: 'activity-settings',
    name: 'Activity & Settings',
    category: 'System',
    background: 'linear-gradient(180deg, #4b5563 0%, #1f2430 100%)',
  },
  {
    id: 'launchpad',
    name: 'Launchpad',
    category: 'System',
    background: 'linear-gradient(180deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.07) 100%)',
  },
] as const;

export function NativeAppGlyph({
  appId,
  className = 'w-5 h-5',
}: {
  appId: NativeDockAppId;
  className?: string;
}): React.ReactElement {
  switch (appId) {
    case 'finder':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
          <path d="M3 10.5h18" opacity="0.55" />
        </svg>
      );
    case 'notes':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
          <line x1="8" y1="8.5" x2="16" y2="8.5" />
          <line x1="8" y1="12.5" x2="16" y2="12.5" opacity="0.8" />
          <line x1="8" y1="16.5" x2="13" y2="16.5" opacity="0.6" />
        </svg>
      );
    case 'calculator':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="3" width="15" height="18" rx="3" />
          <rect x="7.5" y="6" width="9" height="3.2" rx="0.8" fill="currentColor" opacity="0.22" stroke="none" />
          <circle cx="8.5" cy="13" r="1" fill="currentColor" stroke="none" />
          <circle cx="12" cy="13" r="1" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="13" r="1" fill="currentColor" stroke="none" />
          <circle cx="8.5" cy="16.8" r="1" fill="currentColor" stroke="none" />
          <circle cx="12" cy="16.8" r="1" fill="currentColor" stroke="none" />
          <rect x="14.5" y="15.8" width="2.2" height="2" rx="0.6" fill="#febc2e" stroke="none" />
        </svg>
      );
    case 'activity-settings':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="3.5 13 7.5 13 10 6.5 14 17.5 16.5 11.5 20.5 11.5" />
        </svg>
      );
    case 'quick-look':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
          <circle cx="12" cy="12" r="2.6" />
        </svg>
      );
    case 'launchpad':
    default:
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          <rect x="3.5" y="3.5" width="7.25" height="7.25" rx="1.8" />
          <rect x="13.25" y="3.5" width="7.25" height="7.25" rx="1.8" />
          <rect x="3.5" y="13.25" width="7.25" height="7.25" rx="1.8" />
          <rect x="13.25" y="13.25" width="7.25" height="7.25" rx="1.8" />
        </svg>
      );
  }
}

export function AppIconTile({
  name,
  iconPath,
  nativeId,
  sizeClass = 'w-10 h-10',
  roundedClass = 'rounded-[12px]',
}: {
  name: string;
  iconPath?: string | null;
  nativeId?: NativeDockAppId;
  sizeClass?: string;
  roundedClass?: string;
}): React.ReactElement {
  const [imgFailed, setImgFailed] = React.useState(false);
  const src = toAssetUrl(iconPath);

  React.useEffect(() => {
    setImgFailed(false);
  }, [src]);

  if (nativeId) {
    const spec = NATIVE_OOS_APPS.find((a) => a.id === nativeId);
    return (
      <div
        className={`${sizeClass} ${roundedClass} flex items-center justify-center text-white border border-white/22 shadow-[0_8px_18px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.26)]`}
        style={{ background: spec?.background ?? 'linear-gradient(180deg, #272b36, #12151e)' }}
      >
        <NativeAppGlyph appId={nativeId} className="w-[52%] h-[52%]" />
      </div>
    );
  }

  if (src && !imgFailed) {
    return (
      <div
        className={`${sizeClass} ${roundedClass} flex items-center justify-center overflow-hidden bg-gradient-to-b from-white/[0.18] to-white/[0.09] border border-white/24 shadow-[0_8px_18px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.26)]`}
      >
        <img
          src={src}
          alt={name}
          draggable={false}
          onError={() => setImgFailed(true)}
          className="w-[80%] h-[80%] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)]"
        />
      </div>
    );
  }

  const monogram = (name.trim().slice(0, 2) || 'AP').toUpperCase();
  return (
    <div
      className={`${sizeClass} ${roundedClass} flex items-center justify-center border border-white/22 text-white/95 font-medium tracking-tight shadow-[0_8px_18px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.22)]`}
      style={{
        background: 'linear-gradient(180deg, #2c3242 0%, #141824 100%)',
        fontSize: '12px',
      }}
    >
      {monogram}
    </div>
  );
}
