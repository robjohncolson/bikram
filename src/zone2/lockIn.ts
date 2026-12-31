import type { BreathProbeConfidence } from '../sensors/breathProbe';
import type { Zone2LockKind, ZoneBand } from './types';

export const ZONE2_BREATH_MIN = 6;
export const ZONE2_BREATH_RECENT_MS = 8000;
export const ZONE2_HR_ONLY_STAR_MS = 12000;
export const ZONE2_RHYTHM_WINDOW_MS = 45000;

export interface LockInInput {
  cueBand: ZoneBand | null;
  dropout: boolean;
  breathRate: number | null;
  breathEvents: readonly number[];
  now: number;
  confidence: BreathProbeConfidence | null;
  micActive: boolean;
  hrOnlyFallback: boolean;
  breathMin: number;
  breathMax: number;
}

export interface LockInState {
  locked: boolean;
  kind: Zone2LockKind;
  hrInZone: boolean;
  breathSteady: boolean;
  label: 'HR + Breath Locked' | 'HR Locked' | 'Adjust Pace';
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Steady aerobic cadence: recent detections, rate inside the ceiling, and no gasping spikes. */
export function recentBreathRate(breathEvents: readonly number[], now: number): number | null {
  const recent = breathEvents.filter((t) => now - t <= 60_000);
  if (recent.length < 2) return null;
  const spanSec = (recent[recent.length - 1] - recent[0]) / 1000;
  if (spanSec < 8) return null;
  return ((recent.length - 1) / spanSec) * 60;
}

export function breathRhythmSteady(
  breathEvents: readonly number[],
  now: number,
  breathRate: number | null,
  breathMin: number,
  breathMax: number,
): boolean {
  if (breathRate === null || breathRate < breathMin || breathRate > breathMax) return false;
  const recent = breathEvents.filter((t) => now - t <= ZONE2_RHYTHM_WINDOW_MS);
  if (recent.length < 3) return false;
  if (now - recent[recent.length - 1] > ZONE2_BREATH_RECENT_MS) return false;
  const intervals: number[] = [];
  for (let i = 1; i < recent.length; i++) intervals.push(recent[i] - recent[i - 1]);
  const mid = median(intervals);
  if (mid < 2500 || mid > 12000) return false;
  const gasping = intervals.filter((gap) => gap < 1800).length;
  if (gasping >= 2) return false;
  return intervals.every((gap) => Math.abs(gap - mid) <= mid * 0.45);
}

export function evaluateLockIn(input: LockInInput): LockInState {
  const hrInZone = !input.dropout && input.cueBand === 'in';
  const micClear = input.micActive && input.confidence === 'clear';
  const breathSteady =
    micClear &&
    breathRhythmSteady(
      input.breathEvents,
      input.now,
      input.breathRate,
      input.breathMin,
      input.breathMax,
    );
  if (hrInZone && breathSteady) {
    return {
      locked: true,
      kind: 'hr-breath',
      hrInZone,
      breathSteady,
      label: 'HR + Breath Locked',
    };
  }
  const micObscured = !input.micActive || input.confidence === 'faint' || input.confidence === 'noisy';
  if (hrInZone && input.hrOnlyFallback && micObscured) {
    return {
      locked: true,
      kind: 'hr',
      hrInZone,
      breathSteady: false,
      label: 'HR Locked',
    };
  }
  return {
    locked: false,
    kind: 'none',
    hrInZone,
    breathSteady,
    label: 'Adjust Pace',
  };
}

export interface StarEarnSnapshot {
  starsEarned: number;
  pctBreathLocked: number;
  pctHrOnlyLocked: number;
  shimmerPending: boolean;
}

export function createStarEarner() {
  let starsEarned = 0;
  let breathLockedMs = 0;
  let hrOnlyMs = 0;
  let sessionMs = 0;
  let lastAt: number | null = null;
  let lastBreathCount = 0;
  let hrOnlyCarry = 0;
  let shimmerPending = false;

  return {
    reset() {
      starsEarned = 0;
      breathLockedMs = 0;
      hrOnlyMs = 0;
      sessionMs = 0;
      lastAt = null;
      lastBreathCount = 0;
      hrOnlyCarry = 0;
      shimmerPending = false;
    },
    tick(now: number, lock: LockInState, breathCount: number, paused: boolean): StarEarnSnapshot {
      if (lastAt === null) {
        lastAt = now;
        lastBreathCount = breathCount;
        return this.snapshot();
      }
      const dt = Math.max(0, now - lastAt);
      lastAt = now;
      if (paused) return this.snapshot();
      sessionMs += dt;
      if (lock.kind === 'hr-breath') {
        breathLockedMs += dt;
        hrOnlyCarry = 0;
        const gained = Math.max(0, breathCount - lastBreathCount);
        if (gained > 0) {
          starsEarned += gained;
          shimmerPending = true;
        }
      } else if (lock.kind === 'hr') {
        hrOnlyMs += dt;
        hrOnlyCarry += dt;
        while (hrOnlyCarry >= ZONE2_HR_ONLY_STAR_MS) {
          hrOnlyCarry -= ZONE2_HR_ONLY_STAR_MS;
          starsEarned += 1;
          shimmerPending = true;
        }
      } else {
        hrOnlyCarry = 0;
      }
      lastBreathCount = breathCount;
      return this.snapshot();
    },
    consumeShimmer(): boolean {
      const pending = shimmerPending;
      shimmerPending = false;
      return pending;
    },
    snapshot(): StarEarnSnapshot {
      return {
        starsEarned,
        pctBreathLocked: sessionMs > 0 ? breathLockedMs / sessionMs : 0,
        pctHrOnlyLocked: sessionMs > 0 ? hrOnlyMs / sessionMs : 0,
        shimmerPending,
      };
    },
  };
}

export type StarEarner = ReturnType<typeof createStarEarner>;
