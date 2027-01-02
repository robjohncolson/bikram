import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FINGERPRINT_STORAGE_KEY } from '../sensors/breathFingerprint';
import {
  SANE_DEFAULTS_EPOCH_KEY,
  applySaneDefaultsMigration,
  resetToSaneDefaults,
} from './saneDefaults';
import {
  SETUP_WIZARD_KEY,
  completeSetupWizard,
  loadSetupWizardCompleted,
  nextSetupStep,
  shouldAutoOpenSetupWizard,
} from './setupWizard';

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

describe('setup wizard persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it('advances Next and Skip through the three steps', () => {
    expect(nextSetupStep(1)).toBe(2);
    expect(nextSetupStep(2)).toBe(3);
    expect(nextSetupStep(3)).toBe(3);
  });

  it('auto-opens only for a fresh install and stays closed after Start Practicing', () => {
    expect(shouldAutoOpenSetupWizard()).toBe(true);
    applySaneDefaultsMigration();
    expect(shouldAutoOpenSetupWizard()).toBe(true);
    completeSetupWizard();
    expect(loadSetupWizardCompleted()).toBe(true);
    expect(localStorage.getItem(SETUP_WIZARD_KEY)).toBe('done');
    expect(shouldAutoOpenSetupWizard()).toBe(false);
  });

  it('does not nag a returning install that already has defaults or a calibration', () => {
    localStorage.setItem(SANE_DEFAULTS_EPOCH_KEY, '1');
    expect(shouldAutoOpenSetupWizard()).toBe(false);

    localStorage.clear();
    localStorage.setItem(FINGERPRINT_STORAGE_KEY, JSON.stringify({ earbud: { micCategory: 'earbud' } }));
    expect(shouldAutoOpenSetupWizard()).toBe(false);
  });

  it('resets sane defaults without wiping a saved breath calibration', () => {
    localStorage.setItem(FINGERPRINT_STORAGE_KEY, JSON.stringify({ earbud: { kept: true } }));
    applySaneDefaultsMigration();
    localStorage.setItem('bikram-nadi-v1', JSON.stringify({ countSec: 4, holdSec: 2 }));
    resetToSaneDefaults();
    expect(JSON.parse(localStorage.getItem('bikram-nadi-v1')!)).toMatchObject({
      countSec: 6,
      holdSec: 6,
    });
    expect(localStorage.getItem(FINGERPRINT_STORAGE_KEY)).toContain('kept');
  });
});
