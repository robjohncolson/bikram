export type PranayamaKind = 'nadi' | 'box' | '478' | 'ujjayi';
export type NadiPhase = 'inhale' | 'hold' | 'exhale';
export type NadiNostril = 'left' | 'right' | 'both';

export interface PranayamaStyleMeta {
  id: PranayamaKind;
  name: string;
  shortLabel: string;
  eyebrow: string;
  handsFree: boolean;
  breathsPerRound: number;
  defaultCountSec: 4 | 6 | 8;
  defaultHoldSec: 0 | 2 | 4 | 6 | 7 | 8;
  closingLabel: string;
}

/** Historical protocols stay readable for stored sessions; the active picker uses PRANAYAMA_STYLES. */
const PRANAYAMA_CATALOG: readonly PranayamaStyleMeta[] = [
  {
    id: 'nadi',
    name: 'Nadi Shodhana',
    shortLabel: 'Nadi',
    eyebrow: 'Trataka · Alternate Nostril',
    handsFree: false,
    breathsPerRound: 2,
    defaultCountSec: 6,
    defaultHoldSec: 0,
    closingLabel: 'Closing exhale · Left nostril',
  },
  {
    id: 'box',
    name: 'Sama Vritti · Box',
    shortLabel: 'Box',
    eyebrow: 'Hands-Free · Sama Vritti',
    handsFree: true,
    breathsPerRound: 1,
    defaultCountSec: 4,
    defaultHoldSec: 4,
    closingLabel: 'Closing exhale · Both nostrils',
  },
  {
    id: '478',
    name: '4–7–8 Breathing',
    shortLabel: '4–7–8',
    eyebrow: 'Hands-Free · Visama Vritti',
    handsFree: true,
    breathsPerRound: 1,
    defaultCountSec: 4,
    defaultHoldSec: 7,
    closingLabel: 'Closing exhale · Soft release',
  },
  {
    id: 'ujjayi',
    name: 'Ujjayi · Coherent',
    shortLabel: 'Ujjayi',
    eyebrow: 'Hands-Free · Coherent Breath',
    handsFree: true,
    breathsPerRound: 1,
    defaultCountSec: 6,
    defaultHoldSec: 0,
    closingLabel: 'Closing exhale · Ocean breath',
  },
] as const;

export const PRANAYAMA_STYLES: readonly PranayamaStyleMeta[] = PRANAYAMA_CATALOG.filter(
  (style) => style.id === 'nadi' || style.id === 'ujjayi',
);

export function pranayamaMeta(kind: PranayamaKind): PranayamaStyleMeta {
  return PRANAYAMA_CATALOG.find((s) => s.id === kind) ?? PRANAYAMA_CATALOG[0];
}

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

export function buildPranayamaSteps(kind: PranayamaKind, cfg: NadiCycleConfig): NadiStep[] {
  if (kind === 'nadi') return buildNadiSteps(cfg);
  const count = Math.max(2, Math.round(cfg.countSec));
  const hold = Math.max(0, Math.round(cfg.holdSec));

  if (kind === 'box') {
    const boxHold = hold > 0 ? hold : count;
    return [
      { phase: 'inhale', nostril: 'both', label: 'Inhale · Both nostrils', durationSec: count },
      { phase: 'hold', nostril: 'both', label: 'Hold full · Antara', durationSec: boxHold },
      { phase: 'exhale', nostril: 'both', label: 'Exhale · Both nostrils', durationSec: count },
      { phase: 'hold', nostril: 'both', label: 'Hold empty · Bahya', durationSec: boxHold },
    ];
  }

  if (kind === '478') {
    const rHold = hold > 0 ? hold : Math.round(count * 1.75);
    return [
      { phase: 'inhale', nostril: 'both', label: 'Inhale · Quietly', durationSec: count },
      { phase: 'hold', nostril: 'both', label: 'Hold softly · Kumbhaka', durationSec: rHold },
      { phase: 'exhale', nostril: 'both', label: 'Long exhale · Release', durationSec: count * 2 },
    ];
  }

  // ujjayi
  const steps: NadiStep[] = [
    { phase: 'inhale', nostril: 'both', label: 'Inhale · Ujjayi', durationSec: count },
  ];
  if (hold > 0) {
    steps.push({ phase: 'hold', nostril: 'both', label: 'Hold softly at top', durationSec: hold });
  }
  steps.push({ phase: 'exhale', nostril: 'both', label: 'Exhale · Ujjayi', durationSec: count });
  return steps;
}

function snapshotForSteps(elapsedSec: number, steps: readonly NadiStep[]): NadiSnapshot {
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

export function nadiSnapshotAt(elapsedSec: number, cfg: NadiCycleConfig): NadiSnapshot {
  return snapshotForSteps(elapsedSec, buildNadiSteps(cfg));
}

export function pranayamaSnapshotAt(
  kind: PranayamaKind,
  elapsedSec: number,
  cfg: NadiCycleConfig,
): NadiSnapshot {
  return snapshotForSteps(elapsedSec, buildPranayamaSteps(kind, cfg));
}
