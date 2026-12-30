import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getAllCardHits, loadAgeDecade, saveAgeDecade } from '../storage';
import type { AgeDecade, CardHit } from '../storage';

export type StudioSheetKind = 'none' | 'sensors' | 'stats';

export interface StudioChromeContextValue {
  activeSheet: StudioSheetKind;
  openSheet: (sheet: 'sensors' | 'stats') => void;
  closeSheet: () => void;
  ageDecade: AgeDecade;
  setAgeDecade: (decade: AgeDecade) => void;
  allHits: CardHit[];
  refreshHits: () => Promise<void>;
  upsertHit: (hit: CardHit) => void;
  cueGateMic: boolean;
  setCueGateMic: (v: boolean) => void;
}

const DEFAULT_VALUE: StudioChromeContextValue = {
  activeSheet: 'none',
  openSheet: () => {},
  closeSheet: () => {},
  ageDecade: 'off',
  setAgeDecade: () => {},
  allHits: [],
  refreshHits: async () => {},
  upsertHit: () => {},
  cueGateMic: false,
  setCueGateMic: () => {},
};

const StudioChromeContext = createContext<StudioChromeContextValue>(DEFAULT_VALUE);

export function StudioChromeProvider({ children }: { children: ReactNode }) {
  const [activeSheet, setActiveSheet] = useState<StudioSheetKind>('none');
  const [ageDecade, setAgeDecadeState] = useState<AgeDecade>(loadAgeDecade);
  const [allHits, setAllHits] = useState<CardHit[]>([]);
  const [cueGateMic, setCueGateMic] = useState(false);

  const refreshHits = useCallback(async () => {
    try {
      const hits = await getAllCardHits();
      setAllHits(
        [...hits].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt),
      );
    } catch {
      // storage optional
    }
  }, []);

  useEffect(() => {
    void refreshHits();
  }, [refreshHits]);

  const openSheet = useCallback((sheet: 'sensors' | 'stats') => {
    setActiveSheet(sheet);
  }, []);

  const closeSheet = useCallback(() => {
    setActiveSheet('none');
  }, []);

  const setAgeDecade = useCallback((decade: AgeDecade) => {
    setAgeDecadeState(decade);
    saveAgeDecade(decade);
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
  }, []);

  const value = useMemo<StudioChromeContextValue>(
    () => ({
      activeSheet,
      openSheet,
      closeSheet,
      ageDecade,
      setAgeDecade,
      allHits,
      refreshHits,
      upsertHit,
      cueGateMic,
      setCueGateMic,
    }),
    [activeSheet, openSheet, closeSheet, ageDecade, setAgeDecade, allHits, refreshHits, upsertHit, cueGateMic],
  );

  return <StudioChromeContext.Provider value={value}>{children}</StudioChromeContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useStudioChrome(): StudioChromeContextValue {
  return useContext(StudioChromeContext);
}
