import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FINGERPRINT_COSINE_MIN,
  bandSnr,
  buildBreathFingerprintProfile,
  captureQuietFloor,
  clearFingerprintProfile,
  cosineSimilarity7,
  extractBreathFingerprint,
  loadFingerprintMap,
  matchBreathFingerprint,
  saveFingerprintProfile,
  unitNormalize,
} from './breathFingerprint';

const quiet = [0.02, 0.02, 0.03, 0.03, 0.02, 0.02, 0.01];
const breath = [0.04, 0.05, 0.12, 0.22, 0.28, 0.18, 0.08];
const click = [0.4, 0.08, 0.03, 0.02, 0.02, 0.02, 0.02];

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('personal 7-band breath fingerprint', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it('captures the quiet-floor mean and variance across 7 bands', () => {
    const floor = captureQuietFloor([
      quiet,
      quiet.map((v) => v + 0.002),
      quiet.map((v) => v - 0.001),
    ]);
    expect(floor).not.toBeNull();
    expect(floor!.quietMean).toHaveLength(7);
    expect(floor!.quietVar).toHaveLength(7);
    expect(floor!.quietMean[3]).toBeGreaterThan(0.02);
    expect(floor!.quietVar[0]).toBeGreaterThan(0);
  });

  it('extracts a unit-length personal fingerprint and scores cosine similarity', () => {
    const floor = captureQuietFloor([quiet, quiet, quiet])!;
    const extracted = extractBreathFingerprint(floor.quietMean, floor.quietVar, [
      breath,
      breath.map((v) => v * 1.05),
      breath.map((v) => v * 0.95),
      breath,
    ]);
    expect(extracted).not.toBeNull();
    const unit = unitNormalize(extracted!.fingerprint)!;
    expect(unit.reduce((s, v) => s + v * v, 0)).toBeCloseTo(1, 5);
    expect(cosineSimilarity7(extracted!.fingerprint, extracted!.fingerprint)).toBeCloseTo(1, 5);
    expect(FINGERPRINT_COSINE_MIN).toBeGreaterThanOrEqual(0.62);
    expect(FINGERPRINT_COSINE_MIN).toBeLessThanOrEqual(0.68);
  });

  it('matches the user breath and rejects a non-breath thump', () => {
    const profile = buildBreathFingerprintProfile(
      'earbud',
      [quiet, quiet, quiet, quiet],
      [breath, breath, breath, breath],
    )!;
    const hit = matchBreathFingerprint(breath, profile);
    const miss = matchBreathFingerprint(click, profile);
    expect(hit.matched).toBe(true);
    expect(hit.cosineSim).toBeGreaterThanOrEqual(profile.cosineMin);
    expect(miss.matched).toBe(false);
    expect(bandSnr(breath, profile.quietMean, profile.quietVar)).toBeGreaterThan(profile.threshold);
  });

  it('accepts a spectrally shifted single-nostril breath and a strong active-band SNR override', () => {
    const profile = buildBreathFingerprintProfile(
      'earbud',
      [quiet, quiet, quiet, quiet],
      [breath, breath, breath, breath],
    )!;
    const nostril = [0.03, 0.04, 0.05, 0.08, 0.12, 0.22, 0.26];
    const shifted = matchBreathFingerprint(nostril, { ...profile, cosineMin: 0.8 });
    expect(shifted.cosineSim).toBeLessThan(0.8);
    expect(shifted.cosineSim).toBeGreaterThanOrEqual(FINGERPRINT_COSINE_MIN);
    expect(shifted.matched).toBe(true);

    const overrideFrame = [0.02, 0.02, 0.03, 0.08, 0.03, 0.03, 0.5];
    const overridden = matchBreathFingerprint(overrideFrame, profile, { flatness: 0.42, crestFactor: 2.1 });
    expect(overridden.cosineSim).toBeLessThan(FINGERPRINT_COSINE_MIN);
    expect(overridden.snr).toBeGreaterThan(profile.threshold * 2.4);
    expect(overridden.matched).toBe(true);
    expect(
      matchBreathFingerprint(overrideFrame, profile, { flatness: 0.04, crestFactor: 2.1 }).matched,
    ).toBe(false);

    const room = [0.028, 0.027, 0.036, 0.034, 0.026, 0.025, 0.016];
    expect(matchBreathFingerprint(room, profile, { flatness: 0.4, crestFactor: 2 }).matched).toBe(false);
    expect(matchBreathFingerprint(quiet, profile).matched).toBe(false);
  });

  it('relaxes a stored 0.8 cosine floor when loading an older calibration', () => {
    const profile = buildBreathFingerprintProfile(
      'built-in',
      [quiet, quiet, quiet],
      [breath, breath, breath],
    )!;
    saveFingerprintProfile({ ...profile, cosineMin: 0.8 });
    expect(loadFingerprintMap()['built-in']?.cosineMin).toBe(FINGERPRINT_COSINE_MIN);
  });

  it('stores and clears profiles per mic category', () => {
    const earbud = buildBreathFingerprintProfile(
      'earbud',
      [quiet, quiet, quiet],
      [breath, breath, breath],
    )!;
    const builtIn = buildBreathFingerprintProfile(
      'built-in',
      [quiet, quiet, quiet],
      [breath.map((v) => v * 0.8), breath, breath],
    )!;
    saveFingerprintProfile(earbud);
    saveFingerprintProfile(builtIn);
    expect(loadFingerprintMap().earbud?.micCategory).toBe('earbud');
    expect(loadFingerprintMap()['built-in']?.micCategory).toBe('built-in');
    clearFingerprintProfile('earbud');
    expect(loadFingerprintMap().earbud).toBeUndefined();
    expect(loadFingerprintMap()['built-in']?.micCategory).toBe('built-in');
  });
});
