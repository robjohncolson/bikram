export const DUB_ROOT_HZ = 54; // 432 / 8 (A1)

/** 432 Hz just-intonation dub bass pentatonic scale (A1, C2, D2, E2, G2). */
export const DUB_432_SCALE_HZ = [
  DUB_ROOT_HZ, // 54.0  (1:1)
  (DUB_ROOT_HZ * 6) / 5, // 64.8  (6:5)
  (DUB_ROOT_HZ * 4) / 3, // 72.0  (4:3)
  (DUB_ROOT_HZ * 3) / 2, // 81.0  (3:2)
  (DUB_ROOT_HZ * 9) / 5, // 97.2  (9:5)
] as const;

/** Matches the 10-step progressive 432 Hz Kumbhaka harmonic ladder. */
export const DUB_HOLD_HARMONIC_RATIOS = [
  1,
  9 / 8,
  5 / 4,
  4 / 3,
  3 / 2,
  5 / 3,
  2,
  5 / 2,
  3,
  4,
] as const;

const DUB_PROGRESSION_HZ = [
  DUB_432_SCALE_HZ[2], // D2 (72.0)
  DUB_432_SCALE_HZ[1], // C2 (64.8)
  DUB_432_SCALE_HZ[3], // E2 (81.0)
  DUB_432_SCALE_HZ[4], // G2 (97.2)
] as const;

export type DubPhase = 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest';
export type DubNostril = 'left' | 'right' | 'both';

export interface DubStepEvent {
  subDrop: boolean;
  rim: boolean;
  bassHz: number | null;
  padHz: number | null;
  filterCutoffHz: number;
  pan: number;
}

export interface DubSynthState {
  active: boolean;
  paused: boolean;
  liveBpm: number | null;
  phase: DubPhase;
  nostril: DubNostril;
  holdTier: number;
  warmth: number;
  volume: number;
}

export interface DubSynth {
  update(state: DubSynthState): void;
  stop(): void;
  dispose(): void;
}

/**
 * Pure 8-step (4-beat, eighth-note grid) meditative dub pattern generator.
 * Even steps (`0, 2, 4, 6`) land on the heartbeat and NEVER trigger drums or bass;
 * every pulse lives strictly on the offbeat pocket (`1, 3, 5, 7`).
 */
export function dubStepEvents(
  stepIdx: number,
  barIdx: number,
  state: { phase: DubPhase; nostril: DubNostril; holdTier: number; warmth: number },
): DubStepEvent {
  if (state.phase === 'rest') {
    return {
      subDrop: false,
      rim: false,
      bassHz: null,
      padHz: null,
      filterCutoffHz: 140,
      pan: 0,
    };
  }

  const step = ((stepIdx % 8) + 8) % 8;
  const warmth = Math.max(0, Math.min(1, state.warmth));

  // Strict offbeat invariant: zero drums or bass on the heartbeat itself
  if (step % 2 === 0) {
    return {
      subDrop: false,
      rim: false,
      bassHz: null,
      padHz: null,
      filterCutoffHz:
        state.phase === 'inhale'
          ? 360 + warmth * 140
          : state.phase === 'pulse'
            ? 420
            : state.phase === 'hold'
              ? 280 + warmth * 100
              : 190 + warmth * 60,
      pan:
        state.phase === 'hold'
          ? 0
          : state.nostril === 'left'
            ? -0.24
            : state.nostril === 'right'
              ? 0.24
              : 0,
    };
  }

  if (state.phase === 'hold') {
    const tier = Math.max(
      0,
      Math.min(DUB_HOLD_HARMONIC_RATIOS.length - 1, Math.floor(state.holdTier)),
    );
    return {
      subDrop: step === 7,
      rim: false,
      bassHz: step === 1 ? DUB_ROOT_HZ : null,
      padHz: step === 1 ? 216 * DUB_HOLD_HARMONIC_RATIOS[tier] : null,
      filterCutoffHz: 280 + warmth * 100,
      pan: 0,
    };
  }

  const filterCutoffHz =
    state.phase === 'inhale'
      ? 360 + warmth * 140
      : state.phase === 'pulse'
        ? 420
        : 190 + warmth * 60;
  const pan = state.nostril === 'left' ? -0.24 : state.nostril === 'right' ? 0.24 : 0;
  const progIdx = ((barIdx % DUB_PROGRESSION_HZ.length) + DUB_PROGRESSION_HZ.length) % DUB_PROGRESSION_HZ.length;

  return {
    subDrop: step === 3 || step === 7,
    rim: step === 1 || step === 5,
    bassHz: step === 1 ? DUB_ROOT_HZ : step === 5 ? DUB_PROGRESSION_HZ[progIdx] : null,
    padHz: null,
    filterCutoffHz,
    pan,
  };
}

const SCHEDULER_MS = 35;
const LOOKAHEAD_SEC = 0.14;

/**
 * Pure Web Audio offbeat meditative dub synthesizer synced smoothly to live
 * heartbeat BPM via a slewed lookahead clock. Zero external samples required;
 * sub-drop and bass sit warmly below the breath probe's 400–6500 Hz trigger bands.
 */
export function createDubSynth(opts: { createContext?: () => AudioContext | null } = {}): DubSynth {
  const makeCtx =
    opts.createContext ??
    (() => {
      if (typeof window === 'undefined') return null;
      const Ctor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return Ctor ? new Ctor() : null;
    });

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let delayInput: GainNode | null = null;
  let delayNode: DelayNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  let bpm = 60;
  let stepIdx = 0;
  let barIdx = 0;
  let nextStepTime = 0;
  let running = false;

  let current: DubSynthState = {
    active: false,
    paused: false,
    liveBpm: null,
    phase: 'rest',
    nostril: 'both',
    holdTier: 0,
    warmth: 0,
    volume: 0.45,
  };

  function ensureGraph(): boolean {
    if (ctx) return true;
    ctx = makeCtx();
    if (!ctx) return false;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);

    // Dotted-eighth dub tape delay bus with warm lowpass feedback
    delayInput = ctx.createGain();
    delayInput.gain.value = 1;
    delayNode = ctx.createDelay(2.0);
    delayNode.delayTime.value = (60 / bpm) * 0.75;

    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 850;

    const feedbackGain = ctx.createGain();
    feedbackGain.gain.value = 0.36;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.38;

    delayInput.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(feedbackGain);
    feedbackGain.connect(delayNode);
    delayFilter.connect(wetGain);
    wetGain.connect(masterGain);

    return true;
  }

  function connectPan(source: AudioNode, pan: number, dest: AudioNode) {
    if (ctx && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, ctx.currentTime);
      source.connect(panner);
      panner.connect(dest);
    } else {
      source.connect(dest);
    }
  }

  function triggerSubDrop(when: number) {
    if (!ctx || !masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, when);
    osc.frequency.exponentialRampToValueAtTime(DUB_ROOT_HZ, when + 0.18);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.32, when + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(when);
    osc.stop(when + 0.45);
  }

  function triggerRim(when: number, pan: number) {
    if (!ctx || !masterGain || !delayInput) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, when);
    osc.frequency.exponentialRampToValueAtTime(420, when + 0.03);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, when);
    filter.Q.setValueAtTime(4.5, when);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.11, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);

    osc.connect(filter);
    filter.connect(gain);
    connectPan(gain, pan, masterGain);
    connectPan(gain, pan, delayInput);
    osc.start(when);
    osc.stop(when + 0.06);
  }

  function triggerBass(when: number, freq: number, cutoffHz: number, eighthSec: number, pan: number) {
    if (!ctx || !masterGain) return;
    const subOsc = ctx.createOscillator();
    const triOsc = ctx.createOscillator();
    const triGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(freq, when);
    triOsc.type = 'triangle';
    triOsc.frequency.setValueAtTime(freq * 2, when);
    triGain.gain.setValueAtTime(0.22, when);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, when);
    filter.Q.setValueAtTime(2.4, when);

    const dur = Math.max(0.25, eighthSec * 1.6);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.28, when + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    subOsc.connect(filter);
    triOsc.connect(triGain);
    triGain.connect(filter);
    filter.connect(gain);
    connectPan(gain, pan * 0.5, masterGain);

    subOsc.start(when);
    triOsc.start(when);
    subOsc.stop(when + dur + 0.04);
    triOsc.stop(when + dur + 0.04);
  }

  function triggerPad(when: number, freq: number) {
    if (!ctx || !masterGain || !delayInput) return;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const gain = ctx.createGain();

    oscA.type = 'sine';
    oscB.type = 'sine';
    oscA.frequency.setValueAtTime(freq, when);
    oscB.frequency.setValueAtTime(freq * 1.002, when);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.085, when + 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 2.85);

    oscA.connect(gain);
    oscB.connect(gain);
    gain.connect(masterGain);
    gain.connect(delayInput);

    oscA.start(when);
    oscB.start(when);
    oscA.stop(when + 2.95);
    oscB.stop(when + 2.95);
  }

  function scheduleTick() {
    if (!running || !ctx || !masterGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume?.().catch(() => {});
    }

    const rawTarget =
      typeof current.liveBpm === 'number' && Number.isFinite(current.liveBpm)
        ? current.liveBpm
        : 60;
    const targetBpm = Math.max(46, Math.min(145, rawTarget));
    bpm += (targetBpm - bpm) * 0.15;

    const beatSec = 60 / bpm;
    const eighthSec = beatSec * 0.5;
    if (delayNode) {
      delayNode.delayTime.setTargetAtTime(beatSec * 0.75, ctx.currentTime, 0.25);
    }

    const targetGain =
      current.active && !current.paused && current.phase !== 'rest'
        ? Math.max(0, Math.min(1, current.volume)) * 0.55
        : 0;
    masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);

    const now = ctx.currentTime;
    if (nextStepTime < now - 0.1) {
      nextStepTime = now + 0.02;
    }
    while (nextStepTime < now + LOOKAHEAD_SEC) {
      const ev = dubStepEvents(stepIdx, barIdx, current);
      if (ev.subDrop) triggerSubDrop(nextStepTime);
      if (ev.rim) triggerRim(nextStepTime, ev.pan);
      if (ev.bassHz !== null) triggerBass(nextStepTime, ev.bassHz, ev.filterCutoffHz, eighthSec, ev.pan);
      if (ev.padHz !== null) triggerPad(nextStepTime, ev.padHz);

      stepIdx = (stepIdx + 1) % 8;
      if (stepIdx === 0) barIdx += 1;
      nextStepTime += eighthSec;
    }
  }

  function stop() {
    running = false;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (ctx && masterGain) {
      try {
        masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      } catch {
        // ignore closed context
      }
    }
  }

  return {
    update(state: DubSynthState) {
      current = state;
      if (!state.active || state.paused) {
        stop();
        return;
      }
      if (!ensureGraph() || !ctx || !masterGain) return;
      void ctx.resume?.().catch(() => {});
      if (!running) {
        running = true;
        nextStepTime = ctx.currentTime + 0.04;
        timer = setInterval(scheduleTick, SCHEDULER_MS);
        scheduleTick();
      }
    },

    stop,

    dispose() {
      stop();
      if (ctx) {
        void ctx.close?.().catch(() => {});
        ctx = null;
      }
      masterGain = null;
      delayInput = null;
      delayNode = null;
    },
  };
}
