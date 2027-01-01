import { describe, expect, it } from 'vitest';
import {
  DRUM_MIC_GATE_MS,
  drumHitsForBeat,
  kickPassesBreathOnsetFloor,
  smoothDrumBpm,
} from './drumGroove';
import { WALK_DEFAULT_BEATS, walkBeatRatioLabel, walkPhaseSec } from './walkPace';

describe('heartbeat-locked walking breath', () => {
  it('defaults Outdoor Walk pacing to 6:6 and still supports the compact stepper', () => {
    expect(WALK_DEFAULT_BEATS).toBe(12);
    const paced = walkPhaseSec(WALK_DEFAULT_BEATS, 90, 4);
    expect(paced.live).toBe(true);
    expect(paced.phaseSec).toBeCloseTo(4, 2);
    expect(walkBeatRatioLabel(6)).toBe('3:3');
    expect(walkBeatRatioLabel(8)).toBe('4:4');
    expect(walkBeatRatioLabel(10)).toBe('5:5');
    expect(walkBeatRatioLabel(12)).toBe('6:6');
    expect(walkPhaseSec(6, 120, 3).phaseSec).toBeCloseTo(1.5, 2);
  });

  it('paces 8, 10, and 12 beat breaths from the same live heart rate', () => {
    expect(walkPhaseSec(8, 120, 4).phaseSec).toBeCloseTo(2, 2);
    expect(walkPhaseSec(10, 100, 5).phaseSec).toBeCloseTo(3, 2);
    expect(walkPhaseSec(12, 90, 6).phaseSec).toBeCloseTo(4, 2);
  });

  it('falls back without inventing a live heart rate', () => {
    const paced = walkPhaseSec(6, null, 3);
    expect(paced.live).toBe(false);
    expect(paced.phaseSec).toBe(3);
  });
});

describe('drum scheduler tempo smoothing', () => {
  it('absorbs a 2 bpm optical wobble instead of jumping the beat clock', () => {
    let bpm = smoothDrumBpm(null, 100);
    bpm = smoothDrumBpm(bpm, 102);
    expect(bpm).toBeGreaterThan(100);
    expect(bpm).toBeLessThan(100.5);
    bpm = smoothDrumBpm(bpm, 98);
    expect(Math.abs(bpm - 100)).toBeLessThan(1);
  });

  it('phrases kick on the inhale start and a lift on the exhale start for 6/8/10/12', () => {
    for (const beats of [6, 8, 10, 12] as const) {
      const inhale = drumHitsForBeat(0, beats, 1);
      const exhale = drumHitsForBeat(beats / 2, beats, 1);
      expect(inhale.some((hit) => hit.kind === 'kick')).toBe(true);
      expect(exhale.some((hit) => hit.kind === 'ghost')).toBe(true);
      expect(drumHitsForBeat(1, beats, 1).some((hit) => hit.kind === 'kick')).toBe(false);
      expect(drumHitsForBeat(1, beats, 1, { stage: 2 }).some((hit) => hit.kind === 'dub')).toBe(true);
      expect(drumHitsForBeat(1, beats, 1).some((hit) => hit.kind === 'shaker')).toBe(false);
      expect(drumHitsForBeat(1, beats, 1, { stage: 2 }).some((hit) => hit.kind === 'shaker')).toBe(true);
    }
  });

  it('keeps the kick under the breath-onset floor and gates drum transients', () => {
    expect(kickPassesBreathOnsetFloor()).toBe(true);
    expect(DRUM_MIC_GATE_MS).toBeGreaterThanOrEqual(80);
  });
});
