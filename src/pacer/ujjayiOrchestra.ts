import {
  chordForBreath,
  isChordToneHz,
  midiToHz,
  quantizeHzToChord,
  type UjjayiChord,
} from './harmony';
import type { StarVoiceInput } from './starOrchestra';

export const MAX_MELODIC_VOICES = 6;
export const STAR_PLUCK_MIN_HZ = 600;
export const STAR_PLUCK_MAX_HZ = 2400;
export const STAR_DECAY_MIN_SEC = 0.25;
export const STAR_DECAY_MAX_SEC = 0.5;
export const PAD_MIN_HZ = 250;
export const PAD_MAX_HZ = 900;
export const BASS_MAX_HZ = 180;

export type ArrangementTier = 'early' | 'mid' | 'deep';

export interface MelodicVoice {
  id: string;
  freqHz: number;
  spawnedAt: number;
}

export interface StarPluck {
  key: string;
  freqHz: number;
  pan: number;
  velocity: number;
  decaySec: number;
  shimmer: boolean;
}

export function arrangementTier(round: number): ArrangementTier {
  if (round >= 48) return 'deep';
  if (round >= 16) return 'mid';
  return 'early';
}

export function createVoicePool(maxVoices = MAX_MELODIC_VOICES) {
  let active: MelodicVoice[] = [];
  return {
    spawn(voice: MelodicVoice): MelodicVoice | null {
      let retired: MelodicVoice | null = null;
      if (active.length >= maxVoices) {
        retired = active[0] ?? null;
        active = active.slice(1);
      }
      active = [...active, voice];
      return retired;
    },
    active(): readonly MelodicVoice[] {
      return active;
    },
    clear(): void {
      active = [];
    },
  };
}

export function starPluckFor(
  star: StarVoiceInput,
  breathIndex: number,
  tier: ArrangementTier,
): StarPluck {
  const chord = chordForBreath(breathIndex);
  const raw = STAR_PLUCK_MIN_HZ + (1 - Math.max(0, Math.min(1, star.ny))) * (STAR_PLUCK_MAX_HZ - STAR_PLUCK_MIN_HZ);
  const freqHz = quantizeHzToChord(raw, chord, STAR_PLUCK_MIN_HZ, STAR_PLUCK_MAX_HZ);
  const decaySec =
    STAR_DECAY_MIN_SEC + Math.max(0, Math.min(1, star.nurtured)) * (STAR_DECAY_MAX_SEC - STAR_DECAY_MIN_SEC);
  return {
    key: star.key,
    freqHz,
    pan: Math.max(-0.7, Math.min(0.7, (star.nx - 0.5) * 1.3)),
    velocity: 0.28 + Math.max(0, Math.min(1, star.nurtured)) * 0.32,
    decaySec,
    shimmer: tier === 'deep',
  };
}

export function bassPulseHz(chord: UjjayiChord): number {
  return quantizeHzToChord(midiToHz(36 + chord.rootPc), chord, 55, BASS_MAX_HZ - 1);
}

export function padVoicingHz(chord: UjjayiChord): number[] {
  const raw = [chord.rootPc, chord.pitchClasses[1], chord.fifthPc, chord.pitchClasses[3]].map(
    (pc) => midiToHz(60 + pc),
  );
  return raw.map((hz) => quantizeHzToChord(hz, chord, PAD_MIN_HZ, PAD_MAX_HZ));
}

export function arpNotesHz(chord: UjjayiChord): number[] {
  return chord.pitchClasses.map((pc) =>
    quantizeHzToChord(midiToHz(67 + pc), chord, STAR_PLUCK_MIN_HZ, 1400),
  );
}

export function assertPluckOnChord(pluck: StarPluck, breathIndex: number): boolean {
  return isChordToneHz(pluck.freqHz, chordForBreath(breathIndex));
}
