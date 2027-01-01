import type { AmbientSoundPreset } from '@shared/ipc-types';

export type AmbientMode = 'rain' | 'brown' | 'pad';

export type AmbientModeInput = AmbientMode | AmbientSoundPreset;

export interface AmbientDspSnapshot {
  playing: boolean;
  mode: AmbientMode;
  volume: number;
}

export function normalizeAmbientMode(input: AmbientModeInput): AmbientMode {
  if (input === 'brown' || input === 'brown-noise') return 'brown';
  if (input === 'pad' || input === 'warm-pad') return 'pad';
  return 'rain';
}

export function toAmbientPreset(mode: AmbientMode): AmbientSoundPreset {
  if (mode === 'brown') return 'brown-noise';
  if (mode === 'pad') return 'warm-pad';
  return 'rain';
}

interface ActiveVoice {
  gain: GainNode;
  stop: () => void;
}

/**
 * Procedural offline Web Audio API synthesizer for O-OS.
 * Generates realistic Rain (filtered pink/brown noise + gentle droplet modulation),
 * warm deep Brown Noise, and a calm harmonic low-pass Pad drone with smooth
 * gain ramping and click-free mode crossfading.
 */
export class AmbientDspEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeVoice: ActiveVoice | null = null;
  private playing = false;
  private mode: AmbientMode = 'rain';
  private volume = 0.45;
  private listeners = new Set<(snap: AmbientDspSnapshot) => void>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;
    return ctx;
  }

  private emit(): void {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }

  getState(): AmbientDspSnapshot {
    return {
      playing: this.playing,
      mode: this.mode,
      volume: this.volume,
    };
  }

  subscribe(listener: (snap: AmbientDspSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(mode?: AmbientModeInput, volume?: number): Promise<void> {
    if (mode !== undefined) {
      this.mode = normalizeAmbientMode(mode);
    }
    if (volume !== undefined) {
      this.volume = Math.min(1, Math.max(0, volume));
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      this.playing = true;
      this.emit();
      return;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Autoplay restriction in non-gesture context; keep state consistent
      }
    }

    if (!this.activeVoice) {
      this.activeVoice = this.spawnVoice(ctx, this.mode);
    }

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(
      Math.max(0.0001, this.masterGain.gain.value),
      now
    );
    this.masterGain.gain.linearRampToValueAtTime(
      Math.max(0.0001, this.volume * 0.72),
      now + 0.55
    );

    this.playing = true;
    this.emit();
  }

  stop(): void {
    if (!this.playing && !this.activeVoice) return;
    this.playing = false;

    const ctx = this.ctx;
    const master = this.masterGain;
    const voiceToStop = this.activeVoice;
    this.activeVoice = null;

    if (ctx && master) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.linearRampToValueAtTime(0.0001, now + 0.4);
      if (voiceToStop) {
        window.setTimeout(() => {
          voiceToStop.stop();
        }, 450);
      }
    } else if (voiceToStop) {
      voiceToStop.stop();
    }

    this.emit();
  }

  async toggle(mode?: AmbientModeInput): Promise<boolean> {
    if (this.playing) {
      this.stop();
      return false;
    }
    await this.start(mode);
    return true;
  }

  async setMode(nextModeInput: AmbientModeInput): Promise<void> {
    const nextMode = normalizeAmbientMode(nextModeInput);
    if (nextMode === this.mode && (this.activeVoice !== null || !this.playing)) {
      return;
    }
    this.mode = nextMode;

    if (this.playing && this.ctx && this.masterGain) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const prevVoice = this.activeVoice;
      const newVoice = this.spawnVoice(ctx, nextMode);

      newVoice.gain.gain.setValueAtTime(0.0001, now);
      newVoice.gain.gain.linearRampToValueAtTime(1, now + 0.45);
      this.activeVoice = newVoice;

      if (prevVoice) {
        prevVoice.gain.gain.cancelScheduledValues(now);
        prevVoice.gain.gain.setValueAtTime(
          Math.max(0.0001, prevVoice.gain.gain.value),
          now
        );
        prevVoice.gain.gain.linearRampToValueAtTime(0.0001, now + 0.4);
        window.setTimeout(() => {
          prevVoice.stop();
        }, 460);
      }
    }

    this.emit();
  }

  setVolume(nextVolume: number): void {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(nextVolume) ? nextVolume : 0));
    this.volume = clamped;

    if (this.playing && this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, clamped * 0.72), now, 0.08);
    }

    this.emit();
  }

  async syncState(enabled: boolean, preset: AmbientModeInput, volume: number): Promise<void> {
    const normalized = normalizeAmbientMode(preset);
    if (enabled) {
      if (this.playing) {
        this.setVolume(volume);
        if (this.mode !== normalized) {
          await this.setMode(normalized);
        }
      } else {
        await this.start(normalized, volume);
      }
    } else {
      this.mode = normalized;
      this.volume = Math.min(1, Math.max(0, volume));
      if (this.playing) {
        this.stop();
      } else {
        this.emit();
      }
    }
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }

  private spawnVoice(ctx: AudioContext, mode: AmbientMode): ActiveVoice {
    if (mode === 'brown') return this.createBrownVoice(ctx);
    if (mode === 'pad') return this.createPadVoice(ctx);
    return this.createRainVoice(ctx);
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.048;
        b6 = white * 0.115926;
      }
      // Smooth loop crossfade at ends (2048 samples)
      const fade = Math.min(2048, Math.floor(length / 8));
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
      }
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.4;
      }
      const fade = Math.min(2048, Math.floor(length / 8));
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
      }
    }
    return buffer;
  }

  /**
   * Realistic steady rainfall: layered pink noise shower + warm low brown rumble
   * + slow organic LFO swell + subtle randomized window droplet accents.
   */
  private createRainVoice(ctx: AudioContext): ActiveVoice {
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1, ctx.currentTime);
    if (this.masterGain) {
      voiceGain.connect(this.masterGain);
    }

    // Layer 1: Filtered pink rain shower
    const showerSrc = ctx.createBufferSource();
    showerSrc.buffer = this.createPinkNoiseBuffer(ctx, 6);
    showerSrc.loop = true;

    const showerHighpass = ctx.createBiquadFilter();
    showerHighpass.type = 'highpass';
    showerHighpass.frequency.value = 340;

    const showerLowpass = ctx.createBiquadFilter();
    showerLowpass.type = 'lowpass';
    showerLowpass.frequency.value = 3100;
    showerLowpass.Q.value = 0.7;

    const showerGain = ctx.createGain();
    showerGain.gain.value = 0.62;

    // Gentle breeze LFO modulating rain brightness
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.09;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 520;
    lfo.connect(lfoDepth);
    lfoDepth.connect(showerLowpass.frequency);

    showerSrc.connect(showerHighpass);
    showerHighpass.connect(showerLowpass);
    showerLowpass.connect(showerGain);
    showerGain.connect(voiceGain);

    // Layer 2: Distant low rain bed (brown noise)
    const bedSrc = ctx.createBufferSource();
    bedSrc.buffer = this.createBrownNoiseBuffer(ctx, 6);
    bedSrc.loop = true;

    const bedLowpass = ctx.createBiquadFilter();
    bedLowpass.type = 'lowpass';
    bedLowpass.frequency.value = 420;

    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.55;

    bedSrc.connect(bedLowpass);
    bedLowpass.connect(bedGain);
    bedGain.connect(voiceGain);

    showerSrc.start();
    bedSrc.start();
    lfo.start();

    // Layer 3: Subtle organic droplet pings
    let alive = true;
    const dropletTimer = window.setInterval(() => {
      if (!alive || ctx.state !== 'running') return;
      if (Math.random() > 0.62) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const dropGain = ctx.createGain();
      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

      const baseFreq = 900 + Math.random() * 1900;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.045);

      const peak = 0.014 + Math.random() * 0.022;
      dropGain.gain.setValueAtTime(0.0001, now);
      dropGain.gain.linearRampToValueAtTime(peak, now + 0.006);
      dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(dropGain);
      if (panner) {
        panner.pan.value = (Math.random() * 2 - 1) * 0.75;
        dropGain.connect(panner);
        panner.connect(voiceGain);
      } else {
        dropGain.connect(voiceGain);
      }

      osc.start(now);
      osc.stop(now + 0.065);
    }, 170);

    return {
      gain: voiceGain,
      stop: () => {
        alive = false;
        window.clearInterval(dropletTimer);
        try {
          showerSrc.stop();
          bedSrc.stop();
          lfo.stop();
        } catch {
          // Already stopped
        }
        voiceGain.disconnect();
      },
    };
  }

  /**
   * Warm deep brown noise for deep focus without harsh highs.
   */
  private createBrownVoice(ctx: AudioContext): ActiveVoice {
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1, ctx.currentTime);
    if (this.masterGain) {
      voiceGain.connect(this.masterGain);
    }

    const src = ctx.createBufferSource();
    src.buffer = this.createBrownNoiseBuffer(ctx, 7);
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 32;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 360;
    lp.Q.value = 0.5;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.055;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 60;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(voiceGain);

    src.start();
    lfo.start();

    return {
      gain: voiceGain,
      stop: () => {
        try {
          src.stop();
          lfo.stop();
        } catch {
          // Already stopped
        }
        voiceGain.disconnect();
      },
    };
  }

  /**
   * Calm harmonic low-pass ambient drone (warm C-add9 nocturnal pad).
   */
  private createPadVoice(ctx: AudioContext): ActiveVoice {
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1, ctx.currentTime);
    if (this.masterGain) {
      voiceGain.connect(this.masterGain);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;
    lp.Q.value = 0.9;
    lp.connect(voiceGain);

    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = 0.07;
    const filterLfoGain = ctx.createGain();
    filterLfoGain.gain.value = 160;
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(lp.frequency);

    const voices: Array<{
      freq: number;
      detune: number;
      type: OscillatorType;
      level: number;
      pan: number;
    }> = [
      { freq: 65.41, detune: -3, type: 'sine', level: 0.24, pan: -0.2 }, // C2
      { freq: 130.81, detune: 4, type: 'triangle', level: 0.14, pan: 0.25 }, // C3
      { freq: 196.0, detune: -5, type: 'sine', level: 0.13, pan: -0.4 }, // G3
      { freq: 293.66, detune: 3, type: 'sine', level: 0.08, pan: 0.45 }, // D4
      { freq: 329.63, detune: -4, type: 'sine', level: 0.06, pan: 0.0 }, // E4
    ];

    const oscs: OscillatorNode[] = [];
    for (const v of voices) {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      osc.detune.value = v.detune;

      const g = ctx.createGain();
      g.gain.value = v.level;

      osc.connect(g);
      if (ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = v.pan;
        g.connect(panner);
        panner.connect(lp);
      } else {
        g.connect(lp);
      }

      osc.start();
      oscs.push(osc);
    }

    filterLfo.start();

    return {
      gain: voiceGain,
      stop: () => {
        try {
          filterLfo.stop();
          oscs.forEach((o) => o.stop());
        } catch {
          // Already stopped
        }
        voiceGain.disconnect();
      },
    };
  }
}

export const ambientDsp = new AmbientDspEngine();
