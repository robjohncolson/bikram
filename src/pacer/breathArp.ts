import {
  chordToneMidis,
  isChordToneHz,
  midiToHz,
  type UjjayiChord,
} from './harmony';

export const ARP_MIN_HZ = 700;
export const ARP_MAX_HZ = 3000;
export const ARP_FAST_BPM = 128;
export const ARP_INHALE_FILTER_START_HZ = 500;
export const ARP_INHALE_FILTER_END_HZ = 2400;
export const ARP_EXHALE_FILTER_START_HZ = 2400;
export const ARP_EXHALE_FILTER_END_HZ = 650;

export interface ArpNote {
  freqHz: number;
  pan: number;
  velocity: number;
  step: number;
}

export function arpNotesPerBeat(bpm: number, floating: boolean): 2 | 4 {
  if (floating) return 2;
  return bpm >= ARP_FAST_BPM ? 2 : 4;
}

export function arpChordTonesHz(chord: UjjayiChord): number[] {
  const midis = chordToneMidis(chord, 76, 96);
  const tones = midis
    .map((midi) => midiToHz(midi))
    .filter((hz) => hz >= ARP_MIN_HZ && hz <= ARP_MAX_HZ);
  if (tones.length > 0) return tones;
  return chord.pitchClasses.map((pc) => midiToHz(72 + pc)).filter((hz) => hz >= ARP_MIN_HZ);
}

export function arpFilterHz(
  phase: 'inhale' | 'exhale' | 'hold' | 'rest',
  phaseProgress: number,
): number {
  const t = Math.max(0, Math.min(1, phaseProgress));
  if (phase === 'exhale') {
    return ARP_EXHALE_FILTER_START_HZ + (ARP_EXHALE_FILTER_END_HZ - ARP_EXHALE_FILTER_START_HZ) * t;
  }
  return ARP_INHALE_FILTER_START_HZ + (ARP_INHALE_FILTER_END_HZ - ARP_INHALE_FILTER_START_HZ) * t;
}

export function arpDirection(phase: 'inhale' | 'exhale' | 'hold' | 'rest'): 1 | -1 {
  return phase === 'exhale' ? -1 : 1;
}

export function arpNoteAt(
  chord: UjjayiChord,
  step: number,
  phase: 'inhale' | 'exhale' | 'hold' | 'rest',
): ArpNote {
  const tones = arpChordTonesHz(chord);
  const dir = arpDirection(phase);
  const len = Math.max(1, tones.length);
  const raw = ((step % len) + len) % len;
  const idx = dir === 1 ? raw : len - 1 - raw;
  const freqHz = tones[idx] ?? tones[0];
  const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.78 : 0.62;
  return {
    freqHz,
    pan: Math.sin(step * 0.7) * 0.42,
    velocity: accent,
    step,
  };
}

export function arpNoteOnChord(note: ArpNote, chord: UjjayiChord): boolean {
  return isChordToneHz(note.freqHz, chord);
}
