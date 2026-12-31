/**
 * Shared Ujjayi harmony. One progression, strict chord-tone quantization.
 * Star, bass, pad, and breath tones all read the active chord from here.
 */

export const UJJAYI_PROGRESSION = ['Cmaj9', 'Am9', 'Fmaj9', 'G69'] as const;
export type UjjayiChordName = (typeof UJJAYI_PROGRESSION)[number];

/** Breath cycles each chord holds before the progression advances. */
export const CHORD_HOLD_BREATHS = 2;

export interface UjjayiChord {
  name: UjjayiChordName;
  /** MIDI pitch classes for 1, 3, 5, 7, 9 (or 6/9 color on G). */
  pitchClasses: readonly number[];
  rootPc: number;
  fifthPc: number;
  ninthPc: number;
}

const CHORDS: Record<UjjayiChordName, UjjayiChord> = {
  Cmaj9: { name: 'Cmaj9', pitchClasses: [0, 4, 7, 11, 2], rootPc: 0, fifthPc: 7, ninthPc: 2 },
  Am9: { name: 'Am9', pitchClasses: [9, 0, 4, 7, 11], rootPc: 9, fifthPc: 4, ninthPc: 11 },
  Fmaj9: { name: 'Fmaj9', pitchClasses: [5, 9, 0, 4, 7], rootPc: 5, fifthPc: 0, ninthPc: 7 },
  G69: { name: 'G69', pitchClasses: [7, 11, 2, 4, 9], rootPc: 7, fifthPc: 2, ninthPc: 9 },
};

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

export function chordForBreath(breathIndex: number): UjjayiChord {
  const safe = Number.isFinite(breathIndex) ? Math.max(0, Math.floor(breathIndex)) : 0;
  const slot = Math.floor(safe / CHORD_HOLD_BREATHS) % UJJAYI_PROGRESSION.length;
  return CHORDS[UJJAYI_PROGRESSION[slot]];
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
