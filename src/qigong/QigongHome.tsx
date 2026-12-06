import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { GeoCoords, QigongSessionLog } from './types';
import type { BikramClassMark, StateTransferDay } from './storage';
import { dayKey, loadBikramClasses, loadSessions, weeklyStateTransfer } from './storage';
import { COURSE_MODULES, resolveCourseModule } from './course';
import { SaturdayArcCard } from './SaturdayArcCard';
import './qigong.css';
import './QigongHome.css';

/**
 * The Qigong landing page.
 *
 * It leads with the weekly state-transfer loop rather than a catalogue:
 * the most recent sacramental anchor and its one-line recall quote, then a
 * seven-day strip that shows which days carried that sensation into sober
 * baseline practice and how close the next weekly revisit is. Below that
 * sit the two entry points a practitioner actually uses (a short daily
 * baseline, the full ceremonial arc) and the four-module course.
 *
 * The page is deliberately read-only: starting a module navigates to the
 * practice player, which owns the threshold card, audio and persistence.
 * Sessions are loaded from `qigong.sessions.v1` when the parent does not
 * supply them, so the same component renders in SSR/tests with pure props.
 */

export interface QigongHomeProps {
  /** Fixed history, for tests and server rendering; defaults to the saved log. */
  sessions?: readonly QigongSessionLog[];
  /** Fixed clock (epoch ms), for tests; defaults to `Date.now()`. */
  now?: number;
  /** Completed Bikram classes for the strip. Defaults to the trainer journal. */
  bikramClasses?: readonly BikramClassMark[];
  /** Sunrise coordinates for the Saturday arc. Defaults to the saved location. */
  location?: GeoCoords;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** "today" / "yesterday" / "3 days ago" for the anchor banner. */
function anchorAge(daysAgo: number): string {
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  return `${daysAgo} days ago`;
}

/** Where the next weekly ceremony sits, in plain language. */
function revisitLabel(daysUntilRevisit: number | undefined): string {
  if (daysUntilRevisit === undefined) return 'No weekly rhythm yet — the first anchor sets it.';
  if (daysUntilRevisit <= 0) return 'The weekly revisit is due — return to the same forms.';
  if (daysUntilRevisit === 1) return 'Next weekly revisit in 1 day.';
  return `Next weekly revisit in ${daysUntilRevisit} days.`;
}

/** A human completion count that never says "1 times". */
function completionLabel(count: number): string {
  if (count <= 0) return 'Not yet practised';
  if (count === 1) return 'Completed once';
  return `Completed ${count} times`;
}

/** The spoken/aria description of one day in the strip. */
function dayDescription(day: StateTransferDay, isToday: boolean, bikramCount: number): string {
  const date = new Date(day.startMs);
  const label = `${WEEKDAYS_LONG[date.getDay()]} ${date.getMonth() + 1}/${date.getDate()}`;
  const marks: string[] = [];
  if (day.baselineSessions > 0) {
    marks.push(`${day.baselineSessions} baseline session${day.baselineSessions === 1 ? '' : 's'}`);
  }
  if (day.sacramentalSessions > 0) {
    marks.push(
      `${day.sacramentalSessions} sacramental session${day.sacramentalSessions === 1 ? '' : 's'}`,
    );
  }
  const practice = marks.length > 0 ? marks.join(', ') : 'no practice';
  const extras: string[] = [];
  if (day.qigongSessions > 0) extras.push(`${day.qigongSessions} qigong`);
  if (bikramCount > 0) extras.push(`${bikramCount} bikram`);
  if (day.dawnSessions > 0) extras.push(`${day.dawnSessions} dawn`);
  const more = extras.length > 0 ? ` · ${extras.join(', ')}` : '';
  return `${label}${isToday ? ' (today)' : ''}: ${practice}${more}`;
}

export function QigongHome({ sessions, now, bikramClasses, location }: QigongHomeProps) {
  const [history] = useState<readonly QigongSessionLog[]>(() => sessions ?? loadSessions());
  const [at] = useState<number>(() => now ?? Date.now());
  const [bikramMarks] = useState<readonly BikramClassMark[]>(() => bikramClasses ?? loadBikramClasses());

  const week = weeklyStateTransfer(history, at);
  const bikramByDay = new Map<string, number>();
  for (const mark of bikramMarks) {
    bikramByDay.set(mark.day, (bikramByDay.get(mark.day) ?? 0) + 1);
  }

  const completions = new Map<string, number>();
  for (const session of history) {
    if (session.moduleId === 'dawn-grounding' || session.sessionKind === 'dawn-grounding') continue;
    completions.set(session.moduleId, (completions.get(session.moduleId) ?? 0) + 1);
  }

  const baselineModule = resolveCourseModule('m1-rooting');
  const ceremonyModule = resolveCourseModule('m4-sacramental-arc');
  const todayIndex = week.days.length - 1;
  const anchorDay = week.anchor ? dayKey(Date.parse(week.anchor.session.timestamp)) : undefined;

  return (
    <div className="sanctuary-root qg-home">
      <div className="qg-home-shell">
        <header className="qg-hero">
          <p className="qg-eyebrow">Qigong · weekly state transfer</p>
          <h1 className="qg-hero-title">Carry the stillness into the week.</h1>
          <p className="qg-hero-lede">
            One long sacramental ceremony anchors the subtle-body cues; shorter sober sessions
            return to the same sensations in ordinary waking life. Nothing is forced — the week
            simply remembers what the ceremony found.
          </p>
        </header>

        <section className="qg-anchor-band" aria-labelledby="qg-anchor-title">
          <div className="qg-anchor-copy">
            <p className="qg-eyebrow" id="qg-anchor-title">
              Your sacramental anchor
            </p>
            {week.anchor ? (
              <>
                <blockquote className="qg-anchor-quote">“{week.anchor.anchor}”</blockquote>
                <p className="qg-anchor-meta">
                  Anchor: {anchorAge(week.anchor.daysAgo)} ·{' '}
                  {revisitLabel(week.daysUntilRevisit)}
                </p>
              </>
            ) : (
              <p className="qg-anchor-empty">
                No anchor yet. The first long ceremony sets one physical sensation to return to;
                every baseline session after it begins from there.
              </p>
            )}
          </div>

          <ol className="qg-week" aria-label="The last seven days">
            {week.days.map((day, index) => {
              const date = new Date(day.startMs);
              const isToday = index === todayIndex;
              const bikramCount = bikramByDay.get(day.day) ?? 0;
              const anchorHere = day.sacramentalSessions > 0 || anchorDay === day.day;
              const hasDot =
                anchorHere || day.qigongSessions > 0 || bikramCount > 0 || day.dawnSessions > 0;
              return (
                <li
                  key={day.day}
                  className="qg-day"
                  data-day={day.day}
                  data-today={isToday}
                  data-practiced={day.practiced}
                  data-anchor={anchorDay === day.day}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={dayDescription(day, isToday, bikramCount)}
                >
                  <span className="qg-day-name" aria-hidden="true">
                    {WEEKDAYS[date.getDay()]}
                  </span>
                  <span className="qg-day-num" aria-hidden="true">
                    {date.getDate()}
                  </span>
                  <span className="qg-day-marks" aria-hidden="true">
                    {day.baselineSessions > 0 && (
                      <span className="qg-mark qg-mark--baseline">✓</span>
                    )}
                    {day.sacramentalSessions > 0 && (
                      <span className="qg-mark qg-mark--sacramental">◈</span>
                    )}
                    {!day.practiced && !hasDot && <span className="qg-day-empty">·</span>}
                  </span>
                  <span className="qg-day-dots" aria-hidden="true">
                    {anchorHere && <span className="qg-dot qg-dot--anchor" />}
                    {day.qigongSessions > 0 && <span className="qg-dot qg-dot--qigong" />}
                    {bikramCount > 0 && <span className="qg-dot qg-dot--bikram" />}
                    {day.dawnSessions > 0 && <span className="qg-dot qg-dot--dawn" />}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="qg-week-foot">
            <p className="qg-week-legend">
              <span className="qg-mark qg-mark--baseline" aria-hidden="true">
                ✓
              </span>{' '}
              baseline
              <span className="qg-mark qg-mark--sacramental" aria-hidden="true">
                ◈
              </span>{' '}
              sacramental
              <span className="qg-dot qg-dot--anchor" aria-hidden="true" /> anchor
              <span className="qg-dot qg-dot--qigong" aria-hidden="true" /> qigong
              <span className="qg-dot qg-dot--bikram" aria-hidden="true" /> bikram
              <span className="qg-dot qg-dot--dawn" aria-hidden="true" /> dawn
            </p>
            <p className="qg-week-summary">
              {week.baselineDays} baseline {week.baselineDays === 1 ? 'day' : 'days'} this week ·{' '}
              {week.practicedToday ? 'today is marked' : 'today is still open'}
            </p>
          </div>
        </section>

        <SaturdayArcCard now={at} location={location} />

        <section className="qg-launchers" aria-label="Quick launchers">
          <Link className="qg-launch qg-launch--baseline" to={`/qigong/practice/${baselineModule.id}`}>
            <span className="qg-eyebrow">Daily baseline</span>
            <span className="qg-launch-title">{baselineModule.title}</span>
            <span className="qg-launch-desc">{baselineModule.somaticCheckpoint}</span>
            <span className="qg-launch-meta">
              ~{baselineModule.estimatedMinutes} min · Module {baselineModule.order}
            </span>
            <span className="qg-launch-go">Begin →</span>
          </Link>
          <Link className="qg-launch qg-launch--ceremony" to={`/qigong/practice/${ceremonyModule.id}`}>
            <span className="qg-eyebrow">Full ceremony</span>
            <span className="qg-launch-title">{ceremonyModule.title}</span>
            <span className="qg-launch-desc">{ceremonyModule.somaticCheckpoint}</span>
            <span className="qg-launch-meta">
              ~{ceremonyModule.estimatedMinutes} min · Module {ceremonyModule.order}
            </span>
            <span className="qg-launch-go">Begin →</span>
          </Link>
        </section>

        <section className="qg-course-section" aria-labelledby="qg-course-title">
          <header className="qg-section-head">
            <p className="qg-eyebrow">The course</p>
            <h2 className="qg-section-title" id="qg-course-title">
              Four modules, one arc
            </h2>
            <p className="qg-section-lede">
              Start where the week finds you: a short sober baseline, the first brocades, the full
              eight, or the long ceremonial sequence with the Microcosmic Orbit.
            </p>
          </header>

          <ol className="qg-course">
            {COURSE_MODULES.map((module) => (
              <li className="qg-module" key={module.id}>
                <div className="qg-module-top">
                  <span className="qg-module-order">Module {module.order}</span>
                  <span className="qg-module-duration">~{module.estimatedMinutes} min</span>
                </div>
                <h3 className="qg-module-title">{module.title}</h3>
                <p className="qg-module-sub">{module.subtitle}</p>
                <p className="qg-module-checkpoint">
                  <span className="qg-module-checkpoint-label">Notice</span>{' '}
                  {module.somaticCheckpoint}
                </p>
                <div className="qg-module-foot">
                  <span className="qg-module-count">
                    {completionLabel(completions.get(module.id) ?? 0)}
                  </span>
                  <Link
                    className="qg-btn qg-btn--primary qg-module-start"
                    to={`/qigong/practice/${module.id}`}
                  >
                    Start practice
                  </Link>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <p className="qg-inspector-link">
          <Link to="/qigong/preview">Pose Inspector</Link>
        </p>

        <section className="qg-doors-section" aria-labelledby="qg-doors-title">
          <h2 className="qg-section-title qg-doors-title" id="qg-doors-title">
            Other practices
          </h2>
          <nav className="qg-doors" aria-label="Other practices">
            <Link className="qg-door" to="/bikram">
              <span className="qg-eyebrow">26 &amp; 2</span>
              <span className="qg-door-title">The hot sequence</span>
              <span className="qg-door-desc">
                The classic 26-posture Bikram class, paced breath by breath.
              </span>
              <span className="qg-door-go">Open →</span>
            </Link>
            <Link className="qg-door" to="/library">
              <span className="qg-eyebrow">Library</span>
              <span className="qg-door-title">Posture study</span>
              <span className="qg-door-desc">
                Fifty-six asanas with lineage notes, live figures and practice pages.
              </span>
              <span className="qg-door-go">Open →</span>
            </Link>
          </nav>
        </section>
      </div>
    </div>
  );
}
