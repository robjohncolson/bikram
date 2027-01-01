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
    micSource: 'built-in',
    micError: '',
    availableMics: [],
    preferredMicId: '',
    refreshMics: async () => [],
    toggleMic: async () => {},
    selectMic: async () => {},
    breathFingerprint: null,
    startMic: async () => {},
    subscribeBreathFrames: () => () => {},
    saveBreathFingerprint: () => {},
    clearBreathFingerprint: () => {},
    neuralEnabled: false,
    neuralStatus: 'off',
    neuralError: '',
    neuralTopLabel: '',
    setNeuralEnabled: async () => {},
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

function renderSheet(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SensorsSheet />
    </MemoryRouter>,
  );
}

describe('unified Settings sheet', () => {
  beforeEach(() => {
    activityState.screen = 'nadi';
    activityState.nadi = nadiBridge;
    activityState.practice = null;
  });

  it('shows Nadi controls only on the Nadi screen and drops retired controls', () => {
    const html = renderSheet();
    expect(html).toContain('Settings');
    expect(html).toContain('Connect HR');
    expect(html).toContain('Calibrate My Breath (10s)');
    expect(html).toContain('Star synth On');
    expect(html).toContain('Noisy Room Filter (YAMNet)');
    expect(html).toContain('Noisy Room Filter Off');
    expect(html).toContain('Nadi Shodhana');
    expect(html).toContain('Kumbhaka hold');
    expect(html).toContain('Stereo chimes stay on');
    expect(html).not.toContain('Ujjayi / Outdoor Walk');
    expect(html).not.toContain('26 &amp; 2');
    expect(html).not.toContain('Reconnect Powerbeats');
    expect(html).not.toContain('Swap in/out');
    expect(html).not.toContain('Swap In/Out');
  });

  it('shows Ujjayi controls only on the Ujjayi screen', () => {
    activityState.screen = 'ujjayi';
    activityState.nadi = { ...nadiBridge, pranayama: 'ujjayi' };
    const html = renderSheet();
    expect(html).toContain('Ujjayi / Outdoor Walk');
    expect(html).toContain('Drum Beat');
    expect(html).toContain('Ujjayi breath count');
    expect(html).toContain('Ujjayi hold');
    expect(html).not.toContain('Nadi Shodhana');
    expect(html).not.toContain('26 &amp; 2');
  });

  it('shows 26 & 2 controls only on the practice screen', () => {
    activityState.screen = 'practice';
    activityState.nadi = null;
    activityState.practice = practiceBridge;
    const html = renderSheet();
    expect(html).toContain('26 &amp; 2');
    expect(html).toContain('1 set');
    expect(html).toContain('Last 7 days');
    expect(html).toContain('Swell');
    expect(html).toContain('Narration On');
    expect(html).toContain('Narration Off');
    expect(html).not.toContain('Nadi Shodhana');
    expect(html).not.toContain('Ujjayi / Outdoor Walk');
  });
});
