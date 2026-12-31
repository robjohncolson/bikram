import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getAllCardHits, scheduleLiveLogSync } from '../storage';
import type { CardHit } from '../storage';

export type StudioSheetKind =
  | 'none'
  | 'sensors'
  | 'stats'
  | 'nadi-settings'
  | 'practice-settings';

export type AnalysisStyle = 'technical' | 'plain';

const DUB_SYNTH_KEY = 'bikram-dub-synth-v1';
const ANALYSIS_STYLE_KEY = 'bikram-analysis-style-v1';

function loadAnalysisStyle(): AnalysisStyle {
  try {
    return localStorage.getItem(ANALYSIS_STYLE_KEY) === 'plain' ? 'plain' : 'technical';
  } catch {
    return 'technical';
  }
}

interface DubSynthPrefs {
  enabled: boolean;
  volume: number;
}

function loadDubSynthPrefs(): DubSynthPrefs {
  try {
    const raw = localStorage.getItem(DUB_SYNTH_KEY);
    if (!raw) return { enabled: false, volume: 0.45 };
    const parsed = JSON.parse(raw) as Partial<DubSynthPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0.1, Math.min(1, parsed.volume))
          : 0.45,
    };
  } catch {
    return { enabled: false, volume: 0.45 };
  }
}

export interface StudioChromeContextValue {
  activeSheet: StudioSheetKind;
  openSheet: (sheet: Exclude<StudioSheetKind, 'none'>) => void;
  closeSheet: () => void;
  allHits: CardHit[];
  refreshHits: () => Promise<void>;
  upsertHit: (hit: CardHit) => void;
  removeHit: (id: string) => void;
  analysisStyle: AnalysisStyle;
  setAnalysisStyle: (style: AnalysisStyle) => void;
  cueGateMic: boolean;
  setCueGateMic: (v: boolean) => void;
  dubSynthEnabled: boolean;
  setDubSynthEnabled: (v: boolean) => void;
  dubSynthVolume: number;
  setDubSynthVolume: (v: number) => void;
}

const DEFAULT_VALUE: StudioChromeContextValue = {
  activeSheet: 'none',
  openSheet: () => {},
  closeSheet: () => {},
  allHits: [],
  refreshHits: async () => {},
  upsertHit: () => {},
  removeHit: () => {},
  analysisStyle: 'technical',
  setAnalysisStyle: () => {},
  cueGateMic: false,
  setCueGateMic: () => {},
  dubSynthEnabled: false,
  setDubSynthEnabled: () => {},
  dubSynthVolume: 0.45,
  setDubSynthVolume: () => {},
};

const StudioChromeContext = createContext<StudioChromeContextValue>(DEFAULT_VALUE);

export function StudioChromeProvider({ children }: { children: ReactNode }) {
  const [activeSheet, setActiveSheet] = useState<StudioSheetKind>('none');
  const [allHits, setAllHits] = useState<CardHit[]>([]);
  const [cueGateMic, setCueGateMic] = useState(false);
  const [analysisStyle, setAnalysisStyleState] = useState<AnalysisStyle>(loadAnalysisStyle);
  const setAnalysisStyle = useCallback((style: AnalysisStyle) => {
    setAnalysisStyleState(style);
    try {
      localStorage.setItem(ANALYSIS_STYLE_KEY, style);
    } catch {
      // storage optional
    }
  }, []);
  const initialDub = useMemo(() => loadDubSynthPrefs(), []);
  const [dubSynthEnabled, setDubSynthEnabled] = useState(initialDub.enabled);
  const [dubSynthVolume, setDubSynthVolumeRaw] = useState(initialDub.volume);

  const setDubSynthVolume = useCallback((v: number) => {
    setDubSynthVolumeRaw(Math.max(0.1, Math.min(1, v)));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        DUB_SYNTH_KEY,
        JSON.stringify({ enabled: dubSynthEnabled, volume: dubSynthVolume }),
      );
    } catch {
      // storage optional
    }
  }, [dubSynthEnabled, dubSynthVolume]);

  const refreshHits = useCallback(async () => {
    try {
      const hits = await getAllCardHits();
      setAllHits(
        [...hits].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt),
      );
      scheduleLiveLogSync();
    } catch {
      // storage optional
    }
  }, []);

  useEffect(() => {
    void refreshHits();
  }, [refreshHits]);

  const openSheet = useCallback((sheet: Exclude<StudioSheetKind, 'none'>) => {
    setActiveSheet(sheet);
  }, []);

  const closeSheet = useCallback(() => {
    setActiveSheet('none');
  }, []);

  const upsertHit = useCallback((hit: CardHit) => {
    setAllHits((prev) => {
      const idx = prev.findIndex((h) => h.id === hit.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = hit;
        return next;
      }
      return [...prev, hit].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
    });
    scheduleLiveLogSync();
  }, []);

  const removeHit = useCallback((id: string) => {
    setAllHits((prev) => prev.filter((h) => h.id !== id));
    scheduleLiveLogSync();
  }, []);

  const value = useMemo<StudioChromeContextValue>(
    () => ({
      activeSheet,
      openSheet,
      closeSheet,
      allHits,
      refreshHits,
      upsertHit,
      removeHit,
      analysisStyle,
      setAnalysisStyle,
      cueGateMic,
      setCueGateMic,
      dubSynthEnabled,
      setDubSynthEnabled,
      dubSynthVolume,
      setDubSynthVolume,
    }),
    [
      activeSheet,
      openSheet,
      closeSheet,
      allHits,
      refreshHits,
      upsertHit,
      removeHit,
      analysisStyle,
      setAnalysisStyle,
      cueGateMic,
      dubSynthEnabled,
      dubSynthVolume,
      setDubSynthVolume,
    ],
  );

  return <StudioChromeContext.Provider value={value}>{children}</StudioChromeContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useStudioChrome(): StudioChromeContextValue {
  return useContext(StudioChromeContext);
}
