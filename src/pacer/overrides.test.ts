import { describe, expect, it } from 'vitest';
import { FULL_CLASS, SHORT_CLASS } from './programs';
import { compileClassTimeline } from './timeline';
import { detectTimelineOverlaps, validateOverrides } from './overrides';

describe('timeline overrides', () => {
  it('keeps the master clock contiguous when overriding segment hold and entry lengths', () => {
    const base = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6, overrides: {} });
    const basePose = base.poses[1]; // half-moon
    const baseSeg0Len = basePose.segments[0].endSec - basePose.segments[0].startSec;

    const overridden = compileClassTimeline(SHORT_CLASS, {
      beatsPerBar: 6,
      overrides: {
        'half-moon': {
          segments: [{ index: 0, seconds: 96, entrySec: 24 }],
        },
      },
    });
    const newPose = overridden.poses[1];
    const newSeg0Len = newPose.segments[0].endSec - newPose.segments[0].startSec;
    expect(newSeg0Len).toBe(120);
    expect(newPose.segments[0].entryEndSec - newPose.segments[0].startSec).toBe(24);
    expect(newSeg0Len).not.toBe(baseSeg0Len);

    for (let i = 0; i < overridden.poses.length - 1; i++) {
      expect(overridden.poses[i].endSec).toBe(overridden.poses[i + 1].startSec);
    }
    expect(overridden.poses.at(-1)!.endSec).toBe(overridden.closingStartSec);
  });

  it('nudges, mutes, and pins authored cues cleanly and detects overlaps', () => {
    const base = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6, overrides: {} });
    const firstGuide = base.events.find((e) => e.poseIdx === 0 && e.kind === 'guide' && e.text)!;
    const pinnedText = 'Keep breathing steadily through the nose.';

    const modified = compileClassTimeline(SHORT_CLASS, {
      beatsPerBar: 6,
      overrides: {
        pranayama: {
          cues: [{ text: firstGuide.text!, disabled: true }],
          addedCues: [{ atSec: 1.0, text: pinnedText }],
        },
      },
    });

    expect(modified.events.some((e) => e.text === firstGuide.text)).toBe(false);
    const pinned = modified.events.find((e) => e.text === pinnedText);
    expect(pinned).toBeDefined();
    expect(pinned!.atSec).toBeCloseTo(1.0, 2);

    // Pinning at 1.0s right over announce at 0.0s creates a detectable overlap
    const overlaps = detectTimelineOverlaps(modified);
    expect(overlaps.length).toBeGreaterThan(0);

    // Default full class with empty overrides has zero overlaps
    expect(detectTimelineOverlaps(compileClassTimeline(FULL_CLASS, { beatsPerBar: 6, overrides: {} }))).toEqual([]);
  });

  it('sanitizes invalid override payloads safely', () => {
    const cleaned = validateOverrides({
      bad: 'nope',
      camel: {
        segments: [{ index: -1, seconds: 20 }, { index: 0, seconds: 48.4 }],
        cues: [{ text: '', disabled: true }, { text: 'Valid cue', atSec: 12.34 }],
        addedCues: [{ text: 'Added', atSec: 5.56 }, { text: '', atSec: 2 }],
      },
    });
    expect(cleaned.bad).toBeUndefined();
    expect(cleaned.camel.segments).toEqual([{ index: 0, seconds: 48 }]);
    expect(cleaned.camel.cues).toEqual([{ text: 'Valid cue', atSec: 12.3 }]);
    expect(cleaned.camel.addedCues).toEqual([{ text: 'Added', atSec: 5.6 }]);
  });
});
