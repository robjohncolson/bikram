/**
 * The breath clock and the rig bridge.
 *
 * `breathPhaseAt` turns elapsed seconds into a position inside one breath;
 * `motionPhaseAt` is the figure's own clock — it can ride that breath, a
 * continuous bounce, or a heel-drop, so a form's movement can leave the
 * breath the halo and overlay keep. `formToRigData` compiles a form's
 * authored keyframes into the `RigData` the live figure reads (optionally
 * mirroring every stage for an odd bilateral rep); `rigPoseForPhase` answers
 * which two stages bracket the current normalized phase and how far between
 * them the figure should stand; `solveQigongPose` poses that bracket into a
 * full `Solved` skeleton for anatomical tests.
 *
 * Everything here speaks the rig's own language: world-space bone directions
 * (`RigStagePose`), never Euler angles. The keyframe clock runs [0, 1] per
 * cycle — 0 = bottom/start, 0.5 = peak/top, 1 = return — and the breath curve
 * eases that clock with a cosine so the turn at the top and bottom is never a
 * corner. Odd reps of a bilateral form mirror left and right through
 * `mirrorStage`.
 */

import type { RigData, RigStage } from '../data/types';
import type { RigPoseProp } from '../components/FigureRig';
import { FPS } from '../rig/skeleton';
import { mirrorStage } from '../rig/mirror';
import type { Solved } from '../rig/pose';
import { solve } from '../rig/pose';
import { sheetPose } from '../rig/sheet';
import type { BreathCycleConfig, EnergyPointId, PointAnchor2D, QigongForm } from './types';

/** The four named stretches of one breath. */
export type BreathPhaseName = 'inhale' | 'top-pause' | 'exhale' | 'bottom-pause';

/** Where an elapsed second falls inside the breath clock. */
export interface BreathPhase {
  phaseName: BreathPhaseName;
  /** Linear progress through the current phase: 0 at its start, approaching 1 at its end. */
  progress: number;
  /** Eased position across the whole breath: 0 bottom, 0.5 peak inhale, 1 bottom. */
  normalizedPhase: number;
  /** 0-based breath index since the practice began. */
  rep: number;
}

/**
 * A calm default for stillness forms (Wuji, Zhan Zhuang, Sealing) and for any
 * caller that has no `defaultCycle` yet. It matches W1's slow breath so the
 * halo and the orbit keep the same unhurried pace everywhere.
 */
export const DEFAULT_BREATH_CYCLE: BreathCycleConfig = {
  reps: 1,
  inhaleSec: 5.5,
  topPauseSec: 0.7,
  exhaleSec: 5.5,
  bottomPauseSec: 0.7,
};

/** A breath's length when a stillness form supplies no cycle at all. */
const FALLBACK_BREATH_SEC = 8;

/** The fastest live breath pace: the inhale and exhale shorten to 0.75×. */
export const BREATH_SCALE_MIN = 0.75;
/** The slowest live breath pace: the inhale and exhale stretch to 1.45×. */
export const BREATH_SCALE_MAX = 1.45;
/** One press of the pace controls. */
export const BREATH_SCALE_STEP = 0.1;

/**
 * Keep a breath scale finite and inside the live range, rounded to two
 * decimal places so repeated ±0.1 steps cannot drift.
 */
export function clampBreathScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(BREATH_SCALE_MAX, Math.max(BREATH_SCALE_MIN, value));
  return Math.round(clamped * 100) / 100;
}

/**
 * One press of the pace controls. `+1` stretches the breath (slower), `-1`
 * shortens it (faster); the result is always clamped to the live range.
 */
export function nudgeBreathScale(current: number, direction: 1 | -1): number {
  return clampBreathScale(clampBreathScale(current) + direction * BREATH_SCALE_STEP);
}

/**
 * A copy of the cycle with only the inhale and exhale stretched by `scale`.
 * Pauses, reps and every other field are left untouched.
 */
export function scaleBreathCycle(cycle: BreathCycleConfig, scale: number): BreathCycleConfig {
  const factor = clampBreathScale(scale);
  return {
    ...cycle,
    inhaleSec: cycle.inhaleSec * factor,
    exhaleSec: cycle.exhaleSec * factor,
  };
}

/** Sheet frames between two stages (only a hint; the player drives `pose`). */
const TRANSITION_FRAMES = Math.max(1, Math.round(FPS * 0.4));

/** Clamp to [0, 1], treating a non-finite value as the bottom of the breath. */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** The breath's smooth acceleration and deceleration: 0 → 1 with a flat start and end. */
function cosineEase(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

/**
 * Where `elapsedSec` sits inside one breath.
 *
 * The inhale and exhale are cosine-eased (slow at each turn, quickest in the
 * middle); the two pauses are flat at normalized phase 0.5 and 1. A rep is
 * 0-based, and a time exactly on a cycle boundary belongs to the next rep's
 * inhale.
 */
export function breathPhaseAt(
  elapsedSec: number,
  cycle: BreathCycleConfig = DEFAULT_BREATH_CYCLE,
): BreathPhase {
  const inhale = Math.max(0, cycle.inhaleSec);
  const topPause = Math.max(0, cycle.topPauseSec);
  const exhale = Math.max(0, cycle.exhaleSec);
  const bottomPause = Math.max(0, cycle.bottomPauseSec);
  const total = inhale + topPause + exhale + bottomPause;

  if (!Number.isFinite(elapsedSec) || total <= 0) {
    return { phaseName: 'inhale', progress: 0, normalizedPhase: 0, rep: 0 };
  }

  const elapsed = Math.max(0, elapsedSec);
  const rep = Math.floor(elapsed / total);
  let local = elapsed - rep * total;
  // A value a hair under a whole cycle can round up to `total`; wrap it.
  if (local >= total) local = 0;

  if (local < inhale) {
    const t = local / inhale;
    return { phaseName: 'inhale', progress: t, normalizedPhase: 0.5 * cosineEase(t), rep };
  }
  local -= inhale;

  if (local < topPause) {
    const progress = topPause > 0 ? local / topPause : 0;
    return { phaseName: 'top-pause', progress: clamp01(progress), normalizedPhase: 0.5, rep };
  }
  local -= topPause;

  if (local < exhale) {
    const t = local / exhale;
    return { phaseName: 'exhale', progress: t, normalizedPhase: 0.5 + 0.5 * cosineEase(t), rep };
  }
  local -= exhale;

  const progress = bottomPause > 0 ? local / bottomPause : 0;
  return { phaseName: 'bottom-pause', progress: clamp01(progress), normalizedPhase: 1, rep };
}

/**
 * The figure's own clock: elapsed seconds onto a normalized keyframe phase.
 *
 * The curve is `form.motionCurve ?? 'breath'`. `'breath'` is exactly
 * `breathPhaseAt`'s cosine-eased phase (inhale 0 → 0.5, top pause flat at
 * 0.5, exhale 0.5 → 1, bottom pause flat at 1). `'bounce'` is a continuous
 * 2.2 Hz oscillation, decoupled from the breath cycle. `'heel-drop'` maps the
 * linear fraction of the breath cycle onto a smooth rise to 0.5, a held top,
 * a quick quadratic drop and a linear settle back to 1.
 *
 * A non-finite or negative `elapsedSeconds` returns 0. When the cycle's total
 * length is zero, breath and heel-drop return 0; bounce still runs on the
 * elapsed time, since it never reads the cycle. `breathScale` stretches the
 * breath and heel-drop cycles (bounce ignores it); it defaults to `1`, which
 * is the authored pace.
 */
export function motionPhaseAt(
  form: QigongForm,
  elapsedSeconds: number,
  breathScale = 1,
): number {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return 0;
  const curve = form.motionCurve ?? 'breath';

  if (curve === 'bounce') {
    return clamp01(0.5 - 0.5 * Math.cos(2 * Math.PI * 2.2 * elapsedSeconds));
  }

  const cycle = scaleBreathCycle(
    form.defaultCycle ?? DEFAULT_BREATH_CYCLE,
    Number.isFinite(breathScale) ? breathScale : 1,
  );
  const inhale = Math.max(0, cycle.inhaleSec);
  const topPause = Math.max(0, cycle.topPauseSec);
  const exhale = Math.max(0, cycle.exhaleSec);
  const bottomPause = Math.max(0, cycle.bottomPauseSec);
  const total = inhale + topPause + exhale + bottomPause;

  if (total <= 0) return 0;

  if (curve === 'breath') {
    return breathPhaseAt(elapsedSeconds, cycle).normalizedPhase;
  }

  // 'heel-drop': the linear fraction of the cycle, not the cosine-eased breath.
  const rep = Math.floor(elapsedSeconds / total);
  let local = elapsedSeconds - rep * total;
  // A value a hair under a whole cycle can round up to `total`; wrap it.
  if (local >= total) local = 0;
  const u = local / total;

  let phase: number;
  if (u < 0.55) {
    phase = cosineEase(u / 0.55) * 0.5;
  } else if (u < 0.65) {
    phase = 0.5;
  } else if (u < 0.76) {
    const t = (u - 0.65) / 0.11;
    phase = 0.5 + t * t * 0.35;
  } else {
    const t = (u - 0.76) / 0.24;
    phase = 0.85 + t * 0.15;
  }
  return clamp01(phase);
}

/** How many sheet frames one breath lasts (a hold hint, never the player's clock). */
function framesPerBreath(cycle?: BreathCycleConfig): number {
  if (!cycle) return FALLBACK_BREATH_SEC * FPS;
  const seconds =
    Math.max(0, cycle.inhaleSec) +
    Math.max(0, cycle.topPauseSec) +
    Math.max(0, cycle.exhaleSec) +
    Math.max(0, cycle.bottomPauseSec);
  return seconds > 0 ? seconds * FPS : FALLBACK_BREATH_SEC * FPS;
}

/**
 * Compile a form's keyframes into a live-rig sheet.
 *
 * The stages line up one-to-one with `form.keyframes`, so the `from`/`to`
 * indices from `rigPoseForPhase` address the authored poses directly. Stage
 * holds are only sheet hints: the qigong player moves the figure by phase, not
 * by the sheet's own clock.
 *
 * With `options.mirror === true` every stage's pose is `mirrorStage` of its
 * keyframe (an odd bilateral rep); without it the pose is the keyframe's own
 * object, by reference.
 */
export function formToRigData(
  form: QigongForm,
  options?: { mirror?: boolean },
): RigData {
  const keyframes = form.keyframes;
  const breathFrames = framesPerBreath(form.defaultCycle);
  const mirror = options?.mirror === true;

  const stages: RigStage[] = keyframes.map((keyframe, index) => {
    const previous = index > 0 ? keyframes[index - 1].phase : keyframe.phase;
    const next = index < keyframes.length - 1 ? keyframes[index + 1].phase : keyframe.phase;
    // A last keyframe borrows the gap before it, so the return can be held.
    const span = index < keyframes.length - 1 ? next - keyframe.phase : keyframe.phase - previous;
    return {
      label: keyframe.label,
      hold: Math.max(1, Math.round(span * breathFrames)),
      ...(keyframe.view ? { view: keyframe.view } : {}),
      ...(keyframe.frame ? { frame: keyframe.frame } : {}),
      pose: mirror ? mirrorStage(keyframe.pose) : keyframe.pose,
    };
  });

  return {
    id: form.id,
    view: form.view,
    frame: form.frame,
    position: form.position,
    transition: TRANSITION_FRAMES,
    stages,
  };
}

/**
 * Map a normalized breath phase onto the form's keyframes.
 *
 * Returns the two surrounding stage indices and the eased fraction between
 * them, ready for `<FigureRig pose={...} />`. Values outside [0, 1] clamp to
 * the form's opening or closing pose; an exact keyframe sits on that stage
 * with `t = 0` until the next phase begins.
 */
export function rigPoseForPhase(form: QigongForm, normalizedPhase: number): RigPoseProp {
  const keyframes = form.keyframes;
  if (keyframes.length === 0) return { from: 0, to: 0, t: 0 };

  const phase = clamp01(normalizedPhase);
  const first = keyframes[0].phase;
  const lastPhase = keyframes[keyframes.length - 1].phase;

  if (phase <= first) {
    return { from: 0, to: keyframes.length > 1 ? 1 : 0, t: 0 };
  }
  if (phase >= lastPhase) {
    if (keyframes.length === 1) return { from: 0, to: 0, t: 0 };
    return { from: keyframes.length - 2, to: keyframes.length - 1, t: 1 };
  }

  let index = 0;
  while (index < keyframes.length - 1 && keyframes[index + 1].phase <= phase) {
    index += 1;
  }

  const from = keyframes[index];
  const to = keyframes[index + 1];
  const span = to.phase - from.phase;
  const t = span > 0 ? (phase - from.phase) / span : 0;
  return { from: index, to: index + 1, t: clamp01(t) };
}

/**
 * Pose a form at a normalized keyframe phase into a full `Solved` skeleton.
 *
 * An odd rep (`repIndex % 2 === 1`) of a `bilateral` form mirrors every stage
 * through `mirrorStage`, so the second rep of a side-to-side form moves the
 * opposite way. The phase is bracketed by `rigPoseForPhase`, blended on the
 * sheet, and solved. The decorative breath wobble is deliberately omitted —
 * this is the anatomical pose the tests read.
 */
export function solveQigongPose(
  form: QigongForm,
  normalizedPhase: number,
  repIndex = 0,
): Solved {
  const mirror = form.bilateral === true && repIndex % 2 === 1;
  const data = formToRigData(form, { mirror });
  const { from, to, t } = rigPoseForPhase(form, normalizedPhase);
  return solve(sheetPose(data, from, to, t));
}

// ------------------------------------------------------- subtle-body overlay

/**
 * Default normalized anchors for the seven subtle-body points, tuned for the
 * front-view standing practice the qigong forms use. The y values sit inside
 * the figure's frame (`center_z` 1.0, `scale` 2.5), not at the raw edges of
 * the square. `EnergyOverlay` draws from these unless a caller supplies its
 * own anchors.
 */
const ANCHOR_BY_ID: Record<EnergyPointId, PointAnchor2D> = {
  'yong-quan': { id: 'yong-quan', label: 'Yong Quan — Bubbling Spring', x: 0.5, y: 0.885 },
  'lower-dan-tian': { id: 'lower-dan-tian', label: 'Lower Dan Tian', x: 0.5, y: 0.575 },
  'ming-men': { id: 'ming-men', label: 'Ming Men — Gate of Life', x: 0.5, y: 0.515 },
  'middle-dan-tian': { id: 'middle-dan-tian', label: 'Middle Dan Tian', x: 0.5, y: 0.43 },
  'lao-gong': { id: 'lao-gong', label: 'Lao Gong — Palm Center', x: 0.5, y: 0.62 },
  'upper-dan-tian': { id: 'upper-dan-tian', label: 'Upper Dan Tian', x: 0.5, y: 0.29 },
  'baihui': { id: 'baihui', label: 'Baihui — Crown', x: 0.5, y: 0.225 },
};

/** The seven default anchors, in the type's order. */
export const ENERGY_POINT_ANCHORS: readonly PointAnchor2D[] = Object.values(ANCHOR_BY_ID);

/** The bottom and crown of the orbit, in the same 0–100 space as the overlay. */
const ORBIT_BOTTOM: [number, number] = [50, 57.5];
const ORBIT_TOP: [number, number] = [50, 22.5];

/** A quadratic Bézier point in the overlay's 0–100 coordinate space. */
function quadratic(
  start: [number, number],
  control: [number, number],
  end: [number, number],
  t: number,
): [number, number] {
  const u = 1 - t;
  return [
    u * u * start[0] + 2 * u * t * control[0] + t * t * end[0],
    u * u * start[1] + 2 * u * t * control[1] + t * t * end[1],
  ];
}

/**
 * Where the orbiting light sits for a normalized breath phase.
 *
 * The inhale (0 → 0.5) climbs the back, *Du Mai*, from the Lower Dan Tian to
 * the crown; the exhale (0.5 → 1) descends the front midline, *Ren Mai*, back
 * to the Dan Tian. The 2D curve is a gentle loop around the torso so the
 * direction is legible in a front view.
 */
export function microcosmicOrbitPoint(breathPhase: number): [number, number] {
  const phase = Math.min(1, Math.max(0, Number.isFinite(breathPhase) ? breathPhase : 0));
  if (phase <= 0.5) {
    return quadratic(ORBIT_BOTTOM, [42, 40], ORBIT_TOP, phase * 2);
  }
  return quadratic(ORBIT_TOP, [58, 40], ORBIT_BOTTOM, (phase - 0.5) * 2);
}
