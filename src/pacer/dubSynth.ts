import {
  assignStarVoices,
  clampCycleBeats,
  starStepTriggers,
} from './starOrchestra';
import type {
  AssignedStarVoice,
  StarStepTrigger,
  StarVoiceInput,
  StarVoiceType,
} from './starOrchestra';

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
  /** Length of the breath-count loop in heartbeats (2–16, default 6). */
  cycleBeats?: number;
  /** Living prana star constellation driving the Pure Star Orchestra. */
  stars?: readonly StarVoiceInput[];
}

export interface DubSynth {
  update(state: DubSynthState): void;
  setStars(stars: readonly StarVoiceInput[]): void;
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
 * Pure Web Audio meditative Star Orchestra synthesizer synced smoothly to live
 * heartbeat BPM via a slewed lookahead clock over a dynamic `cycleBeats` loop.
 * Each living prana star becomes one voice (bass/kick/tom/snare/hit/hihat/lead/
 * chord/arp); zero stars = silence. All voices use pure oscillators and tight
 * filters (zero broadband noise) so speaker playback stays friendly to the mic.
 */
export function createDubSynth(
  opts: {
    createContext?: () => AudioContext | null;
    onStarTrigger?: (starKey: string, voice: StarVoiceType) => void;
  } = {},
): DubSynth {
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
  const pendingTriggerTimers = new Set<ReturnType<typeof setTimeout>>();

  let bpm = 60;
  let cycleBeats = 6;
  let stepIdx = 0;
  let nextStepTime = 0;
  let running = false;
  let stars: readonly StarVoiceInput[] = [];
  let assignedVoices: AssignedStarVoice[] = [];

  let current: DubSynthState = {
    active: false,
    paused: false,
    liveBpm: null,
    phase: 'rest',
    nostril: 'both',
    holdTier: 0,
    warmth: 0,
    volume: 0.45,
    cycleBeats: 6,
  };

  function clearPendingTriggers() {
    for (const id of pendingTriggerTimers) {
      clearTimeout(id);
    }
    pendingTriggerTimers.clear();
  }

  function recomputeVoices() {
    assignedVoices = assignStarVoices(stars, cycleBeats);
  }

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

  function triggerStarVoice(
    trig: StarStepTrigger,
    when: number,
    eighthSec: number,
    cutoffHz: number,
  ) {
    if (!ctx || !masterGain || !delayInput) return;
    const vel = trig.velocity;
    const isHold = current.phase === 'hold';

    switch (trig.voice) {
      case 'bass': {
        const subOsc = ctx.createOscillator();
        const triOsc = ctx.createOscillator();
        const triGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(trig.freqHz, when);
        triOsc.type = 'triangle';
        triOsc.frequency.setValueAtTime(trig.freqHz * 2, when);
        triGain.gain.setValueAtTime(0.22, when);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoffHz, when);
        filter.Q.setValueAtTime(2.2, when);
        const dur = Math.max(0.24, eighthSec * 1.65);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.32 * vel, when + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        subOsc.connect(filter);
        triOsc.connect(triGain);
        triGain.connect(filter);
        filter.connect(gain);
        connectPan(gain, trig.pan * 0.5, masterGain);
        subOsc.start(when);
        triOsc.start(when);
        subOsc.stop(when + dur + 0.04);
        triOsc.stop(when + dur + 0.04);
        break;
      }
      case 'kick': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(trig.freqHz * 1.8, when);
        osc.frequency.exponentialRampToValueAtTime(trig.freqHz, when + 0.16);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.36 * vel, when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.34);
        osc.connect(gain);
        connectPan(gain, trig.pan * 0.3, masterGain);
        osc.start(when);
        osc.stop(when + 0.38);
        break;
      }
      case 'tom': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(trig.freqHz * 1.35, when);
        osc.frequency.exponentialRampToValueAtTime(trig.freqHz, when + 0.18);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.2 * vel, when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
        osc.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        connectPan(gain, trig.pan, delayInput);
        osc.start(when);
        osc.stop(when + 0.32);
        break;
      }
      case 'snare': {
        // Ultra-short (< 35 ms) dual-tone bandpass rim/brush (zero white noise)
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        oscA.type = 'triangle';
        oscB.type = 'sine';
        oscA.frequency.setValueAtTime(trig.freqHz, when);
        oscB.frequency.setValueAtTime(trig.freqHz * 1.47, when);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(trig.freqHz * 1.15, when);
        filter.Q.setValueAtTime(5, when);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.11 * vel, when + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.032);
        oscA.connect(filter);
        oscB.connect(filter);
        filter.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        connectPan(gain, trig.pan, delayInput);
        oscA.start(when);
        oscB.start(when);
        oscA.stop(when + 0.035);
        oscB.stop(when + 0.035);
        break;
      }
      case 'hit': {
        // Short (45 ms) dub woodblock/chord stab through lowpass sweep
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        oscA.type = 'triangle';
        oscB.type = 'sine';
        oscA.frequency.setValueAtTime(trig.freqHz, when);
        oscB.frequency.setValueAtTime(trig.freqHz * 1.5, when);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoffHz * 2.4, when);
        filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoffHz), when + 0.045);
        filter.Q.setValueAtTime(3.2, when);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.12 * vel, when + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
        oscA.connect(filter);
        oscB.connect(filter);
        filter.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        connectPan(gain, trig.pan, delayInput);
        oscA.start(when);
        oscB.start(when);
        oscA.stop(when + 0.052);
        oscB.stop(when + 0.052);
        break;
      }
      case 'hihat': {
        // Ultra-short (26 ms) quiet metallic FM tick safe beneath mic impulse gate
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const oscC = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        oscA.type = 'square';
        oscB.type = 'square';
        oscC.type = 'triangle';
        oscA.frequency.setValueAtTime(trig.freqHz, when);
        oscB.frequency.setValueAtTime(trig.freqHz * Math.SQRT2, when);
        oscC.frequency.setValueAtTime(trig.freqHz * 2.73, when);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(trig.freqHz * 1.8, when);
        filter.Q.setValueAtTime(6.0, when);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.042 * vel, when + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.024);
        oscA.connect(filter);
        oscB.connect(filter);
        oscC.connect(filter);
        filter.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        oscA.start(when);
        oscB.start(when);
        oscC.start(when);
        oscA.stop(when + 0.026);
        oscB.stop(when + 0.026);
        oscC.stop(when + 0.026);
        break;
      }
      case 'lead': {
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const triGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        oscA.type = 'sine';
        oscB.type = 'triangle';
        oscA.frequency.setValueAtTime(trig.freqHz, when);
        oscB.frequency.setValueAtTime(trig.freqHz * 1.003, when);
        triGain.gain.setValueAtTime(0.3, when);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.max(480, cutoffHz * 2.8), when);
        const dur = isHold ? 0.85 : 0.48;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.11 * vel, when + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        oscA.connect(filter);
        oscB.connect(triGain);
        triGain.connect(filter);
        filter.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        connectPan(gain, trig.pan, delayInput);
        oscA.start(when);
        oscB.start(when);
        oscA.stop(when + dur + 0.04);
        oscB.stop(when + dur + 0.04);
        break;
      }
      case 'chord': {
        const freqs = trig.chordHz ?? [trig.freqHz, trig.freqHz * (6 / 5), trig.freqHz * 1.5];
        const gain = ctx.createGain();
        const dur = isHold ? 2.48 : 1.68;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.068 * vel, when + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        connectPan(gain, trig.pan * 0.65, masterGain);
        connectPan(gain, trig.pan * 0.65, delayInput);
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, when);
          osc.connect(gain);
          osc.start(when);
          osc.stop(when + dur + 0.06);
        }
        break;
      }
      case 'arp': {
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const overGain = ctx.createGain();
        const gain = ctx.createGain();
        oscA.type = 'sine';
        oscB.type = 'sine';
        oscA.frequency.setValueAtTime(trig.freqHz, when);
        oscB.frequency.setValueAtTime(trig.freqHz * 2, when);
        overGain.gain.setValueAtTime(0.24, when);
        const dur = isHold ? 0.64 : 0.376;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(0.1 * vel, when + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        oscA.connect(gain);
        oscB.connect(overGain);
        overGain.connect(gain);
        connectPan(gain, trig.pan, masterGain);
        connectPan(gain, trig.pan, delayInput);
        oscA.start(when);
        oscB.start(when);
        oscA.stop(when + dur + 0.04);
        oscB.stop(when + dur + 0.04);
        break;
      }
    }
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
        ? Math.max(0, Math.min(1, current.volume)) * 0.58
        : 0;
    masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);

    const now = ctx.currentTime;
    if (nextStepTime < now - 0.1) {
      nextStepTime = now + 0.02;
    }
    const totalSteps = cycleBeats * 2;
    const warmth = Math.max(0, Math.min(1, current.warmth));
    const cutoffHz =
      current.phase === 'inhale'
        ? 360 + warmth * 140
        : current.phase === 'pulse'
          ? 420
          : current.phase === 'hold'
            ? 280 + warmth * 100
            : 210 + warmth * 70;

    while (nextStepTime < now + LOOKAHEAD_SEC) {
      // Pure Star Orchestra (Option 1A): zero stars = silence
      const triggers = starStepTriggers(assignedVoices, stepIdx, current.phase, cycleBeats);
      for (const trig of triggers) {
        triggerStarVoice(trig, nextStepTime, eighthSec, cutoffHz);
        if (opts.onStarTrigger) {
          const delayMs = (nextStepTime - ctx.currentTime) * 1000;
          if (delayMs <= 12) {
            opts.onStarTrigger(trig.key, trig.voice);
          } else {
            const id = setTimeout(() => {
              pendingTriggerTimers.delete(id);
              opts.onStarTrigger?.(trig.key, trig.voice);
            }, delayMs);
            pendingTriggerTimers.add(id);
          }
        }
      }

      stepIdx = (stepIdx + 1) % totalSteps;
      nextStepTime += eighthSec;
    }
  }

  function stop() {
    running = false;
    clearPendingTriggers();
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
      let dirty = false;
      if (state.cycleBeats !== undefined) {
        const nextBeats = clampCycleBeats(state.cycleBeats);
        if (nextBeats !== cycleBeats) {
          cycleBeats = nextBeats;
          stepIdx = stepIdx % (cycleBeats * 2);
          dirty = true;
        }
      }
      if (state.stars !== undefined && state.stars !== stars) {
        stars = state.stars;
        dirty = true;
      }
      if (dirty) recomputeVoices();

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

    setStars(nextStars: readonly StarVoiceInput[]) {
      stars = nextStars;
      recomputeVoices();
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
