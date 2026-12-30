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

/** Deterministic FNV-1a 32-bit hash (inherited from the OG Factory/Bauhaus Lens). */
export function fnv1a32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic unit sample in [0, 1) derived from a 32-bit seed and salt. */
export function seededUnit(seed: number, salt = 0): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 0x1_0000_0000;
}

export interface PranaSeat {
  x: number;
  y: number;
  twinklePhase: number;
  /** Twinkle frequency in Hz (0.25–0.5 Hz = OG 2–4 s period). */
  twinkleFreq: number;
}

/**
 * Compute a deterministic constellation seat for a prana star so it stays
 * anchored in place rather than jumping on re-render. In viewport mode, keeps
 * a clean exclusion zone around the central candle flame / 3D posture figure.
 */
export function deterministicPranaSeat(
  seatKey: string,
  opts: {
    width: number;
    height: number;
    size: number;
    wanderBounds: 'ring' | 'viewport';
    kind: 'inhale' | 'exhale';
  },
): PranaSeat {
  const seed = fnv1a32(seatKey);
  const w = Math.max(80, opts.width);
  const h = Math.max(80, opts.height);
  const cx = w / 2;
  const cy = h / 2;
  const u0 = seededUnit(seed, 0);
  const u1 = seededUnit(seed, 1);
  const u2 = seededUnit(seed, 2);
  const u3 = seededUnit(seed, 3);
  const twinklePhase = u2 * Math.PI * 2;
  const twinkleFreq = 0.25 + u3 * 0.25;

  if (opts.wanderBounds === 'viewport') {
    const margin = 28;
    const minX = margin;
    const maxX = Math.max(margin + 1, w - margin);
    const minY = margin;
    const maxY = Math.max(margin + 1, h - margin);
    const exclusionR = Math.min(w, h) * 0.25;
    const halfSpanX = Math.max(40, (maxX - minX) / 2);
    const halfSpanY = Math.max(40, (maxY - minY) / 2);

    // Subtle left/right weighting by breath polarity while spanning the full sky
    const sideBias = opts.kind === 'inhale' ? -0.1 : 0.1;
    let x = cx;
    let y = cy;
    let found = false;
    for (let attempt = 0; attempt < 18; attempt++) {
      const rx = seededUnit(seed, 10 + attempt * 2);
      const ry = seededUnit(seed, 11 + attempt * 2);
      const rawX = minX + rx * (maxX - minX);
      const biasedX = Math.max(minX, Math.min(maxX, rawX + sideBias * halfSpanX * (1 - rx * 0.5)));
      const candY = minY + ry * (maxY - minY);
      if (Math.hypot(biasedX - cx, candY - cy) >= exclusionR) {
        x = biasedX;
        y = candY;
        found = true;
        break;
      }
    }
    if (!found) {
      const angle = u0 * Math.PI * 2;
      const radX = Math.min(halfSpanX, Math.max(exclusionR + 12, halfSpanX * (0.65 + u1 * 0.3)));
      const radY = Math.min(halfSpanY, Math.max(exclusionR + 12, halfSpanY * (0.65 + u1 * 0.3)));
      x = Math.max(minX, Math.min(maxX, cx + Math.cos(angle) * radX));
      y = Math.max(minY, Math.min(maxY, cy + Math.sin(angle) * radY));
    }
    return { x, y, twinklePhase, twinkleFreq };
  }

  const angle = u0 * Math.PI * 2;
  const dist = opts.size * (0.16 + u1 * 0.29);
  return {
    x: cx + Math.cos(angle) * dist,
    y: cy + Math.sin(angle) * dist,
    twinklePhase,
    twinkleFreq,
  };
}

/** OG 1×1 stationary breath-channel dust sparkle (liveness of the live mic signal). */
export interface SparkleDust {
  x: number;
  y: number;
  freq: number;
  phase: number;
  age: number;
  dyingAge: number | null;
  fadeOutMs: number;
}

/** OG 760 ms 8-pixel orbiting flight marking a completed aligned breath phase. */
export interface SparkleFlight {
  id: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  elapsedSec: number;
  durationSec: number;
  colorIdx: number;
  kumbhaka: boolean;
  seed: number;
}

/** OG 420 ms pixel-fragment dissolve emitted when a counter-decayed star expires. */
export interface SparkleDissolve {
  x: number;
  y: number;
  elapsedSec: number;
  durationSec: number;
  seed: number;
  scale: 2 | 3;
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
  /** Deterministic constellation anchor (defaults to x/y for legacy particles). */
  seatX?: number;
  seatY?: number;
  seatKey?: string;
  /** OG 0..0.82s morph-in progress. */
  morphAge?: number;
  /** 0..1 wash toward #8A8A8A grey during counter breathing. */
  greyWash?: number;
  /** True when seated from a silent Kumbhaka / high-iridescence phase. */
  kumbhakaBlessed?: boolean;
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
  phaseKey?: string;
  paused?: boolean;
  kumbhakaBlessed?: boolean;
  dust?: SparkleDust[];
  flights?: SparkleFlight[];
  dissolves?: SparkleDissolve[];
  seatSeq?: number;
  lastAlignedPhaseKey?: string;
  random?: () => number;
}

export interface SparkleStepOutput {
  particles: SparkleParticle[];
  spawnCarry: number;
  dust: SparkleDust[];
  flights: SparkleFlight[];
  dissolves: SparkleDissolve[];
  seatSeq: number;
  lastAlignedPhaseKey: string;
  motionFactor: number;
}

export const SPARKLE_PALETTE_SIZE = 7;
export const SPARKLE_MAX_PARTICLES = 160;
export const SPARKLE_BLOOM_AGE = 0.45;
export const SPARKLE_MIN_LIFE = 1.6;
export const SPARKLE_MAX_LIFE = 24.0;
export const SPARKLE_COUNTER_DECAY_RATE = 1.15;
export const SPARKLE_COUNTER_LIFE_SHRINK = 0.85;
export const SPARKLE_FLIGHT_DURATION_SEC = 0.76;
export const SPARKLE_DISSOLVE_DURATION_SEC = 0.42;
export const SPARKLE_DUST_FADE_IN_SEC = 0.5;
export const SPARKLE_DUST_FADE_OUT_MS = 1000;

const MAX_DISSOLVES = 16;
const MAX_FLIGHTS = 8;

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
    paused = false,
    kumbhakaBlessed = false,
    random = Math.random,
  } = input;

  const w = input.width ?? size;
  const h = input.height ?? size;
  const cx = w / 2;
  const cy = h / 2;

  const motionFactor = paused
    ? 0
    : !active
      ? 0.25
      : plannedPhase === 'hold'
        ? 0.45
        : plannedPhase === 'rest' || breathSync === 'neutral'
          ? 0.3
          : 1.0;

  let seatSeq = input.seatSeq ?? 0;
  let lastAlignedPhaseKey = input.lastAlignedPhaseKey ?? '';
  const prevDust = input.dust ?? [];
  const prevFlights = input.flights ?? [];
  const prevDissolves = input.dissolves ?? [];

  // OG halt/pause contract: freeze every mark at its last true state
  if (paused) {
    return {
      particles: input.particles,
      spawnCarry: input.spawnCarry,
      dust: prevDust,
      flights: prevFlights,
      dissolves: prevDissolves,
      seatSeq,
      lastAlignedPhaseKey,
      motionFactor: 0,
    };
  }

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

  const outerBound = size * 0.47;
  const innerBound = size * 0.14;
  const containAccel = size * 0.06 * safeDt;
  const viewportMargin = 24;
  const maxSpeed = size * 0.14;

  const nextDissolves: SparkleDissolve[] = [];
  for (const dis of prevDissolves) {
    const elapsedSec = dis.elapsedSec + safeDt;
    if (elapsedSec < dis.durationSec) {
      nextDissolves.push({ ...dis, elapsedSec });
    }
  }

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

    if (age >= life) {
      // OG 420 ms pixel-fragment dissolve when a star breaks off under counter breathing
      if (isCounter && nextDissolves.length < MAX_DISSOLVES) {
        const seedKey = p.seatKey ?? `${Math.round(p.x)}:${Math.round(p.y)}`;
        nextDissolves.push({
          x: p.x,
          y: p.y,
          elapsedSec: 0,
          durationSec: SPARKLE_DISSOLVE_DURATION_SEC,
          seed: fnv1a32(seedKey),
          scale: (p.nurtured ?? 0) >= 0.45 ? 3 : 2,
        });
      }
      continue;
    }

    let particleWarmth = p.warmth ?? 0;
    let nurtured = p.nurtured ?? 0;
    let greyWash = p.greyWash ?? 0;
    const morphAge = Math.min(1.2, (p.morphAge ?? 0.82) + safeDt);

    if (isAlignedBreath || isHoldAligned) {
      particleWarmth += (warmth - particleWarmth) * Math.min(1, safeDt * 0.8);
      nurtured = Math.min(1, nurtured + safeDt * (0.09 + warmth * 0.08));
      greyWash = Math.max(0, greyWash - safeDt * 2.2);
    } else if (isCounter) {
      particleWarmth = Math.max(0, particleWarmth - safeDt * 1.2);
      nurtured = Math.max(0, nurtured - safeDt * 0.4);
      greyWash = Math.min(1, greyWash + safeDt * 1.6);
    }

    const wanderAngle = (p.wanderAngle ?? 0) + (p.wanderRate ?? 0) * safeDt;
    let vx = p.vx * velDamp;
    let vy = p.vy * velDamp;

    // Gentle deterministic seat poise (less chaotic drift; freezes serenely on hold)
    const seatX = p.seatX;
    const seatY = p.seatY;
    const hasSeat = seatX !== undefined && seatY !== undefined;

    if (wanderBounds === 'viewport') {
      if (!isHoldAligned) {
        if (hasSeat) {
          const springK = isAlignedBreath ? 0.85 : 0.45;
          vx += (seatX - p.x) * springK * safeDt;
          vy += (seatY - p.y) * springK * safeDt;
          const poise = size * 0.012 * safeDt;
          vx += Math.cos(wanderAngle) * poise;
          vy += Math.sin(wanderAngle) * poise;
        } else {
          const wanderAccel = size * 0.045 * safeDt;
          vx += Math.cos(wanderAngle) * wanderAccel;
          vy += Math.sin(wanderAngle) * wanderAccel;
        }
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
        morphAge,
        greyWash,
      });
    } else {
      if (!isHoldAligned) {
        if (hasSeat) {
          const springK = 0.7;
          vx += (seatX - p.x) * springK * safeDt;
          vy += (seatY - p.y) * springK * safeDt;
        } else {
          const ringCurl = size * 0.02 * safeDt;
          vx += Math.cos(wanderAngle) * ringCurl;
          vy += Math.sin(wanderAngle) * ringCurl;
        }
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
        morphAge,
        greyWash,
      });
    }
  }

  // Step existing 760 ms 8-pixel arrival flights
  const nextFlights: SparkleFlight[] = [];
  for (const fl of prevFlights) {
    const elapsedSec = fl.elapsedSec + safeDt;
    if (elapsedSec < fl.durationSec) {
      nextFlights.push({ ...fl, elapsedSec });
    }
  }

  const activeCap = Math.round(36 + warmth * (SPARKLE_MAX_PARTICLES - 36));
  const phaseKey = input.phaseKey ?? '';

  // Trigger a deterministic OG 760 ms 8-pixel flight & morphed seat on aligned phase completion
  if (phaseKey !== '' && lastAlignedPhaseKey !== '' && phaseKey !== lastAlignedPhaseKey) {
    const kind: 'inhale' | 'exhale' = plannedPhase === 'exhale' ? 'inhale' : 'exhale';
    const pool = kind === 'inhale' ? INHALE_COLOR_POOL : EXHALE_COLOR_POOL;
    const seatKey = `flight:${lastAlignedPhaseKey}:${seatSeq}`;
    const seed = fnv1a32(seatKey);
    const colorIdx = pool[Math.floor(seededUnit(seed, 5) * pool.length) % pool.length];
    const seat = deterministicPranaSeat(seatKey, {
      width: w,
      height: h,
      size,
      wanderBounds,
      kind,
    });
    const launchAngle = seededUnit(seed, 6) * Math.PI * 2;
    const launchR = size * 0.14;
    if (nextFlights.length < MAX_FLIGHTS) {
      nextFlights.push({
        id: seatKey,
        startX: cx + Math.cos(launchAngle) * launchR,
        startY: cy + Math.sin(launchAngle) * launchR,
        targetX: seat.x,
        targetY: seat.y,
        elapsedSec: 0,
        durationSec: SPARKLE_FLIGHT_DURATION_SEC,
        colorIdx,
        kumbhaka: kumbhakaBlessed,
        seed,
      });
    }
    if (next.length < SPARKLE_MAX_PARTICLES) {
      next.push({
        x: seat.x,
        y: seat.y,
        vx: 0,
        vy: 0,
        age: 0,
        life: Math.min(SPARKLE_MAX_LIFE, 5.2 + warmth * 4.5),
        radius: 1.3 + warmth * 0.4,
        twinklePhase: seat.twinklePhase,
        twinkleSpeed: seat.twinkleFreq * Math.PI * 2,
        twinkleDepth: 0.48,
        wanderAngle: seat.twinklePhase,
        wanderRate: (seededUnit(seed, 7) - 0.5) * 1.4,
        colorIdx,
        nurtured: 0.28 + warmth * 0.25,
        kind,
        warmth,
        seatX: seat.x,
        seatY: seat.y,
        seatKey,
        morphAge: 0,
        greyWash: 0,
        kumbhakaBlessed,
      });
    }
    seatSeq += 1;
    lastAlignedPhaseKey = '';
  }

  if (phaseKey !== '' && (isAlignedBreath || isHoldAligned)) {
    lastAlignedPhaseKey = phaseKey;
  } else if (!active || isCounter) {
    lastAlignedPhaseKey = '';
  }

  let spawnCarry = input.spawnCarry;

  if (isAlignedBreath) {
    const spawnRate = 6 + clampedIntensity * 4 + warmth * 12;
    spawnCarry += spawnRate * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < activeCap; i++) {
      const isInhale = plannedPhase === 'inhale';
      const kind: 'inhale' | 'exhale' = isInhale ? 'inhale' : 'exhale';
      const pool = isInhale ? INHALE_COLOR_POOL : EXHALE_COLOR_POOL;
      const colorIdx = pool[Math.floor(random() * pool.length) % pool.length];
      const seatKey = `prana:${phaseKey || 'live'}:${seatSeq}`;
      seatSeq += 1;
      const seat = deterministicPranaSeat(seatKey, {
        width: w,
        height: h,
        size,
        wanderBounds,
        kind,
      });
      const angle = random() * Math.PI * 2;
      const dist = isInhale
        ? size * (0.4 + random() * 0.07)
        : size * (0.22 + random() * 0.1);
      const speed = size * (0.024 + random() * 0.024);
      const dir = isInhale ? -1 : 1;
      const tangent = (random() - 0.5) * size * 0.015;
      const life = Math.min(SPARKLE_MAX_LIFE, 2.8 + random() * 1.2 + warmth * 3.2);

      // In ring mode spawn near the breath ring; in viewport mode start right at the deterministic seat
      const startX = wanderBounds === 'viewport' ? seat.x : cx + Math.cos(angle) * dist;
      const startY = wanderBounds === 'viewport' ? seat.y : cy + Math.sin(angle) * dist;

      next.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed * dir - Math.sin(angle) * tangent,
        vy: Math.sin(angle) * speed * dir + Math.cos(angle) * tangent - size * 0.012,
        age: 0,
        life,
        radius: 0.85 + random() * 1.05 + clampedIntensity * 0.25 + warmth * 0.25,
        twinklePhase: seat.twinklePhase,
        twinkleSpeed: seat.twinkleFreq * Math.PI * 2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: random() * Math.PI * 2,
        wanderRate: (random() - 0.5) * 2.0,
        colorIdx,
        nurtured: 0,
        kind,
        warmth,
        seatX: wanderBounds === 'viewport' ? seat.x : undefined,
        seatY: wanderBounds === 'viewport' ? seat.y : undefined,
        seatKey,
        morphAge: 0.82,
        greyWash: 0,
        kumbhakaBlessed,
      });
    }
  } else if (isHoldAligned && next.length < 24) {
    spawnCarry += 10 * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < 24; i++) {
      const seatKey = `hold:${phaseKey || 'hold'}:${seatSeq}`;
      seatSeq += 1;
      const seat = deterministicPranaSeat(seatKey, {
        width: w,
        height: h,
        size,
        wanderBounds,
        kind: 'inhale',
      });
      const angle = random() * Math.PI * 2;
      const colorIdx =
        INHALE_COLOR_POOL[Math.floor(random() * INHALE_COLOR_POOL.length) % INHALE_COLOR_POOL.length];
      const dist = size * (0.33 + random() * 0.11);
      const drift = (random() - 0.5) * size * 0.01;
      const life = Math.min(SPARKLE_MAX_LIFE, 3.0 + random() * 1.2 + warmth * 2.5);

      next.push({
        x: wanderBounds === 'viewport' ? seat.x : cx + Math.cos(angle) * dist,
        y: wanderBounds === 'viewport' ? seat.y : cy + Math.sin(angle) * dist,
        vx: Math.cos(angle) * drift,
        vy: Math.sin(angle) * drift,
        age: 0,
        life,
        radius: 0.85 + random() * 0.95 + warmth * 0.22,
        twinklePhase: seat.twinklePhase,
        twinkleSpeed: seat.twinkleFreq * Math.PI * 2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: random() * Math.PI * 2,
        wanderRate: (random() - 0.5) * 1.4,
        colorIdx,
        nurtured: 0,
        kind: 'inhale',
        warmth,
        seatX: wanderBounds === 'viewport' ? seat.x : undefined,
        seatY: wanderBounds === 'viewport' ? seat.y : undefined,
        seatKey,
        morphAge: 0.82,
        greyWash: 0,
        kumbhakaBlessed: true,
      });
    }
  } else {
    spawnCarry = 0;
  }

  // Step OG 1×1 stationary breath-channel dust sparkles (live mic liveness)
  const dustTarget =
    active && (breathSync === 'aligned' || plannedPhase === 'pulse') && plannedPhase !== 'hold'
      ? Math.round(10 + clampedIntensity * 26)
      : 0;
  const nextDust: SparkleDust[] = [];
  let livingDustCount = 0;
  for (const d of prevDust) {
    const age = d.age + safeDt;
    let dyingAge = d.dyingAge;
    if (dyingAge !== null) {
      dyingAge += safeDt;
      if (dyingAge * 1000 >= d.fadeOutMs) continue;
      nextDust.push({ ...d, age, dyingAge });
    } else if (livingDustCount >= dustTarget) {
      // Excess dust fades smoothly over 1000 ms
      nextDust.push({ ...d, age, dyingAge: 0 });
    } else {
      livingDustCount += 1;
      nextDust.push({ ...d, age });
    }
  }
  while (livingDustCount < dustTarget) {
    const angle = random() * Math.PI * 2;
    const rad = size * (0.28 + random() * 0.19);
    nextDust.push({
      x: cx + Math.cos(angle) * rad,
      y: cy + Math.sin(angle) * rad,
      freq: 1.5 + random() * 2.5,
      phase: random() * Math.PI * 2,
      age: 0,
      dyingAge: null,
      fadeOutMs: SPARKLE_DUST_FADE_OUT_MS,
    });
    livingDustCount += 1;
  }

  return {
    particles: next,
    spawnCarry,
    dust: nextDust,
    flights: nextFlights,
    dissolves: nextDissolves,
    seatSeq,
    lastAlignedPhaseKey,
    motionFactor,
  };
}
