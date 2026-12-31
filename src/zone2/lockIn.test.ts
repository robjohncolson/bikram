import { describe, expect, it } from 'vitest';
import { createStarEarner, evaluateLockIn, recentBreathRate } from './lockIn';

function steadyBreaths(now: number, count = 6, gapMs = 4000): number[] {
  return Array.from({ length: count }, (_, i) => now - (count - 1 - i) * gapMs);
}

describe('Zone 2 lock-in', () => {
  it('reports recent breath cadence in breaths per minute', () => {
    const now = 40_000;
    const events = steadyBreaths(now);
    expect(recentBreathRate(events, now)).toBeCloseTo(15, 5);
  });

  it('locks on heart rate plus a steady breath cadence', () => {
    const now = 40_000;
    const events = steadyBreaths(now);
    const lock = evaluateLockIn({
      cueBand: 'in',
      dropout: false,
      breathRate: recentBreathRate(events, now),
      breathEvents: events,
      now,
      confidence: 'clear',
      micActive: true,
      hrOnlyFallback: true,
      breathMin: 6,
      breathMax: 20,
    });
    expect(lock.kind).toBe('hr-breath');
    expect(lock.label).toBe('HR + Breath Locked');
  });

  it('falls back to HR-only lock when the mic is faint and the fallback is on', () => {
    const lock = evaluateLockIn({
      cueBand: 'in',
      dropout: false,
      breathRate: null,
      breathEvents: [],
      now: 10_000,
      confidence: 'faint',
      micActive: true,
      hrOnlyFallback: true,
      breathMin: 6,
      breathMax: 20,
    });
    expect(lock.kind).toBe('hr');
    expect(lock.label).toBe('HR Locked');
  });

  it('does not treat dropout or an out-of-zone hysteresis band as lock-in', () => {
    const base = {
      breathRate: 14,
      breathEvents: steadyBreaths(20_000),
      now: 20_000,
      confidence: 'clear' as const,
      micActive: true,
      hrOnlyFallback: true,
      breathMin: 6,
      breathMax: 20,
    };
    expect(evaluateLockIn({ ...base, cueBand: 'in', dropout: true }).locked).toBe(false);
    expect(evaluateLockIn({ ...base, cueBand: 'above', dropout: false }).label).toBe('Adjust Pace');
  });

  it('earns a star on each locked breath and keeps stars after lock is lost', () => {
    const earner = createStarEarner();
    const locked = evaluateLockIn({
      cueBand: 'in',
      dropout: false,
      breathRate: 15,
      breathEvents: steadyBreaths(20_000),
      now: 20_000,
      confidence: 'clear',
      micActive: true,
      hrOnlyFallback: true,
      breathMin: 6,
      breathMax: 20,
    });
    earner.tick(0, locked, 0, false);
    earner.tick(4000, locked, 1, false);
    earner.tick(8000, locked, 2, false);
    const lost = { ...locked, locked: false, kind: 'none' as const, label: 'Adjust Pace' as const };
    const after = earner.tick(12_000, lost, 2, false);
    expect(after.starsEarned).toBe(2);
    expect(after.pctBreathLocked).toBeGreaterThan(0.5);
  });

  it('earns an HR-only star after 12 seconds of continuous HR lock', () => {
    const earner = createStarEarner();
    const hrLock = evaluateLockIn({
      cueBand: 'in',
      dropout: false,
      breathRate: null,
      breathEvents: [],
      now: 0,
      confidence: 'noisy',
      micActive: true,
      hrOnlyFallback: true,
      breathMin: 6,
      breathMax: 20,
    });
    earner.tick(0, hrLock, 0, false);
    const mid = earner.tick(11_000, hrLock, 0, false);
    expect(mid.starsEarned).toBe(0);
    const done = earner.tick(12_000, hrLock, 0, false);
    expect(done.starsEarned).toBe(1);
    expect(done.pctHrOnlyLocked).toBeGreaterThan(0.9);
  });
});
