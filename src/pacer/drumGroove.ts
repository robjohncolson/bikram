import type { SongStage } from './songArc';
import type { WalkBeatsPerBreath } from './walkPace';

export const DRUM_BPM_MIN = 48;
export const DRUM_BPM_MAX = 168;
export const DRUM_SMOOTH_ALPHA = 0.18;
export const DRUM_KICK_START_HZ = 135;
export const DRUM_KICK_END_HZ = 48;
export const DRUM_KICK_SWEEP_SEC = 0.09;
export const DRUM_KICK_LOWPASS_HZ = 160;
export const DRUM_DUB_START_HZ = 155;
export const DRUM_DUB_END_HZ = 62;
export const DRUM_DUB_SWEEP_SEC = 0.065;
export const DRUM_DUB_LOWPASS_HZ = 150;
export const DRUM_DUB_VELOCITY = 0.7;
/** Breath onsets are measured from 180 Hz upward; kick energy stays below that. */
export const BREATH_ONSET_FLOOR_HZ = 180;
/** Covers kick, rim, and shaker transients so earbud bleed does not trip the breath detector. */
export const DRUM_MIC_GATE_MS = 90;
/** Off-beat hats, shaker, and ghost-rim swing. Kick and dub stay on the grid. */
export const HAT_SWING = 0.57;

export type DrumHitKind = 'kick' | 'dub' | 'rim' | 'ghost' | 'shaker' | 'hat' | 'tom';

export interface DrumHit {
  kind: DrumHitKind;
  velocity: number;
  /** Fractional offset inside the beat. Lub and dub land on successive heartbeats. */
  offset: number;
}

export interface DrumPatternOpts {
  stage?: SongStage;
  breathCycle?: number;
  floating?: boolean;
}

export function clampDrumBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 72;
  return Math.max(DRUM_BPM_MIN, Math.min(DRUM_BPM_MAX, bpm));
}

/** Gentle one-pole smoother so ±1–2 bpm optical jitter does not stumble the beat. */
export function smoothDrumBpm(previous: number | null, sample: number, alpha = DRUM_SMOOTH_ALPHA): number {
  const next = clampDrumBpm(sample);
  if (previous === null || !Number.isFinite(previous)) return next;
  const blended = previous + (next - previous) * alpha;
  return clampDrumBpm(blended);
}

export function drumBeatSec(smoothedBpm: number): number {
  return 60 / clampDrumBpm(smoothedBpm);
}

export function exhaleStartBeat(beatsPerBreath: WalkBeatsPerBreath): number {
  return beatsPerBreath / 2;
}

export function turnaroundFillBeats(beatsPerBreath: WalkBeatsPerBreath): readonly [number, number] {
  return [beatsPerBreath - 2, beatsPerBreath - 1];
}

/**
 * Pattern locked to the active heartbeat-per-breath cycle.
 * Stage 1 keeps a soft single kick. Stage 2 adds the lub-dub pair.
 * Stage 4 places a 2-beat turnaround on every second breath cycle.
 */
export function drumHitsForBeat(
  beatIndex: number,
  beatsPerBreath: WalkBeatsPerBreath,
  grooveGain: number,
  opts: DrumPatternOpts = {},
): DrumHit[] {
  const cycle = beatsPerBreath;
  const beat = ((beatIndex % cycle) + cycle) % cycle;
  const exhaleStart = exhaleStartBeat(cycle);
  const gain = Math.max(0, Math.min(1, grooveGain));
  const stage = opts.stage ?? 1;
  const floating = opts.floating === true;
  const breathCycle = Math.max(0, Math.floor(opts.breathCycle ?? 0));
  if (gain <= 0.02) return [];

  const hits: DrumHit[] = [];
  const lubVelocity = (floating ? 0.32 : 0.42) + gain * (floating ? 0.22 : 0.38);

  const dubBeat = 1;
  const exhaleDubBeat = exhaleStart + 1;

  if (beat === 0) {
    hits.push({ kind: 'kick', velocity: lubVelocity, offset: 0 });
  } else if (stage >= 2 && beat === dubBeat) {
    hits.push({
      kind: 'dub',
      velocity: lubVelocity * DRUM_DUB_VELOCITY,
      offset: 0,
    });
  } else if (beat === exhaleStart) {
    if (stage >= 2) {
      hits.push({ kind: 'kick', velocity: lubVelocity, offset: 0 });
    } else {
      hits.push({ kind: 'ghost', velocity: 0.16 + gain * 0.16, offset: 0 });
    }
    if (stage >= 2) {
      hits.push({ kind: 'hat', velocity: 0.1 + gain * 0.08, offset: 0 });
    }
  } else if (stage >= 2 && beat === exhaleDubBeat) {
    hits.push({
      kind: 'dub',
      velocity: lubVelocity * DRUM_DUB_VELOCITY,
      offset: 0,
    });
  } else if (beat === Math.floor(exhaleStart / 2) || beat === exhaleStart + Math.floor(exhaleStart / 2)) {
    hits.push({ kind: 'rim', velocity: 0.18 + gain * 0.2, offset: 0 });
  }

  if (stage >= 2 && beat !== 0 && beat % 2 === 1) {
    const human = 0.92 + ((beatIndex * 17) % 7) * 0.01;
    hits.push({ kind: 'ghost', velocity: (0.08 + gain * 0.08) * human, offset: HAT_SWING });
  }

  if (stage >= 4 && breathCycle % 2 === 1) {
    const [fillA, fillB] = turnaroundFillBeats(cycle);
    if (beat === fillA) {
      hits.push({ kind: 'tom', velocity: 0.16 + gain * 0.1, offset: 0 });
      hits.push({ kind: 'rim', velocity: 0.12 + gain * 0.08, offset: HAT_SWING });
    } else if (beat === fillB) {
      hits.push({ kind: 'tom', velocity: 0.14 + gain * 0.1, offset: 0.25 });
      hits.push({ kind: 'ghost', velocity: 0.1 + gain * 0.08, offset: HAT_SWING });
    }
  }

  if (stage >= 2) {
    const shakerScale = floating ? 0.7 : 1;
    hits.push({
      kind: 'shaker',
      velocity: (beat % 2 === 0 ? 0.12 : 0.08) * (0.45 + gain * 0.55) * shakerScale,
      offset: 0,
    });
    hits.push({
      kind: 'hat',
      velocity: (beat % 2 === 0 ? 0.07 : 0.1) * (0.4 + gain * 0.6) * shakerScale,
      offset: HAT_SWING,
    });
    hits.push({
      kind: 'shaker',
      velocity: (beat % 2 === 0 ? 0.06 : 0.09) * (0.4 + gain * 0.6) * shakerScale,
      offset: HAT_SWING,
    });
  }
  return hits;
}

export function grooveGainForRound(round: number, steadyBreaths: number): number {
  const rounds = Math.max(0, round);
  const steady = Math.max(0, steadyBreaths);
  const fromRounds = Math.min(1, rounds / 12);
  const fromSteady = Math.min(1, steady / 8);
  return Math.max(0.28, Math.min(1, 0.28 + fromRounds * 0.42 + fromSteady * 0.3));
}

export function grooveGainForStage(stage: SongStage, steadyBreaths: number): number {
  const steady = Math.max(0, steadyBreaths);
  const fromStage = (stage - 1) / 3;
  const fromSteady = Math.min(1, steady / 12);
  return Math.max(0.28, Math.min(1, 0.32 + fromStage * 0.4 + fromSteady * 0.28));
}

/** Kick and dub sweeps stay under the breath-onset floor after the low-pass. */
export function kickPassesBreathOnsetFloor(): boolean {
  return (
    DRUM_KICK_LOWPASS_HZ < BREATH_ONSET_FLOOR_HZ &&
    DRUM_KICK_START_HZ < BREATH_ONSET_FLOOR_HZ &&
    DRUM_DUB_LOWPASS_HZ < BREATH_ONSET_FLOOR_HZ &&
    DRUM_DUB_START_HZ < BREATH_ONSET_FLOOR_HZ
  );
}
