import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, UNSAFE_DataRouterContext, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import {
  DEFAULT_AUDIO_PREFS,
  FULL_CLASS,
  SHORT_CLASS,
  compileClassTimeline,
  createClassAudioEngine,
  createWakeLock,
  firstSetOnly,
  ladderProgram,
  poseGridSeconds,
  sequenceFromProgram,
  snapshotAt,
} from '../pacer';
import type { BreathAudioStyle, ClassAudioEngine, ClassProgram, ClassTimeline, WakeLock } from '../pacer';
import type { Pose } from '../data';
import { applyFigureFlag, figureRenderer, poses, preloadRigData, rigBridgeIds } from '../data';
import { preloadRig } from '../components/rigPreload';
import {
  buildSegmentSnapshots,
  exportCardHitsJson,
  getAllCardHits,
  importCardHitsJson,
  localDateKey,
  pickWildcardOrder,
  recordCardHit,
  summarizeDeck,
} from '../storage';
import type { CardHit, CardHitMode, CoverageWindow } from '../storage';
import { practiceQuery, shouldBlockClassNavigation } from '../navigation';
import { StudioStage } from './StudioStage';
import './Practice.css';

const STORAGE_KEY = 'bikram-practice-v3';
const LEGACY_STORAGE_KEY = 'bikram-practice-v2';
const LOGGED_TOAST_MS = 2400;

type PracticeState = 'deck' | 'active' | 'paused' | 'closing' | 'complete';

interface PracticePrefs {
  sets: 1 | 2;
  coverageWindow: CoverageWindow;
  pace: 6 | 4;
  breathAudio: BreathAudioStyle;
  voiceEnabled: boolean;
  volume: number;
  muted: boolean;
}

const DEFAULT_PREFS: PracticePrefs = {
  sets: 2,
  coverageWindow: 'today',
  pace: 6,
  breathAudio: DEFAULT_AUDIO_PREFS.breathAudio,
  voiceEnabled: DEFAULT_AUDIO_PREFS.voiceEnabled,
  volume: DEFAULT_AUDIO_PREFS.volume,
  muted: DEFAULT_AUDIO_PREFS.muted,
};

function restorePrefs(): PracticePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<PracticePrefs>;
    return {
      sets: p.sets === 1 ? 1 : 2,
      coverageWindow: p.coverageWindow === '7d' ? '7d' : 'today',
      pace: p.pace === 4 ? 4 : 6,
      breathAudio:
        p.breathAudio === 'ticks' || p.breathAudio === 'swell' || p.breathAudio === 'off'
          ? p.breathAudio
          : DEFAULT_PREFS.breathAudio,
      voiceEnabled: typeof p.voiceEnabled === 'boolean' ? p.voiceEnabled : DEFAULT_PREFS.voiceEnabled,
      volume:
        typeof p.volume === 'number' && Number.isFinite(p.volume)
          ? Math.min(1, Math.max(0, p.volume))
          : DEFAULT_PREFS.volume,
      muted: typeof p.muted === 'boolean' ? p.muted : DEFAULT_PREFS.muted,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function dayIndex(): number {
  const d = new Date();
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
}

function makeRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function shortPoseName(pose: Pose): string {
  return pose.englishName.replace(/\s+Pose$/i, '');
}

function formatHitTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

interface ParsedSelection {
  kind: 'none' | 'card' | 'from' | 'ladder' | 'short';
  order: number | null;
  sets: 1 | 2 | null;
}

function parseSelection(search: string): ParsedSelection {
  const q = new URLSearchParams(search);
  const rawSets = q.get('sets');
  const sets: 1 | 2 | null = rawSets === '1' ? 1 : rawSets === '2' ? 2 : null;

  const ladder = Number(q.get('ladder'));
  if (Number.isInteger(ladder) && ladder >= 1 && ladder <= poses.length) {
    return { kind: 'ladder', order: ladder, sets };
  }
  const card = Number(q.get('card'));
  if (Number.isInteger(card) && card >= 1 && card <= poses.length) {
    return { kind: 'card', order: card, sets };
  }
  const from = Number(q.get('from'));
  if (Number.isInteger(from) && from >= 1 && from <= poses.length) {
    return { kind: 'from', order: from, sets };
  }
  if (q.get('program') === 'short') {
    return { kind: 'short', order: null, sets };
  }
  return { kind: 'none', order: null, sets };
}

function ClassNavigationGuard({ active, onLeave }: { active: boolean; onLeave: () => void }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    shouldBlockClassNavigation(active, currentLocation.pathname, nextLocation.pathname),
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (blocker.state === 'blocked') dialog.current?.showModal?.();
    else dialog.current?.close?.();
  }, [blocker.state]);
  return createPortal(
    <dialog
      ref={dialog}
      className="pr-leave-dialog"
      aria-labelledby="pr-leave-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        blocker.reset?.();
      }}
    >
      <h2 id="pr-leave-title">Check out of practice?</h2>
      <p>Every completed card is already saved to your deck.</p>
      <div className="pr-leave-actions">
        <button type="button" autoFocus onClick={() => blocker.reset?.()}>
          Stay
        </button>
        <button
          type="button"
          onClick={() => {
            onLeave();
            blocker.proceed?.();
          }}
        >
          Check out
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

export function Practice() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const dataRouter = useContext(UNSAFE_DataRouterContext);

  const [prefs, setPrefs] = useState<PracticePrefs>(restorePrefs);
  const [state, setState] = useState<PracticeState>('deck');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cardHits, setCardHits] = useState<CardHit[]>([]);
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selection, setSelection] = useState<ParsedSelection>(() => parseSelection(search));
  const selectionKey = practiceQuery(search);
  const appliedKey = useRef(selectionKey);
  useEffect(() => {
    if (state !== 'deck' || appliedKey.current === selectionKey) return;
    appliedKey.current = selectionKey;
    setSelection(parseSelection(selectionKey));
  }, [selectionKey, state]);

  // Load persisted card hits from IndexedDB (client-only; safe during SSR)
  useEffect(() => {
    let alive = true;
    void getAllCardHits()
      .then((hits) => {
        if (alive) setCardHits(hits);
      })
      .catch(() => {
        // storage optional
      });
    return () => {
      alive = false;
    };
  }, []);

  // Preload 3D rig chunk and all 26 pose + bridge rig sheets on arrival
  useEffect(() => {
    const override = applyFigureFlag(search);
    const live = poses.filter((p) => figureRenderer(p.id, override, 'class') === 'rig');
    if (live.length > 0) {
      preloadRig();
      void preloadRigData([...live.map((p) => p.id), ...rigBridgeIds()]);
    }
  }, [search]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // storage optional
    }
  }, [prefs]);

  const rotation = useMemo(() => dayIndex(), []);
  const defaultTimeline = useMemo(
    () => compileClassTimeline(FULL_CLASS, { beatsPerBar: prefs.pace, rotation }),
    [prefs.pace, rotation],
  );
  const [activeTimeline, setActiveTimeline] = useState<ClassTimeline>(defaultTimeline);

  const [clockSec, setClockSec] = useState(0);
  const [runLoggedCount, setRunLoggedCount] = useState(0);
  const [loggedToast, setLoggedToast] = useState<string | null>(null);
  const [completedLabel, setCompletedLabel] = useState<string>('Practice complete');
  const [completedNextOrder, setCompletedNextOrder] = useState<number | null>(null);

  const engineRef = useRef<ClassAudioEngine | null>(null);
  const lockRef = useRef<WakeLock | null>(null);
  const stateRef = useRef<PracticeState>(state);
  stateRef.current = state;
  const activeTimelineRef = useRef<ClassTimeline>(activeTimeline);
  activeTimelineRef.current = activeTimeline;
  const prefsRef = useRef<PracticePrefs>(prefs);
  prefsRef.current = prefs;

  const runIdRef = useRef<string>('');
  const runModeRef = useRef<CardHitMode>('card');
  const runSetsRef = useRef<1 | 2>(prefs.sets);
  const runPaceRef = useRef<6 | 4>(prefs.pace);
  const ladderEndOrderRef = useRef<number | null>(null);
  const loggedPoseIdxRef = useRef<Set<number>>(new Set());
  const skippedPoseIdxRef = useRef<Set<number>>(new Set());
  const poseEnteredAtRef = useRef<Map<number, number>>(new Map());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearToastTimer(), [clearToastTimer]);

  const showLoggedToast = useCallback(
    (msg: string) => {
      clearToastTimer();
      setLoggedToast(msg);
      toastTimerRef.current = setTimeout(() => {
        setLoggedToast(null);
        toastTimerRef.current = null;
      }, LOGGED_TOAST_MS);
    },
    [clearToastTimer],
  );

  const logCompletedPosesAt = useCallback(
    (tl: ClassTimeline, sec: number) => {
      for (const tPose of tl.poses) {
        if (sec >= tPose.startSec && sec < tPose.endSec && !poseEnteredAtRef.current.has(tPose.index)) {
          poseEnteredAtRef.current.set(tPose.index, Date.now());
        }
        if (
          sec >= tPose.endSec &&
          poseEnteredAtRef.current.has(tPose.index) &&
          !loggedPoseIdxRef.current.has(tPose.index) &&
          !skippedPoseIdxRef.current.has(tPose.index)
        ) {
          loggedPoseIdxRef.current.add(tPose.index);
          const completedAt = Date.now();
          const startedAt = poseEnteredAtRef.current.get(tPose.index) ?? completedAt;
          const hit: CardHit = {
            id: `${runIdRef.current}-${tPose.pose.id}-${tPose.index}`,
            runId: runIdRef.current,
            dateKey: localDateKey(completedAt),
            startedAt,
            completedAt,
            durationSec: Math.max(0, Math.round(tPose.endSec - tPose.startSec)),
            poseId: tPose.pose.id,
            poseOrder: tPose.pose.order,
            sets: runSetsRef.current,
            pace: runPaceRef.current,
            mode: runModeRef.current,
            segments: buildSegmentSnapshots(tPose),
          };
          void recordCardHit(hit).catch(() => {});
          setCardHits((prev) => [...prev, hit]);
          setRunLoggedCount(loggedPoseIdxRef.current.size);
          showLoggedToast(`Logged #${tPose.pose.order} ${shortPoseName(tPose.pose)}`);
        }
      }
    },
    [showLoggedToast],
  );

  const completeRun = useCallback(
    (finalSec?: number) => {
      const tl = activeTimelineRef.current;
      const atSec = finalSec ?? tl.totalSec;
      logCompletedPosesAt(tl, atSec);
      setClockSec(atSec);
      const isPartialLadder =
        runModeRef.current === 'ladder' &&
        ladderEndOrderRef.current !== null &&
        ladderEndOrderRef.current < poses.length;
      if (isPartialLadder && ladderEndOrderRef.current !== null) {
        setCompletedLabel(`Ladder 1 → ${ladderEndOrderRef.current} complete`);
        setCompletedNextOrder(ladderEndOrderRef.current + 1);
      } else {
        setCompletedLabel('Practice complete');
        setCompletedNextOrder(null);
      }
      setState('complete');
    },
    [logCompletedPosesAt],
  );

  const completeRunRef = useRef(completeRun);
  completeRunRef.current = completeRun;

  useEffect(() => {
    const engine = createClassAudioEngine({
      onComplete: () => completeRunRef.current(),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.updatePrefs({
      breathAudio: prefs.breathAudio,
      voiceEnabled: prefs.voiceEnabled,
      volume: prefs.volume,
      muted: prefs.muted,
    });
  }, [prefs]);

  useEffect(() => {
    const lock = createWakeLock();
    lockRef.current = lock;
    return () => {
      lock.dispose();
      if (lockRef.current === lock) lockRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (state === 'active' || state === 'closing') lockRef.current?.acquire();
    else lockRef.current?.release();
  }, [state]);

  // Warn only on browser tab close while a run is actively running or paused
  const inSession = state === 'active' || state === 'paused' || state === 'closing';
  useEffect(() => {
    if (!inSession) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [inSession]);

  // Single continuous rAF loop driving clock, auto-logging, and partial-ladder stop
  useEffect(() => {
    if (state !== 'active' && state !== 'closing') return;
    let raf = 0;
    const tick = () => {
      const engine = engineRef.current;
      if (engine) {
        const tl = activeTimelineRef.current;
        const sec = engine.currentSeconds();
        setClockSec(sec);
        logCompletedPosesAt(tl, sec);

        const isPartialLadder =
          runModeRef.current === 'ladder' &&
          ladderEndOrderRef.current !== null &&
          ladderEndOrderRef.current < poses.length;

        if (sec >= tl.closingStartSec && stateRef.current === 'active') {
          if (isPartialLadder) {
            engine.stop();
            completeRunRef.current(tl.closingStartSec);
            return;
          }
          setState('closing');
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, logCompletedPosesAt]);

  const launchProgram = useCallback(
    (
      prog: ClassProgram,
      opts: { mode: CardHitMode; sets: 1 | 2; ladderEndOrder?: number | null },
    ) => {
      const engine = engineRef.current;
      if (!engine) return;
      const p = prefsRef.current;
      const tl = compileClassTimeline(prog, { beatsPerBar: p.pace, rotation });
      void preloadRigData([...tl.poses.map((tp) => tp.pose.id), ...rigBridgeIds()]);

      runIdRef.current = makeRunId();
      runModeRef.current = opts.mode;
      runSetsRef.current = opts.sets;
      runPaceRef.current = p.pace;
      ladderEndOrderRef.current = opts.ladderEndOrder ?? null;
      loggedPoseIdxRef.current = new Set();
      skippedPoseIdxRef.current = new Set();
      poseEnteredAtRef.current = new Map([[0, Date.now()]]);

      setActiveTimeline(tl);
      activeTimelineRef.current = tl;
      setRunLoggedCount(0);
      clearToastTimer();
      setLoggedToast(null);
      setClockSec(0);
      setSettingsOpen(false);
      setCompletedNextOrder(null);

      engine.updatePrefs({
        breathAudio: p.breathAudio,
        voiceEnabled: p.voiceEnabled,
        volume: p.volume,
        muted: p.muted,
      });
      engine.start(tl, 0);
      setState('active');
    },
    [rotation, clearToastTimer],
  );

  const startFromCard = useCallback(
    (order: number, setsOverride?: 1 | 2) => {
      const sets = setsOverride ?? prefsRef.current.sets;
      launchProgram(sequenceFromProgram(order, sets), { mode: 'card', sets });
    },
    [launchProgram],
  );

  const startLadder = useCallback(
    (upToOrder: number, setsOverride?: 1 | 2) => {
      const sets = setsOverride ?? prefsRef.current.sets;
      launchProgram(ladderProgram(upToOrder, sets), {
        mode: 'ladder',
        sets,
        ladderEndOrder: upToOrder,
      });
    },
    [launchProgram],
  );

  const startClassProgram = useCallback(
    (prog: ClassProgram, setsOverride?: 1 | 2) => {
      const sets = setsOverride ?? (prog.id === 'short' ? 1 : 2);
      launchProgram(prog, { mode: 'class', sets });
    },
    [launchProgram],
  );

  const startSelection = useCallback(() => {
    const sets = selection.sets ?? prefs.sets;
    if (selection.kind === 'ladder' && selection.order !== null) {
      startLadder(selection.order, sets);
    } else if (
      (selection.kind === 'card' || selection.kind === 'from') &&
      selection.order !== null
    ) {
      startFromCard(selection.order, sets);
    } else if (selection.kind === 'short') {
      startClassProgram(SHORT_CLASS, 1);
    }
  }, [selection, prefs.sets, startLadder, startFromCard, startClassProgram]);

  const togglePause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (stateRef.current === 'active') {
      engine.pause();
      setClockSec(engine.currentSeconds());
      setState('paused');
    } else if (stateRef.current === 'paused') {
      engine.resume();
      setClockSec(engine.currentSeconds());
      setState('active');
    }
  }, []);

  const checkOut = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      const sec = engine.currentSeconds();
      logCompletedPosesAt(activeTimelineRef.current, sec);
      engine.stop();
    }
    clearToastTimer();
    setLoggedToast(null);
    setClockSec(0);
    ladderEndOrderRef.current = null;
    setCompletedNextOrder(null);
    setState('deck');
  }, [logCompletedPosesAt, clearToastTimer]);

  const snapshot = useMemo(() => snapshotAt(activeTimeline, clockSec), [activeTimeline, clockSec]);

  const skipPose = useCallback(
    (dir: -1 | 1) => {
      const targetIdx = snapshot.poseIdx + dir;
      if (targetIdx < 0 || targetIdx >= activeTimeline.poses.length) return;
      if (dir === 1) {
        skippedPoseIdxRef.current.add(snapshot.poseIdx);
      } else {
        skippedPoseIdxRef.current.delete(targetIdx);
      }
      const targetSec = activeTimeline.poses[targetIdx].startSec;
      poseEnteredAtRef.current.set(targetIdx, Date.now());
      engineRef.current?.seek(targetSec);
      setClockSec(targetSec);
    },
    [snapshot.poseIdx, activeTimeline.poses],
  );

  const toggleMute = useCallback(() => {
    setPrefs((p) => ({ ...p, muted: !p.muted }));
  }, []);

  // Keyboard controls while running
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'SELECT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'BUTTON' ||
          t.tagName === 'SUMMARY' ||
          t.tagName === 'A' ||
          t.isContentEditable)
      ) {
        return;
      }
      if (ev.code === 'Space') {
        if (ev.repeat) return;
        if (stateRef.current === 'active' || stateRef.current === 'paused') {
          ev.preventDefault();
          togglePause();
        }
      } else if (ev.key === 'ArrowLeft') {
        if (stateRef.current === 'active' || stateRef.current === 'paused') {
          ev.preventDefault();
          skipPose(-1);
        }
      } else if (ev.key === 'ArrowRight') {
        if (stateRef.current === 'active' || stateRef.current === 'paused') {
          ev.preventDefault();
          skipPose(1);
        }
      } else if (ev.key === 'm' || ev.key === 'M') {
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePause, skipPose, toggleMute]);

  const deckStats = useMemo(() => summarizeDeck(cardHits), [cardHits]);
  const windowCounts =
    prefs.coverageWindow === '7d' ? deckStats.weekCountByPoseId : deckStats.todayCountByPoseId;
  const windowTotalHits =
    prefs.coverageWindow === '7d' ? deckStats.weekTotalHits : deckStats.todayTotalHits;
  const windowUniqueCards =
    prefs.coverageWindow === '7d' ? deckStats.weekUniqueCards : deckStats.todayUniqueCards;

  const dealWildcard = useCallback(() => {
    const order = pickWildcardOrder(cardHits, prefs.coverageWindow);
    startFromCard(order);
  }, [cardHits, prefs.coverageWindow, startFromCard]);

  const handleExport = useCallback(async () => {
    try {
      const json = await exportCardHitsJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bikram-cards-${localDateKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setTransferMsg('Exported log backup.');
    } catch {
      setTransferMsg('Could not export log.');
    }
  }, []);

  const handleImportFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const { imported } = await importCardHitsJson(raw);
      const refreshed = await getAllCardHits();
      setCardHits(refreshed);
      setTransferMsg(`Imported ${imported} card hit${imported === 1 ? '' : 's'}.`);
    } catch (err) {
      setTransferMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, []);

  const selectionPose =
    selection.order !== null ? poses.find((p) => p.order === selection.order) : undefined;
  const selectionBannerText =
    selection.kind === 'ladder' && selectionPose
      ? `Ladder 1 → ${selectionPose.order} · ${selectionPose.englishName}`
      : selection.kind === 'card' && selectionPose
        ? `Card #${selectionPose.order} · ${selectionPose.englishName}`
        : selection.kind === 'from' && selectionPose
          ? `Starting from #${selectionPose.order} · ${selectionPose.englishName}`
          : selection.kind === 'short'
            ? 'Short class · 8 postures'
            : null;

  return (
    <div className="page pr-page">
      <div className="container pr-deck-shell">
        <header className="pr-deck-head">
          <div className="pr-deck-title-group">
            <p className="eyebrow">Bikram Hot Yoga</p>
            <h1 className="pr-title">26 &amp; 2</h1>
            <p className="pr-meta">
              {windowTotalHits > 0
                ? `${prefs.coverageWindow === '7d' ? '7 days' : 'Today'} · ${windowTotalHits} hit${windowTotalHits === 1 ? '' : 's'} across ${windowUniqueCards} card${windowUniqueCards === 1 ? '' : 's'}`
                : 'Tap any card — flows in order until you check out.'}
            </p>
          </div>

          <div className="pr-deck-controls">
            <div className="pr-seg" role="group" aria-label="Sets per card">
              <button
                type="button"
                aria-pressed={prefs.sets === 2}
                onClick={() => setPrefs((p) => ({ ...p, sets: 2 }))}
              >
                2 sets
              </button>
              <button
                type="button"
                aria-pressed={prefs.sets === 1}
                onClick={() => setPrefs((p) => ({ ...p, sets: 1 }))}
              >
                1 set
              </button>
            </div>

            <div className="pr-seg" role="group" aria-label="Coverage window">
              <button
                type="button"
                aria-pressed={prefs.coverageWindow === 'today'}
                onClick={() => setPrefs((p) => ({ ...p, coverageWindow: 'today' }))}
              >
                Today
              </button>
              <button
                type="button"
                aria-pressed={prefs.coverageWindow === '7d'}
                onClick={() => setPrefs((p) => ({ ...p, coverageWindow: '7d' }))}
              >
                7 days
              </button>
            </div>

            <button type="button" className="pr-deal-btn" onClick={dealWildcard}>
              Deal me one
            </button>

            <button
              type="button"
              className="pr-settings-toggle"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              Audio &amp; pace
            </button>
          </div>
        </header>

        {selectionBannerText && (
          <div className="pr-selection-banner" role="region" aria-label="Selected practice">
            <span>{selectionBannerText}</span>
            <div className="pr-selection-actions">
              <button type="button" className="pr-selection-begin" onClick={startSelection}>
                Begin
              </button>
              <button
                type="button"
                className="pr-from-reset"
                onClick={() => {
                  setSelection({ kind: 'none', order: null, sets: null });
                  void navigate('/', { replace: true });
                }}
              >
                Reset
              </button>
            </div>
          </div>
        )}

        {settingsOpen && (
          <section className="pr-popover" aria-label="Audio and pace preferences">
            <div className="pr-field">
              <div className="pr-field-head">
                <span>Breath pace</span>
                <span className="pr-field-val">
                  {prefs.pace} in · {prefs.pace} out
                </span>
              </div>
              <div className="pr-pills" role="group" aria-label="Breath pace">
                <button
                  type="button"
                  aria-pressed={prefs.pace === 6}
                  onClick={() => setPrefs((p) => ({ ...p, pace: 6 }))}
                >
                  6 · 6 Classic
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.pace === 4}
                  onClick={() => setPrefs((p) => ({ ...p, pace: 4 }))}
                >
                  4 · 4 Gentle
                </button>
              </div>
            </div>

            <div className="pr-field">
              <div className="pr-field-head">
                <span>Breath sound</span>
                <span className="pr-field-val">
                  {prefs.breathAudio === 'swell'
                    ? 'Soft swell'
                    : prefs.breathAudio === 'ticks'
                      ? 'Ticks'
                      : 'Silent'}
                </span>
              </div>
              <div className="pr-pills" role="group" aria-label="Breath sound">
                <button
                  type="button"
                  aria-pressed={prefs.breathAudio === 'swell'}
                  onClick={() => setPrefs((p) => ({ ...p, breathAudio: 'swell' }))}
                >
                  Swell
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.breathAudio === 'ticks'}
                  onClick={() => setPrefs((p) => ({ ...p, breathAudio: 'ticks' }))}
                >
                  Ticks
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.breathAudio === 'off'}
                  onClick={() => setPrefs((p) => ({ ...p, breathAudio: 'off' }))}
                >
                  Silent
                </button>
              </div>
            </div>

            <div className="pr-field">
              <div className="pr-field-head">
                <span>Narration</span>
                <span className="pr-field-val">
                  {prefs.voiceEnabled ? 'Studio voice' : 'Chimes only'}
                </span>
              </div>
              <div className="pr-pills" role="group" aria-label="Voice narration">
                <button
                  type="button"
                  aria-pressed={prefs.voiceEnabled}
                  onClick={() => setPrefs((p) => ({ ...p, voiceEnabled: true }))}
                >
                  Voice On
                </button>
                <button
                  type="button"
                  aria-pressed={!prefs.voiceEnabled}
                  onClick={() => setPrefs((p) => ({ ...p, voiceEnabled: false }))}
                >
                  Voice Off
                </button>
              </div>
            </div>

            <div className="pr-field">
              <div className="pr-field-head">
                <label htmlFor="pr-vol">Volume</label>
                <span className="pr-field-val">
                  {prefs.muted ? 'Muted' : `${Math.round(prefs.volume * 100)}%`}
                </span>
              </div>
              <div className="pr-vol-row">
                <button
                  type="button"
                  className="pr-mute-btn"
                  aria-pressed={prefs.muted}
                  onClick={toggleMute}
                >
                  {prefs.muted ? 'Unmute' : 'Mute'}
                </button>
                <input
                  id="pr-vol"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(prefs.volume * 100)}
                  aria-label="Volume"
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, volume: Number(e.target.value) / 100, muted: false }))
                  }
                />
              </div>
            </div>

            <div className="pr-field pr-field-divider">
              <div className="pr-field-head">
                <span>Card log backup</span>
                <span className="pr-field-val">{cardHits.length} total saved</span>
              </div>
              <div className="pr-pills">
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
                className="pr-sr-file"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
              {transferMsg && <p className="pr-transfer-msg">{transferMsg}</p>}
            </div>
          </section>
        )}

        <section className="deck-grid" aria-label="26 posture cards">
          {poses.map((pose) => {
            const count = windowCounts[pose.id] ?? 0;
            const dotCount = Math.min(5, count);
            const overflow = count - dotCount;
            const recency = deckStats.recencyByPoseId[pose.id] ?? 'untouched';
            const isFrontier = deckStats.todayTotalHits > 0 && pose.order === deckStats.frontierOrder;
            const lastHit = deckStats.lastHitByPoseId[pose.id];
            const daysSince = deckStats.daysSinceByPoseId[pose.id];
            const effectivePose = prefs.sets === 1 ? firstSetOnly(pose) : pose;
            const approxMin = Math.max(1, Math.round(poseGridSeconds(effectivePose, prefs.pace) / 60));

            const recencyText = lastHit
              ? daysSince === 0
                ? formatHitTime(lastHit.completedAt)
                : daysSince === 1
                  ? '1d ago'
                  : `${daysSince}d ago`
              : null;

            return (
              <article
                key={pose.id}
                className="deck-card"
                data-recency={recency}
                data-frontier={isFrontier ? 'true' : undefined}
              >
                <button
                  type="button"
                  className="deck-card-main"
                  aria-label={`Start from card ${pose.order}: ${pose.englishName}`}
                  onClick={() => startFromCard(pose.order)}
                >
                  <div className="deck-card-top">
                    <span className="deck-card-order">{String(pose.order).padStart(2, '0')}</span>
                    {isFrontier && <span className="deck-frontier-pill">Frontier</span>}
                    {count > 0 && (
                      <span
                        className="deck-tally"
                        aria-label={`${count} hit${count === 1 ? '' : 's'} ${prefs.coverageWindow === '7d' ? 'in 7 days' : 'today'}`}
                      >
                        {Array.from({ length: dotCount }, (_, i) => (
                          <span key={i} className="deck-dot" aria-hidden="true" />
                        ))}
                        {overflow > 0 && <span className="deck-overflow">+{overflow}</span>}
                      </span>
                    )}
                  </div>

                  <div className="deck-card-body">
                    <h2 className="deck-card-name">{shortPoseName(pose)}</h2>
                    <p className="deck-card-meta">
                      <span>~{approxMin} min</span>
                      {recencyText && <span>· {recencyText}</span>}
                    </p>
                  </div>
                </button>

                <div className="deck-card-foot">
                  {pose.order >= 2 ? (
                    <button
                      type="button"
                      className="deck-ladder-btn"
                      aria-label={`Run 1 to ${pose.order}`}
                      onClick={() => startLadder(pose.order)}
                    >
                      1 → {pose.order}
                    </button>
                  ) : (
                    <span className="deck-card-foot-spacer" aria-hidden="true" />
                  )}
                  <Link className="deck-guide-link" to={`/pose/${pose.id}`}>
                    Guide
                  </Link>
                </div>
              </article>
            );
          })}
        </section>

        <footer className="pr-deck-footer">
          <div className="pr-play-all" role="group" aria-label="Classic class runs">
            <button
              type="button"
              className="pr-secondary-btn"
              onClick={() => startClassProgram(FULL_CLASS, 2)}
            >
              Full 26 &amp; 2
            </button>
            <button
              type="button"
              className="pr-secondary-btn"
              onClick={() => startClassProgram(SHORT_CLASS, 1)}
            >
              Short class
            </button>
          </div>
          <div className="pr-dev-links">
            <Link to="/sensors" className="pr-editor-link">
              Sensors
            </Link>
            <Link to="/editor" className="pr-editor-link">
              Timeline editor
            </Link>
          </div>
        </footer>
      </div>

      {inSession &&
        createPortal(
          <StudioStage
            snapshot={snapshot}
            paused={state === 'paused'}
            muted={prefs.muted}
            loggedCount={runLoggedCount}
            loggedToast={loggedToast}
            onTogglePause={togglePause}
            onToggleMute={toggleMute}
            onBack={() => skipPose(-1)}
            onNext={() => skipPose(1)}
            onCheckOut={checkOut}
          />,
          document.body,
        )}

      {state === 'complete' &&
        createPortal(
          <div className="pr-complete" role="dialog" aria-modal="true" aria-label="Practice complete">
            <p className="eyebrow">26 &amp; 2</p>
            <h1>{completedLabel}</h1>
            <p>
              {runLoggedCount} card{runLoggedCount === 1 ? '' : 's'} logged to your deck.
            </p>
            <div className="pr-complete-actions">
              <button type="button" className="pr-complete-btn" onClick={checkOut}>
                Back to deck
              </button>
              {completedNextOrder !== null && (
                <button
                  type="button"
                  className="pr-complete-btn-secondary"
                  onClick={() => startFromCard(completedNextOrder, runSetsRef.current)}
                >
                  Continue to #{completedNextOrder}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}

      {dataRouter && <ClassNavigationGuard active={inSession} onLeave={checkOut} />}
    </div>
  );
}
