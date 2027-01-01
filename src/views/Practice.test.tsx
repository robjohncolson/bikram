import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { FULL_CLASS, compileClassTimeline, ladderProgram, snapshotAt } from '../pacer';
import { Practice } from './Practice';
import { StudioStage } from './StudioStage';

function renderPractice(path = '/') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Practice />
    </MemoryRouter>,
  );
}

describe('Practice serene threshold & StudioStage', () => {
  it('renders a calm threshold at / defaulting to #1 with 26-pip stamp strip, Next untouched, and Settings', () => {
    const html = renderPractice('/');
    expect(html).toContain('26 &amp; 2');
    expect(html).toContain('Next untouched · #1 Standing Deep Breathing');
    expect(html).toContain('pr-next-untouched');
    expect(html).not.toContain('hits across');
    expect(html).not.toContain('Starts at #1');
    expect(html).toContain('pr-stamp-strip');
    expect((html.match(/class="pr-stamp-pip"/g) ?? []).length).toBe(26);
    expect((html.match(/<button[^>]*class="pr-stamp-pip"/g) ?? []).length).toBe(26);
    expect((html.match(/data-recency="untouched"/g) ?? []).length).toBe(26);
    expect(html).toContain('Begin');
    expect(html).toContain('Settings');
    expect(html).not.toContain('Audio &amp; pace');
    expect(html).not.toContain('Jump to pose');
    expect(html).not.toContain('>Cards<');

    // No clutter or retired controls on initial load
    expect(html).not.toContain('href="/editor"');
    expect(html).not.toContain('Timeline editor');
    expect(html).not.toContain('href="/sensors"');
    expect(html).not.toContain('Deal me one');
    expect(html).not.toContain('deck-grid');
    expect(html).not.toContain('pr-picker-list');
    expect(html).not.toContain('Remedial');
    expect(html).not.toContain('Flagged');
    expect(html).not.toContain('Qigong');
    expect(html).not.toContain('pr-card-rail');
  });

  it('starts a pose from its pip and keeps Next untouched on today hits', () => {
    const src = readFileSync(new URL('./Practice.tsx', import.meta.url), 'utf8');
    expect(src).toContain('onClick={() => startFromCard(pose.order)}');
    expect(src).toContain('onClick={() => startFromCard(frontierPose.order)}');
    expect(src).toContain('summarizeDeck(cardHitsRef.current).frontierOrder');
    expect(src).not.toContain('Jump to pose');
    expect(src).not.toContain('pr-picker-list');
    expect(src).not.toContain('pr-card-rail');
    expect(src).not.toContain('>Cards<');
  });

  it('shows selection banner for ?from=N, ?card=N, ?ladder=N, and ?program=short', () => {
    const fromHtml = renderPractice('/?from=2');
    expect(fromHtml).toContain('Starting from #2');
    expect(fromHtml).toContain('Half Moon Pose with Hands to Feet Pose');

    const cardHtml = renderPractice('/?card=3');
    expect(cardHtml).toContain('Card #3');
    expect(cardHtml).toContain('Awkward Pose');

    const ladderHtml = renderPractice('/?ladder=3');
    expect(ladderHtml).toContain('Ladder 1 → 3');
    expect(ladderHtml).toContain('Awkward Pose');

    const shortHtml = renderPractice('/?program=short');
    expect(shortHtml).toContain('Short class · 8 postures');
  });

  it('renders StudioStage with Check out, loggedToast, and no flag/confirm modal', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const hm = timeline.poses[1];
    const snap = snapshotAt(timeline, hm.startSec + 0.7);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          loggedToast="Logged #1 Pranayama"
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Card 2 · 2 of 26');
    expect(html).not.toContain('1 logged');
    expect(html).toContain('Logged #1 Pranayama');
    expect(html).toContain('Half Moon Pose with Hands to Feet Pose');
    expect(html).toContain('Inhale');
    expect(html).toContain('Pause');
    expect(html).toContain('Previous posture');
    expect(html).toContain('Next posture');
    expect(html).toContain('Check out');
    expect(html).toContain('Settings');
    expect(html).toContain('Log');
    expect(html).toContain('cm-master-clock');
    expect(html).toContain('cm-tree-backdrop');
    expect(html).toContain('ht-canvas');
    expect(html).not.toContain('Flagged');
    expect(html).not.toContain('Tap stage to mark difficult');
    expect(html).not.toContain('End this class?');
    expect(html).not.toContain('cm-sensor-bpm');
    expect(html).not.toContain('cm-sensor-mic');
  });

  it('renders subtle HR and breath mic indicators in StudioStage when sensors are active', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const snap = snapshotAt(timeline, 5);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          liveBpm={84}
          breathLiveState="inhaling"
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('84 bpm');
    expect(html).toContain('cm-sensor-mic');
    expect(html).toContain('data-state="inhaling"');
    expect(html).toContain('data-sync="aligned"');
    expect(html).toContain('cm-tree-backdrop');
    expect(html).toContain('ht-canvas');
    expect(html).toContain('cm-solar-twilight');
    expect(html).toContain('cm-solar-invert');
    expect(html).not.toContain('cm-hr-pulse');
    expect(html).not.toContain('cm-hr-wave');
    expect(html).not.toContain('cm-ring');

    const closingSnap = snapshotAt(timeline, timeline.closingStartSec + 5);
    const closingHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={closingSnap}
          paused={false}
          muted={false}
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(closingHtml).toContain('cm-tree-backdrop');
    expect(closingHtml).toContain('data-rest="true"');
  });

  it('renders BreathSparkles overlay and heartPaceLabel without legacy cm-sync-wash', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const snap = snapshotAt(timeline, 5);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          breathLiveState="exhaling"
          heartPaceLabel="4.0s · 6♥"
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('data-sync="aligned"');
    expect(html).toContain('breath-sparkles--fullscreen');
    expect(html).toContain('4.0s · 6♥');
    expect(html).not.toContain('cm-sync-wash');
    expect(html).not.toContain('cm-hr-pulse');
  });

  it('renders partial ladder snapshots with correct card count', () => {
    const tl = compileClassTimeline(ladderProgram(3, 2), { beatsPerBar: 6 });
    const snap = snapshotAt(tl, 1);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Card 1 · 1 of 3');
  });

  it('keeps breathSync neutral during mid-class rest segments', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const restPose = timeline.poses.find((p) => p.segments.some((s) => s.kind === 'rest'));
    const restSeg = restPose?.segments.find((s) => s.kind === 'rest');
    expect(restSeg).toBeDefined();

    const snap = snapshotAt(timeline, restSeg!.startSec + 1);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          breathLiveState="inhaling"
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('data-sync="neutral"');
  });

  it('renders Closing Savasana cleanly with Finish early control', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const snap = snapshotAt(timeline, timeline.closingStartSec + 10);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onCheckOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Final savasana');
    expect(html).toContain('Finish early');
    expect(html).not.toContain('Previous posture');
  });
});
