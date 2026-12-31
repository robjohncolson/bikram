import { describe, expect, it } from 'vitest';
import {
  buildWeekBoxes,
  sensorSessionQualifies,
  weekIsComplete,
  weekKeyFor,
} from './prescription';
import type { Zone2Session } from './types';

function session(partial: Partial<Zone2Session> & Pick<Zone2Session, 'sessionId' | 'endedAt'>): Zone2Session {
  return {
    track: 'prescriptive_zone2',
    startedAt: partial.endedAt - 1_800_000,
    dateKey: '2026-12-30',
    durationSec: 1800,
    targetDurationSec: 1800,
    prescribedBoxIndex: 0,
    weekKey: '2026-12-28',
    z2LowBpm: 122,
    z2HighBpm: 135,
    startBpm: 120,
    avgBpm: 128,
    minBpm: 118,
    peakBpm: 136,
    endBpm: 126,
    timeBelowZoneSec: 60,
    timeInZoneSec: 1680,
    timeAboveZoneSec: 60,
    timeDropoutSec: 0,
    pctInZone: 0.93,
    firstHalfAvgBpm: 126,
    secondHalfAvgBpm: 130,
    hrDriftBpm: 4,
    hrAtStopBpm: 126,
    hrAfter60sBpm: 110,
    hrr60DropBpm: 16,
    avgBreathsPerMin: 16,
    breathConfidence: 'clear',
    micSource: 'earbud',
    contactQuality: 'good',
    rrAvailable: false,
    completedPrescription: true,
    manual: false,
    ...partial,
  };
}

describe('weekly Zone 2 prescription', () => {
  it('keys the week to the local Monday', () => {
    // Thursday 2026-12-31 local noon
    const thursday = new Date(2026, 11, 31, 12, 0, 0).getTime();
    expect(weekKeyFor(thursday)).toBe('2026-12-28');
    const sunday = new Date(2027, 0, 3, 12, 0, 0).getTime();
    expect(weekKeyFor(sunday)).toBe('2026-12-28');
    const nextMonday = new Date(2027, 0, 4, 12, 0, 0).getTime();
    expect(weekKeyFor(nextMonday)).toBe('2027-01-04');
  });

  it('starts every box red and turns boxes green as qualifying sessions land', () => {
    const empty = buildWeekBoxes([], '2026-12-28', 4);
    expect(empty).toHaveLength(4);
    expect(empty.every((box) => !box.done)).toBe(true);
    expect(weekIsComplete(empty)).toBe(false);

    const one = buildWeekBoxes(
      [session({ sessionId: 'a', endedAt: 1 })],
      '2026-12-28',
      4,
    );
    expect(one[0].done).toBe(true);
    expect(one[0].manual).toBe(false);
    expect(one.slice(1).every((box) => !box.done)).toBe(true);
    expect(weekIsComplete(one)).toBe(false);

    const all = buildWeekBoxes(
      [1, 2, 3, 4].map((n) => session({ sessionId: `s${n}`, endedAt: n })),
      '2026-12-28',
      4,
    );
    expect(all.every((box) => box.done)).toBe(true);
    expect(weekIsComplete(all)).toBe(true);
  });

  it('does not auto-check a short or low-zone session, and keeps manual checks labeled', () => {
    expect(
      sensorSessionQualifies({
        manual: false,
        durationSec: 1200,
        targetDurationSec: 1800,
        pctInZone: 0.95,
      }),
    ).toBe(false);
    expect(
      sensorSessionQualifies({
        manual: false,
        durationSec: 1800,
        targetDurationSec: 1800,
        pctInZone: 0.79,
      }),
    ).toBe(false);

    const boxes = buildWeekBoxes(
      [
        session({
          sessionId: 'short',
          endedAt: 1,
          durationSec: 600,
          completedPrescription: false,
        }),
        session({
          sessionId: 'manual-2026-12-28-0',
          endedAt: 2,
          manual: true,
          completedPrescription: true,
          durationSec: 0,
          pctInZone: 0,
        }),
      ],
      '2026-12-28',
      4,
    );
    expect(boxes[0].done).toBe(true);
    expect(boxes[0].manual).toBe(true);
    expect(boxes[1].done).toBe(false);
  });
});
