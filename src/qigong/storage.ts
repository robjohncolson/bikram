/**
 * Qigong session persistence (`qigong.sessions.v1`).
 *
 * This module owns everything the weekly state-transfer loop remembers:
 * the completed sessions themselves, the sanitized load/save boundary,
 * the latest sacramental `recallAnchor`, the rolling seven-day
 * aggregation the home page and threshold card read, the offline
 * sunrise location, the Saturday prep checklist, and a read-only view
 * of completed Bikram classes in the existing trainer journal.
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

import { loadJournal } from '../trainer/journal';
import type {
  CourseModule,
  EmotionalTone,
  GeoCoords,
  PracticeContext,
  PracticeStyleMode,
  QigongSessionLog,
  SessionKind,
  SessionModuleId,
} from './types';

/** localStorage key for the session log. */
export const SESSIONS_KEY = 'qigong.sessions.v1';

/** localStorage key for the offline sunrise coordinates. */
export const LOCATION_KEY = 'qigong.location.v1';

/**
 * Wakefield, MA. Used when the practitioner has not saved a location,
 * so the Saturday sunrise still computes with the phone offline.
 */
export const DEFAULT_LOCATION: GeoCoords = {
  lat: 42.5039,
  lon: -71.0723,
  label: 'Wakefield, MA',
};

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
  'm0-onset-warmup',
  'm1-rooting',
  'm2-upper-brocades',
  'm3-full-brocades',
  'm4-sacramental-arc',
];

/** Course modules plus the dawn log, which shares the session store. */
const SESSION_MODULE_IDS: readonly SessionModuleId[] = [...MODULE_IDS, 'dawn-grounding'];

const STYLE_MODES: readonly PracticeStyleMode[] = ['rehearsal', 'familiar-flow'];

const SESSION_KINDS: readonly SessionKind[] = ['qigong', 'dawn-grounding'];

const EMOTIONAL_TONES: readonly EmotionalTone[] = [
  'processing',
  'clearing',
  'open-steady',
  'autonomous-clear',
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

function isModuleId(value: unknown): value is SessionModuleId {
  return typeof value === 'string' && (SESSION_MODULE_IDS as readonly string[]).includes(value);
}

function pickOne<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

/**
 * The practice a log records. v1 sessions omit the field and are qigong,
 * so older data never has to be rewritten to gain a kind.
 */
export function sessionKindOf(session: QigongSessionLog): SessionKind {
  return session.sessionKind ?? 'qigong';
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

  // Optional v2 fields: a missing or unrecognised value is dropped, and
  // the rest of a valid v1 session still loads.
  const sessionKind = pickOne(r.sessionKind, SESSION_KINDS);
  if (sessionKind) session.sessionKind = sessionKind;
  const styleMode = pickOne(r.styleMode, STYLE_MODES);
  if (styleMode) session.styleMode = styleMode;
  const emotionalTone = pickOne(r.emotionalTone, EMOTIONAL_TONES);
  if (emotionalTone) session.emotionalTone = emotionalTone;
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
  /** Qigong sessions that day, including v1 logs that omit `sessionKind`. */
  qigongSessions: number;
  /** Dawn Solar Grounding sessions that day. */
  dawnSessions: number;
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
    qigongSessions: 0,
    dawnSessions: 0,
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
    if (sessionKindOf(session) === 'dawn-grounding') day.dawnSessions += 1;
    else day.qigongSessions += 1;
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

const MAX_LABEL = 80;

/**
 * A usable coordinate pair, or null. Latitude is clamped to the globe;
 * an empty label is omitted rather than stored as a blank string.
 */
export function sanitizeLocation(raw: unknown): GeoCoords | null {
  if (!raw || typeof raw !== 'object') return null;
  const coords = raw as Partial<GeoCoords>;
  if (!isFiniteNumber(coords.lat) || coords.lat < -90 || coords.lat > 90) return null;
  if (!isFiniteNumber(coords.lon) || coords.lon < -180 || coords.lon > 180) return null;
  const location: GeoCoords = { lat: coords.lat, lon: coords.lon };
  const label = cleanText(coords.label, MAX_LABEL);
  if (label.length > 0) location.label = label;
  return location;
}

/**
 * The sunrise form. Blank coordinate fields are rejected so an empty
 * box does not become 0°. A usable pair is the same shape `saveLocation`
 * accepts.
 */
export function locationFromDraft(latText: string, lonText: string, label: string): GeoCoords | null {
  if (latText.trim() === '' || lonText.trim() === '') return null;
  return sanitizeLocation({ lat: Number(latText), lon: Number(lonText), label });
}

/** The saved sunrise location, or Wakefield when nothing usable is stored. */
export function loadLocation(): GeoCoords {
  try {
    const ls = getStorage();
    if (!ls) return { ...DEFAULT_LOCATION };
    const raw = ls.getItem(LOCATION_KEY);
    if (!raw) return { ...DEFAULT_LOCATION };
    return sanitizeLocation(JSON.parse(raw)) ?? { ...DEFAULT_LOCATION };
  } catch {
    return { ...DEFAULT_LOCATION };
  }
}

/**
 * Persist a coordinate pair. False when the pair is unusable or storage
 * cannot accept the write. Does not touch the session log.
 */
export function saveLocation(coords: GeoCoords): boolean {
  const clean = sanitizeLocation(coords);
  if (!clean) return false;
  try {
    const ls = getStorage();
    if (!ls) return false;
    ls.setItem(LOCATION_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** One completed Bikram class, read from the trainer journal. */
export interface BikramClassMark {
  startedAt: number;
  endedAt: number;
  /** Local calendar day the class ended, `YYYY-MM-DD`. */
  day: string;
  program?: string;
}

/**
 * Project journal classes onto local days. Invalid rows are skipped.
 * The journal's own sanitizer has already run when these come from
 * `loadJournal`; this still guards a hand-built list.
 */
export function bikramMarksFromClasses(
  classes: readonly { startedAt: number; endedAt: number; program?: string }[],
): BikramClassMark[] {
  const marks: BikramClassMark[] = [];
  for (const item of classes) {
    if (!item || !isFiniteNumber(item.startedAt) || !isFiniteNumber(item.endedAt)) continue;
    const mark: BikramClassMark = {
      startedAt: item.startedAt,
      endedAt: item.endedAt,
      day: dayKey(item.endedAt),
    };
    if (typeof item.program === 'string' && item.program.length > 0 && item.program.length <= 32) {
      mark.program = item.program;
    }
    marks.push(mark);
  }
  return marks.sort((a, b) => a.endedAt - b.endedAt);
}

/**
 * Completed Bikram classes from `yoga-journal-v1`. Read-only: this never
 * writes the journal. An unreadable store, a newer schema, or a host
 * without `localStorage` yields an empty list.
 */
export function loadBikramClasses(): BikramClassMark[] {
  try {
    return bikramMarksFromClasses(loadJournal().classes);
  } catch {
    return [];
  }
}

/** localStorage key for the Saturday 3:00 AM prep checklist. */
export const PREP_KEY = 'qigong.prep.v1';

/** The four things to have ready before the onset warmup. Ids are stable. */
export const PREP_ITEMS: readonly { id: string; label: string }[] = [
  { id: 'water', label: 'Water + electrolytes upon waking' },
  { id: 'oj', label: 'Diluted OJ + dissolved gelatin + vitamin C' },
  { id: 'buffer', label: 'Buffer aspirin and TTFD (B1) with light food (avoid on a raw empty stomach)' },
  { id: 'layers', label: 'Warm layers ready for the sunrise walk' },
];

const PREP_IDS = new Set(PREP_ITEMS.map((item) => item.id));

/** Known prep ids only, in list order, with duplicates removed. */
export function sanitizePrepChecks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const found = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && PREP_IDS.has(item)) found.add(item);
  }
  return PREP_ITEMS.map((item) => item.id).filter((id) => found.has(id));
}

/** Checked prep ids, or an empty list when storage is missing or unreadable. */
export function loadPrepChecks(): string[] {
  try {
    const ls = getStorage();
    if (!ls) return [];
    const raw = ls.getItem(PREP_KEY);
    if (!raw) return [];
    return sanitizePrepChecks(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Persist the checklist. Unknown ids are dropped. False when storage cannot be written. */
export function savePrepChecks(ids: readonly string[]): boolean {
  try {
    const ls = getStorage();
    if (!ls) return false;
    ls.setItem(PREP_KEY, JSON.stringify(sanitizePrepChecks(ids)));
    return true;
  } catch {
    return false;
  }
}
