import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BreathSparkles } from './BreathSparkles';
import {
  SPARKLE_COUNTER_DECAY_RATE,
  SPARKLE_MAX_PARTICLES,
  createBreathWarmthState,
  stepBreathWarmth,
  stepSparkles,
} from './sparklesEngine';

describe('sparklesEngine', () => {
  it('spawns sparkles when aligned during inhale and exhale', () => {
    const out = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'exhale',
      breathSync: 'aligned',
      intensity: 0.5,
      random: () => 0.5,
    });
    expect(out.particles.length).toBeGreaterThan(0);
    expect(out.particles.every((p) => p.kind === 'exhale')).toBe(true);
  });

  it('stops spawning and kills particles much faster when counter-breathing', () => {
    const initial = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.8,
      random: () => 0.5,
    });
    expect(initial.particles.length).toBeGreaterThan(0);

    const neutralStep = stepSparkles({
      particles: initial.particles,
      spawnCarry: initial.spawnCarry,
      dt: 0.08,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'neutral',
      intensity: 0.8,
      random: () => 0.5,
    });

    const counterStep = stepSparkles({
      particles: initial.particles,
      spawnCarry: initial.spawnCarry,
      dt: 0.08,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'counter',
      intensity: 0.8,
      random: () => 0.5,
    });

    expect(counterStep.particles.length).toBe(initial.particles.length);
    expect(counterStep.particles[0].age).toBeCloseTo(0.08 * SPARKLE_COUNTER_DECAY_RATE, 5);
    expect(counterStep.particles[0].age).toBeGreaterThan(neutralStep.particles[0].age * 4);

    // After ~0.4s of counter breathing, all particles expire
    let state = counterStep;
    for (let i = 0; i < 6; i++) {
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

  it('caps active particles at SPARKLE_MAX_PARTICLES', () => {
    let particles = [] as ReturnType<typeof stepSparkles>['particles'];
    let carry = 0;
    for (let i = 0; i < 100; i++) {
      const out = stepSparkles({
        particles,
        spawnCarry: carry,
        dt: 0.05,
        size: 300,
        active: true,
        plannedPhase: 'inhale',
        breathSync: 'aligned',
        intensity: 1,
        random: () => 0.25,
      });
      particles = out.particles;
      carry = out.spawnCarry;
    }
    expect(particles.length).toBeLessThanOrEqual(SPARKLE_MAX_PARTICLES);
  });

  it('keeps sparkles alive and gently hovering during an aligned hold, and tops up from empty', () => {
    const initial = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.6,
      random: () => 0.5,
    });
    expect(initial.particles.length).toBeGreaterThan(0);
    const startCount = initial.particles.length;
    const startSpeed = Math.hypot(initial.particles[0].vx, initial.particles[0].vy);

    // Run 4 full seconds of holding still — no particles should die off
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
    const hoverSpeed = Math.hypot(state.particles[0].vx, state.particles[0].vy);
    expect(hoverSpeed).toBeLessThan(startSpeed * 0.1);

    // Starting hold from empty tops up gently up to 24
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
    expect(emptyHold.particles.length).toBe(24);
  });

  it('rapidly expires sparkles during a hold if breath is detected (counter)', () => {
    const initial = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.8,
      random: () => 0.5,
    });
    expect(initial.particles.length).toBeGreaterThan(0);

    let state = initial;
    for (let i = 0; i < 6; i++) {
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

  it('tracks aligned-breath warmth quietly and resets on counter or inactive', () => {
    let w = createBreathWarmthState();
    expect(w.warmth).toBe(0);

    // First aligned phase stays at baseline 0
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p1', breathSync: 'aligned' });
    expect(w.warmth).toBe(0);
    expect(w.sawAligned).toBe(true);

    // Repeated frames within same phase stay flat
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p1', breathSync: 'aligned' });
    expect(w.warmth).toBe(0);

    // Subsequent consecutive aligned phases ramp quietly toward 1
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p2', breathSync: 'aligned' });
    expect(w.warmth).toBeCloseTo(0.2, 5);
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p3', breathSync: 'aligned' });
    expect(w.warmth).toBeCloseTo(0.4, 5);
    for (let i = 4; i <= 7; i++) {
      w = stepBreathWarmth(w, { active: true, phaseKey: `p${i}`, breathSync: 'aligned' });
    }
    expect(w.warmth).toBe(1);

    // Counter breath immediately resets to 0
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p7', breathSync: 'counter' });
    expect(w.warmth).toBe(0);
    expect(w.alignedPhases).toBe(0);
    expect(w.sawCounter).toBe(true);

    // Inactive resets completely
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p8', breathSync: 'aligned' });
    w = stepBreathWarmth(w, { active: true, phaseKey: 'p9', breathSync: 'aligned' });
    expect(w.warmth).toBeGreaterThan(0);
    w = stepBreathWarmth(w, { active: false, phaseKey: 'p9', breathSync: 'neutral' });
    expect(w).toEqual(createBreathWarmthState());
  });

  it('stores clamped warmth on spawned particles', () => {
    const out = stepSparkles({
      particles: [],
      spawnCarry: 0,
      dt: 0.1,
      size: 300,
      active: true,
      plannedPhase: 'inhale',
      breathSync: 'aligned',
      intensity: 0.5,
      warmth: 0.7,
      random: () => 0.5,
    });
    expect(out.particles.length).toBeGreaterThan(0);
    expect(out.particles.every((p) => Math.abs(p.warmth - 0.7) < 1e-6)).toBe(true);
  });
});

describe('BreathSparkles', () => {
  it('renders a non-interactive canvas overlay', () => {
    const html = renderToStaticMarkup(
      <BreathSparkles active plannedPhase="inhale" breathSync="aligned" size={320} />,
    );
    expect(html).toContain('breath-sparkles');
    expect(html).toContain('aria-hidden="true"');
  });
});
