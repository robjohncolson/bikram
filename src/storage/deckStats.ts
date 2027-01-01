import { poses } from '../data';
import type { TimelinePose } from '../pacer';
import { localDateKey } from './practiceDb';
import type { CardHit, CoverageWindow, DeckStats, RecencyTier, SegmentSnapshot } from './types';

function dayNumberFromKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Local `YYYY-MM-DD` keys for the active coverage window, ending on `now`. */
export function dateKeysForWindow(window: CoverageWindow, now: Date = new Date()): string[] {
  const days = window === '7d' ? 7 : 1;
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    keys.push(localDateKey(d.getTime()));
  }
  return keys;
}

function recencyTierForDays(daysSince: number): RecencyTier {
  if (daysSince <= 0) return 'today';
  if (daysSince <= 3) return 'recent';
  if (daysSince <= 7) return 'fading';
  return 'untouched';
}

export function summarizeDeck(hits: readonly CardHit[], now: Date = new Date()): DeckStats {
  const todayKey = localDateKey(now.getTime());
  const todayDayNum = dayNumberFromKey(todayKey);
  const weekKeys = new Set(dateKeysForWindow('7d', now));

  const todayCountByPoseId: Record<string, number> = {};
  const weekCountByPoseId: Record<string, number> = {};
  const lastHitByPoseId: Record<string, CardHit> = {};
  const todayHitOrders = new Set<number>();

  let todayTotalHits = 0;
  let weekTotalHits = 0;
  const sequencePoseIds = new Set(poses.map((p) => p.id));

  for (const hit of hits) {
    if (hit.poseOrder <= 0 || !sequencePoseIds.has(hit.poseId)) continue;
    const prev = lastHitByPoseId[hit.poseId];
    if (!prev || hit.completedAt >= prev.completedAt) {
      lastHitByPoseId[hit.poseId] = hit;
    }
    if (hit.dateKey === todayKey) {
      todayCountByPoseId[hit.poseId] = (todayCountByPoseId[hit.poseId] ?? 0) + 1;
      todayTotalHits += 1;
      todayHitOrders.add(hit.poseOrder);
    }
    if (weekKeys.has(hit.dateKey)) {
      weekCountByPoseId[hit.poseId] = (weekCountByPoseId[hit.poseId] ?? 0) + 1;
      weekTotalHits += 1;
    }
  }

  const daysSinceByPoseId: Record<string, number> = {};
  const recencyByPoseId: Record<string, RecencyTier> = {};
  for (const pose of poses) {
    const last = lastHitByPoseId[pose.id];
    if (!last) {
      recencyByPoseId[pose.id] = 'untouched';
      continue;
    }
    const diff = Math.max(0, todayDayNum - dayNumberFromKey(last.dateKey));
    daysSinceByPoseId[pose.id] = diff;
    recencyByPoseId[pose.id] = recencyTierForDays(diff);
  }

  const firstUntouched = poses.find((p) => !todayHitOrders.has(p.order));
  const frontierOrder = firstUntouched ? firstUntouched.order : 1;

  return {
    todayKey,
    todayCountByPoseId,
    weekCountByPoseId,
    lastHitByPoseId,
    daysSinceByPoseId,
    recencyByPoseId,
    todayTotalHits,
    todayUniqueCards: Object.keys(todayCountByPoseId).length,
    weekTotalHits,
    weekUniqueCards: Object.keys(weekCountByPoseId).length,
    frontierOrder,
  };
}

/** First 26 & 2 pose not yet practiced today, or #1 after a full day. */
export function nextUntouchedOrder(hits: readonly CardHit[], now: Date = new Date()): number {
  return summarizeDeck(hits, now).frontierOrder;
}

export function nextUntouchedLabel(order: number): string {
  const pose = poses.find((p) => p.order === order) ?? poses[0];
  return `Next untouched · #${pose.order} ${pose.englishName}`;
}

/**
 * Pick one untouched card in the active coverage window for zero-decision starts.
 * Falls back to the least-recently-hit card when every card has been covered.
 */
export function pickWildcardOrder(
  hits: readonly CardHit[],
  window: CoverageWindow,
  now: Date = new Date(),
  rng: () => number = Math.random,
): number {
  const stats = summarizeDeck(hits, now);
  const counts = window === '7d' ? stats.weekCountByPoseId : stats.todayCountByPoseId;
  const untouched = poses.filter((p) => (counts[p.id] ?? 0) === 0);
  if (untouched.length > 0) {
    const idx = Math.floor(Math.min(0.999999, Math.max(0, rng())) * untouched.length);
    return untouched[idx].order;
  }

  let best = poses[0];
  let bestTime = stats.lastHitByPoseId[best.id]?.completedAt ?? -Infinity;
  for (const pose of poses) {
    const t = stats.lastHitByPoseId[pose.id]?.completedAt ?? -Infinity;
    if (t < bestTime) {
      bestTime = t;
      best = pose;
    }
  }
  return best.order;
}

/** Relative-time segment metadata saved on each CardHit for future trace alignment. */
export function buildSegmentSnapshots(tPose: TimelinePose): SegmentSnapshot[] {
  return tPose.segments.map((seg) => ({
    index: seg.index,
    label: seg.label,
    kind: seg.kind,
    startSec: Math.max(0, seg.startSec - tPose.startSec),
    endSec: Math.max(0, seg.endSec - tPose.startSec),
    recommendedBreaths: seg.breaths,
    breathSec: seg.breathSec,
    isPulse: seg.barSec <= 1,
  }));
}

/**
 * Trim a pose's segment snapshots to `elapsedSec` when checking out partway,
 * scaling recommended breaths proportionally for the time actually practiced.
 */
export function clipSegmentsToDuration(
  segments: readonly SegmentSnapshot[],
  elapsedSec: number,
): SegmentSnapshot[] {
  const limit = Math.max(0, elapsedSec);
  const out: SegmentSnapshot[] = [];
  for (const seg of segments) {
    if (seg.startSec >= limit) break;
    const origLen = Math.max(0, seg.endSec - seg.startSec);
    const endSec = Math.min(seg.endSec, limit);
    const clippedLen = Math.max(0, endSec - seg.startSec);
    const ratio = origLen > 0 ? clippedLen / origLen : 0;
    const recommendedBreaths =
      seg.recommendedBreaths > 0
        ? Math.max(1, Math.round(seg.recommendedBreaths * ratio))
        : 0;
    out.push({
      ...seg,
      endSec,
      recommendedBreaths,
    });
  }
  return out;
}
