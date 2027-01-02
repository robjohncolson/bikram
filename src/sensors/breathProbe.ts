import { NEURAL_NONBREATH_CONFIDENCE } from './neuralBreathClassifier';
import type { NeuralAudioVerdict, NeuralBreathClassifier } from './neuralBreathClassifier';
import { detectExhaleHum, isYamnetSpeechLabel } from './humDetect';
import {
  CALIBRATION_WARMUP_SEC,
  UNCALIBRATED_SNR_MIN,
  matchBreathFingerprint,
  matchUncalibratedBreath,
} from './breathFingerprint';
import type { BreathFingerprintProfile } from './breathFingerprint';

export type BreathProbeMode = 'standard' | 'pulse';
export type BreathProbeConfidence = 'clear' | 'faint' | 'noisy';
export type BreathPhaseKind = 'inhale' | 'exhale' | 'pulse';
export type BreathLiveState = 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse';

export const BREATH_BAND_COUNT = 7;
export const BREATH_BAND_EDGES_HZ = [60, 180, 400, 800, 1400, 2400, 4000, 6500] as const;
export const VOICED_HARMONICITY_REJECT = 0.52;
export const IMPULSE_CREST_REJECT = 7.5;
export const TIMBRE_NONBREATH_THRESHOLD = 0.22;
export const RUMBLE_FLOOR_DB = -34;
export const RUMBLE_MAX_CENTROID_HZ = 480;
export const RUMBLE_MAX_HIGHLOW_DB = -8;

export interface BreathSpectralFeatures {
  centroidHz?: number;
  highLowRatioDb?: number;
  /** Wiener spectral flatness in [0, 1]: tonal sine chimes < 0.05, breath turbulence ~0.15–0.75. */
  flatness?: number;
  /** Mean-subtracted 7-band relative excess-SNR timbre vector (60–6500 Hz, gain/distance-invariant). */
  bandProfileDb?: number[];
  /** Raw 7-band power used by personal breath fingerprint matching. */
  bandEnergy?: number[];
  /** True when a personal fingerprint rejected this frame as non-breath. */
  fingerprintRejected?: boolean;
  /** Normalized autocorrelation peak in 85–420 Hz (speech/music > 0.52, breath turbulence < 0.35). */
  harmonicity?: number;
  /** Time-domain peak / RMS crest factor (cup clinks / bangs >= 7.5). */
  crestFactor?: number;
  /** Optional on-device neural audio classifier verdict (YAMNet). */
  neuralVerdict?: NeuralAudioVerdict;
  acousticSnr?: number;
  breathThreshold?: number;
  calibrationMatchPct?: number;
}

export interface CalibrationSample {
  phase: 'inhale' | 'exhale';
  centroidHz?: number;
  highLowRatioDb?: number;
  bandProfileDb?: number[];
  snrDb: number;
  durationSec: number;
}

export interface PersonalBreathProfile {
  inhaleCentroidHz: number;
  exhaleCentroidHz: number;
  inhaleHighLowDb: number;
  exhaleHighLowDb: number;
  inhaleBands?: number[];
  exhaleBands?: number[];
  bandSeparationDb?: number;
  source?: 'manual' | 'passive';
  inhaleSnrDb: number;
  exhaleSnrDb: number;
  inhaleDurationSec: number;
  exhaleDurationSec: number;
  calibratedAt: number;
}

export interface BreathProbeEvent {
  tSec: number;
  endSec: number;
  durationSec: number;
  phase: BreathPhaseKind;
  snrDb: number;
  centroidHz?: number;
  highLowRatioDb?: number;
  bandProfileDb?: number[];
  classifierScore?: number;
  confidence: BreathProbeConfidence;
}

export interface BreathDetectorFrame {
  levelDb: number;
  floorDb: number;
  snrDb: number;
  centroidHz?: number;
  highLowRatioDb?: number;
  bandProfileDb?: number[];
  bandEnergy?: number[];
  /** Fisher classifier score when calibrated (positive = inhale side, negative = exhale side). */
  classifierScore?: number;
  harmonicity?: number;
  crestFactor?: number;
  neuralVerdict?: NeuralAudioVerdict;
  /** True when tonal chime, voiced speech/music, sharp impulse, or neural non-breath rejected this frame. */
  nonBreathRejected?: boolean;
  /** Live acoustic SNR used by the breath meter. */
  acousticSnr?: number;
  /** Threshold tick for the breath meter, in the same SNR units as acousticSnr. */
  breathThreshold?: number;
  /** Personal fingerprint cosine match, 0–100, when a calibration is loaded. */
  calibrationMatchPct?: number;
  detectorState?: 'Silent' | 'Breath' | 'Vetoed';
  calibrating: boolean;
  liveState: BreathLiveState;
  confidence: BreathProbeConfidence;
  breathCount: number;
  inhaleCount: number;
  exhaleCount: number;
  /** Alias for breathCount (full paired cycles in standard mode, total bursts in pulse mode). */
  count: number;
  triggered: BreathProbeEvent | null;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  likelyBluetooth: boolean;
}

export interface ActiveTrackInfo {
  label: string;
  sampleRate?: number;
  channelCount?: number;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
}

export interface BreathDetector {
  push(tSec: number, levelDb: number, spectral?: BreathSpectralFeatures): BreathDetectorFrame;
  setMode(mode: BreathProbeMode): void;
  setProfile(profile: PersonalBreathProfile | null): void;
  setAcceptExhaleHum(on: boolean): void;
  recalibrate(): void;
  flipPolarity(): void;
  getEvents(): BreathProbeEvent[];
}

export interface MicBreathProbeCallbacks {
  onFrame?: (frame: BreathDetectorFrame) => void;
  onError?: (message: string) => void;
}

export interface MicBreathProbe {
  start(opts: {
    deviceId?: string;
    mode: BreathProbeMode;
    profile?: PersonalBreathProfile | null;
    neuralClassifier?: NeuralBreathClassifier | null;
  }): Promise<ActiveTrackInfo>;
  setMode(mode: BreathProbeMode): void;
  setProfile(profile: PersonalBreathProfile | null): void;
  setFingerprint(profile: BreathFingerprintProfile | null): void;
  setNeuralClassifier(classifier: NeuralBreathClassifier | null): void;
  setAcceptExhaleHum(on: boolean): void;
  recalibrate(): void;
  flipPolarity(): void;
  stop(): void;
}

const BLUETOOTH_MIC_RE =
  /bluetooth|hands-free|headset|headphones|beats|powerbeats|airpods|hfp|sco|earbud|buds/i;

export function isLikelyBluetoothMic(label: string): boolean {
  return BLUETOOTH_MIC_RE.test(label);
}

const ENTER_DB = 5.5;
const EXIT_DB = 2.2;
const QUIET_ENTER_DB = 4.2;
const QUIET_EXIT_DB = 1.8;
const QUIET_FLOOR_DB = -48;
const TONAL_FLATNESS_REJECT = 0.06;
const PROFILE_OVERRIDE_MARGIN = 1.8;
const PROFILE_OVERRIDE_MAX_DIST = 1.2;
export const BREATH_HANGOVER_SEC = 0.28;
const HANGOVER_SEC = BREATH_HANGOVER_SEC;
const MIN_PHASE_DURATION_SEC = 0.35;
const MAX_CONTINUOUS_PHASE_SEC = 9.5;
const MAX_PAIR_GAP_SEC = 6.0;
const PULSE_REFRACTORY_SEC = 0.42;
const DEFAULT_CENTROID_SPLIT_HZ = 1350;
const CONTRAST_OVERRIDE_SCORE = 2.2;

/** YAMNet may only veto a frame the acoustic detector already accepted. */
export function yamnetVetoesBreath(verdict?: NeuralAudioVerdict | null): boolean {
  return (
    verdict?.label === 'non-breath' && verdict.confidence >= NEURAL_NONBREATH_CONFIDENCE
  );
}

export function finalBreathDetected(
  acousticBreathDetected: boolean,
  yamnetEnabled: boolean,
  verdict?: NeuralAudioVerdict | null,
): boolean {
  if (!acousticBreathDetected) return false;
  if (!yamnetEnabled) return true;
  return !yamnetVetoesBreath(verdict);
}

function confidenceFor(snrDb: number, floorDb: number): BreathProbeConfidence {
  if (floorDb >= -28) return 'noisy';
  if (snrDb >= 10 && floorDb < -35) return 'clear';
  return 'faint';
}

function percentile(values: number[], q: number): number {
  if (values.length === 0) return -60;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[idx];
}

interface ActivePhaseAccumulator {
  startSec: number;
  lastAboveExitSec: number;
  peakSnrDb: number;
  minLevelDb: number;
  frameCount: number;
  centroidWeightedSum: number;
  centroidWeight: number;
  highLowWeightedSum: number;
  highLowWeight: number;
  bandWeightedSums: number[];
  bandWeight: number;
  recentCentroidHz?: number;
  recentHighLowDb?: number;
  recentBands?: number[];
  troughStartSec: number | null;
  troughMinSnrDb: number;
}

function isValidBandVector(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === BREATH_BAND_COUNT &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

function avgBandVectors(list: readonly CalibrationSample[]): number[] | undefined {
  const valid = list.map((s) => s.bandProfileDb).filter(isValidBandVector);
  if (valid.length === 0) return undefined;
  const out = new Array<number>(BREATH_BAND_COUNT).fill(0);
  for (const vec of valid) {
    for (let i = 0; i < BREATH_BAND_COUNT; i++) out[i] += vec[i];
  }
  return out.map((sum) => Math.round((sum / valid.length) * 10) / 10);
}

function avg(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Build a personal inhale/exhale acoustic fingerprint from guided calibration samples. */
export function buildPersonalBreathProfile(
  samples: readonly CalibrationSample[],
  now: number = Date.now(),
  source: 'manual' | 'passive' = 'manual',
): PersonalBreathProfile | null {
  const ins = samples.filter((s) => s.phase === 'inhale');
  const outs = samples.filter((s) => s.phase === 'exhale');
  if (ins.length === 0 || outs.length === 0) return null;

  const numOf = (list: readonly CalibrationSample[], fn: (s: CalibrationSample) => number | undefined) =>
    list.map(fn).filter((v): v is number => v !== undefined && Number.isFinite(v));

  const inhaleBands = avgBandVectors(ins);
  const exhaleBands = avgBandVectors(outs);
  const bandSeparationDb =
    inhaleBands && exhaleBands
      ? Math.round(
          Math.hypot(...inhaleBands.map((val, i) => val - exhaleBands[i])) * 10,
        ) / 10
      : undefined;

  return {
    inhaleCentroidHz: Math.round(avg(numOf(ins, (s) => s.centroidHz), 1650)),
    exhaleCentroidHz: Math.round(avg(numOf(outs, (s) => s.centroidHz), 1100)),
    inhaleHighLowDb: Math.round(avg(numOf(ins, (s) => s.highLowRatioDb), 2.5) * 10) / 10,
    exhaleHighLowDb: Math.round(avg(numOf(outs, (s) => s.highLowRatioDb), -1.0) * 10) / 10,
    ...(inhaleBands && exhaleBands ? { inhaleBands, exhaleBands, bandSeparationDb } : {}),
    source,
    inhaleSnrDb: Math.round(avg(numOf(ins, (s) => s.snrDb), 18) * 10) / 10,
    exhaleSnrDb: Math.round(avg(numOf(outs, (s) => s.snrDb), 24) * 10) / 10,
    inhaleDurationSec: Math.round(avg(numOf(ins, (s) => s.durationSec), 3.0) * 10) / 10,
    exhaleDurationSec: Math.round(avg(numOf(outs, (s) => s.durationSec), 3.0) * 10) / 10,
    calibratedAt: now,
  };
}

/** Build a profile from passively collected labeled samples (e.g., Nadi Shodhana), requiring ≥2 inhale & ≥2 exhale. */
export function buildProfileFromLabeledSamples(
  samples: readonly CalibrationSample[],
  now: number = Date.now(),
): PersonalBreathProfile | null {
  const qualifying = samples.filter((s) => s.durationSec >= 0.35 && s.snrDb >= 5.5);
  const ins = qualifying.filter((s) => s.phase === 'inhale');
  const outs = qualifying.filter((s) => s.phase === 'exhale');
  if (ins.length < 2 || outs.length < 2) return null;
  return buildPersonalBreathProfile(qualifying, now, 'passive');
}

/**
 * Classify a breath phase against the user's calibrated profile.
 * Uses a gain- and nostril-shift-resilient 7-band Fisher linear discriminant when available,
 * falling back to legacy 3-feature Euclidean distance otherwise.
 */
export function classifyWithProfileConfidence(
  features: {
    centroidHz?: number;
    highLowRatioDb?: number;
    bandProfileDb?: number[];
    snrDb: number;
  },
  profile: PersonalBreathProfile,
): {
  phase: 'inhale' | 'exhale';
  margin: number;
  winnerDist: number;
  strongMatch: boolean;
  score?: number;
} {
  if (
    isValidBandVector(features.bandProfileDb) &&
    isValidBandVector(profile.inhaleBands) &&
    isValidBandVector(profile.exhaleBands)
  ) {
    let dotVV = 0;
    let dotXV = 0;
    for (let i = 0; i < BREATH_BAND_COUNT; i++) {
      const v = profile.inhaleBands[i] - profile.exhaleBands[i];
      const mid = (profile.inhaleBands[i] + profile.exhaleBands[i]) / 2;
      dotVV += v * v;
      dotXV += (features.bandProfileDb[i] - mid) * v;
    }
    const norm = Math.sqrt(dotVV);
    if (norm >= 2.2) {
      // Pure gain- and volume-invariant spectral projection (no SNR bias pulling soft exhales toward inhale)
      const proj = dotXV / dotVV;
      const absProj = Math.abs(proj);
      return {
        phase: proj >= 0 ? 'inhale' : 'exhale',
        margin: absProj * norm,
        winnerDist: Math.max(0, 0.5 - absProj) * norm,
        strongMatch: absProj >= 0.14,
        score: Math.round(proj * 100) / 100,
      };
    }
  }

  const c = features.centroidHz ?? (profile.inhaleCentroidHz + profile.exhaleCentroidHz) / 2;
  const h = features.highLowRatioDb ?? (profile.inhaleHighLowDb + profile.exhaleHighLowDb) / 2;
  const s = features.snrDb;

  const dIn = Math.hypot(
    (h - profile.inhaleHighLowDb) / 2.5,
    (c - profile.inhaleCentroidHz) / 400,
    (s - profile.inhaleSnrDb) / 6,
  );
  const dOut = Math.hypot(
    (h - profile.exhaleHighLowDb) / 2.5,
    (c - profile.exhaleCentroidHz) / 400,
    (s - profile.exhaleSnrDb) / 6,
  );
  const margin = Math.abs(dOut - dIn);
  const winnerDist = Math.min(dIn, dOut);
  return {
    phase: dIn <= dOut ? 'inhale' : 'exhale',
    margin,
    winnerDist,
    strongMatch: margin >= PROFILE_OVERRIDE_MARGIN && winnerDist <= PROFILE_OVERRIDE_MAX_DIST,
  };
}

/** Classify a breath phase against the user's calibrated inhale vs. exhale prototypes. */
export function classifyWithProfile(
  features: {
    centroidHz?: number;
    highLowRatioDb?: number;
    bandProfileDb?: number[];
    snrDb: number;
  },
  profile: PersonalBreathProfile,
): 'inhale' | 'exhale' {
  return classifyWithProfileConfidence(features, profile).phase;
}

/**
 * Zero-mean normalized autocorrelation across 85–420 Hz to detect pitched/voiced
 * sound (nearby café speech, singing, music). Breath turbulence scores low (< 0.35),
 * voiced speech and musical notes score high (> 0.55).
 */
export function computePitchHarmonicity(samples: Float32Array, sampleRate: number): number {
  if (!samples || samples.length < 256 || sampleRate <= 0) return 0;
  const winLen = Math.min(512, samples.length);
  const start = samples.length - winLen;
  let mean = 0;
  for (let i = 0; i < winLen; i++) mean += samples[start + i];
  mean /= winLen;

  let energy = 0;
  for (let i = 0; i < winLen; i++) {
    const v = samples[start + i] - mean;
    energy += v * v;
  }
  if (energy <= 1e-7) return 0;

  const minLag = Math.max(2, Math.floor(sampleRate / 420));
  const maxLag = Math.min(winLen - 32, Math.ceil(sampleRate / 85));
  if (maxLag <= minLag) return 0;

  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag += 2) {
    let sum = 0;
    let e0 = 0;
    let e1 = 0;
    const limit = winLen - lag;
    for (let i = 0; i < limit; i += 2) {
      const a = samples[start + i] - mean;
      const b = samples[start + i + lag] - mean;
      sum += a * b;
      e0 += a * a;
      e1 += b * b;
    }
    const denom = Math.sqrt(e0 * e1);
    if (denom > 1e-9) {
      const r = sum / denom;
      if (r > best) best = r;
    }
  }
  return Math.round(Math.max(0, Math.min(1, best)) * 1000) / 1000;
}

/**
 * Time-domain crest factor (`peak / rms`) to flag sharp café transients such as
 * cup clinks, chair bumps, or sudden bangs (>= IMPULSE_CREST_REJECT).
 */
export function computeImpulseCrest(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  if (rms <= 1e-6) return 0;
  return Math.round((peak / rms) * 100) / 100;
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number | null {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const normA = Math.sqrt(na);
  const normB = Math.sqrt(nb);
  if (normA < 0.5 || normB < 0.5) return null;
  return dot / (normA * normB);
}

/**
 * Max cosine similarity in [-1, 1] between a live 7-band timbre vector and the
 * user's calibrated inhale/exhale breath prototypes. Returns null if uncalibrated.
 */
export function breathTimbreSimilarity(
  bandProfileDb: readonly number[],
  profile: PersonalBreathProfile,
): number | null {
  if (
    !isValidBandVector(bandProfileDb) ||
    !isValidBandVector(profile.inhaleBands) ||
    !isValidBandVector(profile.exhaleBands)
  ) {
    return null;
  }
  const simIn = cosineSimilarity(bandProfileDb, profile.inhaleBands);
  const simOut = cosineSimilarity(bandProfileDb, profile.exhaleBands);
  if (simIn === null && simOut === null) return null;
  const best =
    simIn !== null && simOut !== null
      ? Math.max(simIn, simOut)
      : (simIn ?? simOut ?? 0);
  return Math.round(best * 1000) / 1000;
}

function classifyByBrightness(
  centroidHz: number | undefined,
  highLowRatioDb: number | undefined,
): 'inhale' | 'exhale' {
  if (highLowRatioDb !== undefined) return highLowRatioDb >= 0 ? 'inhale' : 'exhale';
  if (centroidHz !== undefined) return centroidHz >= DEFAULT_CENTROID_SPLIT_HZ ? 'inhale' : 'exhale';
  return 'inhale';
}

/**
 * Pure breath phase segmenter and Inhale/Exhale classifier driven by
 * wideband breath-band RMS energy (dBFS) and optional spectral features.
 */
export function createBreathDetector(
  opts: {
    mode?: BreathProbeMode;
    calibrationSec?: number;
    profile?: PersonalBreathProfile | null;
    acceptExhaleHum?: boolean;
  } = {},
): BreathDetector {
  let mode: BreathProbeMode = opts.mode ?? 'standard';
  let profile: PersonalBreathProfile | null = opts.profile ?? null;
  let acceptExhaleHum = opts.acceptExhaleHum === true;
  const calibrationSec = opts.calibrationSec ?? 2.5;

  let calStartSec: number | null = null;
  let calSamples: number[] = [];
  let calibrating = true;
  let floorDb = -60;

  // Standard mode state
  let active: ActivePhaseAccumulator | null = null;
  let lastPhase: 'inhale' | 'exhale' | null = null;
  let lastCompletedEndSec: number | null = null;
  let lastCentroidHz: number | undefined;
  let lastHighLowDb: number | undefined;
  let lastSnrDb: number | undefined;
  let firstEventIdx: number | null = null;
  let phaseLockCount = 0;
  let userFlipped = false;
  let openInhale = false;
  let lastClassifierScore: number | undefined;

  // Pulse mode state
  let pulseArmed = true;
  let lastPulseSec = -Infinity;

  // Counts & event history
  let breathCount = 0;
  let inhaleCount = 0;
  let exhaleCount = 0;
  let peakSessionSnrDb = 0;
  let events: BreathProbeEvent[] = [];

  function makeAccumulator(startSec: number, snrDb: number, levelDb: number): ActivePhaseAccumulator {
    return {
      startSec,
      lastAboveExitSec: startSec,
      peakSnrDb: snrDb,
      minLevelDb: levelDb,
      frameCount: 0,
      centroidWeightedSum: 0,
      centroidWeight: 0,
      highLowWeightedSum: 0,
      highLowWeight: 0,
      bandWeightedSums: new Array<number>(BREATH_BAND_COUNT).fill(0),
      bandWeight: 0,
      troughStartSec: null,
      troughMinSnrDb: Infinity,
    };
  }

  function meanBands(acc: ActivePhaseAccumulator): number[] | undefined {
    if (acc.bandWeight <= 0) return undefined;
    return acc.bandWeightedSums.map((sum) => Math.round((sum / acc.bandWeight) * 10) / 10);
  }

  function predictLivePhase(
    tSec: number,
    acc: ActivePhaseAccumulator,
    spectral?: BreathSpectralFeatures,
  ): 'inhaling' | 'exhaling' {
    const c =
      acc.recentCentroidHz ??
      (acc.centroidWeight > 0 ? acc.centroidWeightedSum / acc.centroidWeight : spectral?.centroidHz);
    const h =
      acc.recentHighLowDb ??
      (acc.highLowWeight > 0 ? acc.highLowWeightedSum / acc.highLowWeight : spectral?.highLowRatioDb);
    const bands = acc.recentBands ?? meanBands(acc) ?? spectral?.bandProfileDb;

    if (
      profile &&
      !userFlipped &&
      (acc.bandWeight >= 18 || acc.frameCount >= 4 || acc.centroidWeight >= 8 || acc.highLowWeight >= 8)
    ) {
      const match = classifyWithProfileConfidence(
        { centroidHz: c, highLowRatioDb: h, bandProfileDb: bands, snrDb: acc.peakSnrDb },
        profile,
      );
      lastClassifierScore = match.score;
      if (match.strongMatch) {
        return match.phase === 'inhale' ? 'inhaling' : 'exhaling';
      }
    }

    if (
      lastPhase !== null &&
      lastCompletedEndSec !== null &&
      tSec - lastCompletedEndSec <= MAX_PAIR_GAP_SEC
    ) {
      return lastPhase === 'inhale' ? 'exhaling' : 'inhaling';
    }
    const guessed = profile
      ? classifyWithProfile(
          { centroidHz: c, highLowRatioDb: h, bandProfileDb: bands, snrDb: acc.peakSnrDb },
          profile,
        )
      : classifyByBrightness(c, h);
    return guessed === 'inhale' ? 'inhaling' : 'exhaling';
  }

  function accumulate(acc: ActivePhaseAccumulator, snrDb: number, spectral?: BreathSpectralFeatures) {
    const w = Math.max(1, snrDb);
    acc.frameCount += 1;
    if (spectral?.centroidHz !== undefined && Number.isFinite(spectral.centroidHz)) {
      acc.centroidWeightedSum += spectral.centroidHz * w;
      acc.centroidWeight += w;
      acc.recentCentroidHz =
        acc.recentCentroidHz === undefined
          ? spectral.centroidHz
          : acc.recentCentroidHz + 0.35 * (spectral.centroidHz - acc.recentCentroidHz);
    }
    if (spectral?.highLowRatioDb !== undefined && Number.isFinite(spectral.highLowRatioDb)) {
      acc.highLowWeightedSum += spectral.highLowRatioDb * w;
      acc.highLowWeight += w;
      acc.recentHighLowDb =
        acc.recentHighLowDb === undefined
          ? spectral.highLowRatioDb
          : acc.recentHighLowDb + 0.35 * (spectral.highLowRatioDb - acc.recentHighLowDb);
    }
    if (isValidBandVector(spectral?.bandProfileDb)) {
      for (let i = 0; i < BREATH_BAND_COUNT; i++) {
        acc.bandWeightedSums[i] += spectral.bandProfileDb[i] * w;
      }
      acc.bandWeight += w;
      if (!acc.recentBands) {
        acc.recentBands = [...spectral.bandProfileDb];
      } else {
        for (let i = 0; i < BREATH_BAND_COUNT; i++) {
          acc.recentBands[i] += 0.25 * (spectral.bandProfileDb[i] - acc.recentBands[i]);
        }
      }
    }
  }

  function finalizePhase(acc: ActivePhaseAccumulator): BreathProbeEvent | null {
    const durationSec = acc.lastAboveExitSec - acc.startSec;
    if (durationSec < MIN_PHASE_DURATION_SEC) return null;

    const meanCentroidHz =
      acc.centroidWeight > 0
        ? Math.round(acc.centroidWeightedSum / acc.centroidWeight)
        : undefined;
    const meanHighLowDb =
      acc.highLowWeight > 0
        ? Math.round((acc.highLowWeightedSum / acc.highLowWeight) * 10) / 10
        : undefined;
    const bands = meanBands(acc);

    const afterLongGap =
      lastCompletedEndSec === null || acc.startSec - lastCompletedEndSec > MAX_PAIR_GAP_SEC;

    let phase: 'inhale' | 'exhale';
    if (lastPhase === null || afterLongGap) {
      phase = profile
        ? classifyWithProfile(
            {
              centroidHz: meanCentroidHz,
              highLowRatioDb: meanHighLowDb,
              bandProfileDb: bands,
              snrDb: acc.peakSnrDb,
            },
            profile,
          )
        : classifyByBrightness(meanCentroidHz, meanHighLowDb);
      phaseLockCount = profile ? 2 : 1;
      firstEventIdx = events.length;
      userFlipped = false;
      openInhale = false;
    } else if (phaseLockCount === 1 && !userFlipped) {
      let brightDelta = 0;
      if (meanHighLowDb !== undefined && lastHighLowDb !== undefined) {
        brightDelta = meanHighLowDb - lastHighLowDb;
      } else if (meanCentroidHz !== undefined && lastCentroidHz !== undefined) {
        brightDelta = (meanCentroidHz - lastCentroidHz) / 300;
      }
      const loudDelta = lastSnrDb !== undefined ? acc.peakSnrDb - lastSnrDb : 0;
      // Positive score => brighter & quieter (inhale); negative => warmer & louder (exhale)
      const score = brightDelta - 0.35 * loudDelta;

      if (Math.abs(score) >= CONTRAST_OVERRIDE_SCORE) {
        phase = score > 0 ? 'inhale' : 'exhale';
        // Retroactively flip Event #1 if contrast proves the opening tag was inverted
        if (phase === lastPhase && firstEventIdx !== null && events[firstEventIdx]) {
          const flippedFirst: 'inhale' | 'exhale' = phase === 'inhale' ? 'exhale' : 'inhale';
          events[firstEventIdx] = { ...events[firstEventIdx], phase: flippedFirst };
          if (flippedFirst === 'inhale') {
            inhaleCount += 1;
            exhaleCount = Math.max(0, exhaleCount - 1);
            openInhale = true;
          } else {
            exhaleCount += 1;
            inhaleCount = Math.max(0, inhaleCount - 1);
            openInhale = false;
          }
        }
      } else {
        phase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
      }
      phaseLockCount = 2;
    } else if (profile && !userFlipped) {
      const match = classifyWithProfileConfidence(
        {
          centroidHz: meanCentroidHz,
          highLowRatioDb: meanHighLowDb,
          bandProfileDb: bands,
          snrDb: acc.peakSnrDb,
        },
        profile,
      );
      if (match.strongMatch) {
        phase = match.phase;
      } else {
        phase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
      }
      phaseLockCount += 1;
    } else {
      phase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
      phaseLockCount += 1;
    }

    lastPhase = phase;
    lastCompletedEndSec = acc.lastAboveExitSec;
    lastCentroidHz = meanCentroidHz;
    lastHighLowDb = meanHighLowDb;
    lastSnrDb = acc.peakSnrDb;

    if (phase === 'inhale') {
      inhaleCount += 1;
      openInhale = true;
    } else {
      exhaleCount += 1;
      if (openInhale) {
        breathCount += 1;
        openInhale = false;
      }
    }

    peakSessionSnrDb = Math.max(peakSessionSnrDb, acc.peakSnrDb);
    const ev: BreathProbeEvent = {
      tSec: Math.round(acc.startSec * 100) / 100,
      endSec: Math.round(acc.lastAboveExitSec * 100) / 100,
      durationSec: Math.round(durationSec * 100) / 100,
      phase,
      snrDb: Math.round(acc.peakSnrDb * 10) / 10,
      centroidHz: meanCentroidHz,
      highLowRatioDb: meanHighLowDb,
      ...(bands ? { bandProfileDb: bands } : {}),
      ...(lastClassifierScore !== undefined ? { classifierScore: lastClassifierScore } : {}),
      confidence: confidenceFor(acc.peakSnrDb, floorDb),
    };
    events.push(ev);
    return ev;
  }

  return {
    push(
      tSec: number,
      rawLevelDb: number,
      spectral?: BreathSpectralFeatures,
    ): BreathDetectorFrame {
      const levelDb = Number.isFinite(rawLevelDb) ? Math.max(-100, Math.min(0, rawLevelDb)) : -100;

      if (calibrating) {
        if (calStartSec === null) calStartSec = tSec;
        const warmedUp = calibrationSec < 2 || tSec - calStartSec >= CALIBRATION_WARMUP_SEC;
        if (warmedUp) calSamples.push(levelDb);
        if (calSamples.length > 0) floorDb = percentile(calSamples, 0.35);
        if (tSec - calStartSec >= calibrationSec && calSamples.length >= 2) {
          calibrating = false;
        }
        return {
          levelDb,
          floorDb,
          snrDb: Math.max(0, levelDb - floorDb),
          centroidHz: spectral?.centroidHz,
          highLowRatioDb: spectral?.highLowRatioDb,
          bandProfileDb: spectral?.bandProfileDb,
          bandEnergy: spectral?.bandEnergy,
          calibrating,
          liveState: 'calibrating',
          confidence: confidenceFor(0, floorDb),
          breathCount,
          inhaleCount,
          exhaleCount,
          count: breathCount,
          triggered: null,
        };
      }

      const snrDb = levelDb - floorDb;
      const isGatedSilence = floorDb < -85;
      let enterDb = isGatedSilence ? 8.5 : floorDb < QUIET_FLOOR_DB ? QUIET_ENTER_DB : ENTER_DB;
      if (profile) {
        const minBreathSnr = Math.min(profile.inhaleSnrDb, profile.exhaleSnrDb);
        const profileCap = isGatedSilence ? 9.2 : 7.5;
        const profileScale = isGatedSilence ? 0.45 : 0.34;
        enterDb = Math.max(enterDb, Math.min(profileCap, minBreathSnr * profileScale));
      }
      const exitDb = Math.max(
        floorDb < QUIET_FLOOR_DB ? QUIET_EXIT_DB : EXIT_DB,
        enterDb * 0.35,
      );
      const isTonal =
        spectral?.flatness !== undefined && spectral.flatness < TONAL_FLATNESS_REJECT;
      const isVoiced =
        spectral?.harmonicity !== undefined && spectral.harmonicity >= VOICED_HARMONICITY_REJECT;
      const isImpulse =
        spectral?.crestFactor !== undefined && spectral.crestFactor >= IMPULSE_CREST_REJECT;
      const humBreath =
        acceptExhaleHum &&
        detectExhaleHum({
          phase: 'exhale',
          centroidHz: spectral?.centroidHz,
          harmonicity: spectral?.harmonicity,
          snrDb,
          flatness: spectral?.flatness,
          neuralTopLabel: spectral?.neuralVerdict?.topLabel,
        }).humming;
      const isNeuralNonBreath =
        yamnetVetoesBreath(spectral?.neuralVerdict) &&
        !(humBreath && !isYamnetSpeechLabel(spectral?.neuralVerdict?.topLabel ?? ''));
      const isRoadRumble =
        floorDb >= RUMBLE_FLOOR_DB &&
        spectral?.centroidHz !== undefined &&
        spectral.centroidHz < RUMBLE_MAX_CENTROID_HZ &&
        spectral?.highLowRatioDb !== undefined &&
        spectral.highLowRatioDb < RUMBLE_MAX_HIGHLOW_DB;
      const acousticRejected =
        ((isTonal || isVoiced) && !humBreath) ||
        isImpulse ||
        isRoadRumble ||
        spectral?.fingerprintRejected === true;
      const neuralVeto =
        yamnetVetoesBreath(spectral?.neuralVerdict) &&
        !(humBreath && !isYamnetSpeechLabel(spectral?.neuralVerdict?.topLabel ?? ''));
      // Acoustic detection is mandatory. YAMNet may only veto a frame that already passed it.
      const isRejectedNonBreath = acousticRejected || neuralVeto;
      const adaptFloor = () => {
        const rate = levelDb < floorDb ? 0.04 : 0.004;
        floorDb += rate * (levelDb - floorDb);
      };
      const adaptAmbientFloor = () => {
        const rate = levelDb < floorDb ? 0.04 : 0.025;
        floorDb += rate * (levelDb - floorDb);
      };

      let triggered: BreathProbeEvent | null = null;
      let liveState: BreathLiveState = 'quiet';

      if (mode === 'pulse') {
        if (!pulseArmed) {
          if (snrDb <= exitDb || isRejectedNonBreath) pulseArmed = true;
          else liveState = 'pulse';
        } else if (
          !isRejectedNonBreath &&
          snrDb >= enterDb &&
          tSec - lastPulseSec >= PULSE_REFRACTORY_SEC
        ) {
          pulseArmed = false;
          lastPulseSec = tSec;
          breathCount += 1;
          exhaleCount += 1;
          peakSessionSnrDb = Math.max(peakSessionSnrDb, snrDb);
          liveState = 'pulse';
          const ev: BreathProbeEvent = {
            tSec: Math.round(tSec * 100) / 100,
            endSec: Math.round(tSec * 100) / 100,
            durationSec: 0,
            phase: 'pulse',
            snrDb: Math.round(snrDb * 10) / 10,
            centroidHz:
              spectral?.centroidHz !== undefined ? Math.round(spectral.centroidHz) : undefined,
            highLowRatioDb:
              spectral?.highLowRatioDb !== undefined
                ? Math.round(spectral.highLowRatioDb * 10) / 10
                : undefined,
            confidence: confidenceFor(snrDb, floorDb),
          };
          events.push(ev);
          triggered = ev;
        }
        if (snrDb < exitDb) {
          adaptFloor();
        } else if (pulseArmed && (isNeuralNonBreath || isRoadRumble) && !isImpulse) {
          adaptAmbientFloor();
        }
      } else {
        if (active === null) {
          lastClassifierScore = undefined;
          if (!isRejectedNonBreath && snrDb >= enterDb) {
            active = makeAccumulator(tSec, snrDb, levelDb);
            accumulate(active, snrDb, spectral);
            liveState = predictLivePhase(tSec, active, spectral);
          } else if (!isRejectedNonBreath && snrDb < enterDb) {
            adaptFloor();
          } else if ((isNeuralNonBreath || isRoadRumble) && !isImpulse) {
            adaptAmbientFloor();
          }
        } else {
          if (!isRejectedNonBreath && snrDb >= exitDb) {
            if (levelDb < active.minLevelDb) active.minLevelDb = levelDb;
            if (tSec - active.startSec >= MAX_CONTINUOUS_PHASE_SEC) {
              // Continuous steady sound (e.g., vibration plate/fan turning on mid-sit) — absorb into floor
              floorDb = Math.max(floorDb, active.minLevelDb);
              active = null;
              liveState = 'quiet';
            } else {
            const valleyThresh = Math.min(
              active.peakSnrDb - 9,
              Math.max(exitDb + 2.5, active.peakSnrDb * 0.35),
            );
            const canLookForValley =
              tSec - active.startSec >= 0.8 && active.peakSnrDb >= 10;

            if (active.troughStartSec !== null) {
              if (snrDb < active.troughMinSnrDb) active.troughMinSnrDb = snrDb;
              const troughDur = tSec - active.troughStartSec;
              if (
                troughDur >= 0.22 &&
                snrDb >= active.troughMinSnrDb + 5 &&
                snrDb >= enterDb
              ) {
                const finished = active;
                finished.lastAboveExitSec = active.troughStartSec;
                triggered = finalizePhase(finished);
                active = makeAccumulator(tSec, snrDb, levelDb);
                accumulate(active, snrDb, spectral);
                liveState = predictLivePhase(tSec, active, spectral);
              } else {
                if (snrDb > valleyThresh) {
                  // Brief mid-breath dip recovered before 0.22s — stay inside the same phase
                  active.troughStartSec = null;
                  active.troughMinSnrDb = Infinity;
                }
                active.lastAboveExitSec = tSec;
                if (snrDb > active.peakSnrDb) active.peakSnrDb = snrDb;
                accumulate(active, snrDb, spectral);
                liveState = predictLivePhase(tSec, active, spectral);
              }
            } else if (canLookForValley && snrDb <= valleyThresh) {
              active.troughStartSec = tSec;
              active.troughMinSnrDb = snrDb;
              active.lastAboveExitSec = tSec;
              liveState = predictLivePhase(tSec, active, spectral);
            } else {
              active.lastAboveExitSec = tSec;
              if (snrDb > active.peakSnrDb) active.peakSnrDb = snrDb;
              accumulate(active, snrDb, spectral);
              liveState = predictLivePhase(tSec, active, spectral);
            }
            }
          } else if (tSec - active.lastAboveExitSec >= HANGOVER_SEC) {
            const finished = active;
            active = null;
            triggered = finalizePhase(finished);
            liveState = 'quiet';
          } else {
            // Brief mid-breath dip inside hangover window — stay on current live guess
            if (
              active.troughStartSec === null &&
              tSec - active.startSec >= 0.8 &&
              active.peakSnrDb >= 10
            ) {
              active.troughStartSec = tSec;
              active.troughMinSnrDb = snrDb;
            } else if (active.troughStartSec !== null && snrDb < active.troughMinSnrDb) {
              active.troughMinSnrDb = snrDb;
            }
            liveState = predictLivePhase(tSec, active, spectral);
          }
        }
      }

      const displaySnr = Math.max(0, levelDb - floorDb);
      const confidence = confidenceFor(Math.max(displaySnr, peakSessionSnrDb * 0.8), floorDb);

      const breathing = liveState === 'inhaling' || liveState === 'exhaling' || liveState === 'pulse';
      const detectorState: BreathDetectorFrame['detectorState'] = breathing
        ? 'Breath'
        : neuralVeto && !acousticRejected && snrDb >= enterDb
          ? 'Vetoed'
          : 'Silent';

      return {
        levelDb,
        floorDb,
        snrDb: displaySnr,
        centroidHz: spectral?.centroidHz,
        highLowRatioDb: spectral?.highLowRatioDb,
        bandProfileDb: spectral?.bandProfileDb,
        bandEnergy: spectral?.bandEnergy,
        classifierScore: lastClassifierScore,
        harmonicity: spectral?.harmonicity,
        crestFactor: spectral?.crestFactor,
        neuralVerdict: spectral?.neuralVerdict,
        nonBreathRejected: isRejectedNonBreath,
        acousticSnr: spectral?.acousticSnr ?? displaySnr,
        breathThreshold: spectral?.breathThreshold ?? enterDb,
        calibrationMatchPct: spectral?.calibrationMatchPct,
        detectorState,
        calibrating: false,
        liveState,
        confidence,
        breathCount,
        inhaleCount,
        exhaleCount,
        count: breathCount,
        triggered,
      };
    },

    setMode(nextMode: BreathProbeMode) {
      mode = nextMode;
      active = null;
      lastClassifierScore = undefined;
      pulseArmed = true;
    },

    setProfile(nextProfile: PersonalBreathProfile | null) {
      profile = nextProfile;
      active = null;
      lastPhase = null;
      lastCompletedEndSec = null;
      phaseLockCount = 0;
      userFlipped = false;
      openInhale = false;
      lastClassifierScore = undefined;
    },

    setAcceptExhaleHum(on: boolean) {
      acceptExhaleHum = on;
    },

    recalibrate() {
      calStartSec = null;
      calSamples = [];
      calibrating = true;
      active = null;
      lastPhase = null;
      lastCompletedEndSec = null;
      lastCentroidHz = undefined;
      lastHighLowDb = undefined;
      lastSnrDb = undefined;
      firstEventIdx = null;
      phaseLockCount = 0;
      userFlipped = false;
      openInhale = false;
      lastClassifierScore = undefined;
      pulseArmed = true;
      lastPulseSec = -Infinity;
      breathCount = 0;
      inhaleCount = 0;
      exhaleCount = 0;
      peakSessionSnrDb = 0;
      events = [];
    },

    flipPolarity() {
      if (lastPhase === null) {
        lastPhase = 'exhale';
        openInhale = false;
      } else {
        lastPhase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
        openInhale = lastPhase === 'inhale';
      }
      userFlipped = true;
    },

    getEvents(): BreathProbeEvent[] {
      return [...events];
    },
  };
}

export async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, idx) => {
      const label = d.label?.trim() || `Microphone ${idx + 1}`;
      return {
        deviceId: d.deviceId,
        label,
        likelyBluetooth: isLikelyBluetoothMic(label),
      };
    });
}

export interface SpectralAnalysisResult {
  spectral: BreathSpectralFeatures;
  bandLevelDb?: number;
  rawBandPower: number[];
}

/**
 * Compute smooth noise-subtracted 7-band excess-SNR timbre profile (60–6500 Hz),
 * centroid, high/low ratio, Wiener flatness (250–4000 Hz), and trigger RMS level (180–6500 Hz).
 * Band 0 (60–180 Hz) captures exhale air-jet turbulence for classification without triggering onsets.
 */
export function computeBandSpectralFeatures(
  freqDb: Float32Array,
  sampleRate: number,
  fftSize: number,
  floorBandPower?: readonly number[],
): SpectralAnalysisResult {
  const binHz = sampleRate / fftSize;
  const minEdge = BREATH_BAND_EDGES_HZ[0];
  const maxEdge = BREATH_BAND_EDGES_HZ[BREATH_BAND_COUNT];
  const minBin = Math.max(1, Math.floor(minEdge / binHz));
  const maxBin = Math.min(freqDb.length - 1, Math.ceil(maxEdge / binHz));

  const rawBandPower = new Array<number>(BREATH_BAND_COUNT).fill(0);
  let totalRawPower = 0;
  let triggerBandPower = 0;
  let weightedFreq = 0;
  let excessTotalPower = 0;
  let lowExcessPower = 0;
  let highExcessPower = 0;
  let logSum = 0;
  let flatLinSum = 0;
  let flatBinCount = 0;

  for (let i = minBin; i <= maxBin; i++) {
    const db = freqDb[i];
    if (!Number.isFinite(db) || db < -120) continue;
    const p = 10 ** (db / 10);
    const f = i * binHz;
    totalRawPower += p;

    for (let b = 0; b < BREATH_BAND_COUNT; b++) {
      const lo = BREATH_BAND_EDGES_HZ[b];
      const hi = BREATH_BAND_EDGES_HZ[b + 1];
      if (f >= lo && (b === BREATH_BAND_COUNT - 1 ? f <= hi : f < hi)) {
        rawBandPower[b] += p;
        if (b >= 2) triggerBandPower += p;
        break;
      }
    }

    if (f >= 250 && f <= 4000) {
      logSum += Math.log(Math.max(p, 1e-18));
      flatLinSum += p;
      flatBinCount += 1;
    }
  }

  if (totalRawPower <= 0) {
    return { spectral: {}, rawBandPower };
  }

  const hasFloor =
    floorBandPower !== undefined && floorBandPower.length === BREATH_BAND_COUNT;
  const bandSnrDb = new Array<number>(BREATH_BAND_COUNT).fill(0);
  let meanBandSnrDb = 0;

  for (let b = 0; b < BREATH_BAND_COUNT; b++) {
    const rawFloor = hasFloor ? Math.max(0, floorBandPower[b]) : 0;
    const floor = hasFloor ? Math.max(1e-9, rawFloor) : 0;
    const val = hasFloor
      ? Math.max(0, 10 * Math.log10((rawBandPower[b] + 1e-9) / floor))
      : 10 * Math.log10(Math.max(1e-10, rawBandPower[b]));
    bandSnrDb[b] = val;
    meanBandSnrDb += val;

    if (b >= 1) {
      const excess = Math.max(0, rawBandPower[b] - floor * 0.9);
      excessTotalPower += excess;
      const midFreq = Math.sqrt(BREATH_BAND_EDGES_HZ[b] * BREATH_BAND_EDGES_HZ[b + 1]);
      weightedFreq += midFreq * excess;
      if (BREATH_BAND_EDGES_HZ[b + 1] <= 900) lowExcessPower += excess;
      if (BREATH_BAND_EDGES_HZ[b] >= 1200) highExcessPower += excess;
    }
  }
  meanBandSnrDb /= BREATH_BAND_COUNT;

  const bandProfileDb = bandSnrDb.map((d) => Math.round((d - meanBandSnrDb) * 10) / 10);

  // Fall back to raw band power for centroid/highLow if total excess is 0 (quiet frames)
  if (excessTotalPower <= 0) {
    for (let b = 1; b < BREATH_BAND_COUNT; b++) {
      const p = rawBandPower[b];
      excessTotalPower += p;
      const midFreq = Math.sqrt(BREATH_BAND_EDGES_HZ[b] * BREATH_BAND_EDGES_HZ[b + 1]);
      weightedFreq += midFreq * p;
      if (BREATH_BAND_EDGES_HZ[b + 1] <= 900) lowExcessPower += p;
      if (BREATH_BAND_EDGES_HZ[b] >= 1200) highExcessPower += p;
    }
  }

  const centroidHz = excessTotalPower > 0 ? Math.round(weightedFreq / excessTotalPower) : undefined;
  const highLowRatioDb =
    lowExcessPower > 0 && highExcessPower > 0
      ? Math.round(10 * Math.log10(highExcessPower / lowExcessPower) * 10) / 10
      : undefined;

  const meanFlatPower = flatBinCount > 0 ? flatLinSum / flatBinCount : 0;
  const flatness =
    flatBinCount > 0 && meanFlatPower > 0
      ? Math.max(0, Math.min(1, Math.exp(logSum / flatBinCount) / meanFlatPower))
      : undefined;
  const lowJetExcess = hasFloor
    ? Math.max(0, rawBandPower[0] - Math.max(1e-9, floorBandPower[0]) * 1.5)
    : 0;
  const lowMidExcess = hasFloor
    ? Math.max(0, rawBandPower[1] - Math.max(1e-9, floorBandPower[1]) * 1.35)
    : rawBandPower[1];
  const effectiveTriggerPower = triggerBandPower + lowMidExcess + lowJetExcess;
  const bandLevelDb =
    effectiveTriggerPower > 0 ? 10 * Math.log10(effectiveTriggerPower) : undefined;

  return {
    spectral: {
      centroidHz,
      highLowRatioDb,
      flatness: flatness !== undefined ? Math.round(flatness * 1000) / 1000 : undefined,
      bandProfileDb,
    },
    bandLevelDb:
      bandLevelDb !== undefined && Number.isFinite(bandLevelDb)
        ? Math.max(-100, Math.min(0, bandLevelDb))
        : undefined,
    rawBandPower,
  };
}

export function createMicBreathProbe(callbacks: MicBreathProbeCallbacks = {}): MicBreathProbe {
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId: number | null = null;
  let startedAtMs = 0;
  let detector = createBreathDetector();
  let acceptExhaleHum = false;
  let activeProfile: PersonalBreathProfile | null = null;
  let activeFingerprint: BreathFingerprintProfile | null = null;
  let neuralClassifier: NeuralBreathClassifier | null = null;
  let lastTickMs = 0;
  let smoothLevelDb: number | null = null;
  let calBandSamples: number[][] = Array.from({ length: BREATH_BAND_COUNT }, () => []);
  let floorBandPower: number[] | undefined;

  function resetCalibrationBuffers() {
    smoothLevelDb = null;
    lastTickMs = 0;
    calBandSamples = Array.from({ length: BREATH_BAND_COUNT }, () => []);
    floorBandPower = undefined;
  }

  function stop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    resetCalibrationBuffers();
  }

  return {
    async start(opts: {
      deviceId?: string;
      mode: BreathProbeMode;
      profile?: PersonalBreathProfile | null;
      neuralClassifier?: NeuralBreathClassifier | null;
    }): Promise<ActiveTrackInfo> {
      stop();
      if (opts.profile !== undefined) activeProfile = opts.profile;
      if (opts.neuralClassifier !== undefined) neuralClassifier = opts.neuralClassifier;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const msg = 'Microphone access is not available in this browser.';
        callbacks.onError?.(msg);
        throw new Error(msg);
      }

      const constraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(opts.deviceId ? { deviceId: { exact: opts.deviceId } } : {}),
      };

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
        const track = stream.getAudioTracks()[0];
        const opened = track?.getSettings?.() ?? {};
        if (
          track &&
          (opened.echoCancellation === true ||
            opened.noiseSuppression === true ||
            opened.autoGainControl === true)
        ) {
          try {
            await track.applyConstraints({
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            });
          } catch {
            // Some headset drivers ignore a second constraint pass.
          }
        }
        const settings = track?.getSettings?.() ?? {};

        const Ctor =
          window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) {
          throw new Error('Web Audio API is not supported in this browser.');
        }

        audioCtx = new Ctor();
        const source = audioCtx.createMediaStreamSource(stream);

        // Wideband breath filter preserving exhale air-jet (60–180 Hz), body (180–900 Hz), and inhale sibilance (1200–6500 Hz)
        const highpass = audioCtx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 60;

        const lowpass = audioCtx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 6800;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.5;

        source.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(analyser);

        const timeSamples = new Float32Array(analyser.fftSize);
        const freqDb = new Float32Array(analyser.frequencyBinCount);
        detector = createBreathDetector({
          mode: opts.mode,
          calibrationSec: 2.5,
          profile: activeProfile,
          acceptExhaleHum,
        });
        startedAtMs = performance.now();
        resetCalibrationBuffers();

        const tick = () => {
          if (!audioCtx || !stream) return;
          analyser.getFloatTimeDomainData(timeSamples);
          analyser.getFloatFrequencyData(freqDb);

          const nowMs = performance.now();
          const dtSec = lastTickMs > 0 ? Math.max(0.008, Math.min(0.1, (nowMs - lastTickMs) / 1000)) : 0.016;
          lastTickMs = nowMs;

          let sumSq = 0;
          for (let i = 0; i < timeSamples.length; i++) {
            sumSq += timeSamples[i] * timeSamples[i];
          }
          const rms = Math.sqrt(sumSq / timeSamples.length);
          const timeLevelDb = rms > 0 ? 20 * Math.log10(rms) : -100;
          const harmonicity = computePitchHarmonicity(timeSamples, audioCtx.sampleRate);
          const crestFactor = computeImpulseCrest(timeSamples);

          let neuralVerdict: NeuralAudioVerdict | undefined;
          if (neuralClassifier && neuralClassifier.getStatus() === 'ready') {
            const hop = Math.min(
              timeSamples.length,
              Math.max(1, Math.round(dtSec * audioCtx.sampleRate)),
            );
            neuralClassifier.pushPcm(
              timeSamples.subarray(timeSamples.length - hop),
              audioCtx.sampleRate,
              nowMs,
            );
            neuralVerdict = neuralClassifier.getLatestVerdict(nowMs) ?? undefined;
          }

          const analysis = computeBandSpectralFeatures(
            freqDb,
            audioCtx.sampleRate,
            analyser.fftSize,
            floorBandPower,
          );
          const fingerprintMatch = activeFingerprint
            ? matchBreathFingerprint(analysis.rawBandPower, activeFingerprint, {
                flatness: analysis.spectral.flatness,
                crestFactor,
              })
            : floorBandPower
              ? matchUncalibratedBreath(analysis.rawBandPower, floorBandPower)
              : null;
          const spectral = {
            ...analysis.spectral,
            bandEnergy: [...analysis.rawBandPower],
            harmonicity,
            crestFactor,
            neuralVerdict,
            fingerprintRejected: fingerprintMatch ? !fingerprintMatch.matched : false,
            acousticSnr: fingerprintMatch?.snr,
            breathThreshold: activeFingerprint?.threshold ?? UNCALIBRATED_SNR_MIN,
            calibrationMatchPct: activeFingerprint
              ? Math.round(Math.max(0, fingerprintMatch?.cosineSim ?? 0) * 100)
              : undefined,
          };
          const rawLevelDb = analysis.bandLevelDb ?? timeLevelDb;
          if (smoothLevelDb === null) {
            smoothLevelDb = rawLevelDb;
          } else {
            const alpha = rawLevelDb > smoothLevelDb ? 0.55 : 0.35;
            smoothLevelDb += alpha * (rawLevelDb - smoothLevelDb);
          }
          const tSec = (nowMs - startedAtMs) / 1000;
          const frame = detector.push(tSec, smoothLevelDb, spectral);

          if (frame.calibrating) {
            if (tSec >= CALIBRATION_WARMUP_SEC) {
              for (let b = 0; b < BREATH_BAND_COUNT; b++) {
                calBandSamples[b].push(analysis.rawBandPower[b]);
              }
            }
          } else if (!floorBandPower) {
            floorBandPower = calBandSamples.map((samples) =>
              samples.length > 0 ? Math.max(0, percentile(samples, 0.35)) : 0,
            );
          } else if (frame.liveState === 'quiet') {
            for (let b = 0; b < BREATH_BAND_COUNT; b++) {
              const pNow = analysis.rawBandPower[b];
              const rate = pNow < floorBandPower[b] ? 0.06 : 0.005;
              floorBandPower[b] += rate * (pNow - floorBandPower[b]);
            }
          }

          callbacks.onFrame?.(frame);
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);

        const rawSettings = settings as MediaTrackSettings & {
          echoCancellation?: boolean;
          noiseSuppression?: boolean;
          autoGainControl?: boolean;
        };

        return {
          label: track?.label?.trim() || 'Active microphone',
          sampleRate: rawSettings.sampleRate,
          channelCount: rawSettings.channelCount,
          echoCancellation: rawSettings.echoCancellation,
          noiseSuppression: rawSettings.noiseSuppression,
          autoGainControl: rawSettings.autoGainControl,
        };
      } catch (err) {
        stop();
        const msg = err instanceof Error ? err.message : 'Failed to start microphone probe.';
        callbacks.onError?.(msg);
        throw err;
      }
    },

    setMode(mode: BreathProbeMode) {
      detector.setMode(mode);
    },

    setProfile(profile: PersonalBreathProfile | null) {
      activeProfile = profile;
      detector.setProfile(profile);
    },

    setFingerprint(profile: BreathFingerprintProfile | null) {
      activeFingerprint = profile;
    },

    setNeuralClassifier(classifier: NeuralBreathClassifier | null) {
      neuralClassifier = classifier;
    },

    setAcceptExhaleHum(on: boolean) {
      acceptExhaleHum = on;
      detector.setAcceptExhaleHum(on);
    },

    recalibrate() {
      resetCalibrationBuffers();
      detector.recalibrate();
      startedAtMs = performance.now();
    },

    flipPolarity() {
      detector.flipPolarity();
    },

    stop,
  };
}
