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
    expect(FINGERPRINT_COSINE_MIN).toBeGreaterThanOrEqual(0.78);
    expect(FINGERPRINT_COSINE_MIN).toBeLessThanOrEqual(0.82);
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
