import { afterEach, describe, expect, it } from 'vitest';
import {
  PRACTICE_BREATH_IDLE_MS,
  ensurePracticeBreathSession,
  readPracticeBreathSession,
  resetPracticeBreathSession,
  writePracticeBreathInversion,
  writePracticeBreathStars,
} from './practiceBreathSession';
import {
  createBreathWarmthState,
  createPoseSolarizeState,
} from './sparklesEngine';
import type { SparkleParticle } from './sparklesEngine';

function star(key: string): SparkleParticle {
  return {
    x: 80,
    y: 120,
    vx: 0,
    vy: 0,
    age: 1,
    life: 10,
    radius: 2,
    twinklePhase: 0.1,
    twinkleSpeed: 1,
    twinkleDepth: 0.3,
    wanderAngle: 0,
    wanderRate: 0.1,
    colorIdx: 0,
    nurtured: 0.4,
    kind: 'hold',
    warmth: 0.2,
    seatX: 80,
    seatY: 120,
    seatKey: key,
  };
}

afterEach(() => {
  resetPracticeBreathSession();
});

describe('26 & 2 practice breath session', () => {
  it('keeps stars and inversion across pose hand-offs until an explicit reset', () => {
    resetPracticeBreathSession();
    expect(readPracticeBreathSession(1_000)).toBeNull();

    writePracticeBreathStars({ particles: [star('orphan')], holdCharge: 0.5 }, 1_000);
    expect(readPracticeBreathSession(1_000)).toBeNull();

    ensurePracticeBreathSession(1_000);
    writePracticeBreathStars(
      { particles: [star('pose-1'), star('pose-1b')], holdCharge: 0.62, spawnCarry: 0.2 },
      1_100,
    );
    writePracticeBreathInversion(
      { ...createPoseSolarizeState(), alignedPhases: 16, radiance: 0.57 },
      { ...createBreathWarmthState(), alignedPhases: 6, warmth: 0.7 },
      1_200,
    );

    const carried = readPracticeBreathSession(1_300);
    expect(carried?.particles.map((p) => p.seatKey)).toEqual(['pose-1', 'pose-1b']);
    expect(carried?.holdCharge).toBeCloseTo(0.62, 5);
    expect(carried?.solar.radiance).toBeCloseTo(0.57, 5);
    expect(carried?.warmth.warmth).toBeCloseTo(0.7, 5);

    resetPracticeBreathSession();
    expect(readPracticeBreathSession(1_400)).toBeNull();
  });

  it('expires the shared starfield after 45 minutes of idle time', () => {
    const start = 10_000;
    ensurePracticeBreathSession(start);
    writePracticeBreathStars({ particles: [star('idle')], holdCharge: 0.3 }, start);
    expect(readPracticeBreathSession(start + PRACTICE_BREATH_IDLE_MS)?.particles).toHaveLength(1);
    expect(readPracticeBreathSession(start + PRACTICE_BREATH_IDLE_MS + 1)).toBeNull();
  });
});
