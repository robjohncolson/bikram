export type SparklePhase = 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest';
export type SparkleKind = 'inhale' | 'exhale' | 'hold' | 'pulse';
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
  levelDb?: number;
  snrDb?: number;
  recentBreathLevelDb?: number | null;
  recentBreathSnrDb?: number | null;
  /** True when DSP/timbre/neural filter classified frame sound as non-breath (speech/music/clink). */
  nonBreathAudio?: boolean;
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
    if (input.liveState === 'quiet' || input.nonBreathAudio === true) {
      alignedSec += safeDt;
    } else if (isBreathing && input.stepElapsedSec >= grace) {
      const droppedBelowBreath =
        typeof input.levelDb === 'number' &&
        Number.isFinite(input.levelDb) &&
        typeof input.recentBreathLevelDb === 'number' &&
        input.levelDb <= input.recentBreathLevelDb - 3.5;
      const weakAmbientRipple =
        typeof input.snrDb === 'number' &&
        Number.isFinite(input.snrDb) &&
        typeof input.recentBreathSnrDb === 'number' &&
        input.snrDb <= Math.min(5.5, input.recentBreathSnrDb * 0.45);
      if (droppedBelowBreath || weakAmbientRipple) {
        alignedSec += safeDt;
      } else {
        counterSec += safeDt;
      }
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
  holdDurationSec: number;
  holdQuietSec: number;
  holdNoiseSec: number;
  holdNoiseStreakSec: number;
  recentBreathLevelDb: number | null;
  recentBreathSnrDb: number | null;
  stillHoldsCompleted: number;
  radiance: number;
}

export interface KumbhakaRadianceInput {
  active: boolean;
  phaseKey: string;
  plannedPhase: SparklePhase;
  stepElapsedSec: number;
  stepDurationSec?: number;
  dt?: number;
  liveState: 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse' | null;
  levelDb?: number;
  snrDb?: number;
  graceSec?: number;
  /** True when DSP/timbre/neural filter classified frame sound as non-breath (speech/music/clink). */
  nonBreathAudio?: boolean;
}

export function createKumbhakaRadianceState(): KumbhakaRadianceState {
  return {
    phaseKey: '',
    inHold: false,
    hadBreathNoise: false,
    holdElapsedSec: 0,
    holdDurationSec: 0,
    holdQuietSec: 0,
    holdNoiseSec: 0,
    holdNoiseStreakSec: 0,
    recentBreathLevelDb: null,
    recentBreathSnrDb: null,
    stillHoldsCompleted: 0,
    radiance: 0,
  };
}

/**
 * Tracks consecutive breath-absent Kumbhaka holds using duration-scaled grace,
 * accumulated quiet vs. breath duration, and a relative loudness/SNR drop
 * against the user's own active breathing so steady background noise (such as
 * a vibration plate) does not disqualify an actual hold.
 */
export function stepKumbhakaRadiance(
  state: KumbhakaRadianceState,
  input: KumbhakaRadianceInput,
): KumbhakaRadianceState {
  if (!input.active) {
    return createKumbhakaRadianceState();
  }

  let {
    stillHoldsCompleted,
    inHold,
    hadBreathNoise,
    holdElapsedSec,
    holdDurationSec,
    holdQuietSec,
    holdNoiseSec,
    holdNoiseStreakSec,
    recentBreathLevelDb,
    recentBreathSnrDb,
  } = state;
  const isNewPhase = input.phaseKey !== state.phaseKey;

  if (isNewPhase && inHold) {
    const exitDur = Math.max(1.0, state.holdDurationSec || 4);
    const exitGrace = input.graceSec ?? Math.min(1.0, Math.max(0.35, exitDur * 0.28));
    const exitWindow = Math.max(0.6, exitDur - exitGrace);
    const minElapsed = Math.min(0.8, exitDur * 0.6);
    const minQuietToCount = Math.min(0.6, exitWindow * 0.45);
    const minNoiseToPenalize = Math.min(1.1, exitWindow * 0.65);

    if (
      holdElapsedSec >= minElapsed &&
      holdQuietSec >= minQuietToCount &&
      holdQuietSec >= holdNoiseSec
    ) {
      stillHoldsCompleted = stillHoldsCompleted + 1;
    } else if (holdNoiseSec >= minNoiseToPenalize && holdNoiseSec > holdQuietSec * 1.5) {
      stillHoldsCompleted = Math.max(0, stillHoldsCompleted - 1);
    }
  }

  const holdDur = Math.max(1.0, input.stepDurationSec ?? 4);
  const grace = input.graceSec ?? Math.min(1.0, Math.max(0.35, holdDur * 0.28));

  if (
    (input.plannedPhase === 'inhale' || input.plannedPhase === 'exhale') &&
    (input.liveState === 'inhaling' || input.liveState === 'exhaling')
  ) {
    if (
      typeof input.levelDb === 'number' &&
      Number.isFinite(input.levelDb) &&
      (input.snrDb === undefined || input.snrDb >= 4)
    ) {
      recentBreathLevelDb =
        recentBreathLevelDb === null
          ? input.levelDb
          : recentBreathLevelDb * 0.92 + input.levelDb * 0.08;
    }
    if (typeof input.snrDb === 'number' && Number.isFinite(input.snrDb) && input.snrDb >= 4) {
      recentBreathSnrDb =
        recentBreathSnrDb === null
          ? input.snrDb
          : recentBreathSnrDb * 0.92 + input.snrDb * 0.08;
    }
  }

  if (input.plannedPhase === 'hold') {
    const prevElapsed = !isNewPhase && inHold ? holdElapsedSec : 0;
    const prevDur = !isNewPhase && inHold ? holdDurationSec : 0;
    const prevQuiet = !isNewPhase && inHold ? holdQuietSec : 0;
    const prevNoise = !isNewPhase && inHold ? holdNoiseSec : 0;
    const prevStreak = !isNewPhase && inHold ? holdNoiseStreakSec : 0;
    const safeDt =
      input.dt !== undefined
        ? Math.max(0, Math.min(0.25, input.dt))
        : Math.max(0, Math.min(0.25, input.stepElapsedSec - prevElapsed));

    holdElapsedSec = Math.max(prevElapsed, input.stepElapsedSec);
    holdDurationSec = Math.max(prevDur, holdDur);
    holdQuietSec = prevQuiet;
    holdNoiseSec = prevNoise;
    holdNoiseStreakSec = prevStreak;

    if (input.stepElapsedSec >= grace) {
      if (input.liveState === 'quiet' || input.nonBreathAudio === true) {
        holdNoiseStreakSec = 0;
        holdQuietSec += safeDt;
      } else if (input.liveState === 'inhaling' || input.liveState === 'exhaling') {
        const droppedBelowBreath =
          typeof input.levelDb === 'number' &&
          Number.isFinite(input.levelDb) &&
          recentBreathLevelDb !== null &&
          input.levelDb <= recentBreathLevelDb - 3.5;
        const weakAmbientRipple =
          typeof input.snrDb === 'number' &&
          Number.isFinite(input.snrDb) &&
          recentBreathSnrDb !== null &&
          input.snrDb <= Math.min(5.5, recentBreathSnrDb * 0.45);
        if (droppedBelowBreath || weakAmbientRipple) {
          holdNoiseStreakSec = 0;
          holdQuietSec += safeDt;
        } else {
          // Reject brief < 0.22 s café clinks/impulses while preserving full duration of continuous breaths
          const wasConfirmed = holdNoiseStreakSec >= 0.22;
          holdNoiseStreakSec += safeDt;
          if (wasConfirmed) {
            holdNoiseSec += safeDt;
          } else if (holdNoiseStreakSec >= 0.22) {
            holdNoiseSec += holdNoiseStreakSec;
          }
        }
      }
    }

    hadBreathNoise = holdNoiseSec > holdQuietSec + 0.35 && holdNoiseSec >= 0.45;
    inHold = true;
  } else {
    inHold = false;
    hadBreathNoise = false;
    holdElapsedSec = 0;
    holdDurationSec = 0;
    holdQuietSec = 0;
    holdNoiseSec = 0;
    holdNoiseStreakSec = 0;
  }

  const baseRadiance = Math.min(1, stillHoldsCompleted / 4);
  const activeWindow = Math.max(0.6, (holdDurationSec || holdDur) - grace);
  const rampSec = Math.max(0.8, Math.min(1.8, activeWindow * 0.7));
  const liveBonus =
    inHold && !hadBreathNoise && holdQuietSec > 0
      ? Math.min(1, holdQuietSec / rampSec) * 0.1
      : 0;
  const radiance = Math.min(1, baseRadiance + liveBonus);

  return {
    phaseKey: input.phaseKey,
    inHold,
    hadBreathNoise,
    holdElapsedSec,
    holdDurationSec,
    holdQuietSec,
    holdNoiseSec,
    holdNoiseStreakSec,
    recentBreathLevelDb,
    recentBreathSnrDb,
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
    kind: SparkleKind;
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
    const sideBias = opts.kind === 'inhale' ? -0.1 : opts.kind === 'exhale' ? 0.1 : 0;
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
  kind: SparkleKind;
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

export interface PoseSolarizeState {
  phaseKey: string;
  sawAligned: boolean;
  sawCounter: boolean;
  alignedPhases: number;
  radiance: number;
}

export function createPoseSolarizeState(): PoseSolarizeState {
  return {
    phaseKey: '',
    sawAligned: false,
    sawCounter: false,
    alignedPhases: 0,
    radiance: 0,
  };
}

/**
 * Slower solarization ramp for 26 & 2 poses so stars have time to accumulate
 * before the room starts turning bright pearl: the first 8 aligned phases
 * (4 breaths) remain dark, and phases 9–22 ease smoothly to full radiance.
 */
export function stepPoseSolarize(
  state: PoseSolarizeState,
  input: { active: boolean; phaseKey: string; breathSync: SparkleSync },
): PoseSolarizeState {
  if (!input.active) {
    return createPoseSolarizeState();
  }

  let { alignedPhases, sawAligned, sawCounter } = state;

  if (input.phaseKey !== state.phaseKey) {
    if (state.phaseKey !== '') {
      if (state.sawAligned) {
        alignedPhases = Math.min(22, state.alignedPhases + 1);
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
  const radiance = effectiveCount <= 8 ? 0 : Math.min(1, (effectiveCount - 8) / 14);

  return {
    phaseKey: input.phaseKey,
    sawAligned,
    sawCounter,
    alignedPhases,
    radiance,
  };
}

export const PRANA_BASE_FREQ_HZ = 432;

/**
 * Octave-folded rational harmonics of 432 Hz (all cleanly below 30 Hz Nyquist
 * for 60 Hz+ displays so every star vibrates at a true harmonic visually).
 */
export const PRANA_HARMONIC_432_HZ = [
  432 / 128, // 3.375 Hz   (1:1)
  (432 * 9) / (8 * 128), // 3.796875 Hz (9:8)
  (432 * 5) / (4 * 128), // 4.21875 Hz  (5:4)
  (432 * 4) / (3 * 128), // 4.5 Hz      (4:3)
  (432 * 3) / (2 * 128), // 5.0625 Hz   (3:2)
  (432 * 5) / (3 * 128), // 5.625 Hz    (5:3)
  432 / 64, // 6.75 Hz     (2:1)
  (432 * 5) / (4 * 64), // 8.4375 Hz   (5:2)
  (432 * 3) / (2 * 64), // 10.125 Hz   (3:1)
  432 / 32, // 13.5 Hz     (4:1)
] as const;

const HARMONIC_RATIO_Y = [1, 1.5, 4 / 3, 1.25] as const;

/**
 * Progressive 432 Hz harmonic tier: starts on the lowest harmonic (3.375 Hz)
 * for Kumbhaka #1 and steps upward as retention continues, while `focusScale`
 * narrows bit by bit to convey deepening concentration.
 */
export function harmonicTier432(holdTier: number): {
  tier: number;
  freqHz: number;
  focusScale: number;
} {
  const tier = Math.max(0, Math.min(PRANA_HARMONIC_432_HZ.length - 1, Math.floor(holdTier)));
  const freqHz = PRANA_HARMONIC_432_HZ[tier];
  const focusScale = Math.pow(PRANA_HARMONIC_432_HZ[0] / freqHz, 0.9);
  return { tier, freqHz, focusScale };
}

/** Deterministic Lissajous phase/ratio paired with the current progressive 432 Hz harmonic tier. */
export function starHarmonic432(
  seed: number,
  holdTier = 0,
): {
  freqHz: number;
  ratioY: number;
  phaseX: number;
  phaseY: number;
  focusScale: number;
} {
  const { freqHz, focusScale } = harmonicTier432(holdTier);
  const ratioIdx = Math.floor(seededUnit(seed, 72) * HARMONIC_RATIO_Y.length) % HARMONIC_RATIO_Y.length;
  return {
    freqHz,
    ratioY: HARMONIC_RATIO_Y[ratioIdx],
    phaseX: seededUnit(seed, 73) * Math.PI * 2,
    phaseY: seededUnit(seed, 74) * Math.PI * 2,
    focusScale,
  };
}

/**
 * Evaluates a star's calm harmonic twinkle at the current progressive 432 Hz
 * ladder tier (zero positional shaking). The lowest harmonic starts with a deep
 * luminous swell; higher tiers tighten into a faster, more focused shimmer.
 */
export function evalStarHarmonicTwinkle(
  seed: number,
  timeSec: number,
  holdCharge: number,
  holdTier = 0,
): { freqHz: number; focusScale: number; wave: number; glint: number; depth: number } {
  const h = starHarmonic432(seed, holdTier);
  const w1 = 0.5 + 0.5 * Math.sin(timeSec * h.freqHz * Math.PI * 2 + h.phaseX);
  const w2 = 0.5 + 0.5 * Math.sin(timeSec * h.freqHz * h.ratioY * Math.PI * 2 + h.phaseY);
  const wave = 0.65 * w1 + 0.35 * w2;
  const glint = Math.pow(wave, 3.8);
  const depth = (0.35 + 0.5 * h.focusScale) * Math.min(1, 0.35 + Math.max(0, holdCharge) * 0.65);
  return { freqHz: h.freqHz, focusScale: h.focusScale, wave, glint, depth };
}

export interface FractalSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 0 = star backbone (MST + outer closures), 1..3 = recursive Koch/Sierpinski folds */
  depth: number;
}

export interface FractalVertex {
  x: number;
  y: number;
  depth: number;
}

export interface KumbhakaFractal {
  segments: FractalSegment[];
  vertices: FractalVertex[];
  maxDepth: number;
}

const MAX_FRACTAL_ANCHORS = 24;
const MAX_FRACTAL_SEGMENTS = 420;

/**
 * Computes a real-time self-similar Koch / Sierpinski fractal pattern anchored
 * directly on the living stars' positions at the start of a Kumbhaka hold.
 * All living stars are exact depth-0 vertices; recursive triangular folds
 * unfold outward away from the central hyperbolic tree within a strict
 * mobile-friendly segment budget.
 */
export function buildKumbhakaFractal(
  stars: readonly { x: number; y: number }[],
  opts: { width: number; height: number; seed: number; holdTier?: number },
): KumbhakaFractal {
  if (stars.length === 0) {
    return { segments: [], vertices: [], maxDepth: 0 };
  }

  const w = Math.max(80, opts.width);
  const h = Math.max(80, opts.height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const minDim = Math.min(w, h);
  const seed = opts.seed >>> 0;

  const anchors: { x: number; y: number }[] = stars
    .slice(0, MAX_FRACTAL_ANCHORS)
    .map((s) => ({ x: s.x, y: s.y }));

  // Ensure even 1–2 early stars anchor a genuine polygon fractal passing through them
  if (anchors.length < 3) {
    const ringR = minDim * 0.34;
    const baseAngle = Math.atan2(anchors[0].y - cy, anchors[0].x - cx);
    const targetCount = 4;
    for (let i = anchors.length; i < targetCount; i++) {
      const a = baseAngle + (i / targetCount) * Math.PI * 2;
      anchors.push({
        x: Math.max(18, Math.min(w - 18, cx + Math.cos(a) * ringR)),
        y: Math.max(18, Math.min(h - 18, cy + Math.sin(a) * ringR)),
      });
    }
  }

  const n = anchors.length;
  const segments: FractalSegment[] = [];
  const vertices: FractalVertex[] = [];
  const usedPairs = new Set<string>();
  const pairKey = (i: number, j: number) => (i < j ? `${i}:${j}` : `${j}:${i}`);

  // Depth 0 backbone: Prim's Euclidean Minimum Spanning Tree connecting every anchor
  const inTree = new Uint8Array(n);
  inTree[0] = 1;
  for (let added = 1; added < n; added++) {
    let bestI = -1;
    let bestJ = -1;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i]) continue;
      for (let j = 0; j < n; j++) {
        if (inTree[j]) continue;
        const d = Math.hypot(anchors[i].x - anchors[j].x, anchors[i].y - anchors[j].y);
        if (d < bestDist) {
          bestDist = d;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI >= 0 && bestJ >= 0) {
      inTree[bestJ] = 1;
      usedPairs.add(pairKey(bestI, bestJ));
      segments.push({
        x1: anchors[bestI].x,
        y1: anchors[bestI].y,
        x2: anchors[bestJ].x,
        y2: anchors[bestJ].y,
        depth: 0,
      });
    }
  }

  // Add a few shortest non-MST closures outside the center exclusion ring to form crisp polygons
  const closureCandidates: { i: number; j: number; d: number }[] = [];
  const exclR = minDim * 0.22;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (usedPairs.has(pairKey(i, j))) continue;
      const mx = (anchors[i].x + anchors[j].x) * 0.5;
      const my = (anchors[i].y + anchors[j].y) * 0.5;
      if (Math.hypot(mx - cx, my - cy) < exclR) continue;
      closureCandidates.push({
        i,
        j,
        d: Math.hypot(anchors[i].x - anchors[j].x, anchors[i].y - anchors[j].y),
      });
    }
  }
  closureCandidates.sort((a, b) => a.d - b.d);
  const maxClosures = Math.min(6, Math.max(1, Math.floor(n / 2)));
  for (let k = 0; k < closureCandidates.length && k < maxClosures; k++) {
    const c = closureCandidates[k];
    segments.push({
      x1: anchors[c.i].x,
      y1: anchors[c.i].y,
      x2: anchors[c.j].x,
      y2: anchors[c.j].y,
      depth: 0,
    });
  }

  // Depths 1..3: outward-facing self-similar Koch + Sierpinski medial chord subdivision
  const heightRatio = 0.24 + seededUnit(seed, 3) * 0.1; // ~0.24–0.34 (equilateral Koch ≈ 0.289)
  let frontier: FractalSegment[] = [...segments];
  let maxDepth = 0;

  for (let depth = 1; depth <= 3; depth++) {
    if (segments.length >= MAX_FRACTAL_SEGMENTS) break;
    const nextFrontier: FractalSegment[] = [];

    for (const seg of frontier) {
      if (segments.length >= MAX_FRACTAL_SEGMENTS) break;
      const dx = seg.x2 - seg.x1;
      const dy = seg.y2 - seg.y1;
      const len = Math.hypot(dx, dy);
      if (len < 14) continue;

      const p1x = seg.x1 + dx / 3;
      const p1y = seg.y1 + dy / 3;
      const p2x = seg.x1 + (dx * 2) / 3;
      const p2y = seg.y1 + (dy * 2) / 3;
      const mx = (seg.x1 + seg.x2) * 0.5;
      const my = (seg.y1 + seg.y2) * 0.5;

      // Orient normal outward away from center so folds blossom around the tree
      let nx = -dy / len;
      let ny = dx / len;
      if (nx * (mx - cx) + ny * (my - cy) < 0) {
        nx = -nx;
        ny = -ny;
      }
      const peakX = Math.max(8, Math.min(w - 8, mx + nx * len * heightRatio));
      const peakY = Math.max(8, Math.min(h - 8, my + ny * len * heightRatio));

      const koch: FractalSegment[] = [
        { x1: seg.x1, y1: seg.y1, x2: p1x, y2: p1y, depth },
        { x1: p1x, y1: p1y, x2: peakX, y2: peakY, depth },
        { x1: peakX, y1: peakY, x2: p2x, y2: p2y, depth },
        { x1: p2x, y1: p2y, x2: seg.x2, y2: seg.y2, depth },
      ];
      for (const ks of koch) {
        if (segments.length >= MAX_FRACTAL_SEGMENTS) break;
        segments.push(ks);
        nextFrontier.push(ks);
      }

      // Sierpinski medial chord closing the raised equilateral triangle on depths 1 & 2
      if (depth <= 2 && segments.length < MAX_FRACTAL_SEGMENTS) {
        segments.push({ x1: p1x, y1: p1y, x2: p2x, y2: p2y, depth });
      }

      vertices.push({ x: peakX, y: peakY, depth });
      if (depth === 1) {
        vertices.push({ x: p1x, y: p1y, depth }, { x: p2x, y: p2y, depth });
      }
      maxDepth = depth;
    }

    frontier = nextFrontier;
  }

  return { segments, vertices, maxDepth };
}

/**
 * Ghost-trail visibility multiplier: full trails while stars wander during
 * breathing, retracting smoothly during Kumbhaka retention as stars focus.
 */
export function computeTrailStrength(holdCharge: number, greyWash = 0): number {
  const holdFade = Math.max(0, 1 - Math.min(1, Math.max(0, holdCharge)) * 0.88);
  const washFade = Math.max(0, 1 - Math.min(1, Math.max(0, greyWash)) * 0.7);
  return holdFade * washFade;
}

/**
 * Tracks an unbounded expansion & harmonic-amplitude charge across existing
 * prana stars during confirmed still Kumbhaka holds (no ceiling — keeps
 * expanding until the breath is exhaled). Freezes on pause, holds steady on
 * neutral grace flickers, collapses rapidly on counter, and relaxes cleanly
 * back to 0 on exhale/rest/inactive.
 */
export function stepHoldCharge(
  current: number,
  input: {
    active: boolean;
    paused?: boolean;
    plannedPhase: SparklePhase;
    breathSync: SparkleSync;
    dt: number;
  },
): number {
  if (input.paused) return current;
  const safeDt = Math.max(0, Math.min(0.1, input.dt));
  if (input.active && input.plannedPhase === 'hold' && input.breathSync === 'aligned') {
    return current + safeDt / 2.2;
  }
  if (input.active && input.plannedPhase === 'hold' && input.breathSync === 'neutral') {
    return current;
  }
  if (input.breathSync === 'counter') {
    return Math.max(0, current * Math.exp(-4.2 * safeDt) - safeDt * 1.4);
  }
  return Math.max(0, current * Math.exp(-2.6 * safeDt) - safeDt * 0.9);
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
  dustSeq?: number;
  lastAlignedPhaseKey?: string;
  lastAlignedKind?: SparkleKind;
  random?: () => number;
}

export interface SparkleStepOutput {
  particles: SparkleParticle[];
  spawnCarry: number;
  dust: SparkleDust[];
  flights: SparkleFlight[];
  dissolves: SparkleDissolve[];
  seatSeq: number;
  dustSeq: number;
  lastAlignedPhaseKey: string;
  lastAlignedKind: SparkleKind;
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
export const SPARKLE_BROWNIAN_LEASH_PX = 28;

const MAX_FLIGHTS = 8;

const INHALE_COLOR_POOL = [0, 3, 4, 5, 1, 0, 3] as const;
const EXHALE_COLOR_POOL = [1, 2, 6, 0, 5, 1, 2] as const;
const HOLD_COLOR_POOL = [5, 0, 3, 1, 5, 4, 0] as const;
const PULSE_COLOR_POOL = [6, 1, 2, 0, 6, 1, 2] as const;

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
    : plannedPhase === 'rest' || !active
      ? 0.5
      : plannedPhase === 'hold'
        ? 0.45
        : breathSync === 'neutral'
          ? 0.35
          : 1.0;

  let seatSeq = input.seatSeq ?? 0;
  let dustSeq = input.dustSeq ?? 0;
  let lastAlignedPhaseKey = input.lastAlignedPhaseKey ?? '';
  let lastAlignedKind: SparkleKind = input.lastAlignedKind ?? 'inhale';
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
      dustSeq,
      lastAlignedPhaseKey,
      lastAlignedKind,
      motionFactor: 0,
    };
  }

  const safeDt = Math.max(0, Math.min(0.1, dt));
  const clampedIntensity = Math.max(0, Math.min(1, intensity));
  const warmth = Math.max(0, Math.min(1, input.warmth ?? 0));
  const isRest = plannedPhase === 'rest';
  const isAlignedBreath =
    active &&
    breathSync === 'aligned' &&
    (plannedPhase === 'inhale' || plannedPhase === 'exhale');
  const isHoldAligned = active && plannedPhase === 'hold' && breathSync === 'aligned';
  const isPulseAligned = active && plannedPhase === 'pulse' && breathSync === 'aligned';
  const isCounter = active && !isRest && breathSync === 'counter';
  const isQuietOut = !active || isRest;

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
    if (isAlignedBreath || isPulseAligned) {
      life = Math.min(
        SPARKLE_MAX_LIFE,
        p.life + (0.65 + warmth * 0.65 + clampedIntensity * 0.25) * safeDt,
      );
    } else if (isHoldAligned) {
      life = Math.min(SPARKLE_MAX_LIFE, p.life + 0.35 * safeDt);
    } else if (isCounter) {
      life = Math.max(SPARKLE_MIN_LIFE, p.life - SPARKLE_COUNTER_LIFE_SHRINK * safeDt);
    } else if (isQuietOut) {
      life = Math.min(p.life, Math.max(p.age, p.life - 4.5 * safeDt));
    }

    let age: number;
    if (isCounter) {
      age = p.age + safeDt * SPARKLE_COUNTER_DECAY_RATE;
    } else if (isQuietOut) {
      age = p.age + safeDt * 1.8;
    } else if (isAlignedBreath || isHoldAligned || isPulseAligned) {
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
      // OG 420 ms pixel-fragment dissolve on every counter expiry or quiet rest/finish clear
      if (isCounter || isQuietOut) {
        const seedKey = p.seatKey ?? `${Math.round(p.x)}:${Math.round(p.y)}`;
        nextDissolves.push({
          x: p.seatX ?? p.x,
          y: p.seatY ?? p.y,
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

    if (isAlignedBreath || isHoldAligned || isPulseAligned) {
      particleWarmth += (warmth - particleWarmth) * Math.min(1, safeDt * 0.8);
      nurtured = Math.min(1, nurtured + safeDt * (0.09 + warmth * 0.08));
      greyWash = Math.max(0, greyWash - safeDt * 2.2);
    } else if (isCounter) {
      particleWarmth = Math.max(0, particleWarmth - safeDt * 1.2);
      nurtured = Math.max(0, nurtured - safeDt * 0.4);
      greyWash = Math.min(1, greyWash + safeDt * 1.6);
    }

    // Tethered 2D Ornstein–Uhlenbeck Brownian drift around the deterministic seat anchor.
    // Kumbhaka holds and quiet rest stay calm (zero Brownian agitation, damping any coast).
    const seatX = p.seatX ?? p.x;
    const seatY = p.seatY ?? p.y;
    const brownianSigma = isAlignedBreath || isPulseAligned
      ? 28 + clampedIntensity * 24 + warmth * 16
      : isCounter
        ? 20
        : isHoldAligned || isQuietOut || plannedPhase === 'hold'
          ? 0
          : active && !isRest
            ? 12
            : 0;
    const kickScale = brownianSigma * Math.sqrt(safeDt);
    const kickX = brownianSigma > 0 ? (random() - 0.5) * 2 * kickScale : 0;
    const kickY = brownianSigma > 0 ? (random() - 0.5) * 2 * kickScale : 0;
    const kSpring = isHoldAligned || isQuietOut ? 0 : 0.9;
    const dxSeat = p.x - seatX;
    const dySeat = p.y - seatY;
    const drag = Math.exp(-(isHoldAligned || isQuietOut ? 5.5 : 2.1) * safeDt);
    let vx = (p.vx - dxSeat * kSpring * safeDt) * drag + kickX;
    let vy = (p.vy - dySeat * kSpring * safeDt) * drag + kickY;
    if (brownianSigma === 0 && Math.hypot(vx, vy) < 0.05) {
      vx = 0;
      vy = 0;
    }

    let x = p.x + vx * safeDt;
    let y = p.y + vy * safeDt;

    // Soft circular leash keeps wandering stars anchored to their constellation seat
    const leash = wanderBounds === 'viewport' ? SPARKLE_BROWNIAN_LEASH_PX : Math.max(10, size * 0.07);
    const offX = x - seatX;
    const offY = y - seatY;
    const offDist = Math.hypot(offX, offY);
    if (offDist > leash) {
      const s = leash / offDist;
      x = seatX + offX * s;
      y = seatY + offY * s;
      vx *= 0.5;
      vy *= 0.5;
    }

    if (wanderBounds === 'viewport') {
      const margin = 22;
      x = Math.max(margin, Math.min(Math.max(margin, w - margin), x));
      y = Math.max(margin, Math.min(Math.max(margin, h - margin), y));
      const exclusionR = Math.min(w, h) * 0.23;
      const exX = x - cx;
      const exY = y - cy;
      const exDist = Math.hypot(exX, exY);
      if (exDist > 0.001 && exDist < exclusionR) {
        const push = exclusionR / exDist;
        x = cx + exX * push;
        y = cy + exY * push;
        vx *= 0.5;
        vy *= 0.5;
      }
    }

    next.push({
      ...p,
      x,
      y,
      seatX,
      seatY,
      vx,
      vy,
      age,
      life,
      nurtured,
      warmth: particleWarmth,
      morphAge,
      greyWash,
    });
  }

  // Step existing 760 ms 8-pixel arrival flights on the unified wall clock
  const nextFlights: SparkleFlight[] = [];
  for (const fl of prevFlights) {
    const elapsedSec = fl.elapsedSec + safeDt;
    if (elapsedSec < fl.durationSec) {
      nextFlights.push({ ...fl, elapsedSec });
    }
  }

  const phaseKey = input.phaseKey ?? '';

  // Seat the just-finished aligned phase BEFORE rest/finish clears lastAlignedPhaseKey
  // so the final inhale/hold/exhale/pulse still earns its flight and mark.
  if (
    lastAlignedPhaseKey !== '' &&
    (isQuietOut || (phaseKey !== '' && phaseKey !== lastAlignedPhaseKey))
  ) {
    const finishedKind = lastAlignedKind;
    const pool =
      finishedKind === 'inhale'
        ? INHALE_COLOR_POOL
        : finishedKind === 'exhale'
          ? EXHALE_COLOR_POOL
          : finishedKind === 'hold'
            ? HOLD_COLOR_POOL
            : PULSE_COLOR_POOL;
    const blessed = finishedKind === 'hold' || kumbhakaBlessed;
    const seatKey = `flight:${lastAlignedPhaseKey}:${seatSeq}`;
    const seed = fnv1a32(seatKey);
    const colorIdx = pool[Math.floor(seededUnit(seed, 5) * pool.length) % pool.length];
    const seat = deterministicPranaSeat(seatKey, {
      width: w,
      height: h,
      size,
      wanderBounds,
      kind: finishedKind,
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
        kumbhaka: blessed,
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
        wanderRate: 0,
        colorIdx,
        nurtured: 0.28 + warmth * 0.25,
        kind: finishedKind,
        warmth,
        seatX: seat.x,
        seatY: seat.y,
        seatKey,
        morphAge: 0,
        greyWash: 0,
        kumbhakaBlessed: blessed,
      });
    }
    seatSeq += 1;
    lastAlignedPhaseKey = '';
  }

  if (
    !isQuietOut &&
    phaseKey !== '' &&
    (isAlignedBreath || isHoldAligned || isPulseAligned)
  ) {
    lastAlignedPhaseKey = phaseKey;
    lastAlignedKind = plannedPhase;
  } else if (isQuietOut || isCounter) {
    lastAlignedPhaseKey = '';
  }

  // Strictly one job per mark: when phaseKey is present, ONLY phase-completion flights seat new stars
  // (no competing 6–22/sec spray). Legacy callers omitting phaseKey get a sparse, pinned fallback.
  let spawnCarry = input.spawnCarry;
  if (phaseKey !== '') {
    spawnCarry = 0;
  } else if (isAlignedBreath) {
    const activeCap = Math.min(SPARKLE_MAX_PARTICLES, Math.round(12 + warmth * 20));
    const spawnRate = 1.2 + clampedIntensity * 0.8 + warmth * 1.2;
    spawnCarry += spawnRate * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < activeCap; i++) {
      const isInhale = plannedPhase === 'inhale';
      const kind: 'inhale' | 'exhale' = isInhale ? 'inhale' : 'exhale';
      const pool = isInhale ? INHALE_COLOR_POOL : EXHALE_COLOR_POOL;
      const colorIdx = pool[Math.floor(random() * pool.length) % pool.length];
      const seatKey = `prana:legacy:${seatSeq}`;
      seatSeq += 1;
      const seat = deterministicPranaSeat(seatKey, {
        width: w,
        height: h,
        size,
        wanderBounds,
        kind,
      });
      const life = Math.min(SPARKLE_MAX_LIFE, 3.2 + random() * 1.2 + warmth * 3.2);

      next.push({
        x: seat.x,
        y: seat.y,
        vx: 0,
        vy: 0,
        age: 0,
        life,
        radius: 0.85 + random() * 1.05 + clampedIntensity * 0.25 + warmth * 0.25,
        twinklePhase: seat.twinklePhase,
        twinkleSpeed: seat.twinkleFreq * Math.PI * 2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: seat.twinklePhase,
        wanderRate: 0,
        colorIdx,
        nurtured: 0,
        kind,
        warmth,
        seatX: seat.x,
        seatY: seat.y,
        seatKey,
        morphAge: 0.82,
        greyWash: 0,
        kumbhakaBlessed,
      });
    }
  } else if (isHoldAligned && next.length < 12) {
    spawnCarry += 4 * safeDt;
    const count = Math.floor(spawnCarry);
    spawnCarry -= count;

    for (let i = 0; i < count && next.length < 12; i++) {
      const seatKey = `hold:legacy:${seatSeq}`;
      seatSeq += 1;
      const seat = deterministicPranaSeat(seatKey, {
        width: w,
        height: h,
        size,
        wanderBounds,
        kind: 'hold',
      });
      const colorIdx =
        HOLD_COLOR_POOL[Math.floor(random() * HOLD_COLOR_POOL.length) % HOLD_COLOR_POOL.length];
      const life = Math.min(SPARKLE_MAX_LIFE, 3.0 + random() * 1.2 + warmth * 2.5);

      next.push({
        x: seat.x,
        y: seat.y,
        vx: 0,
        vy: 0,
        age: 0,
        life,
        radius: 0.85 + random() * 0.95 + warmth * 0.22,
        twinklePhase: seat.twinklePhase,
        twinkleSpeed: seat.twinkleFreq * Math.PI * 2,
        twinkleDepth: 0.45 + random() * 0.37,
        wanderAngle: seat.twinklePhase,
        wanderRate: 0,
        colorIdx,
        nurtured: 0,
        kind: 'hold',
        warmth,
        seatX: seat.x,
        seatY: seat.y,
        seatKey,
        morphAge: 0.82,
        greyWash: 0,
        kumbhakaBlessed: true,
      });
    }
  } else {
    spawnCarry = 0;
  }

  // Step deterministic 1×1 breath-halo dust (live mic hearing breath inside the center ring)
  const dustTarget =
    active && !isRest && (breathSync === 'aligned' || plannedPhase === 'pulse') && plannedPhase !== 'hold'
      ? Math.round(10 + clampedIntensity * 26)
      : 0;
  const nextDust: SparkleDust[] = [];
  let livingDustCount = 0;
  for (const d of prevDust) {
    const age = d.age + safeDt;
    let dyingAge = d.dyingAge;
    if (dyingAge !== null) {
      dyingAge += safeDt;
      if (dyingAge * 1000 >= d.fadeOutMs - 1e-6) continue;
      nextDust.push({ ...d, age, dyingAge });
    } else if (livingDustCount >= dustTarget) {
      nextDust.push({ ...d, age, dyingAge: 0 });
    } else {
      livingDustCount += 1;
      nextDust.push({ ...d, age });
    }
  }
  while (livingDustCount < dustTarget) {
    const dSeed = fnv1a32(`dust:${phaseKey || 'live'}:${dustSeq}`);
    dustSeq += 1;
    const angle = seededUnit(dSeed, 0) * Math.PI * 2;
    const rad = size * (0.28 + seededUnit(dSeed, 1) * 0.19);
    const freq = 1.5 + seededUnit(dSeed, 2) * 2.5;
    const phase = seededUnit(dSeed, 3) * Math.PI * 2;
    nextDust.push({
      x: cx + Math.cos(angle) * rad,
      y: cy + Math.sin(angle) * rad,
      freq,
      phase,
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
    dustSeq,
    lastAlignedPhaseKey,
    lastAlignedKind,
    motionFactor,
  };
}
