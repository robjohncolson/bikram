/**
 * Shared domain types for the Qigong & Subtle-Body State-Transfer
 * platform. This module is the contract every other `src/qigong/`
 * module builds on: forms and course content (W1), the breath-driven
 * rig bridge and energy overlay (W2), the session store and views (W1–W3).
 *
 * The rig here speaks the same language as the live figure: world-space
 * bone directions (`RigStagePose` from `src/data/types.ts`), never Euler
 * angles. `+X` is the mannequin's left, `-Y` is forward (the face points
 * toward `-Y`), `+Z` is up.
 */

import type { Position, RigFrame, RigStagePose, RigVec3 } from '../data/types';

/**
 * Where the practitioner is in the weekly state-transfer arc:
 * a sober daily baseline, the two halves of the sacramental session,
 * or the days that integrate it back into ordinary waking life.
 */
export type PracticeContext =
  | 'baseline'
  | 'sacramental-onset'
  | 'sacramental-plateau'
  | 'integration';

/**
 * How a session is taught. Weekday rehearsal shows the full cues so the
 * forms become muscle memory; familiar flow is the 3 AM minimal HUD.
 */
export type PracticeStyleMode = 'rehearsal' | 'familiar-flow';

/**
 * Optional post-session emotional tone. Stored beside the somatic
 * metrics so a week can be read later; it never changes the practice.
 */
export type EmotionalTone =
  | 'processing' // Heavy / grief-present
  | 'clearing' // Releasing / shifting
  | 'open-steady' // Grounded & permeable
  | 'autonomous-clear'; // Solar / self-directed clarity

/** Which practice a log records. Omitted means a qigong session. */
export type SessionKind = 'qigong' | 'dawn-grounding';

/** Offline coordinates for the sunrise calculation. Degrees, east-positive. */
export interface GeoCoords {
  lat: number;
  lon: number;
  label?: string;
}

/**
 * The subtle-body points the practice directs attention to, by
 * traditional name. Positions are supplied separately as 2D anchors
 * (`PointAnchor2D`) so the overlay never guesses from the rig.
 */
export type EnergyPointId =
  | 'yong-quan' // Soles (Bubbling Spring)
  | 'lower-dan-tian' // Lower abdomen
  | 'ming-men' // Lower back / Gate of Life
  | 'middle-dan-tian' // Heart center
  | 'lao-gong' // Center of palms
  | 'upper-dan-tian' // Third eye
  | 'baihui'; // Crown

/**
 * How much sound the session makes. Voice cues are always sparse and
 * never over a held silence; `silent` leaves only the breath halo.
 */
export type QigongAudioMode = 'chimes-only' | 'chimes-and-sparse-voice' | 'silent';

/**
 * One breath's timing. Inhale/exhale defaults sit at 5–6 s with a short
 * pause at each turn, so the rig's phase clock stays calm and legible.
 */
export interface BreathCycleConfig {
  reps: number;
  /** seconds from bottom to peak inhale; default 5–6 s */
  inhaleSec: number;
  /** seconds held full at the top; default 0.5–1 s */
  topPauseSec: number;
  /** seconds from peak inhale back to the bottom; default 5–6 s */
  exhaleSec: number;
  /** seconds held empty at the bottom; default 0.5–1 s */
  bottomPauseSec: number;
}

/**
 * One authored pose along a form's breath clock. Keyframes are ordered by
 * `phase`, monotonically in [0, 1], where 0 is the start/bottom, 0.5 the
 * peak inhale and 1 the return. The bridge interpolates between them.
 */
export interface QigongRigKeyframe {
  /** Normalized phase in [0, 1]; 0 = start/bottom, 0.5 = peak inhale, 1 = return. */
  phase: number;
  /** Short human label, shown while this keyframe is near. */
  label: string;
  /** World-space bone directions compatible with `src/rig/` (`RigStagePose`). */
  pose: RigStagePose;
  /** Optional camera view override ('front' | 'side' | 'quarter' | 'back'). */
  view?: string;
  /** Optional ortho framing override for this keyframe. */
  frame?: Partial<RigFrame>;
}

/**
 * One complete qigong form. Cycle forms loop their breath keyframes for
 * `defaultCycle.reps`; stillness forms hold a single pose for
 * `defaultDurationSec` (Wuji, Zhan Zhuang, Sealing).
 */
export interface QigongForm {
  id: string;
  name: string;
  pinyin: string;
  phase: 'grounding' | 'circulation' | 'stillness';
  mode: 'cycle' | 'stillness';
  /** Timing for `mode: 'cycle'`; the bridge reads it for `breathPhaseAt`. */
  defaultCycle?: BreathCycleConfig;
  /** Hold length for stillness forms like Wuji / Zhan Zhuang / Sealing. */
  defaultDurationSec?: number;
  /** The position the form opens and closes in (standing, seated…). */
  position: { start: Position; end: Position };
  /** Default camera view for the form ('front' | 'side' | 'quarter' | 'back'). */
  view: string;
  /** Default ortho framing for the form. */
  frame: RigFrame;
  /** Meridians the form is traditionally said to dredge. */
  meridians: string[];
  /** Subtle-body points the overlay lights while the form is practised. */
  activePoints: EnergyPointId[];
  /** One short sentence shown (and optionally spoken) on entry. */
  somaticCue: string;
  /** Prompt for transferring the sensation into sober baseline practice. */
  baselineRecallCue: string;
  /** Authored poses across the breath clock, ordered by `phase`. */
  keyframes: QigongRigKeyframe[];
  /** Draw the travelling Microcosmic Orbit orb (Du Mai up, Ren Mai down). */
  showMicrocosmicOrbit?: boolean;
  /**
   * How elapsed time maps onto the keyframe clock. Absent means `'breath'`,
   * the cosine-eased breath phase the halo and overlay keep. `'bounce'` and
   * `'heel-drop'` decouple the figure from that breath clock.
   */
  motionCurve?: QigongMotionCurve;
  /** When true, odd reps (rep % 2 === 1) mirror the solved pose via mirrorStage. */
  bilateral?: boolean;
}

/**
 * How a form's figure advances through its keyframes. `'breath'` rides the
 * cosine-eased breath phase; `'bounce'` is a continuous 2.2 Hz oscillation;
 * `'heel-drop'` maps the linear breath fraction onto a rise, a held top, a
 * quick drop and a settle.
 */
export type QigongMotionCurve = 'breath' | 'bounce' | 'heel-drop';

/** One of the four ordered course modules. */
export interface CourseModule {
  id:
    | 'm0-onset-warmup'
    | 'm1-rooting'
    | 'm2-upper-brocades'
    | 'm3-full-brocades'
    | 'm4-sacramental-arc';
  order: number;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  /** Contexts this module was built for; the threshold card may suggest one. */
  recommendedContext: PracticeContext[];
  /** Short 2–3 sentence contemplative guide. */
  framingText: string;
  /** One thing to notice before the module ends. */
  somaticCheckpoint: string;
  /** Qigong form ids, in the order the module plays them. */
  formIds: string[];
  /**
   * Optional per-form length in seconds. Absent forms keep their authored
   * duration, so a preset can shorten one hold without editing the form.
   */
  formDurations?: Readonly<Record<string, number>>;
}

/**
 * A taught course module, or the dawn log. Dawn is not a module in the
 * course list; the id exists so a dawn entry can sit in the same log.
 */
export type SessionModuleId = CourseModule['id'] | 'dawn-grounding';

/** One completed session, persisted to `qigong.sessions.v1`. */
export interface QigongSessionLog {
  id: string;
  /** ISO timestamp of completion. */
  timestamp: string;
  moduleId: SessionModuleId;
  context: PracticeContext;
  intention: string;
  durationSec: number;
  metrics: {
    grounding: number; // 1–5
    palmWarmth: number; // 1–5
    breathEase: number; // 1–5
    stillnessDepth: number; // 1–5
  };
  somaticNotes: string;
  /** "One physical sensation to recall tomorrow" — carried into baseline. */
  recallAnchor?: string;
  /**
   * Which practice this log records. Absent on every v1 session, and
   * those sessions are qigong.
   */
  sessionKind?: SessionKind;
  /** Rehearsal or familiar flow, when the session was started that way. */
  styleMode?: PracticeStyleMode;
  /** Optional one-tap emotional tone from the check-in. */
  emotionalTone?: EmotionalTone;
}

/**
 * Where an energy point lands on the figure disc: normalized coordinates
 * in [0, 1] over the stage box, origin top-left, so the SVG overlay can
 * be drawn without a second WebGL context.
 */
export interface PointAnchor2D {
  id: EnergyPointId;
  label: string;
  /** Normalized overlay coords in [0, 1] over the figure viewport. */
  x: number;
  y: number;
  /** Optional rig-space hint, kept for future overlays; the 2D x/y is authoritative. */
  worldHint?: RigVec3;
}
