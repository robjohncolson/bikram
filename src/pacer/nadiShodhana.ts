export type NadiPhase = 'inhale' | 'hold' | 'exhale';
export type NadiNostril = 'left' | 'right' | 'both';

export interface NadiStep {
  phase: NadiPhase;
  nostril: NadiNostril;
  label: string;
  durationSec: number;
}

export interface NadiCycleConfig {
  countSec: number;
  holdSec: number;
}

export interface NadiSnapshot {
  round: number;
  stepIndex: number;
  stepCount: number;
  phase: NadiPhase;
  nostril: NadiNostril;
  label: string;
  durationSec: number;
  elapsedInStep: number;
  remainingSec: number;
  phaseProgress: number;
  beatInStep: number;
}

export function buildNadiSteps(cfg: NadiCycleConfig): NadiStep[] {
  const count = Math.max(2, Math.round(cfg.countSec));
  const hold = Math.max(0, Math.round(cfg.holdSec));
  const steps: NadiStep[] = [
    { phase: 'inhale', nostril: 'left', label: 'Inhale · Left nostril', durationSec: count },
  ];
  if (hold > 0) {
    steps.push({ phase: 'hold', nostril: 'both', label: 'Hold softly at top', durationSec: hold });
  }
  steps.push(
    { phase: 'exhale', nostril: 'right', label: 'Exhale · Right nostril', durationSec: count },
    { phase: 'inhale', nostril: 'right', label: 'Inhale · Right nostril', durationSec: count },
  );
  if (hold > 0) {
    steps.push({ phase: 'hold', nostril: 'both', label: 'Hold softly at top', durationSec: hold });
  }
  steps.push({ phase: 'exhale', nostril: 'left', label: 'Exhale · Left nostril', durationSec: count });
  return steps;
}

export function nadiSnapshotAt(elapsedSec: number, cfg: NadiCycleConfig): NadiSnapshot {
  const steps = buildNadiSteps(cfg);
  const cycleLen = steps.reduce((sum, s) => sum + s.durationSec, 0);
  const t = Math.max(0, elapsedSec);
  const round = Math.floor(t / cycleLen) + 1;
  let rem = t - (round - 1) * cycleLen;

  let stepIndex = 0;
  for (let i = 0; i < steps.length; i++) {
    if (rem < steps[i].durationSec || i === steps.length - 1) {
      stepIndex = i;
      break;
    }
    rem -= steps[i].durationSec;
  }

  const step = steps[stepIndex];
  const elapsedInStep = Math.max(0, Math.min(step.durationSec, rem));
  const phaseProgress = step.durationSec > 0 ? elapsedInStep / step.durationSec : 1;

  return {
    round,
    stepIndex,
    stepCount: steps.length,
    phase: step.phase,
    nostril: step.nostril,
    label: step.label,
    durationSec: step.durationSec,
    elapsedInStep,
    remainingSec: Math.max(0, step.durationSec - elapsedInStep),
    phaseProgress,
    beatInStep: Math.min(step.durationSec - 1, Math.floor(elapsedInStep)),
  };
}
