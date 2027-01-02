import { SETUP_WIZARD_ELIGIBILITY_KEY, captureSetupWizardEligibility } from './saneDefaults';

export const SETUP_WIZARD_KEY = 'bikram-setup-wizard-v1';
export const OPEN_SETUP_WIZARD_EVENT = 'bikram-open-setup-wizard';

export type SetupWizardStep = 1 | 2 | 3;

export function loadSetupWizardCompleted(): boolean {
  try {
    return localStorage.getItem(SETUP_WIZARD_KEY) === 'done';
  } catch {
    return false;
  }
}

export function completeSetupWizard(): void {
  try {
    localStorage.setItem(SETUP_WIZARD_KEY, 'done');
  } catch {
    // storage optional
  }
}

function hasBreathCalibration(): boolean {
  try {
    const raw = localStorage.getItem('bikram-breath-fingerprint-v1');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as unknown;
    return Boolean(parsed && typeof parsed === 'object' && Object.keys(parsed as object).length > 0);
  } catch {
    return false;
  }
}

/** Auto-open once on a truly fresh install. Returning users are never nagged. */
export function shouldAutoOpenSetupWizard(): boolean {
  captureSetupWizardEligibility();
  if (loadSetupWizardCompleted()) return false;
  if (hasBreathCalibration()) return false;
  try {
    return localStorage.getItem(SETUP_WIZARD_ELIGIBILITY_KEY) === 'fresh';
  } catch {
    return false;
  }
}

export function nextSetupStep(step: SetupWizardStep): SetupWizardStep {
  if (step === 1) return 2;
  return 3;
}

export function requestSetupWizard(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(OPEN_SETUP_WIZARD_EVENT));
}
