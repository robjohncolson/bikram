/** One-time sane-default migration and runtime helpers for unified settings. */

export const SANE_DEFAULTS_EPOCH_KEY = 'bikram-sane-defaults-v1';
export const SANE_DEFAULTS_EPOCH = 1;

export const NADI_STORAGE_KEY = 'bikram-nadi-v1';
export const PRACTICE_STORAGE_KEY = 'bikram-practice-v3';
export const PRACTICE_LEGACY_STORAGE_KEY = 'bikram-practice-v2';
export const SENSORS_STORAGE_KEY = 'bikram-sensors-v1';
export const DUB_SYNTH_KEY = 'bikram-dub-synth-v1';
export const CUE_GATE_STORAGE_KEY = 'bikram-cue-gate-v1';
export const SETUP_WIZARD_ELIGIBILITY_KEY = 'bikram-setup-wizard-eligibility-v1';
const FINGERPRINT_STORAGE_KEY = 'bikram-breath-fingerprint-v1';
const JOURNAL_STORAGE_KEY = 'yoga-journal-v1';

export type CueGateMode = 'auto' | 'on' | 'off';
export type MicCategory = 'earbud' | 'built-in';
export type SettingsScreen = 'nadi' | 'ujjayi' | 'practice' | 'other';
export type AutoPaceMode = 'heart' | 'fixed';

export interface SettingsSectionVisibility {
  sensors: true;
  nadi: boolean;
  ujjayi: boolean;
  practice: boolean;
}

export function settingsSectionsFor(screen: SettingsScreen): SettingsSectionVisibility {
  return {
    sensors: true,
    nadi: screen === 'nadi',
    ujjayi: screen === 'ujjayi',
    practice: screen === 'practice',
  };
}

export function resolveAutoPace(hrConnected: boolean): AutoPaceMode {
  return hrConnected ? 'heart' : 'fixed';
}

export function resolveCueGate(
  mode: CueGateMode,
  micCategory: MicCategory | 'unknown',
  micActive: boolean,
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  if (!micActive) return false;
  return micCategory !== 'earbud';
}

export function micCategoryFromLabel(label: string, likelyBluetooth = false): MicCategory {
  if (likelyBluetooth) return 'earbud';
  return /bluetooth|hands-free|headset|headphones|beats|powerbeats|airpods|hfp|sco|earbud|buds/i.test(
    label,
  )
    ? 'earbud'
    : 'built-in';
}

function readJson(key: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage optional
  }
}

/**
 * Apply the unified sane defaults once. Later explicit changes stay put
 * because the epoch flag is written after the first pass.
 */
function storageHas(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/**
 * Record whether this browser is a fresh install before the sane-default
 * migration writes preference keys. Returning installs keep their history.
 */
export function captureSetupWizardEligibility(): void {
  try {
    if (localStorage.getItem(SETUP_WIZARD_ELIGIBILITY_KEY)) return;
    const returning =
      storageHas(SANE_DEFAULTS_EPOCH_KEY) ||
      storageHas(FINGERPRINT_STORAGE_KEY) ||
      storageHas(NADI_STORAGE_KEY) ||
      storageHas(PRACTICE_STORAGE_KEY) ||
      storageHas(PRACTICE_LEGACY_STORAGE_KEY) ||
      storageHas(SENSORS_STORAGE_KEY) ||
      storageHas(JOURNAL_STORAGE_KEY);
    localStorage.setItem(SETUP_WIZARD_ELIGIBILITY_KEY, returning ? 'returning' : 'fresh');
  } catch {
    // storage optional
  }
}

export function applySaneDefaultsMigration(): boolean {
  captureSetupWizardEligibility();
  try {
    if (localStorage.getItem(SANE_DEFAULTS_EPOCH_KEY) === String(SANE_DEFAULTS_EPOCH)) {
      return false;
    }
  } catch {
    return false;
  }

  const nadi = readJson(NADI_STORAGE_KEY) ?? {};
  writeJson(NADI_STORAGE_KEY, {
    ...nadi,
    countSec: 6,
    holdSec: nadi.pranayama === 'ujjayi' ? (typeof nadi.holdSec === 'number' ? nadi.holdSec : 0) : 6,
    audioMode: 'chimes',
    paceMode: 'heart',
  });

  const practice = readJson(PRACTICE_STORAGE_KEY) ?? readJson(PRACTICE_LEGACY_STORAGE_KEY) ?? {};
  writeJson(PRACTICE_STORAGE_KEY, {
    ...practice,
    sets: 1,
    coverageWindow: '7d',
    pace: 6,
    paceMode: 'heart',
    heartBeatsPerPhase: 6,
    breathAudio: 'swell',
    voiceEnabled: true,
  });

  const sensors = readJson(SENSORS_STORAGE_KEY) ?? {};
  writeJson(SENSORS_STORAGE_KEY, {
    ...sensors,
    preferredMicId: '',
    neuralEnabled: false,
  });

  const dub = readJson(DUB_SYNTH_KEY);
  writeJson(DUB_SYNTH_KEY, {
    enabled: true,
    volume:
      dub && typeof dub.volume === 'number' && Number.isFinite(dub.volume)
        ? Math.max(0.1, Math.min(1, dub.volume))
        : 0.45,
  });

  try {
    localStorage.setItem(CUE_GATE_STORAGE_KEY, 'auto');
    localStorage.setItem(SANE_DEFAULTS_EPOCH_KEY, String(SANE_DEFAULTS_EPOCH));
  } catch {
    // storage optional
  }
  return true;
}

export function loadCueGateMode(): CueGateMode {
  try {
    const raw = localStorage.getItem(CUE_GATE_STORAGE_KEY);
    if (raw === 'on' || raw === 'off' || raw === 'auto') return raw;
  } catch {
    // storage optional
  }
  return 'auto';
}

export function saveCueGateMode(mode: CueGateMode): void {
  try {
    localStorage.setItem(CUE_GATE_STORAGE_KEY, mode);
  } catch {
    // storage optional
  }
}

/** Restore sane defaults without touching breath calibration, logs, or the setup flag. */
export function resetToSaneDefaults(): void {
  try {
    localStorage.removeItem(SANE_DEFAULTS_EPOCH_KEY);
  } catch {
    return;
  }
  applySaneDefaultsMigration();
}
