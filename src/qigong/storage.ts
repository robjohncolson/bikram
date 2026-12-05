/**
 * Qigong session persistence (`qigong.sessions.v1`).
 *
 * This module owns everything the weekly state-transfer loop remembers:
 * the completed sessions themselves, the sanitized load/save boundary,
 * the latest sacramental `recallAnchor`, and the rolling seven-day
 * aggregation the home page and threshold card read.
 *
 * Like the trainer and journal stores, data is versioned and sanitized on
 * load, and a schema written by a newer app is never overwritten. The
 * helpers are pure functions over `(sessions, now)` — callers decide when
 * to load and save — with a few `load*` conveniences for views.
 *
 * All days are LOCAL calendar days, because the anchor quote ("three
 * days ago") and the baseline checkmarks live in the practitioner's
 * ordinary waking life, not in UTC.
 */

import type { CourseModule, PracticeContext, QigongSessionLog } from './types';

/** localStorage key for the session log. */
export const SESSIONS_KEY = 'qigong.sessions.v1';

/** Length of the weekly state-transfer cycle, in local days. */
export const REVISIT_DAYS = 7;

const STORE_VERSION = 1;
/** Enough history for a year of daily practice without becoming a database. */
const MAX_SESSIONS = 400;
const DAY_MS = 86_400_000;
const MAX_ID = 128;
const MAX_INTENTION = 280;
const MAX_NOTES = 2000;
const MAX_ANCHOR = 280;

const MODULE_IDS: readonly CourseModule['id'][] = [
  'm1-rooting',
  'm2-upper-brocades',
  'm3-full-brocades',
  'm4-sacramental-arc',
];

const CONTEXTS: readonly PracticeContext[] = [
  'baseline',
  'sacramental-onset',
  'sacramental-plateau',
  'integration',
];

/** A stored session is always anchored to one of the weekly-arc contexts. */
export function isSacramentalContext(context: PracticeContext): boolean {
  return context === 'sacramental-onset' || context === 'sacramental-plateau';
}

/** Baseline and integration are the two sober, everyday sides of the arc. */
export function isBaselineContext(context: PracticeContext): boolean {
  return context === 'baseline' || context === 'integration';
}

/** Local calendar day for a timestamp, `YYYY-MM-DD`. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole local days between a timestamp and now (0 = today, never negative). */
export function daysSince(ts: number, now: number): number {
  return Math.max(0, Math.round((startOfLocalDay(now) - startOfLocalDay(ts)) / DAY_MS));
}

function getStorage(): Storage | undefined {
  try {
    if (typeof window === 'undefined') return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function isModuleId(value: unknown): value is CourseModule['id'] {
  return typeof value === 'string' && (MODULE_IDS as readonly string[]).includes(value);
}

function isContext(value: unknown): value is PracticeContext {
  return typeof value === 'string' && (CONTEXTS as readonly string[]).includes(value);
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Clamp a 1–5 check-in metric, rounding to the slider's integer grain. */
function clampMetric(value: unknown): number | undefined {
  if (!isFiniteNumber(value)) return undefined;
  return Math.min(5, Math.max(1, Math.round(value)));
}

function sanitizeSession(raw: unknown): QigongSessionLog | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<QigongSessionLog>;
  if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > MAX_ID) return null;
  if (typeof r.timestamp !== 'string') return null;
  const parsed = Date.parse(r.timestamp);
  if (!Number.isFinite(parsed)) return null;
  if (!isModuleId(r.moduleId) || !isContext(r.context)) return null;
  if (!isFiniteNumber(r.durationSec) || r.durationSec < 0) return null;
  if (!r.metrics || typeof r.metrics !== 'object') return null;

  const metrics = r.metrics as Partial<QigongSessionLog['metrics']>;
  const grounding = clampMetric(metrics.grounding);
  const palmWarmth = clampMetric(metrics.palmWarmth);
  const breathEase = clampMetric(metrics.breathEase);
  const stillnessDepth = clampMetric(metrics.stillnessDepth);
  if (
    grounding === undefined ||
    palmWarmth === undefined ||
    breathEase === undefined ||
    stillnessDepth === undefined
  ) {
    return null;
  }

  const session: QigongSessionLog = {
    id: r.id,
    timestamp: new Date(parsed).toISOString(),
    moduleId: r.moduleId,
    context: r.context,
    intention: cleanText(r.intention, MAX_INTENTION),
    durationSec: r.durationSec,
    metrics: { grounding, palmWarmth, breathEase, stillnessDepth },
    somaticNotes: cleanText(r.somaticNotes, MAX_NOTES),
  };

  const anchor = cleanText(r.recallAnchor, MAX_ANCHOR);
  if (anchor.length > 0) session.recallAnchor = anchor;
  return session;
}

/**
 * Validate, dedupe by id (later wins), sort by time and bound the list.
 * One bad entry never discards the rest of the history.
 */
function sanitizeSessions(raw: unknown): QigongSessionLog[] {
  const list = Array.isArray(raw) ? raw : [];
  const byId = new Map<string, QigongSessionLog>();
  for (const item of list) {
    const session = sanitizeSession(item);
    if (session) byId.set(session.id, session);
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .slice(-MAX_SESSIONS);
}

function isNewerStore(data: unknown): boolean {
  return (
    !!data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'version' in data &&
    typeof (data as { version: unknown }).version === 'number' &&
    (data as { version: number }).version > STORE_VERSION
  );
}

function readRaw(): unknown {
  const ls = getStorage();
  if (!ls) return undefined;
  const raw = ls.getItem(SESSIONS_KEY);
  if (!raw) return undefined;
  return JSON.parse(raw);
}

/**
 * Load the session history. Unreadable or future-schema data yields an
 * empty log; corrupt entries are dropped, never fatal.
 */
export function loadSessions(): QigongSessionLog[] {
  try {
    const data = readRaw();
    if (data === undefined) return [];
    if (isNewerStore(data)) {
      console.warn(
        'Qigong session data was saved by a newer app. Saving is disabled until the app is updated.',
      );
      return [];
    }
    // A bare array is accepted for forward/backward tolerance; saves always
    // write the versioned wrapper.
    if (Array.isArray(data)) return sanitizeSessions(data);
    if (!data || typeof data !== 'object') return [];
    const store = data as { version?: unknown; sessions?: unknown };
    if (store.version !== STORE_VERSION) return [];
    return sanitizeSessions(store.sessions);
  } catch {
    /* unreadable — start fresh */
    return [];
  }
}

/**
 * Persist the full session log (sanitized first). False means nothing was
 * written: storage is unavailable, the quota is exhausted, or a newer
 * schema owns the key.
 */
export function saveSessions(sessions: readonly QigongSessionLog[]): boolean {
  try {
    const ls = getStorage();
    if (!ls) return false;

    let existing: unknown;
    try {
      const raw = ls.getItem(SESSIONS_KEY);
      existing = raw ? JSON.parse(raw) : undefined;
    } catch {
      /* malformed data can be replaced by a valid save */
    }
    if (isNewerStore(existing)) {
      console.warn(
        'Qigong session data was saved by a newer app. Saving is disabled until the app is updated.',
      );
      return false;
    }

    const clean = sanitizeSessions(sessions);
    ls.setItem(SESSIONS_KEY, JSON.stringify({ version: STORE_VERSION, sessions: clean }));
    return true;
  } catch {
    /* storage unavailable — practise without persistence */
    return false;
  }
}

/**
 * Upsert one completed session by id, so a retried or re-rendered debrief
 * cannot double-count it. Returns false when the session is invalid or
 * the write failed.
 */
export function appendSession(session: QigongSessionLog): boolean {
  const clean = sanitizeSession(session);
  if (!clean) return false;
  return saveSessions([...loadSessions().filter((s) => s.id !== clean.id), clean]);
}

/** A saved recall anchor plus where it sits in the weekly arc. */
export interface RecallAnchorInfo {
  /** The sacramental session that carries the anchor. */
  session: QigongSessionLog;
  /** The anchor text, trimmed. */
  anchor: string;
  /** Whole local days since that session (0 = today). */
  daysAgo: number;
}

/**
 * The most recent sacramental session that actually carries a non-empty
 * `recallAnchor`. Baseline/integration anchors never qualify: the point
 * is to carry the sacramental sensation back into ordinary practice.
 */
export function latestSacramentalAnchor(
  sessions: readonly QigongSessionLog[],
  now: number,
): RecallAnchorInfo | undefined {
  let best: { session: QigongSessionLog; anchor: string; at: number } | undefined;
  for (const session of sessions) {
    if (!isSacramentalContext(session.context)) continue;
    const anchor = session.recallAnchor?.trim();
    if (!anchor) continue;
    const at = Date.parse(session.timestamp);
    if (!Number.isFinite(at)) continue;
    if (!best || at > best.at) best = { session, anchor, at };
  }
  if (!best) return undefined;
  return { session: best.session, anchor: best.anchor, daysAgo: daysSince(best.at, now) };
}

/** One local day inside the current weekly state-transfer window. */
export interface StateTransferDay {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  /** Local midnight at the start of the day. */
  startMs: number;
  /** Completed sessions that day. */
  sessions: number;
  /** Baseline or integration sessions that day (the sober checkmarks). */
  baselineSessions: number;
  /** Sacramental sessions that day. */
  sacramentalSessions: number;
  /** True when anything was practised that day. */
  practiced: boolean;
}

/** The seven-day strip plus the anchor the home page leads with. */
export interface WeeklyStateTransfer {
  /** Seven local days ending today, oldest first (`days[6]` is today). */
  days: StateTransferDay[];
  /** Most recent sacramental anchor, even when it predates the window. */
  anchor?: RecallAnchorInfo;
  /** Whole local days since the anchor session (0 = today). */
  daysSinceAnchor?: number;
  /** Days until the next weekly revisit, clamped at 0 once it is due. */
  daysUntilRevisit?: number;
  /** Distinct days in the window with baseline or integration practice. */
  baselineDays: number;
  /** True when today already has a completed session. */
  practicedToday: boolean;
}

/**
 * Aggregate the rolling seven local days ending `now`, plus the latest
 * sacramental anchor (which may sit outside the window — a return after a
 * missed week should still show what it is returning to).
 */
export function weeklyStateTransfer(
  sessions: readonly QigongSessionLog[],
  now: number,
): WeeklyStateTransfer {
  const starts: number[] = [];
  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  for (let i = 0; i < REVISIT_DAYS; i++) {
    starts.unshift(cursor.getTime());
    cursor.setDate(cursor.getDate() - 1);
  }

  const days: StateTransferDay[] = starts.map((startMs) => ({
    day: dayKey(startMs),
    startMs,
    sessions: 0,
    baselineSessions: 0,
    sacramentalSessions: 0,
    practiced: false,
  }));
  const indexByDay = new Map(days.map((day, index) => [day.day, index]));

  for (const session of sessions) {
    const at = Date.parse(session.timestamp);
    if (!Number.isFinite(at)) continue;
    const index = indexByDay.get(dayKey(at));
    if (index === undefined) continue;
    const day = days[index];
    day.sessions += 1;
    day.practiced = true;
    if (isBaselineContext(session.context)) day.baselineSessions += 1;
    if (isSacramentalContext(session.context)) day.sacramentalSessions += 1;
  }

  const anchor = latestSacramentalAnchor(sessions, now);
  const baselineDays = days.filter((day) => day.baselineSessions > 0).length;
  const result: WeeklyStateTransfer = {
    days,
    baselineDays,
    practicedToday: days[REVISIT_DAYS - 1].practiced,
  };
  if (anchor) {
    result.anchor = anchor;
    result.daysSinceAnchor = anchor.daysAgo;
    result.daysUntilRevisit = Math.max(0, REVISIT_DAYS - anchor.daysAgo);
  }
  return result;
}

/** Convenience: load the log and aggregate the current week. */
export function loadWeeklyStateTransfer(now: number): WeeklyStateTransfer {
  return weeklyStateTransfer(loadSessions(), now);
}

/** Convenience: the anchor the next threshold card should remember. */
export function loadRecallAnchor(now: number): RecallAnchorInfo | undefined {
  return latestSacramentalAnchor(loadSessions(), now);
}
