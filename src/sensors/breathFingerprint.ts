import type { MicCategory } from '../prefs/saneDefaults';

const BREATH_BAND_COUNT = 7;
const BREATH_BAND_EDGES_HZ = [60, 180, 400, 800, 1400, 2400, 4000, 6500] as const;

export const FINGERPRINT_STORAGE_KEY = 'bikram-breath-fingerprint-v1';
export const CALIBRATION_QUIET_SEC = 2;
export const CALIBRATION_TOTAL_SEC = 10;
/** Ignore mic spin-up before the quiet-floor window is measured. */
export const CALIBRATION_WARMUP_SEC = 0.35;
/** Single-nostril Nadi breaths shift away from open-nose calibration, but room noise must not pass. */
export const FINGERPRINT_COSINE_MIN = 0.65;
/** SNR override only when breath energy is unmistakably stronger than the personal threshold. */
export const FINGERPRINT_SNR_OVERRIDE_MULT = 2.4;
export const FINGERPRINT_ACTIVE_FLOOR_MULT = 1.45;
export const UNCALIBRATED_SNR_MIN = 0.28;
const NASAL_CORE_MIN_HZ = 400;
const NASAL_CORE_MAX_HZ = 3500;
const ACTIVE_BAND_MIN = 2;
const ACTIVE_BAND_MAX = 4;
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

export function nasalCoreBandIndices(): number[] {
  const bands: number[] = [];
  for (let i = 0; i < BREATH_BAND_COUNT; i++) {
    const lo = BREATH_BAND_EDGES_HZ[i] ?? 0;
    const hi = BREATH_BAND_EDGES_HZ[i + 1] ?? lo;
    if (hi > NASAL_CORE_MIN_HZ && lo < NASAL_CORE_MAX_HZ) bands.push(i);
  }
  return bands;
}

export function activeBreathBands(profile: BreathFingerprintProfile | null): number[] {
  if (!profile) return nasalCoreBandIndices();
  const ranked = profile.fingerprint
    .map((value, index) => ({
      index,
      score: Math.max(value, profile.snrWeights[index] ?? 0),
    }))
    .filter((band) => band.score > 1e-6)
    .sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, ACTIVE_BAND_MAX);
  const lead = top[0]?.score ?? 0;
  const kept = top.filter((band, order) => order < ACTIVE_BAND_MIN || band.score >= lead * 0.18);
  const bands = kept.map((band) => band.index).sort((a, b) => a - b);
  return bands.length >= ACTIVE_BAND_MIN ? bands : nasalCoreBandIndices();
}

function cosineOnBands(
  a: readonly number[],
  b: readonly number[],
  bands: readonly number[],
): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const i of bands) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 1e-12) return 0;
  return dot / denom;
}

export function bandSnr(
  energy: readonly number[],
  quietMean: readonly number[],
  quietVar: readonly number[],
  bands: readonly number[] = Array.from({ length: BREATH_BAND_COUNT }, (_, i) => i),
): number {
  if (bands.length === 0) return 0;
  let acc = 0;
  for (const i of bands) {
    const floor = Math.max(1e-12, quietMean[i] ?? 0);
    const spread = Math.sqrt(Math.max(1e-12, quietVar[i] ?? 0));
    const delta = Math.max(0, (energy[i] ?? 0) - floor);
    acc += delta / (floor + spread);
  }
  return acc / bands.length;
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
  const coreBands = nasalCoreBandIndices();
  const kept: number[][] = [];
  const snrSums = new Array<number>(BREATH_BAND_COUNT).fill(0);

  for (const frame of breathFrames) {
    if (!isBandVector(frame)) continue;
    const coreSnr = bandSnr(frame, quietMean, quietVar, coreBands);
    if (coreSnr < 0.35) continue;
    const delta = deltaEnergy(frame, quietMean);
    const unit = unitNormalize(delta);
    if (!unit) continue;
    kept.push(frame);
    for (let i = 0; i < BREATH_BAND_COUNT; i++) {
      const floor = Math.max(1e-12, quietMean[i] ?? 0);
      snrSums[i] += Math.max(0, frame[i] - floor) / floor;
    }
  }

  if (kept.length < 3) return null;

  const units: number[][] = [];
  for (const frame of kept) {
    const unit = unitNormalize(deltaEnergy(frame, quietMean));
    if (unit) units.push(unit);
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
  const active = activeBreathBands({
    micCategory: 'built-in',
    quietMean: [...quietMean],
    quietVar: [...quietVar],
    fingerprint,
    snrWeights,
    threshold: 0.28,
    cosineMin: FINGERPRINT_COSINE_MIN,
    calibratedAt: 0,
  });
  const snrs = kept.map((frame) => bandSnr(frame, quietMean, quietVar, active));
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

function activeBandsAboveFloor(
  energy: readonly number[],
  quietMean: readonly number[],
  bands: readonly number[],
): number {
  let count = 0;
  for (const i of bands) {
    const floor = Math.max(1e-12, quietMean[i] ?? 0);
    if ((energy[i] ?? 0) > floor * FINGERPRINT_ACTIVE_FLOOR_MULT) count += 1;
  }
  return count;
}

export function matchUncalibratedBreath(
  energy: readonly number[],
  quietMean: readonly number[],
  quietVar?: readonly number[],
): FingerprintMatch {
  const bands = nasalCoreBandIndices();
  const variance = quietVar && quietVar.length === BREATH_BAND_COUNT ? quietVar : quietMean.map(() => 0);
  const snr = bandSnr(energy, quietMean, variance, bands);
  const raised = activeBandsAboveFloor(energy, quietMean, bands);
  const matched = snr >= UNCALIBRATED_SNR_MIN && raised >= 2;
  return { cosineSim: 0, snr, matched };
}

export function matchBreathFingerprint(
  energy: readonly number[],
  profile: BreathFingerprintProfile,
  spectral?: { flatness?: number; crestFactor?: number },
): FingerprintMatch {
  const bands = activeBreathBands(profile);
  const snr = bandSnr(energy, profile.quietMean, profile.quietVar, bands);
  const delta = deltaEnergy(energy, profile.quietMean);
  const weighted = delta.map((v, i) => v * (profile.snrWeights[i] ?? 1));
  const unit = unitNormalize(weighted) ?? unitNormalize(delta);
  const cosineSim = unit ? cosineOnBands(unit, profile.fingerprint, bands) : 0;
  const cosineFloor = FINGERPRINT_COSINE_MIN;
  const snrOk = snr >= profile.threshold;
  const cosineOk = cosineSim >= cosineFloor;
  const flatEnough =
    spectral?.flatness === undefined || spectral.flatness >= OVERRIDE_FLATNESS_MIN;
  const notImpulse =
    spectral?.crestFactor === undefined || spectral.crestFactor < OVERRIDE_CREST_MAX;
  const snrOverride =
    snr >= profile.threshold * FINGERPRINT_SNR_OVERRIDE_MULT &&
    activeBandsAboveFloor(energy, profile.quietMean, bands) >= Math.min(2, bands.length) &&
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
