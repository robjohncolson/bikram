import { describe, expect, it, vi } from 'vitest';
import {
  buildReflectPayload,
  plainSessionTakeaway,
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
    hrSamples: Array.from({ length: 10 }, (_, i) => ({ tSec: i * 5, bpm: 78 - i * 0.5 })),
    breathEvents: [{ tSec: 4, segmentIndex: 0, kind: 'cycle', confidence: 'clear' }],
    ...extra,
  };
}

describe('reflect helpers', () => {
  it('strips raw arrays, uses descriptive within-session drift (no 1 Hz p-value), and stays pose-pure with LOO baselines', () => {
    const current = makeHit('cur', 'nadi-shodhana', 10_000, {
      completed: false,
      plannedDurationSec: 240,
      hrSummary: {
        startBpm: 78,
        peakBpm: 78,
        minBpm: 72,
        endBpm: 73,
        settlingDeltaBpm: 5,
        rsaAmplitudeBpm: 2.5,
        sampleCount: 10,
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
      makeHit('other', 'half-moon', 9_000, {
        hrSummary: {
          startBpm: 120,
          peakBpm: 145,
          minBpm: 110,
          endBpm: 125,
          rsaAmplitudeBpm: 99,
          sampleCount: 10,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
      }),
      ...Array.from({ length: 6 }, (_, i) =>
        makeHit(`h-${i}`, 'nadi-shodhana', (i + 1) * 1000, {
          hrSummary: {
            startBpm: 76,
            peakBpm: 78,
            minBpm: 68,
            endBpm: 71,
            settlingDeltaBpm: 4 + (i % 2),
            rsaAmplitudeBpm: 4 + i,
            sampleCount: 10,
            hasRrIntervals: true,
            contactQuality: 'good',
          },
        }),
      ),
      current,
    ];
    const payload = buildReflectPayload(current, history, 'Nadi Shodhana');
    expect(payload.recent).toHaveLength(5);
    expect(payload.recent.every((r) => r.poseId === 'nadi-shodhana')).toBe(true);
    expect(payload.statsContext?.withinSessionDrift).toBeDefined();
    expect(payload.statsContext?.withinSessionDrift).not.toHaveProperty('pTwoSided');
    expect(payload.statsContext?.acrossSessionsSettlingTest?.n).toBe(7);
    const rsaDist = payload.statsContext?.distributions.find((d) => d.label === 'RSA amplitude')!;
    expect(rsaDist.otherSessionsN).toBe(6); // excludes current AND half-moon
    expect(rsaDist.otherMean).toBeCloseTo(6.5, 1);
    expect(rsaDist.z).toBeDefined();
  });

  it('handles 200 success, 503 unconfigured, and network errors calmly', async () => {
    const hit = makeHit('h1', 'nadi-shodhana', 5000);

    const okFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ note: 'Your pulse stayed near its opening pace.', model: 'deepseek-chat' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const res = await requestSessionReflection(hit, [], 'Nadi Shodhana', okFetch);
    expect(res).toEqual({
      note: 'Your pulse stayed near its opening pace.',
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

  it('omits withinSessionDrift and acrossSessionsSettlingTest for 26 & 2 posture hits', () => {
    const poseHits = Array.from({ length: 5 }, (_, i) =>
      makeHit(`hm-${i}`, 'half-moon', (i + 1) * 1000, {
        poseOrder: 2,
        hrSummary: {
          startBpm: 80,
          peakBpm: 112 + i,
          minBpm: 80,
          endBpm: 94,
          settlingDeltaBpm: -8,
          recoveryDropBpm: 18,
          sampleCount: 10,
          hasRrIntervals: false,
          contactQuality: 'good',
        },
      }),
    );
    const payload = buildReflectPayload(poseHits[4], poseHits, '#2 Half Moon');
    expect(payload.statsContext?.withinSessionDrift).toBeUndefined();
    expect(payload.statsContext?.acrossSessionsSettlingTest).toBeUndefined();
    const labels = payload.statsContext?.distributions.map((d) => d.label) ?? [];
    expect(labels).toContain('Rest recovery');
    expect(labels).toContain('Peak rise');
  });

  it('builds jargon-free plain-English takeaways and passes style="plain" to reflect payload', () => {
    const breathHit = makeHit('ns-plain', 'nadi-shodhana', 10_000, {
      completed: true,
      hrSummary: {
        startBpm: 76,
        peakBpm: 78,
        minBpm: 68,
        endBpm: 70,
        settlingDeltaBpm: 6,
        rsaAmplitudeBpm: 4.5,
        coherence: 0.42,
        rmssdMs: 42,
        sampleCount: 40,
        hasRrIntervals: true,
        contactQuality: 'good',
      },
      breathSummary: {
        heardCount: 10,
        recommendedCount: 12,
        confidence: 'clear',
        micSource: 'earbud',
        cueGated: false,
        breathsPerMin: 5.0,
        nostrilBalance: 'balanced',
      },
    });
    const tBreath = plainSessionTakeaway(breathHit);
    expect(tBreath.verdict).toBe('Strong, calming session');
    const breathText = `${tBreath.verdict} ${tBreath.detail} ${tBreath.tip ?? ''}`;
    expect(breathText).not.toMatch(/RSA|R²|RMSSD|z-score|p-value|coherence/i);
    expect(breathText).toContain('6 bpm');
    expect(breathText).toContain('10 of 12 breaths');

    const poseHit = makeHit('hm-plain', 'half-moon', 20_000, {
      poseOrder: 2,
      hrSummary: {
        startBpm: 80,
        peakBpm: 96,
        minBpm: 78,
        endBpm: 84,
        recoveryDropBpm: 12,
        sampleCount: 30,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
    });
    const tPose = plainSessionTakeaway(poseHit);
    expect(tPose.verdict).toBe('Strong effort & quick recovery');
    expect(tPose.detail).toContain('+16 bpm');
    expect(tPose.detail).toContain('12 bpm');

    const plainPayload = buildReflectPayload(breathHit, [breathHit], 'Nadi Shodhana', 'plain');
    expect(plainPayload.style).toBe('plain');
  });
});
