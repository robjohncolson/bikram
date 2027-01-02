import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import type { SettingsScreen } from '../prefs/saneDefaults';

const activityState: {
  screen: SettingsScreen;
  nadi: Record<string, unknown> | null;
  practice: Record<string, unknown> | null;
} = {
  screen: 'nadi',
  nadi: null,
  practice: null,
};

const sensorState: {
  breathFingerprint: { micCategory: 'earbud' | 'built-in' } | null;
  micSource: string;
} = {
  breathFingerprint: null,
  micSource: 'built-in',
};

vi.mock('../sensors', () => ({
  useSensors: () => ({
    btSupported: true,
    hrStatus: 'idle',
    hrDeviceName: '',
    hrError: '',
    liveBpm: null,
    connectHr: async () => {},
    disconnectHr: () => {},
    micActive: false,
    micLabel: '',
    micSource: sensorState.micSource,
    micError: '',
    availableMics: [{ deviceId: 'mic-1', label: 'Built-in mic' }],
    preferredMicId: '',
    refreshMics: async () => [],
    toggleMic: async () => {},
    selectMic: async () => {},
    breathFingerprint: sensorState.breathFingerprint,
    startMic: async () => {},
    subscribeBreathFrames: () => () => {},
    saveBreathFingerprint: () => {},
    clearBreathFingerprint: () => {},
    neuralEnabled: false,
    neuralStatus: 'off',
    neuralError: '',
    neuralTopLabel: '',
    setNeuralEnabled: async () => {},
    breathMeterEnabled: false,
    setBreathMeterEnabled: () => {},
    activeEntropySources: ['crypto'],
  }),
}));

vi.mock('./StudioChromeContext', () => ({
  useStudioChrome: () => ({
    activeSheet: 'sensors',
    closeSheet: () => {},
    cueGateMic: false,
    cueGateMode: 'auto',
    setCueGateMode: () => {},
    dubSynthEnabled: true,
    setDubSynthEnabled: () => {},
    dubSynthVolume: 0.45,
    setDubSynthVolume: () => {},
  }),
}));

vi.mock('./ActivitySettingsContext', () => ({
  useActivitySettings: () => ({
    screen: activityState.screen,
    nadi: activityState.nadi,
    practice: activityState.practice,
    setScreen: () => {},
    setNadi: () => {},
    setPractice: () => {},
  }),
}));

import { SensorsSheet } from './SensorsSheet';

const nadiBridge = {
  pranayama: 'nadi',
  outdoorWalk: false,
  countSec: 6,
  holdSec: 6,
  haptics: true,
  targetMode: 'auto',
  manualRounds: 8,
  autoTargetRounds: 8,
  walkDurationMin: 30,
  turnaroundRatio: 0.5,
  walkBeatsPerBreath: 12,
  walkBeatOptions: [6, 8, 10, 12],
  walkBeatLabel: (beats: number) => `${beats / 2}:${beats / 2}`,
  drumOn: true,
  orchestraOn: true,
  breathToneOn: true,
  drumVolume: 0.7,
  orchestraVolume: 0.7,
  breathToneVolume: 0.7,
  hrConnected: false,
  selectPranayama: () => {},
  setOutdoorWalk: () => {},
  setCountSec: () => {},
  setHoldSec: () => {},
  setHaptics: () => {},
  setTargetMode: () => {},
  setWalkDurationMin: () => {},
  setTurnaroundRatio: () => {},
  setWalkBeatsPerBreath: () => {},
  setDrumOn: () => {},
  setOrchestraOn: () => {},
  setBreathToneOn: () => {},
  setDrumVolume: () => {},
  setOrchestraVolume: () => {},
  setBreathToneVolume: () => {},
};

const practiceBridge = {
  sets: 1,
  coverageWindow: '7d',
  breathAudio: 'swell',
  voiceEnabled: true,
  volume: 0.8,
  muted: false,
  hrConnected: false,
  setSets: () => {},
  setCoverageWindow: () => {},
  setBreathAudio: () => {},
  setVoiceEnabled: () => {},
  setVolume: () => {},
  toggleMute: () => {},
  exportJson: () => {},
  openImport: () => {},
  transferMsg: null,
};

function renderSheet(advancedOpen = false): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SensorsSheet advancedOpen={advancedOpen} />
    </MemoryRouter>,
  );
}

describe('compact Settings sheet', () => {
  beforeEach(() => {
    activityState.screen = 'nadi';
    activityState.nadi = nadiBridge;
    activityState.practice = null;
    sensorState.breathFingerprint = null;
    sensorState.micSource = 'built-in';
  });

  it('shows three Nadi rows and hides secondary controls until Advanced opens', () => {
    const html = renderSheet(false);
    expect(html).toContain('Sensors &amp; Setup');
    expect(html).toContain('Connect HR');
    expect(html).toContain('Setup / Calibrate');
    expect(html).toContain('Default detector');
    expect(html).toContain('Breath / Hold');
    expect(html).toContain('6:6:6');
    expect(html).toContain('Noisy Room Filter Off');
    expect(html).toContain('Advanced ▸');
    expect(html).not.toContain('Drum Beat');
    expect(html).not.toContain('Star Orchestra');
    expect(html).not.toContain('Star Synth');
    expect(html).not.toContain('Cue-Gate Auto');
    expect(html).not.toContain('Breath microphone');
    expect(html).not.toContain('Reset Breath Calibration');
    expect(html).not.toContain('Reset to Sane Defaults');
    expect(html).not.toContain('Show Breath Meter');
    expect(html).not.toContain('Calibrate My Breath (10s)');
    expect(html).not.toContain('Reconnect Powerbeats');
    expect(html).not.toContain('Swap in/out');
  });

  it('badges a saved headset calibration on the daily sheet', () => {
    sensorState.breathFingerprint = { micCategory: 'earbud' };
    sensorState.micSource = 'unknown';
    const html = renderSheet(false);
    expect(html).toContain('Calibrated · headset');
    expect(html).not.toContain('Default detector');
  });

  it('shows the Ujjayi pace stepper and hides the mixer until Advanced opens', () => {
    activityState.screen = 'ujjayi';
    activityState.nadi = { ...nadiBridge, pranayama: 'ujjayi' };
    const closed = renderSheet(false);
    expect(closed).toContain('3:3');
    expect(closed).toContain('4:4');
    expect(closed).toContain('5:5');
    expect(closed).toContain('6:6');
    expect(closed).not.toContain('Breath / Hold');
    expect(closed).not.toContain('Drum Beat');
    expect(closed).not.toContain('Outdoor Walk');

    const open = renderSheet(true);
    expect(open).toContain('Drum Beat');
    expect(open).toContain('Star Orchestra');
    expect(open).toContain('Breath Tones');
    expect(open).toContain('Star Synth On');
  });

  it('shows Narration Voice on 26 & 2 and hides overrides until Advanced opens', () => {
    activityState.screen = 'practice';
    activityState.nadi = null;
    activityState.practice = practiceBridge;
    const closed = renderSheet(false);
    expect(closed).toContain('Narration Voice On');
    expect(closed).not.toContain('1 set');
    expect(closed).not.toContain('Last 7 days');
    expect(closed).not.toContain('Swell');

    const open = renderSheet(true);
    expect(open).toContain('1 set');
    expect(open).toContain('Last 7 days');
    expect(open).toContain('Swell');
    expect(open).toContain('Cue-Gate Auto');
    expect(open).toContain('Breath microphone');
    expect(open).toContain('Reset Breath Calibration');
    expect(open).toContain('Reset to Sane Defaults');
    expect(open).toContain('Show Breath Meter Off');
  });
});
