import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { getOos } from '../lib/oos-helpers';

/**
 * Living Center Split Seam:
 * - Translucent vertical hairline between left & right split windows.
 * - Dragging calls `window.oos.windows.splitResize(ratio)` at 60Hz (rAF-throttled)
 *   for atomic Win32 DeferWindowPos resizing with zero flicker.
 * - Hovering center blooms a whisper glass pill with Swap, 1/2 (50/50), and 2/3 (68/32).
 */
export function SplitSeam(): React.ReactElement {
  const oos = getOos();

  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [ratioPct, setRatioPct] = useState(50);

  const pendingRatioRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!oos) return;
    const unsub = oos.onEvent('layout.changed', ({ splitRatio }) => {
      if (Number.isFinite(splitRatio)) {
        setRatioPct(Math.round(splitRatio));
      }
    });
    return () => unsub();
  }, [oos]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const scheduleResize = (nextRatio: number) => {
    const clamped = Math.max(26, Math.min(74, Math.round(nextRatio)));
    setRatioPct(clamped);
    pendingRatioRef.current = clamped;

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingRatioRef.current !== null && oos) {
          void oos.windows.splitResize(pendingRatioRef.current).catch(() => {});
        }
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const screenWidth = window.screen.availWidth || window.innerWidth || 1920;
    const nextPct = (e.screenX / screenWidth) * 100;
    scheduleResize(nextPct);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleSwap = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (oos) void oos.windows.tile('swap').catch(() => {});
  };

  const handlePreset = (e: React.MouseEvent, preset: '50/50' | '68/32', ratio: number) => {
    e.stopPropagation();
    setRatioPct(ratio);
    if (oos) void oos.windows.tile(preset, ratio).catch(() => {});
  };

  const pillVisible = hovered && !dragging;

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize split windows"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative flex h-full w-full cursor-col-resize items-center justify-center select-none"
    >
      {/* Translucent Vertical Center Hairline */}
      <div
        className="rounded-full transition-all duration-300"
        style={{
          width: dragging ? '4px' : '3px',
          height: dragging ? '120px' : hovered ? '96px' : '48px',
          background: dragging
            ? 'rgba(244, 245, 248, 0.72)'
            : hovered
              ? 'rgba(244, 245, 248, 0.48)'
              : 'rgba(244, 245, 248, 0.16)',
          transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />

      {/* Live Drag Ratio Readout */}
      <div
        className="glass mono pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/92"
        style={{
          opacity: dragging ? 1 : 0,
          transform: dragging
            ? 'translate(-50%, -50%) scale(1)'
            : 'translate(-50%, -50%) scale(0.9)',
          transition:
            'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {ratioPct} / {100 - ratioPct}
      </div>

      {/* Hover Whisper Action Pill: Swap, 1/2 (50/50), 2/3 (68/32) */}
      <div
        className="glass absolute z-30 flex flex-col items-center gap-1 rounded-full p-1 text-[12px]"
        style={{
          opacity: pillVisible ? 1 : 0,
          pointerEvents: pillVisible ? 'auto' : 'none',
          transform: pillVisible ? 'scale(1)' : 'scale(0.86)',
          transition:
            'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1), transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <button
          type="button"
          onClick={handleSwap}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15"
          title="Swap Left & Right Windows"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.7} />
        </button>
        <button
          type="button"
          onClick={(e) => handlePreset(e, '50/50', 50)}
          className={`mono flex h-7 w-7 items-center justify-center rounded-full text-[12px] transition ${
            Math.abs(ratioPct - 50) <= 2
              ? 'bg-white/18 text-white'
              : 'text-white/75 hover:bg-white/15 hover:text-white'
          }`}
          title="50 / 50 Equal Split"
        >
          ½
        </button>
        <button
          type="button"
          onClick={(e) => handlePreset(e, '68/32', 68)}
          className={`mono flex h-7 w-7 items-center justify-center rounded-full text-[12px] transition ${
            Math.abs(ratioPct - 68) <= 2
              ? 'bg-white/18 text-white'
              : 'text-white/75 hover:bg-white/15 hover:text-white'
          }`}
          title="68 / 32 Focus Split"
        >
          ⅔
        </button>
      </div>
    </div>
  );
}
