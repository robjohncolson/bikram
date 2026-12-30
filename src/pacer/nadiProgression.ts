export const NADI_DEFAULT_TARGET_ROUNDS = 8;
export const NADI_MIN_TARGET_ROUNDS = 2;
export const NADI_SOFT_CAP_ROUNDS = 12;

export interface NadiProgressionState {
  targetRounds: number;
  completionsAtTarget: number;
}

export interface NadiOutcomeResult {
  next: NadiProgressionState;
  completedTarget: boolean;
  steppedUp: boolean;
  steppedDown: boolean;
}

function clampTargetRounds(rounds: number): number {
  if (!Number.isFinite(rounds)) return NADI_DEFAULT_TARGET_ROUNDS;
  return Math.max(
    NADI_MIN_TARGET_ROUNDS,
    Math.min(NADI_SOFT_CAP_ROUNDS, Math.round(rounds)),
  );
}

/**
 * Create a clean Nadi Shodhana progression state (default 8 rounds).
 */
export function createNadiProgressionState(
  initialTarget: number = NADI_DEFAULT_TARGET_ROUNDS,
): NadiProgressionState {
  return {
    targetRounds: clampTargetRounds(initialTarget),
    completionsAtTarget: 0,
  };
}

/**
 * Two-speed growth curve:
 * - Rebuilding (< 8 rounds): +1 round after every completed session (1 completion)
 * - Deepening (8 -> 10): consolidate 2 completions per step
 * - Deepening (10 -> 12): consolidate 3 completions per step
 */
export function completionsNeededToGrow(targetRounds: number): number {
  if (targetRounds < 8) return 1;
  if (targetRounds < 10) return 2;
  return 3;
}

/**
 * Compute how many full rounds count as completed at the moment of checkout.
 * Being halfway or more through the closing `Exhale · Left nostril` counts that round.
 */
export function completedNadiRoundsAt(input: {
  round: number;
  stepIndex: number;
  stepCount: number;
  stepProgress: number;
}): number {
  const finishedFull = Math.max(0, Math.floor(input.round) - 1);
  if (
    input.stepCount > 0 &&
    input.stepIndex === input.stepCount - 1 &&
    input.stepProgress >= 0.5
  ) {
    return Math.max(1, Math.floor(input.round));
  }
  return finishedFull;
}

/**
 * Advance or gently recalibrate the adaptive round target after a session ends.
 */
export function recordNadiOutcome(
  state: NadiProgressionState,
  completedRounds: number,
  sessionTargetRounds: number | null,
): NadiOutcomeResult {
  const sanitizedTarget = clampTargetRounds(state.targetRounds);
  const sanitizedCompletions = Math.max(0, Math.floor(state.completionsAtTarget));
  const sanitized: NadiProgressionState = {
    targetRounds: sanitizedTarget,
    completionsAtTarget: sanitizedCompletions,
  };

  const done = Math.max(0, Math.floor(completedRounds));
  if (done <= 0) {
    return {
      next: sanitized,
      completedTarget: false,
      steppedUp: false,
      steppedDown: false,
    };
  }

  // Early checkout before reaching the session's target
  if (sessionTargetRounds !== null && done < sessionTargetRounds) {
    const nextTarget = Math.min(
      sanitizedTarget,
      Math.max(NADI_MIN_TARGET_ROUNDS, done + 1),
    );
    return {
      next: { targetRounds: nextTarget, completionsAtTarget: 0 },
      completedTarget: false,
      steppedUp: false,
      steppedDown: nextTarget < sanitizedTarget,
    };
  }

  const completedTarget =
    sessionTargetRounds !== null
      ? done >= sessionTargetRounds
      : done >= sanitizedTarget;

  // Running a shorter manual/open session than the adaptive target never steps down or inflates
  if (done < sanitizedTarget) {
    return {
      next: sanitized,
      completedTarget,
      steppedUp: false,
      steppedDown: false,
    };
  }

  if (sanitizedTarget >= NADI_SOFT_CAP_ROUNDS) {
    return {
      next: { targetRounds: NADI_SOFT_CAP_ROUNDS, completionsAtTarget: 0 },
      completedTarget,
      steppedUp: false,
      steppedDown: false,
    };
  }

  const completions = sanitizedCompletions + 1;
  if (completions >= completionsNeededToGrow(sanitizedTarget)) {
    return {
      next: {
        targetRounds: Math.min(NADI_SOFT_CAP_ROUNDS, sanitizedTarget + 1),
        completionsAtTarget: 0,
      },
      completedTarget,
      steppedUp: true,
      steppedDown: false,
    };
  }

  return {
    next: {
      targetRounds: sanitizedTarget,
      completionsAtTarget: completions,
    },
    completedTarget,
    steppedUp: false,
    steppedDown: false,
  };
}
