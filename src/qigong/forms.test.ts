import { describe, expect, it } from 'vitest';
import { QIGONG_FORMS, QIGONG_FORM_IDS, getQigongForm } from './forms';
import { COURSE_MODULES, ONSET_WARMUP, getCourseModule, resolveCourseModule } from './course';
import { solveQigongPose } from './rigBridge';
import type { CourseModule, EnergyPointId, PracticeContext, QigongForm, QigongRigKeyframe } from './types';
import type { RigBoneEntry } from '../data/types';
import { BONE_NAMES } from '../rig/skeleton';
import { normalize } from '../rig/math';

const BONES = new Set<string>([...BONE_NAMES, 'pelvis.location']);

const POSITIONS = new Set(['standing', 'supine', 'prone', 'kneeling', 'seated']);

const ENERGY_POINTS: readonly EnergyPointId[] = [
  'yong-quan',
  'lower-dan-tian',
  'ming-men',
  'middle-dan-tian',
  'lao-gong',
  'upper-dan-tian',
  'baihui',
];

const CONTEXTS: readonly PracticeContext[] = [
  'baseline',
  'sacramental-onset',
  'sacramental-plateau',
  'integration',
];

const MODULE_IDS: readonly CourseModule['id'][] = [
  'm1-rooting',
  'm2-upper-brocades',
  'm3-full-brocades',
  'm4-sacramental-arc',
];

// The explicit spelling of Section 5.1, kept here so the registry cannot drift
// from the plan without a failing test.
const PLANNED_FORMS = [
  'wuji-stance',
  'shaking-nine-gates',
  'knocking-door-of-life',
  'hold-up-heavens',
  'drawing-the-bow',
  'separating-heaven-earth',
  'wise-owl-gazes',
  'swaying-head-tail',
  'two-hands-hold-feet',
  'clenching-fists',
  'bouncing-on-toes',
  'cloud-hands',
  'zhan-zhuang',
  'pulling-down-heavens',
  'microcosmic-orbit',
  'sealing-the-qi',
];

function entryOf(entry: RigBoneEntry): { dir: [number, number, number]; roll: number } {
  if (Array.isArray(entry)) return { dir: [entry[0], entry[1], entry[2]], roll: 0 };
  return { dir: [entry.dir[0], entry.dir[1], entry.dir[2]], roll: entry.roll ?? 0 };
}

function isFiniteVec(v: readonly number[]): boolean {
  return v.length === 3 && v.every((n) => Number.isFinite(n));
}

/**
 * Every authored direction is a real unit vector. The bridge normalises before
 * posing, but the authored tables should already be honest; this catches a
 * stray zero vector or a mistyped sign that would still "work" after
 * normalisation.
 */
function expectUnitDirections(form: QigongForm, keyframe: QigongRigKeyframe) {
  for (const [bone, entry] of Object.entries(keyframe.pose)) {
    const { dir, roll } = entryOf(entry);
    expect(isFiniteVec(dir), `${form.id} @${keyframe.phase} ${bone}: finite dir`).toBe(true);
    expect(Number.isFinite(roll), `${form.id} @${keyframe.phase} ${bone}: finite roll`).toBe(true);
    if (bone === 'pelvis.location') continue;
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    expect(len, `${form.id} @${keyframe.phase} ${bone}: direction is non-degenerate`).toBeGreaterThan(
      0.5,
    );
    const unit = normalize(dir);
    const err = Math.hypot(dir[0] - unit[0], dir[1] - unit[1], dir[2] - unit[2]);
    expect(err, `${form.id} @${keyframe.phase} ${bone}: direction is unit length`).toBeLessThan(0.06);
  }
}

function breathingCredit(form: QigongForm): number {
  if (form.mode === 'stillness') return form.defaultDurationSec ?? 0;
  const cycle = form.defaultCycle;
  if (!cycle) return 0;
  return cycle.reps * (cycle.inhaleSec + cycle.topPauseSec + cycle.exhaleSec + cycle.bottomPauseSec);
}

describe('Qigong form registry', () => {
  it('holds the sixteen planned forms, in the planned order, with unique ids', () => {
    expect(QIGONG_FORMS.map((form) => form.id)).toEqual(PLANNED_FORMS);
    expect([...QIGONG_FORM_IDS]).toEqual(PLANNED_FORMS);
    const ids = QIGONG_FORMS.map((form) => form.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('looks every form up by id and nothing else', () => {
    for (const form of QIGONG_FORMS) {
      expect(getQigongForm(form.id)).toBe(form);
    }
    expect(getQigongForm('not-a-form')).toBeUndefined();
  });

  it.each(QIGONG_FORMS)('$id has a complete, well-formed identity', (form) => {
    expect(form.name.trim().length).toBeGreaterThan(0);
    expect(form.pinyin.trim().length).toBeGreaterThan(0);
    expect(['grounding', 'circulation', 'stillness']).toContain(form.phase);
    expect(['cycle', 'stillness']).toContain(form.mode);
    expect(POSITIONS.has(form.position.start)).toBe(true);
    expect(POSITIONS.has(form.position.end)).toBe(true);
    expect(form.position.start).toBe('standing');
    expect(form.position.end).toBe('standing');
    expect(form.view.trim().length).toBeGreaterThan(0);
    expect(Number.isFinite(form.frame.center_z)).toBe(true);
    expect(Number.isFinite(form.frame.scale)).toBe(true);
    expect(form.meridians.length).toBeGreaterThan(0);
    expect(form.somaticCue.trim().length).toBeGreaterThan(0);
    expect(form.baselineRecallCue.trim().length).toBeGreaterThan(0);
    expect(form.activePoints.length).toBeGreaterThan(0);
    for (const point of form.activePoints) {
      expect(ENERGY_POINTS).toContain(point);
    }
  });
});

describe('Qigong keyframe clock', () => {
  it.each(QIGONG_FORMS)('$id keyframes are ordered, bounded, and open at 0', (form) => {
    expect(form.keyframes.length).toBeGreaterThanOrEqual(2);
    let previous = -1;
    for (const keyframe of form.keyframes) {
      expect(Number.isFinite(keyframe.phase)).toBe(true);
      expect(keyframe.phase).toBeGreaterThanOrEqual(0);
      expect(keyframe.phase).toBeLessThanOrEqual(1);
      expect(keyframe.phase).toBeGreaterThanOrEqual(previous);
      previous = keyframe.phase;
      expect(keyframe.label.trim().length).toBeGreaterThan(0);
    }
    expect(form.keyframes[0].phase).toBe(0);
    expect(form.keyframes[form.keyframes.length - 1].phase).toBe(1);
  });

  it.each(QIGONG_FORMS)('$id shows real motion between adjacent keyframes', (form) => {
    for (let i = 1; i < form.keyframes.length; i += 1) {
      const before = form.keyframes[i - 1];
      const after = form.keyframes[i];
      if (after.phase === before.phase) continue;
      expect(after.pose).not.toEqual(before.pose);
    }
  });

  it.each(QIGONG_FORMS)('$id only names real bones, with unit directions', (form) => {
    for (const keyframe of form.keyframes) {
      for (const bone of Object.keys(keyframe.pose)) {
        expect(BONES.has(bone), `${form.id}: unknown bone ${bone}`).toBe(true);
      }
      expectUnitDirections(form, keyframe);
    }
  });
});

describe('Qigong form timing', () => {
  it.each(QIGONG_FORMS)('$id declares the timing its mode needs', (form) => {
    if (form.mode === 'cycle') {
      const cycle = form.defaultCycle;
      expect(cycle).toBeDefined();
      if (!cycle) return;
      expect(Number.isInteger(cycle.reps)).toBe(true);
      expect(cycle.reps).toBeGreaterThan(0);
      for (const part of [cycle.inhaleSec, cycle.topPauseSec, cycle.exhaleSec, cycle.bottomPauseSec]) {
        expect(part).toBeGreaterThan(0);
      }
      // A full breath stays inside a calm 8–15 s window.
      const breathLen = cycle.inhaleSec + cycle.topPauseSec + cycle.exhaleSec + cycle.bottomPauseSec;
      expect(breathLen).toBeGreaterThanOrEqual(8);
      expect(breathLen).toBeLessThanOrEqual(15);
    } else {
      expect(form.defaultDurationSec).toBeDefined();
      expect(form.defaultDurationSec ?? 0).toBeGreaterThan(0);
    }
  });

  it('marks the Microcosmic Orbit as the orbit form', () => {
    expect(getQigongForm('microcosmic-orbit')?.showMicrocosmicOrbit).toBe(true);
    const others = QIGONG_FORMS.filter((form) => form.id !== 'microcosmic-orbit');
    expect(others.some((form) => form.showMicrocosmicOrbit === true)).toBe(false);
  });
});

describe('Qigong course modules', () => {
  it('holds the four planned modules in order', () => {
    expect(COURSE_MODULES.map((module) => module.id)).toEqual([...MODULE_IDS]);
    expect(COURSE_MODULES.map((module) => module.order)).toEqual([1, 2, 3, 4]);
  });

  it('looks modules up by id, with a safe default', () => {
    for (const module of COURSE_MODULES) {
      expect(getCourseModule(module.id)).toBe(module);
    }
    expect(getCourseModule('m9-nope')).toBeUndefined();
    expect(resolveCourseModule('m3-full-brocades')).toBe(COURSE_MODULES[2]);
    expect(resolveCourseModule(undefined)).toBe(COURSE_MODULES[0]);
    expect(resolveCourseModule('m9-nope')).toBe(COURSE_MODULES[0]);
    expect(getCourseModule('m0-onset-warmup')).toBe(ONSET_WARMUP);
    expect(COURSE_MODULES.some((module) => module.id === 'm0-onset-warmup')).toBe(false);
  });

  it('offers the 3:00 AM onset warmup as its own preset', () => {
    expect(ONSET_WARMUP.order).toBe(0);
    expect(ONSET_WARMUP.estimatedMinutes).toBe(35);
    expect(ONSET_WARMUP.recommendedContext).toEqual(['sacramental-onset']);
    expect(ONSET_WARMUP.formIds).toEqual([
      'wuji-stance',
      'shaking-nine-gates',
      'knocking-door-of-life',
      'hold-up-heavens',
      'drawing-the-bow',
      'separating-heaven-earth',
      'wise-owl-gazes',
      'swaying-head-tail',
      'pulling-down-heavens',
      'zhan-zhuang',
      'sealing-the-qi',
    ]);
    expect(ONSET_WARMUP.formDurations).toEqual({ 'wuji-stance': 90 });
    expect(ONSET_WARMUP.framingText).toContain('Bikram 26');
    for (const id of ONSET_WARMUP.formIds) {
      expect(getQigongForm(id), `onset: unknown form ${id}`).toBeDefined();
    }
    const formsMinutes =
      (ONSET_WARMUP.formIds.reduce((sum, id) => {
        const entry = getQigongForm(id) as QigongForm;
        const credit = id === 'wuji-stance' ? 90 : breathingCredit(entry);
        return sum + credit;
      }, 0) +
        ONSET_WARMUP.formIds.length * 10) /
      60;
    expect(ONSET_WARMUP.estimatedMinutes).toBeGreaterThanOrEqual(formsMinutes);
    expect(ONSET_WARMUP.estimatedMinutes).toBeLessThanOrEqual(formsMinutes + 30);
  });

  it.each(COURSE_MODULES)('$id has complete metadata and real forms', (module) => {
    expect(module.title.trim().length).toBeGreaterThan(0);
    expect(module.subtitle.trim().length).toBeGreaterThan(0);
    expect(module.framingText.trim().length).toBeGreaterThan(0);
    expect(module.somaticCheckpoint.trim().length).toBeGreaterThan(0);
    expect(module.estimatedMinutes).toBeGreaterThan(0);
    expect(module.recommendedContext.length).toBeGreaterThan(0);
    for (const context of module.recommendedContext) {
      expect(CONTEXTS).toContain(context);
    }
    expect(module.formIds.length).toBeGreaterThan(0);
    expect(new Set(module.formIds).size).toBe(module.formIds.length);
    for (const id of module.formIds) {
      expect(getQigongForm(id), `${module.id}: unknown form ${id}`).toBeDefined();
    }
  });

  it('sends every form through at least one module', () => {
    const used = new Set(COURSE_MODULES.flatMap((module) => module.formIds));
    for (const form of QIGONG_FORMS) {
      expect(used.has(form.id), `${form.id} is not in any module`).toBe(true);
    }
  });

  it.each(COURSE_MODULES)('$id estimates a duration that contains its forms', (module) => {
    // Ten seconds of transition per form, matching the player's cross-fade.
    const formsMinutes =
      (module.formIds.reduce((sum, id) => sum + breathingCredit(getQigongForm(id) as QigongForm), 0) +
        module.formIds.length * 10) /
      60;
    // The estimate never understates the forms and leaves room (≤ 30 min)
    // for the teacher's pacing and the settling between them.
    expect(module.estimatedMinutes).toBeGreaterThanOrEqual(formsMinutes);
    expect(module.estimatedMinutes).toBeLessThanOrEqual(formsMinutes + 30);
  });
});

describe('Qigong anatomy', () => {
  it('keeps every authored clavicle level', () => {
    for (const form of QIGONG_FORMS) {
      for (const keyframe of form.keyframes) {
        for (const bone of ['clavicle.L', 'clavicle.R']) {
          const entry = keyframe.pose[bone];
          if (!entry) continue;
          expect(
            Math.abs(entryOf(entry).dir[2]),
            `${form.id} @${keyframe.phase} ${bone}: no vertical clavicle`,
          ).toBeLessThan(0.5);
        }
      }
    }
  });

  it('gives the circular forms four to six keyframes', () => {
    const circular = [
      'hold-up-heavens',
      'two-hands-hold-feet',
      'pulling-down-heavens',
      'swaying-head-tail',
      'cloud-hands',
      'knocking-door-of-life',
    ];
    for (const id of circular) {
      const form = getQigongForm(id);
      expect(form, `${id} is missing`).toBeDefined();
      const count = form?.keyframes.length ?? 0;
      expect(count, `${id}: at least four keyframes`).toBeGreaterThanOrEqual(4);
      expect(count, `${id}: at most six keyframes`).toBeLessThanOrEqual(6);
    }
  });

  it('marks exactly the bilateral forms', () => {
    const bilateral = [
      'knocking-door-of-life',
      'drawing-the-bow',
      'separating-heaven-earth',
      'wise-owl-gazes',
      'swaying-head-tail',
      'clenching-fists',
      'cloud-hands',
    ];
    for (const form of QIGONG_FORMS) {
      expect(form.bilateral === true, `${form.id}: bilateral flag`).toBe(bilateral.includes(form.id));
    }
  });

  it('assigns bounce and heel-drop only to their own forms', () => {
    expect(getQigongForm('shaking-nine-gates')?.motionCurve).toBe('bounce');
    expect(getQigongForm('bouncing-on-toes')?.motionCurve).toBe('heel-drop');
    for (const form of QIGONG_FORMS) {
      if (form.id === 'shaking-nine-gates' || form.id === 'bouncing-on-toes') continue;
      expect(['breath', undefined], `${form.id}: motion curve`).toContain(form.motionCurve);
    }
  });

  it('pulls down the heavens through wide, overhead and descending arms', () => {
    const form = getQigongForm('pulling-down-heavens');
    expect(form).toBeDefined();
    if (!form) return;

    const upperarmAt = (phase: number) => {
      const keyframe = form.keyframes.find((entry) => entry.phase === phase);
      expect(keyframe, `phase ${phase} is authored`).toBeDefined();
      return entryOf((keyframe as QigongRigKeyframe).pose['upperarm.L']).dir;
    };

    const wide = upperarmAt(0.25);
    expect(wide[2], 'inhale: arms wide and lifting').toBeGreaterThan(0.2);
    expect(Math.abs(wide[0]), 'inhale: arms wide').toBeGreaterThan(0.7);

    const overhead = upperarmAt(0.5);
    expect(overhead[2], 'peak inhale: overhead').toBeGreaterThan(0.9);

    const descending = upperarmAt(0.75);
    expect(descending[2], 'exhale: descending').toBeLessThan(0);
  });

  it('solves every form at every phase and rep without a NaN', () => {
    const phases = [0, 0.25, 0.5, 0.75, 1];
    for (const form of QIGONG_FORMS) {
      for (const phase of phases) {
        for (const repIndex of [0, 1]) {
          const solved = solveQigongPose(form, phase, repIndex);
          for (const [bone, joint] of Object.entries(solved)) {
            for (const value of [...joint.head, ...joint.tail]) {
              expect(
                Number.isFinite(value),
                `${form.id} @${phase} rep${repIndex} ${bone}: finite coordinate`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('keeps the shaking form arms down', () => {
    const form = getQigongForm('shaking-nine-gates');
    expect(form).toBeDefined();
    if (!form) return;
    for (const keyframe of form.keyframes) {
      for (const bone of ['upperarm.L', 'upperarm.R']) {
        expect(
          entryOf(keyframe.pose[bone]).dir[2],
          `${bone} @${keyframe.phase}: arms stay down`,
        ).toBeLessThan(0.5);
      }
    }
  });
});
