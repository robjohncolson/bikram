/**
 * Shared Ujjayi harmony helpers and strict chord-tone quantization.
 * The procedural walk lives in chordEngine.ts; pads, bass, breath tones, and chops read that chord.
 */

/** Breath cycles each chord holds before the procedural walk advances. */
export const CHORD_HOLD_BREATHS = 2;

export interface UjjayiChord {
  name: string;
  /** MIDI pitch classes for the active lush voicing. */
  pitchClasses: readonly number[];
  rootPc: number;
  fifthPc: number;
  ninthPc: number;
  keyPc?: number;
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

export function chordToneMidis(chord: UjjayiChord, minMidi: number, maxMidi: number): number[] {
  const out: number[] = [];
  const lo = Math.ceil(minMidi);
  const hi = Math.floor(maxMidi);
  for (let midi = lo; midi <= hi; midi++) {
    const pc = ((midi % 12) + 12) % 12;
    if (chord.pitchClasses.includes(pc)) out.push(midi);
  }
  return out;
}

export function quantizeHzToChord(
  hz: number,
  chord: UjjayiChord,
  minHz: number,
  maxHz: number,
): number {
  const minMidi = hzToMidi(minHz);
  const maxMidi = hzToMidi(maxHz);
  const candidates = chordToneMidis(chord, minMidi, maxMidi);
  if (candidates.length === 0) return midiToHz(Math.round(hzToMidi(minHz)));
  const target = hzToMidi(Number.isFinite(hz) ? hz : minHz);
  let best = candidates[0];
  let bestDist = Math.abs(best - target);
  for (let i = 1; i < candidates.length; i++) {
    const dist = Math.abs(candidates[i] - target);
    if (dist < bestDist) {
      best = candidates[i];
      bestDist = dist;
    }
  }
  return midiToHz(best);
}

export function isChordToneHz(hz: number, chord: UjjayiChord, toleranceCents = 8): boolean {
  if (!Number.isFinite(hz) || hz <= 0) return false;
  const midi = hzToMidi(hz);
  const nearest = Math.round(midi);
  const cents = Math.abs(midi - nearest) * 100;
  if (cents > toleranceCents) return false;
  const pc = ((nearest % 12) + 12) % 12;
  return chord.pitchClasses.includes(pc);
}

export function chordRootHz(chord: UjjayiChord, octaveMidi: number): number {
  const base = octaveMidi - (((octaveMidi % 12) + 12) % 12) + chord.rootPc;
  const midi = base < octaveMidi - 6 ? base + 12 : base;
  return midiToHz(midi);
}

export function chordDegreeHz(chord: UjjayiChord, degreePc: number, nearMidi: number): number {
  const pc = ((degreePc % 12) + 12) % 12;
  let midi = nearMidi - (((nearMidi % 12) + 12) % 12) + pc;
  if (midi < nearMidi - 6) midi += 12;
  if (midi > nearMidi + 6) midi -= 12;
  return quantizeHzToChord(midiToHz(midi), chord, midiToHz(midi - 12), midiToHz(midi + 12));
}

export const LOW_CHOP_MIN_MIDI = 45;
export const LOW_CHOP_MAX_MIDI = 62;

export function lowVocalChopHz(chord: UjjayiChord, step: number): number {
  const midis = chordToneMidis(chord, LOW_CHOP_MIN_MIDI, LOW_CHOP_MAX_MIDI);
  if (midis.length === 0) return midiToHz(LOW_CHOP_MIN_MIDI);
  const idx = ((Math.floor(step) % midis.length) + midis.length) % midis.length;
  return midiToHz(midis[idx]);
}
