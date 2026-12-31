import { describe, expect, it } from 'vitest';
import type { CardHit } from '../storage';
import {
  PERSONAL_NORMAL_MIN_OTHER_SESSIONS,
  analyzeSettlingAcrossSessions,
  buildScatterPair,
  compareRecentVsEarlier,
  computeBreathWaveFit,
  computeLinearRegression,
  computeMetricDistributions,
  describeSessionHrDrift,
  normalCdf,
  oneSampleTTest,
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

describe('statistics engine (personal-only & session-level rigor)', () => {
  it('computes accurate normal and Student t CDF/critical values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 5);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);

    expect(studentTCdf(0, 10)).toBeCloseTo(0.5, 5);
    expect(studentTTwoSidedP(0, 10)).toBeCloseTo(1, 5);
    expect(studentTCritical95(1000)).toBeCloseTo(1.96, 2);
    expect(studentTCritical95(10)).toBeCloseTo(2.228, 2);
  });

  it('reports within-session HR drift strictly as descriptive (no p-value or t-stat)', () => {
    const samples = Array.from({ length: 160 }, (_, i) => ({
      tSec: i,
      bpm: 78 + (9 * i) / 159,
    }));
    const drift = describeSessionHrDrift(samples)!;
    expect(drift.sampleCount).toBe(160);
    expect(drift.diffBpm).toBeGreaterThan(4);
    expect(drift.slopeBpmPerMin).toBeGreaterThan(3);
    expect(drift).not.toHaveProperty('pTwoSided');
    expect(drift).not.toHaveProperty('t');
    expect(drift.sentence).toContain('Descriptive within one sit');
    expect(drift.sentence).toContain('correlated');
  });

  it('runs session-level one-sample t-test (n >= 4) and two-sample Welch t-test', () => {
    expect(oneSampleTTest([4, 5, 6], 0)).toBeNull();
    const one = oneSampleTTest([4, 5, 6, 5, 7], 0)!;
    expect(one.n).toBe(5);
    expect(one.df).toBe(4);
    expect(one.mean).toBeCloseTo(5.4, 5);
    expect(one.pTwoSided).toBeLessThan(0.001);
    expect(one.ciLow).toBeGreaterThan(0);

    const settlingHits = [4, 5, 6, 7].map((delta, i) =>
      makeHit(`s-${i}`, (i + 1) * 1000, {
        hrSummary: {
          startBpm: 78,
          peakBpm: 80,
          minBpm: 68,
          endBpm: 78 - delta,
          settlingDeltaBpm: delta,
          sampleCount: 30,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
    );
    const across = analyzeSettlingAcrossSessions(settlingHits)!;
    expect(across.kind).toBe('one-sample');
    expect(across.n).toBe(4);
    expect(across.pTwoSided).toBeLessThan(0.01);

    const two = welchTTest([80, 81, 79, 82, 80, 81], [72, 71, 73, 72, 70, 72])!;
    expect(two.diff).toBeLessThan(-7);
    expect(two.pTwoSided).toBeLessThan(0.001);
  });

  it('uses leave-one-out personal baselines and unlocks Normal curve only at 5+ other same-pose sits', () => {
    expect(PERSONAL_NORMAL_MIN_OTHER_SESSIONS).toBe(5);

    // 4, 4, and current 10 -> only 2 OTHER sits, so NO Normal curve / z-score!
    const smallSet = [4, 4, 10].map((rsa, i) =>
      makeHit(`sm-${i}`, (i + 1) * 1000, {
        hrSummary: {
          startBpm: 76,
          peakBpm: 78,
          minBpm: 68,
          endBpm: 70,
          rsaAmplitudeBpm: rsa,
          sampleCount: 20,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
    );
    const smallDists = computeMetricDistributions(smallSet[2], smallSet);
    const smallRsa = smallDists.find((d) => d.key === 'rsaAmplitudeBpm')!;
    expect(smallRsa.personal).toBeUndefined();
    expect(smallRsa.priorRange).toEqual({ n: 2, mean: 4, min: 4, max: 4, values: [4, 4] });
    expect(smallRsa).not.toHaveProperty('ageRef');

    // Add 5 other sits with RSA [4, 5, 6, 7, 8] (mean 6.0, sd ~1.581) plus current 10.0
    // Also add a DIFFERENT poseId hit with huge RSA 99 to prove strict pose purity!
    const bigSet = [
      ...[4, 5, 6, 7, 8].map((rsa, i) =>
        makeHit(`p-${i}`, (i + 1) * 1000, {
          hrSummary: {
            startBpm: 76,
            peakBpm: 78,
            minBpm: 68,
            endBpm: 70,
            rsaAmplitudeBpm: rsa,
            rmssdMs: 25 + i * 2,
            sampleCount: 20,
            hasRrIntervals: true,
            contactQuality: 'good',
          },
        }),
      ),
      makeHit('other-pose', 9000, {
        poseId: 'half-moon',
        poseOrder: 2,
        hrSummary: {
          startBpm: 110,
          peakBpm: 145,
          minBpm: 95,
          endBpm: 120,
          rsaAmplitudeBpm: 99,
          sampleCount: 20,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
      makeHit('cur', 10000, {
        hrSummary: {
          startBpm: 76,
          peakBpm: 78,
          minBpm: 68,
          endBpm: 70,
          rsaAmplitudeBpm: 10,
          rmssdMs: 48,
          sampleCount: 20,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
    ];

    const bigRsa = computeMetricDistributions(bigSet[bigSet.length - 1], bigSet).find(
      (d) => d.key === 'rsaAmplitudeBpm',
    )!;
    expect(bigRsa.personal).toBeDefined();
    expect(bigRsa.personal!.n).toBe(5);
    expect(bigRsa.personal!.mean).toBeCloseTo(6.0, 5); // excludes current 10 AND half-moon 99
    expect(bigRsa.personal!.z).toBeCloseTo((10 - 6) / Math.sqrt(2.5), 4);
    expect(bigRsa.priorRange).toBeUndefined();
  });

  it('computes exact linear regression, scatter pairs, and recent-vs-earlier comparison', () => {
    const pos = computeLinearRegression([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
      { x: 4, y: 8 },
    ])!;
    expect(pos.r).toBeCloseTo(1, 5);

    const hits = [25, 28, 30, 42, 45, 48].map((rmssdMs, i) =>
      makeHit(`c-${i}`, (i + 1) * 1000, {
        hrSummary: {
          startBpm: 78,
          peakBpm: 80,
          minBpm: 68,
          endBpm: 72 - i,
          rsaAmplitudeBpm: 3 + i,
          rmssdMs,
          sampleCount: 30,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
        breathSummary: {
          heardCount: 8,
          recommendedCount: 8,
          confidence: 'clear',
          micSource: 'earbud',
          cueGated: false,
          breathsPerMin: 6.5 - i * 0.3,
        },
      }),
    );

    const scatter = buildScatterPair(hits, 'c-5')!;
    expect(scatter.regression.r).toBeLessThan(-0.99);
    expect(scatter.points.find((p) => p.id === 'c-5')?.isCurrent).toBe(true);

    const cmp = compareRecentVsEarlier(hits)!;
    expect(cmp.kind).toBe('two-sample');
    expect(cmp.diff).toBeGreaterThan(15);
    expect(cmp.pTwoSided).toBeLessThan(0.01);
  });

  it('fits a breath-period sine wave to detrended HR and splits posture vs breath metric families', () => {
    const breathSec = 12;
    const segs = [
      { index: 0, label: 'Rounds', kind: 'set', startSec: 0, endSec: 48, recommendedBreaths: 4, breathSec, isPulse: false },
    ];
    const sineSamples = Array.from({ length: 48 }, (_, i) => ({
      tSec: i,
      bpm: 72 + 4 * Math.sin((2 * Math.PI * i) / breathSec),
    }));
    const fit = computeBreathWaveFit(sineSamples, segs)!;
    expect(fit.r2).toBeGreaterThan(0.95);
    expect(fit.rsaAmplitudeBpm).toBeGreaterThan(7.5);
    expect(fit.rsaAmplitudeBpm).toBeLessThan(8.2);
    expect(fit.points.length).toBeGreaterThan(20);

    const flatFit = computeBreathWaveFit(
      Array.from({ length: 48 }, (_, i) => ({ tSec: i, bpm: 72 })),
      segs,
    );
    expect(flatFit).toBeNull();

    const poseHit = makeHit('hm-1', 5000, {
      poseId: 'half-moon',
      poseOrder: 2,
      hrSummary: {
        startBpm: 80,
        peakBpm: 112,
        minBpm: 80,
        endBpm: 94,
        recoveryDropBpm: 18,
        recoveryRateBpmPerMin: 24,
        settlingDeltaBpm: -10,
        coherence: 0.08,
        sampleCount: 40,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
      breathSummary: {
        heardCount: 9,
        recommendedCount: 12,
        confidence: 'clear',
        micSource: 'earbud',
        cueGated: false,
      },
    });
    const poseKeys = computeMetricDistributions(poseHit, [poseHit]).map((d) => d.key);
    expect(poseKeys).toContain('recoveryDropBpm');
    expect(poseKeys).toContain('peakRiseBpm');
    expect(poseKeys).toContain('breathCoveragePct');
    expect(poseKeys).not.toContain('coherence');
    expect(poseKeys).not.toContain('settlingDeltaBpm');
  });
});
