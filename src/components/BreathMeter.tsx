import { useEffect, useState } from 'react';
import { useSensors } from '../sensors';
import type { BreathDetectorFrame } from '../sensors';
import './BreathMeter.css';

export interface BreathMeterProps {
  active?: boolean;
}

export function BreathMeter({ active = true }: BreathMeterProps) {
  const { breathMeterEnabled, micActive, subscribeBreathFrames } = useSensors();
  const [frame, setFrame] = useState<BreathDetectorFrame | null>(null);

  useEffect(() => {
    if (!breathMeterEnabled || !active || !micActive) {
      setFrame(null);
      return;
    }
    return subscribeBreathFrames((next) => setFrame(next));
  }, [active, breathMeterEnabled, micActive, subscribeBreathFrames]);

  if (!breathMeterEnabled || !active || !micActive) return null;

  const snr = Math.max(0, frame?.acousticSnr ?? frame?.snrDb ?? 0);
  const threshold = Math.max(0.05, frame?.breathThreshold ?? 0.28);
  const span = Math.max(threshold * 2.2, snr, 0.4);
  const fill = Math.max(0, Math.min(100, (snr / span) * 100));
  const tick = Math.max(0, Math.min(100, (threshold / span) * 100));
  const state = frame?.detectorState ?? 'Silent';

  return (
    <div className="breath-meter" role="status" aria-live="polite" aria-label="Breath meter">
      <span className="breath-meter-bar" aria-hidden="true">
        <span className="breath-meter-fill" style={{ width: `${fill.toFixed(1)}%` }} />
        <span className="breath-meter-tick" style={{ left: `${tick.toFixed(1)}%` }} />
      </span>
      {frame?.calibrationMatchPct !== undefined && (
        <span className="breath-meter-match">{frame.calibrationMatchPct}%</span>
      )}
      <span className="breath-meter-state">{state}</span>
    </div>
  );
}
