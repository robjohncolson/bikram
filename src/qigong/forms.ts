/**
 * The sixteen core Qigong forms: eight brocades, the arrival/settling
 * movements, and the stillness/gathering work that closes a session.
 *
 * Every pose is authored as WORLD-SPACE bone directions, exactly as the live
 * figure reads them (`RigStagePose` in `src/data/types.ts`): `+X` is the
 * mannequin's left, `-Y` the way it faces, `+Z` up. A bone's entry is the
 * direction its head → tail points; `{ dir, roll }` is that direction plus a
 * twist about it. A bone left out of a pose stands at its REST direction
 * (arms hanging, feet forward), so quiet standing poses stay short and only
 * the bones that move are listed.
 *
 * Directions are kept close to unit length (the bridge normalises, but the
 * authored tables should read cleanly); `forms.test.ts` guards that, the bone
 * names, the keyframe clock, and the course wiring.
 *
 * The keyframe clock runs [0, 1] per breath: 0 = bottom/start, 0.5 = peak
 * inhale, 1 = return. A `cycle` form loops that clock `defaultCycle.reps`
 * times; a `stillness` form holds its (near-identical) keyframes for
 * `defaultDurationSec`.
 */

import type { BreathCycleConfig, QigongForm, QigongRigKeyframe } from './types';
import type { RigFrame, RigStagePose, RigVec3 } from '../data/types';
import { normalize } from '../rig/math';

/** The form ids in teaching order (Arrival → Circulation → Stillness). */
export const QIGONG_FORM_IDS = [
  // Phase I — Arrival & Grounding
  'wuji-stance',
  'shaking-nine-gates',
  'knocking-door-of-life',
  // Phase II — Dredging & Circulating
  'hold-up-heavens',
  'drawing-the-bow',
  'separating-heaven-earth',
  'wise-owl-gazes',
  'swaying-head-tail',
  'two-hands-hold-feet',
  'clenching-fists',
  'bouncing-on-toes',
  'cloud-hands',
  // Phase III — Gathering, Orbiting & Stillness
  'zhan-zhuang',
  'pulling-down-heavens',
  'microcosmic-orbit',
  'sealing-the-qi',
] as const;

/** A form id, kept in step with the registry below. */
export type QigongFormId = (typeof QIGONG_FORM_IDS)[number];

// ------------------------------------------------------------ pose vocabulary

const dir = (x: number, y: number, z: number): RigVec3 => normalize([x, y, z]);
const twist = (x: number, y: number, z: number, roll: number) => ({ dir: dir(x, y, z), roll });

/** Hanging arms, brushed a little away from the ribs (Wuji's quiet stance). */
const armsResting: RigStagePose = {
  'upperarm.L': dir(0.08, 0, -1),
  'upperarm.R': dir(-0.08, 0, -1),
  'forearm.L': dir(0.05, 0, -1),
  'forearm.R': dir(-0.05, 0, -1),
  'hand.L': dir(-0.02, -0.25, -0.97),
  'hand.R': dir(0.02, -0.25, -0.97),
};

/** Arms swept overhead, palms toward the sky. */
const armsOverhead: RigStagePose = {
  'upperarm.L': dir(0.16, 0, 1),
  'upperarm.R': dir(-0.16, 0, 1),
  'forearm.L': dir(0.05, 0, 1),
  'forearm.R': dir(-0.05, 0, 1),
  'hand.L': dir(-0.06, -0.1, 1),
  'hand.R': dir(0.06, -0.1, 1),
};

/** Arms rounded as if embracing a tree (Zhan Zhuang and the orbit). */
const armsHoldingTree: RigStagePose = {
  'upperarm.L': dir(0.22, -0.35, -1),
  'upperarm.R': dir(-0.22, -0.35, -1),
  'forearm.L': dir(-0.85, -0.35, 0.15),
  'forearm.R': dir(0.85, -0.35, 0.15),
  'hand.L': dir(0.3, 0, 1),
  'hand.R': dir(-0.3, 0, 1),
};

/** The right arm reaching forward and the left drawing the bowstring back. */
const drawingBow: RigStagePose = {
  'upperarm.R': dir(0, -1, 0.02),
  'forearm.R': dir(0, -1, 0),
  'hand.R': dir(0, -1, 0),
  'upperarm.L': dir(-0.15, -0.55, 0.05),
  'forearm.L': dir(-0.9, 0.3, 0.1),
  'hand.L': dir(0, -0.2, 1),
};

/** Left palm lifts to the sky while the right presses toward the earth. */
const heavenEarthPose: RigStagePose = {
  'upperarm.L': dir(0.08, 0, 1),
  'forearm.L': dir(0.02, 0, 1),
  'hand.L': dir(-0.1, 0, 1),
  'upperarm.R': dir(-0.08, 0, -1),
  'forearm.R': dir(-0.02, 0, -1),
  'hand.R': dir(0.1, -0.1, -1),
};

/** Palms layered over the Lower Dan Tian, the left resting in the right. */
const sealingPalms: RigStagePose = {
  'upperarm.L': dir(0.35, -0.3, -0.9),
  'upperarm.R': dir(-0.35, -0.3, -0.9),
  'forearm.L': dir(-0.85, -0.3, -0.1),
  'forearm.R': dir(0.85, -0.3, -0.1),
  'hand.L': dir(-0.2, 0, 1),
  'hand.R': dir(0.2, 0, 1),
};

/** A wide horse stance (used by the fist work). */
const horseStance: RigStagePose = {
  'thigh.L': dir(1, 0, -1),
  'thigh.R': dir(-1, 0, -1),
  'shin.L': dir(-0.35, 0, -1),
  'shin.R': dir(0.35, 0, -1),
  'foot.L': dir(0.3, -1, -0.1),
  'foot.R': dir(-0.3, -1, -0.1),
  'pelvis.location': [0, 0, -0.12],
};

/** Slightly bent knees with the heels lifted (the bounce on the toes). */
const toesLifted: RigStagePose = {
  'thigh.L': dir(0, -0.02, -1),
  'thigh.R': dir(0, -0.02, -1),
  'shin.L': dir(0, 0.08, -1),
  'shin.R': dir(0, 0.08, -1),
  'foot.L': dir(0, -0.3, -1),
  'foot.R': dir(0, -0.3, -1),
};

// ------------------------------------------------------------- keyframe tools

type KeyframeSeed = Omit<QigongRigKeyframe, 'pose'> & { pose?: RigStagePose };

/** Compose layered pose fragments, later layers winning. */
function pose(...parts: RigStagePose[]): RigStagePose {
  return Object.assign({}, ...parts);
}

/** Fill each seed's pose (or default it) and stamp the keyframe id-free shape. */
function keyframes(seeds: KeyframeSeed[], fallback: RigStagePose): QigongRigKeyframe[] {
  return seeds.map((seed) => ({
    ...seed,
    pose: seed.pose ?? fallback,
  }));
}

const STANDING_FRAME: RigFrame = { center_z: 1.0, scale: 2.5 };
const WIDE_FRAME: RigFrame = { center_z: 1.0, scale: 2.6 };

const slowBreath: BreathCycleConfig = {
  reps: 6,
  inhaleSec: 5.5,
  topPauseSec: 0.7,
  exhaleSec: 5.5,
  bottomPauseSec: 0.7,
};

function breath(reps: number): BreathCycleConfig {
  return { ...slowBreath, reps };
}

const wujiPose = pose(armsResting);
const treePose = pose(armsHoldingTree, {
  'thigh.L': dir(0.02, -0.04, -1),
  'thigh.R': dir(-0.02, -0.04, -1),
  'shin.L': dir(0, 0.06, -1),
  'shin.R': dir(0, 0.06, -1),
});
const sealPose = pose(sealingPalms);

const leadingArm = pose(armsHoldingTree, {
  'upperarm.L': dir(-0.1, -0.55, -0.83),
  'forearm.L': dir(0.9, -0.35, 0.15),
});

const followingArm = pose(armsHoldingTree, {
  'upperarm.R': dir(0.1, -0.55, -0.83),
  'forearm.R': dir(-0.9, -0.35, 0.15),
});

// --------------------------------------------------------------- form defs

const wujiStance: QigongForm = {
  id: 'wuji-stance',
  name: 'Wuji Stance',
  pinyin: 'Wú Jí Zhàn Zhuāng',
  phase: 'grounding',
  mode: 'stillness',
  defaultDurationSec: 120,
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Chong Mai'],
  activePoints: ['yong-quan', 'lower-dan-tian', 'baihui'],
  somaticCue: 'Stand as though suspended from the crown, weight through the soles.',
  baselineRecallCue:
    'Tomorrow, find the same soft fall of weight into both feet while standing in a queue or at the sink.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Standing', pose: wujiPose },
      {
        phase: 1,
        label: 'Settling tall',
        pose: pose(wujiPose, {
          'upperarm.L': dir(0.09, 0, -1),
          'upperarm.R': dir(-0.09, 0, -1),
        }),
      },
    ],
    wujiPose,
  ),
};

const shakingNineGates: QigongForm = {
  id: 'shaking-nine-gates',
  name: 'Shaking the Nine Gates',
  pinyin: 'Chàn Dǒu Jiǔ Qiào',
  phase: 'grounding',
  mode: 'cycle',
  defaultCycle: breath(7),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['yong-quan', 'ming-men', 'baihui'],
  somaticCue: 'Let a small bounce travel from the knees up through the spine.',
  baselineRecallCue:
    'Recall the loose, humming quality of the legs after the shake, and let it return while you walk.',
  keyframes: keyframes(
    [
      {
        phase: 0,
        label: 'Soft knees',
        pose: pose(armsResting, {
          'thigh.L': dir(0.02, -0.05, -1),
          'thigh.R': dir(-0.02, -0.05, -1),
          'shin.L': dir(0, 0.1, -1),
          'shin.R': dir(0, 0.1, -1),
        }),
      },
      {
        phase: 0.5,
        label: 'Bouncing up',
        pose: pose(armsOverhead, {
          'thigh.L': dir(0, 0.03, -1),
          'thigh.R': dir(0, 0.03, -1),
          'shin.L': dir(0, -0.06, -1),
          'shin.R': dir(0, -0.06, -1),
        }),
      },
      { phase: 1, label: 'Soft knees' },
    ],
    pose(armsResting, {
      'thigh.L': dir(0.02, -0.05, -1),
      'thigh.R': dir(-0.02, -0.05, -1),
      'shin.L': dir(0, 0.1, -1),
      'shin.R': dir(0, 0.1, -1),
    }),
  ),
};

const knockingDoorOfLife: QigongForm = {
  id: 'knocking-door-of-life',
  name: 'Knocking on the Door of Life',
  pinyin: 'Qiāo Mìng Mén',
  phase: 'grounding',
  mode: 'cycle',
  defaultCycle: breath(8),
  position: { start: 'standing', end: 'standing' },
  view: 'quarter',
  frame: STANDING_FRAME,
  meridians: ['Dai Mai', 'Du Mai', 'Ren Mai'],
  activePoints: ['ming-men', 'lower-dan-tian', 'lao-gong'],
  somaticCue: 'Turn from the ribs, letting the arms swing soft behind the hands.',
  baselineRecallCue:
    'Recall the ease of a waist-led turn; try it at your desk tomorrow with the arms loose.',
  keyframes: keyframes(
    [
      {
        phase: 0,
        label: 'Facing forward',
        pose: pose(armsResting, {
          'spine.lower': twist(0, 0, 1, -6),
          'spine.upper': twist(0, 0, 1, -6),
        }),
      },
      {
        phase: 0.5,
        label: 'Turning to the right',
        pose: pose(armsResting, {
          'spine.lower': twist(0.12, 0, 1, 26),
          'spine.upper': twist(0.12, 0, 1, 26),
          'clavicle.L': twist(0, 0, 1, 26),
          'clavicle.R': twist(0, 0, 1, 26),
        }),
      },
      { phase: 1, label: 'Facing forward' },
    ],
    pose(armsResting, {
      'spine.lower': twist(0, 0, 1, -6),
      'spine.upper': twist(0, 0, 1, -6),
    }),
  ),
};

const holdUpHeavens: QigongForm = {
  id: 'hold-up-heavens',
  name: 'Two Hands Hold Up the Heavens',
  pinyin: 'Shuāng Shǒu Tuō Tiān',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['San Jiao', 'Du Mai'],
  activePoints: ['lao-gong', 'baihui', 'lower-dan-tian'],
  somaticCue: 'Lift from the ribs and reach through both little fingers.',
  baselineRecallCue:
    'Recall the long line from waist to fingertips, and reclaim it whenever your shoulders creep up.',
  keyframes: keyframes(
    [
      {
        phase: 0,
        label: 'Hands at the Dan Tian',
        pose: pose(armsResting, {
          'upperarm.L': dir(0.18, -0.3, -0.94),
          'upperarm.R': dir(-0.18, -0.3, -0.94),
          'forearm.L': dir(-0.6, -0.3, -0.2),
          'forearm.R': dir(0.6, -0.3, -0.2),
        }),
      },
      { phase: 0.5, label: 'Reaching up', pose: pose(armsOverhead) },
      { phase: 1, label: 'Hands at the Dan Tian' },
    ],
    pose(armsResting),
  ),
};

const drawingTheBow: QigongForm = {
  id: 'drawing-the-bow',
  name: 'Drawing the Bow',
  pinyin: 'Zuǒ Yòu Kāi Gōng',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'quarter',
  frame: WIDE_FRAME,
  meridians: ['Lung', 'Large Intestine', 'Ren Mai'],
  activePoints: ['lao-gong', 'middle-dan-tian', 'ming-men'],
  somaticCue: 'Open across the chest as one arm pushes and the other draws back.',
  baselineRecallCue:
    'Recall the wide across-the-chest feeling, and open your arms that way once tomorrow.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Arms low', pose: pose(armsResting) },
      {
        phase: 0.5,
        label: 'Drawing the bow',
        pose: pose(drawingBow, {
          'spine.lower': twist(0, 0, 1, 14),
          'spine.upper': twist(0, 0, 1, 14),
          'clavicle.L': twist(0, 0, 1, 14),
          'clavicle.R': twist(0, 0, 1, 14),
        }),
      },
      { phase: 1, label: 'Arms low' },
    ],
    pose(armsResting),
  ),
};

const separatingHeavenEarth: QigongForm = {
  id: 'separating-heaven-earth',
  name: 'Separating Heaven and Earth',
  pinyin: 'Tiáo Lǐ Pí Wèi',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['Stomach', 'Spleen', 'Ren Mai'],
  activePoints: ['lao-gong', 'lower-dan-tian', 'baihui'],
  somaticCue: 'One palm opens to the sky and the other presses toward the earth.',
  baselineRecallCue:
    'Recall the clean stretch up one side and down the other, and use it after a long sitting spell.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Arms low', pose: pose(armsResting) },
      { phase: 0.5, label: 'Heaven and earth', pose: pose(heavenEarthPose) },
      { phase: 1, label: 'Arms low' },
    ],
    pose(armsResting),
  ),
};

const wiseOwlGazes: QigongForm = {
  id: 'wise-owl-gazes',
  name: 'Wise Owl Gazes Backwards',
  pinyin: 'Wǔ Láo Qī Shāng',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'quarter-back',
  frame: STANDING_FRAME,
  meridians: ['Du Mai', 'Yang Qiao Mai'],
  activePoints: ['baihui', 'middle-dan-tian', 'ming-men'],
  somaticCue: 'Turn the head gently and let the eyes lead the gaze over the shoulder.',
  baselineRecallCue:
    'Recall the loose neck and soft gaze, and look away from the screen that way tomorrow.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Gazing forward', pose: pose(armsResting) },
      {
        phase: 0.5,
        label: 'Gazing right',
        pose: pose(armsResting, {
          'neck': twist(0.15, 0, 1, 55),
          'head': twist(0.15, 0, 1, 55),
          'spine.upper': twist(0.04, 0, 1, 10),
        }),
      },
      { phase: 1, label: 'Gazing forward' },
    ],
    pose(armsResting),
  ),
};

const swayingHeadTail: QigongForm = {
  id: 'swaying-head-tail',
  name: 'Swaying the Head and Shaking the Tail',
  pinyin: 'Yáo Tóu Bǎi Wěi',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'side',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['ming-men', 'lower-dan-tian', 'baihui'],
  somaticCue: 'Let the head float back as the hips press forward into a gentle arch.',
  baselineRecallCue:
    'Recall the open front of the body, and take one soft back-bend on waking tomorrow.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Standing', pose: pose(armsResting) },
      {
        phase: 0.5,
        label: 'Arching back',
        pose: pose(armsResting, {
          'pelvis.location': [0, -0.05, 0],
          'pelvis': twist(0, 0.2, 0.98, 4),
          'spine.lower': twist(0, 0.35, 0.94, 0),
          'spine.upper': twist(0, 0.55, 0.84, 0),
          'neck': twist(0, 0.65, 0.76, 0),
          'head': twist(0, 0.6, 0.8, 0),
        }),
      },
      { phase: 1, label: 'Standing' },
    ],
    pose(armsResting),
  ),
};

const twoHandsHoldFeet: QigongForm = {
  id: 'two-hands-hold-feet',
  name: 'Two Hands Hold the Feet',
  pinyin: 'Liǎng Shǒu Pān Zú',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'side',
  frame: { center_z: 0.95, scale: 2.2 },
  meridians: ['Kidney', 'Du Mai', 'Bladder'],
  activePoints: ['yong-quan', 'ming-men', 'lao-gong'],
  somaticCue: 'Fold from the hips and let the spine pour down toward the feet.',
  baselineRecallCue:
    'Recall the long, quiet exhale of the fold, and bend forward once tomorrow to meet it.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Standing tall', pose: pose(armsResting) },
      {
        phase: 0.5,
        label: 'Folding down',
        pose: pose(
          {
            'upperarm.L': dir(0.1, -0.5, -0.86),
            'upperarm.R': dir(-0.1, -0.5, -0.86),
            'forearm.L': dir(0.1, -0.7, -0.7),
            'forearm.R': dir(-0.1, -0.7, -0.7),
            'hand.L': dir(0, -0.9, -0.4),
            'hand.R': dir(0, -0.9, -0.4),
          },
          {
            'thigh.L': dir(0.02, -0.1, -1),
            'thigh.R': dir(-0.02, -0.1, -1),
            'shin.L': dir(0, 0.2, -1),
            'shin.R': dir(0, 0.2, -1),
            'pelvis.location': [0, 0, -0.06],
            'pelvis': twist(0, -0.45, 0.89, 0),
            'spine.lower': twist(0, -0.85, -0.53, 0),
            'spine.upper': twist(0, -0.95, -0.3, 0),
            'neck': twist(0, -0.97, -0.22, 0),
            'head': twist(0, -0.9, -0.4, 0),
          },
        ),
      },
      { phase: 1, label: 'Standing tall' },
    ],
    pose(armsResting),
  ),
};

const clenchingFists: QigongForm = {
  id: 'clenching-fists',
  name: 'Clenching the Fists with Focused Gaze',
  pinyin: 'Cuán Quán Nù Mù',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['Liver', 'Gallbladder', 'Dai Mai'],
  activePoints: ['lao-gong', 'middle-dan-tian', 'yong-quan'],
  somaticCue: 'Sit into the horse stance and let a steady gaze carry the punch.',
  baselineRecallCue:
    'Recall the grounded, ready legs, and stand in that stance for a breath before a hard task.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Horse stance', pose: pose(horseStance, armsResting) },
      {
        phase: 0.5,
        label: 'Punching forward',
        pose: pose(horseStance, {
          'upperarm.L': dir(0.25, -0.9, -0.2),
          'upperarm.R': dir(-0.25, -0.9, -0.2),
          'forearm.L': dir(0, -1, 0),
          'forearm.R': dir(0, -1, 0),
          'hand.L': dir(0, -1, 0.1),
          'hand.R': dir(0, -1, 0.1),
          'neck': twist(0, 0, 1, 2),
        }),
      },
      { phase: 1, label: 'Horse stance' },
    ],
    pose(horseStance, armsResting),
  ),
};

const bouncingOnToes: QigongForm = {
  id: 'bouncing-on-toes',
  name: 'Bouncing Seven Times on the Toes',
  pinyin: 'Bèi Hòu Qī Diān',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(7),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Bladder', 'Kidney', 'Du Mai'],
  activePoints: ['yong-quan', 'baihui', 'ming-men'],
  somaticCue: 'Rise onto the balls of the feet and let the heels drop soft.',
  baselineRecallCue:
    'Recall the spring through the calves, and rise onto your toes once tomorrow to find it.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Heels down', pose: pose(armsResting) },
      {
        phase: 0.5,
        label: 'Lifting the heels',
        pose: pose(toesLifted, {
          'upperarm.L': dir(0.2, 0, 1),
          'upperarm.R': dir(-0.2, 0, 1),
          'forearm.L': dir(0.06, 0, 1),
          'forearm.R': dir(-0.06, 0, 1),
        }),
      },
      { phase: 1, label: 'Heels down' },
    ],
    pose(armsResting),
  ),
};

const cloudHands: QigongForm = {
  id: 'cloud-hands',
  name: 'Cloud Hands',
  pinyin: 'Yún Shǒu',
  phase: 'circulation',
  mode: 'cycle',
  defaultCycle: breath(8),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['Dai Mai', 'Ren Mai', 'Du Mai'],
  activePoints: ['lao-gong', 'middle-dan-tian', 'lower-dan-tian'],
  somaticCue: 'Let the waist turn the arms, one hand rising as the other sinks.',
  baselineRecallCue:
    'Recall the slow spiral of the waist, and turn that way once tomorrow with the arms loose.',
  keyframes: keyframes(
    [
      {
        phase: 0,
        label: 'Left hand high',
        pose: pose(leadingArm, {
          'spine.lower': twist(0, 0, 1, -10),
          'spine.upper': twist(0, 0, 1, -10),
          'thigh.L': dir(0.03, 0, -1),
          'thigh.R': dir(-0.03, 0, -1),
          'shin.L': dir(-0.02, 0, -1),
          'shin.R': dir(0.02, 0, -1),
        }),
      },
      {
        phase: 0.5,
        label: 'Right hand high',
        pose: pose(followingArm, {
          'spine.lower': twist(0, 0, 1, 10),
          'spine.upper': twist(0, 0, 1, 10),
          'thigh.L': dir(0.03, 0, -1),
          'thigh.R': dir(-0.03, 0, -1),
          'shin.L': dir(-0.02, 0, -1),
          'shin.R': dir(0.02, 0, -1),
        }),
      },
      { phase: 1, label: 'Left hand high' },
    ],
    pose(leadingArm),
  ),
};

const zhanZhuang: QigongForm = {
  id: 'zhan-zhuang',
  name: 'Zhan Zhuang — Embracing the Tree',
  pinyin: 'Zhàn Zhuāng',
  phase: 'stillness',
  mode: 'stillness',
  defaultDurationSec: 180,
  position: { start: 'standing', end: 'standing' },
  view: 'side',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['yong-quan', 'lower-dan-tian', 'lao-gong'],
  somaticCue: 'Hold the rounded arms as if around a tree, breath low and quiet.',
  baselineRecallCue:
    'Recall the warm, held quality of the arms, and hold them that way for ten breaths tomorrow.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Embracing the tree', pose: treePose },
      {
        phase: 0.5,
        label: 'Settling into the hold',
        pose: pose(treePose, {
          'forearm.L': dir(-0.82, -0.38, 0.15),
          'forearm.R': dir(0.82, -0.38, 0.15),
        }),
      },
      { phase: 1, label: 'Embracing the tree' },
    ],
    treePose,
  ),
};

const pullingDownHeavens: QigongForm = {
  id: 'pulling-down-heavens',
  name: 'Pulling Down the Heavens',
  pinyin: 'Chēng Tiān Lǐ Sān Jiāo',
  phase: 'stillness',
  mode: 'cycle',
  defaultCycle: breath(6),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['San Jiao', 'Ren Mai'],
  activePoints: ['lao-gong', 'upper-dan-tian', 'lower-dan-tian'],
  somaticCue: 'Gather the sky in both palms and settle it slowly to the Dan Tian.',
  baselineRecallCue:
    'Recall the falling warmth as the palms descend, and repeat one slow pass tomorrow evening.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Reaching up', pose: pose(armsOverhead) },
      {
        phase: 0.5,
        label: 'Pulling down',
        pose: pose(armsResting, {
          'upperarm.L': dir(0.2, -0.1, -1),
          'upperarm.R': dir(-0.2, -0.1, -1),
          'forearm.L': dir(0.05, -0.15, -1),
          'forearm.R': dir(-0.05, -0.15, -1),
          'hand.L': dir(-0.1, -0.6, -0.8),
          'hand.R': dir(0.1, -0.6, -0.8),
        }),
      },
      { phase: 1, label: 'Reaching up' },
    ],
    pose(armsOverhead),
  ),
};

const microcosmicOrbit: QigongForm = {
  id: 'microcosmic-orbit',
  name: 'Microcosmic Orbit',
  pinyin: 'Xiǎo Zhōu Tiān',
  phase: 'stillness',
  mode: 'cycle',
  defaultCycle: breath(9),
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Du Mai', 'Ren Mai'],
  activePoints: ['lower-dan-tian', 'ming-men', 'baihui', 'upper-dan-tian'],
  somaticCue: 'Trace golden light up the spine on the inhale, down the front on the exhale.',
  baselineRecallCue:
    'Recall one point on the orbit — the crown, the heart, the navel — and rest there for a breath tomorrow.',
  showMicrocosmicOrbit: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Light at the Dan Tian', pose: sealPose },
      {
        phase: 0.5,
        label: 'Light at the crown',
        pose: pose(sealPose, {
          'spine.lower': twist(0, -0.03, 1, 0),
          'spine.upper': twist(0, -0.05, 1, 0),
          'neck': twist(0, -0.04, 1, 0),
        }),
      },
      { phase: 1, label: 'Light returns to the Dan Tian' },
    ],
    sealPose,
  ),
};

const sealingTheQi: QigongForm = {
  id: 'sealing-the-qi',
  name: 'Sealing the Qi',
  pinyin: 'Shōu Gōng',
  phase: 'stillness',
  mode: 'stillness',
  defaultDurationSec: 60,
  position: { start: 'standing', end: 'standing' },
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai'],
  activePoints: ['lower-dan-tian', 'lao-gong'],
  somaticCue: 'Rest the palms over the Lower Dan Tian and seal the practice.',
  baselineRecallCue:
    'Recall the warmth beneath the palms, and cover the navel that way for three breaths tomorrow.',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Palms over the Dan Tian', pose: sealPose },
      {
        phase: 1,
        label: 'Holding the seal',
        pose: pose(sealPose, {
          'forearm.L': dir(-0.86, -0.28, -0.12),
          'forearm.R': dir(0.86, -0.28, -0.12),
        }),
      },
    ],
    sealPose,
  ),
};

// ---------------------------------------------------------------- registry

export const QIGONG_FORMS: readonly QigongForm[] = [
  wujiStance,
  shakingNineGates,
  knockingDoorOfLife,
  holdUpHeavens,
  drawingTheBow,
  separatingHeavenEarth,
  wiseOwlGazes,
  swayingHeadTail,
  twoHandsHoldFeet,
  clenchingFists,
  bouncingOnToes,
  cloudHands,
  zhanZhuang,
  pullingDownHeavens,
  microcosmicOrbit,
  sealingTheQi,
];

const BY_ID: Record<string, QigongForm> = Object.fromEntries(
  QIGONG_FORMS.map((form) => [form.id, form]),
);

/** Look a form up by id (`undefined` when it is not one of the sixteen). */
export function getQigongForm(id: string): QigongForm | undefined {
  return BY_ID[id];
}
