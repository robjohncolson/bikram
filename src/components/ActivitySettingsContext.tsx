import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SettingsScreen } from '../prefs/saneDefaults';

export interface NadiSettingsBridge {
  pranayama: 'nadi' | 'ujjayi';
  outdoorWalk: boolean;
  countSec: 4 | 6 | 8;
  holdSec: 0 | 2 | 4 | 6 | 7 | 8;
  haptics: boolean;
  targetMode: 'auto' | 'manual' | 'open';
  manualRounds: number;
  autoTargetRounds: number;
  walkDurationMin: 20 | 30 | 40 | 45;
  turnaroundRatio: 0.5 | 0.48;
  walkBeatsPerBreath: number;
  walkBeatOptions: readonly number[];
  walkBeatLabel: (beats: number) => string;
  drumOn: boolean;
  orchestraOn: boolean;
  breathToneOn: boolean;
  drumVolume: number;
  orchestraVolume: number;
  breathToneVolume: number;
  hrConnected: boolean;
  selectPranayama: (kind: 'nadi' | 'ujjayi') => void;
  setOutdoorWalk: (on: boolean) => void;
  setCountSec: (n: 4 | 6 | 8) => void;
  setHoldSec: (n: 0 | 2 | 4 | 6 | 7 | 8) => void;
  setHaptics: (on: boolean) => void;
  setTargetMode: (mode: 'auto' | 'manual' | 'open', rounds?: number) => void;
  setWalkDurationMin: (min: 20 | 30 | 40 | 45) => void;
  setTurnaroundRatio: (ratio: 0.5 | 0.48) => void;
  setWalkBeatsPerBreath: (beats: number) => void;
  setDrumOn: (on: boolean) => void;
  setOrchestraOn: (on: boolean) => void;
  setBreathToneOn: (on: boolean) => void;
  setDrumVolume: (v: number) => void;
  setOrchestraVolume: (v: number) => void;
  setBreathToneVolume: (v: number) => void;
}

export interface PracticeSettingsBridge {
  sets: 1 | 2;
  coverageWindow: 'today' | '7d';
  breathAudio: 'ticks' | 'swell' | 'off';
  voiceEnabled: boolean;
  volume: number;
  muted: boolean;
  hrConnected: boolean;
  setSets: (sets: 1 | 2) => void;
  setCoverageWindow: (window: 'today' | '7d') => void;
  setBreathAudio: (style: 'ticks' | 'swell' | 'off') => void;
  setVoiceEnabled: (on: boolean) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  exportJson: () => void;
  openImport: () => void;
  transferMsg: string | null;
}

interface ActivitySettingsValue {
  screen: SettingsScreen;
  nadi: NadiSettingsBridge | null;
  practice: PracticeSettingsBridge | null;
  setScreen: (screen: SettingsScreen) => void;
  setNadi: (bridge: NadiSettingsBridge | null) => void;
  setPractice: (bridge: PracticeSettingsBridge | null) => void;
}

const DEFAULT_VALUE: ActivitySettingsValue = {
  screen: 'other',
  nadi: null,
  practice: null,
  setScreen: () => {},
  setNadi: () => {},
  setPractice: () => {},
};

const ActivitySettingsContext = createContext<ActivitySettingsValue>(DEFAULT_VALUE);

export function ActivitySettingsProvider({ children }: { children: ReactNode }) {
  const [screen, setScreen] = useState<SettingsScreen>('other');
  const [nadi, setNadi] = useState<NadiSettingsBridge | null>(null);
  const [practice, setPractice] = useState<PracticeSettingsBridge | null>(null);
  const value = useMemo(
    () => ({ screen, nadi, practice, setScreen, setNadi, setPractice }),
    [screen, nadi, practice],
  );
  return <ActivitySettingsContext.Provider value={value}>{children}</ActivitySettingsContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useActivitySettings(): ActivitySettingsValue {
  return useContext(ActivitySettingsContext);
}
