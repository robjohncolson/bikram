export type SparklePhase = 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest';
export type SparkleSync = 'neutral' | 'aligned' | 'counter';

export interface PhaseVerdictState {
  phaseKey: string;
  alignedSec: number;
  counterSec: number;
  verdict: SparkleSync;
}

export interface PhaseVerdictInput {
  active: boolean;
  phaseKey: string;
  plannedPhase: 'inhale' | 'exhale' | 'hold' | 'rest';
  stepElapsedSec: number;
  stepDurationSec?: number;
  dt: number;
  liveState: 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse' | null;
  graceSec?: number;
}

const VERDICT_MIN_EVIDENCE_SEC = 0.25;
const VERDICT_COUNTER_MARGIN_SEC = 0.15;

export function createPhaseVerdictState(): PhaseVerdictState {
  return {
    phaseKey: '',
    alignedSec: 0,
    counterSec: 0,
    verdict: 'neutral',
  };
}

/**
 * Tracks breath presence and timing within each phase, trusting the practitioner's
 * inhale/exhale direction. Stars spawn & persist when a breath is heard for the
 * expected window (or stillness during a hold), and diminish if absent or too short.
 */
export function stepPhaseVerdict(
  state: PhaseVerdictState,
  input: PhaseVerdictInput,
): PhaseVerdictState {
  if (
    !input.active ||
    input.plannedPhase === 'rest' ||
    input.liveState === null ||
    input.liveState === 'calibrating'
  ) {
    return createPhaseVerdictState();
  }

  const samePhase = input.phaseKey === state.phaseKey;
  let alignedSec = samePhase ? state.alignedSec : 0;
  let counterSec = samePhase ? state.counterSec : 0;
  const prevVerdict: SparkleSync = samePhase ? state.verdict : 'neutral';

  const safeDt = Math.max(0, Math.min(0.25, input.dt));
  const isBreathing = input.liveState === 'inhaling' || input.liveState === 'exhaling';

  if (input.plannedPhase === 'hold') {
    const grace = input.graceSec ?? 0.35;
    if (input.liveState === 'quiet') {
      alignedSec += safeDt;
    } else if (isBreathing && input.stepElapsedSec >= grace) {
      counterSec += safeDt;
    }

    let verdict: SparkleSync;
    if (alignedSec + counterSec < VERDICT_MIN_EVIDENCE_SEC) {
      verdict = 'neutral';
    } else if (counterSec > alignedSec + VERDICT_COUNTER_MARGIN_SEC) {
      verdict = 'counter';
    } else if (alignedSec >= counterSec) {
      verdict = 'aligned';
    } else {
      verdict = prevVerdict;
    }
    return {
      phaseKey: input.phaseKey,
      alignedSec,
      counterSec,
      verdict,
    };
  }

  // Inhale / exhale phases: trust direction, check presence & timing
  const duration = Math.max(2, input.stepDurationSec ?? 6);
  const onsetWindow = Math.min(3.2, duration * 0.55);
  const minBreathSec = Math.max(0.5, duration * 0.18);
  const shortCheckSec = duration * 0.72;

  if (isBreathing) {
    alignedSec += safeDt;
  } else if (input.stepElapsedSec >= onsetWindow) {
    counterSec += safeDt;
  }

  let verdict: SparkleSync;
  if (isBreathing && alignedSec >= VERDICT_MIN_EVIDENCE_SEC) {
    verdict = 'aligned';
  } else if (alignedSec >= minBreathSec) {
    verdict = 'aligned';
  } else if (!isBreathing && input.stepElapsedSec >= onsetWindow && alignedSec < 0.35) {
    verdict = 'counter';
  } else if (!isBreathing && input.stepElapsedSec >= shortCheckSec && alignedSec < minBreathSec) {
    verdict = 'counter';
  } else {
    verdict = 'neutral';
  }

  return {
    phaseKey: input.phaseKey,
    alignedSec,
    counterSec,
    verdict,
  };
}

export interface KumbhakaRadianceState {
  phaseKey: string;
  inHold: boolean;
  hadBreathNoise: boolean;
  holdElapsedSec: number;
  holdQuietSec: number;
  holdNoiseSec: number;
  stillHoldsCompleted: number;
  radiance: number;
}

export interface KumbhakaRadianceInput {
  active: boolean;
  phaseKey: string;
  plannedPhase: SparklePhase;
  stepElapsedSec: number;
  dt?: number;
  liveState: 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse' | null;
  graceSec?: number;
}

export function createKumbhakaRadianceState(): KumbhakaRadianceState {
  return {
    phaseKey: '',
    inHold: false,
    hadBreathNoise: false,
    holdElapsedSec: 0,
    holdQuietSec: 0,
    holdNoiseSec: 0,
    stillHoldsCompleted: 0,
    radiance: 0,
  };
}

/**
 * Tracks consecutive silent Kumbhaka holds using accumulated quiet vs. noise
 * duration past a transition grace window (absorbing chime tails and mic hangover).
 * Builds `radiance` progressively in [0, 1] across 5 silent holds, adding a
 * gentle +0.06 live shimmer while currently holding silently.
 */
export function stepKumbhakaRadiance(
  state: KumbhakaRadianceState,
  input: KumbhakaRadianceInput,
): KumbhakaRadianceState {
  if (!input.active) {
    return createKumbhakaRadianceState();
  }

  let { stillHoldsCompleted, inHold, hadBreathNoise, holdElapsedSec, holdQuietSec, holdNoiseSec } =
    state;
  const isNewPhase = input.phaseKey !== state.phaseKey;
  const grace = input.graceSec ?? 0.65;

  if (isNewPhase && inHold) {
    if (holdElapsedSec >= 0.8 && (holdNoiseSec < 0.45 || holdQuietSec >= holdNoiseSec * 2)) {
      stillHoldsCompleted = Math.min(6, stillHoldsCompleted + 1);
    } else if (holdNoiseSec >= 0.75 && holdNoiseSec > holdQuietSec) {
      stillHoldsCompleted = Math.max(0, stillHoldsCompleted - 1);
    }
  }

  if (input.plannedPhase === 'hold') {
    const prevElapsed = !isNewPhase && inHold ? holdElapsedSec : 0;
    const prevQuiet = !isNewPhase && inHold ? holdQuietSec : 0;
    const prevNoise = !isNewPhase && inHold ? holdNoiseSec : 0;
    const safeDt =
      input.dt !== undefined
        ? Math.max(0, Math.min(0.25, input.dt))
        : Math.max(0, Math.min(0.25, input.stepElapsedSec - prevElapsed));

    holdElapsedSec = Math.max(prevElapsed, input.stepElapsedSec);
    holdQuietSec = prevQuiet;
    holdNoiseSec = prevNoise;

    if (input.stepElapsedSec >= grace) {
      if (input.liveState === 'inhaling' || input.liveState === 'exhaling') {
        holdNoiseSec += safeDt;
      } else if (input.liveState === 'quiet') {
        holdQuietSec += safeDt;
      }
    }

    hadBreathNoise = holdNoiseSec >= 0.45;
    inHold = true;
  } else {
    inHold = false;
    hadBreathNoise = false;
    holdElapsedSec = 0;
    holdQuietSec = 0;
    holdNoiseSec = 0;
  }

  const baseRadiance = Math.min(1, stillHoldsCompleted / 5);
  const liveBonus = inHold && !hadBreathNoise && holdElapsedSec >= grace ? 0.06 : 0;
  const radiance = Math.min(1, baseRadiance + liveBonus);

  return {
    phaseKey: input.phaseKey,
    inHold,
    hadBreathNoise,
    holdElapsedSec,
    holdQuietSec,
    holdNoiseSec,
    stillHoldsCompleted,
    radiance,
  };
}

export interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  radius: number;
  twinklePhase: number;
  twinkleSpeed: number;
  twinkleDepth: number;
  wanderAngle: number;
  wanderRate: number;
  colorIdx: number;
  nurtured: number;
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
  width?: number;
  height?: number;
  wanderBounds?: 'ring' | 'viewport';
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

export const SPARKLE_PALETTE_SIZE = 7;
export const SPARKLE_MAX_PARTICLES = 160;
export const SPARKLE_BLOOM_AGE = 0.45;
export const SPARKLE_MIN_LIFE = 1.6;
export const SPARKLE_MAX_LIFE = 24.0;
export const SPARKLE_COUNTER_DECAY_RATE = 1.15;
export const SPARKLE_COUNTER_LIFE_SHRINK = 0.85;

const INHALE_COLOR_POOL = [0, 3, 4, 5, 1, 0, 3] as const;
const EXHALE_COLOR_POOL = [1, 2, 6, 0, 5, 1, 2] as const;

export function stepSparkles(input: SparkleStepInput): SparkleStepOutput {
  const {
    dt,
    size,
    active,
    plannedPhase,
    breathSync,
    intensity,
    wanderBounds = 'ring',
    random = Math.random,
  } = input;

  const w = input.width ?? size;
  const h = input.height ?? size;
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
      : wanderBounds === 'viewport'
        ? Math.pow(isAlignedBreath ? 0.82 : 0.76, safeDt)
        : Math.pow(isAlignedBreath ? 0.72 : 0.55, safeDt);

  const cx = w / 2;
  const cy = h / 2;
  const outerBound = size * 0.47;
  const innerBound = size * 0.14;
  const containAccel = size * 0.06 * safeDt;
  const viewportMargin = 24;
  const maxSpeed = size * 0.14;

  const next: SparkleParticle[] = [];
  for (const p of input.particles) {
    let life = p.life;
    if (isAlignedBreath) {
      life = Math.min(
        SPARKLE_MAX_LIFE,
        p.life + (0.65 + warmth * 0.65 + clampedIntensity * 0.25) * safeDt,
      );
    } else if (isHoldAligned) {
      life = Math.min(SPARKLE_MAX_LIFE, p.life + 0.35 * safeDt);
    } else if (isCounter) {
      life = Math.max(SPARKLE_MIN_LIFE, p.life - SPARKLE_COUNTER_LIFE_SHRINK * safeDt);
    } else if (!active) {
      life = Math.min(p.life, Math.max(p.age, p.life - 4.5 * safeDt));
    }

    let age: number;
    if (isCounter) {
      age = p.age + safeDt * SPARKLE_COUNTER_DECAY_RATE;
    } else if (!active) {
      age = p.age + safeDt * 1.8;
    } else if (isAlignedBreath || isHoldAligned) {
      if (p.age < SPARKLE_BLOOM_AGE) {
        age = Math.min(SPARKLE_BLOOM_AGE, p.age + safeDt);
      } else if (p.age > SPARKLE_BLOOM_AGE) {
        age = Math.max(SPARKLE_BLOOM_AGE, p.age - safeDt * 1.8);
      } else {
        age = p.age;
      }
    } else {
      // Neutral breath turnarounds / nostril switches preserve stars indefinitely
      age = p.age < SPARKLE_BLOOM_AGE ? Math.min(SPARKLE_BLOOM_AGE, p.age + safeDt) : p.age;
    }

    if (age >= life) continue;

    let particleWarmth = p.warmth ?? 0;
    let nurtured = p.nurtured ?? 0;
    if (isAlignedBreath || isHoldAligned) {
      particleWarmth += (warmth - particleWarmth) * Math.min(1, safeDt * 0.8);
      nurtured = Math.min(1, nurtured + safeDt * (0.09 + warmth * 0.08));
    } else if (isCounter) {
      particleWarmth = Math.max(0, particleWarmth - safeDt * 1.2);
      nurtured = Math.max(0, nurtured - safeDt * 0.4);
    }

    const wanderAngle = (p.wanderAngle ?? 0) + (p.wanderRate ?? 0) * safeDt;
    let vx = p.vx * velDamp;
    let vy = p.vy * velDamp;

    if (wanderBounds === 'viewport') {
      if (!isHoldAligned) {
        const wanderAccel = size * 0.045 * safeDt;
        vx += Math.cos(wanderAngle) * wanderAccel;
        vy += Math.sin(wanderAngle) * wanderAccel;
      }
      const dxC = p.x - cx;
      const dyC = p.y - cy;
      const distC = Math.hypot(dxC, dyC);
      if (isAlignedBreath && distC > 1) {
        const breeze =
          plannedPhase === 'inhale'
            ? -size * 0.025 * safeDt
            : size * 0.03 * safeDt;
        vx += (dxC / distC) * breeze;
        vy += (dyC / distC) * breeze;
      }
      const x = p.x + vx * safeDt;
      const y = p.y + vy * safeDt;
      const marginPush = size * 0.09 * safeDt;
      if (x < viewportMargin) vx += marginPush;
      else if (x > w - viewportMargin) vx -= marginPush;
      if (y < viewportMargin) vy += marginPush;
      else if (y > h - viewportMargin) vy -= marginPush;

      const speed = Math.hypot(vx, vy);
      if (speed > maxSpeed) {
        const scale = maxSpeed / speed;
        vx *= scale;
        vy *= scale;
      }

      next.push({
        ...p,
        x,
        y,
        vx,
        vy,
        age,
        life,
        wanderAngle,
        nurtured,
        warmth: particleWarmth,
      });
    } else {
      if (!isHoldAligned) {
        const ringCurl = size * 0.02 * safeDt;
        vx += Math.cos(wanderAngle) * ringCurl;
        vy += Math.sin(wanderAngle) * ringCurl;
      }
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
        wanderAngle,
        nurtured,
        warmth: particleWarmth,
      });
    }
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
      const pool = isInhale ? INHALE_COLOR_POOL : EXHALE_COLOR_POOL;
      const colorIdx = pool[Math.floor(random() * pool.length) % pool.length];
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
        radius: 0.85 + random() * 1.05 + clampedIntensity * 0.25 + warmth * 0.25,
        twinklePhase: random() * Math.PI * 2,
        twinkleSpeed: 2.6 + random() * 4.2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: random() * Math.PI * 2,
        wanderRate: (random() - 0.5) * 2.8,
        colorIdx,
        nurtured: 0,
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
      const colorIdx =
        INHALE_COLOR_POOL[Math.floor(random() * INHALE_COLOR_POOL.length) % INHALE_COLOR_POOL.length];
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
        radius: 0.85 + random() * 0.95 + warmth * 0.22,
        twinklePhase: random() * Math.PI * 2,
        twinkleSpeed: 2.6 + random() * 4.2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: random() * Math.PI * 2,
        wanderRate: (random() - 0.5) * 2.8,
        colorIdx,
        nurtured: 0,
        kind: 'inhale',
        warmth,
      });
    }
  } else {
    spawnCarry = 0;
  }

  return { particles: next, spawnCarry };
}
