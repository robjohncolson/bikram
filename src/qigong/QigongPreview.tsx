/**
 * A quiet practice inspection page for every qigong form.
 *
 * It exposes the authored keyframe clock directly: choose a form, scrub the
 * phase, watch the live figure move, and read the keyframe strip underneath.
 * Playback advances an elapsed-seconds clock and maps it through
 * `motionPhaseAt`, so `bounce` oscillates and `heel-drop` rises then drops
 * exactly as the player shows them. Bilateral forms gain a rep-side switch;
 * the camera buttons compile a view override through `formToRigData` without
 * touching the authored form.
 *
 * SSR-safe by the same rule as the player: the three.js chunk mounts only
 * after the first client effect, so static markup never loads WebGL.
 */

import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RigBoundary } from '../components/RigBoundary';
import { QIGONG_FORMS, getQigongForm } from './forms';
import {
  DEFAULT_BREATH_CYCLE,
  formToRigData,
  motionPhaseAt,
  rigPoseForPhase,
} from './rigBridge';
import type { QigongForm } from './types';
import './qigong.css';
import './QigongPreview.css';

// three.js and the rig renderer load only when the figure first mounts
const FigureRig = lazy(() => import('../components/FigureRig'));

const CAMERAS = ['front', 'quarter', 'side'] as const;
type Camera = (typeof CAMERAS)[number];

const CAMERA_LABELS: Record<Camera, string> = {
  front: 'Front',
  quarter: 'Quarter',
  side: 'Side',
};

/** A form's own view when the inspector offers it, otherwise the front. */
function defaultCamera(form: QigongForm): Camera {
  return CAMERAS.includes(form.view as Camera) ? (form.view as Camera) : 'front';
}

/** Clamp a scrub or clock value into the keyframe range. */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * The elapsed seconds that reproduce a normalized breath phase.
 *
 * Only the `'breath'` curve can resume mid-stream; its phase is monotonic
 * across one cycle, so a short binary search recovers the clock honestly.
 * `'bounce'` and `'heel-drop'` restart at zero instead (their phase is not
 * invertible without knowing where inside the cycle they were).
 */
function breathElapsedForPhase(form: QigongForm, target: number): number {
  if ((form.motionCurve ?? 'breath') !== 'breath') return 0;
  const cycle = form.defaultCycle ?? DEFAULT_BREATH_CYCLE;
  const total =
    Math.max(0, cycle.inhaleSec) +
    Math.max(0, cycle.topPauseSec) +
    Math.max(0, cycle.exhaleSec) +
    Math.max(0, cycle.bottomPauseSec);
  if (total <= 0) return 0;

  const phase = clamp01(target);
  let lo = 0;
  let hi = total;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (motionPhaseAt(form, mid) < phase) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface QigongPreviewProps {
  /** Open a specific form without a click; unknown ids fall back to the first. */
  initialFormId?: string;
}

export function QigongPreview({ initialFormId }: QigongPreviewProps) {
  const opening = getQigongForm(initialFormId ?? '') ?? QIGONG_FORMS[0];
  const [formId, setFormId] = useState(opening.id);
  const form = getQigongForm(formId) ?? QIGONG_FORMS[0];

  const [camera, setCamera] = useState<Camera>(() => defaultCamera(opening));
  const [repIndex, setRepIndex] = useState(0);
  const [phase, setPhase] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [canMountFigure, setCanMountFigure] = useState(false);
  const [figureOff, setFigureOff] = useState(false);
  const [size, setSize] = useState(() =>
    typeof window === 'undefined' ? 320 : Math.min(420, Math.max(200, window.innerWidth - 96)),
  );

  // three.js is a client-only chunk; static markup shows the placeholder.
  useEffect(() => {
    setCanMountFigure(true);
  }, []);

  // A resized phone keeps the figure inside its column.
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

  // The one clock: wall-time deltas, capped so a background tab never jumps.
  useEffect(() => {
    if (!playing) return;
    if (typeof window === 'undefined') return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const wall = Date.now();
      const dt = Math.min(0.5, Math.max(0, (wall - last) / 1000));
      last = wall;
      setElapsed((value) => value + dt);
    }, 100);
    return () => window.clearInterval(id);
  }, [playing, form.id]);

  const displayedPhase = playing ? motionPhaseAt(form, elapsed) : phase;
  const mirror = form.bilateral === true && repIndex === 1;
  // At the end of a span `t` is 1 and the figure is standing on `to`.
  const rigData = useMemo(
    () => formToRigData({ ...form, view: camera }, { mirror }),
    [form, camera, mirror],
  );
  const figurePose = rigPoseForPhase(form, displayedPhase);
  const currentKeyframe = figurePose.t >= 1 ? figurePose.to : figurePose.from;

  const chooseForm = (id: string) => {
    const next = getQigongForm(id) ?? QIGONG_FORMS[0];
    setFormId(next.id);
    setCamera(defaultCamera(next));
    setRepIndex(0);
    setPhase(0);
    setElapsed(0);
    setPlaying(false);
  };

  const togglePlay = () => {
    if (playing) {
      setPhase(displayedPhase);
      setPlaying(false);
      return;
    }
    setElapsed(breathElapsedForPhase(form, phase));
    setPlaying(true);
  };

  const scrub = (value: number) => {
    setPlaying(false);
    setPhase(clamp01(value));
  };

  return (
    <div className="sanctuary-root qg-preview">
      <div className="qg-preview-shell">
        <header className="qg-preview-head">
          <p className="qg-eyebrow">Practice inspection</p>
          <h1 className="qg-preview-title">Pose Inspector</h1>
          <p className="qg-preview-lede">
            Read one form's authored keyframes. Scrub the phase, play the motion curve, and check
            each side of a bilateral form.
          </p>
        </header>

        <div className="qg-preview-controls">
          <label className="qg-preview-field">
            <span className="qg-preview-field-label">Form</span>
            <select
              className="qg-preview-select"
              aria-label="Form"
              value={form.id}
              onChange={(event) => chooseForm(event.target.value)}
            >
              {QIGONG_FORMS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>

          <div className="qg-preview-row">
            <button
              type="button"
              className="qg-preview-btn qg-preview-btn--play"
              onClick={togglePlay}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <span className="qg-preview-phase-readout" aria-live="polite">
              {displayedPhase.toFixed(2)}
            </span>
          </div>

          <label className="qg-preview-field">
            <span className="qg-preview-field-label">Phase</span>
            <input
              className="qg-preview-range"
              aria-label="Phase"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={displayedPhase}
              onChange={(event) => scrub(event.target.valueAsNumber)}
            />
          </label>

          {form.bilateral === true && (
            <div className="qg-preview-group" role="group" aria-label="Rep side">
              <span className="qg-preview-group-label">Rep</span>
              <button
                type="button"
                className="qg-preview-btn"
                aria-pressed={repIndex === 0}
                onClick={() => setRepIndex(0)}
              >
                Rep 1 (L)
              </button>
              <button
                type="button"
                className="qg-preview-btn"
                aria-pressed={repIndex === 1}
                onClick={() => setRepIndex(1)}
              >
                Rep 2 (R - Mirrored)
              </button>
            </div>
          )}

          <div className="qg-preview-group" role="group" aria-label="Camera">
            <span className="qg-preview-group-label">Camera</span>
            {CAMERAS.map((value) => (
              <button
                key={value}
                type="button"
                className="qg-preview-btn"
                aria-pressed={camera === value}
                onClick={() => setCamera(value)}
              >
                {CAMERA_LABELS[value]}
              </button>
            ))}
          </div>
        </div>

        <div className="qg-preview-stage">
          <div className="qg-preview-figure" style={{ width: size, height: size }}>
            {canMountFigure && !figureOff ? (
              <RigBoundary onFail={() => setFigureOff(true)}>
                <Suspense fallback={<p className="qg-preview-fallback">Preparing the figure…</p>}>
                  <FigureRig
                    data={rigData}
                    size={size}
                    pose={figurePose}
                    grounded={true}
                    layers={{ guides: false, ghost: false }}
                    onUnavailable={() => setFigureOff(true)}
                  />
                </Suspense>
              </RigBoundary>
            ) : (
              <p className="qg-preview-fallback">
                {figureOff
                  ? 'The live figure is unavailable — read the keyframe strip below.'
                  : 'Preparing the figure…'}
              </p>
            )}
          </div>
        </div>

        <ul
          className="qg-preview-strip"
          aria-label="Keyframes"
          data-motion-curve={form.motionCurve ?? 'breath'}
          data-bilateral={form.bilateral === true ? 'true' : 'false'}
        >
          {form.keyframes.map((keyframe, index) => (
            <li
              key={`${keyframe.phase}-${index}`}
              className="qg-preview-keyframe"
              data-current={index === currentKeyframe ? 'true' : undefined}
            >
              <span className="qg-preview-keyframe-phase">{keyframe.phase.toFixed(2)}</span>
              <span className="qg-preview-keyframe-label">{keyframe.label}</span>
            </li>
          ))}
        </ul>

        <Link className="qg-preview-back" to="/">
          Back to course
        </Link>
      </div>
    </div>
  );
}

export default QigongPreview;
