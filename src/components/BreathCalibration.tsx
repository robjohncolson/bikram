import { useCallback, useEffect, useRef, useState } from 'react';
import { buildPersonalBreathProfile, useSensors } from '../sensors';
import type { CalibrationSample } from '../sensors';
import {
  createCalibrationStepAccum,
  finalizeCalibrationStep,
  pushCalibrationFrame,
} from './breathCalibrationHelper';
import type { CalibrationStepAccum } from './breathCalibrationHelper';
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
  const [hearingBreath, setHearingBreath] = useState(false);
  const samplesRef = useRef<CalibrationSample[]>([]);
  const accumRef = useRef<CalibrationStepAccum | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const stepIdxRef = useRef(stepIdx);
  stepIdxRef.current = stepIdx;

  useEffect(() => {
    if (phase !== 'calibrating' && phase !== 'listening') return;

    const unsub = subscribeBreathFrames((frame) => {
      const now = performance.now();
      if (phaseRef.current === 'calibrating') {
        if (!frame.calibrating) {
          accumRef.current = createCalibrationStepAccum(STEPS[0], now);
          setHearingBreath(false);
          setPhase('listening');
        }
        return;
      }

      if (phaseRef.current === 'listening') {
        if (!accumRef.current) {
          accumRef.current = createCalibrationStepAccum(STEPS[stepIdxRef.current], now);
        }
        if (pushCalibrationFrame(accumRef.current, frame, now)) {
          setHearingBreath(true);
        }
      }
    });

    return () => {
      unsub();
    };
  }, [phase, subscribeBreathFrames]);

  const advanceStep = useCallback(() => {
    const now = performance.now();
    const idx = stepIdxRef.current;
    const acc = accumRef.current ?? createCalibrationStepAccum(STEPS[idx], now);
    samplesRef.current.push(finalizeCalibrationStep(acc, now));

    if (idx + 1 >= STEPS.length) {
      const profile = buildPersonalBreathProfile(samplesRef.current);
      if (profile) {
        saveBreathProfile(profile);
      }
      accumRef.current = null;
      setHearingBreath(false);
      setPhase('done');
    } else {
      const nextIdx = idx + 1;
      accumRef.current = createCalibrationStepAccum(STEPS[nextIdx], now);
      setHearingBreath(false);
      setStepIdx(nextIdx);
    }
  }, [saveBreathProfile]);

  const begin = useCallback(async () => {
    samplesRef.current = [];
    accumRef.current = null;
    setHearingBreath(false);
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
    accumRef.current = null;
    setHearingBreath(false);
    setStepIdx(0);
    setPhase('idle');
  }, []);

  if (phase === 'calibrating' || phase === 'listening') {
    const currentStep = STEPS[stepIdx];
    const isLast = stepIdx + 1 >= STEPS.length;
    const prompt =
      phase === 'calibrating'
        ? 'Stay quiet for 2 seconds…'
        : `${stepIdx + 1} of ${STEPS.length} · ${
            currentStep === 'inhale'
              ? 'Inhale naturally, then tap below'
              : 'Exhale naturally, then tap below'
          }`;
    const doneLabel =
      currentStep === 'inhale'
        ? 'Done inhaling'
        : isLast
          ? 'Done exhaling · Save'
          : 'Done exhaling';

    return (
      <div className="bc-wrap" data-tone={tone}>
        <p className="bc-prompt" role="status" aria-live="polite">
          {prompt}
        </p>
        {phase === 'listening' && (
          <button
            type="button"
            className="bc-btn bc-advance-btn"
            onClick={advanceStep}
          >
            {doneLabel}
          </button>
        )}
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
          {phase === 'listening' && (
            <span className="bc-signal" data-heard={hearingBreath ? 'true' : undefined}>
              {hearingBreath ? 'Hearing breath' : 'Listening…'}
            </span>
          )}
          <button type="button" className="bc-link-btn" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (sensors.breathProfile) {
    const { inhaleDurationSec, exhaleDurationSec, bandSeparationDb } = sensors.breathProfile;
    const timbreNote =
      bandSeparationDb === undefined
        ? ''
        : bandSeparationDb >= 4
          ? ' · distinct timbre'
          : bandSeparationDb >= 2.2
            ? ' · clear timbre'
            : ' · subtle timbre';
    return (
      <div className="bc-wrap" data-tone={tone}>
        <p className="bc-status">
          {phase === 'done' ? 'Saved · ' : 'Learned · '}
          ~{inhaleDurationSec}s in · ~{exhaleDurationSec}s out{timbreNote}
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
