import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';

const mockHitsState: { current: CardHit[] } = { current: [] };

vi.mock('./StudioChromeContext', () => ({
  useStudioChrome: () => ({
    activeSheet: 'stats',
    closeSheet: () => {},
    allHits: mockHitsState.current,
    refreshHits: async () => {},
    upsertHit: () => {},
    removeHit: () => {},
    analysisStyle: 'technical',
    setAnalysisStyle: () => {},
    cueGateMic: false,
    setCueGateMic: () => {},
    cueGateMode: 'auto',
    setCueGateMode: () => {},
  }),
}));

import { StatsSheet } from './StatsSheet';

function makeHit(
  id: string,
  poseId: string,
  poseOrder: number,
  completedAt: number,
  extra: Partial<CardHit> = {},
): CardHit {
  return {
    id,
    runId: id,
    dateKey: '2026-12-30',
    startedAt: completedAt - 60_000,
    completedAt,
    durationSec: 60,
    poseId,
    poseOrder,
    sets: 2,
    pace: 6,
    mode: 'card',
    segments: [],
    ...extra,
  };
}

describe('StatsSheet (pose-pure 26 & 2 honesty gate)', () => {
  const cobraHits = [10, 12, 16, 20].map((recoveryDropBpm, i) =>
    makeHit(`cobra-${i}`, 'cobra', 16, 10_000 + i * 1000, {
      hrSummary: {
        startBpm: 80,
        peakBpm: 100 + i * 4,
        minBpm: 78,
        endBpm: 84 + i,
        recoveryDropBpm,
        settlingDeltaBpm: -6 + i,
        sampleCount: 30,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
      breathSummary: {
        heardCount: 5,
        recommendedCount: 6,
        confidence: 'clear',
        micSource: 'earbud',
        cueGated: false,
      },
    }),
  );

  const halfMoonHits = [0, 1, 2, 3, 4, 5].map((i) =>
    makeHit(`hm-${i}`, 'half-moon', 2, 20_000 + i * 1000, {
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

  const breathHits = [4, 5, 6, 7].map((delta, i) =>
    makeHit(`ns-${i}`, 'nadi-shodhana', 0, 30_000 + i * 1000, {
      sets: 1,
      hrSummary: {
        startBpm: 76,
        peakBpm: 78,
        minBpm: 68,
        endBpm: 76 - delta,
        settlingDeltaBpm: delta,
        rsaAmplitudeBpm: 4 + i * 0.5,
        coherence: 0.4 + i * 0.1,
        sampleCount: 40,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
      breathSummary: {
        heardCount: 8,
        recommendedCount: 8,
        confidence: 'clear',
        micSource: 'earbud',
        cueGated: false,
        breathsPerMin: 5.0,
      },
    }),
  );

  it('refuses aggregate trends, t-tests, and scatter on All', () => {
    mockHitsState.current = [...cobraHits, ...halfMoonHits, ...breathHits];
    const html = renderToStaticMarkup(<StatsSheet initialFilter="all" />);
    expect(html).toContain('Select <strong>Breath (Card 0)</strong>, <strong>Walking Ujjayi</strong>, or <strong>26 &amp; 2</strong>');
    expect(html).not.toContain('sv-svg--scatter');
    expect(html).not.toContain('sv-curve--t');
    expect(html).not.toContain('ts-grid');
    expect(html).toContain('class="ct-title ct-title-btn"');
    expect(html).toContain('Technical');
    expect(html).toContain('Plain English');
    expect(html).toContain('Delete');
    expect(html).toContain('Share with an LLM');
    expect(html).toContain('Copy for LLM');
    expect(html).toContain('Download .md');
    expect(html).toContain('Publish live link');
    expect(html).toContain('Export JSON');
    expect(html).toContain('Import JSON');
  });

  it('refuses pooled 26 & 2 trends/tests/scatter until a single posture chip is selected', () => {
    mockHitsState.current = [...cobraHits, ...halfMoonHits, ...breathHits];
    const html = renderToStaticMarkup(<StatsSheet initialFilter="poses" />);
    expect(html).toContain('aria-label="Filter by posture"');
    expect(html).toContain('#2 Half Moon Pose with Hands to Feet Pose (6)');
    expect(html).toContain('#16 Cobra Pose (4)');
    expect(html).toContain('Pick a posture above');
    expect(html).not.toContain('sv-svg--scatter');
    expect(html).not.toContain('sv-curve--t');
    expect(html).not.toContain('Mean settling across sits');
  });

  it('shows pose-pure sparklines and scatter for Cobra without settling fallthrough at n = 4', () => {
    mockHitsState.current = [...cobraHits, ...halfMoonHits, ...breathHits];
    const html = renderToStaticMarkup(
      <StatsSheet initialFilter="poses" initialPoseId="cobra" />,
    );
    expect(html).toContain('Rest recovery');
    expect(html).toContain('Peak rise vs. Rest recovery');
    expect(html).toContain('sv-svg--scatter');
    expect(html).not.toContain('Mean settling across sits');
    expect(html).not.toContain('sv-curve--t');
    expect(html).not.toContain('#2 Half Moon</button>');
  });

  it('uses Peak rise vs. Closing HR scatter and posture Welch test for standing Half Moon at n = 6', () => {
    mockHitsState.current = [...cobraHits, ...halfMoonHits, ...breathHits];
    const html = renderToStaticMarkup(
      <StatsSheet initialFilter="poses" initialPoseId="half-moon" />,
    );
    expect(html).toContain('Peak rise vs. Closing HR');
    expect(html).toContain('Peak rise · recent vs. earlier sits');
    expect(html).toContain('sv-curve--t');
    expect(html).not.toContain('Settling delta');
    expect(html).not.toContain('Mean settling across sits');
  });

  it('keeps Card 0 breath trends and settling test at n = 4', () => {
    mockHitsState.current = [...cobraHits, ...halfMoonHits, ...breathHits];
    const html = renderToStaticMarkup(<StatsSheet initialFilter="breath" />);
    expect(html).toContain('Mean settling across sits');
    expect(html).toContain('sv-curve--t');
    expect(html).toContain('HR change');
  });
});
