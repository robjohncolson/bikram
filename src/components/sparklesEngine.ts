export type SparklePhase = 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest';
export type SparkleSync = 'neutral' | 'aligned' | 'counter';

export interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  radius: number;
  twinklePhase: number;
  kind: 'inhale' | 'exhale';
  warmth: number;
}

export interface BreathWarmthState {
  phaseKey: string;
  sawAligned: boolean;
  sawCounter: boolean;
  alignedPhases: number;
  warmth: number;
}

export function createBreathWarmthState(): BreathWarmthState {
  return {
    phaseKey: '',
    sawAligned: false,
    sawCounter: false,
    alignedPhases: 0,
    warmth: 0,
  };
}

export function stepBreathWarmth(
  state: BreathWarmthState,
  input: { active: boolean; phaseKey: string; breathSync: SparkleSync },
): BreathWarmthState {
  if (!input.active) {
    return createBreathWarmthState();
  }

  let { alignedPhases, sawAligned, sawCounter } = state;

  if (input.phaseKey !== state.phaseKey) {
    if (state.phaseKey !== '') {
      if (state.sawAligned) {
        alignedPhases = Math.min(8, state.alignedPhases + 1);
      } else if (state.sawCounter) {
        alignedPhases = Math.max(0, state.alignedPhases - 2);
      } else {
        alignedPhases = Math.max(0, state.alignedPhases - 1);
      }
    }
    sawAligned = input.breathSync === 'aligned';
    sawCounter = input.breathSync === 'counter';
  } else if (input.breathSync === 'aligned') {
    sawAligned = true;
    sawCounter = false;
  } else if (input.breathSync === 'counter') {
    sawCounter = true;
    sawAligned = false;
  }

  const effectiveCount = alignedPhases + (sawAligned ? 1 : 0) - (sawCounter ? 2 : 0);
  const warmth = effectiveCount < 2 ? 0 : Math.min(1, (effectiveCount - 1) / 7);

  return {
    phaseKey: input.phaseKey,
    sawAligned,
    sawCounter,
    alignedPhases,
    warmth,
  };
}

export interface SparkleStepInput {
  particles: SparkleParticle[];
  spawnCarry: number;
  dt: number;
  size: number;
  active: boolean;
  plannedPhase: SparklePhase;
  breathSync: SparkleSync;
  intensity: number;
  warmth?: number;
  random?: () => number;
}

export interface SparkleStepOutput {
  particles: SparkleParticle[];
  spawnCarry: number;
}

export const SPARKLE_MAX_PARTICLES = 130;
export const SPARKLE_MIN_LIFE = 1.6;
export const SPARKLE_MAX_LIFE = 14.0;
export const SPARKLE_COUNTER_DECAY_RATE = 2.2;
export const SPARKLE_COUNTER_LIFE_SHRINK = 2.8;

export function stepSparkles(input: SparkleStepInput): SparkleStepOutput {
  const {
    dt,
    size,
    active,
    plannedPhase,
    breathSync,
    intensity,
    random = Math.random,
  } = input;

  const safeDt = Math.max(0, Math.min(0.1, dt));
  const clampedIntensity = Math.max(0, Math.min(1, intensity));
  const warmth = Math.max(0, Math.min(1, input.warmth ?? 0));
  const isAlignedBreath =
    active &&
    breathSync === 'aligned' &&
    (plannedPhase === 'inhale' || plannedPhase === 'exhale');
  const isHoldAligned = active && plannedPhase === 'hold' && breathSync === 'aligned';
  const isCounter = active && breathSync === 'counter';

  const velDamp = isHoldAligned
    ? Math.pow(0.18, safeDt)
    : isCounter
      ? Math.pow(0.35, safeDt)
      : isAlignedBreath
        ? Math.pow(0.72, safeDt)
        : Math.pow(0.55, safeDt);

  const cx = size / 2;
  const cy = size / 2;
  const outerBound = size * 0.47;
  const innerBound = size * 0.14;
  const containAccel = size * 0.06 * safeDt;

  const next: SparkleParticle[] = [];
  for (const p of input.particles) {
    let life = p.life;
    if (isAlignedBreath) {
      life = Math.min(
        SPARKLE_MAX_LIFE,
        p.life + (0.5 + warmth * 0.55 + clampedIntensity * 0.25) * safeDt,
      );
    } else if (isHoldAligned) {
      life = Math.min(SPARKLE_MAX_LIFE, p.life + 0.35 * safeDt);
    } else if (isCounter) {
      life = Math.max(SPARKLE_MIN_LIFE, p.life - SPARKLE_COUNTER_LIFE_SHRINK * safeDt);
    } else if (!active) {
      life = Math.min(p.life, Math.max(p.age, p.life - 4.5 * safeDt));
    }

    const holdPauseAge = life * 0.35;
    let age: number;
    if (isHoldAligned) {
      age = p.age < holdPauseAge ? Math.min(holdPauseAge, p.age + safeDt) : p.age;
    } else if (isCounter) {
      age = p.age + safeDt * SPARKLE_COUNTER_DECAY_RATE;
    } else if (!active) {
      age = p.age + safeDt * 1.8;
    } else if (isAlignedBreath) {
      age = p.age + safeDt;
    } else {
      age = p.age + safeDt * 0.7;
    }

    if (age >= life) continue;

    let particleWarmth = p.warmth ?? 0;
    if (isAlignedBreath || isHoldAligned) {
      particleWarmth += (warmth - particleWarmth) * Math.min(1, safeDt * 0.8);
    } else if (isCounter) {
      particleWarmth = Math.max(0, particleWarmth - safeDt * 1.2);
    }

    let vx = p.vx * velDamp;
    let vy = p.vy * velDamp;
    const x = p.x + vx * safeDt;
    const y = p.y + vy * safeDt;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 0) {
      if (dist > outerBound) {
        vx -= (dx / dist) * containAccel;
        vy -= (dy / dist) * containAccel;
      } else if (dist < innerBound) {
        vx += (dx / dist) * containAccel;
        vy += (dy / dist) * containAccel;
      }
    }

    next.push({
      ...p,
      x,
      y,
      vx,
      vy,
      age,
      life,
      warmth: particleWarmth,
    });
  }

  let spawnCarry = input.spawnCarry;
  const activeCap = Math.round(36 + warmth * (SPARKLE_MAX_PARTICLES - 36));

  if (isAlignedBreath) {
    const spawnRate = 6 + clampedIntensity * 4 + warmth * 12;
    spawnCarry += spawnRate * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < activeCap; i++) {
      const angle = random() * Math.PI * 2;
      const isInhale = plannedPhase === 'inhale';
      const dist = isInhale
        ? size * (0.4 + random() * 0.07)
        : size * (0.22 + random() * 0.1);
      const speed = size * (0.024 + random() * 0.024);
      const dir = isInhale ? -1 : 1;
      const tangent = (random() - 0.5) * size * 0.015;
      const life = Math.min(SPARKLE_MAX_LIFE, 2.8 + random() * 1.2 + warmth * 3.2);

      next.push({
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: Math.cos(angle) * speed * dir - Math.sin(angle) * tangent,
        vy: Math.sin(angle) * speed * dir + Math.cos(angle) * tangent - size * 0.012,
        age: 0,
        life,
        radius: 1.8 + random() * 2.4 + clampedIntensity * 0.8 + warmth * 0.55,
        twinklePhase: random() * Math.PI * 2,
        kind: isInhale ? 'inhale' : 'exhale',
        warmth,
      });
    }
  } else if (isHoldAligned && next.length < 24) {
    spawnCarry += 10 * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < 24; i++) {
      const angle = random() * Math.PI * 2;
      const dist = size * (0.33 + random() * 0.11);
      const drift = (random() - 0.5) * size * 0.01;
      const life = Math.min(SPARKLE_MAX_LIFE, 3.0 + random() * 1.2 + warmth * 2.5);

      next.push({
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: Math.cos(angle) * drift,
        vy: Math.sin(angle) * drift,
        age: 0,
        life,
        radius: 1.8 + random() * 2.2 + warmth * 0.55,
        twinklePhase: random() * Math.PI * 2,
        kind: 'inhale',
        warmth,
      });
    }
  } else {
    spawnCarry = 0;
  }

  return { particles: next, spawnCarry };
}
