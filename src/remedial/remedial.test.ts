import { describe, expect, it } from 'vitest';
import { RIG_LIVE, hasRigData, loadRigData } from '../data';
import { REMEDIAL_VAULT } from '../data/remedial/catalog';
import { snapshotAt } from '../pacer';
import {
  buildFallbackRemedialPlan,
  buildRemedialPrompt,
  compileRemedialTimeline,
  validateRemedialResponse,
} from './index';
import type { FlaggedPose } from './types';

const sampleFlagged: FlaggedPose[] = [
  { poseId: 'fixed-firm', poseName: 'Fixed Firm Pose', segmentLabel: 'First set', flaggedAt: 1000 },
  {
    poseId: 'standing-head-to-knee',
    poseName: 'Standing Head to Knee Pose',
    segmentLabel: 'First set — right leg',
    flaggedAt: 2000,
  },
];

describe('hidden therapeutic remedial vault', () => {
  it('contains 24 poses with loadable rig JSONs isolated from RIG_LIVE', async () => {
    expect(REMEDIAL_VAULT).toHaveLength(24);
    expect(RIG_LIVE.size).toBe(26);
    for (const vp of REMEDIAL_VAULT) {
      expect(hasRigData(vp.rigId), vp.rigId).toBe(true);
      expect(RIG_LIVE.has(vp.rigId), `${vp.rigId} leaked into RIG_LIVE`).toBe(false);
      const data = await loadRigData(vp.rigId);
      expect(data.stages.length, vp.rigId).toBeGreaterThan(0);
      expect(data.position?.start, vp.rigId).toBeTruthy();
      expect(data.position?.end, vp.rigId).toBeTruthy();
    }
  });
});

describe('remedial prompt, validation, and fallback', () => {
  it('builds a structured prompt mentioning flagged segments and vault IDs', () => {
    const msgs = buildRemedialPrompt(sampleFlagged);
    expect(msgs).toHaveLength(2);
    expect(msgs[1].content).toContain('Fixed Firm Pose');
    expect(msgs[1].content).toContain('remedial:virasana');
    expect(msgs[1].content).toContain('remedial:supta-padangusthasana');
  });

  it('validates DeepSeek JSON, rejects unsafe/unknown IDs, and clamps holdSeconds', () => {
    const plan = validateRemedialResponse(
      JSON.stringify({
        summary: 'Gentle prep for knees and hamstrings.',
        poses: [
          { id: 'remedial:virasana', holdSeconds: 99, reason: 'Opens front thighs safely.' },
          { id: 'library:salamba-sirsasana-i', holdSeconds: 60, reason: 'Should be rejected.' },
          { id: 'remedial:supta-padangusthasana', holdSeconds: 10, reason: 'Eases hamstrings supine.' },
          { id: 'remedial:virasana', holdSeconds: 36, reason: 'Duplicate should drop.' },
        ],
      }),
      sampleFlagged,
    );
    expect(plan).not.toBeNull();
    expect(plan!.items).toHaveLength(2);
    expect(plan!.items[0].holdSeconds).toBe(72);
    expect(plan!.items[1].holdSeconds).toBe(24);
    expect(plan!.source).toBe('deepseek');

    expect(validateRemedialResponse('not json', sampleFlagged)).toBeNull();
    expect(
      validateRemedialResponse(
        { summary: 'Too few', poses: [{ id: 'remedial:tadasana', holdSeconds: 36, reason: 'Only one.' }] },
        sampleFlagged,
      ),
    ).toBeNull();
  });

  it('produces relevant fallback remedial poses for flagged Bikram postures', () => {
    const plan = buildFallbackRemedialPlan(sampleFlagged);
    expect(plan.source).toBe('fallback');
    expect(plan.items.length).toBeGreaterThanOrEqual(3);
    const ids = plan.items.map((i) => i.id);
    expect(
      ids.some((id) => id === 'remedial:virasana' || id === 'remedial:supta-virasana' || id === 'remedial:supta-padangusthasana'),
    ).toBe(true);
  });
});

describe('compileRemedialTimeline', () => {
  it('compiles a remedial plan onto a contiguous zero-overlap timeline with rig IDs', () => {
    const plan = buildFallbackRemedialPlan(sampleFlagged);
    const tl = compileRemedialTimeline(plan, { beatsPerBar: 6 });

    expect(tl.poses.length).toBe(plan.items.length);
    expect(tl.poses[0].startSec).toBe(0);
    for (let i = 0; i < tl.poses.length - 1; i++) {
      expect(tl.poses[i].endSec).toBe(tl.poses[i + 1].startSec);
    }
    expect(tl.poses.at(-1)!.endSec).toBe(tl.closingStartSec);

    const spoken = tl.events.filter((e) => e.text !== undefined);
    for (let i = 0; i < spoken.length - 1; i++) {
      expect(
        spoken[i].endSec + 0.49,
        `remedial overlap: "${spoken[i].text}" vs "${spoken[i + 1].text}"`,
      ).toBeLessThanOrEqual(spoken[i + 1].atSec);
    }

    const firstSnap = snapshotAt(tl, 1);
    expect(firstSnap.mode).toBe('active');
    expect(firstSnap.remedialRigId).toBe(plan.items[0].id);
    expect(firstSnap.remedialReason).toBe(plan.items[0].reason);
  });
});
