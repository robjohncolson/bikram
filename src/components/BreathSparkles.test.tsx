import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BreathSparkles } from './BreathSparkles';
import {
  SPARKLE_BLOOM_AGE,
  SPARKLE_COUNTER_DECAY_RATE,
  SPARKLE_COUNTER_LIFE_SHRINK,
  SPARKLE_DISSOLVE_DURATION_SEC,
  SPARKLE_FLIGHT_DURATION_SEC,
  SPARKLE_MAX_LIFE,
  SPARKLE_MAX_PARTICLES,
  SPARKLE_MIN_LIFE,
  SPARKLE_PALETTE_SIZE,
  createBreathWarmthState,
  createKumbhakaRadianceState,
  createPhaseVerdictState,
  deterministicPranaSeat,
  fnv1a32,
  stepBreathWarmth,
  stepKumbhakaRadiance,
  stepPhaseVerdict,
  stepSparkles,
} from './sparklesEngine';

function spawnInitial(input: {
  plannedPhase: 'inhale' | 'exhale';
  intensity: number;
  warmth?: number;
}) {
  let state = { particles: [] as ReturnType<typeof stepSparkles>['particles'], spawnCarry: 0 };
  for (let i = 0; i < 10; i++) {
    state = stepSparkles({
      ...state,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: input.plannedPhase,
      breathSync: 'aligned',
      intensity: input.intensity,
      warmth: input.warmth,
      random: () => 0.5,
    });
  }
  return state;
}

describe('sparklesEngine', () => {
  it('spawns sparkles when aligned during inhale and exhale', () => {
    const out = spawnInitial({ plannedPhase: 'exhale', intensity: 0.5 });
    expect(out.particles.length).toBeGreaterThan(0);
    expect(out.particles.every((p) => p.kind === 'exhale')).toBe(true);
  });

  it('lengthens living particle lifetime during aligned breathing and holds gently during neutral turnarounds', () => {
    const initial = spawnInitial({ plannedPhase: 'inhale', intensity: 0.6, warmth: 0.4 });
    expect(initial.particles.length).toBeGreaterThan(0);
    const startLife = initial.particles[0].life;

    const alignedStep = stepSparkles({
      particles: [initial.particles[0]],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.6,
      warmth: 0.4,
      random: () => 0.5,
    });
    expect(alignedStep.particles[0].life).toBeGreaterThan(startLife);

    // Sustained aligned breathing caps lifetime at SPARKLE_MAX_LIFE
    let longLived = [alignedStep.particles[0]];
    for (let i = 0; i < 180; i++) {
      const out = stepSparkles({
        particles: longLived,
        spawnCarry: 0,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'aligned',
        intensity: 1,
        warmth: 1,
        random: () => 0.5,
      });
      longLived = out.particles.slice(0, 1);
    }
    expect(longLived[0].life).toBe(SPARKLE_MAX_LIFE);

    // Neutral turnaround preserves life & persists indefinitely across 12+ seconds
    let neutralState = [longLived[0]];
    for (let i = 0; i < 120; i++) {
      const out = stepSparkles({
        particles: neutralState,
        spawnCarry: 0,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'neutral',
        intensity: 0.6,
        warmth: 0.4,
        random: () => 0.5,
      });
      neutralState = out.particles;
    }
    expect(neutralState.length).toBe(1);
    expect(neutralState[0].life).toBe(SPARKLE_MAX_LIFE);
    expect(neutralState[0].age).toBe(SPARKLE_BLOOM_AGE);

    // Brief counter damage ages the star, and returning to aligned heals it back toward bloom
    const damaged = stepSparkles({
      particles: neutralState,
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'counter',
      intensity: 0.6,
      warmth: 0.4,
      random: () => 0.5,
    }).particles;
    expect(damaged[0].age).toBeGreaterThan(SPARKLE_BLOOM_AGE);
    const healed = stepSparkles({
      particles: damaged,
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      intensity: 0.6,
      warmth: 0.4,
      random: () => 0.5,
    }).particles;
    expect(healed[0].age).toBeLessThan(damaged[0].age);
    expect(healed[0].age).toBeGreaterThanOrEqual(SPARKLE_BLOOM_AGE);
  });

  it('shortens particle lifetime and ages faster when counter-breathing, without wiping on a single tick', () => {
    const initial = spawnInitial({ plannedPhase: 'inhale', intensity: 0.8 });
    expect(initial.particles.length).toBeGreaterThan(0);

    // Advance slightly past bloom age so neutral delta is clearly smaller than counter delta
    const bloomed = stepSparkles({
      particles: initial.particles.map((p) => ({ ...p, age: Math.max(p.age, SPARKLE_BLOOM_AGE) })),
      spawnCarry: initial.spawnCarry,
      dt: 0,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'neutral',
      intensity: 0.8,
      random: () => 0.5,
    });
    const baseAge = bloomed.particles[0].age;
    const baseLife = bloomed.particles[0].life;

    const neutralStep = stepSparkles({
      particles: bloomed.particles,
      spawnCarry: bloomed.spawnCarry,
      dt: 0.08,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'neutral',
      intensity: 0.8,
      random: () => 0.5,
    });

    const counterStep = stepSparkles({
      particles: bloomed.particles,
      spawnCarry: bloomed.spawnCarry,
      dt: 0.08,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'counter',
      intensity: 0.8,
      random: () => 0.5,
    });

    expect(counterStep.particles.length).toBe(initial.particles.length);
    expect(counterStep.particles[0].age - baseAge).toBeCloseTo(
      0.08 * SPARKLE_COUNTER_DECAY_RATE,
      5,
    );
    expect(counterStep.particles[0].life).toBeCloseTo(
      Math.max(SPARKLE_MIN_LIFE, baseLife - 0.08 * SPARKLE_COUNTER_LIFE_SHRINK),
      5,
    );
    expect(counterStep.particles[0].life).toBeLessThan(baseLife);
    expect(counterStep.particles[0].age - baseAge).toBeGreaterThan(
      neutralStep.particles[0].age - baseAge,
    );

    // Brief 1.5s counter dip does not wipe out nurtured stars (life >= 6s)
    let nurtured = [{ ...bloomed.particles[0], life: 6.0, age: SPARKLE_BLOOM_AGE }];
    for (let i = 0; i < 15; i++) {
      nurtured = stepSparkles({
        particles: nurtured,
        spawnCarry: 0,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'counter',
        intensity: 0.5,
        random: () => 0.5,
      }).particles;
    }
    expect(nurtured.length).toBe(1);

    // Sustained counter breathing extinguishes freshly spawned particles cleanly
    let state = counterStep;
    for (let i = 0; i < 40; i++) {
      state = stepSparkles({
        particles: state.particles,
        spawnCarry: state.spawnCarry,
        dt: 0.08,
        size: 300,
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'counter',
        intensity: 0.8,
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBe(0);
  });

  it('builds higher density and longer initial lifetimes at higher warmth, capped at SPARKLE_MAX_PARTICLES', () => {
    const runWithWarmth = (warmth: number) => {
      let particles = [] as ReturnType<typeof stepSparkles>['particles'];
      let carry = 0;
      for (let i = 0; i < 60; i++) {
        const out = stepSparkles({
          particles,
          spawnCarry: carry,
          dt: 0.1,
          size: 300,
          active: true,
          plannedPhase: 'inhale',
          breathSync: 'aligned',
          intensity: 0.7,
          warmth,
          random: () => 0.25,
        });
        particles = out.particles;
        carry = out.spawnCarry;
      }
      return particles;
    };

    const cool = runWithWarmth(0);
    const warm = runWithWarmth(1);
    expect(cool.length).toBeLessThan(warm.length);
    expect(warm.length).toBeLessThanOrEqual(SPARKLE_MAX_PARTICLES);
    expect(warm[warm.length - 1].life).toBeGreaterThan(cool[cool.length - 1].life);
  });

  it('keeps sparkles alive and pinned in place during an aligned hold, and tops up sparsely from empty', () => {
    const initial = spawnInitial({ plannedPhase: 'inhale', intensity: 0.6 });
    expect(initial.particles.length).toBeGreaterThan(0);
    const startCount = initial.particles.length;
    const startX = initial.particles[0].x;
    const startY = initial.particles[0].y;

    // Run 4 full seconds of holding still — no particles die off and none drift
    let state = initial;
    for (let i = 0; i < 40; i++) {
      state = stepSparkles({
        particles: state.particles,
        spawnCarry: state.spawnCarry,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        intensity: 0,
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBeGreaterThanOrEqual(startCount);
    expect(state.particles[0].vx).toBe(0);
    expect(state.particles[0].vy).toBe(0);
    expect(state.particles[0].x).toBe(startX);
    expect(state.particles[0].y).toBe(startY);

    // Starting hold from empty tops up sparsely up to 12 in legacy mode
    let emptyHold = { particles: [] as ReturnType<typeof stepSparkles>['particles'], spawnCarry: 0 };
    for (let i = 0; i < 40; i++) {
      emptyHold = stepSparkles({
        ...emptyHold,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        intensity: 0,
        random: () => 0.4,
      });
    }
    expect(emptyHold.particles.length).toBe(12);
  });

  it('extinguishes sparkles during a hold under sustained counter breathing', () => {
    const initial = spawnInitial({ plannedPhase: 'inhale', intensity: 0.8 });
    expect(initial.particles.length).toBeGreaterThan(0);

    let state = initial;
    for (let i = 0; i < 40; i++) {
      state = stepSparkles({
        particles: state.particles,
        spawnCarry: state.spawnCarry,
        dt: 0.08,
        size: 300,
        active: true,
        plannedPhase: 'hold',
        breathSync: 'counter',
        intensity: 0.8,
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBe(0);
  });

  it('builds warmth smoothly over continual aligned phases, recovers from brief counter blips, and drains under sustained counter or inactive', () => {
    let w = createBreathWarmthState();
    expect(w.warmth).toBe(0);

    // First aligned phase stays at baseline 0
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p1', breathSync: 'aligned' });
    expect(w.warmth).toBe(0);
    expect(w.sawAligned).toBe(true);

    // Repeated frames within same phase stay flat
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p1', breathSync: 'aligned' });
    expect(w.warmth).toBe(0);

    // Subsequent consecutive aligned phases ramp quietly toward 1 over 8 phases
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p2', breathSync: 'aligned' });
    expect(w.warmth).toBeCloseTo(1 / 7, 5);
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p3', breathSync: 'aligned' });
    expect(w.warmth).toBeCloseTo(2 / 7, 5);
    for (let i = 4; i <= 8; i++) {
      w = stepBreathWarmth(w, { active: true, phaseKey: `p${i}`, breathSync: 'aligned' });
    }
    expect(w.warmth).toBe(1);

    // Brief counter blip at phase start steps down temporarily and recovers when phase aligns
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p9', breathSync: 'counter' });
    expect(w.warmth).toBeGreaterThan(0);
    expect(w.warmth).toBeLessThan(1);
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p9', breathSync: 'aligned' });
    expect(w.warmth).toBe(1);

    // Sustained counter phases drain warmth back to 0
    for (let i = 10; i <= 15; i++) {
      w = stepBreathWarmth(w, { active: true, phaseKey: `p${i}`, breathSync: 'counter' });
    }
    expect(w.warmth).toBe(0);
    expect(w.alignedPhases).toBe(0);

    // Inactive resets completely
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p16', breathSync: 'aligned' });
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p17', breathSync: 'aligned' });
    expect(w.warmth).toBeGreaterThan(0);
    w = stepBreathWarmth(w, { active: false, phaseKey: 'p17', breathSync: 'neutral' });
    expect(w).toEqual(createBreathWarmthState());
  });

  it('stores clamped warmth on spawned particles', () => {
    const out = spawnInitial({ plannedPhase: 'inhale', intensity: 0.5, warmth: 0.7 });
    expect(out.particles.length).toBeGreaterThan(0);
    expect(out.particles.every((p) => Math.abs(p.warmth - 0.7) < 1e-6)).toBe(true);
  });

  it('spawns smaller multi-colored twinkling stars that grow nurtured and stay pinned at deterministic seats', () => {
    let seed = 0.13;
    const rng = () => {
      seed = (seed * 9.7 + 0.37) % 1;
      return seed;
    };
    let state = { particles: [] as ReturnType<typeof stepSparkles>['particles'], spawnCarry: 0 };
    for (let i = 0; i < 60; i++) {
      state = stepSparkles({
        ...state,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: i < 30 ? 'inhale' : 'exhale',
        breathSync: 'aligned',
        intensity: 0.7,
        warmth: 0.8,
        random: rng,
      });
    }
    expect(state.particles.length).toBeGreaterThan(10);
    const colors = new Set(state.particles.map((p) => p.colorIdx));
    expect(colors.size).toBeGreaterThan(1);
    expect(state.particles.every((p) => p.colorIdx >= 0 && p.colorIdx < SPARKLE_PALETTE_SIZE)).toBe(true);
    expect(state.particles.every((p) => p.radius < 2.6)).toBe(true);
    expect(state.particles[0].nurtured).toBeGreaterThan(0.2);

    // Stay inside viewport margins while wandering
    expect(state.particles.every((p) => p.x >= -20 && p.x <= 820 && p.y >= -20 && p.y <= 620)).toBe(true);

    // Counter breathing dims nurtured progress
    const beforeNurture = state.particles[0].nurtured;
    const afterCounter = stepSparkles({
      particles: [state.particles[0]],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'counter',
      intensity: 0.5,
      warmth: 0,
      random: rng,
    });
    expect(afterCounter.particles[0].nurtured).toBeLessThan(beforeNurture);
  });
  it('judges each Nadi phase by breath presence and timing (trusting inhale/exhale direction)', () => {
    let s = createPhaseVerdictState();

    // Any heard breath ('exhaling' OR 'inhaling') counts as aligned during inhale/exhale
    for (let i = 0; i < 4; i++) {
      s = stepPhaseVerdict(s, {
        active: true,
        phaseKey: '1-0',
        plannedPhase: 'inhale',
        stepElapsedSec: 0.3 + 0.1 * i,
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'exhaling',
      });
    }
    expect(s.verdict).toBe('aligned');

    // Completing a soft 1.2s breath (>= minBreathSec = 1.08s on 6s phase) persists aligned through quiet tail
    for (let i = 0; i < 8; i++) {
      s = stepPhaseVerdict(s, {
        active: true,
        phaseKey: '1-0',
        plannedPhase: 'inhale',
        stepElapsedSec: 0.7 + 0.1 * i,
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'inhaling',
      });
    }
    s = stepPhaseVerdict(s, {
      active: true,
      phaseKey: '1-0',
      plannedPhase: 'inhale',
      stepElapsedSec: 5.5,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'quiet',
    });
    expect(s.verdict).toBe('aligned');

    // Staying silent past onsetWindow (3.2s on 6s phase) diminishes stars (counter), then breathing recovers
    let missed = createPhaseVerdictState();
    for (let i = 0; i < 30; i++) {
      missed = stepPhaseVerdict(missed, {
        active: true,
        phaseKey: '1-1',
        plannedPhase: 'exhale',
        stepElapsedSec: 0.1 * (i + 1),
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'quiet',
      });
    }
    expect(missed.verdict).toBe('neutral');

    missed = stepPhaseVerdict(missed, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'exhale',
      stepElapsedSec: 3.3,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'quiet',
    });
    expect(missed.verdict).toBe('counter');

    for (let i = 0; i < 3; i++) {
      missed = stepPhaseVerdict(missed, {
        active: true,
        phaseKey: '1-1',
        plannedPhase: 'exhale',
        stepElapsedSec: 3.5 + 0.1 * i,
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'exhaling',
      });
    }
    expect(missed.verdict).toBe('aligned');

    // Ultra-short 0.6s breath (< minBreathSec = 1.08s) stays non-counter before shortCheckSec (4.32s) and flips past it
    let tooShort = createPhaseVerdictState();
    for (let i = 0; i < 6; i++) {
      tooShort = stepPhaseVerdict(tooShort, {
        active: true,
        phaseKey: '1-3',
        plannedPhase: 'inhale',
        stepElapsedSec: 0.5 + 0.1 * i,
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'inhaling',
      });
    }
    expect(tooShort.verdict).toBe('aligned');
    tooShort = stepPhaseVerdict(tooShort, {
      active: true,
      phaseKey: '1-3',
      plannedPhase: 'inhale',
      stepElapsedSec: 4.0,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'quiet',
    });
    expect(tooShort.verdict).toBe('neutral');
    tooShort = stepPhaseVerdict(tooShort, {
      active: true,
      phaseKey: '1-3',
      plannedPhase: 'inhale',
      stepElapsedSec: 4.4,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'quiet',
    });
    expect(tooShort.verdict).toBe('counter');

    // Hold phase still judges majority stillness vs. breathing past 0.35s grace
    let h = createPhaseVerdictState();
    for (let i = 0; i < 3; i++) {
      h = stepPhaseVerdict(h, {
        active: true,
        phaseKey: '1-2',
        plannedPhase: 'hold',
        stepElapsedSec: 0.1 * (i + 1),
        dt: 0.1,
        liveState: 'exhaling',
      });
    }
    expect(h.counterSec).toBe(0);
    for (let i = 0; i < 5; i++) {
      h = stepPhaseVerdict(h, {
        active: true,
        phaseKey: '1-2',
        plannedPhase: 'hold',
        stepElapsedSec: 0.4 + 0.1 * i,
        dt: 0.1,
        liveState: 'quiet',
      });
    }
    expect(h.verdict).toBe('aligned');
    for (let i = 0; i < 8; i++) {
      h = stepPhaseVerdict(h, {
        active: true,
        phaseKey: '1-2',
        plannedPhase: 'hold',
        stepElapsedSec: 0.9 + 0.1 * i,
        dt: 0.1,
        liveState: 'inhaling',
      });
    }
    expect(h.verdict).toBe('counter');

    // Inactive resets state
    expect(
      stepPhaseVerdict(h, {
        active: false,
        phaseKey: '1-2',
        plannedPhase: 'hold',
        stepElapsedSec: 1.7,
        dt: 0.1,
        liveState: 'quiet',
      }),
    ).toEqual(createPhaseVerdictState());
  });
  it('builds progressive Kumbhaka radiance across silent holds and tolerates hangover tails and brief blips', () => {
    let k = createKumbhakaRadianceState();
    expect(k.radiance).toBe(0);

    // Inhale hangover tail within 0.65s grace does not spoil the hold
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 0.55,
      dt: 0.2,
      liveState: 'inhaling',
    });
    expect(k.hadBreathNoise).toBe(false);
    expect(k.holdNoiseSec).toBe(0);

    // Brief 0.2s nostril-pinch blip past grace does not latch hadBreathNoise
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 0.85,
      dt: 0.2,
      liveState: 'exhaling',
    });
    expect(k.hadBreathNoise).toBe(false);
    expect(k.holdNoiseSec).toBeCloseTo(0.2, 5);

    // Holding silently past grace adds subtle +0.06 live shimmer
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 1.5,
      dt: 0.2,
      liveState: 'quiet',
    });
    expect(k.radiance).toBeCloseTo(0.06, 5);

    // Exiting Hold #1 still counts as silent (holdNoiseSec < 0.45)
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(k.stillHoldsCompleted).toBe(1);
    expect(k.radiance).toBeCloseTo(0.2, 5);

    // Finishing 4 more silent holds (5 total) builds radiance smoothly to 1.0
    for (let h = 2; h <= 5; h++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: `${h}-1`,
        plannedPhase: 'hold',
        stepElapsedSec: 2.0,
        dt: 0.2,
        liveState: 'quiet',
      });
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: `${h}-2`,
        plannedPhase: 'exhale',
        stepElapsedSec: 0.2,
        dt: 0.1,
        liveState: 'exhaling',
      });
    }
    expect(k.stillHoldsCompleted).toBe(5);
    expect(k.radiance).toBe(1);

    // Sustained breath noise (>= 0.8s > quiet) during a hold steps down gently by 1 on exit
    for (let i = 0; i < 4; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '6-1',
        plannedPhase: 'hold',
        stepElapsedSec: 0.75 + i * 0.2,
        dt: 0.2,
        liveState: 'exhaling',
      });
    }
    expect(k.hadBreathNoise).toBe(true);
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '6-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(k.stillHoldsCompleted).toBe(4);
    expect(k.radiance).toBeCloseTo(0.8, 5);

    // Inactive resets cleanly
    k = stepKumbhakaRadiance(k, {
      active: false,
      phaseKey: '6-2',
      plannedPhase: 'rest',
      stepElapsedSec: 0,
      liveState: null,
    });
    expect(k).toEqual(createKumbhakaRadianceState());
  });

  it('places deterministic FNV-1a constellation seats outside the central exclusion zone', () => {
    expect(fnv1a32('seat-a')).toBe(fnv1a32('seat-a'));
    expect(fnv1a32('seat-a')).not.toBe(fnv1a32('seat-b'));

    const opts = {
      width: 1000,
      height: 700,
      size: 340,
      wanderBounds: 'viewport' as const,
      kind: 'inhale' as const,
    };
    const s1 = deterministicPranaSeat('prana:1-0:4', opts);
    const s2 = deterministicPranaSeat('prana:1-0:4', opts);
    expect(s1).toEqual(s2);
    expect(s1.twinkleFreq).toBeGreaterThanOrEqual(0.25);
    expect(s1.twinkleFreq).toBeLessThanOrEqual(0.5);

    const exclusionR = Math.min(opts.width, opts.height) * 0.25;
    for (let i = 0; i < 30; i++) {
      const s = deterministicPranaSeat(`prana:test:${i}`, opts);
      expect(s.x).toBeGreaterThanOrEqual(28);
      expect(s.x).toBeLessThanOrEqual(opts.width - 28);
      expect(s.y).toBeGreaterThanOrEqual(28);
      expect(s.y).toBeLessThanOrEqual(opts.height - 28);
      expect(Math.hypot(s.x - opts.width / 2, s.y - opts.height / 2)).toBeGreaterThanOrEqual(
        exclusionR - 1,
      );
    }
  });

  it('emits live breath-channel dust, 760 ms arrival flights, 420 ms dissolves, and freezes when paused', () => {
    // 1. Live breath-channel dust spawns deterministically inside the center breath halo during aligned breath
    //    (with phaseKey set, continuous spray is disabled so only phase completions seat stars)
    let st = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.6,
      phaseKey: '1-0',
      random: () => 0.5,
    });
    expect(st.particles.length).toBe(0);
    expect(st.dust.length).toBeGreaterThan(10);
    expect(st.lastAlignedPhaseKey).toBe('1-0');
    expect(st.lastAlignedKind).toBe('inhale');
    for (const d of st.dust) {
      const dist = Math.hypot(d.x - 400, d.y - 300);
      expect(dist).toBeGreaterThanOrEqual(340 * 0.28 - 0.5);
      expect(dist).toBeLessThanOrEqual(340 * 0.47 + 0.5);
    }

    // 2. Completing an aligned phase into the next active phase triggers exactly 1 OG 760 ms flight & pinned seat
    st = stepSparkles({
      ...st,
      dt: 0.08,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: '1-1',
      random: () => 0.5,
    });
    expect(st.flights.length).toBe(1);
    expect(st.flights[0].durationSec).toBe(SPARKLE_FLIGHT_DURATION_SEC);
    expect(st.particles.length).toBe(1);
    expect(st.particles[0].kind).toBe('inhale');
    expect(st.particles[0].vx).toBe(0);
    expect(st.particles[0].vy).toBe(0);
    expect(st.dust.every((d) => d.dyingAge !== null)).toBe(true);

    // 3. Paused freezes particles, dust, flights, and dissolves with motionFactor 0
    const frozen = stepSparkles({
      ...st,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      intensity: 0.5,
      phaseKey: '1-1',
      paused: true,
      random: () => 0.5,
    });
    expect(frozen.motionFactor).toBe(0);
    expect(frozen.flights[0].elapsedSec).toBe(st.flights[0].elapsedSec);
    expect(frozen.particles.length).toBe(st.particles.length);

    // Flight & dust advance scaled by motionFactor (1.0 during aligned exhale)
    let after = st;
    for (let i = 0; i < 12; i++) {
      after = stepSparkles({
        ...after,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'aligned',
        intensity: 0,
        phaseKey: '1-1',
        random: () => 0.5,
      });
    }
    expect(after.flights.length).toBe(0);
    expect(after.dust.every((d) => d.dyingAge === null)).toBe(true);

    // 4. Expiring counter star emits a 420 ms pixel-fragment dissolve and clears scaled by motionFactor
    const dying = stepSparkles({
      particles: [
        {
          ...st.particles[0],
          age: 1.9,
          life: 1.95,
          nurtured: 0.8,
        },
      ],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'counter',
      intensity: 0,
      random: () => 0.5,
    });
    expect(dying.particles.length).toBe(0);
    expect(dying.dissolves.length).toBe(1);
    expect(dying.dissolves[0].durationSec).toBe(SPARKLE_DISSOLVE_DURATION_SEC);
    expect(dying.dissolves[0].scale).toBe(3);

    // During hold (motionFactor 0.45), dissolve advances 0.045s per 0.1s tick
    const holdTick = stepSparkles({
      ...dying,
      dt: 0.1,
      size: 340,
      active: true,
      plannedPhase: 'hold',
      breathSync: 'aligned',
      intensity: 0,
      random: () => 0.5,
    });
    expect(holdTick.motionFactor).toBeCloseTo(0.45, 5);
    expect(holdTick.dissolves[0].elapsedSec).toBeCloseTo(0.045, 5);

    let cleared = dying;
    for (let i = 0; i < 6; i++) {
      cleared = stepSparkles({
        ...cleared,
        dt: 0.1,
        size: 340,
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'aligned',
        intensity: 0,
        random: () => 0.5,
      });
    }
    expect(cleared.dissolves.length).toBe(0);
  });

  it('keeps rest and finish strictly quiet (zero flights, dust fades, leftover stars dissolve) and pins seated stars', () => {
    // Seed an active aligned exhale phase with dust and an existing star
    const aligned = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      intensity: 0.6,
      phaseKey: 'pose-1-exhale',
      random: () => 0.5,
    });
    expect(aligned.lastAlignedKind).toBe('exhale');

    // Entering hold seats an 'exhale' star (uses finished phase's kind, not next plannedPhase)
    const intoHold = stepSparkles({
      ...aligned,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'hold',
      breathSync: 'aligned',
      intensity: 0,
      phaseKey: 'pose-1-hold',
    });
    expect(intoHold.flights.length).toBe(1);
    expect(intoHold.particles.length).toBe(1);
    expect(intoHold.particles[0].kind).toBe('exhale');
    const pinX = intoHold.particles[0].x;
    const pinY = intoHold.particles[0].y;

    // Entering rest launches ZERO new flights, seats ZERO new stars, marks dust dying, and preserves pinned coords
    const intoRest = stepSparkles({
      ...intoHold,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'rest',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: 'pose-1-rest',
    });
    expect(intoRest.motionFactor).toBe(0.5);
    expect(intoRest.flights.length).toBe(1); // only the prior flight slowed by 0.5x
    expect(intoRest.flights[0].elapsedSec).toBeCloseTo(0.05, 5);
    expect(intoRest.particles.length).toBe(1);
    expect(intoRest.particles[0].x).toBe(pinX);
    expect(intoRest.particles[0].y).toBe(pinY);
    expect(intoRest.dust.every((d) => d.dyingAge !== null)).toBe(true);

    // Nadi finish (active: false, plannedPhase: 'rest', paused: false) clears leftover stars and dissolves them cleanly
    let finish = intoRest;
    for (let i = 0; i < 40; i++) {
      finish = stepSparkles({
        ...finish,
        dt: 0.1,
        size: 340,
        width: 1280,
        height: 800,
        wanderBounds: 'viewport',
        active: false,
        plannedPhase: 'rest',
        breathSync: 'neutral',
        intensity: 0,
        phaseKey: 'pose-1-rest',
        paused: false,
      });
    }
    expect(finish.particles.length).toBe(0);
    expect(finish.dust.length).toBe(0);
    expect(finish.flights.length).toBe(0);
    expect(finish.dissolves.length).toBe(0);

    // Dust placement is FNV-deterministic (identical across two runs with wildly different Math.random)
    const dA = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 380,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.5,
      phaseKey: 'det-1',
      random: () => 0.1,
    });
    const dB = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 380,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.5,
      phaseKey: 'det-1',
      random: () => 0.9,
    });
    expect(dA.dust).toEqual(dB.dust);
  });
});

describe('BreathSparkles', () => {
  it('renders a non-interactive canvas overlay and supports fullscreen, iridescence, and solarize', () => {
    const html = renderToStaticMarkup(
      <BreathSparkles active plannedPhase="inhale" breathSync="aligned" size={320} />,
    );
    expect(html).toContain('breath-sparkles');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('breath-sparkles--fullscreen');

    const fs = renderToStaticMarkup(
      <BreathSparkles
        active
        fullscreen
        iridescence={0.8}
        solarize={0.8}
        plannedPhase="inhale"
        breathSync="aligned"
        size={320}
      />,
    );
    expect(fs).toContain('breath-sparkles--fullscreen');
  });
});
