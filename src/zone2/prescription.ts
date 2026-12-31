import { localDateKey } from '../storage/practiceDb';
import type { Zone2Session } from './types';

export const ZONE2_WEEKLY_MIN = 2;
export const ZONE2_WEEKLY_MAX = 6;
export const ZONE2_DEFAULT_WEEKLY = 4;
export const ZONE2_DEFAULT_DURATION_MIN = 30;
export const ZONE2_DEFAULT_PCT = 0.8;

export interface PrescriptionBox {
  index: number;
  done: boolean;
  manual: boolean;
  sessionId: string | null;
  dateKey: string | null;
  durationSec: number | null;
  pctInZone: number | null;
}

export function clampWeeklyTarget(value: number): number {
  if (!Number.isFinite(value)) return ZONE2_DEFAULT_WEEKLY;
  return Math.min(ZONE2_WEEKLY_MAX, Math.max(ZONE2_WEEKLY_MIN, Math.round(value)));
}

/** Monday-start local calendar week, keyed by that Monday's `YYYY-MM-DD`. */
export function weekKeyFor(epochMs: number): string {
  const d = new Date(epochMs);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
  return localDateKey(monday.getTime());
}

export function sensorSessionQualifies(
  session: Pick<Zone2Session, 'manual' | 'durationSec' | 'targetDurationSec' | 'pctInZone'>,
  pctThreshold = ZONE2_DEFAULT_PCT,
): boolean {
  if (session.manual) return false;
  return session.durationSec >= session.targetDurationSec && session.pctInZone >= pctThreshold;
}

export function completedPrescriptionFor(
  session: Pick<Zone2Session, 'manual' | 'durationSec' | 'targetDurationSec' | 'pctInZone'>,
  pctThreshold = ZONE2_DEFAULT_PCT,
): boolean {
  if (session.manual) return true;
  return sensorSessionQualifies(session, pctThreshold);
}

function byEndedAt(a: Zone2Session, b: Zone2Session): number {
  return a.endedAt - b.endedAt || a.startedAt - b.startedAt;
}

export function buildWeekBoxes(
  sessions: readonly Zone2Session[],
  weekKey: string,
  weeklyTarget: number,
): PrescriptionBox[] {
  const target = clampWeeklyTarget(weeklyTarget);
  const week = sessions.filter((s) => s.weekKey === weekKey).sort(byEndedAt);
  const sensorDone = week.filter((s) => !s.manual && s.completedPrescription);
  const manualDone = week.filter((s) => s.manual && s.completedPrescription);
  const filled: Zone2Session[] = [];
  for (const session of sensorDone) {
    if (filled.length >= target) break;
    filled.push(session);
  }
  for (const session of manualDone) {
    if (filled.length >= target) break;
    filled.push(session);
  }
  return Array.from({ length: target }, (_, index) => {
    const session = filled[index];
    if (!session) {
      return {
        index,
        done: false,
        manual: false,
        sessionId: null,
        dateKey: null,
        durationSec: null,
        pctInZone: null,
      };
    }
    return {
      index,
      done: true,
      manual: session.manual,
      sessionId: session.sessionId,
      dateKey: session.dateKey,
      durationSec: session.manual ? null : session.durationSec,
      pctInZone: session.manual ? null : session.pctInZone,
    };
  });
}

export function weekIsComplete(boxes: readonly PrescriptionBox[]): boolean {
  return boxes.length > 0 && boxes.every((box) => box.done);
}

export function nextOpenBoxIndex(boxes: readonly PrescriptionBox[]): number | null {
  const open = boxes.find((box) => !box.done);
  return open ? open.index : null;
}

export function manualSessionId(weekKey: string, boxIndex: number): string {
  return `manual-${weekKey}-${boxIndex}`;
}
