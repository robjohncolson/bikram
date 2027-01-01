export const KUMBHAKA_STILLNESS_RESUME_SEC = 0.7;
export const KUMBHAKA_BREATH_CONFIRM_SEC = 0.22;
/** Ignore the quiet tail of the preceding inhale or exhale at hold entry. */
export const KUMBHAKA_ENTRY_GRACE_SEC = 0.7;

export interface KumbhakaStillnessState {
  holdElapsedSec: number;
  holdAgeSec: number;
  paused: boolean;
  breathStreakSec: number;
  quietStreakSec: number;
}

export interface KumbhakaStillnessInput {
  micActive: boolean;
  inHold: boolean;
  dt: number;
  liveState: 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse' | null;
  snrDb?: number;
  nonBreathAudio?: boolean;
}

export function createKumbhakaStillnessState(): KumbhakaStillnessState {
  return {
    holdElapsedSec: 0,
    holdAgeSec: 0,
    paused: false,
    breathStreakSec: 0,
    quietStreakSec: 0,
  };
}

function clearBreathDetected(input: KumbhakaStillnessInput): boolean {
  if (!input.micActive) return false;
  if (input.nonBreathAudio) return false;
  if (input.liveState !== 'inhaling' && input.liveState !== 'exhaling') return false;
  if (typeof input.snrDb === 'number' && Number.isFinite(input.snrDb) && input.snrDb < 4) {
    return false;
  }
  return true;
}

/**
 * Freeze Kumbhaka hold progress while the mic hears clear breathing, then
 * resume from the paused accumulator after a short stillness window.
 * Mic-off holds keep timed progression.
 */
export function stepKumbhakaStillness(
  state: KumbhakaStillnessState,
  input: KumbhakaStillnessInput,
): KumbhakaStillnessState {
  const dt = Math.max(0, Math.min(0.25, input.dt));
  if (!input.inHold) {
    return createKumbhakaStillnessState();
  }
  const holdAgeSec = state.holdAgeSec + dt;
  if (!input.micActive) {
    return {
      holdElapsedSec: state.holdElapsedSec + dt,
      holdAgeSec,
      paused: false,
      breathStreakSec: 0,
      quietStreakSec: 0,
    };
  }

  const breathing = holdAgeSec > KUMBHAKA_ENTRY_GRACE_SEC && clearBreathDetected(input);
  let breathStreakSec = breathing ? state.breathStreakSec + dt : 0;
  let quietStreakSec = breathing ? 0 : state.quietStreakSec + dt;
  let paused = state.paused;

  if (!paused && breathStreakSec >= KUMBHAKA_BREATH_CONFIRM_SEC) {
    paused = true;
  } else if (paused && quietStreakSec >= KUMBHAKA_STILLNESS_RESUME_SEC) {
    paused = false;
  }

  return {
    holdElapsedSec: paused ? state.holdElapsedSec : state.holdElapsedSec + dt,
    holdAgeSec,
    paused,
    breathStreakSec,
    quietStreakSec,
  };
}
