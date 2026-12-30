import { describe, expect, it, vi } from 'vitest';
import {
  buildReflectPayload,
  requestSessionReflection,
  summarizeHitForReflect,
} from './reflect';
import type { CardHit } from './types';

function makeHit(id: string, poseId: string, completedAt: number, extra: Partial<CardHit> = {}): CardHit {
  return {
    id,
    runId: id,
    dateKey: '2026-12-30',
    startedAt: completedAt - 60_000,
    completedAt,
    durationSec: 60,
    sets: 1,
    pace: 6,
    mode: 'card',
    poseId,
    poseOrder: poseId === 'nadi-shodhana' ? 0 : 1,
    segments: [],
    hrSamples: [{ tSec: 0, bpm: 72 }, { tSec: 30, bpm: 68 }],
    breathEvents: [{ tSec: 4, segmentIndex: 0, kind: 'cycle', confidence: 'clear' }],
    ...extra,
  };
}

describe('reflect helpers', () => {
  it('strips raw hrSamples and breathEvents arrays and caps recent hits to 5 for the same pose', () => {
    const current = makeHit('cur', 'nadi-shodhana', 10_000, {
      completed: false,
      plannedDurationSec: 240,
      hrSummary: {
        startBpm: 72,
        peakBpm: 74,
        minBpm: 66,
        endBpm: 68,
        settlingDeltaBpm: 4,
        sampleCount: 20,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
    });
    const summary = summarizeHitForReflect(current, 'Nadi Shodhana · 2 rounds');
    expect(summary).not.toHaveProperty('hrSamples');
    expect(summary).not.toHaveProperty('breathEvents');
    expect(summary.completed).toBe(false);
    expect(summary.plannedDurationSec).toBe(240);

    const history = [
      makeHit('other', 'half-moon', 9_000),
      ...Array.from({ length: 7 }, (_, i) => makeHit(`h-${i}`, 'nadi-shodhana', (i + 1) * 1000)),
      current,
    ];
    const payload = buildReflectPayload(current, history, 'Nadi Shodhana', '40s');
    expect(payload.recent).toHaveLength(5);
    expect(payload.recent.every((r) => r.poseId === 'nadi-shodhana')).toBe(true);
    expect(payload.session.label).toBe('Nadi Shodhana');
    expect(payload.statsContext?.distributions.length).toBeGreaterThan(0);
  });

  it('handles 200 success, 503 unconfigured, and network errors calmly', async () => {
    const hit = makeHit('h1', 'nadi-shodhana', 5000);

    const okFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ note: 'Your pulse eased steadily across these rounds.', model: 'deepseek-chat' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const res = await requestSessionReflection(hit, [], 'Nadi Shodhana', okFetch);
    expect(res).toEqual({
      note: 'Your pulse eased steadily across these rounds.',
      model: 'deepseek-chat',
    });

    const missingKeyFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ error: 'DEEPSEEK_API_KEY not configured' }), { status: 503 }),
    );
    await expect(
      requestSessionReflection(hit, [], 'Nadi Shodhana', missingKeyFetch),
    ).rejects.toThrow(/DEEPSEEK_API_KEY/i);

    const failFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('offline');
    });
    await expect(
      requestSessionReflection(hit, [], 'Nadi Shodhana', failFetch),
    ).rejects.toThrow(/could not reach/i);
  });
});
