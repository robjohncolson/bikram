import { describe, expect, it } from 'vitest';
import {
  ZONE2_CUE_COOLDOWN_MS,
  ZONE2_PERSIST_MS,
  classifyZone,
  createZone2Engine,
  pctInZone,
} from './zone';
import { hrMaxZoneBounds, karvonenZoneBounds } from './estimate';

function runSteady(
  engine: ReturnType<typeof createZone2Engine>,
  fromMs: number,
  toMs: number,
  bpm: number,
  stepMs = 1000,
): void {
  for (let t = fromMs; t <= toMs; t += stepMs) {
    engine.onHeartRate(t, bpm, { contactDetected: true });
    engine.onTick(t);
  }
}

describe('Zone 2 classification', () => {
  it('uses exact bounds for below, in, and above', () => {
    expect(classifyZone(121, 122, 135)).toBe('below');
    expect(classifyZone(122, 122, 135)).toBe('in');
    expect(classifyZone(135, 122, 135)).toBe('in');
    expect(classifyZone(136, 122, 135)).toBe('above');
  });

  it('computes percent in zone from accounted seconds only', () => {
    expect(pctInZone(80, 10, 10)).toBeCloseTo(0.8);
    expect(pctInZone(0, 0, 0)).toBe(0);
  });

  it('suggests Karvonen 60–70% HRR and 65–75% HRmax bounds', () => {
    expect(karvonenZoneBounds(60, 180)).toEqual({ low: 132, high: 144 });
    expect(hrMaxZoneBounds(180)).toEqual({ low: 117, high: 135 });
  });
});

describe('Zone 2 engine timers and hysteresis', () => {
  it('counts exact in-zone seconds and reports full percent in zone', () => {
    const engine = createZone2Engine({ z2LowBpm: 122, z2HighBpm: 135, targetDurationSec: 30 });
    engine.start(0);
    runSteady(engine, 0, 10_000, 128);
    const snap = engine.snapshot();
    expect(snap.band).toBe('in');
    expect(snap.timeInZoneSec).toBeGreaterThan(9);
    expect(snap.pctInZone).toBeGreaterThan(0.99);
    expect(snap.timeAboveZoneSec).toBe(0);
  });

  it('does not fire an out-of-zone cue for a 1 bpm excursion inside the hysteresis buffer', () => {
    const engine = createZone2Engine({ z2LowBpm: 122, z2HighBpm: 135, targetDurationSec: 1800 });
    engine.start(0);
    engine.onHeartRate(0, 128, { contactDetected: true });
    const cues: string[] = [];
    for (let t = 1000; t <= 12_000; t += 1000) {
      const cue = engine.onHeartRate(t, 136, { contactDetected: true });
      if (cue) cues.push(cue);
    }
    expect(engine.snapshot().band).toBe('above');
    expect(cues).toEqual([]);
  });

  it('fires an above-zone cue only after the persistence window, then respects cooldown', () => {
    const engine = createZone2Engine({ z2LowBpm: 122, z2HighBpm: 135, targetDurationSec: 1800 });
    engine.start(0);
    engine.onHeartRate(0, 128, { contactDetected: true });
    const cues: Array<{ t: number; cue: string }> = [];
    for (let t = 1000; t <= 1000 + ZONE2_PERSIST_MS + ZONE2_CUE_COOLDOWN_MS; t += 1000) {
      const cue = engine.onHeartRate(t, 140, { contactDetected: true });
      if (cue) cues.push({ t, cue });
    }
    expect(cues[0]?.cue).toBe('above');
    expect(cues[0]?.t).toBeGreaterThanOrEqual(1000 + ZONE2_PERSIST_MS);
    expect(cues.filter((c) => c.cue === 'above')).toHaveLength(2);
    expect(cues[1].t - cues[0].t).toBeGreaterThanOrEqual(ZONE2_CUE_COOLDOWN_MS);
  });

  it('freezes zone accounting during optical dropout longer than 5 seconds', () => {
    const engine = createZone2Engine({ z2LowBpm: 122, z2HighBpm: 135, targetDurationSec: 1800 });
    engine.start(0);
    runSteady(engine, 0, 10_000, 128);
    const before = engine.snapshot();
    for (let t = 11_000; t <= 20_000; t += 1000) engine.onTick(t);
    const after = engine.snapshot();
    expect(after.dropout).toBe(true);
    expect(after.contact).toBe('degraded');
    expect(after.timeInZoneSec).toBeGreaterThan(before.timeInZoneSec);
    expect(after.timeAboveZoneSec).toBe(0);
    expect(after.timeBelowZoneSec).toBe(0);
    expect(after.timeDropoutSec).toBeGreaterThan(4);
    expect(after.pctInZone).toBeGreaterThan(0.99);
    expect(after.elapsedSec).toBeGreaterThan(19);
  });

  it('emits a completion cue when the target duration is reached', () => {
    const engine = createZone2Engine({ z2LowBpm: 122, z2HighBpm: 135, targetDurationSec: 5 });
    engine.start(0);
    const cues: string[] = [];
    for (let t = 0; t <= 6000; t += 1000) {
      const cue = engine.onHeartRate(t, 128, { contactDetected: true });
      if (cue) cues.push(cue);
    }
    expect(cues).toContain('done');
  });
});
