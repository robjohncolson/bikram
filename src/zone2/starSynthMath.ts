export const STAR_SYNTH_MIN_BPM = 40;
export const STAR_SYNTH_MAX_BPM = 180;
export const STAR_SYNTH_MAX_SLOTS = 10;
export const STAR_SYNTH_LOOKAHEAD_SEC = 0.12;

/** A lydian color: A B C# D# E F# G#. Warm and moderate, away from breath-band peaks. */
export const STAR_SYNTH_SCALE_HZ = [220, 246.94, 277.18, 311.13, 329.63, 369.99, 415.3];

export function clampSynthBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 60;
  return Math.min(STAR_SYNTH_MAX_BPM, Math.max(STAR_SYNTH_MIN_BPM, bpm));
}

export function beatMsFromBpm(bpm: number): number {
  return 60000 / clampSynthBpm(bpm);
}

export function smoothBpm(previous: number | null, next: number, alpha = 0.18): number {
  const clamped = clampSynthBpm(next);
  if (previous === null) return clamped;
  return previous + (clamped - previous) * alpha;
}

export function activeStarSlots(starsEarned: number): number {
  if (!Number.isFinite(starsEarned) || starsEarned <= 0) return 0;
  return Math.min(STAR_SYNTH_MAX_SLOTS, Math.floor(starsEarned));
}

export function starStrideBeats(slotCount: number): number {
  if (slotCount <= 3) return 4;
  if (slotCount <= 7) return 2;
  return 1;
}

export interface ScheduledStarNote {
  slot: number;
  freqHz: number;
  shimmer: boolean;
  pan: number;
}

export function notesForBeat(
  beatIndex: number,
  starsEarned: number,
  shimmer: boolean,
): ScheduledStarNote[] {
  const slots = activeStarSlots(starsEarned);
  if (slots === 0) return [];
  const stride = starStrideBeats(slots);
  const notes: ScheduledStarNote[] = [];
  for (let slot = 0; slot < slots; slot++) {
    if (beatIndex % stride !== slot % stride) continue;
    const degree = STAR_SYNTH_SCALE_HZ[slot % STAR_SYNTH_SCALE_HZ.length];
    const octave = slot >= STAR_SYNTH_SCALE_HZ.length ? 2 : 1;
    notes.push({
      slot,
      freqHz: degree * octave,
      shimmer: false,
      pan: ((slot % 5) - 2) * 0.28,
    });
  }
  if (shimmer && beatIndex % 4 === 0) {
    notes.push({
      slot: -1,
      freqHz: STAR_SYNTH_SCALE_HZ[starsEarned % STAR_SYNTH_SCALE_HZ.length] * 2,
      shimmer: true,
      pan: 0,
    });
  }
  return notes;
}

export type SynthZoneMix = 'locked' | 'drift' | 'dropout' | 'silent';

export function synthMixFor(lockKind: 'none' | 'hr' | 'hr-breath', dropout: boolean, silent: boolean): SynthZoneMix {
  if (silent || dropout) return silent ? 'silent' : 'dropout';
  if (lockKind === 'none') return 'drift';
  return 'locked';
}

export function mixGain(mix: SynthZoneMix): number {
  if (mix === 'locked') return 1;
  if (mix === 'drift') return 0.28;
  return 0;
}

export function mixCutoffHz(mix: SynthZoneMix): number {
  if (mix === 'locked') return 2400;
  if (mix === 'drift') return 520;
  return 180;
}
