import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';
import { TrendSparklines, buildTrendSeries } from './TrendSparklines';

function makeHit(id: string, completedAt: number, extra: Partial<CardHit> = {}): CardHit {
  return {
    id,
    runId: id,
    dateKey: '2026-12-30',
    startedAt: completedAt - 60_000,
    completedAt,
    durationSec: 60,
    poseId: 'nadi-shodhana',
    poseOrder: 0,
    sets: 1,
    pace: 6,
    mode: 'card',
    segments: [],
    ...extra,
  };
}

describe('TrendSparklines', () => {
  it('returns no series when fewer than 2 hits carry a given metric', () => {
    expect(buildTrendSeries([])).toEqual([]);
    expect(
      buildTrendSeries([
        makeHit('only', 1000, {
          hrSummary: {
            startBpm: 72,
            peakBpm: 74,
            minBpm: 66,
            endBpm: 68,
            settlingDeltaBpm: 4,
            sampleCount: 12,
            hasRrIntervals: true,
            contactQuality: 'good',
          },
        }),
      ]),
    ).toEqual([]);
    expect(renderToStaticMarkup(<TrendSparklines hits={[]} />)).toBe('');
  });

  it('builds settling, RMSSD, coherence, and nostril balance series and renders cleanly', () => {
    const hits: CardHit[] = [
      makeHit('h1', 1000, {
        hrSummary: {
          startBpm: 76,
          peakBpm: 78,
          minBpm: 68,
          endBpm: 72,
          settlingDeltaBpm: 3,
          rmssdMs: 34,
          coherence: 0.62,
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
          leftNostrilSnrDb: 12,
          rightNostrilSnrDb: 10,
          nostrilBalance: 'balanced',
        },
      }),
      makeHit('h2', 2000, {
        hrSummary: {
          startBpm: 74,
          peakBpm: 75,
          minBpm: 64,
          endBpm: 66,
          settlingDeltaBpm: 6,
          rmssdMs: 42,
          coherence: 0.78,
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
          leftNostrilSnrDb: 11,
          rightNostrilSnrDb: 12.5,
          nostrilBalance: 'balanced',
        },
      }),
    ];

    const series = buildTrendSeries(hits, 'breath');
    expect(series.map((s) => s.key)).toEqual(['settling', 'rmssd', 'coherence', 'nostril']);
    expect(series[0].label).toBe('HR change');
    expect(series[2].label).toBe('Breath-wave R²');
    expect(series[0].values).toEqual([3, 6]);
    expect(series[2].values).toEqual([62, 78]);
    expect(series[3].values).toEqual([2, -1.5]);

    const html = renderToStaticMarkup(<TrendSparklines hits={hits} mode="breath" tone="stage" />);
    expect(html).toContain('ts-grid');
    expect(html).toContain('data-tone="stage"');
    expect(html).toContain('HR change');
    expect(html).toContain('Breath-wave R²');
    expect(html).toContain('HRV (RMSSD)');
    expect(html).toContain('+3 bpm → +6 bpm');
    expect(html).toContain('+2 dB → -1.5 dB');

    const poseHits: CardHit[] = [
      makeHit('p1', 1000, {
        poseId: 'half-moon',
        poseOrder: 2,
        hrSummary: {
          startBpm: 80,
          peakBpm: 110,
          minBpm: 80,
          endBpm: 94,
          recoveryDropBpm: 16,
          rmssdMs: 28,
          sampleCount: 30,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
        breathSummary: { heardCount: 8, recommendedCount: 10, confidence: 'clear', micSource: 'earbud', cueGated: false },
      }),
      makeHit('p2', 2000, {
        poseId: 'half-moon',
        poseOrder: 2,
        hrSummary: {
          startBpm: 82,
          peakBpm: 118,
          minBpm: 82,
          endBpm: 96,
          recoveryDropBpm: 22,
          rmssdMs: 32,
          sampleCount: 30,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
        breathSummary: { heardCount: 9, recommendedCount: 10, confidence: 'clear', micSource: 'earbud', cueGated: false },
      }),
    ];
    const poseSeries = buildTrendSeries(poseHits, 'poses');
    expect(poseSeries.map((s) => s.key)).toEqual(['recovery', 'peakRise', 'rmssd', 'steadiness']);
  });
});
