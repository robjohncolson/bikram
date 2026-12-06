/**
 * The four-module Qigong curriculum, plus the Saturday onset warmup.
 *
 * Each module is an ordered playlist of forms from `./forms.ts`. The four
 * course modules are one stage of the weekly state-transfer arc: a short
 * sober baseline, the two halves of the sacramental session, and the days
 * that carry it back into ordinary life. `m0-onset-warmup` is a separate
 * quick-launch preset for the 3:00 AM handoff into 26 & 2; it is not part
 * of the four-module course list. `formIds` are checked against the
 * sixteen forms by `forms.test.ts`.
 */

import type { CourseModule } from './types';

/**
 * The 3:00 AM onset warmup: a softer, shorter arrival before Bikram.
 * Wuji is held for 90 seconds here; every other form keeps its authored length.
 * It is intentionally outside `COURSE_MODULES`, so the home course stays four.
 */
export const ONSET_WARMUP: CourseModule = {
  id: 'm0-onset-warmup',
  order: 0,
  title: '3:00 AM Onset Warmup',
  subtitle: 'A soft spine and open joints before 26 & 2 — ~35 min',
  estimatedMinutes: 35,
  recommendedContext: ['sacramental-onset'],
  framingText:
    'Designed to warm the spine, open the joints, and settle onset energy before transitioning into Bikram 26 & 2. Keep early stances slightly higher and softer, and let the breathing stay smooth and unforced.',
  somaticCheckpoint:
    'Notice the spine feeling warm and the breath still easy, ready to walk into the hot room.',
  formIds: [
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
  ],
  formDurations: { 'wuji-stance': 90 },
};

/** The four modules in teaching order, shortest (baseline) first. */
export const COURSE_MODULES: readonly CourseModule[] = [
  {
    id: 'm1-rooting',
    order: 1,
    title: 'Rooting & Listening',
    subtitle: 'Arrival, a soft shake, and the first still hold — ~20 min',
    estimatedMinutes: 20,
    recommendedContext: ['baseline', 'integration'],
    framingText:
      'Begin with the feet and the breath, letting the body remember that it is standing on something. The shake loosens the gates and the waist turns to wake the spine. Then stand still long enough to hear what is already moving, and seal the practice back into the Dan Tian.',
    somaticCheckpoint:
      'Notice one place the weight can soften into the floor without any effort to hold it.',
    formIds: [
      'wuji-stance',
      'shaking-nine-gates',
      'knocking-door-of-life',
      'pulling-down-heavens',
      'zhan-zhuang',
      'sealing-the-qi',
    ],
  },
  {
    id: 'm2-upper-brocades',
    order: 2,
    title: 'Breath-Motion Coupling',
    subtitle: 'The first four brocades drawn by the breath — ~25 min',
    estimatedMinutes: 25,
    recommendedContext: ['baseline', 'sacramental-onset'],
    framingText:
      'Let the breath lead and the arms follow, one movement to one long inhale and exhale. The first four brocades open the chest, the shoulders, and the waist without hurry. Finish in the tree hold, then bring the sky back down to the navel.',
    somaticCheckpoint:
      'Notice where the inhale begins to move you before you decide to move — then let the motion ride that rise.',
    formIds: [
      'wuji-stance',
      'shaking-nine-gates',
      'hold-up-heavens',
      'drawing-the-bow',
      'separating-heaven-earth',
      'wise-owl-gazes',
      'cloud-hands',
      'zhan-zhuang',
      'sealing-the-qi',
    ],
  },
  {
    id: 'm3-full-brocades',
    order: 3,
    title: 'Full Circulation — Eight Brocades',
    subtitle: 'All eight brocades, opened and closed — ~35 min',
    estimatedMinutes: 35,
    recommendedContext: ['baseline', 'sacramental-onset', 'sacramental-plateau'],
    framingText:
      'Work the whole set of eight brocades, letting each one pass through the whole body before the next begins. The waist leads, the breath paces, and nothing is forced past its edge. Close in stillness and gather what the circulation has stirred.',
    somaticCheckpoint:
      'Notice which brocade leaves the warmest sensation behind, and follow that warmth into the closing hold.',
    formIds: [
      'wuji-stance',
      'knocking-door-of-life',
      'hold-up-heavens',
      'drawing-the-bow',
      'separating-heaven-earth',
      'wise-owl-gazes',
      'swaying-head-tail',
      'two-hands-hold-feet',
      'clenching-fists',
      'bouncing-on-toes',
      'zhan-zhuang',
      'sealing-the-qi',
    ],
  },
  {
    id: 'm4-sacramental-arc',
    order: 4,
    title: 'The Sacramental Arc & Microcosmic Orbit',
    subtitle: 'The full ceremonial sequence, with the orbit — ~50 min',
    estimatedMinutes: 50,
    recommendedContext: ['sacramental-onset', 'sacramental-plateau'],
    framingText:
      'This is the long arc: arrival and grounding, the full eight brocades, then the gathering work that turns the light inward. Let the microcosmic orbit carry attention up the spine and down the front, unhurried and without strain. Seal it all at the Lower Dan Tian and carry one sensation out with you.',
    somaticCheckpoint:
      'Notice the point on the orbit where the light seems to pause by itself, and let that be the anchor you take into the week.',
    formIds: [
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
    ],
  },
];

const BY_ID: Record<string, CourseModule> = Object.fromEntries([
  [ONSET_WARMUP.id, ONSET_WARMUP],
  ...COURSE_MODULES.map((module) => [module.id, module] as const),
]);

/** Look a module up by id, including the onset warmup. */
export function getCourseModule(id: string): CourseModule | undefined {
  return BY_ID[id];
}

/** The module whose id is `id`, or the first module when it is unknown. */
export function resolveCourseModule(id: string | undefined): CourseModule {
  return (id !== undefined ? BY_ID[id] : undefined) ?? COURSE_MODULES[0];
}
