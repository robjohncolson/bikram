import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { QigongHome } from './QigongHome';
import { DEFAULT_LOCATION, dayKey } from './storage';
import type { BikramClassMark } from './storage';
import { formatLocalTime, getSunriseTime } from './sunrise';
import type { QigongSessionLog } from './types';

// Local noon, so calendar-day arithmetic never straddles midnight in any zone.
const NOW = new Date(2026, 7, 27, 12, 0, 0).getTime();
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

function log(
  id: string,
  at: number,
  moduleId: QigongSessionLog['moduleId'],
  context: QigongSessionLog['context'],
  extra: Partial<QigongSessionLog> = {},
): QigongSessionLog {
  return {
    id,
    timestamp: iso(at),
    moduleId,
    context,
    intention: '',
    durationSec: 1200,
    metrics: { grounding: 3, palmWarmth: 3, breathEase: 3, stillnessDepth: 3 },
    somaticNotes: '',
    ...extra,
  };
}

function renderHome(sessions: readonly QigongSessionLog[] = []) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <QigongHome sessions={sessions} now={NOW} />
    </MemoryRouter>,
  );
}

const HISTORY: readonly QigongSessionLog[] = [
  log('anchor', NOW - 3 * DAY, 'm4-sacramental-arc', 'sacramental-plateau', {
    recallAnchor: '  warmth in the lower belly  ',
  }),
  log('two-days', NOW - 2 * DAY, 'm1-rooting', 'integration'),
  log('yesterday', NOW - DAY, 'm1-rooting', 'baseline'),
  log('today', NOW, 'm1-rooting', 'baseline'),
];

describe('QigongHome', () => {
  it('renders the weekly state-transfer strip as seven labelled days', () => {
    const html = renderHome(HISTORY);
    expect((html.match(/data-day="/g) ?? []).length).toBe(7);
    expect(html).toContain('aria-label="Thursday 8/27 (today): 1 baseline session · 1 qigong"');
    expect(html).toContain('aria-current="date"');
    expect(html).toContain('class="qg-mark qg-mark--baseline"');
    expect(html).toContain('class="qg-mark qg-mark--sacramental"');
  });

  it('leads with the latest sacramental recall anchor and its age', () => {
    const html = renderHome(HISTORY);
    expect(html).toContain('warmth in the lower belly');
    expect(html).toContain('Anchor: 3 days ago');
    expect(html).toContain('Next weekly revisit in 4 days.');
    // exactly one day is highlighted as the anchor day
    expect((html.match(/data-anchor="true"/g) ?? []).length).toBe(1);
  });

  it('explains the open week before the first anchor exists', () => {
    const html = renderHome();
    expect(html).toContain('No anchor yet.');
    expect(html).toContain('0 baseline days this week');
    expect(html).toContain('today is still open');
    expect(html).not.toContain('data-anchor="true"');
  });

  it('offers the daily baseline and full ceremony launchers', () => {
    const html = renderHome(HISTORY);
    expect(html).toContain('href="/qigong/practice/m1-rooting"');
    expect(html).toContain('href="/qigong/practice/m4-sacramental-arc"');
    expect(html).toContain('Daily baseline');
    expect(html).toContain('Full ceremony');
    expect(html).toContain('~20 min');
    expect(html).toContain('~50 min');
  });

  it('lists all four modules with durations, checkpoints and completion counts', () => {
    const html = renderHome(HISTORY);
    for (const id of ['m1-rooting', 'm2-upper-brocades', 'm3-full-brocades', 'm4-sacramental-arc']) {
      expect(html).toContain(`href="/qigong/practice/${id}"`);
    }
    expect(html).toContain('Rooting &amp; Listening');
    expect(html).toContain('The Sacramental Arc &amp; Microcosmic Orbit');
    expect(html).toContain('~25 min');
    expect(html).toContain('~35 min');
    expect(html).toContain('Completed 3 times');
    expect(html).toContain('Completed once');
    expect(html).toContain('Notice');
    expect((html.match(/>Start practice</g) ?? []).length).toBe(4);
  });

  it('keeps clean doorways to the hot sequence and the posture library', () => {
    const html = renderHome();
    expect(html).toContain('href="/bikram"');
    expect(html).toContain('href="/library"');
    expect(html).toContain('The hot sequence');
    expect(html).toContain('Posture study');
  });

  it('shows the Saturday arc and unified dots without counting dawn as a course module', () => {
    const sessions = [
      log('today', NOW, 'm1-rooting', 'baseline'),
      log('dawn', NOW, 'dawn-grounding', 'integration', { sessionKind: 'dawn-grounding' }),
    ];
    const bikram: BikramClassMark[] = [
      {
        startedAt: NOW - 80 * 60_000,
        endedAt: NOW,
        day: dayKey(NOW),
        program: 'full',
      },
    ];
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <QigongHome
          sessions={sessions}
          now={NOW}
          bikramClasses={bikram}
          location={DEFAULT_LOCATION}
        />
      </MemoryRouter>,
    );
    const todayAt = html.indexOf('data-today="true"');
    const today = html.slice(todayAt, html.indexOf('</li>', todayAt));
    expect(today).toContain('qg-dot--qigong');
    expect(today).toContain('qg-dot--bikram');
    expect(today).toContain('qg-dot--dawn');
    expect(today).toContain('class="qg-mark qg-mark--baseline"');
    expect(today).toContain('1 qigong, 1 bikram, 1 dawn');
    expect(html).toContain('Saturday Ritual Arc');
    expect(html).toContain('href="/qigong/practice/m0-onset-warmup?style=familiar-flow"');
    expect(html).toContain('href="/qigong/dawn"');
    expect(html).toContain('3:00 AM');
    expect(html).toContain('3:45 AM');
    expect(html).toContain('5:15 AM');
    expect(html).toContain('Mid-Morning');
    expect(html).toContain('Threshold, Hydration &amp; Qigong Onset');
    expect(html).toContain('80-min Bikram 26 &amp; 2');
    expect(html).toContain('Refuel, Shower &amp; Guitar Bridge');
    expect(html).toContain('Walk &amp; Exploratory Flow');
    expect(html).toContain('Edit sunrise location');
    expect(html).toContain('Wakefield, MA');
    const sunrise = formatLocalTime(
      getSunriseTime(new Date(NOW), DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lon),
    );
    expect(sunrise.length).toBeGreaterThan(0);
    expect(html).toContain(sunrise);
    expect(html).toContain('Water + electrolytes upon waking');
    expect((html.match(/>Start practice</g) ?? []).length).toBe(4);
    expect(html).toContain('Completed once');
    expect(html).not.toContain('Completed 2 times');
  });

  it('renders without browser storage, so the page is SSR-safe', () => {
    // The default-history path reads localStorage; in the node test
    // environment there is no window, so it must degrade to an empty week.
    expect(typeof window).toBe('undefined');
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <QigongHome now={NOW} />
      </MemoryRouter>,
    );
    expect((html.match(/data-day="/g) ?? []).length).toBe(7);
    expect(html).toContain('Not yet practised');
  });
});
