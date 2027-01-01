import { describe, expect, it } from 'vitest';
import {
  MAX_STARS,
  canvasDpr,
  newtonHoldUniforms,
  newtonIterate,
  newtonPalette,
  newtonStep,
  starsToComplex,
} from './newtonFractal';

function seededStars(count: number): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => ({
    x: 40 + ((i * 47) % 320),
    y: 60 + ((i * 73) % 640),
  }));
}

describe('Newton fractal math', () => {
  it('converges to every random star root across 2–64 stars without NaN at exact roots', () => {
    for (const count of [2, 3, 8, 16, 32, 64]) {
      const stars = seededStars(count);
      const roots = starsToComplex(stars, 400, 800);
      expect(roots).toHaveLength(Math.min(count, MAX_STARS));
      for (let i = 0; i < roots.length; i++) {
        const atRoot = newtonStep(roots[i], roots, 1);
        expect(Number.isFinite(atRoot.z.re)).toBe(true);
        expect(Number.isFinite(atRoot.z.im)).toBe(true);
        expect(atRoot.dist).toBe(0);
        expect(atRoot.nearest).toBe(i);

        const start = {
          re: roots[i].re + 0.002,
          im: roots[i].im - 0.0015,
        };
        const iterated = newtonIterate(start, roots, 28, 1);
        expect(iterated.finite).toBe(true);
        expect(iterated.converged).toBe(true);
        expect(iterated.nearest).toBe(i);
      }
    }
  });

  it('maps gold iridescence to blue on full inversion and caps canvas DPR', () => {
    const gold = newtonPalette(0, 2, 6);
    const blue = newtonPalette(1, 2, 6);
    expect(gold.ridge[0]).toBeGreaterThan(gold.ridge[2]);
    expect(blue.ridge[2]).toBeGreaterThan(blue.ridge[0]);
    expect(newtonHoldUniforms(0, 0, false).iterations).toBe(8);
    expect(newtonHoldUniforms(1, 1, false).iterations).toBe(28);
    expect(newtonHoldUniforms(0.5, 0, true).ridgeGain).toBeLessThan(
      newtonHoldUniforms(0.5, 0, false).ridgeGain,
    );
    expect(canvasDpr(3)).toBe(1.5);
    expect(canvasDpr(1)).toBe(1);
  });
});
