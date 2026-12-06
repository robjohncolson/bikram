import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import QigongPlayer, {
  AUDIO_MODE_ORDER,
  SETTLE_CYCLE,
  advanceBuffer,
  advanceElapsed,
  applyComfortKey,
  figureBreathFor,
  formDurationSec,
  formatClock,
  haloScale,
  moduleFormDuration,
  moduleTimeline,
  nextAudioMode,
  practiceKeepsAwake,
  practiceLaunchFromSearch,
  repProgressLabel,
  timelineAt,
  transitionBufferSec,
} from './QigongPlayer';
import { breathPhaseAt } from './rigBridge';
import { ONSET_WARMUP, getCourseModule } from './course';
import { audioModeForStyle, openingSettings, thresholdDefaults } from './ThresholdModal';
import type { BreathPhase } from './rigBridge';
import { COURSE_MODULES } from './course';
import { getQigongForm } from './forms';
import type { QigongForm } from './types';

const form = (id: string): QigongForm => {
  const found = getQigongForm(id);
  if (!found) throw new Error(`missing form ${id}`);
  return found;
};

const breath = (phaseName: BreathPhase['phaseName'], progress = 0, rep = 0): BreathPhase => ({
  phaseName,
  progress,
  normalizedPhase: 0,
  rep,
});

describe('player timing', () => {
  it('measures a stillness hold and a cycle from its own breath', () => {
    expect(formDurationSec(form('wuji-stance'))).toBe(120);
    expect(moduleFormDuration(COURSE_MODULES[0], form('wuji-stance'))).toBe(120);
    expect(moduleFormDuration(ONSET_WARMUP, form('wuji-stance'))).toBe(90);
    expect(moduleFormDuration(ONSET_WARMUP, form('zhan-zhuang'))).toBe(180);
    expect(formDurationSec(form('zhan-zhuang'))).toBe(180);
    expect(formDurationSec(form('sealing-the-qi'))).toBe(60);
    // 9 breaths of 5.5 + 0.7 + 5.5 + 0.7 = 12.4 s
    expect(formDurationSec(form('microcosmic-orbit'))).toBeCloseTo(111.6, 5);
  });

  it('lays a module out as one continuous, monotonic clock', () => {
    const timeline = moduleTimeline(COURSE_MODULES[0]);
    expect(timeline).toHaveLength(COURSE_MODULES[0].formIds.length);
    expect(timeline[0].startSec).toBe(0);
    for (let i = 1; i < timeline.length; i++) {
      expect(timeline[i].startSec).toBeCloseTo(
        timeline[i - 1].startSec + timeline[i - 1].durationSec,
        6,
      );
    }
    for (const module of COURSE_MODULES) {
      const entries = moduleTimeline(module);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) expect(entry.durationSec).toBeGreaterThan(0);
    }
  });

  it('resolves an instant to the form that owns it', () => {
    const timeline = moduleTimeline(COURSE_MODULES[0]);
    const first = timeline[0];

    expect(timelineAt(timeline, 0)).toMatchObject({
      index: 0,
      formElapsedSec: 0,
      complete: false,
    });
    expect(timelineAt(timeline, -5)).toMatchObject({ index: 0, formElapsedSec: 0 });

    // Exactly on a boundary belongs to the incoming form.
    expect(timelineAt(timeline, first.durationSec)).toMatchObject({
      index: 1,
      formElapsedSec: 0,
    });
    expect(timelineAt(timeline, first.durationSec + 10)).toMatchObject({
      index: 1,
      formElapsedSec: 10,
    });

    const last = timeline[timeline.length - 1];
    const total = last.startSec + last.durationSec;
    const done = timelineAt(timeline, total + 30);
    expect(done.complete).toBe(true);
    expect(done.index).toBe(timeline.length);
    expect(done.elapsedSec).toBeCloseTo(total, 6);

    expect(timelineAt([], 10)).toMatchObject({ index: 0, complete: true });
  });

  it('advances the clock without running past the module', () => {
    expect(advanceElapsed(1, 0.5, 10)).toBe(1.5);
    expect(advanceElapsed(9.8, 0.5, 10)).toBe(10);
    expect(advanceElapsed(2, -3, 10)).toBe(2);
    expect(advanceElapsed(2, Number.NaN, 10)).toBe(2);
    expect(advanceElapsed(2, 1, 0)).toBe(0);
  });

  it('formats the countdown and the rep label', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(3599)).toBe('59:59');
    expect(formatClock(-4)).toBe('0:00');

    expect(repProgressLabel(form('shaking-nine-gates'), breath('inhale', 0, 2), 0)).toBe(
      'Rep 3 of 7',
    );
    expect(repProgressLabel(form('shaking-nine-gates'), breath('inhale', 0, 99), 0)).toBe(
      'Rep 7 of 7',
    );
    expect(repProgressLabel(form('wuji-stance'), breath('exhale'), 120)).toBe('2:00 remaining');
  });
});

describe('breath and sound helpers', () => {
  it('settles the halo at both turns and widens it at the peak inhale', () => {
    expect(haloScale(0)).toBeCloseTo(0.82, 6);
    expect(haloScale(0.5)).toBeCloseTo(1.12, 6);
    expect(haloScale(1)).toBeCloseTo(0.82, 6);
    expect(haloScale(0.25)).toBeCloseTo(haloScale(0.75), 6);
    expect(haloScale(Number.NaN)).toBeCloseTo(0.82, 6);
  });

  it('maps the four breath stretches onto the figure two-phase breath', () => {
    expect(figureBreathFor(breath('inhale', 0.4))).toEqual({ phase: 'inhale', progress: 0.4 });
    expect(figureBreathFor(breath('top-pause', 0.9))).toEqual({ phase: 'inhale', progress: 1 });
    expect(figureBreathFor(breath('exhale', 0.25))).toEqual({ phase: 'exhale', progress: 0.25 });
    expect(figureBreathFor(breath('bottom-pause', 0.9))).toEqual({ phase: 'exhale', progress: 1 });
  });

  it('cycles the three sound modes and wraps', () => {
    expect(AUDIO_MODE_ORDER).toHaveLength(3);
    let mode = AUDIO_MODE_ORDER[0];
    for (let step = 1; step < AUDIO_MODE_ORDER.length; step++) {
      mode = nextAudioMode(mode);
      expect(mode).toBe(AUDIO_MODE_ORDER[step]);
    }
    expect(nextAudioMode(mode)).toBe(AUDIO_MODE_ORDER[0]);
  });

  it('opens weekday modules in rehearsal and the onset warmup in familiar flow', () => {
    expect(thresholdDefaults(COURSE_MODULES[0])).toMatchObject({
      styleMode: 'rehearsal',
      audioMode: 'chimes-and-sparse-voice',
      showEnergyOverlay: true,
    });
    expect(thresholdDefaults(ONSET_WARMUP)).toMatchObject({
      styleMode: 'familiar-flow',
      audioMode: 'chimes-only',
      showEnergyOverlay: false,
    });
    expect(audioModeForStyle('rehearsal')).toBe('chimes-and-sparse-voice');
    expect(openingSettings(ONSET_WARMUP, 'rehearsal').styleMode).toBe('rehearsal');
    expect(getCourseModule('m0-onset-warmup')).toBe(ONSET_WARMUP);
  });
});

describe('SSR', () => {
  it('opens on the threshold card for a known module', () => {
    const html = renderToStaticMarkup(<QigongPlayer moduleId="m1-rooting" />);
    expect(html).toContain('Before you begin');
    expect(html).toContain('Rooting');
    expect(html).toContain('qg-modal-layer');
  });

  it('falls back to the first module for an unknown id', () => {
    const html = renderToStaticMarkup(<QigongPlayer moduleId="not-a-module" />);
    expect(html).toContain('Before you begin');
    expect(html).toContain('Rooting');
  });

  it('renders the practicing stage, its form, overlay placeholder and controls', () => {
    const html = renderToStaticMarkup(
      <QigongPlayer moduleId="m2-upper-brocades" autoStart />,
    );
    expect(html).toContain('Wuji Stance');
    expect(html).toContain('Wú Jí Zhàn Zhuāng');
    expect(html).toContain('Form 1 of 9');
    expect(html).toContain('Preparing the figure');
    expect(html).toContain('data-energy-overlay');
    expect(html).toContain('Pause');
    expect(html).toContain('Skip form');
    expect(html).toContain('Chimes + voice');
    expect(html).toContain('Ren Mai');
    expect(html).toContain('soft fall of weight');
    expect(html).toContain('Practice style: Rehearsal');
    expect(html).toContain('Overlay');
    expect(html).toContain('Leave');
    expect(html).toContain('remaining');
    expect(html).not.toContain('Before you begin');
  });

  it('opens the onset warmup on familiar flow, with the softer-stance reminder', () => {
    const html = renderToStaticMarkup(<QigongPlayer moduleId="m0-onset-warmup" />);
    expect(html).toContain('3:00 AM Onset Warmup');
    expect(html).toContain('Keep stances softer than usual; keep breath smooth and unforced.');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Familiar flow');
  });

  it('renders the onset stage as a dim, chime-only HUD', () => {
    const html = renderToStaticMarkup(
      <QigongPlayer moduleId="m0-onset-warmup" autoStart />,
    );
    expect(html).toContain('data-style="familiar-flow"');
    expect(html).toContain('Wuji Stance');
    expect(html).not.toContain('Wú Jí');
    expect(html).not.toContain('Ren Mai');
    expect(html).not.toContain('Stand as though suspended');
    expect(html).not.toContain('Form 1 of');
    expect(html).not.toContain('data-energy-overlay');
    expect(html).toContain('Chimes only');
    expect(html).toContain('Practice style: Familiar flow');
  });
});

describe('one-tap launch', () => {
  it('reads the familiar-flow onset query without typing', () => {
    expect(
      practiceLaunchFromSearch(
        '?autostart=1&style=familiar-flow&mode=familiar-flow&audio=chimes-only&context=sacramental-onset',
      ),
    ).toEqual({
      autoStart: true,
      styleMode: 'familiar-flow',
      audioMode: 'chimes-only',
      context: 'sacramental-onset',
    });
  });

  it('ignores unknown values and never throws on garbage', () => {
    expect(practiceLaunchFromSearch('autostart=0&audio=nope')).toEqual({ autoStart: false });
    expect(() => practiceLaunchFromSearch('not a query')).not.toThrow();
    expect(practiceLaunchFromSearch('not a query').autoStart).toBe(false);
  });

  it('opens straight into the HUD from a complete launch query', () => {
    const html = renderToStaticMarkup(
      <QigongPlayer
        moduleId="m0-onset-warmup"
        launchSearch="autostart=1&style=familiar-flow&audio=chimes-only&context=sacramental-onset"
      />,
    );
    expect(html).not.toContain('Before you begin');
    expect(html).toContain('data-style="familiar-flow"');
    expect(html).toContain('Chimes only');
    expect(html).toContain('data-dim="false"');
    expect(html).toContain('data-settled="false"');
    expect(html).toContain('>Dim<');
    expect(html).toContain('>Settle<');
  });

  it('still opens the threshold card when the query does not autostart', () => {
    const html = renderToStaticMarkup(
      <QigongPlayer moduleId="m0-onset-warmup" launchSearch="style=familiar-flow" />,
    );
    expect(html).toContain('Before you begin');
  });
});

describe('transition buffer', () => {
  it('holds a longer still frame in familiar flow', () => {
    expect(transitionBufferSec('familiar-flow')).toBe(7);
    expect(transitionBufferSec('rehearsal')).toBe(4);
  });

  it('counts the buffer down to the next form', () => {
    const first = advanceBuffer(7, 0.5);
    expect(first).toBe(6.5);
    expect(advanceBuffer(first, 6.5)).toBe(0);
    expect(advanceBuffer(0.2, 0.5)).toBeLessThanOrEqual(0);
    expect(advanceBuffer(Number.NaN, Number.NaN)).toBe(0);
  });
});

describe('comfort keys and wake lock', () => {
  it('toggles dim and settle independently from either case', () => {
    const start = { dimmed: false, settled: false };
    expect(applyComfortKey(start, 'd')).toEqual({ dimmed: true, settled: false });
    expect(applyComfortKey({ dimmed: true, settled: false }, 'D')).toEqual({
      dimmed: false,
      settled: false,
    });
    expect(applyComfortKey(start, 's')).toEqual({ dimmed: false, settled: true });
    expect(applyComfortKey({ dimmed: false, settled: true }, 'S')).toEqual({
      dimmed: false,
      settled: false,
    });
    expect(applyComfortKey({ dimmed: false, settled: true }, 'd')).toEqual({
      dimmed: true,
      settled: true,
    });
    expect(applyComfortKey(start, 'x')).toBeNull();
  });

  it('keeps the screen awake only during a live or settled practice', () => {
    expect(practiceKeepsAwake('practicing', false, { dimmed: true, settled: false })).toBe(true);
    expect(practiceKeepsAwake('practicing', false, { dimmed: false, settled: true })).toBe(true);
    expect(practiceKeepsAwake('practicing', false, { dimmed: false, settled: false })).toBe(false);
    expect(practiceKeepsAwake('debrief', true, { dimmed: true, settled: true })).toBe(false);
    expect(practiceKeepsAwake('threshold', true, { dimmed: false, settled: false })).toBe(false);
  });
});

describe('the settle breath', () => {
  it('is a long, quiet 4-in / 6-out with no pauses', () => {
    expect(SETTLE_CYCLE.inhaleSec).toBe(4);
    expect(SETTLE_CYCLE.exhaleSec).toBe(6);
    expect(SETTLE_CYCLE.topPauseSec).toBe(0);
    expect(SETTLE_CYCLE.bottomPauseSec).toBe(0);
    expect(breathPhaseAt(0, SETTLE_CYCLE).phaseName).toBe('inhale');
    expect(breathPhaseAt(4, SETTLE_CYCLE).phaseName).toBe('exhale');
    expect(breathPhaseAt(10, SETTLE_CYCLE)).toMatchObject({ phaseName: 'inhale', rep: 1 });
  });
});
