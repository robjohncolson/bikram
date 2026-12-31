import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';
import {
  BreathWaveFitSvg,
  PhaseFoldedWaveSvg,
  PriorDotplotSvg,
  SessionStatsPanel,
  SetComparisonSvg,
} from './StatsVisuals';
import {
  computeBreathWaveFit,
  computeMetricDistributions,
  computePhaseFoldedBreathWave,
  extractSetComparisonPairs,
} from '../sensors/statistics';

function makeHit(id: string, rsa: number, completedAt: number): CardHit {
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
    hrSamples: [
      { tSec: 0, bpm: 84 },
      { tSec: 10, bpm: 83 },
      { tSec: 20, bpm: 82 },
      { tSec: 30, bpm: 81 },
      { tSec: 40, bpm: 75 },
      { tSec: 50, bpm: 74 },
      { tSec: 60, bpm: 73 },
      { tSec: 70, bpm: 72 },
    ],
    hrSummary: {
      startBpm: 84,
      peakBpm: 84,
      minBpm: 72,
      endBpm: 72,
      rsaAmplitudeBpm: rsa,
      rmssdMs: 38,
      sampleCount: 8,
      hasRrIntervals: true,
      contactQuality: 'good',
    },
  };
}

describe('StatsVisuals (personal-only)', () => {
  it('renders descriptive drift, Stats & curves toggle, dotplot for 1-4 prior sits, and zero age-norm UI', () => {
    const h1 = makeHit('h1', 4, 1000);
    const h2 = makeHit('h2', 5, 2000);
    const h3 = makeHit('h3', 2.5, 3000);

    const html = renderToStaticMarkup(
      <SessionStatsPanel hit={h3} allHits={[h1, h2, h3]} tone="stage" />,
    );
    expect(html).toContain('sv-panel');
    expect(html).toContain('Within-sit HR');
    expect(html).toContain('Stats &amp; curves');
    expect(html).not.toContain('Age reference');
    expect(html).not.toContain('40s');

    const dist = computeMetricDistributions(h3, [h1, h2, h3]).find((d) => d.key === 'rsaAmplitudeBpm')!;
    const dotHtml = renderToStaticMarkup(<PriorDotplotSvg dist={dist} tone="surface" />);
    expect(dotHtml).toContain('sv-svg--dotplot');
    expect(dotHtml).toContain('Normal curve unlocks at 5+ other sits');
  });

  it('renders compact LOO personal Normal curve once 5+ other sits exist and BreathWaveFitSvg for Nadi', () => {
    const hits = [4, 5, 6, 7, 8, 2.5].map((rsa, i) => makeHit(`h-${i}`, rsa, (i + 1) * 1000));
    const html = renderToStaticMarkup(
      <SessionStatsPanel hit={hits[5]} allHits={hits} tone="surface" />,
    );
    expect(html).toContain('sv-svg--compact');

    const breathSec = 12;
    const fit = computeBreathWaveFit(
      Array.from({ length: 48 }, (_, i) => ({
        tSec: i,
        bpm: 72 + 3.5 * Math.sin((2 * Math.PI * i) / breathSec),
      })),
      [{ index: 0, label: 'Rounds', kind: 'set', startSec: 0, endSec: 48, recommendedBreaths: 4, breathSec, isPulse: false }],
    )!;
    const waveHtml = renderToStaticMarkup(<BreathWaveFitSvg fit={fit} tone="stage" />);
    expect(waveHtml).toContain('sv-svg--wave');
    expect(waveHtml).toContain('Breath-wave R²');
    expect(waveHtml).toContain('sv-wave-fit');

    const poseHit: CardHit = {
      ...makeHit('pose-1', 2.5, 5000),
      poseId: 'half-moon',
      poseOrder: 2,
      hrSummary: {
        startBpm: 80,
        peakBpm: 112,
        minBpm: 80,
        endBpm: 94,
        recoveryDropBpm: 18,
        sampleCount: 30,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
    };
    const poseHtml = renderToStaticMarkup(
      <SessionStatsPanel hit={poseHit} allHits={[poseHit]} tone="surface" />,
    );
    expect(poseHtml).toContain('Rest recovery: 18 bpm');
    expect(poseHtml).not.toContain('Within-sit HR');
  });

  it('renders SetComparisonSvg with dashed Set 1, solid Set 2, true-seconds clock, and part pills', () => {
    const segs = [
      { index: 0, label: 'First set — right side', kind: 'side', startSec: 0, endSec: 60, recommendedBreaths: 5, breathSec: 12, isPulse: false },
      { index: 1, label: 'First set — left side', kind: 'side', startSec: 60, endSec: 120, recommendedBreaths: 5, breathSec: 12, isPulse: false },
      { index: 2, label: 'Second set — right side', kind: 'side', startSec: 120, endSec: 156, recommendedBreaths: 3, breathSec: 12, isPulse: false },
      { index: 3, label: 'Second set — left side', kind: 'side', startSec: 156, endSec: 192, recommendedBreaths: 3, breathSec: 12, isPulse: false },
    ];
    const samples = [
      { tSec: 5, bpm: 84 },
      { tSec: 50, bpm: 110 },
      { tSec: 65, bpm: 98 },
      { tSec: 115, bpm: 116 },
      { tSec: 125, bpm: 92 },
      { tSec: 150, bpm: 114 },
      { tSec: 162, bpm: 100 },
      { tSec: 185, bpm: 120 },
    ];
    const pairs = extractSetComparisonPairs(samples, segs);
    const html = renderToStaticMarkup(<SetComparisonSvg pairs={pairs} tone="stage" />);
    expect(html).toContain('sv-svg--sets');
    expect(html).toContain('sv-set1-line');
    expect(html).toContain('sv-set2-line');
    expect(html).toContain('Shared clock (0–60s: Set 1 60s, Set 2 36s).');
    expect(html).toContain('aria-label="Posture segment"');
    expect(html).toContain('Right side');
    expect(html).toContain('Left side');

    const cobraOnly = renderToStaticMarkup(<SetComparisonSvg pairs={[pairs[0]]} tone="surface" />);
    expect(cobraOnly).toContain('Set 1 vs. Set 2 · Right side');
    expect(cobraOnly).not.toContain('aria-label="Posture segment"');
  });

  it('renders PhaseFoldedWaveSvg with explicit bands vs legacy phase axis and handles variablePace cleanly', () => {
    const samples = Array.from({ length: 49 }, (_, t) => ({
      tSec: t,
      bpm: 72 + 4 * Math.sin((2 * Math.PI * t) / 16),
    }));
    const holdSegs = [
      {
        index: 0,
        label: 'Rounds',
        kind: 'set',
        startSec: 0,
        endSec: 48,
        recommendedBreaths: 3,
        breathSec: 16,
        isPulse: false,
        inhaleSec: 6,
        holdSec: 4,
        exhaleSec: 6,
      },
    ];
    const explicitFold = computePhaseFoldedBreathWave(samples, holdSegs)!;
    const explicitHtml = renderToStaticMarkup(<PhaseFoldedWaveSvg fold={explicitFold} tone="stage" />);
    expect(explicitHtml).toContain('sv-svg--fold');
    expect(explicitHtml).toContain('sv-fold-band-inhale');
    expect(explicitHtml).toContain('sv-fold-band-hold');
    expect(explicitHtml).toContain('sv-fold-band-exhale');
    expect(explicitHtml).toContain('sv-fold-se');
    expect(explicitHtml).toContain('1 breath cycle (16s');

    const legacyFold = computePhaseFoldedBreathWave(samples, [
      { index: 0, label: 'Rounds', kind: 'set', startSec: 0, endSec: 48, recommendedBreaths: 3, breathSec: 16, isPulse: false },
    ])!;
    const legacyHtml = renderToStaticMarkup(<PhaseFoldedWaveSvg fold={legacyFold} tone="surface" />);
    expect(legacyHtml).toContain('Cycle phase (0% → 100%');
    expect(legacyHtml).not.toContain('sv-fold-band-hold');

    const varHit: CardHit = {
      ...makeHit('var-1', 0, 9000),
      segments: [{ ...holdSegs[0], variablePace: true }],
      hrSamples: samples,
      hrSummary: {
        startBpm: 72,
        peakBpm: 76,
        minBpm: 68,
        endBpm: 72,
        rmssdMs: 42,
        sampleCount: 48,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
    };
    const varPanelHtml = renderToStaticMarkup(<SessionStatsPanel hit={varHit} allHits={[varHit]} tone="stage" />);
    expect(varPanelHtml).toContain('Stats &amp; curves');
    expect(varPanelHtml).not.toContain('Breath-wave R²');
  });
});
