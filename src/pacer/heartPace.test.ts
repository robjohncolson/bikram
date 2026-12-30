import { describe, expect, it } from 'vitest';
import {
  HEART_PACE_MAX_PHASE_SEC,
  HEART_PACE_MIN_PHASE_SEC,
  HEART_PACE_STALE_MS,
  createHeartPaceTracker,
} from './heartPace';

describe('createHeartPaceTracker', () => {
  it('returns fallback when empty or stale', () => {
    const t = createHeartPaceTracker();
    expect(t.phaseSec(6, 6, 1000)).toEqual({
      phaseSec: 6,
      live: false,
      avgBpm: null,
      beatCount: 0,
    });

    t.pushPacket({ bpm: 90, receivedAt: 1000 });
    expect(t.phaseSec(6, 6, 1000 + HEART_PACE_STALE_MS + 1)).toEqual({
      phaseSec: 6,
      live: false,
      avgBpm: null,
      beatCount: 0,
    });
  });

  it('averages the last 3 beat periods from BPM packets', () => {
    const t = createHeartPaceTracker();
    t.pushPacket({ bpm: 60, receivedAt: 1000 }); // discarded after 3 more
    t.pushPacket({ bpm: 60, receivedAt: 2000 }); // 1.0s
    t.pushPacket({ bpm: 120, receivedAt: 3000 }); // 0.5s
    t.pushPacket({ bpm: 80, receivedAt: 4000 }); // 0.75s

    const avg = (1.0 + 0.5 + 0.75) / 3; // 0.75s
    expect(t.avgBeatSec(4500)).toBeCloseTo(avg, 5);
    const est = t.phaseSec(6, 6, 4500);
    expect(est.live).toBe(true);
    expect(est.beatCount).toBe(3);
    expect(est.phaseSec).toBeCloseTo(4.5, 2);
    expect(est.avgBpm).toBe(80);
  });

  it('prefers RR intervals when present and clamps extremes', () => {
    const t = createHeartPaceTracker();
    t.pushPacket({ bpm: 150, rrMs: [400, 420, 440], receivedAt: 1000 });
    expect(t.avgBeatSec(1100)).toBeCloseTo(0.42, 5);
    expect(t.phaseSec(6, 6, 1100).phaseSec).toBe(HEART_PACE_MIN_PHASE_SEC);

    t.pushPacket({ bpm: 40, rrMs: [1500, 1500, 1500], receivedAt: 2000 });
    expect(t.phaseSec(8, 6, 2100).phaseSec).toBe(HEART_PACE_MAX_PHASE_SEC);
  });

  it('ignores out-of-range packets and resets cleanly', () => {
    const t = createHeartPaceTracker();
    t.pushPacket({ bpm: 20, receivedAt: 1000 });
    t.pushPacket({ bpm: 260, receivedAt: 1500 });
    expect(t.avgBeatSec(1600)).toBeNull();

    t.pushPacket({ bpm: 100, receivedAt: 2000 });
    expect(t.avgBeatSec(2100)).toBeCloseTo(0.6, 5);
    t.reset();
    expect(t.avgBeatSec(2100)).toBeNull();
  });
});
