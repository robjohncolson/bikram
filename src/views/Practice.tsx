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
  segmentAtGlobalSec,
  sequenceFromProgram,
  snapshotAt,
  syncMediaSession,
} from '../pacer';
import type {
  BreathAudioStyle,
  ClassAudioEngine,
  ClassProgram,
  ClassTimeline,
  HeartBeatsPerPhase,
  PaceMode,
  WakeLock,
} from '../pacer';
import type { Pose } from '../data';
import { applyFigureFlag, figureRenderer, poses, preloadRigData, rigBridgeIds } from '../data';
import { BreathCalibration } from '../components/BreathCalibration';
import { CardTrace } from '../components/CardTrace';
import { TrendSparklines } from '../components/TrendSparklines';
import { PoseFigure } from '../components/PoseFigure';
import { PoseMotion } from '../components/PoseMotion';
import { preloadRig } from '../components/rigPreload';
import { useRestingBreath } from '../components/useRestingBreath';
import {
  isCueWindowAt,
  summarizeBreaths,
  summarizeHeartRate,
  useSensors,
} from '../sensors';
import type { BreathProbeMode } from '../sensors';
import {
  buildSegmentSnapshots,
  clipSegmentsToDuration,
  dateKeysForWindow,
  exportCardHitsJson,
  getAllCardHits,
  importCardHitsJson,
  localDateKey,
  recordCardHit,
  requestSessionReflection,
  summarizeDeck,
} from '../storage';
import type {
  BreathEvent,
  CardHit,
  CardHitMode,
  CoverageWindow,
  HeartRateSample,
} from '../storage';
import { practiceQuery, shouldBlockClassNavigation } from '../navigation';
import { StudioStage } from './StudioStage';
import './Practice.css';

const STORAGE_KEY = 'bikram-practice-v3';
const LEGACY_STORAGE_KEY = 'bikram-practice-v2';
const LOGGED_TOAST_MS = 2400;

type PracticeState = 'threshold' | 'active' | 'paused' | 'closing' | 'complete';

interface PracticePrefs {
  sets: 1 | 2;
  coverageWindow: CoverageWindow;
  pace: 6 | 4;
  paceMode: PaceMode;
  heartBeatsPerPhase: HeartBeatsPerPhase;
  breathAudio: BreathAudioStyle;
  voiceEnabled: boolean;
  volume: number;
  muted: boolean;
  cueGateMic: boolean;
}

const DEFAULT_PREFS: PracticePrefs = {
  sets: 2,
  coverageWindow: 'today',
  pace: 6,
  paceMode: '6',
  heartBeatsPerPhase: 6,
  breathAudio: DEFAULT_AUDIO_PREFS.breathAudio,
  voiceEnabled: DEFAULT_AUDIO_PREFS.voiceEnabled,
  volume: DEFAULT_AUDIO_PREFS.volume,
  muted: DEFAULT_AUDIO_PREFS.muted,
  cueGateMic: false,
};

function restorePrefs(): PracticePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<PracticePrefs>;
    const pace: 6 | 4 = p.pace === 4 ? 4 : 6;
    const paceMode: PaceMode =
      p.paceMode === '6' || p.paceMode === '4' || p.paceMode === 'heart'
        ? p.paceMode
        : pace === 4
          ? '4'
          : '6';
    const heartBeatsPerPhase: HeartBeatsPerPhase =
      p.heartBeatsPerPhase === 4 || p.heartBeatsPerPhase === 8 ? p.heartBeatsPerPhase : 6;
    return {
      sets: p.sets === 1 ? 1 : 2,
      coverageWindow: p.coverageWindow === '7d' ? '7d' : 'today',
      pace,
      paceMode,
      heartBeatsPerPhase,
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
      cueGateMic: typeof p.cueGateMic === 'boolean' ? p.cueGateMic : false,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function formatCardTime(epochMs: number, showDate: boolean): string {
  const d = new Date(epochMs);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!showDate) return time;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${time}`;
}

function formatCardDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function compactHitSummary(hit: CardHit): string {
  const parts: string[] = [];
  if (hit.hrSummary) {
    parts.push(`${hit.hrSummary.startBpm}→${hit.hrSummary.peakBpm}→${hit.hrSummary.endBpm} bpm`);
  }
  if (hit.breathSummary) {
    parts.push(`~${hit.breathSummary.heardCount}/${hit.breathSummary.recommendedCount} br`);
  }
  if (parts.length === 0) {
    parts.push(formatCardDuration(hit.durationSec));
  }
  return parts.join(' · ');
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
  const sensors = useSensors();
  const {
    refreshMics,
    subscribeHrPackets,
    subscribeBreathFrames,
    setMicMode,
    getHeartPhaseSec,
  } = sensors;

  const [prefs, setPrefs] = useState<PracticePrefs>(restorePrefs);
  const [state, setState] = useState<PracticeState>('threshold');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cardHits, setCardHits] = useState<CardHit[]>([]);
  const [lastCheckoutRunId, setLastCheckoutRunId] = useState<string | null>(null);
  const [expandedHitIds, setExpandedHitIds] = useState<Set<string>>(() => new Set());
  const [heartPaceLabel, setHeartPaceLabel] = useState<string | null>(null);
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRailRef = useRef<HTMLElement>(null);

  const micActiveRef = useRef(sensors.micActive);
  micActiveRef.current = sensors.micActive;
  const micSourceRef = useRef(sensors.micSource);
  micSourceRef.current = sensors.micSource;
  const micModeRef = useRef<BreathProbeMode>('standard');

  const [selection, setSelection] = useState<ParsedSelection>(() => parseSelection(search));
  const selectionKey = practiceQuery(search);
  const appliedKey = useRef(selectionKey);
  useEffect(() => {
    if (state !== 'threshold' || appliedKey.current === selectionKey) return;
    appliedKey.current = selectionKey;
    setSelection(parseSelection(selectionKey));
  }, [selectionKey, state]);

  useEffect(() => {
    if (settingsOpen) void refreshMics();
  }, [settingsOpen, refreshMics]);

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
  const [reflectingId, setReflectingId] = useState<string | null>(null);
  const [reflectErrors, setReflectErrors] = useState<Record<string, string>>({});
  const cardHitsRef = useRef<CardHit[]>([]);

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
  const poseHrSamplesRef = useRef<Map<number, HeartRateSample[]>>(new Map());
  const poseBreathEventsRef = useRef<Map<number, BreathEvent[]>>(new Map());
  const poseMicSeenRef = useRef<Set<number>>(new Set());
  const lastBreathLatchKeyRef = useRef<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Subscribe to shared observatory sensors while mounted (never disconnects on page change)
  useEffect(() => {
    const unsubHr = subscribeHrPackets((pkt) => {
      const engine = engineRef.current;
      if (!engine || (stateRef.current !== 'active' && stateRef.current !== 'closing')) return;
      const sec = engine.currentSeconds();
      const loc = segmentAtGlobalSec(activeTimelineRef.current, sec);
      if (!loc) return;
      const idx = loc.pose.index;
      const list = poseHrSamplesRef.current.get(idx) ?? [];
      list.push({
        tSec: Math.max(0, Math.round((sec - loc.pose.startSec) * 10) / 10),
        bpm: pkt.bpm,
        ...(pkt.contactSupported ? { contact: pkt.contactDetected } : {}),
        ...(pkt.rrMs.length > 0 ? { rrMs: pkt.rrMs } : {}),
      });
      poseHrSamplesRef.current.set(idx, list);
    });

    const unsubBreath = subscribeBreathFrames((frame) => {
      if (!frame.triggered) return;
      const engine = engineRef.current;
      if (!engine || stateRef.current !== 'active') return;
      const sec = engine.currentSeconds();
      const tl = activeTimelineRef.current;
      if (prefsRef.current.cueGateMic && isCueWindowAt(tl.events, sec)) return;
      const loc = segmentAtGlobalSec(tl, sec);
      if (!loc) return;
      const idx = loc.pose.index;
      poseMicSeenRef.current.add(idx);
      const ev = frame.triggered;
      const list = poseBreathEventsRef.current.get(idx) ?? [];
      list.push({
        tSec: Math.max(0, Math.round((sec - loc.pose.startSec) * 100) / 100),
        segmentIndex: loc.segment.index,
        kind: ev.phase === 'pulse' ? 'pulse' : 'cycle',
        phase: ev.phase,
        durationSec: ev.durationSec,
        centroidHz: ev.centroidHz,
        confidence: ev.confidence,
        snrDb: ev.snrDb,
      });
      poseBreathEventsRef.current.set(idx, list);
    });

    return () => {
      unsubHr();
      unsubBreath();
    };
  }, [subscribeHrPackets, subscribeBreathFrames]);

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
        if (sec >= tPose.startSec && sec < tPose.endSec) {
          if (!poseEnteredAtRef.current.has(tPose.index)) {
            poseEnteredAtRef.current.set(tPose.index, Date.now());
          }
          if (micActiveRef.current) {
            poseMicSeenRef.current.add(tPose.index);
          }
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
          const segments = buildSegmentSnapshots(tPose);
          const hrSamples = poseHrSamplesRef.current.get(tPose.index);
          const hrSummary = hrSamples ? summarizeHeartRate(hrSamples, segments) : undefined;
          const breathEvents = poseBreathEventsRef.current.get(tPose.index);
          const hadMic = poseMicSeenRef.current.has(tPose.index) || (breathEvents?.length ?? 0) > 0;
          const breathSummary = hadMic
            ? summarizeBreaths(breathEvents ?? [], segments, {
                micSource: micSourceRef.current,
                cueGated: prefsRef.current.cueGateMic,
              })
            : undefined;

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
            segments,
            ...(hrSamples && hrSamples.length > 0 ? { hrSamples, hrSummary } : {}),
            ...(hadMic ? { breathEvents: breathEvents ?? [], breathSummary } : {}),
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
      if (runIdRef.current) setLastCheckoutRunId(runIdRef.current);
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

  // Single continuous rAF loop driving clock, auto-logging, heart-paced tempo latching, pose-aware mic mode, and partial-ladder stop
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

        if (stateRef.current === 'active') {
          const snapNow = snapshotAt(tl, sec);
          const latchKey = `${snapNow.poseIdx}-${snapNow.segment.index}-${snapNow.segment.breathIndex}`;
          if (latchKey !== lastBreathLatchKeyRef.current) {
            lastBreathLatchKeyRef.current = latchKey;
            const p = prefsRef.current;
            if (p.paceMode === 'heart' && snapNow.segment.barSec > 1) {
              const est = getHeartPhaseSec(p.heartBeatsPerPhase, snapNow.segment.barSec);
              engine.setTempoRate(snapNow.segment.barSec / est.phaseSec);
              setHeartPaceLabel(
                est.live
                  ? `${est.phaseSec.toFixed(1)}s · ${p.heartBeatsPerPhase}♥`
                  : `${snapNow.segment.barSec}s · fallback`,
              );
            } else {
              engine.setTempoRate(1);
              if (p.paceMode !== 'heart') setHeartPaceLabel(null);
            }
          }
        }

        if (micActiveRef.current && stateRef.current === 'active') {
          const loc = segmentAtGlobalSec(tl, sec);
          const wantedMode: BreathProbeMode = loc && loc.segment.barSec <= 1 ? 'pulse' : 'standard';
          if (wantedMode !== micModeRef.current) {
            micModeRef.current = wantedMode;
            setMicMode(wantedMode);
          }
        }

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
  }, [state, logCompletedPosesAt, setMicMode, getHeartPhaseSec]);

  const launchProgram = useCallback(
    (
      prog: ClassProgram,
      opts: { mode: CardHitMode; sets: 1 | 2; ladderEndOrder?: number | null },
    ) => {
      const engine = engineRef.current;
      if (!engine) return;
      const p = prefsRef.current;
      const basePace: 6 | 4 = p.paceMode === '4' ? 4 : 6;
      const tl = compileClassTimeline(prog, { beatsPerBar: basePace, rotation });
      void preloadRigData([...tl.poses.map((tp) => tp.pose.id), ...rigBridgeIds()]);

      runIdRef.current = makeRunId();
      runModeRef.current = opts.mode;
      runSetsRef.current = opts.sets;
      runPaceRef.current = basePace;
      ladderEndOrderRef.current = opts.ladderEndOrder ?? null;
      loggedPoseIdxRef.current = new Set();
      skippedPoseIdxRef.current = new Set();
      poseEnteredAtRef.current = new Map([[0, Date.now()]]);
      poseHrSamplesRef.current = new Map();
      poseBreathEventsRef.current = new Map();
      poseMicSeenRef.current = micActiveRef.current ? new Set([0]) : new Set();
      lastBreathLatchKeyRef.current = '';

      setActiveTimeline(tl);
      activeTimelineRef.current = tl;
      setRunLoggedCount(0);
      clearToastTimer();
      setLoggedToast(null);
      setClockSec(0);
      setSettingsOpen(false);
      setPickerOpen(false);
      setCompletedNextOrder(null);

      engine.updatePrefs({
        breathAudio: p.breathAudio,
        voiceEnabled: p.voiceEnabled,
        volume: p.volume,
        muted: p.muted,
      });
      engine.start(tl, 0);
      const firstSeg = tl.poses[0]?.segments[0];
      if (p.paceMode === 'heart' && firstSeg && firstSeg.barSec > 1) {
        const est = getHeartPhaseSec(p.heartBeatsPerPhase, firstSeg.barSec);
        engine.setTempoRate(firstSeg.barSec / est.phaseSec);
        setHeartPaceLabel(
          est.live
            ? `${est.phaseSec.toFixed(1)}s · ${p.heartBeatsPerPhase}♥`
            : `${firstSeg.barSec}s · fallback`,
        );
      } else {
        engine.setTempoRate(1);
        setHeartPaceLabel(null);
      }
      setState('active');
    },
    [rotation, clearToastTimer, getHeartPhaseSec],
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

  const startPrimary = useCallback(() => {
    const sets = selection.sets ?? prefs.sets;
    if (selection.kind === 'ladder' && selection.order !== null) {
      startLadder(selection.order, sets);
    } else if (
      (selection.kind === 'card' || selection.kind === 'from') &&
      selection.order !== null
    ) {
      startFromCard(selection.order, sets);
    } else if (selection.kind === 'short') {
      launchProgram(SHORT_CLASS, { mode: 'class', sets: 1 });
    } else {
      startFromCard(1, sets);
    }
  }, [selection, prefs.sets, startLadder, startFromCard, launchProgram]);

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
      const tl = activeTimelineRef.current;
      const sec = engine.currentSeconds();
      logCompletedPosesAt(tl, sec);

      const loc = segmentAtGlobalSec(tl, sec);
      if (loc) {
        const tPose = loc.pose;
        const elapsedInPose = Math.max(0, sec - tPose.startSec);
        const hrSamples = poseHrSamplesRef.current.get(tPose.index);
        const breathEvents = poseBreathEventsRef.current.get(tPose.index);
        const hasTelemetry = (hrSamples?.length ?? 0) > 0 || (breathEvents?.length ?? 0) > 0;
        const worthSaving = elapsedInPose >= 8 || hasTelemetry;

        if (
          worthSaving &&
          !loggedPoseIdxRef.current.has(tPose.index) &&
          !skippedPoseIdxRef.current.has(tPose.index)
        ) {
          loggedPoseIdxRef.current.add(tPose.index);
          const completedAt = Date.now();
          const startedAt = poseEnteredAtRef.current.get(tPose.index) ?? completedAt;
          const clippedSegments = clipSegmentsToDuration(buildSegmentSnapshots(tPose), elapsedInPose);
          const hrSummary = hrSamples ? summarizeHeartRate(hrSamples, clippedSegments) : undefined;
          const hadMic = poseMicSeenRef.current.has(tPose.index) || (breathEvents?.length ?? 0) > 0;
          const breathSummary = hadMic
            ? summarizeBreaths(breathEvents ?? [], clippedSegments, {
                micSource: micSourceRef.current,
                cueGated: prefsRef.current.cueGateMic,
              })
            : undefined;

          const partialHit: CardHit = {
            id: `${runIdRef.current}-${tPose.pose.id}-${tPose.index}`,
            runId: runIdRef.current,
            dateKey: localDateKey(completedAt),
            startedAt,
            completedAt,
            durationSec: Math.max(1, Math.round(elapsedInPose)),
            completed: false,
            plannedDurationSec: Math.max(1, Math.round(tPose.endSec - tPose.startSec)),
            poseId: tPose.pose.id,
            poseOrder: tPose.pose.order,
            sets: runSetsRef.current,
            pace: runPaceRef.current,
            mode: runModeRef.current,
            segments: clippedSegments,
            ...(hrSamples && hrSamples.length > 0 ? { hrSamples, hrSummary } : {}),
            ...(hadMic ? { breathEvents: breathEvents ?? [], breathSummary } : {}),
          };
          void recordCardHit(partialHit).catch(() => {});
          setCardHits((prev) => [...prev, partialHit]);
          setExpandedHitIds(new Set([partialHit.id]));
        }
      }

      engine.stop();
    }
    if (runIdRef.current) setLastCheckoutRunId(runIdRef.current);
    clearToastTimer();
    setLoggedToast(null);
    setClockSec(0);
    setHeartPaceLabel(null);
    ladderEndOrderRef.current = null;
    setCompletedNextOrder(null);
    setState('threshold');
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
        ev.preventDefault();
        if (stateRef.current === 'threshold') startPrimary();
        else if (stateRef.current === 'active' || stateRef.current === 'paused') togglePause();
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
  }, [startPrimary, togglePause, skipPose, toggleMute]);

  const deckStats = useMemo(() => summarizeDeck(cardHits), [cardHits]);
  const frontierPose =
    deckStats.todayTotalHits > 0
      ? poses.find((p) => p.order === deckStats.frontierOrder)
      : undefined;

  const previousHitById = useMemo(() => {
    const byPose = new Map<string, CardHit[]>();
    for (const hit of cardHits) {
      const list = byPose.get(hit.poseId);
      if (list) list.push(hit);
      else byPose.set(hit.poseId, [hit]);
    }
    const map = new Map<string, CardHit>();
    for (const list of byPose.values()) {
      list.sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
      for (let i = 1; i < list.length; i++) {
        map.set(list[i].id, list[i - 1]);
      }
    }
    return map;
  }, [cardHits]);

  const windowCounts =
    prefs.coverageWindow === '7d' ? deckStats.weekCountByPoseId : deckStats.todayCountByPoseId;
  const windowTotalHits =
    prefs.coverageWindow === '7d' ? deckStats.weekTotalHits : deckStats.todayTotalHits;
  const windowUniqueCards =
    prefs.coverageWindow === '7d' ? deckStats.weekUniqueCards : deckStats.todayUniqueCards;

  const recentWindowHits = useMemo(() => {
    const keys = new Set(dateKeysForWindow(prefs.coverageWindow));
    return [...cardHits]
      .filter((h) => h.poseOrder > 0 && keys.has(h.dateKey))
      .sort((a, b) => b.completedAt - a.completedAt)
      .slice(0, 20);
  }, [cardHits, prefs.coverageWindow]);

  cardHitsRef.current = cardHits;
  const poseTrendHits = useMemo(
    () => cardHits.filter((h) => h.poseOrder > 0).slice(-14),
    [cardHits],
  );

  const handleReflectHit = useCallback(async (hit: CardHit, label: string) => {
    setReflectingId(hit.id);
    setReflectErrors((prev) => {
      if (!(hit.id in prev)) return prev;
      const next = { ...prev };
      delete next[hit.id];
      return next;
    });
    try {
      const { note } = await requestSessionReflection(hit, cardHitsRef.current, label);
      const updated: CardHit = { ...hit, reflection: note, reflectionAt: Date.now() };
      await recordCardHit(updated).catch(() => {});
      setCardHits((prev) => prev.map((h) => (h.id === hit.id ? updated : h)));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not reach field-note reflection right now.';
      setReflectErrors((prev) => ({ ...prev, [hit.id]: message }));
    } finally {
      setReflectingId((prev) => (prev === hit.id ? null : prev));
    }
  }, []);

  useEffect(() => {
    if (!inSession) return;
    return syncMediaSession({
      title: snapshot.pose.englishName,
      artist: '26 & 2 Practice',
      playing: state === 'active',
      onPlay: togglePause,
      onPause: togglePause,
      onNext: () => skipPose(1),
      onPrevious: () => skipPose(-1),
    });
  }, [inSession, snapshot.pose.englishName, state, togglePause, skipPose]);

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
  const previewPose = selectionPose ?? poses[0];
  const restingBreath = useRestingBreath(prefs.pace);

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

  const stampSummary = `${windowUniqueCards} of ${poses.length} cards touched ${prefs.coverageWindow === '7d' ? 'in 7 days' : 'today'}, ${windowTotalHits} total hits`;

  const sensorLineParts: string[] = [];
  if (sensors.hrStatus === 'connected') {
    sensorLineParts.push(sensors.liveBpm !== null ? `${sensors.liveBpm} bpm` : 'HR connected');
  }
  if (sensors.micActive) {
    sensorLineParts.push(
      sensors.breathLiveState === 'calibrating' ? 'Mic calibrating' : 'Mic listening',
    );
  }
  const canReconnectHr =
    sensors.hadHrConnection &&
    (sensors.hrStatus === 'disconnected' || sensors.hrStatus === 'error');

  const liveHeartPreview =
    prefs.paceMode === 'heart' ? getHeartPhaseSec(prefs.heartBeatsPerPhase, 6) : null;

  const hasCards = recentWindowHits.length > 0;

  const toggleExpandedHit = useCallback((id: string) => {
    setExpandedHitIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  return (
    <div className="page pr-page">
      <div className="pr-layout" data-has-cards={hasCards ? 'true' : undefined}>
      <div className="pr-threshold">
        <div className="pr-disc" aria-hidden="true">
          <div className="pr-disc-ring" data-breath={restingBreath.phase} />
          <div className="pr-disc-figure">
            {previewPose.motion ? (
              <PoseMotion
                motion={previewPose.motion}
                size={180}
                autoplay={false}
                showStages={false}
                breath={restingBreath}
                renderer="rig"
              />
            ) : (
              <PoseFigure pose={previewPose} size={130} />
            )}
          </div>
        </div>

        <div className="pr-copy">
          <p className="eyebrow">Bikram Hot Yoga</p>
          <h1 className="pr-title">26 &amp; 2</h1>
          {windowTotalHits > 0 ? (
            <button
              type="button"
              className="pr-meta pr-meta-btn"
              onClick={() => {
                cardRailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                if (expandedHitIds.size === 0 && recentWindowHits[0]) {
                  setExpandedHitIds(new Set([recentWindowHits[0].id]));
                }
              }}
            >
              {`${prefs.coverageWindow === '7d' ? '7 days' : 'Today'} · ${windowTotalHits} hit${windowTotalHits === 1 ? '' : 's'} across ${windowUniqueCards} card${windowUniqueCards === 1 ? '' : 's'}`}
            </button>
          ) : (
            <p className="pr-meta">{`Starts at #1 · ${shortPoseName(poses[0])}`}</p>
          )}
          {(sensorLineParts.length > 0 || canReconnectHr) && (
            <div className="pr-reconnect-row">
              {sensorLineParts.length > 0 && (
                <p className="pr-sensor-line">{sensorLineParts.join(' · ')}</p>
              )}
              {canReconnectHr && (
                <button
                  type="button"
                  className="pr-reconnect-btn"
                  onClick={() => void sensors.connectHr()}
                >
                  Reconnect HR
                </button>
              )}
            </div>
          )}
          {selectionBannerText && (
            <div className="pr-from-banner">
              <span>{selectionBannerText}</span>
              <button
                type="button"
                className="pr-from-reset"
                onClick={() => {
                  setSelection({ kind: 'none', order: null, sets: null });
                  void navigate('/practice', { replace: true });
                }}
              >
                Reset
              </button>
            </div>
          )}
        </div>

        <div className="pr-stamp-strip" role="group" aria-label={stampSummary}>
          {poses.map((pose) => {
            const count = windowCounts[pose.id] ?? 0;
            const hitTier = count === 0 ? '0' : count === 1 ? '1' : count === 2 ? '2' : '3+';
            const recency = deckStats.recencyByPoseId[pose.id] ?? 'untouched';
            const daysSince = deckStats.daysSinceByPoseId[pose.id];
            const isSelected = selectionPose?.order === pose.order;
            const recencyNote =
              count > 0
                ? `${count}`
                : daysSince !== undefined && daysSince > 0
                  ? `${daysSince}d ago`
                  : 'untouched';
            const pipLabel = `#${pose.order} ${shortPoseName(pose)} · ${recencyNote}`;
            return (
              <button
                key={pose.id}
                type="button"
                className="pr-stamp-pip"
                data-hits={hitTier}
                data-recency={recency}
                data-selected={isSelected ? 'true' : undefined}
                aria-pressed={isSelected}
                aria-label={pipLabel}
                title={pipLabel}
                onClick={() => {
                  if (selection.kind === 'card' && selection.order === pose.order) {
                    setSelection({ kind: 'none', order: null, sets: selection.sets });
                    if (search) void navigate('/practice', { replace: true });
                  } else {
                    setSelection({ kind: 'card', order: pose.order, sets: selection.sets });
                  }
                }}
              >
                <span className="pr-stamp-bar" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <div className="pr-actions">
          <button type="button" className="pr-begin" onClick={startPrimary}>
            Begin
          </button>

          <div className="pr-quiet-row">
            <button
              type="button"
              className="pr-quiet-toggle"
              aria-expanded={pickerOpen}
              onClick={() => {
                setPickerOpen((v) => !v);
                setSettingsOpen(false);
              }}
            >
              Jump to pose
            </button>
            <button
              type="button"
              className="pr-quiet-toggle"
              aria-expanded={settingsOpen}
              onClick={() => {
                setSettingsOpen((v) => !v);
                setPickerOpen(false);
              }}
            >
              Audio &amp; pace
            </button>
          </div>
        </div>

        {pickerOpen && (
          <section className="pr-popover pr-picker" aria-label="Jump to pose or ladder">
            {frontierPose && (
              <div className="pr-picker-frontier">
                <button
                  type="button"
                  className="pr-picker-start"
                  onClick={() => startFromCard(frontierPose.order)}
                >
                  <span className="pr-picker-frontier-tag">Next untouched</span>
                  <span className="pr-picker-order">
                    {String(frontierPose.order).padStart(2, '0')}
                  </span>
                  <span className="pr-picker-name">{shortPoseName(frontierPose)}</span>
                </button>
                {frontierPose.order >= 2 && (
                  <button
                    type="button"
                    className="pr-picker-ladder"
                    aria-label={`Run 1 to ${frontierPose.order}`}
                    onClick={() => startLadder(frontierPose.order)}
                  >
                    1 → {frontierPose.order}
                  </button>
                )}
              </div>
            )}
            <ul className="pr-picker-list">
              {poses.map((pose) => {
                const count = windowCounts[pose.id] ?? 0;
                const effectivePose = prefs.sets === 1 ? firstSetOnly(pose) : pose;
                const approxMin = Math.max(1, Math.round(poseGridSeconds(effectivePose, prefs.pace) / 60));
                return (
                  <li key={pose.id} className="pr-picker-item">
                    <button
                      type="button"
                      className="pr-picker-start"
                      onClick={() => startFromCard(pose.order)}
                    >
                      <span className="pr-picker-order">{String(pose.order).padStart(2, '0')}</span>
                      <span className="pr-picker-name">{shortPoseName(pose)}</span>
                      <span className="pr-picker-meta">
                        ~{approxMin}m{count > 0 ? ` · ${count}×` : ''}
                      </span>
                    </button>
                    {pose.order >= 2 && (
                      <button
                        type="button"
                        className="pr-picker-ladder"
                        aria-label={`Run 1 to ${pose.order}`}
                        onClick={() => startLadder(pose.order)}
                      >
                        1 → {pose.order}
                      </button>
                    )}
                    <Link className="pr-picker-guide" to={`/pose/${pose.id}`}>
                      Guide
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="pr-picker-foot">
              <button
                type="button"
                className="pr-secondary-btn"
                onClick={() => launchProgram(SHORT_CLASS, { mode: 'class', sets: 1 })}
              >
                Short class (8 poses)
              </button>
            </div>
          </section>
        )}

        {settingsOpen && (
          <section className="pr-popover" aria-label="Audio and pace preferences">
            <div className="pr-field">
              <div className="pr-field-head">
                <span>Sets per card</span>
                <span className="pr-field-val">{prefs.sets === 2 ? 'Classic 2 sets' : 'Single set'}</span>
              </div>
              <div className="pr-pills" role="group" aria-label="Sets per card">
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
            </div>

            <div className="pr-field">
              <div className="pr-field-head">
                <span>History range</span>
                <span className="pr-field-val">
                  {prefs.coverageWindow === '7d' ? 'Last 7 days · dots & log' : 'Today · dots & log'}
                </span>
              </div>
              <div className="pr-pills" role="group" aria-label="History range">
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
                  Last 7 days
                </button>
              </div>
            </div>

            <div className="pr-field">
              <div className="pr-field-head">
                <span>Breath pace</span>
                <span className="pr-field-val">
                  {prefs.paceMode === 'heart'
                    ? `${prefs.heartBeatsPerPhase} ♥ / phase`
                    : `${prefs.pace} in · ${prefs.pace} out`}
                </span>
              </div>
              <div className="pr-pills" role="group" aria-label="Breath pace">
                <button
                  type="button"
                  aria-pressed={prefs.paceMode === '6'}
                  onClick={() => setPrefs((p) => ({ ...p, paceMode: '6', pace: 6 }))}
                >
                  6 · 6 Classic
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.paceMode === '4'}
                  onClick={() => setPrefs((p) => ({ ...p, paceMode: '4', pace: 4 }))}
                >
                  4 · 4 Gentle
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.paceMode === 'heart'}
                  onClick={() => setPrefs((p) => ({ ...p, paceMode: 'heart', pace: 6 }))}
                >
                  Heart-paced
                </button>
              </div>
              {prefs.paceMode === 'heart' && (
                <>
                  <div className="pr-pills" role="group" aria-label="Beats per phase">
                    {([4, 6, 8] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={prefs.heartBeatsPerPhase === b}
                        onClick={() => setPrefs((p) => ({ ...p, heartBeatsPerPhase: b }))}
                      >
                        {b} ♥
                      </button>
                    ))}
                  </div>
                  {liveHeartPreview && (
                    <p className="pr-transfer-msg">
                      {liveHeartPreview.live
                        ? `~${liveHeartPreview.phaseSec.toFixed(1)}s per phase at ${liveHeartPreview.avgBpm} bpm (last ${liveHeartPreview.beatCount} beats)`
                        : 'Connect HR · falls back to 6·6 pace'}
                    </p>
                  )}
                </>
              )}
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
                <span>Observatory sensors</span>
                <span className="pr-field-val">Shared across app</span>
              </div>
              <div className="pr-pills">
                <button
                  type="button"
                  disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
                  aria-pressed={sensors.hrStatus === 'connected'}
                  onClick={() =>
                    sensors.hrStatus === 'connected'
                      ? sensors.disconnectHr()
                      : void sensors.connectHr()
                  }
                >
                  {sensors.hrStatus === 'connected'
                    ? `HR · ${sensors.liveBpm ?? '—'} bpm`
                    : sensors.hrStatus === 'connecting'
                      ? 'Connecting…'
                      : 'Connect HR'}
                </button>
                <button
                  type="button"
                  aria-pressed={sensors.micActive}
                  onClick={() => void sensors.toggleMic(micModeRef.current)}
                >
                  {sensors.micActive ? 'Breath mic On' : 'Breath mic Off'}
                </button>
                {sensors.lastHrDeviceName && sensors.hrStatus !== 'connected' && sensors.btSupported && (
                  <button
                    type="button"
                    onClick={() => void sensors.reconnectLastHr()}
                  >
                    Reconnect {sensors.lastHrDeviceName}
                  </button>
                )}
              </div>
              {sensors.hrStatus === 'connected' && sensors.hrDeviceName && (
                <p className="pr-transfer-msg">{sensors.hrDeviceName} · tap HR button to disconnect.</p>
              )}
              {sensors.hrError && <p className="pr-transfer-msg">{sensors.hrError}</p>}
              {sensors.availableMics.length > 0 && (
                <select
                  className="pr-mic-select"
                  aria-label="Breath microphone"
                  value={sensors.preferredMicId}
                  onChange={(e) => void sensors.selectMic(e.target.value)}
                >
                  <option value="">Auto (prefer Powerbeats)</option>
                  {sensors.availableMics
                    .filter((d) => d.deviceId !== 'communications')
                    .map((d) => (
                      <option key={d.deviceId || d.label} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                </select>
              )}
              {sensors.micActive && (
                <>
                  <p className="pr-transfer-msg">Mic: {sensors.micLabel || 'Active input'}</p>
                  <div className="pr-pills">
                    <button
                      type="button"
                      aria-pressed={prefs.cueGateMic}
                      onClick={() => setPrefs((p) => ({ ...p, cueGateMic: !p.cueGateMic }))}
                    >
                      {prefs.cueGateMic ? 'Speaker cue-gate On' : 'Speaker cue-gate Off'}
                    </button>
                  </div>
                </>
              )}
              {sensors.micError && <p className="pr-transfer-msg">{sensors.micError}</p>}
              <BreathCalibration tone="surface" />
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
              <Link to="/sensors" className="pr-diag-link">
                Sensor diagnostics
              </Link>
            </div>
          </section>
        )}
      </div>

      {hasCards && (
        <aside ref={cardRailRef} className="pr-card-rail" aria-label="Completed pose cards">
          <div className="pr-rail-head">
            <span className="pr-rail-title">
              {prefs.coverageWindow === '7d' ? 'Last 7 days' : 'Today'}
            </span>
            <span className="pr-rail-count">
              {recentWindowHits.length} card{recentWindowHits.length === 1 ? '' : 's'}
            </span>
          </div>
          <TrendSparklines hits={poseTrendHits} tone="surface" />
          <div className="pr-rail-list">
            {recentWindowHits.map((hit) => {
              const pose = poses.find((p) => p.id === hit.poseId);
              const name = pose ? shortPoseName(pose) : `Card ${hit.poseOrder}`;
              const label = `#${hit.poseOrder} ${name}`;
              const isExpanded = expandedHitIds.has(hit.id);
              const isJustLogged = lastCheckoutRunId !== null && hit.runId === lastCheckoutRunId;
              const statusText =
                hit.completed === false
                  ? hit.plannedDurationSec && hit.plannedDurationSec > hit.durationSec
                    ? `Partial · ${formatCardDuration(hit.durationSec)} / ${formatCardDuration(hit.plannedDurationSec)}`
                    : `Partial · ${formatCardDuration(hit.durationSec)}`
                  : 'Complete';

              return (
                <article
                  key={hit.id}
                  className="pr-hit-card"
                  data-just-logged={isJustLogged ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="pr-hit-card-btn"
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpandedHit(hit.id)}
                  >
                    <div className="pr-hit-card-top">
                      <span className="pr-hit-card-left">
                        <span className="pr-hit-order">{String(hit.poseOrder).padStart(2, '0')}</span>
                        <span className="pr-hit-name">{name}</span>
                      </span>
                      <span className="pr-hit-status" data-partial={hit.completed === false ? 'true' : undefined}>
                        {statusText}
                      </span>
                    </div>
                    <div className="pr-hit-card-sub">
                      <span className="pr-hit-metrics">{compactHitSummary(hit)}</span>
                      <span className="pr-hit-time">
                        {formatCardTime(hit.completedAt, prefs.coverageWindow === '7d')} {isExpanded ? '▾' : '▸'}
                      </span>
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="pr-hit-card-body">
                      <CardTrace
                        hit={hit}
                        previousHit={previousHitById.get(hit.id)}
                        label={label}
                        showDate={prefs.coverageWindow === '7d'}
                        onReflect={() => void handleReflectHit(hit, label)}
                        reflecting={reflectingId === hit.id}
                        reflectError={reflectErrors[hit.id] ?? null}
                      />
                      <div className="pr-hit-actions">
                        <button
                          type="button"
                          className="pr-hit-action-btn"
                          onClick={() => startFromCard(hit.poseOrder, hit.sets)}
                        >
                          Redo
                        </button>
                        <Link className="pr-hit-action-link" to={`/pose/${hit.poseId}`}>
                          Guide
                        </Link>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </aside>
      )}
      </div>

      {inSession &&
        createPortal(
          <StudioStage
            snapshot={snapshot}
            paused={state === 'paused'}
            muted={prefs.muted}
            loggedCount={runLoggedCount}
            loggedToast={loggedToast}
            liveBpm={sensors.hrStatus === 'connected' ? sensors.liveBpm : null}
            breathLiveState={sensors.micActive ? sensors.breathLiveState : null}
            breathDraft={sensors.micActive ? sensors.breathDraft : 0}
            heartPaceLabel={prefs.paceMode === 'heart' ? heartPaceLabel : null}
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
                Return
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
