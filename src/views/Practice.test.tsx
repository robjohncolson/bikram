import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { FULL_CLASS, compileClassTimeline, ladderProgram, snapshotAt } from '../pacer';
import { poses } from '../data';
import { Practice } from './Practice';
import { StudioStage } from './StudioStage';

function renderPractice(path = '/') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Practice />
    </MemoryRouter>,
  );
}

describe('Practice Today\'s Deck & StudioStage', () => {
  it('renders all 26 cards at / with 2 sets default, coverage toggle, Deal me one, ladder controls, and no remedial UI', () => {
    const html = renderPractice('/');
    expect(html).toContain('26 &amp; 2');
    expect(html).toContain('2 sets');
    expect(html).toContain('1 set');
    expect(html).toContain('Today');
    expect(html).toContain('7 days');
    expect(html).toContain('Deal me one');
    expect(html).toContain('Audio &amp; pace');
    expect(html).toContain('Full 26 &amp; 2');
    expect(html).toContain('Short class');
    expect(html).toContain('href="/editor"');
    expect(html).toContain('Timeline editor');

    // 2 sets defaults to aria-pressed="true"
    expect(html).toMatch(/aria-pressed="true"[^>]*>2 sets</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>1 set</);

    // Every posture card is rendered with a Guide link; ladder controls on #2..#26
    for (const pose of poses) {
      expect(html).toContain(`href="/pose/${pose.id}"`);
      if (pose.order >= 2) {
        expect(html).toContain(`aria-label="Run 1 to ${pose.order}"`);
      }
    }

    expect(html).not.toContain('Remedial');
    expect(html).not.toContain('Flagged');
    expect(html).not.toContain('Qigong');
    expect(html).not.toContain('Library');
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

  it('renders StudioStage with Check out, loggedCount badge, loggedToast, and no flag/confirm modal', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const hm = timeline.poses[1];
    const snap = snapshotAt(timeline, hm.startSec + 0.7);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          loggedCount={1}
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
    expect(html).toContain('1 logged');
    expect(html).toContain('Logged #1 Pranayama');
    expect(html).toContain('Half Moon Pose with Hands to Feet Pose');
    expect(html).toContain('Inhale');
    expect(html).toContain('Pause');
    expect(html).toContain('Previous posture');
    expect(html).toContain('Next posture');
    expect(html).toContain('Check out');
    expect(html).toContain('cm-master-clock');
    expect(html).not.toContain('Flagged');
    expect(html).not.toContain('Tap stage to mark difficult');
    expect(html).not.toContain('End this class?');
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
