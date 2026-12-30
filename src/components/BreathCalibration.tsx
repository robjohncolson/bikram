import { useCallback, useEffect, useRef, useState } from 'react';
import { buildPersonalBreathProfile, useSensors } from '../sensors';
import type { CalibrationSample } from '../sensors';
import './BreathCalibration.css';

const STEPS: ReadonlyArray<'inhale' | 'exhale'> = ['inhale', 'exhale', 'inhale', 'exhale'];

export interface BreathCalibrationProps {
  tone?: 'surface' | 'stage';
}

export function BreathCalibration({ tone = 'surface' }: BreathCalibrationProps) {
  const sensors = useSensors();
  const { startMic, recalibrateMic, subscribeBreathFrames, saveBreathProfile } = sensors;

  const [phase, setPhase] = useState<'idle' | 'calibrating' | 'listening' | 'done'>('idle');
  const [stepIdx, setStepIdx] = useState(0);
  const samplesRef = useRef<CalibrationSample[]>([]);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const stepIdxRef = useRef(stepIdx);
  stepIdxRef.current = stepIdx;

  useEffect(() => {
    if (phase !== 'calibrating' && phase !== 'listening') return;

    const unsub = subscribeBreathFrames((frame) => {
      if (phaseRef.current === 'calibrating') {
        if (!frame.calibrating) {
          setPhase('listening');
        }
        return;
      }

      if (phaseRef.current === 'listening' && frame.triggered && frame.triggered.phase !== 'pulse') {
        const idx = stepIdxRef.current;
        const expected = STEPS[idx];
        const ev = frame.triggered;
        samplesRef.current.push({
          phase: expected,
          centroidHz: ev.centroidHz,
          highLowRatioDb: ev.highLowRatioDb,
          snrDb: ev.snrDb,
          durationSec: ev.durationSec,
        });

        if (idx + 1 >= STEPS.length) {
          const profile = buildPersonalBreathProfile(samplesRef.current);
          if (profile) {
            saveBreathProfile(profile);
          }
          setPhase('done');
        } else {
          setStepIdx(idx + 1);
        }
      }
    });

    return () => {
      unsub();
    };
  }, [phase, subscribeBreathFrames, saveBreathProfile]);

  const begin = useCallback(async () => {
    samplesRef.current = [];
    setStepIdx(0);
    setPhase('calibrating');
    if (!sensors.micActive) {
      await startMic({ mode: 'standard' });
    } else {
      recalibrateMic();
    }
  }, [sensors.micActive, startMic, recalibrateMic]);

  const cancel = useCallback(() => {
    samplesRef.current = [];
    setStepIdx(0);
    setPhase('idle');
  }, []);

  if (phase === 'calibrating' || phase === 'listening') {
    const prompt =
      phase === 'calibrating'
        ? 'Stay quiet for 2 seconds…'
        : `${stepIdx + 1} of ${STEPS.length} · Take a natural ${STEPS[stepIdx]}`;

    return (
      <div className="bc-wrap" data-tone={tone}>
        <p className="bc-prompt" role="status" aria-live="polite">
          {prompt}
        </p>
        <div className="bc-row">
          <div className="bc-dots" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span
                key={`${s}-${i}`}
                className="bc-dot"
                data-done={phase === 'listening' && i < stepIdx ? 'true' : undefined}
                data-now={phase === 'listening' && i === stepIdx ? 'true' : undefined}
              />
            ))}
          </div>
          <button type="button" className="bc-link-btn" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (sensors.breathProfile) {
    const { inhaleDurationSec, exhaleDurationSec } = sensors.breathProfile;
    return (
      <div className="bc-wrap" data-tone={tone}>
        <p className="bc-status">
          {phase === 'done' ? 'Saved · ' : 'Learned · '}
          ~{inhaleDurationSec}s in · ~{exhaleDurationSec}s out
        </p>
        <div className="bc-row">
          <button type="button" className="bc-btn" onClick={() => void begin()}>
            Recalibrate
          </button>
          <button
            type="button"
            className="bc-link-btn"
            onClick={() => {
              sensors.clearBreathProfile();
              setPhase('idle');
            }}
          >
            Clear
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bc-wrap" data-tone={tone}>
      <button type="button" className="bc-btn" onClick={() => void begin()}>
        Learn my breath (~15s)
      </button>
    </div>
  );
}
