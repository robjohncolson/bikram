import { useRef } from 'react';
import './WalkRouteMap.css';

export interface WalkPocketProps {
  bpm: number | null;
  elapsedLabel: string;
  phaseLabel: string;
  onUnlock: () => void;
}

export function WalkPocket({ bpm, elapsedLabel, phaseLabel, onUnlock }: WalkPocketProps) {
  const holdRef = useRef<number | null>(null);
  const startXRef = useRef(0);

  function clearHold(): void {
    if (holdRef.current !== null) window.clearTimeout(holdRef.current);
    holdRef.current = null;
  }

  return (
    <div
      className="walk-pocket"
      role="dialog"
      aria-label="Pocket dim"
      onPointerDown={(event) => {
        startXRef.current = event.clientX;
        clearHold();
        holdRef.current = window.setTimeout(onUnlock, 900);
      }}
      onPointerMove={(event) => {
        if (Math.abs(event.clientX - startXRef.current) > 72) {
          clearHold();
          onUnlock();
        }
      }}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
    >
      <p className="walk-pocket-bpm">{bpm ?? '—'}</p>
      <p className="walk-pocket-phase">{phaseLabel}</p>
      <p className="walk-pocket-time">{elapsedLabel}</p>
      <p className="walk-pocket-hint">Hold or slide to unlock</p>
    </div>
  );
}
