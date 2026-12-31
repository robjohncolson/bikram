/**
 * Breath-driven Ujjayi song arc. Energy follows sustained clear, in-sync
 * breathing. There is no heart-rate zone gate and no score.
 */

export type SongStage = 1 | 2 | 3 | 4;

export const STAGE_TWO_BREATHS = 4;
export const STAGE_THREE_BREATHS = 8;
export const STAGE_FOUR_BREATHS = 12;
export const BREAKDOWN_MISS_COUNT = 2;

export interface SongArcState {
  stage: SongStage;
  consecutiveClear: number;
  missedStreak: number;
  peakStage: SongStage;
  brokenDown: boolean;
  paused: boolean;
}

export type SongArcEvent =
  | { type: 'clear-breath' }
  | { type: 'missed-breath' }
  | { type: 'confidence-drop' }
  | { type: 'pause' }
  | { type: 'resume' };

export function createSongArcState(): SongArcState {
  return {
    stage: 1,
    consecutiveClear: 0,
    missedStreak: 0,
    peakStage: 1,
    brokenDown: false,
    paused: false,
  };
}

export function songStageForClearBreaths(consecutiveClear: number): SongStage {
  const n = Math.max(0, Math.floor(consecutiveClear));
  if (n >= STAGE_FOUR_BREATHS) return 4;
  if (n >= STAGE_THREE_BREATHS) return 3;
  if (n >= STAGE_TWO_BREATHS) return 2;
  return 1;
}

export function clearBreathsForStage(stage: SongStage): number {
  if (stage >= 4) return STAGE_FOUR_BREATHS;
  if (stage === 3) return STAGE_THREE_BREATHS;
  if (stage === 2) return STAGE_TWO_BREATHS;
  return 0;
}

export function songStageLabel(stage: SongStage): string {
  return `Stage ${stage}`;
}

function withPeak(state: SongArcState): SongArcState {
  return {
    ...state,
    peakStage: (state.stage > state.peakStage ? state.stage : state.peakStage) as SongStage,
  };
}

function stepDown(state: SongArcState): SongArcState {
  const stage = (state.stage > 1 ? state.stage - 1 : 1) as SongStage;
  return {
    ...state,
    stage,
    consecutiveClear: clearBreathsForStage(stage),
    missedStreak: 0,
    brokenDown: true,
  };
}

export function applySongArcEvent(state: SongArcState, event: SongArcEvent): SongArcState {
  if (event.type === 'pause') {
    if (state.paused) return state;
    return { ...stepDown(state), paused: true };
  }

  if (event.type === 'resume') {
    return { ...state, paused: false };
  }

  if (state.paused) return state;

  if (event.type === 'clear-breath') {
    const consecutiveClear = state.consecutiveClear + 1;
    const climbed = songStageForClearBreaths(consecutiveClear);
    const stage = (climbed > state.stage ? climbed : state.stage) as SongStage;
    return withPeak({
      ...state,
      stage,
      consecutiveClear,
      missedStreak: 0,
      brokenDown: false,
    });
  }

  const missedStreak = state.missedStreak + 1;
  if (missedStreak >= BREAKDOWN_MISS_COUNT) {
    return stepDown({ ...state, missedStreak });
  }
  return { ...state, missedStreak };
}

export function arrangementTierForStage(stage: SongStage): 'early' | 'mid' | 'deep' {
  if (stage >= 4) return 'deep';
  if (stage >= 3) return 'mid';
  return 'early';
}
