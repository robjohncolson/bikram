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

  if (input.breathSync === 'counter') {
    return {
      phaseKey: input.phaseKey,
      sawAligned: false,
      sawCounter: true,
      alignedPhases: 0,
      warmth: 0,
    };
  }

  let { alignedPhases, sawAligned, sawCounter } = state;

  if (input.phaseKey !== state.phaseKey) {
    if (state.phaseKey !== '') {
      if (state.sawAligned && !state.sawCounter) {
        alignedPhases = Math.min(6, state.alignedPhases + 1);
      } else {
        alignedPhases = Math.max(0, state.alignedPhases - 2);
      }
    }
    sawAligned = input.breathSync === 'aligned';
    sawCounter = false;
  } else if (input.breathSync === 'aligned' && !sawCounter) {
    sawAligned = true;
  }

  const effectiveCount = alignedPhases + (sawAligned && !sawCounter ? 1 : 0);
  const warmth = effectiveCount < 2 ? 0 : Math.min(1, (effectiveCount - 1) / 5);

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

export const SPARKLE_MAX_PARTICLES = 90;
export const SPARKLE_COUNTER_DECAY_RATE = 4.8;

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
  const warmth = Math.max(0, Math.min(1, input.warmth ?? 0));
  const isHoldAligned = active && plannedPhase === 'hold' && breathSync === 'aligned';
  const decayMult = breathSync === 'counter' ? SPARKLE_COUNTER_DECAY_RATE : 1;
  const velDamp = isHoldAligned
    ? Math.pow(0.18, safeDt)
    : breathSync === 'counter'
      ? Math.pow(0.25, safeDt)
      : 1;

  const next: SparkleParticle[] = [];
  for (const p of input.particles) {
    const holdPauseAge = p.life * 0.35;
    const age = isHoldAligned
      ? p.age < holdPauseAge
        ? Math.min(holdPauseAge, p.age + safeDt)
        : p.age
      : p.age + safeDt * decayMult;
    if (age >= p.life) continue;
    const vx = p.vx * velDamp;
    const vy = p.vy * velDamp;
    next.push({
      ...p,
      x: p.x + vx * safeDt,
      y: p.y + vy * safeDt,
      vx,
      vy,
      age,
    });
  }

  let spawnCarry = input.spawnCarry;
  const canSpawn =
    active &&
    breathSync === 'aligned' &&
    (plannedPhase === 'inhale' || plannedPhase === 'exhale');

  if (canSpawn) {
    const clampedIntensity = Math.max(0, Math.min(1, intensity));
    const spawnRate = 20 + clampedIntensity * 8 + warmth * 6;
    spawnCarry += spawnRate * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    const cx = size / 2;
    const cy = size / 2;
    for (let i = 0; i < count && next.length < SPARKLE_MAX_PARTICLES; i++) {
      const angle = random() * Math.PI * 2;
      const isInhale = plannedPhase === 'inhale';
      const dist = isInhale
        ? size * (0.42 + random() * 0.07)
        : size * (0.26 + random() * 0.12);
      const speed = isInhale
        ? size * (0.045 + random() * 0.045)
        : size * (0.04 + random() * 0.05);
      const dir = isInhale ? -1 : 1;
      const tangent = (random() - 0.5) * size * 0.015;
      const life = 1.4 + random() * 0.7 + warmth * 0.35;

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

    const cx = size / 2;
    const cy = size / 2;
    for (let i = 0; i < count && next.length < 24; i++) {
      const angle = random() * Math.PI * 2;
      const dist = size * (0.33 + random() * 0.11);
      const drift = (random() - 0.5) * size * 0.01;
      const life = 1.6 + random() * 0.6 + warmth * 0.35;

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
