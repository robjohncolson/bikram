export const WALK_BEATS_PER_BREATH = [6, 8, 10, 12] as const;
export type WalkBeatsPerBreath = (typeof WALK_BEATS_PER_BREATH)[number];
/** Outdoor Walk default: 6 heartbeats inhale / 6 heartbeats exhale. */
export const WALK_DEFAULT_BEATS: WalkBeatsPerBreath = 12;

export const WALK_PHASE_MIN_SEC = 1.5;
export const WALK_PHASE_MAX_SEC = 8;
export const WALK_FALLBACK_BPM = 72;

export function isWalkBeatsPerBreath(value: unknown): value is WalkBeatsPerBreath {
  return value === 6 || value === 8 || value === 10 || value === 12;
}

export function walkBeatRatioLabel(beats: WalkBeatsPerBreath): string {
  const half = beats / 2;
  return `${half}:${half}`;
}

/**
 * Seconds for one inhale or exhale when the full breath spans `beatsPerBreath`
 * heartbeats. Live HR drives the duration; the clamp only keeps a noisy packet
 * from making the phase unusable. It is not an HR target.
 */
export function walkPhaseSec(
  beatsPerBreath: WalkBeatsPerBreath,
  liveBpm: number | null,
  fallbackSec: number,
): { phaseSec: number; live: boolean; bpm: number | null } {
  if (
    typeof liveBpm !== 'number' ||
    !Number.isFinite(liveBpm) ||
    liveBpm < 40 ||
    liveBpm > 200
  ) {
    const fallback = Number.isFinite(fallbackSec) ? fallbackSec : (beatsPerBreath / 2) * (60 / WALK_FALLBACK_BPM);
    return {
      phaseSec: Math.round(Math.max(WALK_PHASE_MIN_SEC, Math.min(WALK_PHASE_MAX_SEC, fallback)) * 100) / 100,
      live: false,
      bpm: null,
    };
  }
  const raw = (beatsPerBreath / 2) * (60 / liveBpm);
  const phaseSec = Math.round(Math.max(WALK_PHASE_MIN_SEC, Math.min(WALK_PHASE_MAX_SEC, raw)) * 100) / 100;
  return { phaseSec, live: true, bpm: Math.round(liveBpm) };
}
