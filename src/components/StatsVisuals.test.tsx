import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';
import { SessionStatsPanel } from './StatsVisuals';

describe('StatsVisuals', () => {
  it('renders compact curve summary and expandable Stats (z · t · CI) toggle', () => {
    const hit: CardHit = {
      id: 'h3',
      runId: 'h3',
      dateKey: '2026-12-30',
      startedAt: 3000,
      completedAt: 147_000,
      durationSec: 144,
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
        rsaAmplitudeBpm: 2.5,
        rmssdMs: 38,
        sampleCount: 8,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
    };
    const html = renderToStaticMarkup(
      <SessionStatsPanel hit={hit} allHits={[hit]} ageDecade="40s" tone="stage" />,
    );
    expect(html).toContain('sv-panel');
    expect(html).toContain('Settled');
    expect(html).toContain('Stats (z · t · CI)');
    expect(html).toContain('sv-svg--compact');
  });
});
