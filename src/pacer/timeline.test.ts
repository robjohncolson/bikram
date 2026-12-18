import { describe, expect, it } from 'vitest';
import { FULL_CLASS, SHORT_CLASS } from './programs';
import { CLOSING_SECONDS } from './cues';
import { breathStartAt, compileClassTimeline, segmentAtGlobalSec, snapshotAt } from './timeline';

describe('compileClassTimeline', () => {
  it.each([6, 4])('compiles the full 26 & 2 class at %i-count with zero spoken overlaps or late boundaries', (beatsPerBar) => {
    const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar });

    expect(timeline.poses).toHaveLength(26);
    expect(timeline.poses[0].startSec).toBe(0);
    for (let i = 0; i < timeline.poses.length - 1; i++) {
      expect(timeline.poses[i].endSec).toBe(timeline.poses[i + 1].startSec);
    }
    expect(timeline.poses.at(-1)!.endSec).toBe(timeline.closingStartSec);
    expect(timeline.closingEndSec).toBe(timeline.closingStartSec + CLOSING_SECONDS);
    expect(timeline.totalSec).toBe(timeline.closingEndSec);

    // Every posture hand-off chime precedes its announce by >= 0.5s
    for (let i = 1; i < timeline.poses.length; i++) {
      const chime = timeline.events.find((e) => e.poseIdx === i && e.kind === 'chime' && e.chime === 'change');
      const announce = timeline.events.find((e) => e.poseIdx === i && e.kind === 'announce');
      expect(chime, `pose ${i} chime`).toBeDefined();
      expect(announce, `pose ${i} announce`).toBeDefined();
      expect(announce!.atSec - chime!.atSec).toBeGreaterThanOrEqual(0.5);
    }

    // Zero overlaps between consecutive spoken events anywhere in the 90-minute class
    const spoken = timeline.events.filter((e) => e.text !== undefined);
    expect(spoken.length).toBeGreaterThan(280);
    for (let i = 0; i < spoken.length - 1; i++) {
      const a = spoken[i];
      const b = spoken[i + 1];
      expect(
        a.endSec + 0.49,
        `overlap between "${a.text}" (${a.atSec.toFixed(1)}..${a.endSec.toFixed(1)}) and "${b.text}" (${b.atSec.toFixed(1)})`,
      ).toBeLessThanOrEqual(b.atSec);
    }

    // Every segment boundary cue finishes cleanly BEFORE the next segment begins
    for (const tp of timeline.poses) {
      const segCues = timeline.events.filter((e) => e.poseIdx === tp.index && e.kind === 'segment');
      for (const ev of segCues) {
        const nextSeg = tp.segments.find((s) => s.startSec > ev.atSec);
        expect(nextSeg, `${tp.pose.id} missing next segment after ${ev.text}`).toBeDefined();
        expect(
          ev.endSec,
          `${tp.pose.id} boundary cue "${ev.text}" (${ev.endSec.toFixed(2)}s) finishes after segment start (${nextSeg!.startSec}s)`,
        ).toBeLessThanOrEqual(nextSeg!.startSec);
      }
    }
  });

  it('compiles the short class cleanly onto one continuous timeline', () => {
    const timeline = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6 });
    expect(timeline.poses).toHaveLength(SHORT_CLASS.items.length);
    expect(timeline.poses[0].startSec).toBe(0);
    expect(timeline.totalSec).toBeGreaterThan(1000);
    expect(timeline.totalSec).toBeLessThan(2600);
  });
});

describe('snapshotAt & breathStartAt', () => {
  const timeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });

  it('aligns beatInBar, phase, and segment transitions with zero off-by-one', () => {
    const s0 = snapshotAt(timeline, 0);
    expect(s0.mode).toBe('active');
    expect(s0.pose.id).toBe('pranayama');
    expect(s0.segment.phase).toBe('inhale');
    expect(s0.segment.beatInBar).toBe(0);
    expect(s0.segment.phaseProgress).toBe(0);

    const s59 = snapshotAt(timeline, 5.95);
    expect(s59.segment.phase).toBe('inhale');
    expect(s59.segment.beatInBar).toBe(5);
    expect(s59.segment.phaseProgress).toBeGreaterThan(0.95);

    const s60 = snapshotAt(timeline, 6.0);
    expect(s60.segment.phase).toBe('exhale');
    expect(s60.segment.beatInBar).toBe(0);
    expect(s60.segment.phaseProgress).toBe(0);

    // Posture 2 (Half Moon) starts at exact poseStartSec, never 1s early
    const hm = timeline.poses[1];
    expect(snapshotAt(timeline, hm.startSec - 0.05).pose.id).toBe('pranayama');
    expect(snapshotAt(timeline, hm.startSec).pose.id).toBe('half-moon');
    expect(snapshotAt(timeline, hm.startSec).segment.phase).toBe('inhale');
    expect(snapshotAt(timeline, hm.startSec).segment.beatInBar).toBe(0);
  });

  it('tracks closing savasana and completion accurately', () => {
    const closing = snapshotAt(timeline, timeline.closingStartSec + 10);
    expect(closing.mode).toBe('closing');
    expect(closing.segment.label).toBe('Final savasana');
    expect(closing.figureMotion).toBeDefined();

    const done = snapshotAt(timeline, timeline.totalSec);
    expect(done.mode).toBe('complete');
    expect(done.progress).toBe(1);
  });

  it('snaps pause-resume back to the start of the interrupted breath', () => {
    const hm = timeline.poses[1];
    // 17s into Half Moon (breath index 1 starts at +12s) -> snaps back to +12s
    expect(breathStartAt(timeline, hm.startSec + 17.4)).toBe(hm.startSec + 12);

    // Kapalbhati pulse mode snaps to floored second, not back to start of set
    const kb = timeline.poses[25];
    expect(segmentAtGlobalSec(timeline, kb.startSec + 25.7)?.segment.barSec).toBe(1);
    expect(breathStartAt(timeline, kb.startSec + 25.7)).toBe(kb.startSec + 25);
  });
});
