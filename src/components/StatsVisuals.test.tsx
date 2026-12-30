import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';
import { PriorDotplotSvg, SessionStatsPanel } from './StatsVisuals';
import { computeMetricDistributions } from '../sensors/statistics';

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

  it('renders compact LOO personal Normal curve once 5+ other sits exist', () => {
    const hits = [4, 5, 6, 7, 8, 2.5].map((rsa, i) => makeHit(`h-${i}`, rsa, (i + 1) * 1000));
    const html = renderToStaticMarkup(
      <SessionStatsPanel hit={hits[5]} allHits={hits} tone="surface" />,
    );
    expect(html).toContain('sv-svg--compact');
  });
});
