import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CUE_GATE_STORAGE_KEY,
  DUB_SYNTH_KEY,
  NADI_STORAGE_KEY,
  PRACTICE_STORAGE_KEY,
  SANE_DEFAULTS_EPOCH_KEY,
  SENSORS_STORAGE_KEY,
  applySaneDefaultsMigration,
  resolveAutoPace,
  resolveCueGate,
  settingsSectionsFor,
} from './saneDefaults';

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

describe('sane defaults', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it('shows only the active screen sections', () => {
    expect(settingsSectionsFor('nadi')).toEqual({
      sensors: true,
      nadi: true,
      ujjayi: false,
      practice: false,
    });
    expect(settingsSectionsFor('ujjayi')).toEqual({
      sensors: true,
      nadi: false,
      ujjayi: true,
      practice: false,
    });
    expect(settingsSectionsFor('practice')).toEqual({
      sensors: true,
      nadi: false,
      ujjayi: false,
      practice: true,
    });
  });

  it('turns the speaker cue-gate off for a headset mic and on for a built-in mic', () => {
    expect(resolveCueGate('auto', 'earbud', true)).toBe(false);
    expect(resolveCueGate('auto', 'built-in', true)).toBe(true);
    expect(resolveCueGate('on', 'earbud', true)).toBe(true);
    expect(resolveCueGate('off', 'built-in', true)).toBe(false);
  });

  it('uses heart-paced breathing when HR is connected and 6:6 otherwise', () => {
    expect(resolveAutoPace(true)).toBe('heart');
    expect(resolveAutoPace(false)).toBe('fixed');
  });

  it('migrates stored prefs once and then respects later explicit changes', () => {
    localStorage.setItem(
      NADI_STORAGE_KEY,
      JSON.stringify({ countSec: 4, holdSec: 0, audioMode: 'silent', paceMode: 'fixed' }),
    );
    localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({ sets: 2, coverageWindow: 'today', paceMode: '4', voiceEnabled: false }),
    );
    localStorage.setItem(
      SENSORS_STORAGE_KEY,
      JSON.stringify({ preferredMicId: 'built-in', neuralEnabled: true }),
    );
    localStorage.setItem(DUB_SYNTH_KEY, JSON.stringify({ enabled: false, volume: 0.5 }));

    expect(applySaneDefaultsMigration()).toBe(true);
    expect(JSON.parse(localStorage.getItem(NADI_STORAGE_KEY)!)).toMatchObject({
      countSec: 6,
      holdSec: 6,
      audioMode: 'chimes',
      paceMode: 'heart',
    });
    expect(JSON.parse(localStorage.getItem(PRACTICE_STORAGE_KEY)!)).toMatchObject({
      sets: 1,
      coverageWindow: '7d',
      paceMode: 'heart',
      breathAudio: 'swell',
      voiceEnabled: true,
    });
    expect(JSON.parse(localStorage.getItem(SENSORS_STORAGE_KEY)!)).toMatchObject({
      preferredMicId: '',
      neuralEnabled: false,
    });
    expect(JSON.parse(localStorage.getItem(DUB_SYNTH_KEY)!)).toMatchObject({ enabled: true });
    expect(localStorage.getItem(CUE_GATE_STORAGE_KEY)).toBe('auto');

    localStorage.setItem(
      NADI_STORAGE_KEY,
      JSON.stringify({ countSec: 4, holdSec: 2, audioMode: 'chimes', paceMode: 'fixed' }),
    );
    expect(applySaneDefaultsMigration()).toBe(false);
    expect(JSON.parse(localStorage.getItem(NADI_STORAGE_KEY)!)).toMatchObject({
      countSec: 4,
      holdSec: 2,
    });
    expect(localStorage.getItem(SANE_DEFAULTS_EPOCH_KEY)).toBe('1');
  });
});
