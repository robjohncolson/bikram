import { useCallback, useEffect, useRef, useState } from 'react';
import { useSensors } from '../sensors';
import {
  CALIBRATION_QUIET_SEC,
  CALIBRATION_TOTAL_SEC,
  CALIBRATION_WARMUP_SEC,
  buildBreathFingerprintProfile,
  fingerprintStatusLabel,
} from '../sensors/breathFingerprint';
import './BreathCalibration.css';

export interface BreathCalibrationProps {
  tone?: 'surface' | 'stage';
  hideReset?: boolean;
}

function frameEnergy(frame: {
  bandEnergy?: number[];
  bandProfileDb?: number[];
}): number[] | null {
  if (Array.isArray(frame.bandEnergy) && frame.bandEnergy.length === 7) {
    return frame.bandEnergy;
  }
  if (Array.isArray(frame.bandProfileDb) && frame.bandProfileDb.length === 7) {
    return frame.bandProfileDb.map((v) => Math.max(0, v + 8));
  }
  return null;
}

export function BreathCalibration({ tone = 'surface', hideReset = false }: BreathCalibrationProps) {
  const sensors = useSensors();
  const { startMic, subscribeBreathFrames, saveBreathFingerprint, clearBreathFingerprint } = sensors;
  const [phase, setPhase] = useState<'idle' | 'quiet' | 'breath' | 'done'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const quietRef = useRef<number[][]>([]);
  const breathRef = useRef<number[][]>([]);
  const startedAtRef = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const micCategory = sensors.micSource === 'earbud' ? 'earbud' : 'built-in';
  const profile = sensors.breathFingerprint;
  const statusCategory = profile?.micCategory ?? micCategory;

  useEffect(() => {
    if (phase !== 'quiet' && phase !== 'breath') return;
    const unsub = subscribeBreathFrames((frame) => {
      const energy = frameEnergy(frame);
      if (!energy) return;
      const t = (performance.now() - startedAtRef.current) / 1000;
      setElapsed(t);
      if (t < CALIBRATION_QUIET_SEC) {
        if (t >= CALIBRATION_WARMUP_SEC) quietRef.current.push(energy);
        if (phaseRef.current !== 'quiet') setPhase('quiet');
        return;
      }
      if (phaseRef.current !== 'breath') setPhase('breath');
      breathRef.current.push(energy);
      if (t >= CALIBRATION_TOTAL_SEC) {
        const built = buildBreathFingerprintProfile(
          micCategory,
          quietRef.current,
          breathRef.current,
        );
        if (built) saveBreathFingerprint(built);
        setPhase(built ? 'done' : 'idle');
      }
    });
    const timer = window.setInterval(() => {
      const t = (performance.now() - startedAtRef.current) / 1000;
      setElapsed(t);
      if (t >= CALIBRATION_QUIET_SEC && phaseRef.current === 'quiet') setPhase('breath');
      if (t >= CALIBRATION_TOTAL_SEC && (phaseRef.current === 'quiet' || phaseRef.current === 'breath')) {
        const built = buildBreathFingerprintProfile(
          micCategory,
          quietRef.current,
          breathRef.current,
        );
        if (built) saveBreathFingerprint(built);
        setPhase(built ? 'done' : 'idle');
      }
    }, 120);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [phase, subscribeBreathFrames, saveBreathFingerprint, micCategory]);

  const begin = useCallback(async () => {
    quietRef.current = [];
    breathRef.current = [];
    startedAtRef.current = performance.now();
    setElapsed(0);
    setPhase('quiet');
    if (!sensors.micActive) {
      await startMic({ mode: 'standard' });
    }
  }, [sensors.micActive, startMic]);

  const cancel = useCallback(() => {
    quietRef.current = [];
    breathRef.current = [];
    setElapsed(0);
    setPhase('idle');
  }, []);

  if (phase === 'quiet' || phase === 'breath') {
    const prompt =
      phase === 'quiet'
        ? 'Stay quiet — measuring room noise'
        : 'Take 2–3 natural breaths';
    return (
      <div className="bc-wrap" data-tone={tone}>
        <p className="bc-prompt" role="status" aria-live="polite">
          {prompt}
        </p>
        <p className="bc-status">{Math.min(10, Math.max(0, elapsed)).toFixed(1)}s / 10s</p>
        <button type="button" className="bc-link-btn" onClick={cancel}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="bc-wrap" data-tone={tone}>
      <p className="bc-status">{fingerprintStatusLabel(profile, statusCategory)}</p>
      <div className="bc-row">
        <button type="button" className="bc-btn" onClick={() => void begin()}>
          {profile ? 'Recalibrate' : 'Calibrate My Breath (10s)'}
        </button>
        {profile && !hideReset && (
          <button
            type="button"
            className="bc-link-btn"
            onClick={() => {
              clearBreathFingerprint();
              setPhase('idle');
            }}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}
