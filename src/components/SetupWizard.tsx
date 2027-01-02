import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSensors } from '../sensors';
import {
  OPEN_SETUP_WIZARD_EVENT,
  completeSetupWizard,
  nextSetupStep,
  shouldAutoOpenSetupWizard,
} from '../prefs/setupWizard';
import type { SetupWizardStep } from '../prefs/setupWizard';
import { BreathCalibration } from './BreathCalibration';
import './SetupWizard.css';

export interface SetupWizardProps {
  open: boolean;
  step?: SetupWizardStep;
  onClose: () => void;
}

export function SetupWizard({ open, step: stepProp, onClose }: SetupWizardProps) {
  const sensors = useSensors();
  const [stepState, setStepState] = useState<SetupWizardStep>(1);
  const step = stepProp ?? stepState;
  const calibrated = Boolean(sensors.breathFingerprint);

  useEffect(() => {
    if (open && stepProp === undefined) setStepState(1);
  }, [open, stepProp]);

  if (!open) return null;

  const finish = () => {
    completeSetupWizard();
    onClose();
  };

  const goNext = () => setStepState(nextSetupStep(step));

  const panel = (
    <div className="sw-backdrop" role="presentation">
      <div className="sw-panel" role="dialog" aria-modal="true" aria-label="Setup">
        <header className="sw-head">
          <div>
            <p className="sw-kicker">Step {step} of 3</p>
            <h2 className="sw-title">
              {step === 1 ? 'Sensors' : step === 2 ? 'Your Breath' : 'Ready to Practice'}
            </h2>
          </div>
          <button type="button" className="sw-close" onClick={finish}>
            Close
          </button>
        </header>

        {step === 1 && (
          <section className="sw-body">
            <button
              type="button"
              className="sw-primary"
              disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
              onClick={() =>
                sensors.hrStatus === 'connected' ? sensors.disconnectHr() : void sensors.connectHr()
              }
            >
              {sensors.hrStatus === 'connected'
                ? `Connected · ${sensors.liveBpm ?? '—'} bpm`
                : sensors.hrStatus === 'connecting'
                  ? 'Connecting…'
                  : 'Connect HR'}
            </button>
            <p className="sw-note">
              Headset and earbud mics, and Speaker Cue-Gate, are handled automatically.
            </p>
            {sensors.hrError && <p className="sw-note">{sensors.hrError}</p>}
            <div className="sw-actions">
              <button type="button" className="sw-link" onClick={goNext}>
                Skip (use 6:6 pace)
              </button>
              <button type="button" className="sw-primary sw-primary-quiet" onClick={goNext}>
                Next
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="sw-body">
            <p className="sw-note">Two quiet seconds, then eight seconds of natural breaths.</p>
            <BreathCalibration tone="surface" hideReset />
            <div className="sw-actions">
              <button type="button" className="sw-link" onClick={goNext}>
                {calibrated ? 'Keep existing' : 'Skip for now'}
              </button>
              <button type="button" className="sw-primary sw-primary-quiet" onClick={goNext}>
                Next
              </button>
            </div>
          </section>
        )}

        {step === 3 && (
          <section className="sw-body">
            <ul className="sw-summary">
              <li>Pacing: Heart-paced, or 6:6 if HR is disconnected</li>
              <li>Nadi Shodhana: 6:6:6 · Stereo Chimes</li>
              <li>Outdoor Walk Ujjayi: 6:6</li>
              <li>26 &amp; 2: 1 set · Narration ON · 7-day log</li>
            </ul>
            <button type="button" className="sw-primary" onClick={finish}>
              Start Practicing
            </button>
          </section>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(panel, document.body) : panel;
}

export function SetupWizardHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (shouldAutoOpenSetupWizard()) setOpen(true);
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SETUP_WIZARD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETUP_WIZARD_EVENT, onOpen);
  }, []);

  return <SetupWizard open={open} onClose={() => setOpen(false)} />;
}
