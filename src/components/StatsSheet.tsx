import { useCallback, useMemo, useRef, useState } from 'react';
import { poses } from '../data';
import { buildScatterPair, compareRecentVsEarlier } from '../sensors/statistics';
import {
  AGE_DECADE_OPTIONS,
  exportCardHitsJson,
  importCardHitsJson,
  localDateKey,
  recordCardHit,
  requestSessionReflection,
} from '../storage';
import type { CardHit } from '../storage';
import { CardTrace } from './CardTrace';
import { DrawerSheet } from './DrawerSheet';
import { ScatterLsrlSvg, TTestCurveSvg } from './StatsVisuals';
import { useStudioChrome } from './StudioChromeContext';
import { TrendSparklines } from './TrendSparklines';
import './StatsSheet.css';

type FilterMode = 'all' | 'breath' | 'poses';

function hitLabel(hit: CardHit): string {
  if (hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana') {
    return hit.segments[0]?.label || 'Card 0 · Nadi Shodhana';
  }
  const pose = poses.find((p) => p.id === hit.poseId);
  return pose ? `#${hit.poseOrder} ${pose.englishName}` : `Card #${hit.poseOrder}`;
}

export function StatsSheet() {
  const chrome = useStudioChrome();
  const open = chrome.activeSheet === 'stats';
  const [filter, setFilter] = useState<FilterMode>('all');
  const [reflectingId, setReflectingId] = useState<string | null>(null);
  const [reflectErrors, setReflectErrors] = useState<Record<string, string>>({});
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const base =
      filter === 'breath'
        ? chrome.allHits.filter((h) => h.poseOrder === 0 || h.poseId === 'nadi-shodhana')
        : filter === 'poses'
          ? chrome.allHits.filter((h) => h.poseOrder > 0 && h.poseId !== 'nadi-shodhana')
          : chrome.allHits;
    return [...base].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  }, [chrome.allHits, filter]);

  const previousHitById = useMemo(() => {
    const byPose = new Map<string, CardHit[]>();
    for (const hit of chrome.allHits) {
      const list = byPose.get(hit.poseId);
      if (list) list.push(hit);
      else byPose.set(hit.poseId, [hit]);
    }
    const map = new Map<string, CardHit>();
    for (const list of byPose.values()) {
      list.sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
      for (let i = 1; i < list.length; i++) map.set(list[i].id, list[i - 1]);
    }
    return map;
  }, [chrome.allHits]);

  const scatter = useMemo(() => buildScatterPair(filtered), [filtered]);
  const recentTest = useMemo(() => compareRecentVsEarlier(filtered), [filtered]);
  const displayHits = useMemo(() => [...filtered].reverse().slice(0, 24), [filtered]);

  const handleReflect = useCallback(
    async (hit: CardHit) => {
      setReflectingId(hit.id);
      setReflectErrors((prev) => {
        if (!(hit.id in prev)) return prev;
        const next = { ...prev };
        delete next[hit.id];
        return next;
      });
      try {
        const { note } = await requestSessionReflection(
          hit,
          chrome.allHits,
          hitLabel(hit),
          fetch,
          chrome.ageDecade,
        );
        const updated: CardHit = { ...hit, reflection: note, reflectionAt: Date.now() };
        await recordCardHit(updated).catch(() => {});
        chrome.upsertHit(updated);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not reach field-note reflection right now.';
        setReflectErrors((prev) => ({ ...prev, [hit.id]: msg }));
      } finally {
        setReflectingId((prev) => (prev === hit.id ? null : prev));
      }
    },
    [chrome],
  );

  const handleExport = useCallback(async () => {
    try {
      const json = await exportCardHitsJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bikram-observatory-${localDateKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setTransferMsg('Exported log backup.');
    } catch {
      setTransferMsg('Could not export log.');
    }
  }, []);

  const handleImportFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      try {
        const raw = await file.text();
        const { imported } = await importCardHitsJson(raw);
        await chrome.refreshHits();
        setTransferMsg(`Imported ${imported} session${imported === 1 ? '' : 's'}.`);
      } catch (err) {
        setTransferMsg(err instanceof Error ? err.message : 'Import failed.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [chrome],
  );

  return (
    <DrawerSheet
      open={open}
      title="Observatory & log"
      subtitle={`${chrome.allHits.length} saved session${chrome.allHits.length === 1 ? '' : 's'} · Esc to close`}
      onClose={chrome.closeSheet}
    >
      <div className="st-controls">
        <div className="st-pills" role="group" aria-label="Filter sessions">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            All
          </button>
          <button type="button" aria-pressed={filter === 'breath'} onClick={() => setFilter('breath')}>
            Breath (Card 0)
          </button>
          <button type="button" aria-pressed={filter === 'poses'} onClick={() => setFilter('poses')}>
            26 &amp; 2 (1–26)
          </button>
        </div>

        <div className="st-age-row">
          <span className="st-label">Age reference (optional)</span>
          <div className="st-pills" role="group" aria-label="Age decade reference">
            {AGE_DECADE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={chrome.ageDecade === opt.value}
                onClick={() => chrome.setAgeDecade(opt.value)}
              >
                {opt.label === 'Off' ? 'Personal only' : opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="st-empty">Completed sessions, distributions, and field notes collect here.</p>
      ) : (
        <>
          <TrendSparklines hits={filtered.slice(-14)} tone="surface" />
          {recentTest && <TTestCurveSvg test={recentTest} tone="surface" />}
          {scatter && <ScatterLsrlSvg dataset={scatter} tone="surface" />}

          <div className="st-list">
            {displayHits.map((hit) => (
              <CardTrace
                key={hit.id}
                hit={hit}
                previousHit={previousHitById.get(hit.id)}
                allHits={chrome.allHits}
                ageDecade={chrome.ageDecade}
                onChangeAgeDecade={chrome.setAgeDecade}
                label={hitLabel(hit)}
                showDate
                onReflect={() => void handleReflect(hit)}
                reflecting={reflectingId === hit.id}
                reflectError={reflectErrors[hit.id] ?? null}
              />
            ))}
          </div>
        </>
      )}

      <div className="st-backup">
        <span className="st-label">Local log backup</span>
        <div className="st-pills">
          <button type="button" onClick={() => void handleExport()}>
            Export JSON
          </button>
          <button type="button" onClick={() => fileInputRef.current?.click()}>
            Import JSON
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="st-sr-file"
          onChange={(e) => void handleImportFile(e.target.files?.[0])}
        />
        {transferMsg && <p className="st-note">{transferMsg}</p>}
      </div>
    </DrawerSheet>
  );
}
