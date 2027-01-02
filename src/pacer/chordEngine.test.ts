import { beforeEach, describe, expect, it } from 'vitest';
import { CHORD_HOLD_BREATHS } from './harmony';
import {
  KEY_TRAVEL_MAX_BREATHS,
  KEY_TRAVEL_MIN_BREATHS,
  PAD_VOICE_MAX_HZ,
  PAD_VOICE_MIN_HZ,
  chordForBreath,
  chordWalkSnapshot,
  keyTravelBreathsForSlot,
  makeLushChord,
  padVoicesForBreath,
  resetChordWalkForTests,
  voiceLeadDistance,
} from './chordEngine';
import { hzToMidi, midiToHz } from './harmony';

const LUSH_NAME = /^(C|Db|D|Eb|E|F|Gb|G|Ab|A|Bb|B)(maj9|m9|add9|69|m11)$/;

const QUALITY_INTERVALS: Record<string, readonly number[]> = {
  maj9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  add9: [0, 4, 7, 2],
  '69': [0, 4, 7, 9, 2],
  m11: [0, 3, 5, 7, 10, 2],
};

function pc(n: number): number {
  return ((n % 12) + 12) % 12;
}

function qualityOf(name: string): string {
  return name.replace(/^(C|Db|D|Eb|E|F|Gb|G|Ab|A|Bb|B)/, '');
}

beforeEach(() => {
  resetChordWalkForTests();
});

describe('procedural Ujjayi chord engine', () => {
  it('opens on Cmaj9 and voices only lush diatonic qualities', () => {
    expect(chordForBreath(0).name).toBe('Cmaj9');
    expect(chordForBreath(CHORD_HOLD_BREATHS - 1).name).toBe('Cmaj9');

    const walk = chordWalkSnapshot(40);
    expect(walk.length).toBe(40);
    for (const chord of walk) {
      expect(chord.name).toMatch(LUSH_NAME);
      const quality = qualityOf(chord.name);
      const expected = QUALITY_INTERVALS[quality].map((iv) => pc(chord.rootPc + iv)).sort((a, b) => a - b);
      expect([...chord.pitchClasses].sort((a, b) => a - b)).toEqual(expected);
      expect(chord.fifthPc).toBe(pc(chord.rootPc + 7));
      expect(chord.ninthPc).toBe(pc(chord.rootPc + 2));
    }
  });

  it('keeps anti-loop variety across 50+ chord transitions', () => {
    const slots = 56;
    const walk = chordWalkSnapshot(slots);
    expect(walk.length - 1).toBeGreaterThanOrEqual(50);

    const names = walk.map((chord) => chord.name);
    for (let i = 1; i < names.length; i++) {
      expect(names[i]).not.toBe(names[i - 1]);
    }
    expect(new Set(names).size).toBeGreaterThanOrEqual(10);

    const grams = new Map<string, number>();
    for (let i = 0; i + 3 < names.length; i++) {
      const gram = names.slice(i, i + 4).join('>');
      grams.set(gram, (grams.get(gram) ?? 0) + 1);
    }
    const hottest = Math.max(...grams.values());
    expect(hottest).toBeLessThanOrEqual(3);
  });

  it('travels to a neighboring key through a shared pivot or chromatic mediant', () => {
    for (let slot = 0; slot < 8; slot++) {
      const breaths = keyTravelBreathsForSlot(slot);
      expect(breaths).toBeGreaterThanOrEqual(KEY_TRAVEL_MIN_BREATHS);
      expect(breaths).toBeLessThanOrEqual(KEY_TRAVEL_MAX_BREATHS);
    }

    const walk = chordWalkSnapshot(48);
    const keys = walk.map((chord) => chord.keyPc ?? 0);
    expect(new Set(keys).size).toBeGreaterThan(1);

    let travels = 0;
    for (let i = 1; i < walk.length; i++) {
      const prev = walk[i - 1];
      const next = walk[i];
      if ((prev.keyPc ?? 0) === (next.keyPc ?? 0)) continue;
      travels += 1;
      const shared = prev.pitchClasses.filter((tone) => next.pitchClasses.includes(tone));
      const keyStep = Math.min(pc((next.keyPc ?? 0) - (prev.keyPc ?? 0)), pc((prev.keyPc ?? 0) - (next.keyPc ?? 0)));
      expect(shared.length).toBeGreaterThan(0);
      expect([1, 2, 3, 4, 5, 7]).toContain(keyStep);
    }
    expect(travels).toBeGreaterThan(0);

    const c = makeLushChord(0, 'maj9', 0);
    const ab = makeLushChord(8, 'maj9', 8);
    expect(c.pitchClasses.includes(0) && ab.pitchClasses.includes(0)).toBe(true);
  });

  it('keeps pad voices on chord tones inside 130–440 Hz', () => {
    const first = padVoicesForBreath(0);
    expect(first.length).toBeGreaterThanOrEqual(4);
    for (const hz of first) {
      expect(hz).toBeGreaterThanOrEqual(PAD_VOICE_MIN_HZ - 0.05);
      expect(hz).toBeLessThanOrEqual(PAD_VOICE_MAX_HZ + 0.05);
    }

    const walk = chordWalkSnapshot(24);
    for (let slot = 1; slot < walk.length; slot++) {
      const next = padVoicesForBreath(slot * CHORD_HOLD_BREATHS);
      for (const hz of next) {
        expect(hz).toBeGreaterThanOrEqual(PAD_VOICE_MIN_HZ - 0.05);
        expect(hz).toBeLessThanOrEqual(PAD_VOICE_MAX_HZ + 0.05);
        const midi = Math.round(hzToMidi(hz));
        expect(walk[slot].pitchClasses).toContain(pc(midi));
      }
    }
  });

  it('steps the soprano through 40+ chord changes while inner voices stay close', () => {
    const slots = 48;
    const walk = chordWalkSnapshot(slots);
    expect(walk.length - 1).toBeGreaterThanOrEqual(40);

    const tops: number[] = [];
    let repeats = 0;
    let singable = 0;
    let rises = 0;
    let falls = 0;
    let innerTotal = 0;

    for (let slot = 0; slot < walk.length; slot++) {
      const voices = padVoicesForBreath(slot * CHORD_HOLD_BREATHS)
        .map((hz) => Math.round(hzToMidi(hz)))
        .sort((a, b) => a - b);
      expect(voices.length).toBeGreaterThanOrEqual(4);
      for (const midi of voices) {
        expect(walk[slot].pitchClasses).toContain(pc(midi));
        expect(midiToHz(midi)).toBeGreaterThanOrEqual(PAD_VOICE_MIN_HZ - 0.05);
        expect(midiToHz(midi)).toBeLessThanOrEqual(PAD_VOICE_MAX_HZ + 0.05);
      }
      const top = voices[voices.length - 1];
      expect(top).toBeGreaterThanOrEqual(62);
      expect(top).toBeLessThanOrEqual(69);
      tops.push(top);

      if (slot === 0) continue;
      const prev = padVoicesForBreath((slot - 1) * CHORD_HOLD_BREATHS)
        .map((hz) => Math.round(hzToMidi(hz)))
        .sort((a, b) => a - b);
      const step = Math.abs(top - prev[prev.length - 1]);
      if (step === 0) repeats += 1;
      if (step >= 1 && step <= 5) singable += 1;
      if (top > prev[prev.length - 1]) rises += 1;
      if (top < prev[prev.length - 1]) falls += 1;
      innerTotal += voiceLeadDistance(
        prev.slice(0, -1).map((midi) => midiToHz(midi)),
        voices.slice(0, -1).map((midi) => midiToHz(midi)),
      );
      expect(step).toBeLessThanOrEqual(7);
    }

    const transitions = walk.length - 1;
    expect(repeats / transitions).toBeLessThan(0.22);
    expect(singable / transitions).toBeGreaterThan(0.7);
    expect(rises).toBeGreaterThan(6);
    expect(falls).toBeGreaterThan(6);
    expect(innerTotal / transitions).toBeLessThan(14);

    let directionChanges = 0;
    for (let i = 2; i < tops.length; i++) {
      const prevDir = Math.sign(tops[i - 1] - tops[i - 2]);
      const dir = Math.sign(tops[i] - tops[i - 1]);
      if (prevDir !== 0 && dir !== 0 && prevDir !== dir) directionChanges += 1;
    }
    expect(directionChanges).toBeGreaterThanOrEqual(4);
  });
});
