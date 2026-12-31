import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllZone2Sessions, getAllZone2Sessions, upsertZone2Session } from './store';
import type { Zone2Session } from './types';

function makeSession(sessionId: string, endedAt: number, durationSec: number): Zone2Session {
  return {
    sessionId,
    track: 'prescriptive_zone2',
    startedAt: endedAt - durationSec * 1000,
    endedAt,
    dateKey: '2026-12-31',
    durationSec,
    targetDurationSec: 1800,
    prescribedBoxIndex: 0,
    weekKey: '2026-12-28',
    z2LowBpm: 122,
    z2HighBpm: 135,
    startBpm: 120,
    avgBpm: 128,
    minBpm: 118,
    peakBpm: 134,
    endBpm: 126,
    timeBelowZoneSec: 40,
    timeInZoneSec: durationSec - 40,
    timeAboveZoneSec: 0,
    timeDropoutSec: 0,
    pctInZone: 0.97,
    firstHalfAvgBpm: 126,
    secondHalfAvgBpm: 130,
    hrDriftBpm: 4,
    hrAtStopBpm: 126,
    hrAfter60sBpm: null,
    hrr60DropBpm: null,
    avgBreathsPerMin: 15,
    breathConfidence: 'clear',
    micSource: 'earbud',
    contactQuality: 'good',
    rrAvailable: false,
    completedPrescription: durationSec >= 1800,
    manual: false,
  };
}

describe('Zone 2 session store', () => {
  beforeEach(async () => {
    await clearAllZone2Sessions();
  });

  it('upserts on sessionId so a second save replaces the same session', async () => {
    await upsertZone2Session(makeSession('same-id', 1000, 600));
    await upsertZone2Session(makeSession('same-id', 2000, 1800));
    const all = await getAllZone2Sessions();
    expect(all).toHaveLength(1);
    expect(all[0].sessionId).toBe('same-id');
    expect(all[0].durationSec).toBe(1800);
    expect(all[0].endedAt).toBe(2000);
  });

  it('keeps distinct sessionIds as separate sessions', async () => {
    await upsertZone2Session(makeSession('a', 1000, 1800));
    await upsertZone2Session(makeSession('b', 2000, 1800));
    const all = await getAllZone2Sessions();
    expect(all.map((s) => s.sessionId)).toEqual(['a', 'b']);
  });
});
