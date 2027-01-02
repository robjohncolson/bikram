import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const sensorState: {
  breathFingerprint: { micCategory: 'earbud' | 'built-in' } | null;
} = {
  breathFingerprint: null,
};

vi.mock('../sensors', () => ({
  useSensors: () => ({
    btSupported: true,
    hrStatus: 'idle',
    hrError: '',
    liveBpm: null,
    connectHr: async () => {},
    disconnectHr: () => {},
    breathFingerprint: sensorState.breathFingerprint,
    micSource: 'built-in',
    micActive: false,
    startMic: async () => {},
    subscribeBreathFrames: () => () => {},
    saveBreathFingerprint: () => {},
    clearBreathFingerprint: () => {},
  }),
}));

import { SetupWizard } from './SetupWizard';

describe('SetupWizard', () => {
  beforeEach(() => {
    sensorState.breathFingerprint = null;
  });

  it('renders the sensors step with Connect HR, Next, Skip, and Close', () => {
    const html = renderToStaticMarkup(<SetupWizard open step={1} onClose={() => {}} />);
    expect(html).toContain('Step 1 of 3');
    expect(html).toContain('Connect HR');
    expect(html).toContain('Speaker Cue-Gate, are handled automatically');
    expect(html).toContain('Skip (use 6:6 pace)');
    expect(html).toContain('Next');
    expect(html).toContain('Close');
  });

  it('embeds the 10-second breath calibration on step 2', () => {
    const html = renderToStaticMarkup(<SetupWizard open step={2} onClose={() => {}} />);
    expect(html).toContain('Your Breath');
    expect(html).toContain('Calibrate My Breath (10s)');
    expect(html).toContain('Skip for now');
    expect(html).toContain('Next');
  });

  it('summarizes sane defaults and offers Start Practicing', () => {
    const html = renderToStaticMarkup(<SetupWizard open step={3} onClose={() => {}} />);
    expect(html).toContain('Ready to Practice');
    expect(html).toContain('Heart-paced');
    expect(html).toContain('6:6:6 · Stereo Chimes');
    expect(html).toContain('Outdoor Walk Ujjayi: 6:6');
    expect(html).toContain('1 set · Narration ON · 7-day log');
    expect(html).toContain('Start Practicing');
  });

  it('offers Keep existing when a personal calibration is already saved', () => {
    sensorState.breathFingerprint = { micCategory: 'earbud' };
    const html = renderToStaticMarkup(<SetupWizard open step={2} onClose={() => {}} />);
    expect(html).toContain('Keep existing');
    expect(html).not.toContain('Skip for now');
    expect(html).toContain('Recalibrate');
  });
});
