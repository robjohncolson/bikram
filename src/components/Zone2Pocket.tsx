import { useRef } from 'react';
import { Zone2Starfield } from './Zone2Starfield';

export interface Zone2PocketProps {
  bpm: number | null;
  elapsedLabel: string;
  starsEarned: number;
  locked: boolean;
  dropout: boolean;
  beatPhase: number;
  onUnlock: () => void;
}

export function Zone2Pocket({
  bpm,
  elapsedLabel,
  starsEarned,
  locked,
  dropout,
  beatPhase,
  onUnlock,
}: Zone2PocketProps) {
  const holdRef = useRef<number | null>(null);
  const startXRef = useRef(0);

  function clearHold(): void {
    if (holdRef.current !== null) window.clearTimeout(holdRef.current);
    holdRef.current = null;
  }

  return (
    <div
      className="z2-pocket"
      role="dialog"
      aria-label="Pocket starfield"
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
      <Zone2Starfield
        starsEarned={starsEarned}
        locked={locked}
        dropout={dropout}
        beatPhase={beatPhase}
      />
      <p className="z2-pocket-bpm">{bpm ?? '—'}</p>
      <p className="z2-pocket-time">{elapsedLabel}</p>
      <p className="z2-pocket-hint">Hold or slide to unlock</p>
    </div>
  );
}
