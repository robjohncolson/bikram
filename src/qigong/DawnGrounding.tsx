// oxlint-disable react/only-export-components -- breath timing is pure and
// exported so it can be tested without a DOM; the view is the only component.
/**
 * Dawn Solar Grounding — a 5–10 minute eyes-free timer for standing
 * outside at sunrise. Singing bowls and breath chimes pace a 5.5 s
 * inhale and a 6.5 s exhale. The screen stays dark and amber so a
 * glance does not throw the eyes out of the dawn light.
 *
 * Completion writes a `dawn-grounding` session (optional emotional tone)
 * through the same log as qigong. Audio and the wake lock are created in
 * effects, so the module renders on the server.
 */

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createWakeLock } from '../pacer';
import type { WakeLock } from '../pacer';
import { createQigongAudioEngine } from './audio';
import type { QigongAudio } from './audio';
import { appendSession } from './storage';
import type { EmotionalTone, QigongSessionLog } from './types';
import './qigong.css';
import './DawnGrounding.css';

export const DAWN_INHALE_SEC = 5.5;
export const DAWN_EXHALE_SEC = 6.5;
export const DAWN_CYCLE_SEC = DAWN_INHALE_SEC + DAWN_EXHALE_SEC;

export const DAWN_DURATIONS_MIN = [5, 8, 10] as const;
export type DawnDurationMin = (typeof DAWN_DURATIONS_MIN)[number];
export const DEFAULT_DAWN_MINUTES: DawnDurationMin = 8;

export const DAWN_INHALE_CUE =
  'Draw warm dawn light through the visual field and crown.';
export const DAWN_EXHALE_CUE =
  'Descend warmth through the throat, the heart, the Lower Dan Tian, and root through Yong Quan, the soles, into the earth.';

export const DAWN_BIOENERGETIC_LENS =
  'Low-angle dawn light is enriched in deep red (600–750 nm) and near-infrared (750–1100 nm) wavelengths. Retinal mitochondria absorb these photons at cytochrome c oxidase (Complex IV), dissociating inhibitory nitric oxide (NO), restoring electron flow, boosting ATP synthesis, and anchoring circadian signaling.';

export const DAWN_ESOTERIC_LENS =
  'Dawn (sandhya) delivers clean Solar Current (Yang Qi / Surya). Pairing a soft eastern gaze with grounded barefoot breath closes the sky-to-earth polarity circuit, anchoring solar fire in the Lower Dan Tian and embodying Hermetic Citrinitas (dawning into autonomous clarity).';

export const DAWN_TONE_OPTIONS: readonly { id: EmotionalTone; label: string }[] = [
  { id: 'processing', label: 'Processing / Heavy' },
  { id: 'clearing', label: 'Clearing' },
  { id: 'open-steady', label: 'Open & Steady' },
  { id: 'autonomous-clear', label: 'Autonomous & Clear' },
];

export type DawnPhase = 'ready' | 'practicing' | 'tone';

export interface DawnBreath {
  phase: 'inhale' | 'exhale';
  /** 0 at the start of this half, 1 at its end. */
  progress: number;
  cue: string;
}

/** Where `elapsedSec` sits in the dawn breath. Negative time is the first inhale. */
export function dawnBreathAt(elapsedSec: number): DawnBreath {
  const safe = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const into = safe % DAWN_CYCLE_SEC;
  if (into < DAWN_INHALE_SEC) {
    return { phase: 'inhale', progress: into / DAWN_INHALE_SEC, cue: DAWN_INHALE_CUE };
  }
  return {
    phase: 'exhale',
    progress: (into - DAWN_INHALE_SEC) / DAWN_EXHALE_SEC,
    cue: DAWN_EXHALE_CUE,
  };
}

/** Settled at the start of the inhale, widest at the turn, settled again at the empty. */
export function dawnHaloScale(breath: DawnBreath): number {
  const rise = breath.phase === 'inhale' ? breath.progress : 1 - breath.progress;
  return 0.82 + 0.36 * rise;
}

export interface DawnLogInput {
  at: number;
  durationSec: number;
  emotionalTone?: EmotionalTone;
  id?: string;
}

/** A dawn session ready for `appendSession`. Metrics stay neutral: this practice has no sliders. */
export function buildDawnLog(input: DawnLogInput): QigongSessionLog {
  const at = Number.isFinite(input.at) ? input.at : Date.now();
  const session: QigongSessionLog = {
    id: input.id ?? `dawn-${at.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    timestamp: new Date(at).toISOString(),
    moduleId: 'dawn-grounding',
    context: 'integration',
    intention: 'Dawn solar grounding',
    durationSec: Number.isFinite(input.durationSec) ? Math.max(0, Math.round(input.durationSec)) : 0,
    metrics: { grounding: 3, palmWarmth: 3, breathEase: 3, stillnessDepth: 3 },
    somaticNotes: '',
    sessionKind: 'dawn-grounding',
  };
  if (input.emotionalTone) session.emotionalTone = input.emotionalTone;
  return session;
}

function formatRemaining(seconds: number): string {
  const whole = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}

export interface DawnGroundingProps {
  /** Leave after the session is logged. */
  onDone?: (session: QigongSessionLog) => void;
  /** Fixed clock for the log timestamp. */
  now?: number;
  initialPhase?: DawnPhase;
  initialMinutes?: DawnDurationMin;
  audioEngine?: QigongAudio;
  wakeLock?: WakeLock;
}

export function DawnGrounding({
  onDone,
  now,
  initialPhase = 'ready',
  initialMinutes = DEFAULT_DAWN_MINUTES,
  audioEngine,
  wakeLock: injectedWakeLock,
}: DawnGroundingProps) {
  const [minutes, setMinutes] = useState<DawnDurationMin>(initialMinutes);
  const [phase, setPhase] = useState<DawnPhase>(initialPhase);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [running, setRunning] = useState(initialPhase === 'practicing');
  const [engine, setEngine] = useState<QigongAudio | null>(() => audioEngine ?? null);
  const [lock, setLock] = useState<WakeLock | null>(() => injectedWakeLock ?? null);
  const breathCue = useRef('');
  const startedAt = useRef(now ?? Date.now());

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

  useEffect(() => {
    if (!lock) return;
    if (phase === 'practicing' && running) lock.acquire();
    else lock.release();
  }, [lock, phase, running]);

  useEffect(() => {
    if (phase !== 'practicing' || !running) return;
    if (typeof window === 'undefined') return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const wall = Date.now();
      const dt = Math.min(0.5, Math.max(0, (wall - last) / 1000));
      last = wall;
      setElapsedSec((value) => value + dt);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, running]);

  const totalSec = minutes * 60;
  const breath = dawnBreathAt(elapsedSec);

  useEffect(() => {
    if (phase !== 'practicing' || !running || !engine) return;
    if (breathCue.current === breath.phase) return;
    breathCue.current = breath.phase;
    engine.playBreathCue(breath.phase);
  }, [phase, running, breath.phase, engine]);

  useEffect(() => {
    if (phase !== 'practicing' || elapsedSec < totalSec) return;
    setRunning(false);
    setPhase('tone');
    engine?.playBowl();
  }, [phase, elapsedSec, totalSec, engine]);

  const begin = () => {
    startedAt.current = now ?? Date.now();
    breathCue.current = '';
    setElapsedSec(0);
    setRunning(true);
    setPhase('practicing');
    engine?.setMode('chimes-only');
    engine?.start();
    engine?.playBowl();
  };

  const endEarly = () => {
    setRunning(false);
    setPhase('tone');
    engine?.playBowl();
  };

  const finish = (tone?: EmotionalTone) => {
    const session = buildDawnLog({
      at: startedAt.current,
      durationSec: elapsedSec,
      emotionalTone: tone,
    });
    appendSession(session);
    onDone?.(session);
  };

  const haloStyle = { '--qg-halo-scale': dawnHaloScale(breath) } as CSSProperties;
  const remaining = Math.max(0, totalSec - elapsedSec);

  return (
    <section className="sanctuary-root qg-dawn" aria-label="Dawn Solar Grounding" data-phase={phase}>
      <header className="qg-dawn-head">
        <p className="qg-eyebrow">Sunrise</p>
        <h1 className="qg-dawn-title">Dawn Solar Grounding</h1>
      </header>

      <details className="qg-dawn-lens">
        <summary>Read before stepping outside</summary>
        <div className="qg-dawn-lens-body">
          <h2>Bioenergetic lens</h2>
          <p>{DAWN_BIOENERGETIC_LENS}</p>
          <h2>Esoteric lens</h2>
          <p>{DAWN_ESOTERIC_LENS}</p>
        </div>
      </details>

      {phase === 'ready' && (
        <div className="qg-dawn-ready">
          <p className="qg-dawn-lead">
            Stand facing the dawn. Let the bowl mark the breath. You do not need to watch the screen.
          </p>
          <div className="qg-seg" role="group" aria-label="Duration">
            {DAWN_DURATIONS_MIN.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={minutes === option}
                onClick={() => setMinutes(option)}
              >
                {option} min
              </button>
            ))}
          </div>
          <p className="qg-hint">Inhale {DAWN_INHALE_SEC}s · exhale {DAWN_EXHALE_SEC}s</p>
          <button type="button" className="qg-btn qg-btn--primary" onClick={begin}>
            Begin grounding
          </button>
        </div>
      )}

      {phase === 'practicing' && (
        <div className="qg-dawn-practice">
          <div className="qg-dawn-halo" style={haloStyle} aria-hidden />
          <p className="qg-dawn-cue" aria-live="polite">
            {breath.cue}
          </p>
          <p className="qg-dawn-clock">{formatRemaining(remaining)}</p>
          <footer className="qg-player-controls">
            <button type="button" className="qg-btn" onClick={() => setRunning((value) => !value)}>
              {running ? 'Pause' : 'Resume'}
            </button>
            <button type="button" className="qg-btn qg-btn--quiet" onClick={endEarly}>
              End session
            </button>
          </footer>
        </div>
      )}

      {phase === 'tone' && (
        <div className="qg-dawn-tone">
          <p className="qg-dawn-lead">How is the morning sitting?</p>
          <div className="qg-seg" role="group" aria-label="Emotional tone">
            {DAWN_TONE_OPTIONS.map((option) => (
              <button key={option.id} type="button" className="qg-btn" onClick={() => finish(option.id)}>
                {option.label}
              </button>
            ))}
          </div>
          <button type="button" className="qg-btn qg-btn--quiet" onClick={() => finish()}>
            Return without a tone
          </button>
        </div>
      )}
    </section>
  );
}
