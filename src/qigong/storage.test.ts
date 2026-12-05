// storage.ts touches window.localStorage; tests stub a minimal window global.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SESSIONS_KEY,
  appendSession,
  dayKey,
  latestSacramentalAnchor,
  loadRecallAnchor,
  loadSessions,
  loadWeeklyStateTransfer,
  saveSessions,
  weeklyStateTransfer,
} from './storage';
import type { QigongSessionLog } from './types';

const DAY = 86_400_000;
// local noon, so day arithmetic never straddles midnight in any zone
const NOW = new Date(2026, 7, 27, 12, 0, 0).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
    },
    configurable: true,
  });
});

function log(id: string, timestamp: string, extra: Partial<QigongSessionLog> = {}): QigongSessionLog {
  return {
    id,
    timestamp,
    moduleId: 'm1-rooting',
    context: 'baseline',
    intention: '',
    durationSec: 1200,
    metrics: { grounding: 3, palmWarmth: 3, breathEase: 3, stillnessDepth: 3 },
    somaticNotes: '',
    ...extra,
  };
}

describe('qigong session storage', () => {
  it('starts empty and round-trips through save/load', () => {
    expect(loadSessions()).toEqual([]);

    const sessions = [log('a', iso(NOW - DAY)), log('b', iso(NOW))];
    expect(saveSessions(sessions)).toBe(true);
    expect(JSON.parse(storage.get(SESSIONS_KEY)!)).toEqual({ version: 1, sessions });
    expect(loadSessions()).toEqual(sessions);
  });

  it('accepts and sanitizes a bare array written by an early build', () => {
    storage.set(SESSIONS_KEY, JSON.stringify([log('a', iso(NOW))]));
    expect(loadSessions().map((s) => s.id)).toEqual(['a']);
  });

  it('drops corrupt entries and repairs out-of-range values', () => {
    storage.set(
      SESSIONS_KEY,
      JSON.stringify({
        version: 1,
        sessions: [
          log('ok', iso(NOW - DAY), { intention: '  settle  ' }),
          { ...log('bad-module', iso(NOW)), moduleId: 'm9-nope' },
          { ...log('bad-time', 'not-a-date') },
          { ...log('bad-duration', iso(NOW)), durationSec: -5 },
          {
            ...log('bad-metric', iso(NOW)),
            metrics: { grounding: 'warm', palmWarmth: 3, breathEase: 3, stillnessDepth: 3 },
          },
          {
            ...log('clamped', iso(NOW), { recallAnchor: '   ' }),
            metrics: { grounding: 9, palmWarmth: -2, breathEase: 3.4, stillnessDepth: 2.6 },
          },
          { ...log('missing-metrics', iso(NOW)), metrics: undefined },
        ],
      }),
    );

    const sessions = loadSessions();
    expect(sessions.map((s) => s.id)).toEqual(['ok', 'clamped']);
    expect(sessions[0].intention).toBe('settle');
    expect(sessions[1].metrics).toEqual({ grounding: 5, palmWarmth: 1, breathEase: 3, stillnessDepth: 3 });
    expect(sessions[1].recallAnchor).toBeUndefined();
  });

  it('dedupes by id, sorts by time, and bounds the log', () => {
    storage.set(
      SESSIONS_KEY,
      JSON.stringify({
        version: 1,
        sessions: [
          log('a', iso(NOW), { intention: 'newer' }),
          log('b', iso(NOW - 2 * DAY)),
          log('a', iso(NOW - DAY), { intention: 'older first' }),
        ],
      }),
    );
    const sessions = loadSessions();
    expect(sessions.map((s) => s.id)).toEqual(['b', 'a']);
    // the last occurrence of an id in the stored list wins
    expect(sessions[1].intention).toBe('older first');
  });

  it('refuses to overwrite a store written by a newer app', () => {
    const raw = '{"version":2,"sessions":[{"id":"future"}]}';
    storage.set(SESSIONS_KEY, raw);
    expect(loadSessions()).toEqual([]);
    expect(saveSessions([log('a', iso(NOW))])).toBe(false);
    expect(storage.get(SESSIONS_KEY)).toBe(raw);

    storage.delete(SESSIONS_KEY);
    expect(saveSessions([log('a', iso(NOW))])).toBe(true);
  });

  it('recovers malformed JSON with a valid save', () => {
    storage.set(SESSIONS_KEY, '{broken');
    expect(loadSessions()).toEqual([]);
    expect(saveSessions([log('a', iso(NOW))])).toBe(true);
    expect(JSON.parse(storage.get(SESSIONS_KEY)!).sessions).toHaveLength(1);
  });

  it('reports a failed storage write', () => {
    window.localStorage.setItem = () => {
      throw new Error('quota');
    };
    expect(saveSessions([log('a', iso(NOW))])).toBe(false);
  });

  it('is a safe no-op without a window (SSR)', () => {
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true });
    expect(loadSessions()).toEqual([]);
    expect(saveSessions([log('a', iso(NOW))])).toBe(false);
  });

  it('upserts appended sessions by id', () => {
    expect(appendSession(log('a', iso(NOW - DAY)))).toBe(true);
    expect(appendSession(log('b', iso(NOW)))).toBe(true);
    expect(appendSession(log('a', iso(NOW - DAY), { intention: 'again' }))).toBe(true);

    const sessions = loadSessions();
    expect(sessions.map((s) => s.id)).toEqual(['a', 'b']);
    expect(sessions[0].intention).toBe('again');
  });
});

describe('sacramental recall anchor', () => {
  it('finds the newest sacramental session with a non-empty anchor', () => {
    const sessions = [
      log('old', iso(NOW - 9 * DAY), { context: 'sacramental-onset', recallAnchor: 'warm palms' }),
      log('baseline', iso(NOW - 2 * DAY), { context: 'baseline', recallAnchor: 'not sacramental' }),
      log('no-anchor', iso(NOW - 4 * DAY), { context: 'sacramental-plateau' }),
      log('new', iso(NOW - 3 * DAY), {
        context: 'sacramental-plateau',
        recallAnchor: '  soft belly  ',
      }),
    ];

    const info = latestSacramentalAnchor(sessions, NOW);
    expect(info?.session.id).toBe('new');
    expect(info?.anchor).toBe('soft belly');
    expect(info?.daysAgo).toBe(3);
  });

  it('returns undefined when no sacramental anchor exists', () => {
    expect(latestSacramentalAnchor([log('a', iso(NOW))], NOW)).toBeUndefined();
  });
});

describe('weekly state transfer', () => {
  it('aggregates the seven local days ending today', () => {
    const sessions = [
      log('today', iso(NOW), { context: 'baseline' }),
      log('yesterday', iso(NOW - DAY), {
        context: 'sacramental-plateau',
        recallAnchor: 'rooted',
      }),
      log('two-days', iso(NOW - 2 * DAY), { context: 'integration' }),
      log('too-old', iso(NOW - 8 * DAY), { context: 'baseline' }),
    ];

    const week = weeklyStateTransfer(sessions, NOW);
    expect(week.days).toHaveLength(7);
    expect(week.days[0].day).toBe(dayKey(NOW - 6 * DAY));
    expect(week.days[6].day).toBe(dayKey(NOW));

    expect(week.days[6]).toMatchObject({ sessions: 1, baselineSessions: 1, practiced: true });
    expect(week.days[5]).toMatchObject({ sessions: 1, sacramentalSessions: 1, practiced: true });
    expect(week.days[4]).toMatchObject({ sessions: 1, baselineSessions: 1, practiced: true });
    expect(week.days[3]).toMatchObject({ sessions: 0, practiced: false });

    expect(week.practicedToday).toBe(true);
    expect(week.baselineDays).toBe(2); // today + the integration two days ago
    expect(week.anchor?.session.id).toBe('yesterday');
    expect(week.daysSinceAnchor).toBe(1);
    expect(week.daysUntilRevisit).toBe(6);
  });

  it('keeps an anchor that predates the window and clamps the revisit', () => {
    const sessions = [
      log('ancient', iso(NOW - 9 * DAY), {
        context: 'sacramental-onset',
        recallAnchor: 'stillness behind the eyes',
      }),
    ];
    const week = weeklyStateTransfer(sessions, NOW);
    expect(week.days.every((day) => day.sessions === 0)).toBe(true);
    expect(week.practicedToday).toBe(false);
    expect(week.anchor?.session.id).toBe('ancient');
    expect(week.daysSinceAnchor).toBe(9);
    expect(week.daysUntilRevisit).toBe(0);
  });

  it('returns seven empty days when nothing has been practised', () => {
    const week = weeklyStateTransfer([], NOW);
    expect(week.days).toHaveLength(7);
    expect(week.baselineDays).toBe(0);
    expect(week.practicedToday).toBe(false);
    expect(week.anchor).toBeUndefined();
    expect(week.daysSinceAnchor).toBeUndefined();
    expect(week.daysUntilRevisit).toBeUndefined();
  });

  it('loads the saved log for the home page and threshold card', () => {
    appendSession(
      log('anchor', iso(NOW - DAY), {
        context: 'sacramental-onset',
        recallAnchor: 'warmth in the lower belly',
      }),
    );

    expect(loadRecallAnchor(NOW)?.anchor).toBe('warmth in the lower belly');
    const week = loadWeeklyStateTransfer(NOW);
    expect(week.anchor?.session.id).toBe('anchor');
    expect(week.days[6].day).toBe(dayKey(NOW));
  });
});
