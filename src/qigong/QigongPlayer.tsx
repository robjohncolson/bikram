// oxlint-disable react/only-export-components -- the timing and breath helpers
// are pure and exported so they can be tested without a DOM; the component
// itself is the only React export.
/**
 * The active Qigong practice player.
 *
 * One full-bleed Sanctuary stage that carries a whole module: the calm
 * threshold card first, then the live figure breathing in step with a
 * luminous halo, the optional subtle-body overlay, a sparse HUD, and the
 * somatic check-in once the last form has closed.
 *
 * Timing is deliberately simple and honest: every form has a fixed length
 * (`formDurationSec`), a module is the sum of its forms, and a single
 * elapsed-seconds clock walks that timeline (`timelineAt`). The halo, the
 * energy orb and the spoken cue all stay on the breath clock
 * (`breathPhaseAt`); the figure follows its own `motionPhaseAt` clock, so a
 * `bounce` or `heel-drop` form can move off that breath. Odd reps of a
 * `bilateral` form mirror the figure left/right through `mirrorStage`.
 *
 * Everything is SSR-safe: the audio engine and the wake lock are created in
 * effects, the three.js figure mounts only after the first client effect,
 * and every pure helper below can be tested without a DOM.
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { RigBoundary } from '../components/RigBoundary';
import { createWakeLock } from '../pacer';
import type { WakeLock } from '../pacer';
import { createQigongAudioEngine } from './audio';
import type { QigongAudio } from './audio';
import { resolveCourseModule } from './course';
import { EnergyOverlay } from './EnergyOverlay';
import { getQigongForm } from './forms';
import {
  BREATH_SCALE_MAX,
  BREATH_SCALE_MIN,
  DEFAULT_BREATH_CYCLE,
  breathPhaseAt,
  formToRigData,
  motionPhaseAt,
  nudgeBreathScale,
  rigPoseForPhase,
  scaleBreathCycle,
} from './rigBridge';
import type { BreathPhase } from './rigBridge';
import { SomaticDebrief } from './SomaticDebrief';
import { ThresholdModal, openingSettings } from './ThresholdModal';
import type { ThresholdSettings } from './ThresholdModal';
import type {
  BreathCycleConfig,
  CourseModule,
  PracticeContext,
  PracticeStyleMode,
  QigongAudioMode,
  QigongForm,
} from './types';
import './qigong.css';
import './QigongPlayer.css';

// three.js and the rig renderer load only when the figure first mounts
const FigureRig = lazy(() => import('../components/FigureRig'));

/** The sound modes in the order the HUD's Audio button cycles them. */
export const AUDIO_MODE_ORDER: readonly QigongAudioMode[] = [
  'chimes-only',
  'chimes-and-sparse-voice',
  'silent',
];

/** Human labels for the sound modes. */
export const AUDIO_MODE_LABELS: Record<QigongAudioMode, string> = {
  'chimes-only': 'Chimes only',
  'chimes-and-sparse-voice': 'Chimes + voice',
  silent: 'Silent',
};

/** One form placed on the module's clock. */
export interface TimelineEntry {
  form: QigongForm;
  /** Seconds from the start of the module to this form. */
  startSec: number;
  /** How long the form lasts. */
  durationSec: number;
}

/** Where an elapsed second falls in a module timeline. */
export interface TimelineProgress {
  /** Index into the timeline; `timeline.length` once the module is complete. */
  index: number;
  /** Seconds into the form at `index` (0 when complete). */
  formElapsedSec: number;
  /** Total elapsed seconds, clamped to the timeline. */
  elapsedSec: number;
  /** True once the last form has finished. */
  complete: boolean;
}

/** A still, form-transition buffer held between two timeline entries. */
interface TransitionBuffer {
  remainingSec: number;
  nextIndex: number;
}

/** Settings for a pending practice session (the threshold card's answer). */
export type PlayerPhase = 'threshold' | 'practicing' | 'debrief';

export interface QigongPlayerProps {
  /** Module id from the route (`m1-rooting`, `m4-sacramental-arc`, …). */
  moduleId?: string;
  /** Begin immediately with the module's defaults, skipping the threshold. */
  autoStart?: boolean;
  /** Fixed clock for the debrief's "days ago" comparison; defaults to `Date.now()`. */
  now?: number;
  /** Leave the player (the router may navigate home); falls back to the threshold card. */
  onExit?: () => void;
  /**
   * Style from the route (`?style=rehearsal|familiar-flow`). Omitted means
   * the module's own default: familiar flow for the onset warmup.
   */
  initialStyleMode?: PracticeStyleMode;
  /**
   * The route's full query string, for the one-tap launch (`autostart`,
   * `mode`, `audio`, `context`). Omitted means no launch parameters.
   */
  launchSearch?: string;
  /** After the debrief saves, or when the debrief is skipped, open 26 & 2. */
  onContinueToBikram?: () => void;
  /** Injectable audio engine (tests); otherwise one is created and disposed here. */
  audioEngine?: QigongAudio;
  /** Injectable wake lock (tests); otherwise one is created and disposed here. */
  wakeLock?: WakeLock;
}

// ------------------------------------------------------------- pure helpers

/**
 * How long this form lasts inside a module. A positive `formDurations`
 * entry wins, so the onset warmup can hold Wuji for 90 seconds while the
 * form itself stays at its authored length everywhere else.
 */
export function moduleFormDuration(module: CourseModule, form: QigongForm): number {
  const override = module.formDurations?.[form.id];
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) return override;
  return formDurationSec(form);
}

/** The length of one form: a cycle's breaths × reps, or a stillness hold. */
export function formDurationSec(form: QigongForm): number {
  if (form.mode === 'stillness') {
    return Math.max(1, form.defaultDurationSec ?? 60);
  }
  const cycle = form.defaultCycle ?? DEFAULT_BREATH_CYCLE;
  const breathSec =
    Math.max(0, cycle.inhaleSec) +
    Math.max(0, cycle.topPauseSec) +
    Math.max(0, cycle.exhaleSec) +
    Math.max(0, cycle.bottomPauseSec);
  const reps = cycle.reps > 0 ? cycle.reps : 1;
  return Math.max(0.1, breathSec * reps);
}

/**
 * Place a module's forms on one continuous clock, in course order. Unknown
 * form ids are skipped rather than crashing a session.
 */
export function moduleTimeline(module: CourseModule): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  let cursor = 0;
  for (const id of module.formIds) {
    const form = getQigongForm(id);
    if (!form) continue;
    const durationSec = moduleFormDuration(module, form);
    entries.push({ form, startSec: cursor, durationSec });
    cursor += durationSec;
  }
  return entries;
}

/** Resolve an elapsed second to a form and a position inside it. */
export function timelineAt(
  timeline: readonly TimelineEntry[],
  elapsedSec: number,
): TimelineProgress {
  const last = timeline[timeline.length - 1];
  const total = last ? last.startSec + last.durationSec : 0;
  const safe = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const clamped = Math.min(total, Math.max(0, safe));

  if (timeline.length === 0 || clamped >= total) {
    return { index: timeline.length, formElapsedSec: 0, elapsedSec: total, complete: true };
  }

  let index = 0;
  while (index < timeline.length - 1 && clamped >= timeline[index + 1].startSec) {
    index += 1;
  }
  return { index, formElapsedSec: clamped - timeline[index].startSec, elapsedSec: clamped, complete: false };
}

/** Add a frame's seconds to the clock, clamped to `[0, total]`. */
export function advanceElapsed(elapsed: number, dt: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const base = Number.isFinite(elapsed) ? elapsed : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return Math.min(total, Math.max(0, base + step));
}

/** The labyrinth of a clock: `4:07`, never negative. */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}

/** The next sound mode in the HUD's cycle. */
export function nextAudioMode(mode: QigongAudioMode): QigongAudioMode {
  const at = AUDIO_MODE_ORDER.indexOf(mode);
  return AUDIO_MODE_ORDER[(at + 1) % AUDIO_MODE_ORDER.length];
}

/**
 * The halo's scale for a normalized breath phase: settled at both turns
 * (0 and 1), widest at the peak inhale (0.5). Kept pure so the breath and
 * the visuals can be tested apart from the DOM.
 */
export function haloScale(normalizedPhase: number): number {
  const phase = Number.isFinite(normalizedPhase)
    ? Math.min(1, Math.max(0, normalizedPhase))
    : 0;
  const rise = phase <= 0.5 ? phase * 2 : (1 - phase) * 2;
  return 0.82 + 0.3 * rise;
}

/**
 * Map the four-stretch breath onto the figure's two-phase breath prop:
 * a top-pause is a completed inhale, a bottom-pause a completed exhale.
 */
export function figureBreathFor(phase: BreathPhase): {
  phase: 'inhale' | 'exhale';
  progress: number;
} {
  if (phase.phaseName === 'inhale' || phase.phaseName === 'top-pause') {
    return { phase: 'inhale', progress: phase.phaseName === 'top-pause' ? 1 : phase.progress };
  }
  return { phase: 'exhale', progress: phase.phaseName === 'bottom-pause' ? 1 : phase.progress };
}

/** The HUD's rep counter, or the stillness countdown. */
export function repProgressLabel(
  form: QigongForm,
  phase: BreathPhase,
  remainingSec: number,
): string {
  if (form.mode === 'stillness') return `${formatClock(remainingSec)} remaining`;
  const reps = Math.max(1, form.defaultCycle?.reps ?? 1);
  return `Rep ${Math.min(reps, Math.max(1, phase.rep + 1))} of ${reps}`;
}

/** What a practice URL asks the player to open with (beyond the route's module). */
export interface PracticeLaunch {
  autoStart: boolean;
  styleMode?: PracticeStyleMode;
  audioMode?: QigongAudioMode;
  context?: PracticeContext;
}

const LAUNCH_STYLE_MODES: readonly PracticeStyleMode[] = ['rehearsal', 'familiar-flow'];
const LAUNCH_AUDIO_MODES: readonly QigongAudioMode[] = [
  'chimes-only',
  'chimes-and-sparse-voice',
  'silent',
];
const LAUNCH_CONTEXTS: readonly PracticeContext[] = [
  'baseline',
  'sacramental-onset',
  'sacramental-plateau',
  'integration',
];

/**
 * Read the one-tap launch query. The leading `?` is optional, unknown values
 * are ignored, and a garbage string never throws — it simply opens on the
 * threshold card.
 */
export function practiceLaunchFromSearch(search: string): PracticeLaunch {
  const launch: PracticeLaunch = { autoStart: false };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  } catch {
    return launch;
  }

  launch.autoStart = params.get('autostart') === '1';

  const style = params.get('style');
  const mode = params.get('mode');
  const styleMode =
    style !== null && LAUNCH_STYLE_MODES.includes(style as PracticeStyleMode)
      ? (style as PracticeStyleMode)
      : mode !== null && LAUNCH_STYLE_MODES.includes(mode as PracticeStyleMode)
        ? (mode as PracticeStyleMode)
        : undefined;
  if (styleMode) launch.styleMode = styleMode;

  const audio = params.get('audio');
  if (audio !== null && LAUNCH_AUDIO_MODES.includes(audio as QigongAudioMode)) {
    launch.audioMode = audio as QigongAudioMode;
  }

  const context = params.get('context');
  if (context !== null && LAUNCH_CONTEXTS.includes(context as PracticeContext)) {
    launch.context = context as PracticeContext;
  }

  return launch;
}

/** How long the player holds a still Wuji frame between two forms. */
export function transitionBufferSec(style: PracticeStyleMode): number {
  return style === 'familiar-flow' ? 7 : 4;
}

/** Seconds left in a between-forms stillness after one frame. `<= 0` means the next form begins. */
export function advanceBuffer(remainingSec: number, dt: number): number {
  const base = Number.isFinite(remainingSec) ? remainingSec : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return base - step;
}

/** The settle breath: a long, quiet 4-in / 6-out with no pauses. */
export const SETTLE_CYCLE: BreathCycleConfig = {
  reps: 1,
  inhaleSec: 4,
  topPauseSec: 0,
  exhaleSec: 6,
  bottomPauseSec: 0,
};

/** The two comfort flags the practice keeps outside the clock. */
export interface PracticeComfort {
  dimmed: boolean;
  settled: boolean;
}

/** `D` toggles dim. `S` toggles settle. Any other key returns null. */
export function applyComfortKey(state: PracticeComfort, key: string): PracticeComfort | null {
  if (key === 'd' || key === 'D') return { dimmed: !state.dimmed, settled: state.settled };
  if (key === 's' || key === 'S') return { dimmed: state.dimmed, settled: !state.settled };
  return null;
}

/**
 * Whether the screen should stay awake: an actively running practice, or
 * one the practitioner has dimmed or settled into.
 */
export function practiceKeepsAwake(
  phase: PlayerPhase,
  running: boolean,
  comfort: PracticeComfort,
): boolean {
  return phase === 'practicing' && (running || comfort.dimmed || comfort.settled);
}

// ------------------------------------------------------------------ player

export function QigongPlayer({
  moduleId,
  autoStart = false,
  now,
  onExit,
  initialStyleMode,
  launchSearch,
  onContinueToBikram,
  audioEngine,
  wakeLock: injectedWakeLock,
}: QigongPlayerProps) {
  const module = useMemo(() => resolveCourseModule(moduleId), [moduleId]);
  const launch = useMemo(() => practiceLaunchFromSearch(launchSearch ?? ''), [launchSearch]);
  const started = autoStart || launch.autoStart;
  const styleMode = initialStyleMode ?? launch.styleMode;
  const opening = useMemo(() => {
    const defaults = openingSettings(module, styleMode);
    if (!started) return defaults;
    return {
      ...defaults,
      ...(launch.audioMode ? { audioMode: launch.audioMode } : {}),
      ...(launch.context ? { context: launch.context } : {}),
    };
  }, [module, styleMode, started, launch]);
  const timeline = useMemo(() => moduleTimeline(module), [module]);
  const totalSec = useMemo(() => {
    const last = timeline[timeline.length - 1];
    return last ? last.startSec + last.durationSec : 0;
  }, [timeline]);

  const [phase, setPhase] = useState<PlayerPhase>(started ? 'practicing' : 'threshold');
  const [settings, setSettings] = useState<ThresholdSettings>(() => opening);
  const [audioMode, setAudioMode] = useState<QigongAudioMode>(() => opening.audioMode);
  const [showOverlay, setShowOverlay] = useState(() => opening.showEnergyOverlay);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [breathElapsed, setBreathElapsed] = useState(0);
  const [breathScale, setBreathScale] = useState(1);
  const [buffer, setBuffer] = useState<TransitionBuffer | null>(null);
  const [running, setRunning] = useState(started);
  const [dimmed, setDimmed] = useState(false);
  const [settled, setSettled] = useState(false);
  const [settleElapsed, setSettleElapsed] = useState(0);
  const [dimHintHidden, setDimHintHidden] = useState(false);
  const [canMountFigure, setCanMountFigure] = useState(false);
  const [figureOff, setFigureOff] = useState(false);
  const [size, setSize] = useState(() =>
    typeof window === 'undefined' ? 320 : Math.min(420, Math.max(200, window.innerWidth - 96)),
  );
  const [engine, setEngine] = useState<QigongAudio | null>(() => audioEngine ?? null);
  const [lock, setLock] = useState<WakeLock | null>(() => injectedWakeLock ?? null);
  const announcedRef = useRef('');
  const moduleIdRef = useRef(module.id);
  const styleRef = useRef(styleMode);
  const bufferRef = useRef<TransitionBuffer | null>(null);
  const bufferBowlRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const breathScaleRef = useRef(1);
  const settingsRef = useRef(settings);
  const settleCueRef = useRef('');
  const comfortRef = useRef<PracticeComfort>({ dimmed: false, settled: false });
  const wujiForm = useMemo(() => getQigongForm('wuji-stance'), []);
  const wujiRigData = useMemo(() => (wujiForm ? formToRigData(wujiForm) : null), [wujiForm]);
  const wujiPose = useMemo(
    () => (wujiForm ? rigPoseForPhase(wujiForm, 0) : { from: 0, to: 0, t: 0 }),
    [wujiForm],
  );

  // The clock and buffer refs are mirrored so the interval tick never reads a
  // stale React closure.
  useEffect(() => {
    bufferRef.current = buffer;
  }, [buffer]);
  useEffect(() => {
    elapsedRef.current = elapsedSec;
  }, [elapsedSec]);
  useEffect(() => {
    breathScaleRef.current = breathScale;
  }, [breathScale]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    comfortRef.current = { dimmed, settled };
  }, [dimmed, settled]);

  // Comfort changes share one rule with the keyboard: the pure helper flips
  // the flag, the player owns the clock and audio side effects.
  const enterSettle = useCallback(() => {
    settleCueRef.current = '';
    comfortRef.current = { ...comfortRef.current, settled: true };
    setSettleElapsed(0);
    setSettled(true);
    setRunning(false);
  }, []);

  const resumeFlow = useCallback(() => {
    comfortRef.current = { ...comfortRef.current, settled: false };
    setSettled(false);
    setRunning(true);
  }, []);

  const toggleDim = useCallback(() => {
    const next = applyComfortKey(comfortRef.current, 'd');
    if (!next) return;
    comfortRef.current = next;
    setDimmed(next.dimmed);
  }, []);

  const toggleSettle = useCallback(() => {
    const next = applyComfortKey(comfortRef.current, 's');
    if (!next) return;
    comfortRef.current = next;
    if (next.settled) enterSettle();
    else resumeFlow();
  }, [enterSettle, resumeFlow]);

  // The engine and wake lock are owned here unless a caller injected them.
  // Creating them in effects (and disposing in the effect's cleanup) is
  // StrictMode-safe: a remounted component gets a fresh instance.
  useEffect(() => {
    if (audioEngine) return;
    const created = createQigongAudioEngine('chimes-only');
    setEngine(created);
    return () => created.dispose();
  }, [audioEngine]);

  useEffect(() => {
    if (injectedWakeLock) return;
    const created = createWakeLock();
    setLock(created);
    return () => created.dispose();
  }, [injectedWakeLock]);

  // A resized phone keeps the figure inside the stage.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const measure = () => {
      const width = Math.min(420, Math.max(200, window.innerWidth - 96));
      const height = Math.max(200, window.innerHeight - 300);
      setSize(Math.min(width, height));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // three.js is a client-only chunk; the stage shows its placeholder first.
  useEffect(() => {
    setCanMountFigure(true);
  }, []);

  // A different module resets the session rather than mixing two playlists.
  useEffect(() => {
    if (moduleIdRef.current === module.id && styleRef.current === styleMode) return;
    moduleIdRef.current = module.id;
    styleRef.current = styleMode;
    setSettings(opening);
    setAudioMode(opening.audioMode);
    setShowOverlay(opening.showEnergyOverlay);
    setElapsedSec(0);
    setBreathElapsed(0);
    setBreathScale(1);
    bufferRef.current = null;
    setBuffer(null);
    setRunning(started);
    setPhase(started ? 'practicing' : 'threshold');
    setFigureOff(false);
    setDimmed(false);
    setSettled(false);
    setSettleElapsed(0);
    settleCueRef.current = '';
    announcedRef.current = '';
    engine?.stopVoice();
  }, [module, started, engine, styleMode, opening]);

  useEffect(() => {
    engine?.setMode(audioMode);
  }, [engine, audioMode]);

  // Entering practice starts the audio context once; the announce effect owns
  // the opening bowl, so there is never a second one here.
  useEffect(() => {
    if (phase !== 'practicing') return;
    engine?.start();
  }, [phase, engine]);

  // Keep the screen awake while the practice is running, dimmed or settled.
  useEffect(() => {
    if (!lock) return;
    if (practiceKeepsAwake(phase, running, { dimmed, settled })) lock.acquire();
    else lock.release();
  }, [lock, phase, running, dimmed, settled]);

  // The one clock: wall-time deltas, capped so a background tab never jumps.
  // The form clock stays unscaled; the breath clock runs at the chosen pace,
  // and a form-transition buffer freezes both while Wuji is shown.
  useEffect(() => {
    if (phase !== 'practicing' || !running || totalSec <= 0) return;
    if (typeof window === 'undefined') return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const wall = Date.now();
      const dt = Math.min(0.5, Math.max(0, (wall - last) / 1000));
      last = wall;
      if (dt <= 0) return;

      const active = bufferRef.current;
      if (active) {
        const remainingSec = advanceBuffer(active.remainingSec, dt);
        if (remainingSec > 0) {
          bufferRef.current = { remainingSec, nextIndex: active.nextIndex };
          setBuffer(bufferRef.current);
        } else {
          bufferRef.current = null;
          setBuffer(null);
          setBreathElapsed(0);
        }
        return;
      }

      const from = elapsedRef.current;
      const next = advanceElapsed(from, dt, totalSec);
      if (next <= from) return;
      const fromIndex = timelineAt(timeline, from).index;
      const toIndex = timelineAt(timeline, next).index;
      if (toIndex > fromIndex && toIndex < timeline.length) {
        const entry = timeline[toIndex];
        elapsedRef.current = entry.startSec;
        setElapsedSec(entry.startSec);
        bufferRef.current = {
          remainingSec: transitionBufferSec(settingsRef.current.styleMode),
          nextIndex: toIndex,
        };
        setBuffer(bufferRef.current);
        return;
      }
      elapsedRef.current = next;
      setElapsedSec(next);
      setBreathElapsed((value) => value + dt / breathScaleRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, running, totalSec, timeline]);

  const current = timelineAt(timeline, elapsedSec);
  const activeIndex = timeline.length > 0 ? Math.min(current.index, timeline.length - 1) : -1;
  const currentForm = activeIndex >= 0 ? timeline[activeIndex]?.form : undefined;
  const formElapsedSec =
    activeIndex < 0
      ? 0
      : current.complete
        ? (timeline[activeIndex]?.durationSec ?? 0)
        : current.formElapsedSec;

  const cycle = currentForm?.defaultCycle ?? DEFAULT_BREATH_CYCLE;
  const scaledCycle = scaleBreathCycle(cycle, breathScale);
  const breath = breathPhaseAt(breathElapsed, cycle);
  const settleBreath = breathPhaseAt(settleElapsed, SETTLE_CYCLE);
  const figureBreath = figureBreathFor(breath);
  const mirrorFigure = currentForm?.bilateral === true && breath.rep % 2 === 1;
  const rigData = useMemo(
    () => (currentForm ? formToRigData(currentForm, { mirror: mirrorFigure }) : null),
    [currentForm, mirrorFigure],
  );
  const figurePose = currentForm
    ? rigPoseForPhase(currentForm, motionPhaseAt(currentForm, breathElapsed))
    : { from: 0, to: 0, t: 0 };

  // A new form announces itself once: one bowl and, in voice mode, its cue.
  // During a transition buffer the incoming form waits for the buffer to clear.
  useEffect(() => {
    if (phase !== 'practicing' || buffer || !currentForm || !engine) return;
    if (announcedRef.current === currentForm.id) return;
    announcedRef.current = currentForm.id;
    engine.playBowl();
    engine.speakCue(`${currentForm.name}. ${currentForm.somaticCue}`);
  }, [phase, currentForm, engine, buffer]);

  // One bowl per transition, guarded by the buffer's next index so the
  // remaining-time updates and StrictMode cannot ring it twice.
  useEffect(() => {
    if (!buffer) {
      bufferBowlRef.current = null;
      return;
    }
    if (!engine || bufferBowlRef.current === buffer.nextIndex) return;
    bufferBowlRef.current = buffer.nextIndex;
    engine.playBowl();
  }, [buffer, engine]);

  // The last form's final second opens the somatic check-in.
  useEffect(() => {
    if (phase !== 'practicing' || totalSec <= 0 || elapsedSec < totalSec) return;
    setRunning(false);
    setPhase('debrief');
    engine?.stopVoice();
    engine?.playBowl();
  }, [phase, elapsedSec, totalSec, engine]);

  // D dims and S settles from anywhere in the practice, unless a text field
  // owns the keystroke. The pure helper decides which key means what.
  useEffect(() => {
    if (phase !== 'practicing') return;
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (target.isContentEditable) return;
      }
      if (event.key === 'd' || event.key === 'D') toggleDim();
      else if (event.key === 's' || event.key === 'S') toggleSettle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, toggleDim, toggleSettle]);

  // Settle keeps its own 4-in / 6-out breath clock; it never writes the form
  // or practice clocks, and a paused buffer keeps its remaining time.
  useEffect(() => {
    if (phase !== 'practicing' || !settled) return;
    if (typeof window === 'undefined') return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const wall = Date.now();
      const dt = Math.min(0.5, Math.max(0, (wall - last) / 1000));
      last = wall;
      if (dt <= 0) return;
      setSettleElapsed((value) => value + dt);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, settled]);

  // One breath cue per settle phase, and only when sound is not silent.
  useEffect(() => {
    if (phase !== 'practicing' || !settled || !engine) return;
    if (audioMode === 'silent') return;
    const phaseName = settleBreath.phaseName;
    if (phaseName !== 'inhale' && phaseName !== 'exhale') return;
    if (settleCueRef.current === phaseName) return;
    settleCueRef.current = phaseName;
    engine.playBreathCue(phaseName);
  }, [phase, settled, engine, audioMode, settleBreath.phaseName]);

  // The dim hint fades out on its own; reduced motion only drops the fade.
  useEffect(() => {
    if (!dimmed) {
      setDimHintHidden(false);
      return;
    }
    if (typeof window === 'undefined') return;
    setDimHintHidden(false);
    const id = window.setTimeout(() => setDimHintHidden(true), 3000);
    return () => window.clearTimeout(id);
  }, [dimmed]);

  const startPractice = (next: ThresholdSettings) => {
    setSettings(next);
    setAudioMode(next.audioMode);
    setShowOverlay(next.showEnergyOverlay);
    setElapsedSec(0);
    setBreathElapsed(0);
    setBreathScale(1);
    bufferRef.current = null;
    setBuffer(null);
    setRunning(true);
    setPhase('practicing');
    setFigureOff(false);
    setDimmed(false);
    setSettled(false);
    setSettleElapsed(0);
    settleCueRef.current = '';
    announcedRef.current = '';
    engine?.setMode(next.audioMode);
    engine?.start();
  };

  const skipThreshold = () => startPractice(opening);

  const toggleStyle = () => {
    const next: PracticeStyleMode =
      settings.styleMode === 'familiar-flow' ? 'rehearsal' : 'familiar-flow';
    const nextAudio = next === 'familiar-flow' ? 'chimes-only' : 'chimes-and-sparse-voice';
    setSettings((previous) => ({ ...previous, styleMode: next, audioMode: nextAudio }));
    setAudioMode(nextAudio);
    if (next === 'rehearsal') setShowOverlay(true);
    engine?.setMode(nextAudio);
    if (next === 'familiar-flow') engine?.stopVoice();
    else if (currentForm) engine?.speakCue(`${currentForm.name}. ${currentForm.somaticCue}`);
  };

  const togglePause = () => {
    if (running) engine?.stopVoice();
    setRunning(!running);
  };

  const skipForm = () => {
    engine?.stopVoice();
    if (buffer) {
      bufferRef.current = null;
      setBuffer(null);
      setBreathElapsed(0);
      return;
    }
    const next = timeline[current.index + 1];
    if (!next) {
      setElapsedSec(totalSec);
      return;
    }
    setElapsedSec(next.startSec);
    setBreathElapsed(0);
  };

  const cycleAudio = () => {
    const next = nextAudioMode(audioMode);
    setAudioMode(next);
    engine?.setMode(next);
    if (next === 'chimes-and-sparse-voice' && currentForm) engine?.speakCue(currentForm.somaticCue);
  };

  const leave = () => {
    engine?.stopVoice();
    setRunning(false);
    setPhase('threshold');
    setElapsedSec(0);
    setBreathElapsed(0);
    setBreathScale(1);
    bufferRef.current = null;
    setBuffer(null);
    setSettings(openingSettings(module, styleMode));
    setFigureOff(false);
    setDimmed(false);
    setSettled(false);
    setSettleElapsed(0);
    settleCueRef.current = '';
    announcedRef.current = '';
    onExit?.();
  };

  // Seal from the settle view: one closing bowl, then the existing debrief.
  // `elapsedSec` is left where it paused, so a partial exit logs that place.
  const endAndSeal = () => {
    engine?.stopVoice();
    engine?.playBowl();
    comfortRef.current = { dimmed: false, settled: false };
    setRunning(false);
    setSettled(false);
    setDimmed(false);
    setPhase('debrief');
  };

  if (phase === 'threshold') {
    return (
      <ThresholdModal
        key={`${module.id}:${initialStyleMode ?? ''}`}
        module={module}
        initialStyleMode={initialStyleMode}
        onStart={startPractice}
        onSkip={skipThreshold}
      />
    );
  }

  if (phase === 'debrief') {
    return (
      <SomaticDebrief
        module={module}
        context={settings.context}
        intention={settings.intention}
        styleMode={settings.styleMode}
        durationSec={elapsedSec}
        now={now}
        onClose={leave}
        onContinue={onContinueToBikram}
      />
    );
  }

  if (!currentForm) {
    return (
      <section className="sanctuary-root qg-player" aria-label={module.title}>
        <p className="qg-player-cue qg-player-somatic">
          This module has no forms to play. Return and choose another.
        </p>
        <footer className="qg-player-controls">
          <button type="button" className="qg-btn qg-btn--quiet" onClick={leave}>
            Leave
          </button>
        </footer>
      </section>
    );
  }

  const haloStyle = {
    '--qg-halo-scale': haloScale(breath.normalizedPhase),
  } as CSSProperties;
  const dimHaloStyle = {
    '--qg-halo-scale': haloScale(settled ? settleBreath.normalizedPhase : breath.normalizedPhase),
  } as CSSProperties;
  const progress = totalSec > 0 ? Math.min(100, (elapsedSec / totalSec) * 100) : 0;
  const remainingSec = Math.max(0, (timeline[activeIndex]?.durationSec ?? 0) - formElapsedSec);
  const buffering = buffer !== null;
  const nextForm = buffer ? timeline[buffer.nextIndex]?.form : undefined;
  const displayRigData = buffering ? wujiRigData : rigData;
  const displayPose = buffering ? wujiPose : figurePose;

  return (
    <section
      className="sanctuary-root qg-player"
      aria-label={`${module.title} — ${currentForm.name}`}
      data-phase={phase}
      data-style={settings.styleMode}
      data-transition={buffering ? 'true' : undefined}
      data-dim={dimmed ? 'true' : 'false'}
      data-settled={settled ? 'true' : 'false'}
    >
      <header className="qg-player-head">
        {buffering && nextForm ? (
          <div className="qg-player-heading">
            <h1 className="qg-player-form">Next: {nextForm.name}</h1>
          </div>
        ) : (
          <>
            <div className="qg-player-heading">
              {settings.styleMode === 'rehearsal' && <p className="qg-eyebrow">{module.title}</p>}
              <h1 className="qg-player-form">{currentForm.name}</h1>
              {settings.styleMode === 'rehearsal' && (
                <p className="qg-player-pinyin">{currentForm.pinyin}</p>
              )}
              {settings.styleMode === 'rehearsal' && currentForm.meridians.length > 0 && (
                <ul className="qg-player-meridians" aria-label="Meridians">
                  {currentForm.meridians.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              )}
            </div>
            {settings.styleMode === 'rehearsal' && (
              <p className="qg-player-step" aria-live="polite">
                Form {activeIndex + 1} of {timeline.length}
              </p>
            )}
          </>
        )}
      </header>

      <div className="qg-comfort">
        <button
          type="button"
          className="qg-btn qg-btn--quiet"
          aria-pressed={dimmed}
          aria-keyshortcuts="D"
          onClick={toggleDim}
        >
          Dim
        </button>
        {!settled && (
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            aria-keyshortcuts="S"
            onClick={toggleSettle}
          >
            Settle
          </button>
        )}
      </div>

      <div className="qg-player-progress" aria-hidden>
        <span style={{ width: `${progress}%` }} />
      </div>

      <div className="qg-player-stage">
        <div className="qg-player-halo" style={haloStyle} aria-hidden />
        <div className="qg-player-figure" style={{ width: size, height: size }}>
          {canMountFigure && !figureOff && displayRigData ? (
            <RigBoundary onFail={() => setFigureOff(true)}>
              <Suspense
                fallback={<p className="qg-player-fallback">Preparing the figure…</p>}
              >
                <FigureRig
                  data={displayRigData}
                  size={size}
                  pose={displayPose}
                  layers={{ guides: false, ghost: false }}
                  breath={figureBreath}
                  grounded={true}
                  onUnavailable={() => setFigureOff(true)}
                />
              </Suspense>
            </RigBoundary>
          ) : (
            <div className="qg-player-fallback">
              <span className="qg-player-silhouette" aria-hidden />
              <span>
                {figureOff
                  ? 'The live figure is unavailable — follow the breath and the cue.'
                  : 'Preparing the figure…'}
              </span>
            </div>
          )}

          {showOverlay && settings.styleMode === 'rehearsal' && !buffering && (
            <EnergyOverlay
              activePoints={currentForm.activePoints}
              showMicrocosmicOrbit={currentForm.showMicrocosmicOrbit}
              breathPhase={breath.normalizedPhase}
            />
          )}
        </div>
      </div>

      {settled ? (
        <p className="qg-settle-copy">
          Drop the shoulders. Feel the weight in your heels. Stay here as long as you like.
        </p>
      ) : buffering && nextForm ? (
        <div className="qg-player-cue">
          <p className="qg-player-somatic" aria-live="polite">
            {nextForm.somaticCue}
          </p>
        </div>
      ) : settings.styleMode === 'rehearsal' ? (
        <div className="qg-player-cue">
          <p className="qg-player-somatic" aria-live="polite">
            {currentForm.somaticCue}
          </p>
          <p className="qg-player-recall">{currentForm.baselineRecallCue}</p>
          <p className="qg-player-rep">{repProgressLabel(currentForm, breath, remainingSec)}</p>
        </div>
      ) : (
        <div className="qg-player-cue" />
      )}

      {settled ? (
        <footer className="qg-settle-actions">
          <button type="button" className="qg-btn qg-btn--primary" onClick={resumeFlow}>
            Resume Flow
          </button>
          <button type="button" className="qg-btn qg-btn--quiet" onClick={endAndSeal}>
            End & Seal
          </button>
        </footer>
      ) : (
        <footer className="qg-player-controls">
          <button type="button" className="qg-btn qg-btn--primary" onClick={togglePause}>
            {running ? 'Pause' : 'Resume'}
          </button>
          <button type="button" className="qg-btn" onClick={skipForm}>
            Skip form
          </button>
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            onClick={() => setBreathScale((value) => nudgeBreathScale(value, -1))}
            disabled={breathScale <= BREATH_SCALE_MIN}
          >
            Faster
          </button>
          <output className="qg-breath-pace" aria-label="Breath pace" aria-live="polite">
            {scaledCycle.inhaleSec.toFixed(1)}s / {scaledCycle.exhaleSec.toFixed(1)}s
          </output>
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            onClick={() => setBreathScale((value) => nudgeBreathScale(value, 1))}
            disabled={breathScale >= BREATH_SCALE_MAX}
          >
            Slower
          </button>
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            aria-pressed={settings.styleMode === 'familiar-flow'}
            aria-label={
              settings.styleMode === 'familiar-flow'
                ? 'Practice style: Familiar flow'
                : 'Practice style: Rehearsal'
            }
            onClick={toggleStyle}
          >
            {settings.styleMode === 'familiar-flow' ? 'Familiar flow' : 'Rehearsal'}
          </button>
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            aria-label={`Sound: ${AUDIO_MODE_LABELS[audioMode]}`}
            onClick={cycleAudio}
          >
            {AUDIO_MODE_LABELS[audioMode]}
          </button>
          <button
            type="button"
            className="qg-btn qg-btn--quiet"
            aria-pressed={showOverlay}
            onClick={() => setShowOverlay((value) => !value)}
          >
            Overlay
          </button>
          <button type="button" className="qg-btn qg-btn--quiet" onClick={leave}>
            Leave
          </button>
        </footer>
      )}

      {dimmed && (
        <div
          className="qg-dim"
          role="button"
          tabIndex={0}
          aria-label="Tap anywhere to brighten"
          onClick={(event) => {
            event.stopPropagation();
            comfortRef.current = { ...comfortRef.current, dimmed: false };
            setDimmed(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              comfortRef.current = { ...comfortRef.current, dimmed: false };
              setDimmed(false);
            }
          }}
        >
          <div className="qg-dim-halo" aria-hidden style={dimHaloStyle} />
          <p className="qg-dim-hint" data-hidden={dimHintHidden ? 'true' : undefined}>
            Tap anywhere to brighten
          </p>
        </div>
      )}
    </section>
  );
}

export default QigongPlayer;
