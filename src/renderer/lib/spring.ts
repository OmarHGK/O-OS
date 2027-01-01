// ============================================================================
// 60fps requestAnimationFrame Spring Interpolator & Exact Cosine-Wave Dock Solver
// ============================================================================

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  precision?: number;
  initial?: number;
}

/**
 * Critically/smoothly damped 1D spring interpolator running on requestAnimationFrame.
 * Automatically stops its rAF loop once settled to maintain 0% idle CPU.
 */
export class SpringInterpolator {
  private value: number;
  private target: number;
  private velocity = 0;
  private readonly stiffness: number;
  private readonly damping: number;
  private readonly precision: number;
  private rafId: number | null = null;
  private lastTs = 0;
  private onUpdate: (value: number) => void;

  constructor(onUpdate: (value: number) => void, options: SpringOptions = {}) {
    this.onUpdate = onUpdate;
    this.stiffness = options.stiffness ?? 260;
    this.damping = options.damping ?? 26;
    this.precision = options.precision ?? 0.001;
    this.value = options.initial ?? 0;
    this.target = this.value;
  }

  get current(): number {
    return this.value;
  }

  setTarget(nextTarget: number): void {
    this.target = nextTarget;
    if (this.rafId === null) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  jump(immediateValue: number): void {
    this.stop();
    this.value = immediateValue;
    this.target = immediateValue;
    this.velocity = 0;
    this.onUpdate(this.value);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.032, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    const displacement = this.value - this.target;
    const springForce = -this.stiffness * displacement;
    const dampingForce = -this.damping * this.velocity;
    const accel = springForce + dampingForce;

    this.velocity += accel * dt;
    this.value += this.velocity * dt;

    const settled =
      Math.abs(this.target - this.value) < this.precision &&
      Math.abs(this.velocity) < this.precision;

    if (settled) {
      this.value = this.target;
      this.velocity = 0;
      this.onUpdate(this.value);
      this.rafId = null;
      return;
    }

    this.onUpdate(this.value);
    this.rafId = requestAnimationFrame(this.tick);
  };
}

// ============================================================================
// Exact Cosine-Wave Dock Solver
// ============================================================================

export interface CosineDockConfig {
  lerp?: number;
  influenceRadius?: number;
  maxScale?: number;
  maxLift?: number;
}

export interface DockSlotHandle {
  slotEl: HTMLElement;
  iconEl: HTMLElement;
  scale: number;
  target: number;
}

/**
 * Pure cosine-wave magnification formula from O-OS Design System:
 * Influence radius = 125px, max scale = 1.38x, continuous cos^2 falloff.
 */
export function computeCosineTargetScale(
  distancePx: number,
  influenceRadius = 125,
  maxScale = 1.38
): number {
  const absDist = Math.abs(distancePx);
  if (absDist >= influenceRadius) return 1;
  const cosine = Math.cos((absDist / influenceRadius) * (Math.PI / 2));
  return 1 + (maxScale - 1) * cosine * cosine;
}

/**
 * Exact lift curve paired with cosine magnification (max lift 22px at maxScale).
 */
export function computeCosineLiftPx(
  scale: number,
  maxScale = 1.38,
  maxLift = 22
): number {
  if (maxScale <= 1.0001) return 0;
  const normalized = Math.max(0, (scale - 1) / (maxScale - 1));
  return normalized * maxLift;
}

/**
 * 60fps requestAnimationFrame cosine-wave Dock solver.
 * Automatically sleeps when all dock slots settle to rest (scale = 1)
 * and wakes instantaneously on pointer motion.
 */
export class CosineDockSolver {
  private readonly lerp: number;
  private readonly influenceRadius: number;
  private maxScale: number;
  private readonly maxLift: number;
  private nodes = new Map<string, DockSlotHandle>();
  private pointerX: number | null = null;
  private rafId: number | null = null;
  private paused = false;

  constructor(config: CosineDockConfig = {}) {
    this.lerp = config.lerp ?? 0.2;
    this.influenceRadius = config.influenceRadius ?? 125;
    this.maxScale = config.maxScale ?? 1.38;
    this.maxLift = config.maxLift ?? 22;
  }

  setMaxScale(maxScale: number): void {
    this.maxScale = Math.min(1.6, Math.max(1.0, maxScale));
    this.wake();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.stopLoop();
    } else if (this.pointerX !== null) {
      this.wake();
    }
  }

  register(id: string, slotEl: HTMLElement | null, iconEl: HTMLElement | null): void {
    if (!slotEl || !iconEl) {
      this.nodes.delete(id);
      return;
    }
    const existing = this.nodes.get(id);
    if (existing) {
      existing.slotEl = slotEl;
      existing.iconEl = iconEl;
    } else {
      this.nodes.set(id, { slotEl, iconEl, scale: 1, target: 1 });
    }
    if (this.pointerX !== null) {
      this.wake();
    }
  }

  unregister(id: string): void {
    this.nodes.delete(id);
  }

  setPointerX(clientX: number | null): void {
    this.pointerX = clientX;
    this.wake();
  }

  dispose(): void {
    this.stopLoop();
    this.nodes.clear();
  }

  private wake(): void {
    if (this.paused || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.step);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private step = (): void => {
    if (this.paused) {
      this.rafId = null;
      return;
    }

    let anyMoving = false;
    const mx = this.pointerX;

    this.nodes.forEach((node) => {
      if (mx === null) {
        node.target = 1;
      } else {
        const rect = node.slotEl.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        node.target = computeCosineTargetScale(
          mx - centerX,
          this.influenceRadius,
          this.maxScale
        );
      }

      const delta = node.target - node.scale;
      if (Math.abs(delta) < 0.0008) {
        node.scale = node.target;
      } else {
        node.scale += delta * this.lerp;
        anyMoving = true;
      }

      const liftPx = computeCosineLiftPx(node.scale, this.maxScale, this.maxLift);
      node.iconEl.style.transform = `translate3d(0, ${(-liftPx).toFixed(2)}px, 0) scale(${node.scale.toFixed(4)})`;
    });

    if (anyMoving || mx !== null) {
      this.rafId = requestAnimationFrame(this.step);
    } else {
      this.rafId = null;
    }
  };
}
