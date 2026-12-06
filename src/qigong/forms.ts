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
 * The keyframe clock runs [0, 1] per breath: 0 = start, 0.5 = peak, 1 = return.
 * A cycle's keyframes trace a path across that breath — it opens at 0, reaches
 * its peak at 0.5 and returns at 1. Bilateral forms author one side only; the
 * bridge mirrors every stage on odd reps. The collarbones stay at their lateral
 * rest and are never aimed. A `cycle` form loops the clock `defaultCycle.reps`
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

const stanceWuji: RigStagePose = {
  'thigh.L': dir(0.12, -0.10, -0.98),
  'thigh.R': dir(-0.12, -0.10, -0.98),
  'shin.L': dir(0.10, 0.08, -0.99),
  'shin.R': dir(-0.10, 0.08, -0.99),
};

const stanceHorse: RigStagePose = {
  'thigh.L': dir(0.52, -0.45, -0.72),
  'thigh.R': dir(-0.52, -0.45, -0.72),
  'shin.L': dir(0.18, 0.10, -0.98),
  'shin.R': dir(-0.18, 0.10, -0.98),
  'pelvis.location': [0, 0, -0.08],
};

/** Elbows rounded forward, hands curving in toward the chest — not up. */
const armsTreeHug: RigStagePose = {
  'upperarm.L': dir(0.45, -0.72, -0.45),
  'upperarm.R': dir(-0.45, -0.72, -0.45),
  'forearm.L': dir(-0.72, -0.48, 0.25),
  'forearm.R': dir(0.72, -0.48, 0.25),
  'hand.L': dir(-0.75, 0.45, 0.10),
  'hand.R': dir(0.75, 0.45, 0.10),
};

/** Palms layered flat across the lower abdomen. */
const armsDanTianSeal: RigStagePose = {
  'upperarm.L': dir(0.32, -0.42, -0.84),
  'upperarm.R': dir(-0.32, -0.42, -0.84),
  'forearm.L': dir(-0.62, -0.58, -0.22),
  'forearm.R': dir(0.62, -0.58, -0.22),
  'hand.L': dir(-0.85, 0.25, -0.10),
  'hand.R': dir(0.85, 0.25, -0.10),
};

/** Loose arms at the sides. */
const armsLoose: RigStagePose = {
  'upperarm.L': dir(0.16, -0.05, -0.98),
  'upperarm.R': dir(-0.16, -0.05, -0.98),
  'forearm.L': dir(0.12, -0.15, -0.98),
  'forearm.R': dir(-0.12, -0.15, -0.98),
  'hand.L': dir(0.06, -0.18, -0.98),
  'hand.R': dir(-0.06, -0.18, -0.98),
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

// ------------------------------------------------------------------- poses

const wujiOpen = pose(stanceWuji, armsLoose);
const wujiWide = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.24, -0.08, -0.96),
  'upperarm.R': dir(-0.24, -0.08, -0.96),
  'forearm.L': dir(0.20, -0.18, -0.96),
  'forearm.R': dir(-0.20, -0.18, -0.96),
});

const shakingBounce = pose(stanceWuji, armsLoose, {
  'thigh.L': dir(0.15, -0.24, -0.96),
  'thigh.R': dir(-0.15, -0.24, -0.96),
  'shin.L': dir(0.12, 0.20, -0.97),
  'shin.R': dir(-0.12, 0.20, -0.97),
  'upperarm.L': dir(0.18, -0.08, -0.98),
  'upperarm.R': dir(-0.18, -0.08, -0.98),
  'forearm.L': dir(0.15, -0.18, -0.97),
  'forearm.R': dir(-0.15, -0.18, -0.97),
  'hand.L': dir(0.10, -0.22, -0.97),
  'hand.R': dir(-0.10, -0.22, -0.97),
});
const shakingRebound = pose(stanceWuji, armsLoose, {
  'thigh.L': dir(0.08, -0.04, -0.99),
  'thigh.R': dir(-0.08, -0.04, -0.99),
  'shin.L': dir(0.06, 0.02, -0.99),
  'shin.R': dir(-0.06, 0.02, -0.99),
  'upperarm.L': dir(0.22, -0.05, -0.97),
  'upperarm.R': dir(-0.22, -0.05, -0.97),
  'forearm.L': dir(0.18, -0.10, -0.98),
  'forearm.R': dir(-0.18, -0.10, -0.98),
});

const knockingCenter = pose(stanceWuji, armsLoose);
const knockingQuarter = pose(stanceWuji, armsLoose, {
  'spine.lower': twist(0, 0, 1, -14),
  'spine.upper': twist(0, 0, 1, -14),
  'upperarm.L': dir(-0.30, -0.35, -0.85),
  'forearm.L': dir(-0.45, -0.25, -0.70),
  'upperarm.R': dir(-0.20, 0.28, -0.90),
  'forearm.R': dir(0.30, 0.28, -0.55),
});
const knockingFull = pose(stanceWuji, armsLoose, {
  'spine.lower': twist(0, 0, 1, -28),
  'spine.upper': twist(0, 0, 1, -28),
  'upperarm.L': dir(-0.55, -0.55, -0.62),
  'forearm.L': dir(-0.85, -0.35, -0.15),
  'upperarm.R': dir(-0.45, 0.55, -0.70),
  'forearm.R': dir(0.65, 0.55, -0.15),
});
const knockingQuarterBack = pose(stanceWuji, armsLoose, {
  'spine.lower': twist(0, 0, 1, -14),
  'spine.upper': twist(0, 0, 1, -14),
  'upperarm.L': dir(-0.28, -0.22, -0.93),
  'forearm.L': dir(-0.60, -0.28, -0.62),
  'upperarm.R': dir(-0.22, 0.22, -0.95),
  'forearm.R': dir(0.45, 0.30, -0.60),
});

const holdLow = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.25, -0.30, -0.92),
  'upperarm.R': dir(-0.25, -0.30, -0.92),
  'forearm.L': dir(-0.45, -0.55, -0.70),
  'forearm.R': dir(0.45, -0.55, -0.70),
});
const holdRise = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.22, -0.40, 0.15),
  'upperarm.R': dir(-0.22, -0.40, 0.15),
  'forearm.L': dir(-0.18, -0.35, 0.55),
  'forearm.R': dir(0.18, -0.35, 0.55),
});
const holdOverhead = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.18, -0.05, 0.98),
  'upperarm.R': dir(-0.18, -0.05, 0.98),
  'forearm.L': dir(0.10, -0.05, 0.99),
  'forearm.R': dir(-0.10, -0.05, 0.99),
  'head': dir(0, 0.18, 0.98),
});
const holdWide = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.95, -0.05, 0.25),
  'upperarm.R': dir(-0.95, -0.05, 0.25),
  'forearm.L': dir(0.96, -0.05, 0.15),
  'forearm.R': dir(-0.96, -0.05, 0.15),
});

const bowCrossed = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.22, -0.72, -0.55),
  'upperarm.R': dir(-0.22, -0.72, -0.55),
  'forearm.L': dir(-0.55, -0.72, -0.15),
  'forearm.R': dir(0.55, -0.72, -0.15),
});
const bowOpen = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.55, -0.55, -0.15),
  'forearm.L': dir(0.70, -0.45, 0.05),
  'upperarm.R': dir(-0.45, -0.15, -0.15),
  'forearm.R': dir(0.15, -0.55, 0.15),
});
const bowFull = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.98, -0.10, 0.05),
  'forearm.L': dir(0.98, -0.10, 0.05),
  'hand.L': dir(0.95, -0.15, 0.05),
  'upperarm.R': dir(-0.85, 0.25, 0.15),
  'forearm.R': dir(0.75, -0.45, 0.10),
  'head': twist(0, 0, 1, 40),
});
const bowRelease = pose(stanceWuji, armsLoose, {
  'thigh.L': dir(0.22, -0.18, -0.95),
  'thigh.R': dir(-0.22, -0.18, -0.95),
  'upperarm.L': dir(0.70, -0.30, -0.35),
  'forearm.L': dir(0.60, -0.40, -0.05),
  'upperarm.R': dir(-0.65, 0.05, -0.30),
  'forearm.R': dir(0.35, -0.50, 0.05),
});

const splitCup = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.28, -0.48, -0.82),
  'upperarm.R': dir(-0.28, -0.48, -0.82),
  'forearm.L': dir(-0.35, -0.72, -0.15),
  'forearm.R': dir(0.35, -0.72, -0.15),
});
const splitRise = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.18, -0.42, 0.35),
  'forearm.L': dir(0.08, -0.25, 0.72),
  'upperarm.R': dir(-0.26, -0.12, -0.92),
  'forearm.R': dir(-0.18, -0.08, -0.96),
});
const splitPeak = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.15, -0.05, 0.98),
  'forearm.L': dir(0.10, -0.05, 0.99),
  'upperarm.R': dir(-0.28, -0.05, -0.95),
  'forearm.R': dir(-0.22, -0.05, -0.97),
  'hand.R': dir(-0.85, -0.45, 0),
});
const splitReturn = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.22, -0.28, 0.15),
  'forearm.L': dir(-0.10, -0.45, 0.55),
  'upperarm.R': dir(-0.28, -0.30, -0.90),
  'forearm.R': dir(-0.05, -0.45, -0.60),
});

const owlForward = pose(stanceWuji, armsLoose);
const owlLook = pose(stanceWuji, armsLoose, {
  'head': twist(0, 0, 1, 55),
  'neck': twist(0, 0, 1, 28),
  'spine.upper': twist(0, 0, 1, 12),
  'upperarm.L': dir(0.32, 0.15, -0.93),
  'upperarm.R': dir(-0.32, 0.15, -0.93),
  'forearm.L': dir(0.42, 0.18, -0.88),
  'forearm.R': dir(-0.42, 0.18, -0.88),
  'hand.L': dir(0.35, 0.25, -0.85),
  'hand.R': dir(-0.35, 0.25, -0.85),
});

const swayCenter = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.35, -0.45, -0.82),
  'upperarm.R': dir(-0.35, -0.45, -0.82),
  'forearm.L': dir(0.25, -0.55, -0.78),
  'forearm.R': dir(-0.25, -0.55, -0.78),
});
const swayLeft = pose(swayCenter, {
  'spine.lower': dir(0.38, -0.52, 0.72),
  'spine.upper': dir(0.42, -0.58, 0.62),
  'head': dir(0.35, -0.55, 0.70),
});
const swayFront = pose(swayCenter, {
  'pelvis.location': [0, 0.06, -0.10],
  'spine.lower': dir(0, -0.78, 0.52),
  'spine.upper': dir(0, -0.86, 0.38),
  'head': dir(0, -0.90, 0.30),
});
const swayRight = pose(swayCenter, {
  'spine.lower': dir(-0.36, -0.42, 0.78),
  'spine.upper': dir(-0.32, -0.28, 0.88),
  'head': dir(-0.28, -0.22, 0.92),
});

const foldOverhead = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.18, -0.05, 0.98),
  'upperarm.R': dir(-0.18, -0.05, 0.98),
  'forearm.L': dir(0.10, -0.05, 0.99),
  'forearm.R': dir(-0.10, -0.05, 0.99),
});
const foldKidneys = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.30, 0.45, -0.84),
  'upperarm.R': dir(-0.30, 0.45, -0.84),
  'forearm.L': dir(-0.25, 0.65, -0.70),
  'forearm.R': dir(0.25, 0.65, -0.70),
});
const foldHinge = pose(stanceWuji, armsLoose, {
  'spine.lower': dir(0, -0.55, 0.80),
  'spine.upper': dir(0, -0.62, 0.72),
  'upperarm.L': dir(0.18, -0.15, -0.96),
  'upperarm.R': dir(-0.18, -0.15, -0.96),
  'forearm.L': dir(0.12, 0.15, -0.96),
  'forearm.R': dir(-0.12, 0.15, -0.96),
});
const foldDeep = pose(stanceWuji, armsLoose, {
  'spine.lower': dir(0, -0.86, 0.42),
  'spine.upper': dir(0, -0.92, 0.28),
  'head': dir(0, -0.94, 0.22),
  'upperarm.L': dir(0.12, -0.25, -0.94),
  'upperarm.R': dir(-0.12, -0.25, -0.94),
  'forearm.L': dir(0.08, -0.15, -0.97),
  'forearm.R': dir(-0.08, -0.15, -0.97),
});
const foldUnroll = pose(stanceWuji, armsLoose, {
  'spine.lower': dir(0, -0.12, 0.98),
  'spine.upper': dir(0, -0.35, 0.90),
  'upperarm.L': dir(0.12, -0.82, 0.42),
  'upperarm.R': dir(-0.12, -0.82, 0.42),
  'forearm.L': dir(0.08, -0.78, 0.55),
  'forearm.R': dir(-0.08, -0.78, 0.55),
});

const fistChambered = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.35, 0.45, -0.82),
  'upperarm.R': dir(-0.35, 0.45, -0.82),
  'forearm.L': dir(0.15, -0.85, -0.20),
  'forearm.R': dir(-0.15, -0.85, -0.20),
});
const fistPunch = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.10, -0.98, 0.05),
  'forearm.L': dir(0.05, -0.99, 0.05),
  'upperarm.R': dir(-0.35, 0.45, -0.82),
  'forearm.R': dir(-0.15, -0.85, -0.20),
});
const fistRecover = pose(stanceHorse, armsLoose, {
  'upperarm.L': dir(0.28, -0.35, -0.75),
  'forearm.L': dir(0.22, -0.55, -0.35),
  'upperarm.R': dir(-0.35, 0.45, -0.82),
  'forearm.R': dir(-0.15, -0.85, -0.20),
});

const bounceDown = pose(stanceWuji, armsLoose, {
  'foot.L': dir(0.06, -0.98, -0.15),
  'foot.R': dir(-0.06, -0.98, -0.15),
});
const bounceUp = pose(stanceWuji, armsLoose, {
  'thigh.L': dir(0.08, -0.02, -0.99),
  'thigh.R': dir(-0.08, -0.02, -0.99),
  'foot.L': dir(0.04, -0.42, -0.90),
  'foot.R': dir(-0.04, -0.42, -0.90),
  'pelvis.location': [0, 0, 0.05],
  'upperarm.L': dir(0.18, 0, -0.98),
  'upperarm.R': dir(-0.18, 0, -0.98),
  'forearm.L': dir(0.12, -0.06, -0.98),
  'forearm.R': dir(-0.12, -0.06, -0.98),
});
const bounceDrop = pose(stanceWuji, armsLoose, {
  'thigh.L': dir(0.12, -0.18, -0.97),
  'thigh.R': dir(-0.12, -0.18, -0.97),
  'shin.L': dir(0.10, 0.14, -0.98),
  'shin.R': dir(-0.10, 0.14, -0.98),
  'foot.L': dir(0.06, -0.98, -0.15),
  'foot.R': dir(-0.06, -0.98, -0.15),
  'pelvis.location': [0, 0, 0],
});

const cloudStance = pose(stanceWuji, {
  'thigh.L': dir(0.20, -0.12, -0.96),
  'thigh.R': dir(-0.20, -0.12, -0.96),
  'shin.L': dir(0.14, 0.08, -0.98),
  'shin.R': dir(-0.14, 0.08, -0.98),
});
const cloudLeftHigh = pose(cloudStance, armsLoose, {
  'spine.lower': twist(0, 0, 1, -12),
  'spine.upper': twist(0, 0, 1, -12),
  'upperarm.L': dir(0.25, -0.75, -0.45),
  'forearm.L': dir(-0.65, -0.55, 0.45),
  'upperarm.R': dir(-0.25, -0.45, -0.85),
  'forearm.R': dir(0.65, -0.55, -0.25),
});
const cloudSweep = pose(cloudStance, armsLoose, {
  'spine.lower': twist(0, 0, 1, 28),
  'spine.upper': twist(0, 0, 1, 28),
  'upperarm.L': dir(0.72, -0.48, -0.22),
  'forearm.L': dir(0.15, -0.62, 0.62),
  'upperarm.R': dir(0.42, -0.48, -0.72),
  'forearm.R': dir(0.55, -0.68, -0.22),
});
const cloudSwap = pose(cloudStance, armsLoose, {
  'spine.lower': twist(0, 0, 1, 16),
  'spine.upper': twist(0, 0, 1, 16),
  'upperarm.L': dir(0.35, -0.50, -0.70),
  'forearm.L': dir(-0.20, -0.55, -0.15),
  'upperarm.R': dir(-0.20, -0.62, -0.55),
  'forearm.R': dir(0.25, -0.55, 0.35),
});
const cloudRightHigh = pose(cloudStance, armsLoose, {
  'spine.lower': twist(0, 0, 1, 12),
  'spine.upper': twist(0, 0, 1, 12),
  'upperarm.L': dir(0.25, -0.45, -0.85),
  'forearm.L': dir(-0.65, -0.55, -0.25),
  'upperarm.R': dir(-0.25, -0.75, -0.45),
  'forearm.R': dir(0.65, -0.55, 0.45),
});

const treeHold = pose(stanceWuji, armsTreeHug);
const treeWide = pose(stanceWuji, armsTreeHug, {
  'upperarm.L': dir(0.52, -0.68, -0.42),
  'upperarm.R': dir(-0.52, -0.68, -0.42),
  'forearm.L': dir(-0.78, -0.42, 0.22),
  'forearm.R': dir(0.78, -0.42, 0.22),
});

const pullLow = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.22, -0.28, -0.92),
  'upperarm.R': dir(-0.22, -0.28, -0.92),
  'forearm.L': dir(0.14, -0.38, -0.90),
  'forearm.R': dir(-0.14, -0.38, -0.90),
});
const pullWide = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.92, -0.10, 0.35),
  'upperarm.R': dir(-0.92, -0.10, 0.35),
  'forearm.L': dir(0.90, -0.12, 0.28),
  'forearm.R': dir(-0.90, -0.12, 0.28),
});
const pullOverhead = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.25, -0.10, 0.96),
  'upperarm.R': dir(-0.25, -0.10, 0.96),
  'forearm.L': dir(-0.20, -0.15, 0.96),
  'forearm.R': dir(0.20, -0.15, 0.96),
});
const pullDown = pose(stanceWuji, armsLoose, {
  'upperarm.L': dir(0.45, -0.55, -0.65),
  'upperarm.R': dir(-0.45, -0.55, -0.65),
  'forearm.L': dir(-0.55, -0.65, 0.15),
  'forearm.R': dir(0.55, -0.65, 0.15),
});

const orbitSeal = pose(stanceWuji, armsDanTianSeal);
const orbitSealWide = pose(stanceWuji, armsDanTianSeal, {
  'upperarm.L': dir(0.40, -0.42, -0.84),
  'upperarm.R': dir(-0.40, -0.42, -0.84),
});

const sealBase = pose(stanceWuji, armsDanTianSeal);
const sealLeft = pose(stanceWuji, armsDanTianSeal, {
  'hand.L': dir(-0.55, 0.20, -0.08),
  'hand.R': dir(0.55, 0.18, -0.08),
  'forearm.L': dir(-0.70, -0.52, -0.22),
  'forearm.R': dir(0.70, -0.52, -0.22),
});
const sealForward = pose(stanceWuji, armsDanTianSeal, {
  'hand.L': dir(-0.70, -0.15, -0.08),
  'hand.R': dir(0.70, -0.15, -0.08),
});
const sealRight = pose(stanceWuji, armsDanTianSeal, {
  'hand.L': dir(-0.95, 0.18, -0.08),
  'hand.R': dir(0.45, 0.22, -0.08),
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
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Standing', pose: wujiOpen },
      { phase: 0.5, label: 'Breathing wide', pose: wujiWide },
      { phase: 1, label: 'Settling tall', pose: wujiOpen },
    ],
    wujiOpen,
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
  view: 'quarter',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['yong-quan', 'ming-men', 'baihui'],
  somaticCue: 'Let a small bounce travel from the knees up through the spine.',
  baselineRecallCue:
    'Recall the loose, humming quality of the legs after the shake, and let it return while you walk.',
  motionCurve: 'bounce',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Knee bounce', pose: shakingBounce },
      { phase: 0.5, label: 'Rebound', pose: shakingRebound },
      { phase: 1, label: 'Knee bounce', pose: shakingBounce },
    ],
    shakingBounce,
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
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Dai Mai', 'Du Mai', 'Ren Mai'],
  activePoints: ['ming-men', 'lower-dan-tian', 'lao-gong'],
  somaticCue: 'Turn from the ribs, letting the arms swing soft behind the hands.',
  baselineRecallCue:
    'Recall the ease of a waist-led turn; try it at your desk tomorrow with the arms loose.',
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Facing forward', pose: knockingCenter },
      { phase: 0.25, label: 'Half turning', pose: knockingQuarter },
      { phase: 0.5, label: 'Twist right', pose: knockingFull },
      { phase: 0.75, label: 'Returning', pose: knockingQuarterBack },
      { phase: 1, label: 'Facing forward', pose: knockingCenter },
    ],
    knockingCenter,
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
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Hands low', pose: holdLow },
      { phase: 0.25, label: 'Rising', pose: holdRise },
      { phase: 0.5, label: 'Reaching up', pose: holdOverhead },
      { phase: 0.75, label: 'Arms wide', pose: holdWide },
      { phase: 1, label: 'Hands low', pose: holdLow },
    ],
    holdLow,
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
  view: 'front',
  frame: WIDE_FRAME,
  meridians: ['Lung', 'Large Intestine', 'Ren Mai'],
  activePoints: ['lao-gong', 'middle-dan-tian', 'ming-men'],
  somaticCue: 'Open across the chest as one arm pushes and the other draws back.',
  baselineRecallCue:
    'Recall the wide across-the-chest feeling, and open your arms that way once tomorrow.',
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Wrists crossed', pose: bowCrossed },
      { phase: 0.25, label: 'Opening the bow', pose: bowOpen },
      { phase: 0.5, label: 'Drawing the bow', pose: bowFull },
      { phase: 0.75, label: 'Releasing', pose: bowRelease },
      { phase: 1, label: 'Wrists crossed', pose: bowCrossed },
    ],
    bowCrossed,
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
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Hands cupped', pose: splitCup },
      { phase: 0.25, label: 'Lifting left', pose: splitRise },
      { phase: 0.5, label: 'Heaven and earth', pose: splitPeak },
      { phase: 0.75, label: 'Floating back', pose: splitReturn },
      { phase: 1, label: 'Hands cupped', pose: splitCup },
    ],
    splitCup,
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
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Du Mai', 'Yang Qiao Mai'],
  activePoints: ['baihui', 'middle-dan-tian', 'ming-men'],
  somaticCue: 'Turn the head gently and let the eyes lead the gaze over the shoulder.',
  baselineRecallCue:
    'Recall the loose neck and soft gaze, and look away from the screen that way tomorrow.',
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Gazing forward', pose: owlForward },
      { phase: 0.5, label: 'Gazing left', pose: owlLook },
      { phase: 1, label: 'Gazing forward', pose: owlForward },
    ],
    owlForward,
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
  view: 'front',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['ming-men', 'lower-dan-tian', 'baihui'],
  somaticCue: 'Let the head float back as the hips press forward into a gentle arch.',
  baselineRecallCue:
    'Recall the open front of the body, and take one soft back-bend on waking tomorrow.',
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Hands on thighs', pose: swayCenter },
      { phase: 0.25, label: 'Sweeping left', pose: swayLeft },
      { phase: 0.5, label: 'Low centre', pose: swayFront },
      { phase: 0.75, label: 'Sweeping right', pose: swayRight },
      { phase: 1, label: 'Hands on thighs', pose: swayCenter },
    ],
    swayCenter,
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
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Standing tall', pose: foldOverhead },
      { phase: 0.2, label: 'Hands to the kidneys', pose: foldKidneys },
      { phase: 0.4, label: 'Hinging down', pose: foldHinge },
      { phase: 0.55, label: 'Folding', pose: foldDeep },
      { phase: 0.8, label: 'Unrolling', pose: foldUnroll },
      { phase: 1, label: 'Standing tall', pose: foldOverhead },
    ],
    foldOverhead,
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
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Fists at the waist', pose: fistChambered },
      { phase: 0.5, label: 'Punching forward', pose: fistPunch },
      { phase: 0.75, label: 'Recovering', pose: fistRecover },
      { phase: 1, label: 'Fists at the waist', pose: fistChambered },
    ],
    fistChambered,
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
  view: 'side',
  frame: STANDING_FRAME,
  meridians: ['Bladder', 'Kidney', 'Du Mai'],
  activePoints: ['yong-quan', 'baihui', 'ming-men'],
  somaticCue: 'Rise onto the balls of the feet and let the heels drop soft.',
  baselineRecallCue:
    'Recall the spring through the calves, and rise onto your toes once tomorrow to find it.',
  motionCurve: 'heel-drop',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Heels down', pose: bounceDown },
      { phase: 0.5, label: 'Rising on the toes', pose: bounceUp },
      { phase: 0.85, label: 'Soft drop', pose: bounceDrop },
      { phase: 1, label: 'Heels down', pose: bounceDown },
    ],
    bounceDown,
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
  motionCurve: 'breath',
  bilateral: true,
  keyframes: keyframes(
    [
      { phase: 0, label: 'Left hand high', pose: cloudLeftHigh },
      { phase: 0.5, label: 'Sweeping left', pose: cloudSweep },
      { phase: 0.85, label: 'Hands exchanging', pose: cloudSwap },
      { phase: 1, label: 'Right hand high', pose: cloudRightHigh },
    ],
    cloudLeftHigh,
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
  view: 'quarter',
  frame: STANDING_FRAME,
  meridians: ['Ren Mai', 'Du Mai', 'Dai Mai'],
  activePoints: ['yong-quan', 'lower-dan-tian', 'lao-gong'],
  somaticCue: 'Hold the rounded arms as if around a tree, breath low and quiet.',
  baselineRecallCue:
    'Recall the warm, held quality of the arms, and hold them that way for ten breaths tomorrow.',
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Embracing the tree', pose: treeHold },
      { phase: 0.5, label: 'Settling into the hold', pose: treeWide },
      { phase: 1, label: 'Embracing the tree', pose: treeHold },
    ],
    treeHold,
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
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Hands low', pose: pullLow },
      { phase: 0.25, label: 'Rising wide', pose: pullWide },
      { phase: 0.5, label: 'Reaching overhead', pose: pullOverhead },
      { phase: 0.75, label: 'Pulling down', pose: pullDown },
      { phase: 1, label: 'Hands low', pose: pullLow },
    ],
    pullLow,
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
  view: 'side',
  frame: STANDING_FRAME,
  meridians: ['Du Mai', 'Ren Mai'],
  activePoints: ['lower-dan-tian', 'ming-men', 'baihui', 'upper-dan-tian'],
  somaticCue: 'Trace golden light up the spine on the inhale, down the front on the exhale.',
  baselineRecallCue:
    'Recall one point on the orbit — the crown, the heart, the navel — and rest there for a breath tomorrow.',
  showMicrocosmicOrbit: true,
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Light at the Dan Tian', pose: orbitSeal },
      { phase: 0.5, label: 'Light at the crown', pose: orbitSealWide },
      { phase: 1, label: 'Light returns to the Dan Tian', pose: orbitSeal },
    ],
    orbitSeal,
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
  motionCurve: 'breath',
  keyframes: keyframes(
    [
      { phase: 0, label: 'Palms over the Dan Tian', pose: sealBase },
      { phase: 0.25, label: 'Circling left', pose: sealLeft },
      { phase: 0.5, label: 'Circling forward', pose: sealForward },
      { phase: 0.75, label: 'Circling right', pose: sealRight },
      { phase: 1, label: 'Palms over the Dan Tian', pose: sealBase },
    ],
    sealBase,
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
