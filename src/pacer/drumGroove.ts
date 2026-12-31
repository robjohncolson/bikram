import type { WalkBeatsPerBreath } from './walkPace';

export const DRUM_BPM_MIN = 48;
export const DRUM_BPM_MAX = 168;
export const DRUM_SMOOTH_ALPHA = 0.18;
export const DRUM_KICK_START_HZ = 135;
export const DRUM_KICK_END_HZ = 48;
export const DRUM_KICK_SWEEP_SEC = 0.09;
export const DRUM_KICK_LOWPASS_HZ = 160;
/** Breath onsets are measured from 180 Hz upward; kick energy stays below that. */
export const BREATH_ONSET_FLOOR_HZ = 180;
/** Covers kick, rim, and shaker transients so earbud bleed does not trip the breath detector. */
export const DRUM_MIC_GATE_MS = 90;

export type DrumHitKind = 'kick' | 'rim' | 'ghost' | 'shaker';

export interface DrumHit {
  kind: DrumHitKind;
  velocity: number;
  /** Eighth-note offset inside the beat, 0 or 0.5. */
  offset: number;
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

/**
 * Pattern locked to the active heartbeat-per-breath cycle.
 * Beat 0 opens the inhale with a warm kick. The first exhale beat lifts with a ghost.
 * Rim and shaker carry the walk without a harsh backbeat.
 */
export function drumHitsForBeat(
  beatIndex: number,
  beatsPerBreath: WalkBeatsPerBreath,
  grooveGain: number,
): DrumHit[] {
  const cycle = beatsPerBreath;
  const beat = ((beatIndex % cycle) + cycle) % cycle;
  const exhaleStart = cycle / 2;
  const gain = Math.max(0, Math.min(1, grooveGain));
  if (gain <= 0.02) return [];

  const hits: DrumHit[] = [];
  if (beat === 0) {
    hits.push({ kind: 'kick', velocity: 0.42 + gain * 0.38, offset: 0 });
  } else if (beat === exhaleStart) {
    hits.push({ kind: 'ghost', velocity: 0.16 + gain * 0.16, offset: 0 });
  } else if (beat === Math.floor(exhaleStart / 2) || beat === exhaleStart + Math.floor(exhaleStart / 2)) {
    hits.push({ kind: 'rim', velocity: 0.18 + gain * 0.2, offset: 0 });
  }

  const swing = beat % 2 === 1 ? 0.54 : 0.5;
  hits.push({ kind: 'shaker', velocity: (beat % 2 === 0 ? 0.12 : 0.08) * (0.45 + gain * 0.55), offset: 0 });
  hits.push({
    kind: 'shaker',
    velocity: (beat % 2 === 0 ? 0.07 : 0.1) * (0.4 + gain * 0.6),
    offset: swing,
  });
  return hits;
}

export function grooveGainForRound(round: number, steadyBreaths: number): number {
  const rounds = Math.max(0, round);
  const steady = Math.max(0, steadyBreaths);
  const fromRounds = Math.min(1, rounds / 12);
  const fromSteady = Math.min(1, steady / 8);
  return Math.max(0.28, Math.min(1, 0.28 + fromRounds * 0.42 + fromSteady * 0.3));
}

/** Kick sweep stays under the breath-onset floor after the low-pass. */
export function kickPassesBreathOnsetFloor(): boolean {
  return DRUM_KICK_LOWPASS_HZ < BREATH_ONSET_FLOOR_HZ && DRUM_KICK_START_HZ < BREATH_ONSET_FLOOR_HZ;
}
