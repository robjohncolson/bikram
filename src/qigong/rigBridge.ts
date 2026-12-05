/**
 * The breath clock and the rig bridge.
 *
 * `breathPhaseAt` turns elapsed seconds into a position inside one breath;
 * `formToRigData` compiles a form's authored breath keyframes into the
 * `RigData` the live figure reads; `rigPoseForPhase` answers which two stages
 * bracket the current normalized phase and how far between them the figure
 * should stand.
 *
 * Everything here speaks the rig's own language: world-space bone directions
 * (`RigStagePose`), never Euler angles. The keyframe clock runs [0, 1] per
 * breath — 0 = bottom/start, 0.5 = peak inhale, 1 = return — and the bridge
 * eases that clock with a cosine so the turn at the top and bottom is never a
 * corner.
 */

import type { RigData, RigStage } from '../data/types';
import type { RigPoseProp } from '../components/FigureRig';
import { FPS } from '../rig/skeleton';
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
 */
export function formToRigData(form: QigongForm): RigData {
  const keyframes = form.keyframes;
  const breathFrames = framesPerBreath(form.defaultCycle);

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
      pose: keyframe.pose,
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
