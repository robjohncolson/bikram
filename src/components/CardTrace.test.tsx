import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardHit } from '../storage';
import { CardTrace } from './CardTrace';

const baseHit: CardHit = {
  id: 'hit-1',
  runId: 'run-1',
  dateKey: '2026-12-29',
  startedAt: Date.parse('2026-12-29T14:00:00'),
  completedAt: Date.parse('2026-12-29T14:02:00'),
  durationSec: 120,
  poseId: 'half-moon',
  poseOrder: 2,
  sets: 2,
  pace: 6,
  mode: 'card',
  segments: [
    { index: 0, label: 'First set', kind: 'set', startSec: 0, endSec: 60, recommendedBreaths: 5, breathSec: 12, isPulse: false },
    { index: 1, label: 'Rest', kind: 'rest', startSec: 60, endSec: 80, recommendedBreaths: 2, breathSec: 10, isPulse: false },
  ],
};

describe('CardTrace', () => {
  it('renders full HR + breath SVG trace and summary', () => {
    const html = renderToStaticMarkup(
      <CardTrace
        hit={{
          ...baseHit,
          hrSamples: [
            { tSec: 0, bpm: 82 },
            { tSec: 50, bpm: 116 },
            { tSec: 80, bpm: 89 },
          ],
          hrSummary: {
            startBpm: 82,
            peakBpm: 116,
            minBpm: 82,
            endBpm: 89,
            recoveryDropBpm: 27,
            sampleCount: 3,
            hasRrIntervals: false,
            contactQuality: 'good',
          },
          breathEvents: [
            { tSec: 10, segmentIndex: 0, kind: 'cycle', phase: 'inhale', durationSec: 3.0, confidence: 'clear' },
            { tSec: 16, segmentIndex: 0, kind: 'cycle', phase: 'exhale', durationSec: 3.2, confidence: 'clear' },
          ],
          breathSummary: {
            heardCount: 6,
            recommendedCount: 7,
            confidence: 'clear',
            micSource: 'built-in',
            cueGated: false,
          },
        }}
        label="Hit #3"
      />,
    );

    expect(html).toContain('Hit #3');
    expect(html).toContain('~6/7 breaths');
    expect(html).toContain('HR 82 → 116 → 89');
    expect(html).toContain('−27 rest');
    expect(html).toContain('<polyline');
    expect(html).toContain('ct-band-rest');
    expect(html).toContain('ct-breath-band');
    expect(html).toContain('data-phase="inhale"');
    expect(html).toContain('data-phase="exhale"');
  });

  it('renders HR-only and breath-only cleanly', () => {
    const hrOnly = renderToStaticMarkup(
      <CardTrace
        hit={{
          ...baseHit,
          hrSamples: [{ tSec: 10, bpm: 95 }],
          hrSummary: {
            startBpm: 95,
            peakBpm: 95,
            minBpm: 95,
            endBpm: 95,
            sampleCount: 1,
            hasRrIntervals: false,
            contactQuality: 'good',
          },
        }}
      />,
    );
    expect(hrOnly).toContain('ct-hr-dot');
    expect(hrOnly).toContain('HR 95 → 95 → 95');

    const breathOnly = renderToStaticMarkup(
      <CardTrace
        hit={{
          ...baseHit,
          breathEvents: [{ tSec: 10, segmentIndex: 0, kind: 'cycle', phase: 'inhale', confidence: 'faint' }],
          breathSummary: {
            heardCount: 4,
            recommendedCount: 7,
            confidence: 'faint',
            micSource: 'built-in',
            cueGated: false,
          },
        }}
      />,
    );
    expect(breathOnly).toContain('~4/7 breaths (faint)');
    expect(breathOnly).not.toContain('<polyline');
  });

  it('omits SVG when no sensor data was recorded and tags partial check-outs', () => {
    const html = renderToStaticMarkup(<CardTrace hit={baseHit} />);
    expect(html).toContain('2:00 logged');
    expect(html).not.toContain('<svg');

    const partialWithPlan = renderToStaticMarkup(
      <CardTrace hit={{ ...baseHit, durationSec: 45, completed: false, plannedDurationSec: 120 }} />,
    );
    expect(partialWithPlan).toContain('45s of 2:00 · partial');
    expect(partialWithPlan).toContain('45s of 2:00 logged');

    const partialNoPlan = renderToStaticMarkup(
      <CardTrace hit={{ ...baseHit, durationSec: 45, completed: false }} />,
    );
    expect(partialNoPlan).toContain('45s · partial');
    expect(partialNoPlan).toContain('45s logged');
  });

  it('overlays previousHit HR trace on a shared Y-axis with a calm field note', () => {
    const prevHit: CardHit = {
      ...baseHit,
      id: 'hit-0',
      dateKey: '2026-12-28',
      startedAt: Date.parse('2026-12-28T09:00:00'),
      completedAt: Date.parse('2026-12-28T09:02:00'),
      durationSec: 120,
      hrSamples: [
        { tSec: 0, bpm: 90 },
        { tSec: 60, bpm: 130 },
        { tSec: 120, bpm: 100 },
      ],
      hrSummary: {
        startBpm: 90,
        peakBpm: 130,
        minBpm: 90,
        endBpm: 100,
        sampleCount: 3,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
      breathSummary: {
        heardCount: 5,
        recommendedCount: 7,
        confidence: 'clear',
        micSource: 'built-in',
        cueGated: false,
      },
    };
    const currentHit: CardHit = {
      ...baseHit,
      hrSamples: [
        { tSec: 0, bpm: 78 },
        { tSec: 60, bpm: 110 },
        { tSec: 120, bpm: 84 },
      ],
      hrSummary: {
        startBpm: 78,
        peakBpm: 110,
        minBpm: 78,
        endBpm: 84,
        sampleCount: 3,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
    };

    const html = renderToStaticMarkup(<CardTrace hit={currentHit} previousHit={prevHit} />);
    expect(html).toContain('ct-hr-prev-line');
    expect(html).toContain('ct-hr-line');
    expect(html).toContain('ct-prev-note');
    expect(html).toContain('Prev · ');
    expect(html).toContain('~5/7 breaths');
    expect(html).toContain('HR 90 → 130 → 100');

    // Previous trace renders before current trace so current sits on top
    expect(html.indexOf('ct-hr-prev-line')).toBeLessThan(html.indexOf('ct-hr-line'));

    // Shared Y-axis means distinct BPM curves produce distinct polyline coordinates
    const prevPoints = /ct-hr-prev-line" points="([^"]+)"/.exec(html)?.[1];
    const currPoints = /ct-hr-line" points="([^"]+)"/.exec(html)?.[1];
    expect(prevPoints).toBeTruthy();
    expect(currPoints).toBeTruthy();
    expect(prevPoints).not.toBe(currPoints);
  });

  it('renders breath-specific insights on Card 0 and effort/recovery insights on 26 & 2 cards', () => {
    const empty = renderToStaticMarkup(<CardTrace hit={baseHit} />);
    expect(empty).not.toContain('ct-insights');

    const nadiRich = renderToStaticMarkup(
      <CardTrace
        hit={{
          ...baseHit,
          poseId: 'nadi-shodhana',
          poseOrder: 0,
          hrSummary: {
            startBpm: 76,
            peakBpm: 78,
            minBpm: 66,
            endBpm: 68,
            settlingDeltaBpm: 6,
            rsaAmplitudeBpm: 7.4,
            coherence: 0.84,
            rmssdEarlyMs: 32,
            rmssdLateMs: 48,
            sampleCount: 48,
            hasRrIntervals: true,
            contactQuality: 'good',
          },
          breathSummary: {
            heardCount: 8,
            recommendedCount: 8,
            confidence: 'clear',
            micSource: 'earbud',
            cueGated: false,
            breathsPerMin: 5.0,
            nostrilBalance: 'balanced',
          },
        }}
      />,
    );
    expect(nadiRich).toContain('ct-insights');
    expect(nadiRich).toContain('HR −6 bpm');
    expect(nadiRich).toContain('RSA 7.4 bpm · R² 84%');
    expect(nadiRich).toContain('HRV 32 → 48 ms');
    expect(nadiRich).toContain('5 br/min');
    expect(nadiRich).toContain('Nostrils balanced');
    expect(nadiRich).toContain('Stats &amp; curves');

    const poseRich = renderToStaticMarkup(
      <CardTrace
        hit={{
          ...baseHit,
          hrSummary: {
            startBpm: 80,
            peakBpm: 112,
            minBpm: 80,
            endBpm: 94,
            settlingDeltaBpm: -6,
            coherence: 0.08,
            recoveryRateBpmPerMin: 24,
            sampleCount: 48,
            hasRrIntervals: true,
            contactQuality: 'good',
          },
          breathSummary: {
            heardCount: 8,
            recommendedCount: 10,
            confidence: 'clear',
            micSource: 'earbud',
            cueGated: false,
            holdGapCount: 1,
            longestGapSec: 12,
          },
        }}
      />,
    );
    expect(poseRich).toContain('Peak +32 bpm');
    expect(poseRich).toContain('24 bpm/min recovery');
    expect(poseRich).toContain('1 breath pause (12s)');
    expect(poseRich).not.toContain('coherent');
    expect(poseRich).not.toContain('Settled');
  });

  it('renders cached reflection prose or an optional Field note button', () => {
    const withButton = renderToStaticMarkup(
      <CardTrace hit={baseHit} onReflect={() => {}} reflectError="Offline right now" />,
    );
    expect(withButton).toContain('Field note');
    expect(withButton).toContain('Offline right now');

    const withNote = renderToStaticMarkup(
      <CardTrace
        hit={{ ...baseHit, reflection: 'Your exhale stayed unhurried across the pose.' }}
        onReflect={() => {}}
      />,
    );
    expect(withNote).toContain('ct-reflection');
    expect(withNote).toContain('Your exhale stayed unhurried across the pose.');
    expect(withNote).not.toContain('ct-reflect-btn');
  });

  it('renders a clickable card title button only when onSelectPose is passed', () => {
    const plain = renderToStaticMarkup(<CardTrace hit={baseHit} label="#2 Half Moon" />);
    expect(plain).toContain('<span class="ct-title">#2 Half Moon</span>');
    expect(plain).not.toContain('ct-title-btn');

    const clickable = renderToStaticMarkup(
      <CardTrace hit={baseHit} label="#2 Half Moon" onSelectPose={() => {}} />,
    );
    expect(clickable).toContain('class="ct-title ct-title-btn"');
    expect(clickable).toContain('<button');
  });
});
