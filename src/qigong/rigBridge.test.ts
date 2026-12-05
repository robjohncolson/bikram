import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_BREATH_CYCLE,
  ENERGY_POINT_ANCHORS,
  breathPhaseAt,
  formToRigData,
  microcosmicOrbitPoint,
  rigPoseForPhase,
} from './rigBridge';
import EnergyOverlay from './EnergyOverlay';
import { QIGONG_FORMS, getQigongForm } from './forms';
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
  it('walks a three-keyframe form from keyframe to keyframe', () => {
    const form = getQigongForm('hold-up-heavens');
    expect(form?.keyframes.map((keyframe) => keyframe.phase)).toEqual([0, 0.5, 1]);

    expect(rigPoseForPhase(form!, 0)).toEqual({ from: 0, to: 1, t: 0 });
    expect(rigPoseForPhase(form!, 0.25)).toEqual({ from: 0, to: 1, t: 0.5 });
    expect(rigPoseForPhase(form!, 0.5)).toEqual({ from: 1, to: 2, t: 0 });
    expect(rigPoseForPhase(form!, 0.75)).toEqual({ from: 1, to: 2, t: 0.5 });
    expect(rigPoseForPhase(form!, 1)).toEqual({ from: 1, to: 2, t: 1 });
  });

  it('clamps phases outside [0, 1] to the opening or closing pose', () => {
    const form = getQigongForm('hold-up-heavens')!;
    expect(rigPoseForPhase(form, -2)).toEqual({ from: 0, to: 1, t: 0 });
    expect(rigPoseForPhase(form, 2)).toEqual({ from: 1, to: 2, t: 1 });
    expect(rigPoseForPhase(form, Number.NaN)).toEqual({ from: 0, to: 1, t: 0 });
  });

  it('handles a two-keyframe stillness form', () => {
    const form = getQigongForm('wuji-stance')!;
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
