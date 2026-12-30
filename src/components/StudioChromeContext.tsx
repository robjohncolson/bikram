import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getAllCardHits } from '../storage';
import type { CardHit } from '../storage';

export type StudioSheetKind =
  | 'none'
  | 'sensors'
  | 'stats'
  | 'nadi-settings'
  | 'practice-settings';

export interface StudioChromeContextValue {
  activeSheet: StudioSheetKind;
  openSheet: (sheet: Exclude<StudioSheetKind, 'none'>) => void;
  closeSheet: () => void;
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
  allHits: [],
  refreshHits: async () => {},
  upsertHit: () => {},
  cueGateMic: false,
  setCueGateMic: () => {},
};

const StudioChromeContext = createContext<StudioChromeContextValue>(DEFAULT_VALUE);

export function StudioChromeProvider({ children }: { children: ReactNode }) {
  const [activeSheet, setActiveSheet] = useState<StudioSheetKind>('none');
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
  }, []);

  const value = useMemo<StudioChromeContextValue>(
    () => ({
      activeSheet,
      openSheet,
      closeSheet,
      allHits,
      refreshHits,
      upsertHit,
      cueGateMic,
      setCueGateMic,
    }),
    [activeSheet, openSheet, closeSheet, allHits, refreshHits, upsertHit, cueGateMic],
  );

  return <StudioChromeContext.Provider value={value}>{children}</StudioChromeContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useStudioChrome(): StudioChromeContextValue {
  return useContext(StudioChromeContext);
}
