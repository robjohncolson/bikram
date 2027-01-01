import { beforeEach, describe, expect, it } from 'vitest';
import { poses } from '../data';
import { FULL_CLASS, compileClassTimeline } from '../pacer';
import {
  buildSegmentSnapshots,
  clearAllCardHits,
  clipSegmentsToDuration,
  dateKeysForWindow,
  deleteCardHit,
  exportCardHitsJson,
  getAllCardHits,
  getHitsByDateKey,
  getHitsByPoseId,
  importCardHitsJson,
  localDateKey,
  nextUntouchedLabel,
  nextUntouchedOrder,
  pickWildcardOrder,
  recordCardHit,
  summarizeDeck,
} from './index';
import type { CardHit } from './index';

function makeHit(overrides: Partial<CardHit> & { id: string; poseId: string; poseOrder: number; dateKey: string }): CardHit {
  const baseMs = Date.parse(`${overrides.dateKey}T12:00:00`);
  return {
    runId: 'run-1',
    startedAt: baseMs,
    completedAt: baseMs + 60_000,
    durationSec: 60,
    sets: 2,
    pace: 6,
    mode: 'card',
    segments: [],
    ...overrides,
  };
}

describe('storage practiceDb (in-memory fallback)', () => {
  beforeEach(async () => {
    await clearAllCardHits();
  });

  it('formats local YYYY-MM-DD keys with zero padding', () => {
    const d = new Date(2026, 0, 5, 9, 30, 0);
    expect(localDateKey(d.getTime())).toBe('2026-01-05');
  });

  it('records, queries by date/pose, sorts by startedAt, exports and imports JSON', async () => {
    const h2 = makeHit({ id: 'h2', poseId: 'half-moon', poseOrder: 2, dateKey: '2026-12-29', startedAt: 2000, completedAt: 2100 });
    const h1 = makeHit({ id: 'h1', poseId: 'pranayama', poseOrder: 1, dateKey: '2026-12-29', startedAt: 1000, completedAt: 1100 });
    const h0 = makeHit({ id: 'h0', poseId: 'pranayama', poseOrder: 1, dateKey: '2026-12-28', startedAt: 500, completedAt: 600 });

    await recordCardHit(h2);
    await recordCardHit(h1);
    await recordCardHit(h0);

    expect((await getAllCardHits()).map((h) => h.id)).toEqual(['h0', 'h1', 'h2']);
    expect((await getHitsByDateKey('2026-12-29')).map((h) => h.id)).toEqual(['h1', 'h2']);
    expect((await getHitsByPoseId('pranayama')).map((h) => h.id)).toEqual(['h0', 'h1']);

    const json = await exportCardHitsJson();
    await clearAllCardHits();
    expect(await getAllCardHits()).toHaveLength(0);

    const imported = await importCardHitsJson(json);
    expect(imported.imported).toBe(3);
    expect((await getAllCardHits()).map((h) => h.id)).toEqual(['h0', 'h1', 'h2']);
  });

  it('rejects malformed or invalid backup JSON', async () => {
    await expect(importCardHitsJson('{bad json')).rejects.toThrow(/invalid json/i);
    await expect(importCardHitsJson(JSON.stringify({ version: 99, hits: [] }))).rejects.toThrow(/unsupported/i);
    await expect(
      importCardHitsJson(JSON.stringify({ version: 1, hits: [{ id: 'x' }] })),
    ).rejects.toThrow(/invalid card hit/i);
  });
});

describe('deckStats', () => {
  const now = new Date(2026, 11, 29, 15, 0, 0);

  it('computes today and 7d local date keys ending today', () => {
    expect(dateKeysForWindow('today', now)).toEqual(['2026-12-29']);
    expect(dateKeysForWindow('7d', now)).toEqual([
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
    ]);
  });

  it('computes counts, recency tiers, and frontier order', () => {
    const hits: CardHit[] = [
      makeHit({ id: 'a', poseId: 'pranayama', poseOrder: 1, dateKey: '2026-12-29', completedAt: 100 }),
      makeHit({ id: 'b', poseId: 'pranayama', poseOrder: 1, dateKey: '2026-12-29', completedAt: 200 }),
      makeHit({ id: 'c', poseId: 'half-moon', poseOrder: 2, dateKey: '2026-12-29', completedAt: 300 }),
      makeHit({ id: 'd', poseId: 'awkward', poseOrder: 3, dateKey: '2026-12-27', completedAt: 50 }),
      makeHit({ id: 'e', poseId: 'eagle', poseOrder: 4, dateKey: '2026-12-24', completedAt: 40 }),
      makeHit({ id: 'f', poseId: 'camel', poseOrder: 22, dateKey: '2026-12-10', completedAt: 10 }),
    ];

    const stats = summarizeDeck(hits, now);
    expect(stats.todayTotalHits).toBe(3);
    expect(stats.todayUniqueCards).toBe(2);
    expect(stats.todayCountByPoseId['pranayama']).toBe(2);
    expect(stats.todayCountByPoseId['half-moon']).toBe(1);
    expect(stats.weekTotalHits).toBe(5);
    expect(stats.weekUniqueCards).toBe(4);
    expect(stats.frontierOrder).toBe(3);
    expect(nextUntouchedOrder(hits, now)).toBe(3);
    expect(nextUntouchedLabel(3)).toBe('Next untouched · #3 Awkward Pose');

    expect(stats.recencyByPoseId['pranayama']).toBe('today');
    expect(stats.recencyByPoseId['awkward']).toBe('recent');
    expect(stats.recencyByPoseId['eagle']).toBe('fading');
    expect(stats.recencyByPoseId['camel']).toBe('untouched');
    expect(stats.recencyByPoseId['savasana']).toBe('untouched');
  });

  it('picks untouched cards for wildcard and falls back when all 26 are covered', () => {
    const first = pickWildcardOrder([], 'today', now, () => 0);
    expect(first).toBe(1);

    const hitAll: CardHit[] = poses.map((p, idx) =>
      makeHit({
        id: `all-${p.order}`,
        poseId: p.id,
        poseOrder: p.order,
        dateKey: '2026-12-29',
        completedAt: p.order === 7 ? 1 : 100 + idx,
      }),
    );
    expect(pickWildcardOrder(hitAll, 'today', now, () => 0.5)).toBe(7);
  });

  it('builds relative-time segment snapshots from a compiled TimelinePose', () => {
    const tl = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const hm = tl.poses[1];
    const snaps = buildSegmentSnapshots(hm);
    expect(snaps.length).toBe(hm.segments.length);
    expect(snaps[0].startSec).toBe(0);
    expect(snaps[0].recommendedBreaths).toBe(hm.segments[0].breaths);
    expect(snaps[0].isPulse).toBe(false);

    const kap = tl.poses[tl.poses.length - 1];
    expect(buildSegmentSnapshots(kap).some((s) => s.isPulse)).toBe(true);
  });

  it('clips segments proportionally for partial check-outs', () => {
    const clipped = clipSegmentsToDuration(
      [
        { index: 0, label: 'Set 1', kind: 'set', startSec: 0, endSec: 60, recommendedBreaths: 6, breathSec: 10, isPulse: false },
        { index: 1, label: 'Rest', kind: 'rest', startSec: 60, endSec: 80, recommendedBreaths: 2, breathSec: 10, isPulse: false },
        { index: 2, label: 'Set 2', kind: 'set', startSec: 80, endSec: 140, recommendedBreaths: 6, breathSec: 10, isPulse: false },
      ],
      70,
    );
    expect(clipped).toHaveLength(2);
    expect(clipped[0].endSec).toBe(60);
    expect(clipped[0].recommendedBreaths).toBe(6);
    expect(clipped[1].endSec).toBe(70);
    expect(clipped[1].recommendedBreaths).toBe(1);
  });

  it('round-trips poseOrder 0 Nadi Shodhana hits and cached reflections through JSON backup', async () => {
    const nadi = makeHit({
      id: 'nadi-r1',
      poseId: 'nadi-shodhana',
      poseOrder: 0,
      dateKey: '2026-12-30',
      reflection: 'Your breathing stayed even across all rounds.',
      reflectionAt: 1798667000000,
    });
    await recordCardHit(nadi);
    const json = await exportCardHitsJson();
    await clearAllCardHits();
    const res = await importCardHitsJson(json);
    expect(res.imported).toBe(1);
    const all = await getAllCardHits();
    expect(all[0].poseOrder).toBe(0);
    expect(all[0].reflection).toBe('Your breathing stayed even across all rounds.');
    expect(all[0].reflectionAt).toBe(1798667000000);
  });

  it('ignores non-sequence nadi-shodhana records when computing 26 & 2 deck stats', () => {
    const stats = summarizeDeck(
      [
        makeHit({ id: 'nadi-1', poseId: 'nadi-shodhana', poseOrder: 0, dateKey: '2026-12-29' }),
        makeHit({ id: 'p-1', poseId: 'pranayama', poseOrder: 1, dateKey: '2026-12-29' }),
      ],
      now,
    );
    expect(stats.todayTotalHits).toBe(1);
    expect(stats.todayUniqueCards).toBe(1);
    expect(stats.weekTotalHits).toBe(1);
    expect(stats.frontierOrder).toBe(2);
    expect(stats.lastHitByPoseId['nadi-shodhana']).toBeUndefined();
  });

  it('resolves the first untouched pose today even when a later pose was practiced first', () => {
    const stats = summarizeDeck(
      [makeHit({ id: 'later', poseId: 'awkward', poseOrder: 3, dateKey: '2026-12-29' })],
      now,
    );
    expect(stats.frontierOrder).toBe(1);
    expect(nextUntouchedOrder([], now)).toBe(1);
  });

  it('deletes a single session via deleteCardHit while preserving all other hits', async () => {
    await clearAllCardHits();
    await recordCardHit(makeHit({ id: 'keep-1', poseId: 'cobra', poseOrder: 16, dateKey: '2026-12-30' }));
    await recordCardHit(makeHit({ id: 'drop-1', poseId: 'nadi-shodhana', poseOrder: 0, dateKey: '2026-12-30' }));
    await deleteCardHit('drop-1');
    const remaining = await getAllCardHits();
    expect(remaining.map((h) => h.id)).toEqual(['keep-1']);
  });
});
