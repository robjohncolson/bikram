import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BreathSparkles } from './BreathSparkles';
import { SPARKLE_COUNTER_DECAY_RATE, SPARKLE_MAX_PARTICLES, stepSparkles } from './sparklesEngine';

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
