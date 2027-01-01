import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BreathSparkles } from './BreathSparkles';
import {
  MAX_FRACTAL_CIRCLES,
  MAX_FRACTAL_DUST,
  MAX_FRACTAL_SEGMENTS,
  MAX_HOPF_FIBERS,
  SPARKLE_BLOOM_AGE,
  SPARKLE_BROWNIAN_LEASH_PX,
  SPARKLE_COUNTER_DECAY_RATE,
  SPARKLE_COUNTER_LIFE_SHRINK,
  SPARKLE_DISSOLVE_DURATION_SEC,
  SPARKLE_FLIGHT_DURATION_SEC,
  SPARKLE_MAX_LIFE,
  SPARKLE_MAX_PARTICLES,
  SPARKLE_MIN_LIFE,
  SPARKLE_PALETTE_SIZE,
  buildKumbhakaFractal,
  computeTrailStrength,
  euclideanMstEdges,
  fractalBackboneRgb,
  fractalBranchRgb,
  fractalInversionAmount,
  createBreathWarmthState,
  createKumbhakaRadianceState,
  createPhaseVerdictState,
  createPoseSolarizeState,
  deterministicPranaSeat,
  evalHopfStarTwinkle,
  evalPursuitSpiralSegments,
  fnv1a32,
  hopfAngularVelocity,
  hopfFiberPoint,
  hopfProjectToS2,
  projectHopfFiberRing,
  screenToHopfBase,
  stepBreathWarmth,
  stepHoldCharge,
  stepKumbhakaRadiance,
  stepPhaseVerdict,
  stepPoseSolarize,
  stepSparkles,
} from './sparklesEngine';

function completePhase(
  state: ReturnType<typeof stepSparkles>,
  opts: {
    phaseKey: string;
    plannedPhase: 'inhale' | 'exhale' | 'hold' | 'pulse';
    nextPhaseKey: string;
    nextPlannedPhase: 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest';
    nextActive?: boolean;
    intensity?: number;
    warmth?: number;
    width?: number;
    height?: number;
    wanderBounds?: 'ring' | 'viewport';
  },
) {
  const aligned = stepSparkles({
    ...state,
    dt: 0.1,
    size: 340,
    width: opts.width ?? 800,
    height: opts.height ?? 600,
    wanderBounds: opts.wanderBounds ?? 'viewport',
    active: true,
    plannedPhase: opts.plannedPhase,
    breathSync: 'aligned',
    intensity: opts.intensity ?? 0.6,
    warmth: opts.warmth,
    phaseKey: opts.phaseKey,
    random: () => 0.5,
  });
  return stepSparkles({
    ...aligned,
    dt: 0.1,
    size: 340,
    width: opts.width ?? 800,
    height: opts.height ?? 600,
    wanderBounds: opts.wanderBounds ?? 'viewport',
    active: opts.nextActive ?? true,
    plannedPhase: opts.nextPlannedPhase,
    breathSync: 'neutral',
    intensity: 0,
    warmth: opts.warmth,
    phaseKey: opts.nextPhaseKey,
    random: () => 0.5,
  });
}

function emptyStep() {
  return stepSparkles({
    particles: [],
    spawnCarry: 0,
    dt: 0,
    size: 340,
    width: 800,
    height: 600,
    wanderBounds: 'viewport',
    active: false,
    plannedPhase: 'rest',
    breathSync: 'neutral',
    intensity: 0,
    random: () => 0.5,
  });
}

function seedSeated(count: number, plannedPhase: 'inhale' | 'exhale' = 'exhale', warmth = 0) {
  let state = emptyStep();
  for (let i = 0; i < count; i++) {
    state = completePhase(state, {
      phaseKey: `seed-${i}`,
      plannedPhase,
      nextPhaseKey: `seed-${i + 1}`,
      nextPlannedPhase: plannedPhase,
      warmth,
    });
  }
  return state;
}

describe('sparklesEngine', () => {
  it('seats one pinned star per completed aligned phase on the production phaseKey path', () => {
    const out = completePhase(emptyStep(), {
      phaseKey: '1-0',
      plannedPhase: 'exhale',
      nextPhaseKey: '1-1',
      nextPlannedPhase: 'inhale',
    });
    expect(out.particles.length).toBe(1);
    expect(out.particles[0].kind).toBe('exhale');
    expect(out.particles[0].vx).toBe(0);
    expect(out.particles[0].vy).toBe(0);
    expect(out.flights.length).toBe(1);
    expect(out.flights[0].durationSec).toBe(SPARKLE_FLIGHT_DURATION_SEC);
  });

  it('lengthens living particle lifetime during aligned breathing and holds gently during neutral turnarounds', () => {
    const initial = seedSeated(1, 'inhale', 0.4);
    expect(initial.particles.length).toBe(1);
    const startLife = initial.particles[0].life;

    const alignedStep = stepSparkles({
      ...initial,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.6,
      warmth: 0.4,
      phaseKey: '1-0',
      random: () => 0.5,
    });
    expect(alignedStep.particles[0].life).toBeGreaterThan(startLife);

    // Sustained aligned breathing caps lifetime at SPARKLE_MAX_LIFE
    let longLived = alignedStep;
    for (let i = 0; i < 180; i++) {
      longLived = stepSparkles({
        ...longLived,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'aligned',
        intensity: 1,
        warmth: 1,
        phaseKey: '1-0',
        random: () => 0.5,
      });
    }
    expect(longLived.particles[0].life).toBe(SPARKLE_MAX_LIFE);

    // Neutral turnaround preserves life & persists indefinitely across 12+ seconds
    let neutralState = { ...longLived, particles: [longLived.particles[0]] };
    for (let i = 0; i < 120; i++) {
      neutralState = stepSparkles({
        ...neutralState,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'neutral',
        intensity: 0.6,
        warmth: 0.4,
        phaseKey: '1-0',
        random: () => 0.5,
      });
    }
    expect(neutralState.particles.length).toBe(1);
    expect(neutralState.particles[0].life).toBe(SPARKLE_MAX_LIFE);
    expect(neutralState.particles[0].age).toBe(SPARKLE_BLOOM_AGE);

    // Brief counter damage ages the star, and returning to aligned heals it back toward bloom
    const damaged = stepSparkles({
      ...neutralState,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'counter',
      intensity: 0.6,
      warmth: 0.4,
      phaseKey: '1-0',
      random: () => 0.5,
    });
    expect(damaged.particles[0].age).toBeGreaterThan(SPARKLE_BLOOM_AGE);
    const healed = stepSparkles({
      ...damaged,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      intensity: 0.6,
      warmth: 0.4,
      phaseKey: '1-0',
      random: () => 0.5,
    });
    expect(healed.particles[0].age).toBeLessThan(damaged.particles[0].age);
    expect(healed.particles[0].age).toBeGreaterThanOrEqual(SPARKLE_BLOOM_AGE);
  });

  it('shortens particle lifetime and ages faster when counter-breathing, without wiping on a single tick', () => {
    const initial = seedSeated(2, 'inhale');
    const bloomed = stepSparkles({
      ...initial,
      particles: initial.particles.map((p) => ({ ...p, age: Math.max(p.age, SPARKLE_BLOOM_AGE) })),
      dt: 0,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'neutral',
      intensity: 0.8,
      phaseKey: 'seed-2',
      random: () => 0.5,
    });
    const baseAge = bloomed.particles[0].age;
    const baseLife = bloomed.particles[0].life;

    const neutralStep = stepSparkles({
      ...bloomed,
      dt: 0.08,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'neutral',
      intensity: 0.8,
      phaseKey: 'seed-2',
      random: () => 0.5,
    });

    const counterStep = stepSparkles({
      ...bloomed,
      dt: 0.08,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'counter',
      intensity: 0.8,
      phaseKey: 'seed-2',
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
    let nurtured = { ...bloomed, particles: [{ ...bloomed.particles[0], life: 6.0, age: SPARKLE_BLOOM_AGE }] };
    for (let i = 0; i < 15; i++) {
      nurtured = stepSparkles({
        ...nurtured,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'counter',
        intensity: 0.5,
        phaseKey: 'seed-2',
        random: () => 0.5,
      });
    }
    expect(nurtured.particles.length).toBe(1);

    // Sustained counter breathing extinguishes seated stars cleanly
    let state = counterStep;
    for (let i = 0; i < 60; i++) {
      state = stepSparkles({
        ...state,
        dt: 0.08,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'counter',
        intensity: 0.8,
        phaseKey: 'seed-2',
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBe(0);
  });

  it('builds longer initial lifetimes and stores clamped warmth on phase-completion stars', () => {
    const cool = completePhase(emptyStep(), {
      phaseKey: 'p-0',
      plannedPhase: 'inhale',
      nextPhaseKey: 'p-1',
      nextPlannedPhase: 'exhale',
      warmth: 0,
    });
    const warm = completePhase(emptyStep(), {
      phaseKey: 'p-0',
      plannedPhase: 'inhale',
      nextPhaseKey: 'p-1',
      nextPlannedPhase: 'exhale',
      warmth: 0.7,
    });
    expect(warm.particles[0].life).toBeGreaterThan(cool.particles[0].life);
    expect(warm.particles[0].warmth).toBeCloseTo(0.7, 5);
  });

  it('keeps sparkles alive, pinned in place, and gives holds their own blessed kind mark', () => {
    const initial = seedSeated(2, 'inhale');
    const startX = initial.particles[0].x;
    const startY = initial.particles[0].y;

    // 4 seconds of holding still keeps stars alive, pinned, and marks lastAlignedKind as 'hold'
    let state = initial;
    for (let i = 0; i < 40; i++) {
      state = stepSparkles({
        ...state,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        intensity: 0,
        phaseKey: 'hold-1',
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBe(2);
    expect(state.particles[0].vx).toBe(0);
    expect(state.particles[0].vy).toBe(0);
    expect(state.particles[0].x).toBe(startX);
    expect(state.particles[0].y).toBe(startY);
    expect(state.lastAlignedKind).toBe('hold');

    // Completing the aligned hold seats a 'hold' star (never rewritten to 'inhale') with kumbhakaBlessed = true
    const afterHold = stepSparkles({
      ...state,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: 'exhale-1',
      random: () => 0.5,
    });
    expect(afterHold.particles.length).toBe(3);
    const holdStar = afterHold.particles[afterHold.particles.length - 1];
    expect(holdStar.kind).toBe('hold');
    expect(holdStar.kumbhakaBlessed).toBe(true);
    expect(afterHold.flights[afterHold.flights.length - 1].kumbhaka).toBe(true);
  });

  it('seats exactly one pulse star when an aligned Kapalbhati pulse train completes', () => {
    let state = emptyStep();
    // Multiple beats sharing the same grouped pulse phaseKey produce dust, 0 mid-train stars
    for (let i = 0; i < 10; i++) {
      state = stepSparkles({
        ...state,
        dt: 0.1,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'pulse',
        breathSync: 'aligned',
        intensity: 0.5,
        phaseKey: '0-0-pulse',
        random: () => 0.5,
      });
    }
    expect(state.particles.length).toBe(0);
    expect(state.dust.length).toBeGreaterThan(10);
    expect(state.lastAlignedKind).toBe('pulse');

    // Transitioning out seats 1 'pulse' star and launches 1 flight
    const done = stepSparkles({
      ...state,
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'rest',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: '0-1-rest',
      random: () => 0.5,
    });
    expect(done.particles.length).toBe(1);
    expect(done.particles[0].kind).toBe('pulse');
    expect(done.flights.length).toBe(1);
  });

  it('extinguishes sparkles during a hold under sustained counter breathing', () => {
    const initial = seedSeated(2, 'inhale');
    let state = initial;
    for (let i = 0; i < 60; i++) {
      state = stepSparkles({
        ...state,
        dt: 0.08,
        size: 340,
        width: 800,
        height: 600,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'hold',
        breathSync: 'counter',
        intensity: 0.8,
        phaseKey: 'hold-c',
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

  it('delays pose solarization through the first 8 aligned phases, ramps to 1 at phase 22, eases on counter, and resets when inactive', () => {
    let s = createPoseSolarizeState();
    expect(s.radiance).toBe(0);

    // Phases 1–8 (4 breaths) remain dark so stars can accumulate
    for (let i = 1; i <= 8; i++) {
      s = stepPoseSolarize(s, { active: true, phaseKey: `p${i}`, breathSync: 'aligned' });
      expect(s.radiance).toBe(0);
    }

    // Phase 10 ramps gently
    s = stepPoseSolarize(s, { active: true, phaseKey: 'p9', breathSync: 'aligned' });
    expect(s.radiance).toBeCloseTo(1 / 14, 5);
    s = stepPoseSolarize(s, { active: true, phaseKey: 'p10', breathSync: 'aligned' });
    expect(s.radiance).toBeCloseTo(2 / 14, 5);

    // Phase 16 crosses 0.56 (bright pearl polarity flip)
    for (let i = 11; i <= 16; i++) {
      s = stepPoseSolarize(s, { active: true, phaseKey: `p${i}`, breathSync: 'aligned' });
    }
    expect(s.radiance).toBeCloseTo(8 / 14, 5);
    expect(s.radiance).toBeGreaterThanOrEqual(0.56);

    // Phase 22 reaches 1.0
    for (let i = 17; i <= 22; i++) {
      s = stepPoseSolarize(s, { active: true, phaseKey: `p${i}`, breathSync: 'aligned' });
    }
    expect(s.radiance).toBe(1);

    // Counter eases down and recovers when the phase re-aligns
    const beforeCounter = s.radiance;
    s = stepPoseSolarize(s, { active: true, phaseKey: 'p23', breathSync: 'counter' });
    expect(s.radiance).toBeLessThan(beforeCounter);
    expect(s.radiance).toBeGreaterThan(0);
    s = stepPoseSolarize(s, { active: true, phaseKey: 'p23', breathSync: 'aligned' });
    expect(s.radiance).toBe(1);

    // Sustained counter phases drain back to 0
    for (let i = 24; i <= 38; i++) {
      s = stepPoseSolarize(s, { active: true, phaseKey: `p${i}`, breathSync: 'counter' });
    }
    expect(s.radiance).toBe(0);

    // Inactive resets completely
    for (let i = 1; i <= 10; i++) {
      s = stepPoseSolarize(s, { active: true, phaseKey: `r${i}`, breathSync: 'aligned' });
    }
    expect(s.radiance).toBeGreaterThan(0);
    s = stepPoseSolarize(s, { active: false, phaseKey: 'r10', breathSync: 'neutral' });
    expect(s).toEqual(createPoseSolarizeState());

    let held = createPoseSolarizeState();
    for (let i = 1; i <= 16; i++) {
      held = stepPoseSolarize(held, { active: true, phaseKey: `h${i}`, breathSync: 'aligned' });
    }
    const kept = stepPoseSolarize(held, {
      active: false,
      phaseKey: 'h16',
      breathSync: 'neutral',
      persist: true,
    });
    expect(kept.radiance).toBe(held.radiance);
    expect(kept.alignedPhases).toBe(held.alignedPhases);
  });

  it('spawns multi-colored deterministic viewport stars that nurture up and dim under counter (plus legacy spray fallback)', () => {
    let state = emptyStep();
    for (let i = 0; i < 12; i++) {
      state = completePhase(state, {
        phaseKey: `multi-${i}`,
        plannedPhase: i < 6 ? 'inhale' : 'exhale',
        nextPhaseKey: `multi-${i + 1}`,
        nextPlannedPhase: i < 5 ? 'inhale' : 'exhale',
        warmth: 0.8,
      });
    }
    expect(state.particles.length).toBe(12);
    const colors = new Set(state.particles.map((p) => p.colorIdx));
    expect(colors.size).toBeGreaterThan(1);
    expect(state.particles.every((p) => p.colorIdx >= 0 && p.colorIdx < SPARKLE_PALETTE_SIZE)).toBe(true);
    expect(state.particles.every((p) => p.radius < 2.6)).toBe(true);
    expect(state.particles[0].nurtured).toBeGreaterThan(0.2);
    expect(state.particles.every((p) => p.x >= -20 && p.x <= 820 && p.y >= -20 && p.y <= 620)).toBe(true);

    // Counter breathing dims nurtured progress
    const beforeNurture = state.particles[0].nurtured;
    const afterCounter = stepSparkles({
      ...state,
      particles: [state.particles[0]],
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
      phaseKey: 'multi-12',
      random: () => 0.5,
    });
    expect(afterCounter.particles[0].nurtured).toBeLessThan(beforeNurture);

    // Compact legacy fallback check (when phaseKey is omitted)
    let legacy = { particles: [] as ReturnType<typeof stepSparkles>['particles'], spawnCarry: 0 };
    for (let i = 0; i < 10; i++) {
      legacy = stepSparkles({
        ...legacy,
        dt: 0.1,
        size: 300,
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'aligned',
        intensity: 0.6,
        warmth: 0.2,
        random: () => 0.5,
      });
    }
    expect(legacy.particles.length).toBeGreaterThan(0);
    expect(legacy.particles.length).toBeLessThanOrEqual(SPARKLE_MAX_PARTICLES);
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
  it('earns Kumbhaka radiance only from quiet time, scales to hold duration (1.2s–8s), and builds across 4 holds', () => {
    let k = createKumbhakaRadianceState();
    expect(k.radiance).toBe(0);

    // No premature flash while mic is still reporting breath past grace (holdQuietSec === 0)
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 0.9,
      stepDurationSec: 4,
      dt: 0.2,
      liveState: 'inhaling',
    });
    expect(k.holdNoiseSec).toBe(0);
    expect(k.holdQuietSec).toBe(0);
    expect(k.radiance).toBe(0);

    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 1.2,
      stepDurationSec: 4,
      dt: 0.2,
      liveState: 'exhaling',
    });
    expect(k.radiance).toBe(0); // Still no flash before stillness is heard

    // Smooth shimmer ramps in as quiet accumulates (realistic dt <= 0.25 ticks)
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-1',
      plannedPhase: 'hold',
      stepElapsedSec: 1.45,
      stepDurationSec: 4,
      dt: 0.25,
      liveState: 'quiet',
    });
    expect(k.radiance).toBeGreaterThan(0);
    expect(k.radiance).toBeLessThan(0.1);

    // More quiet finishes Hold #1 cleanly (holdQuietSec = 1.0s >= 0.6s && >= holdNoiseSec)
    for (let i = 0; i < 3; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '1-1',
        plannedPhase: 'hold',
        stepElapsedSec: 1.7 + i * 0.25,
        stepDurationSec: 4,
        dt: 0.25,
        liveState: 'quiet',
      });
    }
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(k.stillHoldsCompleted).toBe(1);
    expect(k.radiance).toBeCloseTo(0.25, 5);

    // Finishing 3 more silent holds (4 total) builds radiance smoothly to 1.0
    for (let h = 2; h <= 4; h++) {
      for (let t = 0; t < 4; t++) {
        k = stepKumbhakaRadiance(k, {
          active: true,
          phaseKey: `${h}-1`,
          plannedPhase: 'hold',
          stepElapsedSec: 1.2 + t * 0.25,
          stepDurationSec: 4,
          dt: 0.25,
          liveState: 'quiet',
        });
      }
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: `${h}-2`,
        plannedPhase: 'exhale',
        stepElapsedSec: 0.2,
        stepDurationSec: 6,
        dt: 0.1,
        liveState: 'exhaling',
      });
    }
    expect(k.stillHoldsCompleted).toBe(4);
    expect(k.radiance).toBe(1);

    // Sustained noise steps down by 1 on exit
    for (let i = 0; i < 6; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '5-1',
        plannedPhase: 'hold',
        stepElapsedSec: 1.1 + i * 0.2,
        stepDurationSec: 4,
        dt: 0.2,
        liveState: 'exhaling',
      });
    }
    expect(k.hadBreathNoise).toBe(true);
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '5-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 6,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(k.stillHoldsCompleted).toBe(3);
    expect(k.radiance).toBeCloseTo(0.75, 5);

    // Short 1.2s heart-paced hold both counts when quiet and steps down when noisy
    let s = createKumbhakaRadianceState();
    for (let i = 0; i < 3; i++) {
      s = stepKumbhakaRadiance(s, {
        active: true,
        phaseKey: 'h1',
        plannedPhase: 'hold',
        stepElapsedSec: 0.4 + i * 0.25,
        stepDurationSec: 1.2,
        dt: 0.25,
        liveState: 'quiet',
      });
    }
    s = stepKumbhakaRadiance(s, {
      active: true,
      phaseKey: 'ex1',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 4,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(s.stillHoldsCompleted).toBe(1);

    for (let i = 0; i < 3; i++) {
      s = stepKumbhakaRadiance(s, {
        active: true,
        phaseKey: 'h2',
        plannedPhase: 'hold',
        stepElapsedSec: 0.4 + i * 0.25,
        stepDurationSec: 1.2,
        dt: 0.25,
        liveState: 'inhaling',
      });
    }
    s = stepKumbhakaRadiance(s, {
      active: true,
      phaseKey: 'ex2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 4,
      dt: 0.1,
      liveState: 'exhaling',
    });
    expect(s.stillHoldsCompleted).toBe(0);

    // Mic off stays strictly off (0)
    k = stepKumbhakaRadiance(k, {
      active: false,
      phaseKey: '6-2',
      plannedPhase: 'rest',
      stepElapsedSec: 0,
      liveState: null,
    });
    expect(k).toEqual(createKumbhakaRadianceState());
  });

  it('qualifies Kumbhaka holds during steady background noise (vibration plate) by comparing against active breath level', () => {
    let k = createKumbhakaRadianceState();

    // Establish active breathing baseline at -26 dB / SNR 14 dB
    for (let i = 0; i < 6; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '1-0',
        plannedPhase: 'inhale',
        stepElapsedSec: 0.5 + i * 0.25,
        stepDurationSec: 4,
        dt: 0.25,
        liveState: 'inhaling',
        levelDb: -26,
        snrDb: 14,
      });
    }
    expect(k.recentBreathLevelDb).toBeCloseTo(-26, 1);

    // Hold with vibration plate keeping liveState='inhaling' at -33 dB / SNR 6 dB (absence of breath)
    for (let i = 0; i < 6; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '1-1',
        plannedPhase: 'hold',
        stepElapsedSec: 1.1 + i * 0.25,
        stepDurationSec: 4,
        dt: 0.25,
        liveState: 'inhaling',
        levelDb: -33,
        snrDb: 6,
      });
    }
    expect(k.hadBreathNoise).toBe(false);
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '1-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 4,
      dt: 0.1,
      liveState: 'exhaling',
      levelDb: -26,
      snrDb: 14,
    });
    expect(k.stillHoldsCompleted).toBe(1);
    expect(k.radiance).toBeCloseTo(0.25, 5);

    // Actual breathing during the next hold (-26 dB / SNR 14 dB) still disqualifies and steps down
    for (let i = 0; i < 6; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: '2-1',
        plannedPhase: 'hold',
        stepElapsedSec: 1.1 + i * 0.25,
        stepDurationSec: 4,
        dt: 0.25,
        liveState: 'inhaling',
        levelDb: -26,
        snrDb: 14,
      });
    }
    k = stepKumbhakaRadiance(k, {
      active: true,
      phaseKey: '2-2',
      plannedPhase: 'exhale',
      stepElapsedSec: 0.1,
      stepDurationSec: 4,
      dt: 0.1,
      liveState: 'exhaling',
      levelDb: -26,
      snrDb: 14,
    });
    expect(k.stillHoldsCompleted).toBe(0);
    expect(k.radiance).toBe(0);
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

    // During hold (motionFactor 0.45), dissolve still advances on the unified wall clock (0.1s per 0.1s tick)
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
    expect(holdTick.dissolves[0].elapsedSec).toBeCloseTo(0.1, 5);

    // 420 ms dissolve clears in 0.5 s wall time even during hold (motionFactor 0.45)
    let cleared = holdTick;
    for (let i = 0; i < 4; i++) {
      cleared = stepSparkles({
        ...cleared,
        dt: 0.1,
        size: 340,
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        intensity: 0,
        random: () => 0.5,
      });
    }
    expect(cleared.dissolves.length).toBe(0);
  });

  it('seats the final aligned phase before rest/finish, then keeps rest strictly quiet on one wall clock', () => {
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

    // Entering hold seats an 'exhale' star and records the hold with its own kind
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
    expect(intoHold.lastAlignedKind).toBe('hold');
    const pinX = intoHold.particles[0].x;
    const pinY = intoHold.particles[0].y;

    // Entering rest seats the just-finished 'hold' star before going quiet, and clears lastAlignedPhaseKey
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
    expect(intoRest.flights.length).toBe(2); // prior exhale flight (at 0.1s wall time) + final hold flight (at 0s)
    expect(intoRest.flights[0].elapsedSec).toBeCloseTo(0.1, 5);
    expect(intoRest.particles.length).toBe(2);
    expect(intoRest.particles[0].x).toBe(pinX);
    expect(intoRest.particles[0].y).toBe(pinY);
    expect(intoRest.particles[1].kind).toBe('hold');
    expect(intoRest.particles[1].kumbhakaBlessed).toBe(true);
    expect(intoRest.lastAlignedPhaseKey).toBe('');
    expect(intoRest.dust.every((d) => d.dyingAge !== null)).toBe(true);

    // Subsequent rest ticks launch ZERO new flights and finish all flights in 0.8s wall time and dust in 1.0s
    let restTick = intoRest;
    for (let i = 0; i < 8; i++) {
      restTick = stepSparkles({
        ...restTick,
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
    }
    expect(restTick.flights.length).toBe(0);
    expect(restTick.dust.length).toBeGreaterThan(0);
    for (let i = 0; i < 2; i++) {
      restTick = stepSparkles({
        ...restTick,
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
    }
    expect(restTick.dust.length).toBe(0);

    // Nadi finish (active: false, plannedPhase: 'rest', paused: false) clears leftover stars and dissolves them cleanly
    let finish = restTick;
    for (let i = 0; i < 30; i++) {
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

    const seeded = stepSparkles({
      particles: [
        {
          x: 120,
          y: 180,
          vx: 0,
          vy: 0,
          age: 1,
          life: 12,
          radius: 2,
          twinklePhase: 0.2,
          twinkleSpeed: 1,
          twinkleDepth: 0.4,
          wanderAngle: 0,
          wanderRate: 0.2,
          colorIdx: 1,
          nurtured: 0.5,
          kind: 'inhale',
          warmth: 0.3,
          seatX: 120,
          seatY: 180,
          seatKey: 'keep-star',
        },
      ],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: false,
      plannedPhase: 'rest',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: 'pose-2-rest',
      persistHold: true,
    });
    expect(seeded.particles).toHaveLength(1);
    expect(seeded.particles[0].seatKey).toBe('keep-star');

    // Final aligned phase on direct finish (active: false) also gets its flight & star before clearing
    const activeBeforeFinish = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.5,
      phaseKey: 'final-inhale',
      random: () => 0.5,
    });
    const finishBoundary = stepSparkles({
      ...activeBeforeFinish,
      dt: 0.1,
      size: 340,
      width: 1280,
      height: 800,
      wanderBounds: 'viewport',
      active: false,
      plannedPhase: 'rest',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: 'done',
      paused: false,
    });
    expect(finishBoundary.flights.length).toBe(1);
    expect(finishBoundary.particles.length).toBe(1);
    expect(finishBoundary.particles[0].kind).toBe('inhale');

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

  it('emits a dissolve for every star expiring on the same tick with no 16-star cap', () => {
    const seeded = seedSeated(24, 'inhale');
    expect(seeded.particles.length).toBe(24);
    const expiring = stepSparkles({
      ...seeded,
      particles: seeded.particles.map((p) => ({ ...p, age: 1.9, life: 1.95 })),
      dt: 0.1,
      size: 340,
      width: 800,
      height: 600,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'rest',
      breathSync: 'neutral',
      intensity: 0,
      phaseKey: 'rest-all',
      random: () => 0.5,
    });
    expect(expiring.particles.length).toBe(0);
    expect(expiring.dissolves.length).toBe(24);
  });

  it('applies tethered Brownian motion during aligned breathing, damps during hold, and freezes when paused', () => {
    const seeded = seedSeated(1, 'inhale', 0.6);
    const seatX = seeded.particles[0].seatX ?? seeded.particles[0].x;
    const seatY = seeded.particles[0].seatY ?? seeded.particles[0].y;
    const width = 800;
    const height = 600;
    const exclusionR = Math.min(width, height) * 0.23;

    // Deterministic alternating RNG sequence to drive non-zero Brownian kicks
    let rngIdx = 0;
    const seq = [0.95, 0.12, 0.88, 0.05, 0.92, 0.78, 0.08, 0.84, 0.18, 0.96];
    const rand = () => seq[rngIdx++ % seq.length];

    let st = seeded;
    let moved = false;
    for (let i = 0; i < 30; i++) {
      st = stepSparkles({
        ...st,
        dt: 0.08,
        size: 340,
        width,
        height,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'aligned',
        intensity: 0.8,
        warmth: 0.6,
        phaseKey: 'brownian-1',
        random: rand,
      });
      const p = st.particles[0];
      expect(p.seatX).toBe(seatX);
      expect(p.seatY).toBe(seatY);
      const leashDist = Math.hypot(p.x - seatX, p.y - seatY);
      expect(leashDist).toBeLessThanOrEqual(SPARKLE_BROWNIAN_LEASH_PX + 0.01);
      expect(Math.hypot(p.x - width / 2, p.y - height / 2)).toBeGreaterThanOrEqual(exclusionR - 0.5);
      if (leashDist > 0.2 && (p.vx !== 0 || p.vy !== 0)) moved = true;
    }
    expect(moved).toBe(true);

    // Pause freezes both position and velocity completely
    const beforePause = st.particles[0];
    const frozen = stepSparkles({
      ...st,
      dt: 0.1,
      size: 340,
      width,
      height,
      wanderBounds: 'viewport',
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.8,
      warmth: 0.6,
      phaseKey: 'brownian-1',
      paused: true,
      random: rand,
    });
    expect(frozen.particles[0].x).toBe(beforePause.x);
    expect(frozen.particles[0].y).toBe(beforePause.y);
    expect(frozen.particles[0].vx).toBe(beforePause.vx);
    expect(frozen.particles[0].vy).toBe(beforePause.vy);

    // Hold stops Brownian agitation and damps velocity cleanly toward 0
    const startSpeed = Math.hypot(st.particles[0].vx, st.particles[0].vy);
    expect(startSpeed).toBeGreaterThan(0);
    let held = st;
    for (let i = 0; i < 20; i++) {
      held = stepSparkles({
        ...held,
        dt: 0.1,
        size: 340,
        width,
        height,
        wanderBounds: 'viewport',
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        intensity: 0,
        phaseKey: 'brownian-hold',
        random: rand,
      });
    }
    const endSpeed = Math.hypot(held.particles[0].vx, held.particles[0].vy);
    expect(endSpeed).toBeLessThan(startSpeed);
    expect(endSpeed).toBe(0);
  });

  it('steps holdCharge without ceiling on confirmed holds, freezes on pause, holds on neutral, collapses on counter, and relaxes on exhale/inactive', () => {
    let c = 0;
    for (let i = 0; i < 50; i++) {
      c = stepHoldCharge(c, {
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        dt: 0.1,
      });
    }
    expect(c).toBeGreaterThan(2);

    // Pause freezes charge exactly
    const frozen = stepHoldCharge(c, {
      active: true,
      paused: true,
      plannedPhase: 'hold',
      breathSync: 'aligned',
      dt: 0.1,
    });
    expect(frozen).toBe(c);

    // Neutral hold keeps current expansion steady without dropping
    const neutral = stepHoldCharge(c, {
      active: true,
      plannedPhase: 'hold',
      breathSync: 'neutral',
      dt: 0.1,
    });
    expect(neutral).toBe(c);

    // Prolonged aligned hold keeps climbing with no ceiling (12s total > 5.0)
    for (let i = 0; i < 70; i++) {
      c = stepHoldCharge(c, {
        active: true,
        plannedPhase: 'hold',
        breathSync: 'aligned',
        dt: 0.1,
      });
    }
    expect(c).toBeGreaterThan(5);

    // Counter collapses faster than exhale relaxation
    const afterCounter = stepHoldCharge(c, {
      active: true,
      plannedPhase: 'hold',
      breathSync: 'counter',
      dt: 0.1,
    });
    const afterExhale = stepHoldCharge(c, {
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      dt: 0.1,
    });
    expect(afterCounter).toBeLessThan(afterExhale);

    // Even from a large charge (> 5), exhale and inactive relax cleanly back to 0
    let relax = c;
    for (let i = 0; i < 20; i++) {
      relax = stepHoldCharge(relax, {
        active: true,
        plannedPhase: 'exhale',
        breathSync: 'aligned',
        dt: 0.1,
      });
    }
    expect(relax).toBe(0);

    let inactive = 6.0;
    for (let i = 0; i < 20; i++) {
      inactive = stepHoldCharge(inactive, {
        active: false,
        plannedPhase: 'rest',
        breathSync: 'neutral',
        dt: 0.1,
      });
    }
    expect(inactive).toBe(0);
  });

  it('lifts stars onto S³ → S² via Hopf fibration with ψ-invariant projection and coherent spiral twinkle', () => {
    // Center maps to north pole θ = 0; radius R = 0.36 * minDim maps to equator θ = π/2
    const center = screenToHopfBase(200, 400, 400, 800);
    expect(center.theta).toBeCloseTo(0, 6);
    const R = 400 * 0.36;
    const eq = screenToHopfBase(200 + R, 400, 400, 800);
    expect(eq.theta).toBeCloseTo(Math.PI * 0.5, 6);
    expect(eq.phi).toBeCloseTo(0, 6);

    // Every fiber point lies on unit S³ and projects to the same point on S² for all ψ
    const baseProj = hopfProjectToS2(hopfFiberPoint(1.1, 0.7, 0));
    for (const psi of [0, 0.6, 1.9, 3.14, 5.2]) {
      const p = hopfFiberPoint(1.1, 0.7, psi);
      const normSq = p.x1 * p.x1 + p.x2 * p.x2 + p.x3 * p.x3 + p.x4 * p.x4;
      expect(normSq).toBeCloseTo(1, 6);
      const proj = hopfProjectToS2(p);
      expect(proj.sx).toBeCloseTo(baseProj.sx, 6);
      expect(proj.sy).toBeCloseTo(baseProj.sy, 6);
      expect(proj.sz).toBeCloseTo(baseProj.sz, 6);
    }

    // Coherent wave produces bounded [0, 1] outputs, varies smoothly by φ, and steps winding with holdTier
    const a = evalHopfStarTwinkle({ x: 340, y: 400, width: 400, height: 800, psi: 0.9, holdCharge: 0.8, holdTier: 0 });
    const b = evalHopfStarTwinkle({ x: 60, y: 400, width: 400, height: 800, psi: 0.9, holdCharge: 0.8, holdTier: 0 });
    const t2 = evalHopfStarTwinkle({ x: 340, y: 400, width: 400, height: 800, psi: 0.9, holdCharge: 0.8, holdTier: 2 });
    expect(a.wave).not.toBeCloseTo(b.wave, 2);
    expect(a.huePhase).not.toBeCloseTo(b.huePhase, 2);
    expect(t2.winding).toBeGreaterThan(a.winding);
    expect(t2.depth).toBeLessThan(a.depth);
    for (const tw of [a, b, t2]) {
      expect(Number.isFinite(tw.wave)).toBe(true);
      expect(tw.wave).toBeGreaterThanOrEqual(0);
      expect(tw.wave).toBeLessThanOrEqual(1);
      expect(tw.glint).toBeGreaterThanOrEqual(0);
      expect(tw.glint).toBeLessThanOrEqual(1);
      expect(tw.depth).toBeGreaterThanOrEqual(0);
      expect(tw.depth).toBeLessThanOrEqual(1);
    }

    // Angular velocity responds to liveBpm and slows during holds
    expect(hopfAngularVelocity(null, 'inhale', 0)).toBeCloseTo(0.75, 5);
    expect(hopfAngularVelocity(90, 'inhale', 0)).toBeGreaterThan(hopfAngularVelocity(60, 'inhale', 0));
    expect(hopfAngularVelocity(60, 'hold', 0)).toBeLessThan(hopfAngularVelocity(60, 'inhale', 0));
    expect(hopfAngularVelocity(60, 'hold', 3)).toBeGreaterThan(hopfAngularVelocity(60, 'hold', 0));

    // Ghost trails are full during breathing and retract during Kumbhaka
    expect(computeTrailStrength(0)).toBe(1);
    expect(computeTrailStrength(0.5)).toBeLessThan(1);
    expect(computeTrailStrength(1)).toBeLessThan(computeTrailStrength(0.5));
    expect(computeTrailStrength(1)).toBeCloseTo(0.12, 5);
  });

  it('builds a progressive holdTier Kumbhaka fractal ladder anchored on every living star within mobile caps', () => {
    expect(buildKumbhakaFractal([], { width: 400, height: 800, seed: 42 }).segments).toEqual([]);

    // Works cleanly with 1–2 early stars and still anchors them at depth 0
    const solo = [{ x: 100, y: 180 }];
    const soloFrac = buildKumbhakaFractal(solo, { width: 400, height: 800, seed: 7, holdTier: 0 });
    expect(soloFrac.mode).toBe('sierpinski');
    expect(soloFrac.maxDepth).toBeGreaterThanOrEqual(2);
    const soloD0 = soloFrac.segments.filter((s) => s.depth === 0);
    expect(
      soloD0.some(
        (s) =>
          (Math.abs(s.x1 - solo[0].x) < 0.01 && Math.abs(s.y1 - solo[0].y) < 0.01) ||
          (Math.abs(s.x2 - solo[0].x) < 0.01 && Math.abs(s.y2 - solo[0].y) < 0.01),
      ),
    ).toBe(true);

    const stars = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return { x: 200 + Math.cos(a) * 140, y: 400 + Math.sin(a) * 260 };
    });

    // Tier 0: Sierpiński medial-triangle subdivision
    const f0 = buildKumbhakaFractal(stars, { width: 400, height: 800, seed: 99, holdTier: 0 });
    expect(f0.mode).toBe('sierpinski');
    const d0 = f0.segments.filter((s) => s.depth === 0);
    for (const st of stars) {
      const connected = d0.some(
        (s) =>
          (Math.abs(s.x1 - st.x) < 0.01 && Math.abs(s.y1 - st.y) < 0.01) ||
          (Math.abs(s.x2 - st.x) < 0.01 && Math.abs(s.y2 - st.y) < 0.01),
      );
      expect(connected).toBe(true);
    }
    expect(f0.maxDepth).toBeGreaterThanOrEqual(2);
    expect(f0.segments.length).toBeLessThanOrEqual(MAX_FRACTAL_SEGMENTS);
    expect(f0.vertices.length).toBeGreaterThan(0);

    // Tier 1: Whirling pursuit spirals (live breathing helper responds to ratio)
    const f1 = buildKumbhakaFractal(stars, { width: 400, height: 800, seed: 99, holdTier: 1 });
    expect(f1.mode).toBe('pursuit');
    expect(f1.triangles.length).toBeGreaterThan(0);
    const pLow = evalPursuitSpiralSegments(f1.triangles, 0.1, 6, 460);
    const pHigh = evalPursuitSpiralSegments(f1.triangles, 0.22, 6, 460);
    expect(pLow.length).toBeGreaterThan(0);
    expect(pHigh.length).toBeGreaterThan(0);
    expect(pLow[0].x1).not.toBeCloseTo(pHigh[0].x1, 2);

    // Tier 2: Apollonian tangent circle packing + IFS chaos-game pixel dust
    const f2 = buildKumbhakaFractal(stars, { width: 400, height: 800, seed: 99, holdTier: 2 });
    expect(f2.mode).toBe('apollonian');
    expect(f2.circles.length).toBeGreaterThan(0);
    expect(f2.circles.length).toBeLessThanOrEqual(MAX_FRACTAL_CIRCLES);
    for (const c of f2.circles) {
      expect(c.r).toBeGreaterThan(0);
      expect(Number.isFinite(c.cx) && Number.isFinite(c.cy)).toBe(true);
    }
    expect(f2.dust.length).toBeGreaterThan(0);
    expect(f2.dust.length).toBeLessThanOrEqual(MAX_FRACTAL_DUST);

    // Tier 3+: Projected S¹ Hopf Villarceau fiber rings + dust + finite ring projection
    const f3 = buildKumbhakaFractal(stars, { width: 400, height: 800, seed: 99, holdTier: 3 });
    expect(f3.mode).toBe('hopf');
    expect(f3.fibers.length).toBeGreaterThan(0);
    expect(f3.fibers.length).toBeLessThanOrEqual(MAX_HOPF_FIBERS);
    expect(f3.dust.length).toBeGreaterThan(0);
    const ring = projectHopfFiberRing(f3.fibers[0], 1.23, { width: 400, height: 800 });
    expect(ring.points).toHaveLength(36);
    for (const pt of ring.points) {
      expect(Number.isFinite(pt.x) && Number.isFinite(pt.y)).toBe(true);
    }
    expect(Number.isFinite(ring.bead.x) && Number.isFinite(ring.bead.y)).toBe(true);

    // Heavy star field (30 stars) stays strictly inside every mobile cap
    const crowded = Array.from({ length: 30 }, (_, i) => ({
      x: 40 + (i % 6) * 60,
      y: 80 + Math.floor(i / 6) * 140,
    }));
    const crowdedFrac = buildKumbhakaFractal(crowded, { width: 400, height: 800, seed: 123, holdTier: 4 });
    expect(crowdedFrac.mode).toBe('hopf');
    expect(crowdedFrac.segments.length).toBeLessThanOrEqual(MAX_FRACTAL_SEGMENTS);
    expect(crowdedFrac.circles.length).toBeLessThanOrEqual(MAX_FRACTAL_CIRCLES);
    expect(crowdedFrac.dust.length).toBeLessThanOrEqual(MAX_FRACTAL_DUST);
    expect(crowdedFrac.fibers.length).toBeLessThanOrEqual(MAX_HOPF_FIBERS);

    const assertFullStarWeb = (webStars: readonly { x: number; y: number }[], holdTier: number) => {
      const frac = buildKumbhakaFractal(webStars, { width: 400, height: 800, seed: 77, holdTier });
      const backbone = frac.segments.filter((s) => s.depth === 0);
      const near = (x: number, y: number, st: { x: number; y: number }) =>
        Math.abs(x - st.x) < 0.01 && Math.abs(y - st.y) < 0.01;
      const parent = webStars.map((_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const idxOf = (x: number, y: number) => webStars.findIndex((st) => near(x, y, st));
      for (const st of webStars) {
        expect(
          backbone.some((s) => near(s.x1, s.y1, st) || near(s.x2, s.y2, st)),
        ).toBe(true);
      }
      for (const seg of backbone) {
        const i = idxOf(seg.x1, seg.y1);
        const j = idxOf(seg.x2, seg.y2);
        if (i >= 0 && j >= 0) parent[find(i)] = find(j);
      }
      expect(new Set(webStars.map((_, i) => find(i))).size).toBe(1);
    };

    assertFullStarWeb(stars, 0);
    assertFullStarWeb(crowded, 4);
    const beyondOldCap = Array.from({ length: 48 }, (_, i) => ({
      x: 36 + (i % 8) * 42,
      y: 70 + Math.floor(i / 8) * 110,
    }));
    assertFullStarWeb(beyondOldCap, 2);
    expect(euclideanMstEdges(beyondOldCap)).toHaveLength(beyondOldCap.length - 1);
  });

  it('crossfades Kumbhaka fractal filaments from gold and iridescence into luminous blue at full inversion', () => {
    expect(fractalInversionAmount(0)).toBe(0);
    expect(fractalInversionAmount(0.1)).toBe(0);
    expect(fractalInversionAmount(1)).toBe(1);
    expect(fractalInversionAmount(0.56)).toBeGreaterThan(0.4);

    expect(fractalBackboneRgb(0, 0)).toEqual([245, 199, 107]);
    expect(fractalBackboneRgb(0, 1)).toEqual([255, 240, 194]);
    expect(fractalBackboneRgb(1, 0)).toEqual([29, 78, 216]);
    expect(fractalBackboneRgb(1, 1)).toEqual([224, 242, 254]);

    const mid = fractalBackboneRgb(0.5, 0);
    expect(mid[0]).toBeLessThan(245);
    expect(mid[2]).toBeGreaterThan(107);

    const warmBranch = fractalBranchRgb(0, 2, 0.8, 0.2);
    const blueBranch = fractalBranchRgb(1, 2, 0.8, 0.2);
    expect(warmBranch).not.toEqual(blueBranch);
    expect(blueBranch[2]).toBeGreaterThan(blueBranch[0]);
  });

  it('keeps hold verdict aligned under steady background noise and counter on real breath loudness', () => {
    let v = createPhaseVerdictState();
    for (let i = 0; i < 6; i++) {
      v = stepPhaseVerdict(v, {
        active: true,
        phaseKey: 'bg-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 0.6 + i * 0.2,
        stepDurationSec: 4,
        dt: 0.2,
        liveState: 'inhaling',
        levelDb: -33,
        snrDb: 6,
        recentBreathLevelDb: -26,
        recentBreathSnrDb: 14,
      });
    }
    expect(v.verdict).toBe('aligned');

    let vc = createPhaseVerdictState();
    for (let i = 0; i < 6; i++) {
      vc = stepPhaseVerdict(vc, {
        active: true,
        phaseKey: 'loud-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 0.6 + i * 0.2,
        stepDurationSec: 4,
        dt: 0.2,
        liveState: 'inhaling',
        levelDb: -26,
        snrDb: 14,
        recentBreathLevelDb: -26,
        recentBreathSnrDb: 14,
      });
    }
    expect(vc.verdict).toBe('counter');
  });

  it('ignores transient < 0.22s café clinks and nonBreathAudio frames during Kumbhaka holds while still penalizing real continuous breath', () => {
    let k = createKumbhakaRadianceState();
    // Brief 0.16s spike followed by quiet frames adds 0 to holdNoiseSec
    for (let i = 0; i < 2; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: 'clink-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 1.1 + i * 0.08,
        stepDurationSec: 4,
        dt: 0.08,
        liveState: 'inhaling',
      });
    }
    expect(k.holdNoiseSec).toBe(0);
    for (let i = 0; i < 8; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: 'clink-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 1.3 + i * 0.15,
        stepDurationSec: 4,
        dt: 0.15,
        liveState: 'quiet',
      });
    }
    expect(k.holdNoiseSec).toBe(0);

    // nonBreathAudio frames (speech/music/timbre mismatch/neural) count as stillness even if liveState is 'inhaling'
    for (let i = 0; i < 6; i++) {
      k = stepKumbhakaRadiance(k, {
        active: true,
        phaseKey: 'clink-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 2.5 + i * 0.2,
        stepDurationSec: 4,
        dt: 0.2,
        liveState: 'inhaling',
        nonBreathAudio: true,
      });
    }
    expect(k.holdNoiseSec).toBe(0);
    expect(k.holdQuietSec).toBeGreaterThan(2.0);

    // Continuous actual breath (>= 0.22s) flushes its full streak into holdNoiseSec
    let b = createKumbhakaRadianceState();
    for (let i = 0; i < 4; i++) {
      b = stepKumbhakaRadiance(b, {
        active: true,
        phaseKey: 'real-breath-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 1.1 + i * 0.1,
        stepDurationSec: 4,
        dt: 0.1,
        liveState: 'inhaling',
      });
    }
    expect(b.holdNoiseSec).toBeCloseTo(0.4, 5);

    // stepPhaseVerdict stays aligned during holds when nonBreathAudio is true
    let pv = createPhaseVerdictState();
    for (let i = 0; i < 5; i++) {
      pv = stepPhaseVerdict(pv, {
        active: true,
        phaseKey: 'cafe-hold',
        plannedPhase: 'hold',
        stepElapsedSec: 0.6 + i * 0.15,
        stepDurationSec: 4,
        dt: 0.15,
        liveState: 'inhaling',
        nonBreathAudio: true,
      });
    }
    expect(pv.verdict).toBe('aligned');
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
        holdTier={3}
        liveBpm={64}
        plannedPhase="inhale"
        breathSync="aligned"
        size={320}
      />,
    );
    expect(fs).toContain('breath-sparkles--fullscreen');
  });
});
