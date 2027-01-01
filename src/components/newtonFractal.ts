/** Overflow-free Newton fractal helpers seeded by exact star roots. */

export const MAX_STARS = 64;

export interface ComplexPoint {
  re: number;
  im: number;
}

export interface NewtonStepResult {
  z: ComplexPoint;
  nearest: number;
  dist: number;
  step: number;
}

export interface NewtonIterateResult {
  z: ComplexPoint;
  nearest: number;
  iterations: number;
  smoothIter: number;
  converged: boolean;
  finite: boolean;
}

export interface NewtonHoldUniforms {
  holdProgress: number;
  iterations: number;
  ridgeGain: number;
  drift: number;
  stillnessDamp: number;
  inversion: number;
}

export interface NewtonPalette {
  ridge: readonly [number, number, number];
  iridescent: readonly [number, number, number];
  interior: readonly [number, number, number];
}

const GOLD: readonly [number, number, number] = [245, 199, 107];
const GOLD_HI: readonly [number, number, number] = [255, 240, 194];
const BLUE_DEEP: readonly [number, number, number] = [29, 78, 216];
const BLUE_MID: readonly [number, number, number] = [56, 189, 248];
const BLUE_HI: readonly [number, number, number] = [224, 242, 254];
const IRID: ReadonlyArray<readonly [number, number, number]> = [
  [255, 236, 196],
  [232, 168, 142],
  [156, 214, 196],
  [186, 164, 222],
];

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function lerpRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}

export function complexReciprocal(z: ComplexPoint): ComplexPoint {
  const d = z.re * z.re + z.im * z.im;
  if (d < 1e-18) return { re: 0, im: 0 };
  return { re: z.re / d, im: -z.im / d };
}

export function starsToComplex(
  stars: readonly { x: number; y: number }[],
  width: number,
  height: number,
): ComplexPoint[] {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const aspect = w / h;
  return stars.slice(0, MAX_STARS).map((star) => ({
    re: ((star.x / w) * 2 - 1) * aspect,
    im: (star.y / h) * 2 - 1,
  }));
}

export function newtonLogDerivative(
  z: ComplexPoint,
  roots: readonly ComplexPoint[],
): ComplexPoint {
  let sRe = 0;
  let sIm = 0;
  for (const root of roots) {
    const dRe = z.re - root.re;
    const dIm = z.im - root.im;
    const rec = complexReciprocal({ re: dRe, im: dIm });
    sRe += rec.re;
    sIm += rec.im;
  }
  return { re: sRe, im: sIm };
}

export function nearestRoot(
  z: ComplexPoint,
  roots: readonly ComplexPoint[],
): { index: number; dist: number } {
  let index = 0;
  let dist = Infinity;
  for (let i = 0; i < roots.length; i++) {
    const d = Math.hypot(z.re - roots[i].re, z.im - roots[i].im);
    if (d < dist) {
      dist = d;
      index = i;
    }
  }
  return { index, dist };
}

export function newtonStep(
  z: ComplexPoint,
  roots: readonly ComplexPoint[],
  relaxation = 1,
): NewtonStepResult {
  if (roots.length === 0) {
    return { z, nearest: -1, dist: Infinity, step: 0 };
  }
  const near = nearestRoot(z, roots);
  if (near.dist < 1e-8) {
    return { z: { ...roots[near.index] }, nearest: near.index, dist: 0, step: 0 };
  }
  const s = newtonLogDerivative(z, roots);
  const inv = complexReciprocal(s);
  const next = {
    re: z.re - relaxation * inv.re,
    im: z.im - relaxation * inv.im,
  };
  const after = nearestRoot(next, roots);
  return {
    z: next,
    nearest: after.index,
    dist: after.dist,
    step: Math.hypot(next.re - z.re, next.im - z.im),
  };
}

export function newtonIterate(
  z0: ComplexPoint,
  roots: readonly ComplexPoint[],
  maxIter: number,
  relaxation = 1,
): NewtonIterateResult {
  let z = { ...z0 };
  let lastStep = 1;
  let iterations = 0;
  for (let i = 0; i < maxIter; i++) {
    const stepped = newtonStep(z, roots, relaxation);
    z = stepped.z;
    lastStep = stepped.step;
    iterations = i + 1;
    if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) {
      return {
        z,
        nearest: stepped.nearest,
        iterations,
        smoothIter: iterations,
        converged: false,
        finite: false,
      };
    }
    if (stepped.dist < 1e-5) break;
  }
  const near = nearestRoot(z, roots);
  const smoothIter = iterations + 1 - Math.log(Math.max(lastStep, 1e-8)) / Math.log(0.5);
  return {
    z,
    nearest: near.index,
    iterations,
    smoothIter: Number.isFinite(smoothIter) ? smoothIter : iterations,
    converged: near.dist < 1e-4,
    finite: Number.isFinite(z.re) && Number.isFinite(z.im),
  };
}

export function newtonHoldUniforms(
  holdProgress: number,
  inversion: number,
  stillnessPaused: boolean,
): NewtonHoldUniforms {
  const t = clamp01(holdProgress);
  return {
    holdProgress: t,
    iterations: Math.round(lerp(8, 28, t)),
    ridgeGain: lerp(0.15, 1, t) * (stillnessPaused ? 0.55 : 1),
    drift: 0.018 * t,
    stillnessDamp: stillnessPaused ? 1 : 0,
    inversion: clamp01(inversion),
  };
}

export function newtonPalette(
  inversion: number,
  rootIndex: number,
  smoothIter: number,
): NewtonPalette {
  const inv = clamp01(inversion);
  const phase = (rootIndex * 0.37 + smoothIter * 0.11) % 1;
  const irid = IRID[Math.floor(phase * IRID.length) % IRID.length];
  const gold = lerpRgb(GOLD, GOLD_HI, 0.35 + 0.4 * Math.sin(smoothIter));
  const blue = lerpRgb(BLUE_DEEP, lerpRgb(BLUE_MID, BLUE_HI, 0.45), 0.4);
  return {
    ridge: lerpRgb(gold, blue, inv),
    iridescent: lerpRgb(irid, BLUE_HI, inv),
    interior: [4, 4, 8],
  };
}

export function canvasDpr(devicePixelRatio = 1): number {
  return Math.min(devicePixelRatio || 1, 1.5);
}

export const NEWTON_VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const NEWTON_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUv;
uniform vec2 uStars[${MAX_STARS}];
uniform int uStarCount;
uniform float uHoldProgress;
uniform float uInversion;
uniform float uStillness;
uniform float uTime;
uniform float uAspect;
uniform float uRelax;
uniform vec3 uGold;
uniform vec3 uGoldHi;
uniform vec3 uBlueDeep;
uniform vec3 uBlueMid;
uniform vec3 uBlueHi;

vec2 cdiv(vec2 a, vec2 b) {
  float d = max(dot(b, b), 1e-12);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

void main() {
  if (uHoldProgress <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 z = vec2((vUv.x * 2.0 - 1.0) * uAspect, vUv.y * 2.0 - 1.0);
  float drift = 0.018 * uHoldProgress;
  z += drift * vec2(sin(uTime * 0.15), cos(uTime * 0.11));

  if (uStarCount < 2) {
    float glow = 0.0;
    if (uStarCount == 1) {
      float d = length(z - uStars[0]);
      glow = exp(-d * d * 18.0) * uHoldProgress;
    }
    vec3 gold = mix(uGold, uGoldHi, 0.45);
    vec3 cool = mix(uBlueDeep, uBlueHi, 0.4);
    vec3 col = mix(gold, cool, uInversion);
    gl_FragColor = vec4(col * glow, glow * 0.85);
    return;
  }

  int maxIter = int(mix(8.0, 28.0, uHoldProgress) + 0.5);
  float lastStep = 1.0;
  int nearest = 0;
  float nearestDist = 1e9;
  int used = 0;

  for (int i = 0; i < 28; i++) {
    if (i >= maxIter) break;
    vec2 s = vec2(0.0);
    nearestDist = 1e9;
    for (int k = 0; k < ${MAX_STARS}; k++) {
      if (k >= uStarCount) break;
      vec2 d = z - uStars[k];
      float dist = length(d);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = k;
      }
      s += cdiv(vec2(1.0, 0.0), d);
    }
    if (nearestDist < 1e-5) {
      used = i;
      lastStep = 0.0;
      break;
    }
    vec2 stepv = uRelax * cdiv(vec2(1.0, 0.0), s);
    z -= stepv;
    lastStep = length(stepv);
    used = i + 1;
  }

  float smoothIter = float(used) + 1.0 - log(max(lastStep, 1e-8)) / log(0.5);
  float ridge = clamp(1.0 - nearestDist * 7.5, 0.0, 1.0);
  ridge = pow(ridge, 1.35);
  float boundary = clamp(lastStep * 3.2, 0.0, 1.0);
  float filigree = max(ridge, boundary * 0.72);

  float phase = fract(float(nearest) * 0.17 + smoothIter * 0.08);
  vec3 irid = mix(vec3(1.0, 0.925, 0.769), vec3(0.910, 0.659, 0.557), smoothstep(0.0, 0.33, phase));
  irid = mix(irid, vec3(0.612, 0.839, 0.769), smoothstep(0.33, 0.66, phase));
  irid = mix(irid, vec3(0.729, 0.643, 0.871), smoothstep(0.66, 1.0, phase));

  vec3 gold = mix(uGold, uGoldHi, 0.35 + 0.4 * sin(smoothIter));
  vec3 warm = mix(gold, irid, 0.28);
  vec3 cool = mix(uBlueDeep, mix(uBlueMid, uBlueHi, 0.45), 0.4);
  vec3 col = mix(warm, cool, uInversion);

  float damp = mix(1.0, 0.55, uStillness);
  float ripple = 1.0 + uStillness * 0.12 * sin(uTime * 7.0 + vUv.x * 18.0);
  float alpha = filigree * uHoldProgress * damp * ripple;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;
