import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { poses } from '../data';
import {
  analyzeSettlingAcrossSessions,
  buildScatterPair,
  compareRecentVsEarlier,
} from '../sensors/statistics';
import {
  buildLlmContextMarkdown,
  deleteCardHit,
  exportCardHitsJson,
  importCardHitsJson,
  loadLiveLogState,
  localDateKey,
  publishLiveLog,
  recordCardHit,
  requestSessionReflection,
  setLiveLogAutoUpdate,
  stopLiveLog,
  syncLiveLogFromDevice,
} from '../storage';
import type { CardHit, LiveLogState } from '../storage';
import { formatMmSs, formatPct, getAllZone2Sessions, loadZone2Prefs } from '../zone2';
import type { Zone2Session } from '../zone2';
import { CardTrace } from './CardTrace';
import { DrawerSheet } from './DrawerSheet';
import { ScatterLsrlSvg, TTestCurveSvg } from './StatsVisuals';
import { useStudioChrome } from './StudioChromeContext';
import { TrendSparklines } from './TrendSparklines';
import './StatsSheet.css';

type FilterMode = 'all' | 'breath' | 'poses' | 'zone2';

function hitLabel(hit: CardHit): string {
  if (hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana') {
    return hit.segments[0]?.label || 'Card 0 · Nadi Shodhana';
  }
  const pose = poses.find((p) => p.id === hit.poseId);
  return pose ? `#${hit.poseOrder} ${pose.englishName}` : `Card #${hit.poseOrder}`;
}

export interface StatsSheetProps {
  initialFilter?: FilterMode;
  initialPoseId?: string | null;
}

export function StatsSheet({
  initialFilter = 'all',
  initialPoseId = null,
}: StatsSheetProps = {}) {
  const {
    activeSheet,
    closeSheet,
    allHits,
    refreshHits,
    upsertHit,
    removeHit,
    analysisStyle,
    setAnalysisStyle,
  } = useStudioChrome();
  const open = activeSheet === 'stats';
  const [filter, setFilter] = useState<FilterMode>(initialFilter);
  const [selectedPoseId, setSelectedPoseId] = useState<string | null>(
    initialFilter === 'poses' ? initialPoseId : null,
  );
  const [reflectingId, setReflectingId] = useState<string | null>(null);
  const [reflectErrors, setReflectErrors] = useState<Record<string, string>>({});
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const [liveLog, setLiveLog] = useState<LiveLogState | null>(() => loadLiveLogState());
  const [liveBusy, setLiveBusy] = useState(false);
  const [zone2Sessions, setZone2Sessions] = useState<Zone2Session[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setLiveLog(loadLiveLogState());
    void getAllZone2Sessions()
      .then(setZone2Sessions)
      .catch(() => setZone2Sessions([]));
  }, [open, allHits.length]);

  const loggedPoses = useMemo(() => {
    const byPose = new Map<string, { poseId: string; poseOrder: number; label: string; count: number }>();
    for (const hit of allHits) {
      if (hit.poseOrder <= 0 || hit.poseId === 'nadi-shodhana') continue;
      const existing = byPose.get(hit.poseId);
      if (existing) {
        existing.count += 1;
      } else {
        byPose.set(hit.poseId, {
          poseId: hit.poseId,
          poseOrder: hit.poseOrder,
          label: hitLabel(hit),
          count: 1,
        });
      }
    }
    return [...byPose.values()].sort((a, b) => a.poseOrder - b.poseOrder);
  }, [allHits]);

  const filtered = useMemo(() => {
    const base =
      filter === 'breath'
        ? allHits.filter((h) => h.poseOrder === 0 || h.poseId === 'nadi-shodhana')
        : filter === 'poses'
          ? selectedPoseId
            ? allHits.filter((h) => h.poseId === selectedPoseId)
            : allHits.filter((h) => h.poseOrder > 0 && h.poseId !== 'nadi-shodhana')
          : allHits;
    return [...base].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  }, [allHits, filter, selectedPoseId]);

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

  // Never pool resting breath (Card 0) and hot-room postures (1–26), or different postures, into one test or scatter.
  const canAggregate = filter === 'breath' || (filter === 'poses' && selectedPoseId !== null);
  const aggMode = filter === 'breath' ? 'breath' : 'poses';
  const scatter = useMemo(
    () => (canAggregate ? buildScatterPair(filtered, undefined, aggMode) : null),
    [aggMode, canAggregate, filtered],
  );
  const sessionTest = useMemo(
    () =>
      filter === 'breath'
        ? (compareRecentVsEarlier(filtered, 'breath') ?? analyzeSettlingAcrossSessions(filtered))
        : filter === 'poses' && selectedPoseId !== null
          ? compareRecentVsEarlier(filtered, 'poses')
          : null,
    [filter, filtered, selectedPoseId],
  );
  const displayHits = useMemo(() => [...filtered].reverse().slice(0, 24), [filtered]);
  const exportScopeLabel = useMemo(() => {
    if (filter === 'breath') return 'Breath (Card 0)';
    if (filter === 'zone2') return 'Prescriptive Zone 2';
    if (filter === 'poses') {
      if (selectedPoseId) {
        return loggedPoses.find((p) => p.poseId === selectedPoseId)?.label ?? selectedPoseId;
      }
      return '26 & 2 (1–26)';
    }
    return 'All sessions';
  }, [filter, loggedPoses, selectedPoseId]);

  const handleSelectFilter = useCallback((next: FilterMode) => {
    setFilter(next);
    if (next !== 'poses') setSelectedPoseId(null);
  }, []);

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
          allHits,
          hitLabel(hit),
          fetch,
          analysisStyle,
        );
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
    [allHits, analysisStyle, upsertHit],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      await deleteCardHit(id).catch(() => {});
      removeHit(id);
    },
    [removeHit],
  );

  const downloadMarkdownFile = useCallback((md: string) => {
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bikram-llm-log-${localDateKey()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const exportZone2 = useMemo(
    () => (filter === 'all' || filter === 'zone2' ? zone2Sessions : []),
    [filter, zone2Sessions],
  );
  const exportHitCount = filter === 'zone2' ? 0 : filtered.length;
  const exportCount = exportHitCount + exportZone2.length;

  const buildScopedMarkdown = useCallback(() => {
    return buildLlmContextMarkdown(filter === 'zone2' ? [] : filtered, {
      scopeLabel: exportScopeLabel,
      labelForHit: hitLabel,
      zone2Sessions: exportZone2,
      zone2WeeklyTarget: loadZone2Prefs().weeklyTarget,
    });
  }, [exportScopeLabel, exportZone2, filter, filtered]);

  const handleDownloadLlmMd = useCallback(() => {
    if (exportCount === 0) return;
    try {
      const md = buildScopedMarkdown();
      downloadMarkdownFile(md);
      setTransferMsg(
        `Downloaded LLM log (${exportCount} session${exportCount === 1 ? '' : 's'}).`,
      );
    } catch {
      setTransferMsg('Could not generate Markdown log.');
    }
  }, [buildScopedMarkdown, downloadMarkdownFile, exportCount]);

  const handleCopyForLlm = useCallback(async () => {
    if (exportCount === 0) return;
    const md = buildScopedMarkdown();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
        setTransferMsg(
          `Copied LLM context log (${exportCount} session${exportCount === 1 ? '' : 's'}) — paste into any chat.`,
        );
        return;
      }
    } catch {
      // Fall back to file download when clipboard permission is unavailable
    }
    try {
      downloadMarkdownFile(md);
      setTransferMsg(
        `Clipboard unavailable — downloaded LLM log (${exportCount} session${exportCount === 1 ? '' : 's'}).`,
      );
    } catch {
      setTransferMsg('Could not copy or download LLM log.');
    }
  }, [buildScopedMarkdown, downloadMarkdownFile, exportCount]);

  const copyText = useCallback(async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Phone browsers sometimes block clipboard writes.
    }
    return false;
  }, []);

  const handlePublishLiveLog = useCallback(async () => {
    if ((allHits.length === 0 && zone2Sessions.length === 0) || liveBusy) return;
    setLiveBusy(true);
    try {
      const state = await publishLiveLog(allHits);
      setLiveLog(state);
      const copied = await copyText(state.url);
      setTransferMsg(
        copied
          ? 'Live log link copied — paste it into any chat. The URL stays current as you save sessions.'
          : `Live log published. Copy this URL: ${state.url}`,
      );
    } catch (err) {
      setTransferMsg(err instanceof Error ? err.message : 'Could not publish the live log link.');
    } finally {
      setLiveBusy(false);
    }
  }, [allHits, copyText, liveBusy, zone2Sessions.length]);

  const handleCopyLiveLink = useCallback(async () => {
    const state = liveLog ?? loadLiveLogState();
    if (!state) return;
    const copied = await copyText(state.url);
    setTransferMsg(copied ? 'Live log link copied.' : `Copy this URL: ${state.url}`);
  }, [copyText, liveLog]);

  const handleUpdateLiveLog = useCallback(async () => {
    if (liveBusy) return;
    setLiveBusy(true);
    try {
      const state = await syncLiveLogFromDevice();
      setLiveLog(state);
      setTransferMsg(state ? 'Live log updated with the newest sessions.' : 'No live log is published.');
    } catch (err) {
      setTransferMsg(err instanceof Error ? err.message : 'Could not update the live log.');
    } finally {
      setLiveBusy(false);
    }
  }, [liveBusy]);

  const handleStopLiveLog = useCallback(async () => {
    if (liveBusy) return;
    setLiveBusy(true);
    try {
      await stopLiveLog();
      setLiveLog(null);
      setTransferMsg('Stopped sharing. The live log URL no longer works.');
    } catch (err) {
      setLiveLog(loadLiveLogState());
      setTransferMsg(err instanceof Error ? err.message : 'Could not stop sharing the live log.');
    } finally {
      setLiveBusy(false);
    }
  }, [liveBusy]);

  const handleToggleAutoUpdate = useCallback(() => {
    const next = setLiveLogAutoUpdate(!(liveLog?.autoUpdate ?? true));
    setLiveLog(next);
  }, [liveLog]);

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
      subtitle={`${allHits.length} yoga · ${zone2Sessions.length} Zone 2 · personal only · Esc to close`}
      onClose={closeSheet}
    >
      <div className="st-controls">
        <div className="st-pills" role="group" aria-label="Filter sessions">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => handleSelectFilter('all')}>
            All
          </button>
          <button type="button" aria-pressed={filter === 'breath'} onClick={() => handleSelectFilter('breath')}>
            Breath (Card 0)
          </button>
          <button type="button" aria-pressed={filter === 'poses'} onClick={() => handleSelectFilter('poses')}>
            26 &amp; 2 (1–26)
          </button>
          <button type="button" aria-pressed={filter === 'zone2'} onClick={() => handleSelectFilter('zone2')}>
            Zone 2
          </button>
        </div>
        <div className="st-pills" role="group" aria-label="Analysis voice">
          <button
            type="button"
            aria-pressed={analysisStyle === 'technical'}
            onClick={() => setAnalysisStyle('technical')}
          >
            Technical
          </button>
          <button
            type="button"
            aria-pressed={analysisStyle === 'plain'}
            onClick={() => setAnalysisStyle('plain')}
          >
            Plain English
          </button>
        </div>
        {filter === 'poses' && loggedPoses.length > 0 && (
          <div className="st-pills st-pose-chips" role="group" aria-label="Filter by posture">
            <button
              type="button"
              aria-pressed={selectedPoseId === null}
              onClick={() => setSelectedPoseId(null)}
            >
              All poses
            </button>
            {loggedPoses.map((p) => (
              <button
                key={p.poseId}
                type="button"
                aria-pressed={selectedPoseId === p.poseId}
                onClick={() => setSelectedPoseId(p.poseId)}
              >
                {p.label} ({p.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {filter === 'zone2' ? (
        zone2Sessions.length === 0 ? (
          <p className="st-empty">Zone 2 sessions collect here, separate from Card 0 and 26 &amp; 2.</p>
        ) : (
          <div className="st-list">
            {[...zone2Sessions].reverse().slice(0, 24).map((session) => (
              <article key={session.sessionId} className="st-note">
                <strong>
                  {session.dateKey} · Zone 2 {session.manual ? 'manual' : session.completedPrescription ? 'full' : 'partial'}
                </strong>
                <div>
                  {session.manual
                    ? 'Manual check-off, excluded from sensor baselines.'
                    : `${formatMmSs(session.durationSec)} · ${formatPct(session.pctInZone)} in zone · ${session.z2LowBpm}–${session.z2HighBpm} bpm`}
                </div>
              </article>
            ))}
          </div>
        )
      ) : filtered.length === 0 ? (
        <p className="st-empty">Completed sessions, personal baselines, and field notes collect here.</p>
      ) : (
        <>
          {!canAggregate ? (
            <p className="st-note">
              {filter === 'all' ? (
                <>
                  Select <strong>Breath (Card 0)</strong> or <strong>26 &amp; 2</strong> above for trends, t-tests, and scatterplots so resting breath and hot-room poses stay separate. Zone 2 stays on its own filter.
                </>
              ) : (
                'Pick a posture above (or tap any card title) for pose-pure trends, tests, and scatterplots.'
              )}
            </p>
          ) : (
            <>
              <TrendSparklines
                hits={filtered.slice(-14)}
                mode={aggMode}
                tone="surface"
              />
              {analysisStyle !== 'plain' && sessionTest && (
                <TTestCurveSvg test={sessionTest} tone="surface" />
              )}
              {analysisStyle !== 'plain' && scatter && (
                <ScatterLsrlSvg dataset={scatter} tone="surface" />
              )}
            </>
          )}

          <div className="st-list">
            {displayHits.map((hit) => {
              const isBreath = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
              return (
                <CardTrace
                  key={hit.id}
                  hit={hit}
                  previousHit={previousHitById.get(hit.id)}
                  allHits={allHits}
                  label={hitLabel(hit)}
                  showDate
                  analysisStyle={analysisStyle}
                  onSelectPose={
                    isBreath
                      ? () => {
                          setFilter('breath');
                          setSelectedPoseId(null);
                        }
                      : () => {
                          setFilter('poses');
                          setSelectedPoseId(hit.poseId);
                        }
                  }
                  onReflect={() => void handleReflect(hit)}
                  onDelete={() => void handleDelete(hit.id)}
                  reflecting={reflectingId === hit.id}
                  reflectError={reflectErrors[hit.id] ?? null}
                />
              );
            })}
          </div>
        </>
      )}

      <div className="st-backup">
        <span className="st-label">Share with an LLM</span>
        <div className="st-pills">
          <button
            type="button"
            disabled={exportCount === 0}
            onClick={() => void handleCopyForLlm()}
          >
            Copy for LLM
          </button>
          <button
            type="button"
            disabled={exportCount === 0}
            onClick={handleDownloadLlmMd}
          >
            Download .md
          </button>
        </div>
        <p className="st-note">
          Includes app &amp; sensor context, biomarker definitions, personal baselines, and{' '}
          {exportCount} {exportScopeLabel.toLowerCase()} session
          {exportCount === 1 ? '' : 's'}.
        </p>
        <div className="st-pills">
          {liveLog ? (
            <>
              <button type="button" disabled={liveBusy} onClick={() => void handleCopyLiveLink()}>
                Copy link
              </button>
              <button type="button" disabled={liveBusy} onClick={() => void handleUpdateLiveLog()}>
                Update live log
              </button>
              <button type="button" disabled={liveBusy} onClick={() => void handleStopLiveLog()}>
                Stop sharing
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={(allHits.length === 0 && zone2Sessions.length === 0) || liveBusy}
              onClick={() => void handlePublishLiveLog()}
            >
              Publish live link
            </button>
          )}
        </div>
        {liveLog && (
          <>
            <input
              className="st-live-url"
              readOnly
              value={liveLog.url}
              aria-label="Live log URL"
              onFocus={(e) => e.currentTarget.select()}
            />
            <label className="st-check">
              <input
                type="checkbox"
                checked={liveLog.autoUpdate}
                onChange={handleToggleAutoUpdate}
              />
              Auto-update after each saved session
            </label>
            <p className="st-note">
              Anyone with this link can read the all-sessions summary. Stop sharing deletes the
              server copy.
            </p>
          </>
        )}
        {!liveLog && (
          <p className="st-note">
            Publish a private URL an LLM can fetch. It always uses all sessions, not the filter
            above.
          </p>
        )}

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
