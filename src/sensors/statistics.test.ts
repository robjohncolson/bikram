import { describe, expect, it } from 'vitest';
import type { CardHit } from '../storage';
import {
  analyzeSessionSettling,
  buildScatterPair,
  compareRecentVsEarlier,
  computeLinearRegression,
  computeMetricDistributions,
  normalCdf,
  studentTCdf,
  studentTCritical95,
  studentTTwoSidedP,
  welchTTest,
} from './statistics';

function makeHit(
  id: string,
  completedAt: number,
  extra: Partial<CardHit> = {},
): CardHit {
  return {
    id,
    runId: id,
    dateKey: '2026-12-30',
    startedAt: completedAt - 120_000,
    completedAt,
    durationSec: 120,
    poseId: 'nadi-shodhana',
    poseOrder: 0,
    sets: 1,
    pace: 6,
    mode: 'card',
    segments: [],
    ...extra,
  };
}

describe('statistics engine', () => {
  it('computes accurate normal and Student t CDF/critical values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 5);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);

    expect(studentTCdf(0, 10)).toBeCloseTo(0.5, 5);
    expect(studentTTwoSidedP(0, 10)).toBeCloseTo(1, 5);
    expect(studentTCritical95(1000)).toBeCloseTo(1.96, 2);
    expect(studentTCritical95(10)).toBeCloseTo(2.228, 2);
  });

  it('runs Welch t-test and detects settling vs steady pulse', () => {
    const sig = welchTTest([80, 81, 79, 82, 80, 81], [72, 71, 73, 72, 70, 72])!;
    expect(sig.diff).toBeLessThan(-7);
    expect(sig.pTwoSided).toBeLessThan(0.001);
    expect(sig.ciLow).toBeLessThan(sig.diff);
    expect(sig.ciHigh).toBeGreaterThan(sig.diff);

    const settling = analyzeSessionSettling([
      { tSec: 0, bpm: 84 },
      { tSec: 5, bpm: 82 },
      { tSec: 10, bpm: 83 },
      { tSec: 15, bpm: 81 },
      { tSec: 20, bpm: 75 },
      { tSec: 25, bpm: 74 },
      { tSec: 30, bpm: 73 },
      { tSec: 35, bpm: 72 },
    ])!;
    expect(settling.verdict).toBe('convincing-settling');
    expect(settling.pTwoSided).toBeLessThan(0.01);
    expect(settling.sentence).toContain('Convincing evidence');

    const flat = analyzeSessionSettling([
      { tSec: 0, bpm: 78 },
      { tSec: 5, bpm: 80 },
      { tSec: 10, bpm: 77 },
      { tSec: 15, bpm: 79 },
      { tSec: 20, bpm: 78 },
      { tSec: 25, bpm: 79 },
      { tSec: 30, bpm: 78 },
      { tSec: 35, bpm: 79 },
    ])!;
    expect(flat.verdict).toBe('steady');
    expect(flat.pTwoSided).toBeGreaterThan(0.2);
  });

  it('computes exact linear regression and scatter pairs', () => {
    const pos = computeLinearRegression([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
      { x: 4, y: 8 },
    ])!;
    expect(pos.slope).toBeCloseTo(2, 5);
    expect(pos.intercept).toBeCloseTo(0, 5);
    expect(pos.r).toBeCloseTo(1, 5);
    expect(pos.r2).toBeCloseTo(1, 5);

    const hits = [
      makeHit('a', 1000, {
        hrSummary: { startBpm: 76, peakBpm: 78, minBpm: 68, endBpm: 72, rsaAmplitudeBpm: 3.0, sampleCount: 20, hasRrIntervals: true, contactQuality: 'good' },
        breathSummary: { heardCount: 8, recommendedCount: 8, confidence: 'clear', micSource: 'earbud', cueGated: false, breathsPerMin: 6.8 },
      }),
      makeHit('b', 2000, {
        hrSummary: { startBpm: 76, peakBpm: 78, minBpm: 68, endBpm: 70, rsaAmplitudeBpm: 5.5, sampleCount: 20, hasRrIntervals: true, contactQuality: 'good' },
        breathSummary: { heardCount: 8, recommendedCount: 8, confidence: 'clear', micSource: 'earbud', cueGated: false, breathsPerMin: 5.6 },
      }),
      makeHit('c', 3000, {
        hrSummary: { startBpm: 76, peakBpm: 78, minBpm: 68, endBpm: 68, rsaAmplitudeBpm: 8.0, sampleCount: 20, hasRrIntervals: true, contactQuality: 'good' },
        breathSummary: { heardCount: 8, recommendedCount: 8, confidence: 'clear', micSource: 'earbud', cueGated: false, breathsPerMin: 4.5 },
      }),
    ];
    const scatter = buildScatterPair(hits, 'c')!;
    expect(scatter.xLabel).toBe('Breath rate');
    expect(scatter.yLabel).toBe('RSA amplitude');
    expect(scatter.regression.r).toBeLessThan(-0.99);
    expect(scatter.points.find((p) => p.id === 'c')?.isCurrent).toBe(true);
  });

  it('builds personal and age-decade normal distributions and recent-vs-earlier comparisons', () => {
    const hits = [25, 28, 30, 42, 45, 48].map((rmssdMs, i) =>
      makeHit(`h-${i}`, (i + 1) * 1000, {
        hrSummary: {
          startBpm: 78,
          peakBpm: 82,
          minBpm: 68,
          endBpm: 72,
          rsaAmplitudeBpm: 2.5 + i,
          rmssdMs,
          coherence: 0.2 + i * 0.1,
          sampleCount: 30,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
    );

    const dists = computeMetricDistributions(hits[0], hits, '40s');
    const rsa = dists.find((d) => d.key === 'rsaAmplitudeBpm')!;
    expect(rsa.plainMeaning).toContain('Heart–breath wave');
    expect(rsa.personal?.n).toBe(6);
    expect(rsa.personal?.z).toBeLessThan(0);
    expect(rsa.ageRef?.decade).toBe('40s');
    expect(rsa.ageRef?.percentile).toBeLessThan(10);

    const cmp = compareRecentVsEarlier(hits)!;
    expect(cmp.label).toContain('HRV (RMSSD)');
    expect(cmp.diff).toBeGreaterThan(15);
    expect(cmp.pTwoSided).toBeLessThan(0.01);
  });
});
