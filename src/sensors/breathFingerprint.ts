import type { MicCategory } from '../prefs/saneDefaults';

const BREATH_BAND_COUNT = 7;

export const FINGERPRINT_STORAGE_KEY = 'bikram-breath-fingerprint-v1';
export const CALIBRATION_QUIET_SEC = 2;
export const CALIBRATION_TOTAL_SEC = 10;
/** Single-nostril Nadi breaths shift away from open-nose calibration, but room noise must not pass. */
export const FINGERPRINT_COSINE_MIN = 0.65;
/** SNR override only when breath energy is unmistakably stronger than the personal threshold. */
export const FINGERPRINT_SNR_OVERRIDE_MULT = 2.4;
export const FINGERPRINT_BROADBAND_BANDS = 5;
export const FINGERPRINT_BROADBAND_FLOOR_MULT = 1.45;
const OVERRIDE_FLATNESS_MIN = 0.12;
const OVERRIDE_CREST_MAX = 4.8;

export interface BreathFingerprintProfile {
  micCategory: MicCategory;
  quietMean: number[];
  quietVar: number[];
  fingerprint: number[];
  snrWeights: number[];
  threshold: number;
  cosineMin: number;
  calibratedAt: number;
}

export interface FingerprintMatch {
  cosineSim: number;
  snr: number;
  matched: boolean;
}

function isBandVector(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === BREATH_BAND_COUNT &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

export function unitNormalize(vec: readonly number[]): number[] | null {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-9) return null;
  return vec.map((v) => v / norm);
}

export function cosineSimilarity7(a: readonly number[], b: readonly number[]): number {
  if (a.length !== BREATH_BAND_COUNT || b.length !== BREATH_BAND_COUNT) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < BREATH_BAND_COUNT; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 1e-12) return 0;
  return dot / denom;
}

export function deltaEnergy(
  energy: readonly number[],
  quietMean: readonly number[],
): number[] {
  const out = new Array<number>(BREATH_BAND_COUNT);
  for (let i = 0; i < BREATH_BAND_COUNT; i++) {
    out[i] = Math.max(0, (energy[i] ?? 0) - (quietMean[i] ?? 0));
  }
  return out;
}

export function bandSnr(
  energy: readonly number[],
  quietMean: readonly number[],
  quietVar: readonly number[],
): number {
  let acc = 0;
  for (let i = 0; i < BREATH_BAND_COUNT; i++) {
    const floor = Math.max(1e-12, quietMean[i] ?? 0);
    const spread = Math.sqrt(Math.max(1e-12, quietVar[i] ?? 0));
    const delta = Math.max(0, (energy[i] ?? 0) - floor);
    acc += delta / (floor + spread);
  }
  return acc / BREATH_BAND_COUNT;
}

function meanAndVar(frames: readonly (readonly number[])[]): {
  mean: number[];
  variance: number[];
} {
  const mean = new Array<number>(BREATH_BAND_COUNT).fill(0);
  const variance = new Array<number>(BREATH_BAND_COUNT).fill(0);
  if (frames.length === 0) return { mean, variance };
  for (const frame of frames) {
    for (let i = 0; i < BREATH_BAND_COUNT; i++) mean[i] += frame[i] ?? 0;
  }
  for (let i = 0; i < BREATH_BAND_COUNT; i++) mean[i] /= frames.length;
  for (const frame of frames) {
    for (let i = 0; i < BREATH_BAND_COUNT; i++) {
      const d = (frame[i] ?? 0) - mean[i];
      variance[i] += d * d;
    }
  }
  for (let i = 0; i < BREATH_BAND_COUNT; i++) variance[i] /= frames.length;
  return { mean, variance };
}

export function captureQuietFloor(frames: readonly (readonly number[])[]): {
  quietMean: number[];
  quietVar: number[];
} | null {
  const valid = frames.filter(isBandVector);
  if (valid.length < 2) return null;
  const { mean, variance } = meanAndVar(valid);
  return { quietMean: mean, quietVar: variance };
}

export function extractBreathFingerprint(
  quietMean: readonly number[],
  quietVar: readonly number[],
  breathFrames: readonly (readonly number[])[],
): {
  fingerprint: number[];
  snrWeights: number[];
  threshold: number;
} | null {
  const units: number[][] = [];
  const snrSums = new Array<number>(BREATH_BAND_COUNT).fill(0);
  const snrs: number[] = [];

  for (const frame of breathFrames) {
    if (!isBandVector(frame)) continue;
    const snr = bandSnr(frame, quietMean, quietVar);
    if (snr < 0.35) continue;
    const delta = deltaEnergy(frame, quietMean);
    const unit = unitNormalize(delta);
    if (!unit) continue;
    units.push(unit);
    snrs.push(snr);
    for (let i = 0; i < BREATH_BAND_COUNT; i++) {
      const floor = Math.max(1e-12, quietMean[i] ?? 0);
      snrSums[i] += Math.max(0, frame[i] - floor) / floor;
    }
  }

  if (units.length < 3) return null;

  const centroid = new Array<number>(BREATH_BAND_COUNT).fill(0);
  for (const unit of units) {
    for (let i = 0; i < BREATH_BAND_COUNT; i++) centroid[i] += unit[i];
  }
  const fingerprint = unitNormalize(centroid);
  if (!fingerprint) return null;

  const snrWeightsRaw = snrSums.map((s) => s / units.length);
  const snrWeights = unitNormalize(snrWeightsRaw) ?? snrWeightsRaw.map(() => 1 / Math.sqrt(BREATH_BAND_COUNT));
  const sorted = [...snrs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] ?? 0.6;
  const threshold = Math.max(0.28, median * 0.42);

  return { fingerprint, snrWeights, threshold };
}

export function buildBreathFingerprintProfile(
  micCategory: MicCategory,
  quietFrames: readonly (readonly number[])[],
  breathFrames: readonly (readonly number[])[],
  now: number = Date.now(),
): BreathFingerprintProfile | null {
  const floor = captureQuietFloor(quietFrames);
  if (!floor) return null;
  const extracted = extractBreathFingerprint(floor.quietMean, floor.quietVar, breathFrames);
  if (!extracted) return null;
  return {
    micCategory,
    quietMean: floor.quietMean,
    quietVar: floor.quietVar,
    fingerprint: extracted.fingerprint,
    snrWeights: extracted.snrWeights,
    threshold: extracted.threshold,
    cosineMin: FINGERPRINT_COSINE_MIN,
    calibratedAt: now,
  };
}

function broadbandBandCount(
  energy: readonly number[],
  quietMean: readonly number[],
): number {
  let bands = 0;
  for (let i = 0; i < BREATH_BAND_COUNT; i++) {
    const floor = Math.max(1e-12, quietMean[i] ?? 0);
    if ((energy[i] ?? 0) > floor * FINGERPRINT_BROADBAND_FLOOR_MULT) bands += 1;
  }
  return bands;
}

export function matchBreathFingerprint(
  energy: readonly number[],
  profile: BreathFingerprintProfile,
  spectral?: { flatness?: number; crestFactor?: number },
): FingerprintMatch {
  const snr = bandSnr(energy, profile.quietMean, profile.quietVar);
  const delta = deltaEnergy(energy, profile.quietMean);
  const weighted = delta.map((v, i) => v * (profile.snrWeights[i] ?? 1));
  const unit = unitNormalize(weighted) ?? unitNormalize(delta);
  const cosineSim = unit ? cosineSimilarity7(unit, profile.fingerprint) : 0;
  const cosineFloor = FINGERPRINT_COSINE_MIN;
  const snrOk = snr >= profile.threshold;
  const cosineOk = cosineSim >= cosineFloor;
  const flatEnough =
    spectral?.flatness === undefined || spectral.flatness >= OVERRIDE_FLATNESS_MIN;
  const notImpulse =
    spectral?.crestFactor === undefined || spectral.crestFactor < OVERRIDE_CREST_MAX;
  const snrOverride =
    snr >= profile.threshold * FINGERPRINT_SNR_OVERRIDE_MULT &&
    broadbandBandCount(energy, profile.quietMean) >= FINGERPRINT_BROADBAND_BANDS &&
    flatEnough &&
    notImpulse;
  const matched = snrOk && (cosineOk || snrOverride);
  return { cosineSim, snr, matched };
}

function parseProfile(raw: unknown): BreathFingerprintProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<BreathFingerprintProfile>;
  if (
    (p.micCategory !== 'earbud' && p.micCategory !== 'built-in') ||
    !isBandVector(p.quietMean) ||
    !isBandVector(p.quietVar) ||
    !isBandVector(p.fingerprint) ||
    !isBandVector(p.snrWeights) ||
    typeof p.threshold !== 'number' ||
    typeof p.cosineMin !== 'number' ||
    typeof p.calibratedAt !== 'number'
  ) {
    return null;
  }
  return {
    micCategory: p.micCategory,
    quietMean: p.quietMean,
    quietVar: p.quietVar,
    fingerprint: p.fingerprint,
    snrWeights: p.snrWeights,
    threshold: p.threshold,
    cosineMin: FINGERPRINT_COSINE_MIN,
    calibratedAt: p.calibratedAt,
  };
}

export function loadFingerprintMap(): Partial<Record<MicCategory, BreathFingerprintProfile>> {
  try {
    const raw = localStorage.getItem(FINGERPRINT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<MicCategory, BreathFingerprintProfile>> = {};
    for (const key of ['earbud', 'built-in'] as const) {
      const profile = parseProfile(parsed[key]);
      if (profile) out[key] = profile;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveFingerprintProfile(profile: BreathFingerprintProfile): void {
  const map = loadFingerprintMap();
  map[profile.micCategory] = profile;
  try {
    localStorage.setItem(FINGERPRINT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // storage optional
  }
}

export function clearFingerprintProfile(micCategory: MicCategory): void {
  const map = loadFingerprintMap();
  delete map[micCategory];
  try {
    localStorage.setItem(FINGERPRINT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // storage optional
  }
}

export function fingerprintStatusLabel(
  profile: BreathFingerprintProfile | null,
  micCategory: MicCategory,
): string {
  if (!profile) return 'Using default detector';
  return micCategory === 'earbud' ? 'Personalized · headset' : 'Personalized · built-in';
}
