import {
  STAR_SYNTH_LOOKAHEAD_SEC,
  beatMsFromBpm,
  mixCutoffHz,
  mixGain,
  notesForBeat,
  smoothBpm,
  synthMixFor,
  type SynthZoneMix,
} from './starSynthMath';
import type { Zone2LockKind } from './types';

export interface StarSynthHandle {
  unlock(): Promise<void>;
  start(): void;
  stop(): void;
  setVolume(volume: number): void;
  setState(input: {
    bpm: number | null;
    lockKind: Zone2LockKind;
    dropout: boolean;
    starsEarned: number;
    shimmer: boolean;
    silent: boolean;
  }): void;
}

function voice(
  ctx: AudioContext,
  dest: AudioNode,
  freqHz: number,
  when: number,
  pan: number,
  shimmer: boolean,
): void {
  const osc = ctx.createOscillator();
  const partial = ctx.createOscillator();
  const gain = ctx.createGain();
  const panner = ctx.createStereoPanner();
  osc.type = 'sine';
  partial.type = 'sine';
  osc.frequency.value = freqHz;
  partial.frequency.value = freqHz * (shimmer ? 3 : 2);
  const peak = shimmer ? 0.07 : 0.045;
  const decay = shimmer ? 0.55 : 0.42;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(peak, when + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  osc.connect(gain);
  partial.connect(gain);
  gain.connect(panner);
  panner.connect(dest);
  osc.start(when);
  partial.start(when);
  osc.stop(when + decay + 0.02);
  partial.stop(when + decay + 0.02);
}

export function createStarSynth(ctx: AudioContext): StarSynthHandle {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2400;
  const master = ctx.createGain();
  master.gain.value = 0.55;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -18;
  limiter.knee.value = 12;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  filter.connect(master);
  master.connect(limiter);
  limiter.connect(ctx.destination);

  let timer: number | null = null;
  let nextBeatTime = 0;
  let beatIndex = 0;
  let smoothed: number | null = null;
  let starsEarned = 0;
  let shimmerQueued = false;
  let volume = 0.55;
  let mix: SynthZoneMix = 'silent';
  let running = false;

  function applyMix(next: SynthZoneMix): void {
    mix = next;
    const now = ctx.currentTime;
    filter.frequency.setTargetAtTime(mixCutoffHz(next), now, 0.18);
    master.gain.setTargetAtTime(volume * mixGain(next), now, 0.18);
  }

  function schedule(): void {
    if (!running) return;
    const bpm = smoothed ?? 60;
    const beatSec = beatMsFromBpm(bpm) / 1000;
    while (nextBeatTime < ctx.currentTime + STAR_SYNTH_LOOKAHEAD_SEC) {
      const shimmer = shimmerQueued && beatIndex % 4 === 0;
      if (mix !== 'silent' && mix !== 'dropout') {
        for (const note of notesForBeat(beatIndex, starsEarned, shimmer)) {
          voice(ctx, filter, note.freqHz, nextBeatTime, note.pan, note.shimmer);
        }
      }
      if (shimmer) shimmerQueued = false;
      nextBeatTime += beatSec;
      beatIndex += 1;
    }
  }

  return {
    async unlock() {
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    },
    start() {
      running = true;
      beatIndex = 0;
      nextBeatTime = ctx.currentTime + 0.05;
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(schedule, 25);
      schedule();
    },
    stop() {
      running = false;
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      applyMix('silent');
    },
    setVolume(next) {
      volume = Math.min(1, Math.max(0, next));
      applyMix(mix);
    },
    setState(input) {
      if (input.bpm !== null) smoothed = smoothBpm(smoothed, input.bpm);
      starsEarned = input.starsEarned;
      if (input.shimmer) shimmerQueued = true;
      applyMix(synthMixFor(input.lockKind, input.dropout, input.silent));
    },
  };
}
