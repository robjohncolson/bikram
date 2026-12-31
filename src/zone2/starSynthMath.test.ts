import { describe, expect, it } from 'vitest';
import {
  STAR_SYNTH_MAX_SLOTS,
  activeStarSlots,
  beatMsFromBpm,
  clampSynthBpm,
  notesForBeat,
  synthMixFor,
} from './starSynthMath';

describe('Star Synth beat scheduler math', () => {
  it('clamps the heartbeat clock to 40–180 bpm', () => {
    expect(clampSynthBpm(20)).toBe(40);
    expect(clampSynthBpm(200)).toBe(180);
    expect(beatMsFromBpm(120)).toBe(500);
    expect(beatMsFromBpm(30)).toBe(1500);
  });

  it('caps active melodic slots and keeps early stars on a spacious stride', () => {
    expect(activeStarSlots(0)).toBe(0);
    expect(activeStarSlots(3)).toBe(3);
    expect(activeStarSlots(40)).toBe(STAR_SYNTH_MAX_SLOTS);
    const sparse = notesForBeat(0, 2, false);
    expect(sparse.map((note) => note.slot)).toEqual([0]);
    expect(notesForBeat(1, 2, false).map((note) => note.slot)).toEqual([1]);
    expect(notesForBeat(2, 2, false)).toEqual([]);
    const shimmer = notesForBeat(0, 2, true);
    expect(shimmer.some((note) => note.shimmer)).toBe(true);
  });

  it('silences the synth during dropout and fades it when lock is lost', () => {
    expect(synthMixFor('hr-breath', false, false)).toBe('locked');
    expect(synthMixFor('none', false, false)).toBe('drift');
    expect(synthMixFor('hr', true, false)).toBe('dropout');
    expect(synthMixFor('hr', false, true)).toBe('silent');
  });
});
