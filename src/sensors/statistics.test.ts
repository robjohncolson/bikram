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
  computePhaseFoldedBreathWave,
  describeSessionHrDrift,
  extractSetComparisonPairs,
  fitBreathHarmonic,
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

  it('uses joint [1, t, cos, sin] OLS (exact 8.0 bpm) and computes 8-bin phase fold with hold exclusion', () => {
    const breathSec = 12;
    const segs = [
      { index: 0, label: 'Rounds', kind: 'set', startSec: 0, endSec: 48, recommendedBreaths: 4, breathSec, isPulse: false },
    ];
    const sineSamples = Array.from({ length: 48 }, (_, i) => ({
      tSec: i,
      bpm: 72 + 4 * Math.sin((2 * Math.PI * i) / breathSec),
    }));
    const harmonic = fitBreathHarmonic(sineSamples, breathSec)!;
    expect(harmonic.rsaAmplitudeBpm).toBe(8.0);
    expect(harmonic.r2).toBe(1);

    const driftingSine = Array.from({ length: 48 }, (_, i) => ({
      tSec: i,
      bpm: 76 - (8 * i) / 47 + 4 * Math.sin((2 * Math.PI * i) / breathSec),
    }));
    const fit = computeBreathWaveFit(driftingSine, segs)!;
    expect(fit.r2).toBe(1);
    expect(fit.rsaAmplitudeBpm).toBe(8.0);
    expect(fit.points.length).toBeGreaterThan(20);

    // Variable heart-paced sits skip both fixed-period sine fit and phase fold
    const varSegs = [{ ...segs[0], variablePace: true }];
    expect(computeBreathWaveFit(driftingSine, varSegs)).toBeNull();
    expect(computePhaseFoldedBreathWave(driftingSine, varSegs)).toBeNull();

    // Strict 3-cycle gate for phase fold
    const shortSamples = driftingSine.slice(0, 30); // span = 29s < 36s (3 * 12s)
    expect(computePhaseFoldedBreathWave(shortSamples, segs)).toBeNull();

    // Legacy hit (no inhaleSec/holdSec/exhaleSec) omits bands
    const legacyFold = computePhaseFoldedBreathWave(driftingSine, segs)!;
    expect(legacyFold.cycles).toBeGreaterThanOrEqual(3);
    expect(legacyFold.bins).toHaveLength(8);
    expect(legacyFold.bins.every((b) => b.seBpm !== null)).toBe(true);
    expect(legacyFold.bands).toBeUndefined();

    // Explicit inhale/hold/exhale bands exclude hold samples from inhale & exhale means
    const holdBreathSec = 16; // 6:4:6
    const holdSegs = [
      {
        index: 0,
        label: 'Rounds',
        kind: 'set',
        startSec: 0,
        endSec: 64,
        recommendedBreaths: 4,
        breathSec: holdBreathSec,
        isPulse: false,
        inhaleSec: 6,
        holdSec: 4,
        exhaleSec: 6,
      },
    ];
    const holdSamples = Array.from({ length: 65 }, (_, t) => {
      const ph = t % holdBreathSec;
      // +2 during inhale (0..5), +20 spike ONLY during hold (6..9), -2 during exhale (10..15)
      const wave = ph < 6 ? 2 : ph < 10 ? 20 : -2;
      return { tSec: t, bpm: 74 + wave };
    });
    const holdFold = computePhaseFoldedBreathWave(holdSamples, holdSegs)!;
    expect(holdFold.bands).toBeDefined();
    expect(holdFold.bands!.holdSec).toBe(4);
    expect(holdFold.bands!.inhaleMeanBpm).toBeGreaterThan(holdFold.bands!.exhaleMeanBpm!);
    // Hold spike shifts the joint intercept upward, NOT the inhale − exhale gap (which stays ~4 bpm)
    expect(holdFold.bands!.inhaleMeanBpm! - holdFold.bands!.exhaleMeanBpm!).toBeCloseTo(4, 0);

    const calmHoldSamples = Array.from({ length: 65 }, (_, t) => {
      const ph = t % holdBreathSec;
      const wave = ph < 6 ? 2 : ph < 10 ? 0 : -2;
      return { tSec: t, bpm: 74 + wave };
    });
    const calmHoldFold = computePhaseFoldedBreathWave(calmHoldSamples, holdSegs)!;
    expect(calmHoldFold.bands!.inhaleMeanBpm).toBeGreaterThan(0);
    expect(calmHoldFold.bands!.exhaleMeanBpm).toBeLessThan(0);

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

  it('uses posture-native scatter order and Welch tests (never settlingDeltaBpm on poses)', () => {
    const floorHits = [10, 12, 14, 18, 22, 26].map((recoveryDropBpm, i) =>
      makeHit(`fl-${i}`, (i + 1) * 1000, {
        poseId: 'cobra',
        poseOrder: 16,
        hrSummary: {
          startBpm: 80,
          peakBpm: 100 + i * 4,
          minBpm: 78,
          endBpm: 84 + i,
          recoveryDropBpm,
          settlingDeltaBpm: -8 + i,
          sampleCount: 30,
          hasRrIntervals: false,
          contactQuality: 'good',
        },
        breathSummary: {
          heardCount: 6,
          recommendedCount: 8,
          confidence: 'clear',
          micSource: 'earbud',
          cueGated: false,
          breathsPerMin: 5 + i * 0.2,
        },
      }),
    );

    const floorScatter = buildScatterPair(floorHits, 'fl-5', 'poses')!;
    expect(floorScatter.xLabel).toBe('Peak rise');
    expect(floorScatter.yLabel).toBe('Rest recovery');
    expect(floorScatter.regression.r).toBeGreaterThan(0.98);

    const floorCmp = compareRecentVsEarlier(floorHits, 'poses')!;
    expect(floorCmp.label).toContain('Rest recovery');
    expect(floorCmp.label).not.toContain('Settling');

    const standingHits = [0, 1, 2, 3, 4, 5].map((i) =>
      makeHit(`st-${i}`, (i + 1) * 1000, {
        poseId: 'half-moon',
        poseOrder: 2,
        hrSummary: {
          startBpm: 82,
          peakBpm: 104 + i * 3,
          minBpm: 82,
          endBpm: 92 + i * 2,
          settlingDeltaBpm: -10 - i,
          sampleCount: 30,
          hasRrIntervals: false,
          contactQuality: 'good',
        },
      }),
    );
    const standingScatter = buildScatterPair(standingHits, undefined, 'poses')!;
    expect(standingScatter.xLabel).toBe('Peak rise');
    expect(standingScatter.yLabel).toBe('Closing HR');

    const standingCmp = compareRecentVsEarlier(standingHits, 'poses')!;
    expect(standingCmp.label).toContain('Peak rise');
    expect(standingCmp.label).not.toContain('Settling');
  });

  it('extracts matching Set 1 vs Set 2 segments on a shared true-seconds clock', () => {
    // Bare sets (#16 Cobra)
    const cobraSegs = [
      { index: 0, label: 'First set', kind: 'set', startSec: 0, endSec: 12, recommendedBreaths: 2, breathSec: 6, isPulse: false },
      { index: 1, label: 'Prone rest', kind: 'rest', startSec: 12, endSec: 32, recommendedBreaths: 2, breathSec: 10, isPulse: false },
      { index: 2, label: 'Second set', kind: 'set', startSec: 32, endSec: 44, recommendedBreaths: 2, breathSec: 6, isPulse: false },
    ];
    const cobraSamples = [
      { tSec: 2, bpm: 84 },
      { tSec: 10, bpm: 98 },
      { tSec: 20, bpm: 82 },
      { tSec: 34, bpm: 86 },
      { tSec: 42, bpm: 104 },
    ];
    const cobraPairs = extractSetComparisonPairs(cobraSamples, cobraSegs);
    expect(cobraPairs).toHaveLength(1);
    expect(cobraPairs[0].label).toBe('Hold');
    expect(cobraPairs[0].set1StartBpm).toBe(84);
    expect(cobraPairs[0].set2PeakBpm).toBe(104);
    expect(cobraPairs[0].set1Points[0].tSec).toBe(2);
    expect(cobraPairs[0].set2Points[0].tSec).toBe(2);

    // Multi-part unequal durations (#2 Half Moon: 60s vs 36s)
    const hmSegs = [
      { index: 0, label: 'First set — right side', kind: 'side', startSec: 0, endSec: 60, recommendedBreaths: 5, breathSec: 12, isPulse: false },
      { index: 1, label: 'First set — left side', kind: 'side', startSec: 60, endSec: 120, recommendedBreaths: 5, breathSec: 12, isPulse: false },
      { index: 2, label: 'Second set — right side', kind: 'side', startSec: 120, endSec: 156, recommendedBreaths: 3, breathSec: 12, isPulse: false },
      { index: 3, label: 'Second set — left side', kind: 'side', startSec: 156, endSec: 192, recommendedBreaths: 3, breathSec: 12, isPulse: false },
    ];
    const hmSamples = [
      { tSec: 5, bpm: 85 },
      { tSec: 55, bpm: 112 },
      { tSec: 65, bpm: 100 },
      { tSec: 115, bpm: 118 },
      { tSec: 125, bpm: 94 },
      { tSec: 152, bpm: 116 },
      { tSec: 162, bpm: 102 },
      { tSec: 188, bpm: 121 },
    ];
    const hmPairs = extractSetComparisonPairs(hmSamples, hmSegs);
    expect(hmPairs.map((p) => p.label)).toEqual(['Right side', 'Left side']);
    expect(hmPairs[0].set1DurationSec).toBe(60);
    expect(hmPairs[0].set2DurationSec).toBe(36);
    expect(hmPairs[0].maxDurationSec).toBe(60);

    // Two-set breath cards (#1 Pranayama, #26 Kapalbhati)
    const pranayamaSegs = [
      { index: 0, label: 'First set — 10 breaths', kind: 'breath', startSec: 0, endSec: 60, recommendedBreaths: 10, breathSec: 6, isPulse: false },
      { index: 1, label: 'Second set — 10 breaths', kind: 'breath', startSec: 60, endSec: 120, recommendedBreaths: 10, breathSec: 6, isPulse: false },
    ];
    const pranayamaSamples = [
      { tSec: 10, bpm: 78 },
      { tSec: 50, bpm: 82 },
      { tSec: 70, bpm: 76 },
      { tSec: 110, bpm: 80 },
    ];
    expect(extractSetComparisonPairs(pranayamaSamples, pranayamaSegs).map((p) => p.label)).toEqual([
      '10 breaths',
    ]);

    const kapSegs = [
      { index: 0, label: 'First set — 60 exhalations', kind: 'breath', startSec: 0, endSec: 66, recommendedBreaths: 60, breathSec: 1, isPulse: true },
      { index: 1, label: 'Second set — 60 exhalations', kind: 'breath', startSec: 66, endSec: 102, recommendedBreaths: 60, breathSec: 1, isPulse: true },
    ];
    const kapSamples = [
      { tSec: 10, bpm: 90 },
      { tSec: 55, bpm: 108 },
      { tSec: 72, bpm: 96 },
      { tSec: 98, bpm: 114 },
    ];
    expect(extractSetComparisonPairs(kapSamples, kapSegs).map((p) => p.label)).toEqual([
      '60 exhalations',
    ]);

    // Single-set poses (Tree, Sit-up) and partial / sets: 1 hits return []
    const treeSegs = [
      { index: 0, label: 'Right side', kind: 'side', startSec: 0, endSec: 30, recommendedBreaths: 3, breathSec: 10, isPulse: false },
      { index: 1, label: 'Left side', kind: 'side', startSec: 30, endSec: 60, recommendedBreaths: 3, breathSec: 10, isPulse: false },
    ];
    expect(extractSetComparisonPairs(hmSamples, treeSegs)).toEqual([]);

    const situpSegs = [
      { index: 0, label: 'Twenty-second savasana', kind: 'rest', startSec: 0, endSec: 20, recommendedBreaths: 2, breathSec: 10, isPulse: false },
      { index: 1, label: 'Sit-up', kind: 'situp', startSec: 20, endSec: 35, recommendedBreaths: 1, breathSec: 15, isPulse: false },
    ];
    expect(extractSetComparisonPairs(cobraSamples, situpSegs)).toEqual([]);

    // Partial checkout before Set 2
    expect(extractSetComparisonPairs(cobraSamples, [cobraSegs[0], cobraSegs[1]])).toEqual([]);
  });
});
