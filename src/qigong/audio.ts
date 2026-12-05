/**
 * Zero-dependency Web Audio synthesizer for the Qigong sanctuary.
 *
 * Every sound is generated at run time — no samples, no network, no
 * external audio files — so a session works fully offline. The engine is
 * deliberately small:
 *
 * - `playBowl()`: an additive singing bowl (fundamental plus two warm,
 *   inharmonic partials, each in a slow 1.5 Hz beat) for the session
 *   opening, form transitions and sealing.
 * - `playBreathCue()`: a soft triangle ping that rises a fifth on the
 *   inhale and falls a fourth on the exhale — guidance, never a startle.
 * - `playSoftTick()`: a muted woodblock for optional repetition counts.
 * - `speakCue()`: a sparse, single-line Web Speech cue. It is only ever
 *   heard in the `chimes-and-sparse-voice` mode.
 *
 * The engine is safe in SSR/Node and in browsers without Web Audio: the
 * constructor never touches a global, the context is created lazily on
 * the first sound (or `start()` from the user gesture that opens the
 * session), and every failure path is a quiet no-op. `dispose()` cancels
 * narration and closes the context.
 */

import type { QigongAudioMode } from './types';

/** Conventional singing-bowl fundamental; `playBowl()` accepts any pitch. */
export const BOWL_BASE_HZ = 216;
/** Fundamental plus two warm, slightly inharmonic bowl partials. */
export const BOWL_PARTIALS = [1, 2.76, 5.4] as const;
/** The two voices of each partial sit this far apart: a 1.5 Hz beat. */
export const BOWL_BEAT_HZ = 1.5;

/** Root of the breath-turn pings (a soft G4). */
export const BREATH_CUE_BASE_HZ = 396;
/** Rising fifth on the inhale, falling fourth on the exhale. */
export const BREATH_CUE_ASCENT = 3 / 2;
export const BREATH_CUE_DESCENT = 3 / 4;

export type QigongBreathCue = 'inhale' | 'exhale';

export interface QigongAudio {
  /** Current sound mode. `silent` still leaves the visual breath halo. */
  readonly mode: QigongAudioMode;
  /** Change mode; leaving a voice mode cancels speech in flight. */
  setMode(mode: QigongAudioMode): void;
  /**
   * Create/resume the audio context. Call from the user gesture that
   * opens practice; every play method also unlocks lazily, so a missed
   * call degrades to the browser's gesture-gated first sound.
   */
  start(): void;
  /** Singing bowl for session start, form transitions and sealing. */
  playBowl(freq?: number, durationSec?: number): void;
  /** Soft rising-fifth / falling-fourth turn cue. */
  playBreathCue(phase: QigongBreathCue): void;
  /** Muted woodblock pulse for optional repetition boundaries. */
  playSoftTick(): void;
  /** Speak one sparse line; no-op outside `chimes-and-sparse-voice`. */
  speakCue(text: string): void;
  /** Cancel any narration currently in flight. */
  stopVoice(): void;
  /** Cancel narration and close the audio context. Idempotent. */
  dispose(): void;
}

type AudioContextConstructor = new () => AudioContext;

/** `AudioContext` or the older `webkitAudioContext`, if the host has one. */
function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof AudioContext !== 'undefined') return AudioContext;
  const legacy = (globalThis as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  return legacy ?? null;
}

function speechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export class QigongAudioEngine implements QigongAudio {
  private modeValue: QigongAudioMode;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;
  private disposed = false;

  constructor(mode: QigongAudioMode = 'chimes-only') {
    this.modeValue = mode;
  }

  get mode(): QigongAudioMode {
    return this.modeValue;
  }

  setMode(mode: QigongAudioMode): void {
    this.modeValue = mode;
    if (mode !== 'chimes-and-sparse-voice') this.stopVoice();
  }

  start(): void {
    this.ensureContext();
  }

  playBowl(freq = BOWL_BASE_HZ, durationSec = 4.5): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime + 0.01;
    const duration = Math.max(0.5, durationSec);
    const attack = Math.min(0.12, duration * 0.03);
    const decay = Math.max(0.1, duration - attack);
    const halfBeat = BOWL_BEAT_HZ / 2;
    const weights = [1, 0.38, 0.16];

    for (let index = 0; index < BOWL_PARTIALS.length; index++) {
      const partial = Math.max(20, freq) * BOWL_PARTIALS[index];
      const peak = 0.22 * weights[index];
      // Two slightly detuned voices per partial: a gentle 1.5 Hz shimmer.
      this.ring(ctx, now, Math.max(20, partial - halfBeat), peak, attack, decay);
      this.ring(ctx, now, partial + halfBeat, peak, attack, decay);
    }
  }

  playBreathCue(phase: QigongBreathCue): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime + 0.01;
    const target =
      phase === 'inhale'
        ? BREATH_CUE_BASE_HZ * BREATH_CUE_ASCENT
        : BREATH_CUE_BASE_HZ * BREATH_CUE_DESCENT;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(BREATH_CUE_BASE_HZ, now);
    osc.frequency.exponentialRampToValueAtTime(target, now + 0.22);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.1, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.47);
  }

  playSoftTick(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime + 0.01;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(300, now + 0.03);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  speakCue(text: string): void {
    if (this.modeValue !== 'chimes-and-sparse-voice') return;
    const line = text.trim();
    if (!line || !speechAvailable()) return;

    this.stopVoice();
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.rate = 0.92;
    utterance.pitch = 0.95;
    utterance.volume = 0.9;
    utterance.lang = 'en-US';
    this.utterance = utterance;
    const release = () => {
      if (this.utterance === utterance) this.utterance = null;
    };
    utterance.onend = release;
    utterance.onerror = release;

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      release();
    }
  }

  stopVoice(): void {
    this.utterance = null;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // No engine to cancel; nothing was spoken.
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopVoice();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (!ctx) return;
    try {
      void ctx.close().catch(() => {});
    } catch {
      // Already closed (or never opened) — disposal is still complete.
    }
  }

  /** Lazily create (and unlock) the shared context; null in silence or SSR. */
  private ensureContext(): AudioContext | null {
    if (this.disposed || this.modeValue === 'silent') return null;
    if (!this.ctx) {
      const Context = audioContextConstructor();
      if (!Context) return null;
      try {
        this.ctx = new Context();
      } catch {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** One bowl voice: a sine with a gentle attack and long exponential decay. */
  private ring(
    ctx: AudioContext,
    time: number,
    freq: number,
    peak: number,
    attack: number,
    decay: number,
  ): void {
    if (!this.master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + attack + decay + 0.05);
  }
}

/** Convenience factory matching the engine's sibling modules. */
export function createQigongAudioEngine(mode: QigongAudioMode = 'chimes-only'): QigongAudio {
  return new QigongAudioEngine(mode);
}
