import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HAT_SWING,
  drumHitsForBeat,
  exhaleStartBeat,
  turnaroundFillBeats,
} from './drumGroove';
import { SIGNATURE_SOUNDSCAPE_ID } from './ujjayiEngine';
import { WALK_BEATS_PER_BREATH, WALK_DEFAULT_BEATS, walkBeatRatioLabel, walkPhaseSec } from './walkPace';

describe('Outdoor Walk 6:6 default and beat alignment', () => {
  it('defaults Outdoor Walk pacing to 12 heartbeats / 6:6', () => {
    expect(WALK_DEFAULT_BEATS).toBe(12);
    expect(walkBeatRatioLabel(WALK_DEFAULT_BEATS)).toBe('6:6');
    expect(walkPhaseSec(12, 90, 4).phaseSec).toBeCloseTo(4, 2);
  });

  it('spaces lub-dub across successive heartbeats on 3:3 / 4:4 / 5:5 / 6:6', () => {
    for (const beats of WALK_BEATS_PER_BREATH) {
      expect(walkBeatRatioLabel(beats)).toBe(`${beats / 2}:${beats / 2}`);
      const inhaleLub = drumHitsForBeat(0, beats, 1, { stage: 2 });
      const inhaleDub = drumHitsForBeat(1, beats, 1, { stage: 2 });
      const exhaleStart = exhaleStartBeat(beats);
      const exhaleLub = drumHitsForBeat(exhaleStart, beats, 1, { stage: 2 });
      const exhaleDub = drumHitsForBeat(exhaleStart + 1, beats, 1, { stage: 2 });
      expect(inhaleLub.some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
      expect(inhaleLub.some((hit) => hit.kind === 'dub')).toBe(false);
      expect(inhaleDub.some((hit) => hit.kind === 'dub' && hit.offset === 0)).toBe(true);
      expect(exhaleLub.some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
      expect(exhaleDub.some((hit) => hit.kind === 'dub' && hit.offset === 0)).toBe(true);
      const [fillA, fillB] = turnaroundFillBeats(beats);
      expect(fillA).toBe(beats - 2);
      expect(fillB).toBe(beats - 1);
      const fill = drumHitsForBeat(fillA, beats, 1, { stage: 4, breathCycle: 1 });
      expect(fill.some((hit) => hit.kind === 'tom')).toBe(true);
    }

    const sixSixLub = drumHitsForBeat(0, 12, 1, { stage: 2 });
    const sixSixDub = drumHitsForBeat(1, 12, 1, { stage: 2 });
    const sixSixExhaleLub = drumHitsForBeat(6, 12, 1, { stage: 2 });
    const sixSixExhaleDub = drumHitsForBeat(7, 12, 1, { stage: 2 });
    expect(sixSixLub.some((hit) => hit.kind === 'kick')).toBe(true);
    expect(sixSixDub.some((hit) => hit.kind === 'dub')).toBe(true);
    expect(sixSixExhaleLub.some((hit) => hit.kind === 'kick')).toBe(true);
    expect(sixSixExhaleDub.some((hit) => hit.kind === 'dub')).toBe(true);
    expect(drumHitsForBeat(2, 12, 1, { stage: 2 }).some((hit) => hit.kind === 'kick' || hit.kind === 'dub')).toBe(
      false,
    );
  });
});

describe('signature drum pocket', () => {
  it('keeps the spaced lub-dub kick dead-on the grid and swings only off-beat hats', () => {
    expect(HAT_SWING).toBeGreaterThanOrEqual(0.56);
    expect(HAT_SWING).toBeLessThanOrEqual(0.58);

    for (const beats of WALK_BEATS_PER_BREATH) {
      const exhaleStart = exhaleStartBeat(beats);
      for (const beat of [0, 1, exhaleStart, exhaleStart + 1]) {
        const hits = drumHitsForBeat(beat, beats, 1, { stage: 2 });
        for (const hit of hits) {
          if (hit.kind === 'kick' || hit.kind === 'dub') {
            expect(hit.offset).toBe(0);
          }
        }
      }

      for (let beat = 0; beat < beats; beat++) {
        const hits = drumHitsForBeat(beat, beats, 1, { stage: 2 });
        expect(hits.some((hit) => hit.kind === 'hat' && hit.offset === HAT_SWING)).toBe(true);
        expect(hits.some((hit) => hit.kind === 'shaker' && hit.offset === HAT_SWING)).toBe(true);
        for (const hit of hits) {
          if (hit.offset > 0 && (hit.kind === 'hat' || hit.kind === 'shaker' || hit.kind === 'ghost' || hit.kind === 'rim')) {
            expect(hit.offset).toBeGreaterThanOrEqual(0.56);
            expect(hit.offset).toBeLessThanOrEqual(0.58);
          }
        }
      }
    }

    const stage1 = drumHitsForBeat(1, 12, 1, { stage: 1 });
    expect(stage1.some((hit) => hit.kind === 'hat' || hit.kind === 'shaker' || hit.kind === 'dub')).toBe(false);
    expect(drumHitsForBeat(0, 12, 1, { stage: 1 }).some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
  });

  it('logs the unified signature sound and ignores retired preset controls', () => {
    expect(SIGNATURE_SOUNDSCAPE_ID).toBe('lush-procedural');
    const nadi = readFileSync(new URL('../views/NadiShodhana.tsx', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../components/SensorsSheet.tsx', import.meta.url), 'utf8');
    expect(nadi).toContain('SIGNATURE_SOUNDSCAPE_ID');
    expect(settings).toContain('Drum Beat');
    expect(settings).toContain('Star Orchestra');
    expect(settings).toContain('Breath Tones');
    expect(nadi).not.toContain('Auto-Rotate');
    expect(nadi).not.toContain('Baritone Hum');
    expect(nadi).not.toContain('Vocals / Arp');
    expect(nadi).not.toContain('soundscapePref');
    expect(nadi).not.toContain('>Swap<');
    expect(settings).not.toContain('Swap in/out');
    expect(settings).not.toContain('Reconnect Powerbeats');
  });
});
