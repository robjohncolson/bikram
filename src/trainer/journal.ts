/**
 * The practice journal: what was actually practiced, when. Classes paced
 * by the pacer are recorded here; trainer sessions touch the day. Its
 * own versioned localStorage key, sanitized on load like the trainer
 * store. Pure functions over (journal, now) — callers persist.
 */

export const JOURNAL_KEY = 'yoga-journal-v1';
/** Keep the most recent classes only — enough for a long streak, not a database. */
const MAX_CLASSES = 400;
const DAY_MS = 86_400_000;

export type CheckInTag = 'restricted' | 'unstable';

export interface PoseCheckInNote {
  poseId: string;
  tag: CheckInTag;
  note: string;
}

export interface ClassRecord {
  startedAt: number;
  endedAt: number;
  /** postures paced, by sequence order (1-based, inclusive) */
  fromOrder: number;
  toOrder: number;
  pacedSeconds: number;
  bpm: number;
  rehearsed: boolean;
  /** class program id ('full' | 'short'); absent on records from before programs */
  program?: string;
  /** rehearsal debrief, once saved */
  handoffs?: number;
  recalled?: number;
  /** post-session proprioceptive check-in notes (1-2 poses) */
  checkIn?: PoseCheckInNote[];
}

export interface Journal {
  version: 1;
  classes: ClassRecord[];
  /** local calendar days with any practice, 'YYYY-MM-DD', unique, sorted */
  days: string[];
  /** poseId -> timestamp when its latest check-in highlight was dismissed */
  dismissedNotes?: Record<string, number>;
}

export function emptyJournal(): Journal {
  return { version: 1, classes: [], days: [] };
}

/** Local calendar day for a timestamp. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function newerJournal(data: unknown): boolean {
  return !!data && typeof data === 'object' && 'version' in data &&
    typeof data.version === 'number' && data.version > 1;
}

function sanitizeCheckIn(raw: unknown): PoseCheckInNote[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PoseCheckInNote[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const x = item as Partial<PoseCheckInNote>;
    if (typeof x.poseId !== 'string' || x.poseId.length === 0 || x.poseId.length > 64) continue;
    if (x.tag !== 'restricted' && x.tag !== 'unstable') continue;
    const note = typeof x.note === 'string' ? x.note.trim().slice(0, 240) : '';
    out.push({ poseId: x.poseId, tag: x.tag, note });
    if (out.length >= 2) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeDismissed(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.length > 0 && k.length <= 64 && isNum(v)) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitize(data: unknown): Journal | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Partial<Journal>;
  if (d.version !== 1) return null;
  const j = emptyJournal();
  for (const c of Array.isArray(d.classes) ? d.classes : []) {
    if (!c || typeof c !== 'object') continue;
    const r = c as Partial<ClassRecord>;
    if (!isNum(r.startedAt) || !isNum(r.endedAt) || !isNum(r.fromOrder) || !isNum(r.toOrder)) continue;
    const checkIn = sanitizeCheckIn(r.checkIn);
    j.classes.push({
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      fromOrder: Math.floor(r.fromOrder),
      toOrder: Math.floor(r.toOrder),
      pacedSeconds: isNum(r.pacedSeconds) ? Math.max(0, r.pacedSeconds) : 0,
      bpm: isNum(r.bpm) ? r.bpm : 60,
      rehearsed: r.rehearsed === true,
      ...(typeof r.program === 'string' && r.program.length > 0 && r.program.length <= 32
        ? { program: r.program }
        : {}),
      ...(isNum(r.handoffs) ? { handoffs: Math.floor(r.handoffs) } : {}),
      ...(isNum(r.recalled) ? { recalled: Math.floor(r.recalled) } : {}),
      ...(checkIn ? { checkIn } : {}),
    });
  }
  j.classes = j.classes.slice(-MAX_CLASSES);
  const days = new Set<string>();
  for (const k of Array.isArray(d.days) ? d.days : []) if (typeof k === 'string' && DAY_RE.test(k)) days.add(k);
  for (const c of j.classes) days.add(dayKey(c.endedAt));
  j.days = [...days].sort();
  const dismissed = sanitizeDismissed(d.dismissedNotes);
  if (dismissed) j.dismissedNotes = dismissed;
  return j;
}

export function loadJournal(): Journal {
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
    if (raw) {
      const data: unknown = JSON.parse(raw);
      if (newerJournal(data)) {
        console.warn('Journal data was saved by a newer app. Saving is disabled until the app is updated.');
        return emptyJournal();
      }
      const j = sanitize(data);
      if (j) return j;
    }
  } catch {
    /* unreadable — start fresh */
  }
  return emptyJournal();
}

/** False means practice was not saved; a newer schema is never overwritten. */
export function saveJournal(j: Journal): boolean {
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
    let existing: unknown;
    try {
      existing = raw ? JSON.parse(raw) : undefined;
    } catch {
      /* malformed data can be replaced by a valid save */
    }
    if (newerJournal(existing)) {
      console.warn('Journal data was saved by a newer app. Saving is disabled until the app is updated.');
      return false;
    }
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(j));
    return true;
  } catch {
    /* storage unavailable — practice without a journal */
    return false;
  }
}

/** Mark a local day as practiced; returns true when the journal changed. */
export function touchPracticeDay(j: Journal, now: number): boolean {
  const key = dayKey(now);
  if (j.days.includes(key)) return false;
  j.days = [...j.days, key].sort();
  return true;
}

/** Append a paced class (and its day), keeping the journal bounded. */
export function recordClass(j: Journal, rec: ClassRecord): void {
  j.classes = [...j.classes, rec].slice(-MAX_CLASSES);
  touchPracticeDay(j, rec.endedAt);
}

/** Patch the most recent class — the rehearsal debrief lands after the record. */
export function amendLastClass(j: Journal, patch: Partial<ClassRecord>): boolean {
  const last = j.classes[j.classes.length - 1];
  if (!last) return false;
  j.classes[j.classes.length - 1] = { ...last, ...patch };
  return true;
}

export function lastClass(j: Journal): ClassRecord | undefined {
  return j.classes[j.classes.length - 1];
}

/** Whole local days between a timestamp and now (0 = today). */
export function daysSince(ts: number, now: number): number {
  const a = new Date(ts);
  const b = new Date(now);
  const startA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const startB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.max(0, Math.round((startB - startA) / DAY_MS));
}

/**
 * Consecutive practice days ending today or yesterday (a streak survives
 * until a full day is skipped). Zero when neither day was practiced.
 */
export function practiceStreak(j: Journal, now: number): number {
  const days = new Set(j.days);
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!days.has(dayKey(cursor.getTime()))) return 0;
  }
  let streak = 0;
  while (days.has(dayKey(cursor.getTime()))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/** Classes finished within the last `days` local days (today counts). */
export function classesInLast(j: Journal, days: number, now: number): number {
  return j.classes.filter((c) => daysSince(c.endedAt, now) < days).length;
}

/**
 * Latest active proprioceptive check-in note per pose (newest first),
 * excluding any pose whose latest note was dismissed afterwards.
 */
export function latestPoseNotes(j: Journal): (PoseCheckInNote & { recordedAt: number })[] {
  const seen = new Set<string>();
  const out: (PoseCheckInNote & { recordedAt: number })[] = [];
  for (let i = j.classes.length - 1; i >= 0; i--) {
    const cls = j.classes[i];
    if (!cls.checkIn?.length) continue;
    for (const item of cls.checkIn) {
      if (seen.has(item.poseId)) continue;
      seen.add(item.poseId);
      const dismissedAt = j.dismissedNotes?.[item.poseId] ?? 0;
      if (cls.endedAt > dismissedAt) {
        out.push({ ...item, recordedAt: cls.endedAt });
      }
    }
  }
  return out;
}

/** Dismiss a pose's active check-in highlight until a newer check-in is logged. */
export function dismissPoseNote(j: Journal, poseId: string, now: number): void {
  j.dismissedNotes = { ...(j.dismissedNotes ?? {}), [poseId]: now };
}
