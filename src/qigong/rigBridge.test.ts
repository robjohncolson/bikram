import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_BREATH_CYCLE,
  ENERGY_POINT_ANCHORS,
  breathPhaseAt,
  clampBreathScale,
  formToRigData,
  microcosmicOrbitPoint,
  motionPhaseAt,
  nudgeBreathScale,
  rigPoseForPhase,
  scaleBreathCycle,
  solveQigongPose,
} from './rigBridge';
import EnergyOverlay from './EnergyOverlay';
import { QIGONG_FORMS, getQigongForm } from './forms';
import { mirrorStage } from '../rig/mirror';
import type { BreathCycleConfig, EnergyPointId, QigongForm } from './types';

const CYCLE: BreathCycleConfig = {
  reps: 3,
  inhaleSec: 5.5,
  topPauseSec: 0.7,
  exhaleSec: 5.5,
  bottomPauseSec: 0.7,
};
const TOTAL = CYCLE.inhaleSec + CYCLE.topPauseSec + CYCLE.exhaleSec + CYCLE.bottomPauseSec;

const ALL_POINTS: readonly EnergyPointId[] = [
  'yong-quan',
  'lower-dan-tian',
  'ming-men',
  'middle-dan-tian',
  'lao-gong',
  'upper-dan-tian',
  'baihui',
];

describe('breathPhaseAt', () => {
  it('walks one breath through inhale, top pause, exhale and bottom pause', () => {
    expect(breathPhaseAt(0, CYCLE)).toMatchObject({
      phaseName: 'inhale',
      progress: 0,
      normalizedPhase: 0,
      rep: 0,
    });

    const midInhale = breathPhaseAt(CYCLE.inhaleSec / 2, CYCLE);
    expect(midInhale.phaseName).toBe('inhale');
    expect(midInhale.progress).toBeCloseTo(0.5, 8);
    expect(midInhale.normalizedPhase).toBeCloseTo(0.25, 8);

    expect(breathPhaseAt(CYCLE.inhaleSec, CYCLE)).toMatchObject({
      phaseName: 'top-pause',
      progress: 0,
      normalizedPhase: 0.5,
      rep: 0,
    });

    const midTop = breathPhaseAt(CYCLE.inhaleSec + CYCLE.topPauseSec / 2, CYCLE);
    expect(midTop.phaseName).toBe('top-pause');
    expect(midTop.progress).toBeCloseTo(0.5, 8);
    expect(midTop.normalizedPhase).toBe(0.5);

    const exhaleStart = breathPhaseAt(CYCLE.inhaleSec + CYCLE.topPauseSec, CYCLE);
    expect(exhaleStart.phaseName).toBe('exhale');
    expect(exhaleStart.progress).toBeCloseTo(0, 8);
    expect(exhaleStart.normalizedPhase).toBe(0.5);

    const midExhale = breathPhaseAt(
      CYCLE.inhaleSec + CYCLE.topPauseSec + CYCLE.exhaleSec / 2,
      CYCLE,
    );
    expect(midExhale.phaseName).toBe('exhale');
    expect(midExhale.progress).toBeCloseTo(0.5, 8);
    expect(midExhale.normalizedPhase).toBeCloseTo(0.75, 8);

    const bottom = breathPhaseAt(TOTAL - CYCLE.bottomPauseSec / 2, CYCLE);
    expect(bottom.phaseName).toBe('bottom-pause');
    expect(bottom.progress).toBeCloseTo(0.5, 8);
    expect(bottom.normalizedPhase).toBe(1);
  });

  it('eases each half with a cosine, so the turns are never corners', () => {
    // A quarter of the way through the inhale is much less than a quarter of
    // the breath: the cosine starts flat and quickens through the middle.
    expect(breathPhaseAt(CYCLE.inhaleSec / 4, CYCLE).normalizedPhase).toBeCloseTo(0.073223, 5);

    // Three quarters of the way through the exhale mirrors the inhale.
    const lateExhale = breathPhaseAt(
      CYCLE.inhaleSec + CYCLE.topPauseSec + (CYCLE.exhaleSec * 3) / 4,
      CYCLE,
    );
    expect(lateExhale.normalizedPhase).toBeCloseTo(0.926777, 5);
  });

  it('counts repetitions and wraps exactly on the cycle boundary', () => {
    const nextRep = breathPhaseAt(TOTAL, CYCLE);
    expect(nextRep.rep).toBe(1);
    expect(nextRep.phaseName).toBe('inhale');
    expect(nextRep.normalizedPhase).toBe(0);

    const thirdRep = breathPhaseAt(TOTAL * 2 + 1, CYCLE);
    expect(thirdRep.rep).toBe(2);
    expect(thirdRep.phaseName).toBe('inhale');
    expect(thirdRep.normalizedPhase).toBeGreaterThan(0);
  });

  it('clamps a negative or non-finite elapsed time to the opening breath', () => {
    expect(breathPhaseAt(-4, CYCLE)).toMatchObject({
      phaseName: 'inhale',
      progress: 0,
      normalizedPhase: 0,
      rep: 0,
    });
    expect(breathPhaseAt(Number.NaN, CYCLE)).toEqual({
      phaseName: 'inhale',
      progress: 0,
      normalizedPhase: 0,
      rep: 0,
    });
  });

  it('stays safe when a caller supplies an empty cycle', () => {
    const empty: BreathCycleConfig = {
      reps: 1,
      inhaleSec: 0,
      topPauseSec: 0,
      exhaleSec: 0,
      bottomPauseSec: 0,
    };
    expect(breathPhaseAt(5, empty)).toEqual({
      phaseName: 'inhale',
      progress: 0,
      normalizedPhase: 0,
      rep: 0,
    });
  });

  it('keeps the normalized phase smooth, monotonic and inside [0, 1]', () => {
    let previous = -Infinity;
    for (let i = 0; i < 1000; i += 1) {
      const phase = breathPhaseAt((i / 1000) * TOTAL, CYCLE).normalizedPhase;
      expect(phase).toBeGreaterThanOrEqual(previous);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThanOrEqual(1);
      previous = phase;
    }
  });

  it('falls back to a calm default breath for stillness forms', () => {
    expect(DEFAULT_BREATH_CYCLE.inhaleSec).toBeGreaterThan(0);
    expect(DEFAULT_BREATH_CYCLE.exhaleSec).toBeGreaterThan(0);
    expect(breathPhaseAt(0).phaseName).toBe('inhale');
    expect(breathPhaseAt(DEFAULT_BREATH_CYCLE.inhaleSec).phaseName).toBe('top-pause');
  });
});

describe('formToRigData', () => {
  it.each(QIGONG_FORMS)('$id compiles every keyframe into one rig stage', (form) => {
    const rig = formToRigData(form);
    expect(rig.id).toBe(form.id);
    expect(rig.view).toBe(form.view);
    expect(rig.frame).toEqual(form.frame);
    expect(rig.position).toEqual(form.position);
    expect(rig.transition).toBeGreaterThan(0);
    expect(rig.stages).toHaveLength(form.keyframes.length);

    rig.stages.forEach((stage, index) => {
      const keyframe = form.keyframes[index];
      expect(stage.label).toBe(keyframe.label);
      expect(stage.pose).toBe(keyframe.pose);
      expect(stage.hold).toBeGreaterThanOrEqual(1);
      if (keyframe.view) expect(stage.view).toBe(keyframe.view);
      if (keyframe.frame) expect(stage.frame).toEqual(keyframe.frame);
    });
  });

  it('gives stillness forms a usable frame clock even without a cycle', () => {
    const form = getQigongForm('sealing-the-qi');
    expect(form?.defaultCycle).toBeUndefined();
    const rig = formToRigData(form!);
    expect(rig.stages.length).toBeGreaterThanOrEqual(2);
    for (const stage of rig.stages) expect(stage.hold).toBeGreaterThan(0);
  });

  it('carries a keyframe view and frame override onto its stage', () => {
    const base = getQigongForm('wuji-stance')!;
    const form: QigongForm = {
      ...base,
      keyframes: [
        { ...base.keyframes[0], view: 'side', frame: { scale: 2.2 } },
        base.keyframes[1],
      ],
    };
    const rig = formToRigData(form);
    expect(rig.stages[0].view).toBe('side');
    expect(rig.stages[0].frame).toEqual({ scale: 2.2 });
  });
});

describe('rigPoseForPhase', () => {
  // A local clock, independent of the live forms' keyframe counts.
  const localForm = (phases: number[]): QigongForm => {
    const base = getQigongForm('wuji-stance')!;
    return {
      ...base,
      keyframes: phases.map((phase) => ({ ...base.keyframes[0], phase })),
    };
  };

  it('walks a three-keyframe form from keyframe to keyframe', () => {
    const form = localForm([0, 0.5, 1]);
    expect(form.keyframes.map((keyframe) => keyframe.phase)).toEqual([0, 0.5, 1]);

    expect(rigPoseForPhase(form, 0)).toEqual({ from: 0, to: 1, t: 0 });
    expect(rigPoseForPhase(form, 0.25)).toEqual({ from: 0, to: 1, t: 0.5 });
    expect(rigPoseForPhase(form, 0.5)).toEqual({ from: 1, to: 2, t: 0 });
    expect(rigPoseForPhase(form, 0.75)).toEqual({ from: 1, to: 2, t: 0.5 });
    expect(rigPoseForPhase(form, 1)).toEqual({ from: 1, to: 2, t: 1 });
  });

  it('clamps phases outside [0, 1] to the opening or closing pose', () => {
    const form = localForm([0, 0.5, 1]);
    expect(rigPoseForPhase(form, -2)).toEqual({ from: 0, to: 1, t: 0 });
    expect(rigPoseForPhase(form, 2)).toEqual({ from: 1, to: 2, t: 1 });
    expect(rigPoseForPhase(form, Number.NaN)).toEqual({ from: 0, to: 1, t: 0 });
  });

  it('handles a two-keyframe stillness form', () => {
    const form = localForm([0, 1]);
    expect(form.keyframes).toHaveLength(2);
    expect(rigPoseForPhase(form, 0.25)).toEqual({ from: 0, to: 1, t: 0.25 });
    expect(rigPoseForPhase(form, 1)).toEqual({ from: 0, to: 1, t: 1 });
  });

  it.each(QIGONG_FORMS)('$id always returns a real pair of stages', (form) => {
    for (let i = 0; i <= 100; i += 1) {
      const pose = rigPoseForPhase(form, i / 100);
      expect(pose.from).toBeGreaterThanOrEqual(0);
      expect(pose.to).toBeLessThan(form.keyframes.length);
      expect(pose.t).toBeGreaterThanOrEqual(0);
      expect(pose.t).toBeLessThanOrEqual(1);
    }
  });
});

describe('microcosmic orbit', () => {
  const expectPoint = (point: [number, number], x: number, y: number) => {
    expect(point[0]).toBeCloseTo(x, 8);
    expect(point[1]).toBeCloseTo(y, 8);
  };

  it('starts and ends at the Lower Dan Tian and peaks at the crown', () => {
    expectPoint(microcosmicOrbitPoint(0), 50, 57.5);
    expectPoint(microcosmicOrbitPoint(0.5), 50, 22.5);
    expectPoint(microcosmicOrbitPoint(1), 50, 57.5);
  });

  it('climbs the back on the inhale and descends the front on the exhale', () => {
    const inhale = microcosmicOrbitPoint(0.25);
    const exhale = microcosmicOrbitPoint(0.75);
    expect(inhale[0]).toBeLessThan(50);
    expect(exhale[0]).toBeGreaterThan(50);
    expectPoint(inhale, 46, 40);
    expectPoint(exhale, 54, 40);
  });

  it('clamps an unknown phase to the starting point', () => {
    expectPoint(microcosmicOrbitPoint(Number.NaN), 50, 57.5);
    expectPoint(microcosmicOrbitPoint(-1), 50, 57.5);
    expectPoint(microcosmicOrbitPoint(2), 50, 57.5);
  });
});

describe('EnergyOverlay', () => {
  it('anchors every subtle-body point inside the stage box', () => {
    expect(ENERGY_POINT_ANCHORS.map((anchor) => anchor.id).sort()).toEqual([...ALL_POINTS].sort());
    for (const anchor of ENERGY_POINT_ANCHORS) {
      expect(anchor.label.trim().length).toBeGreaterThan(0);
      expect(anchor.x).toBeGreaterThanOrEqual(0);
      expect(anchor.x).toBeLessThanOrEqual(1);
      expect(anchor.y).toBeGreaterThanOrEqual(0);
      expect(anchor.y).toBeLessThanOrEqual(1);
    }
  });

  it('renders a luminous node for every active point and nothing when inactive', () => {
    const html = renderToStaticMarkup(
      createElement(EnergyOverlay, { activePoints: ALL_POINTS }),
    );
    expect(html).toContain('data-energy-overlay');
    for (const id of ALL_POINTS) expect(html).toContain(`data-energy-point="${id}"`);
    expect(html).not.toContain('data-energy-orb');

    const empty = renderToStaticMarkup(createElement(EnergyOverlay, {}));
    expect(empty).not.toContain('data-energy-point');
  });

  it('draws the Microcosmic Orbit and moves its orb with the breath', () => {
    const inhale = renderToStaticMarkup(
      createElement(EnergyOverlay, { showMicrocosmicOrbit: true, breathPhase: 0.25 }),
    );
    const exhale = renderToStaticMarkup(
      createElement(EnergyOverlay, { showMicrocosmicOrbit: true, breathPhase: 0.75 }),
    );

    expect(inhale).toContain('data-energy-orbit');
    expect(inhale).toContain('data-energy-orb');
    expect(inhale).toContain('cx="46"');
    expect(exhale).toContain('cx="54"');
    expect(inhale).not.toBe(exhale);
  });

  it('accepts custom 2D anchors', () => {
    const html = renderToStaticMarkup(
      createElement(EnergyOverlay, {
        activePoints: ['baihui'],
        anchors: [{ id: 'baihui', label: 'Crown', x: 0.25, y: 0.1 }],
      }),
    );
    expect(html).toContain('data-energy-point="baihui"');
    expect(html).toContain('cx="25"');
    expect(html).toContain('cy="10"');
  });
});

// ------------------------------------------------- motion curves & mirroring

// A small synthetic form, so these tests do not depend on Phase 2 re-authoring.
// The left and right arms deliberately point different ways, so a mirror is
// visible: POSE_A's left arm has +x and its right arm +x, so the mirrored
// left arm lands on -x.
const SYNTH_KEYFRAMES: QigongForm['keyframes'] = [
  {
    phase: 0,
    label: 'opening',
    pose: { 'upperarm.L': [0.8, 0, 0.2], 'upperarm.R': [0.5, 0, 0.2] },
  },
  {
    phase: 0.5,
    label: 'lifting',
    pose: { 'upperarm.L': [0.5, -0.3, 0.5], 'upperarm.R': [0.2, -0.3, 0.7] },
  },
  {
    phase: 1,
    label: 'high',
    pose: { 'upperarm.L': [0.2, 0, 0.9], 'upperarm.R': [0.6, 0, 0.4] },
  },
];

const synthForm = (overrides: Partial<QigongForm> = {}): QigongForm => {
  const base: QigongForm = { ...getQigongForm('hold-up-heavens')! };
  // Every live form now sets `motionCurve` explicitly; the synthetic form is
  // the one place that still exercises the "absent means breath" default.
  delete base.motionCurve;
  return { ...base, defaultCycle: CYCLE, keyframes: SYNTH_KEYFRAMES, ...overrides };
};

const HEEL_CYCLE: BreathCycleConfig = {
  reps: 1,
  inhaleSec: 4,
  topPauseSec: 1,
  exhaleSec: 4,
  bottomPauseSec: 1,
};
// Total = 10 s, so u = elapsed / 10 for the heel-drop clock.

describe('motionPhaseAt', () => {
  it('breath is exactly breathPhaseAt normalizedPhase, and absent means breath', () => {
    const form = synthForm(); // no motionCurve
    expect(form.motionCurve).toBeUndefined();
    const samples = [0, CYCLE.inhaleSec / 2, CYCLE.inhaleSec, TOTAL / 2, TOTAL * 0.9];
    for (const t of samples) {
      expect(motionPhaseAt(form, t)).toBe(breathPhaseAt(t, CYCLE).normalizedPhase);
    }
    // Mid-inhale on the file's own CYCLE is ≈ 0.25.
    expect(motionPhaseAt(form, CYCLE.inhaleSec / 2)).toBeCloseTo(0.25, 8);

    const explicit = synthForm({ motionCurve: 'breath' });
    for (const t of samples) {
      expect(motionPhaseAt(explicit, t)).toBe(breathPhaseAt(t, CYCLE).normalizedPhase);
    }
  });

  it('bounce is a continuous 2.2 Hz oscillation, decoupled from the breath', () => {
    const form = synthForm({ motionCurve: 'bounce' });
    expect(motionPhaseAt(form, 0)).toBe(0);
    expect(motionPhaseAt(form, 1 / 4.4)).toBeCloseTo(1, 6);
    expect(motionPhaseAt(form, 1 / 2.2)).toBeCloseTo(0, 6);
    // It does not follow the slow breath clock at these instants.
    expect(motionPhaseAt(form, 1 / 4.4)).not.toBeCloseTo(breathPhaseAt(1 / 4.4, CYCLE).normalizedPhase, 2);
  });

  it('heel-drop maps the linear cycle fraction onto rise, hold, drop and settle', () => {
    const form = synthForm({ motionCurve: 'heel-drop', defaultCycle: HEEL_CYCLE });

    expect(motionPhaseAt(form, 0)).toBe(0);
    expect(motionPhaseAt(form, 5.5)).toBeCloseTo(0.5, 8); // u = 0.55, top reached
    expect(motionPhaseAt(form, 6.0)).toBeCloseTo(0.5, 8); // top pause
    expect(motionPhaseAt(form, 6.5)).toBeCloseTo(0.5, 8); // top pause ends
    expect(motionPhaseAt(form, 7.6)).toBeCloseTo(0.85, 8); // drop complete
    expect(motionPhaseAt(form, 10)).toBe(0); // wraps to the next rep's 0
    expect(motionPhaseAt(form, 20)).toBe(0);

    // The rise is a cosine ease-in-out: its exact midpoint is halfway, while a
    // quarter in it still sits well below the linear fraction (flat start).
    expect(motionPhaseAt(form, 2.75)).toBeCloseTo(0.5 * (0.5 - 0.5 * Math.cos(Math.PI * 0.5)), 8);
    const quarterRise = motionPhaseAt(form, 1.375); // u = 0.1375, t = 0.25
    expect(quarterRise).toBeCloseTo(0.5 * (0.5 - 0.5 * Math.cos(Math.PI * 0.25)), 6);
    expect(quarterRise).toBeLessThan(0.25 * 0.5); // below the linear fraction of 0.125

    // The drop is a quadratic ease-in, so its midpoint is behind linear.
    const dropMid = motionPhaseAt(form, 7.05); // u = 0.705, t = 0.5
    expect(dropMid).toBeCloseTo(0.5 + 0.25 * 0.35, 8);
    expect(dropMid).toBeLessThan(0.675);
  });

  it('returns 0 for non-finite (and negative) elapsed time on every curve', () => {
    for (const curve of ['breath', 'bounce', 'heel-drop'] as const) {
      const form = synthForm({ motionCurve: curve });
      expect(motionPhaseAt(form, Number.NaN)).toBe(0);
      expect(motionPhaseAt(form, Number.POSITIVE_INFINITY)).toBe(0);
      expect(motionPhaseAt(form, Number.NEGATIVE_INFINITY)).toBe(0);
      expect(motionPhaseAt(form, -3)).toBe(0);
    }
  });

  it('returns 0 for breath and heel-drop when the cycle total is zero', () => {
    const empty: BreathCycleConfig = {
      reps: 1,
      inhaleSec: 0,
      topPauseSec: 0,
      exhaleSec: 0,
      bottomPauseSec: 0,
    };
    expect(motionPhaseAt(synthForm({ motionCurve: 'breath', defaultCycle: empty }), 3)).toBe(0);
    expect(motionPhaseAt(synthForm({ motionCurve: 'heel-drop', defaultCycle: empty }), 3)).toBe(0);
  });
});

describe('formToRigData mirroring', () => {
  it('mirrors every stage through mirrorStage when asked, and keeps the reference otherwise', () => {
    const form = synthForm();
    const mirrored = formToRigData(form, { mirror: true });
    mirrored.stages.forEach((stage, index) => {
      const keyframe = form.keyframes[index];
      expect(stage.pose).toEqual(mirrorStage(keyframe.pose));
      expect(stage.pose).not.toBe(keyframe.pose);
    });

    const plain = formToRigData(form);
    plain.stages.forEach((stage, index) => {
      expect(stage.pose).toBe(form.keyframes[index].pose);
    });

    // An explicit false is the same as omitting the option.
    const notMirrored = formToRigData(form, { mirror: false });
    notMirrored.stages.forEach((stage, index) => {
      expect(stage.pose).toBe(form.keyframes[index].pose);
    });
  });
});

describe('solveQigongPose', () => {
  const phases = [0, 0.25, 0.5, 0.75, 1];
  const bones = ['upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R', 'pelvis'];

  it('returns finite coordinates for every phase and rep', () => {
    const form = synthForm({ bilateral: true });
    for (const rep of [0, 1]) {
      for (const phase of phases) {
        const solved = solveQigongPose(form, phase, rep);
        for (const name of bones) {
          const bone = solved[name];
          for (const value of [...bone.head, ...bone.tail]) {
            expect(Number.isFinite(value)).toBe(true);
          }
        }
      }
    }
  });

  it('mirrors odd reps of a bilateral form and leaves even reps alone', () => {
    const form = synthForm({ bilateral: true });
    const even = solveQigongPose(form, 0, 0);
    const odd = solveQigongPose(form, 0, 1);

    const evenX = even['upperarm.L'].tail[0] - even['upperarm.L'].head[0];
    const oddX = odd['upperarm.L'].tail[0] - odd['upperarm.L'].head[0];
    expect(Math.abs(evenX)).toBeGreaterThan(1e-6);
    expect(Math.abs(oddX)).toBeGreaterThan(1e-6);
    // The mirrored left arm points the other way.
    expect(Math.sign(evenX)).toBe(-Math.sign(oddX));
  });

  it('does not mirror a non-bilateral form', () => {
    const form = synthForm({ bilateral: false });
    for (const phase of phases) {
      expect(solveQigongPose(form, phase, 1)).toEqual(solveQigongPose(form, phase, 0));
    }
  });
});

describe('breath pace helpers', () => {
  it('clamps a scale into the live range, treating garbage as 1', () => {
    expect(clampBreathScale(Number.NaN)).toBe(1);
    expect(clampBreathScale(0)).toBe(0.75);
    expect(clampBreathScale(99)).toBe(1.45);
    expect(clampBreathScale(1)).toBe(1);
  });

  it('steps the scale one press at a time without leaving the range', () => {
    expect(nudgeBreathScale(1, 1)).toBe(1.1);
    expect(nudgeBreathScale(1, -1)).toBe(0.9);
    expect(nudgeBreathScale(0.75, -1)).toBe(0.75);
    expect(nudgeBreathScale(1.45, 1)).toBe(1.45);
  });

  it('scales only the inhale and exhale and leaves the input unchanged', () => {
    const stretched = scaleBreathCycle(CYCLE, 1.1);
    expect(stretched.inhaleSec).toBeCloseTo(6.05, 6);
    expect(stretched.exhaleSec).toBeCloseTo(6.05, 6);
    expect(stretched.topPauseSec).toBe(CYCLE.topPauseSec);
    expect(stretched.bottomPauseSec).toBe(CYCLE.bottomPauseSec);
    expect(stretched.reps).toBe(CYCLE.reps);
    expect(scaleBreathCycle(CYCLE, 99).inhaleSec).toBeCloseTo(5.5 * 1.45, 6);
    expect(CYCLE.inhaleSec).toBe(5.5);
    expect(CYCLE.exhaleSec).toBe(5.5);
  });
});
