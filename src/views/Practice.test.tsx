import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { FULL_CLASS, compileClassTimeline, snapshotAt } from '../pacer';
import { REMEDIAL_STORAGE_KEY, buildFallbackRemedialPlan, compileRemedialTimeline } from '../remedial';
import { Practice } from './Practice';
import { StudioStage } from './StudioStage';

function renderPractice(path = '/') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Practice />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Practice threshold & StudioStage', () => {
  it('renders a lean threshold at / with Full/Short toggle, Begin CTA, and Audio & pace trigger', () => {
    const html = renderPractice('/');
    expect(html).toContain('26 &amp; 2');
    expect(html).toContain('Full 26 &amp; 2');
    expect(html).toContain('Short');
    expect(html).toContain('Begin');
    expect(html).toContain('Audio &amp; pace');
    expect(html).toContain('href="/editor"');
    expect(html).toContain('Timeline editor');
    expect(html).not.toContain('Remedial poses');
    expect(html).not.toContain('Qigong');
    expect(html).not.toContain('Library');
    expect(html).not.toContain('Class settings');
  });

  it('shows Remedial poses button on threshold when a saved plan exists in localStorage', () => {
    const plan = buildFallbackRemedialPlan([
      { poseId: 'fixed-firm', poseName: 'Fixed Firm Pose', segmentLabel: 'First set', flaggedAt: 1000 },
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === REMEDIAL_STORAGE_KEY ? JSON.stringify(plan) : null),
      setItem: () => {},
      removeItem: () => {},
    });
    const html = renderPractice('/');
    expect(html).toContain('Remedial poses');
  });

  it('honors ?program=short and ?from=N query selection while idle', () => {
    const shortHtml = renderPractice('/?program=short');
    expect(shortHtml).toContain('8 postures');

    const fromHtml = renderPractice('/?from=2');
    expect(fromHtml).toContain('Starting from #2');
    expect(fromHtml).toContain('Half Moon Pose with Hands to Feet Pose');
  });

  it('renders StudioStage with continuous master clock, breath readout, live caption, flag badge, and minimal controls', () => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
    const hm = timeline.poses[1];
    const snap = snapshotAt(timeline, hm.startSec + 0.7);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          sessionKind="bikram"
          flaggedPoseIds={new Set(['half-moon'])}
          onFlagPose={vi.fn()}
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onEndClass={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Posture 2 of 26');
    expect(html).toContain('Flagged');
    expect(html).toContain('Tap stage to mark difficult');
    expect(html).toContain('Half Moon Pose with Hands to Feet Pose');
    expect(html).toContain('Inhale');
    expect(html).toContain('Posture 2. Half Moon Pose with Hands to Feet Pose.');
    expect(html).toContain('Pause');
    expect(html).toContain('Previous posture');
    expect(html).toContain('Next posture');
    expect(html).toContain('cm-master-clock');
    expect(html).not.toContain('Immerse');
    expect(html).not.toContain('Fullscreen');
  });

  it('renders remedial mode with the prescribed reason and no flag prompt hint', () => {
    const plan = buildFallbackRemedialPlan([
      { poseId: 'fixed-firm', poseName: 'Fixed Firm Pose', segmentLabel: 'First set', flaggedAt: 1000 },
    ]);
    const tl = compileRemedialTimeline(plan, { beatsPerBar: 6 });
    const snap = snapshotAt(tl, 1);
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <StudioStage
          snapshot={snap}
          paused={false}
          muted={false}
          sessionKind="remedial"
          onTogglePause={vi.fn()}
          onToggleMute={vi.fn()}
          onBack={vi.fn()}
          onNext={vi.fn()}
          onEndClass={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Remedial 1 of');
    expect(html).toContain(plan.items[0].reason);
    expect(html).not.toContain('Tap stage to mark difficult');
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
          onEndClass={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Final savasana');
    expect(html).toContain('Finish early');
    expect(html).not.toContain('Previous posture');
  });
});
