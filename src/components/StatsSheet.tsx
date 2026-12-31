import { useCallback, useMemo, useRef, useState } from 'react';
import { poses } from '../data';
import {
  analyzeSettlingAcrossSessions,
  buildScatterPair,
  compareRecentVsEarlier,
} from '../sensors/statistics';
import {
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
  const { activeSheet, closeSheet, allHits, refreshHits, upsertHit } = useStudioChrome();
  const open = activeSheet === 'stats';
  const [filter, setFilter] = useState<FilterMode>('all');
  const [reflectingId, setReflectingId] = useState<string | null>(null);
  const [reflectErrors, setReflectErrors] = useState<Record<string, string>>({});
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const base =
      filter === 'breath'
        ? allHits.filter((h) => h.poseOrder === 0 || h.poseId === 'nadi-shodhana')
        : filter === 'poses'
          ? allHits.filter((h) => h.poseOrder > 0 && h.poseId !== 'nadi-shodhana')
          : allHits;
    return [...base].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  }, [allHits, filter]);

  const previousHitById = useMemo(() => {
    const byPose = new Map<string, CardHit[]>();
    for (const hit of allHits) {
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
  }, [allHits]);

  // Never pool resting breath (Card 0) and hot-room postures (1–26) into one test or scatter.
  const canAggregate = filter === 'breath' || filter === 'poses';
  const scatter = useMemo(
    () => (canAggregate ? buildScatterPair(filtered) : null),
    [canAggregate, filtered],
  );
  const sessionTest = useMemo(
    () =>
      canAggregate
        ? (compareRecentVsEarlier(filtered) ?? analyzeSettlingAcrossSessions(filtered))
        : null,
    [canAggregate, filtered],
  );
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
        const { note } = await requestSessionReflection(hit, allHits, hitLabel(hit));
        const updated: CardHit = { ...hit, reflection: note, reflectionAt: Date.now() };
        await recordCardHit(updated).catch(() => {});
        upsertHit(updated);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not reach field-note reflection right now.';
        setReflectErrors((prev) => ({ ...prev, [hit.id]: msg }));
      } finally {
        setReflectingId((prev) => (prev === hit.id ? null : prev));
      }
    },
    [allHits, upsertHit],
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
        await refreshHits();
        setTransferMsg(`Imported ${imported} session${imported === 1 ? '' : 's'}.`);
      } catch (err) {
        setTransferMsg(err instanceof Error ? err.message : 'Import failed.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [refreshHits],
  );

  return (
    <DrawerSheet
      open={open}
      title="Observatory & log"
      subtitle={`${allHits.length} saved session${allHits.length === 1 ? '' : 's'} · personal only · Esc to close`}
      onClose={closeSheet}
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
      </div>

      {filtered.length === 0 ? (
        <p className="st-empty">Completed sessions, personal baselines, and field notes collect here.</p>
      ) : (
        <>
          {filter === 'all' ? (
            <p className="st-note">
              Select <strong>Breath (Card 0)</strong> or <strong>26 &amp; 2</strong> above for trends, t-tests, and scatterplots so resting breath and hot-room poses stay separate.
            </p>
          ) : (
            <>
              <TrendSparklines
                hits={filtered.slice(-14)}
                mode={filter === 'breath' ? 'breath' : 'poses'}
                tone="surface"
              />
              {sessionTest && <TTestCurveSvg test={sessionTest} tone="surface" />}
              {scatter && <ScatterLsrlSvg dataset={scatter} tone="surface" />}
            </>
          )}

          <div className="st-list">
            {displayHits.map((hit) => (
              <CardTrace
                key={hit.id}
                hit={hit}
                previousHit={previousHitById.get(hit.id)}
                allHits={allHits}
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
