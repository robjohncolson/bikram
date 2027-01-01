import { beforeEach, describe, expect, it } from 'vitest';
import {
  CHORD_HOLD_BREATHS,
  isChordToneHz,
  quantizeHzToChord,
} from './harmony';
import { chordForBreath, resetChordWalkForTests } from './chordEngine';
import {
  MAX_MELODIC_VOICES,
  STAR_PLUCK_MAX_HZ,
  STAR_PLUCK_MIN_HZ,
  arrangementTier,
  assertPluckOnChord,
  createVoicePool,
  starPluckFor,
} from './ujjayiOrchestra';
import type { StarVoiceInput } from './starOrchestra';

function star(i: number): StarVoiceInput {
  return {
    key: `star-${i}`,
    nx: (i % 10) / 10,
    ny: ((i * 3) % 10) / 10,
    x: i * 7,
    y: i * 5,
    order: i,
    nurtured: (i % 5) / 5,
  };
}

beforeEach(() => {
  resetChordWalkForTests();
});

describe('Ujjayi harmony', () => {
  it('holds each procedural chord for two breath cycles', () => {
    expect(chordForBreath(0).name).toBe('Cmaj9');
    expect(chordForBreath(CHORD_HOLD_BREATHS - 1).name).toBe('Cmaj9');
    expect(chordForBreath(CHORD_HOLD_BREATHS).name).not.toBe('Cmaj9');
    expect(chordForBreath(CHORD_HOLD_BREATHS).name).toBe(chordForBreath(CHORD_HOLD_BREATHS + 1).name);
  });

  it('quantizes every candidate onto a chord tone of the active chord', () => {
    for (let breath = 0; breath < 16; breath++) {
      const chord = chordForBreath(breath);
      for (const hz of [220, 311, 440, 523, 880, 1318]) {
        const tuned = quantizeHzToChord(hz, chord, 200, 1600);
        expect(isChordToneHz(tuned, chord)).toBe(true);
      }
    }
  });
});

describe('Ujjayi star orchestra constraints', () => {
  it('keeps 200+ star spawns on chord tones inside the pluck band and under the voice cap', () => {
    const pool = createVoicePool();
    let peak = 0;
    for (let i = 0; i < 220; i++) {
      const breath = Math.floor(i / 2);
      const pluck = starPluckFor(star(i), breath, arrangementTier(Math.floor(i / 4) + 1));
      expect(pluck.freqHz).toBeGreaterThanOrEqual(STAR_PLUCK_MIN_HZ - 0.01);
      expect(pluck.freqHz).toBeLessThanOrEqual(STAR_PLUCK_MAX_HZ + 0.01);
      expect(assertPluckOnChord(pluck, breath)).toBe(true);
      expect(pluck.decaySec).toBeGreaterThanOrEqual(0.25);
      expect(pluck.decaySec).toBeLessThanOrEqual(0.5);
      pool.spawn({ id: pluck.key, freqHz: pluck.freqHz, spawnedAt: i });
      peak = Math.max(peak, pool.active().length);
      expect(pool.active().length).toBeLessThanOrEqual(MAX_MELODIC_VOICES);
    }
    expect(peak).toBe(MAX_MELODIC_VOICES);
    expect(pool.active()).toHaveLength(MAX_MELODIC_VOICES);
    expect(pool.active()[0]?.id).toBe('star-214');
  });
});
