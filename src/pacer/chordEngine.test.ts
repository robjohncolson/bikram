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
  voiceLeadPad,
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

  it('chooses the pad voicing with minimum semitone movement inside 130–440 Hz', () => {
    const first = padVoicesForBreath(0);
    expect(first.length).toBeGreaterThanOrEqual(4);
    for (const hz of first) {
      expect(hz).toBeGreaterThanOrEqual(PAD_VOICE_MIN_HZ - 0.05);
      expect(hz).toBeLessThanOrEqual(PAD_VOICE_MAX_HZ + 0.05);
    }

    const walk = chordWalkSnapshot(24);
    for (let slot = 1; slot < walk.length; slot++) {
      const prev = padVoicesForBreath((slot - 1) * CHORD_HOLD_BREATHS);
      const next = padVoicesForBreath(slot * CHORD_HOLD_BREATHS);
      const chosen = voiceLeadDistance(prev, next);
      expect(chosen).toBe(voiceLeadDistance(prev, voiceLeadPad(prev, walk[slot])));

      const naive = walk[slot].pitchClasses.slice(0, prev.length).map((tone, i) => {
        const target = hzToMidi(prev[Math.min(i, prev.length - 1)]) + 7;
        let best = midiToHz(Math.round(hzToMidi(PAD_VOICE_MIN_HZ)));
        let bestDist = Infinity;
        for (let midi = Math.ceil(hzToMidi(PAD_VOICE_MIN_HZ)); midi <= Math.floor(hzToMidi(PAD_VOICE_MAX_HZ)); midi++) {
          if (pc(midi) !== pc(tone)) continue;
          const dist = Math.abs(midi - target);
          if (dist < bestDist) {
            best = midiToHz(midi);
            bestDist = dist;
          }
        }
        return best;
      });
      expect(chosen).toBeLessThanOrEqual(voiceLeadDistance(prev, naive) + 1e-6);

      for (const hz of next) {
        expect(hz).toBeGreaterThanOrEqual(PAD_VOICE_MIN_HZ - 0.05);
        expect(hz).toBeLessThanOrEqual(PAD_VOICE_MAX_HZ + 0.05);
      }
      expect(chosen).toBeLessThan(28);
    }
  });
});
