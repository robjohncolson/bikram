import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BreathSparkles } from '../components/BreathSparkles';
import { HyperbolicTree } from '../components/HyperbolicTree';
import { WalkPocket } from '../components/WalkPocket';
import { WalkRouteMap } from '../components/WalkRouteMap';
import { CardTrace } from '../components/CardTrace';
import { DrawerSheet } from '../components/DrawerSheet';
import { useStudioChrome } from '../components/StudioChromeContext';
import {
  createBreathWarmthState,
  createKumbhakaRadianceState,
  createPhaseVerdictState,
  stepBreathWarmth,
  stepKumbhakaRadiance,
  stepPhaseVerdict,
} from '../components/sparklesEngine';
import type { SparkleSync } from '../components/sparklesEngine';
import {
  NADI_CLOSING_HAPTIC,
  NADI_DEFAULT_TARGET_ROUNDS,
  NADI_MIN_TARGET_ROUNDS,
  NADI_SOFT_CAP_ROUNDS,
  PRANAYAMA_STYLES,
  buildPranayamaSteps,
  completedNadiRoundsAt,
  createDubSynth,
  createNadiProgressionState,
  applySongArcEvent,
  createSongArcState,
  createUjjayiEngine,
  createWakeLock,
  isWalkBeatsPerBreath,
  migrateSoundscapeId,
  migrateSoundscapePref,
  nadiHapticPattern,
  nextSwapSoundscape,
  pranayamaMeta,
  recordNadiOutcome,
  resolveSessionSoundscape,
  songStageLabel,
  soundscapeLabel,
  soundscapeUsesHum,
  syncMediaSession,
  vibratePattern,
  walkBeatRatioLabel,
  walkPhaseSec,
  WALK_BEATS_PER_BREATH,
  WALK_DEFAULT_BEATS,
  SOUNDSCAPE_IDS,
} from '../pacer';
import type {
  DubSynth,
  NadiNostril,
  NadiPhase,
  NadiProgressionState,
  NadiStep,
  PranayamaKind,
  SongArcState,
  SoundscapeId,
  SoundscapePref,
  StarVoiceInput,
  UjjayiEngine,
  WakeLock,
  WalkBeatsPerBreath,
} from '../pacer';
import {
  GPS_OFF_PATH_COOLDOWN_MS,
  GPS_OFF_PATH_M,
  GPS_RETURN_NEAR_M,
  acceptGpsFix,
  bearingDeg,
  cumulativeDistanceMeters,
  distanceToTrackMeters,
  haversineMeters,
  nextReturnWaypoint,
  playWalkOffPathCue,
  playWalkTurnaroundCue,
  shouldFireTurnaround,
} from '../walk';
import type { GpsFix, WalkRoutePoint } from '../walk';
import {
  BREATH_BAND_COUNT,
  NEURAL_NONBREATH_CONFIDENCE,
  TIMBRE_NONBREATH_THRESHOLD,
  breathTimbreSimilarity,
  buildProfileFromLabeledSamples,
  detectExhaleHum,
  summarizeBreaths,
  summarizeHeartRate,
  useSensors,
} from '../sensors';
import type {
  CalibrationSample,
  PersonalBreathProfile,
} from '../sensors';
import {
  deleteCardHit,
  getHitsByPoseId,
  localDateKey,
  recordCardHit,
  requestSessionReflection,
} from '../storage';
import type { BreathEvent, CardHit, HeartRateSample } from '../storage';
import './NadiShodhana.css';

type NadiAudioMode = 'chimes' | 'swell' | 'silent';
type NadiPaceMode = 'fixed' | 'heart';
type NadiTargetMode = 'auto' | 'manual' | 'open';

const STORAGE_KEY = 'bikram-nadi-v1';
const IMMERSE_DELAY_MS = 3200;
const MANUAL_ROUND_PRESETS = [5, 8, 10, 12] as const;
const HOLD_SEC_OPTIONS = [0, 2, 4, 6, 7, 8] as const;
type NadiHoldSec = (typeof HOLD_SEC_OPTIONS)[number];
const WALK_DURATIONS = [20, 30, 40, 45] as const;
type WalkDurationMin = (typeof WALK_DURATIONS)[number];

function formatWalkClock(sec: number): string {
  const whole = Math.max(0, Math.floor(sec));
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatWalkDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

interface NadiPrefs {
  pranayama: PranayamaKind;
  countSec: 4 | 6 | 8;
  holdSec: NadiHoldSec;
  audioMode: NadiAudioMode;
  haptics: boolean;
  paceMode: NadiPaceMode;
  targetMode: NadiTargetMode;
  manualRounds: number;
  progression: NadiProgressionState;
  outdoorWalk: boolean;
  walkDurationMin: WalkDurationMin;
  turnaroundRatio: 0.5 | 0.48;
  walkBeatsPerBreath: WalkBeatsPerBreath;
  drumOn: boolean;
  orchestraOn: boolean;
  breathToneOn: boolean;
  vocalsOn: boolean;
  drumVolume: number;
  orchestraVolume: number;
  breathToneVolume: number;
  vocalsVolume: number;
  soundscapePref: SoundscapePref;
  lastAutoSoundscape: SoundscapeId | null;
  walkPaceEpoch: 2;
}

interface CompletedSummary {
  completedRounds: number;
  targetRounds: number | null;
  completedTarget: boolean;
  nextTargetRounds: number;
  steppedUp: boolean;
  steppedDown: boolean;
}

const DEFAULT_PREFS: NadiPrefs = {
  pranayama: 'nadi',
  countSec: 6,
  holdSec: 0,
  audioMode: 'chimes',
  haptics: true,
  paceMode: 'fixed',
  targetMode: 'auto',
  manualRounds: NADI_DEFAULT_TARGET_ROUNDS,
  progression: createNadiProgressionState(NADI_DEFAULT_TARGET_ROUNDS),
  outdoorWalk: false,
  walkDurationMin: 30,
  turnaroundRatio: 0.5,
  walkBeatsPerBreath: WALK_DEFAULT_BEATS,
  drumOn: true,
  orchestraOn: true,
  breathToneOn: true,
  vocalsOn: true,
  drumVolume: 0.7,
  orchestraVolume: 0.7,
  breathToneVolume: 0.7,
  vocalsVolume: 0.7,
  soundscapePref: 'auto',
  lastAutoSoundscape: null,
  walkPaceEpoch: 2,
};

function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function clampManualRounds(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return NADI_DEFAULT_TARGET_ROUNDS;
  return Math.max(NADI_MIN_TARGET_ROUNDS, Math.min(20, Math.round(v)));
}

function restoreProgression(raw: unknown): NadiProgressionState {
  if (!raw || typeof raw !== 'object') return createNadiProgressionState(NADI_DEFAULT_TARGET_ROUNDS);
  const obj = raw as Partial<NadiProgressionState>;
  const target =
    typeof obj.targetRounds === 'number' && Number.isFinite(obj.targetRounds)
      ? Math.max(NADI_MIN_TARGET_ROUNDS, Math.min(NADI_SOFT_CAP_ROUNDS, Math.round(obj.targetRounds)))
      : NADI_DEFAULT_TARGET_ROUNDS;
  const completions =
    typeof obj.completionsAtTarget === 'number' && Number.isFinite(obj.completionsAtTarget)
      ? Math.max(0, Math.floor(obj.completionsAtTarget))
      : 0;
  return { targetRounds: target, completionsAtTarget: completions };
}

function restorePrefs(): NadiPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, progression: createNadiProgressionState() };
    const p = JSON.parse(raw) as Partial<NadiPrefs>;
    const pranayama: PranayamaKind = p.pranayama === 'ujjayi' ? 'ujjayi' : 'nadi';
    return {
      pranayama,
      countSec: p.countSec === 4 || p.countSec === 8 ? p.countSec : 6,
      holdSec:
        p.holdSec === 2 || p.holdSec === 4 || p.holdSec === 6 || p.holdSec === 7 || p.holdSec === 8
          ? p.holdSec
          : 0,
      audioMode: p.audioMode === 'swell' || p.audioMode === 'silent' ? p.audioMode : 'chimes',
      haptics: p.haptics !== false,
      paceMode: p.paceMode === 'heart' ? 'heart' : 'fixed',
      targetMode: p.targetMode === 'manual' || p.targetMode === 'open' ? p.targetMode : 'auto',
      manualRounds: clampManualRounds(p.manualRounds),
      progression: restoreProgression(p.progression),
      outdoorWalk: p.outdoorWalk === true,
      walkDurationMin:
        p.walkDurationMin === 20 || p.walkDurationMin === 40 || p.walkDurationMin === 45
          ? p.walkDurationMin
          : 30,
      turnaroundRatio: p.turnaroundRatio === 0.48 ? 0.48 : 0.5,
      walkBeatsPerBreath:
        p.walkPaceEpoch === 2 && isWalkBeatsPerBreath(p.walkBeatsPerBreath)
          ? p.walkBeatsPerBreath
          : WALK_DEFAULT_BEATS,
      drumOn: p.drumOn !== false,
      orchestraOn: p.orchestraOn !== false,
      breathToneOn: p.breathToneOn !== false,
      vocalsOn: p.vocalsOn !== false,
      drumVolume: clampVolume(p.drumVolume, 0.7),
      orchestraVolume: clampVolume(p.orchestraVolume, 0.7),
      breathToneVolume: clampVolume(p.breathToneVolume, 0.7),
      vocalsVolume: clampVolume(p.vocalsVolume, 0.7),
      soundscapePref: migrateSoundscapePref(p.soundscapePref),
      lastAutoSoundscape: migrateSoundscapeId(p.lastAutoSoundscape),
      walkPaceEpoch: 2,
    };
  } catch {
    return { ...DEFAULT_PREFS, progression: createNadiProgressionState() };
  }
}

interface StepRunState {
  round: number;
  stepIndex: number;
  stepElapsedSec: number;
  stepDurationSec: number;
  totalElapsedSec: number;
}

interface ActiveCalibAccum {
  phase: 'inhale' | 'exhale';
  activeSec: number;
  lastFrameSec: number | null;
  peakSnrDb: number;
  centroidWeightedSum: number;
  centroidWeight: number;
  highLowWeightedSum: number;
  highLowWeight: number;
  bandWeightedSums: number[];
  bandWeight: number;
}

export function NadiShodhana() {
  const sensors = useSensors();
  const {
    activeSheet,
    openSheet,
    closeSheet,
    upsertHit,
    removeHit,
    analysisStyle,
    dubSynthEnabled,
    dubSynthVolume,
  } = useStudioChrome();
  const settingsOpen = activeSheet === 'nadi-settings';
  const {
    subscribeHrPackets,
    subscribeBreathFrames,
    getHeartPhaseSec,
    saveBreathProfile,
    clearBreathProfile,
    setAcceptExhaleHum,
  } = sensors;
  const [prefs, setPrefs] = useState<NadiPrefs>(restorePrefs);
  const [running, setRunning] = useState(false);
  const [stepRun, setStepRun] = useState<StepRunState>(() => ({
    round: 1,
    stepIndex: 0,
    stepElapsedSec: 0,
    stepDurationSec: restorePrefs().countSec,
    totalElapsedSec: 0,
  }));
  const [immersed, setImmersed] = useState(false);
  const [sessionTrace, setSessionTrace] = useState<CardHit | null>(null);
  const [nadiHits, setNadiHits] = useState<CardHit[]>([]);
  const [reflectingId, setReflectingId] = useState<string | null>(null);
  const [reflectErrors, setReflectErrors] = useState<Record<string, string>>({});
  const [completedSummary, setCompletedSummary] = useState<CompletedSummary | null>(null);
  const [sessionTargetRounds, setSessionTargetRounds] = useState<number | null>(() => {
    const initial = restorePrefs();
    return initial.targetMode === 'open'
      ? null
      : initial.targetMode === 'manual'
        ? initial.manualRounds
        : initial.progression.targetRounds;
  });
  const [heartPaceNote, setHeartPaceNote] = useState<string | null>(null);
  const [pocketOpen, setPocketOpen] = useState(false);
  const [routeNote, setRouteNote] = useState<string | null>(null);
  const [outbound, setOutbound] = useState<WalkRoutePoint[]>([]);
  const [returning, setReturning] = useState<WalkRoutePoint[]>([]);
  const [startPoint, setStartPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [currentPoint, setCurrentPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [turnaroundPoint, setTurnaroundPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [headingDeg, setHeadingDeg] = useState<number | null>(null);
  const [distanceMeters, setDistanceMeters] = useState(0);
  const [returnMode, setReturnMode] = useState(false);
  const [nadiCalibNote, setNadiCalibNote] = useState<string | null>(null);
  const [nadiCalibSaved, setNadiCalibSaved] = useState(false);

  const lockRef = useRef<WakeLock | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ujjayiEngineRef = useRef<UjjayiEngine | null>(null);
  const liveBpmRef = useRef<number | null>(null);
  liveBpmRef.current = sensors.hrStatus === 'connected' ? sensors.liveBpm : null;
  const breathGateUntilRef = useRef(0);
  const prefsRef = useRef<NadiPrefs>(prefs);
  prefsRef.current = prefs;
  const sessionTargetRef = useRef<number | null>(sessionTargetRounds);
  sessionTargetRef.current = sessionTargetRounds;
  const nadiHitsRef = useRef<CardHit[]>(nadiHits);
  nadiHitsRef.current = nadiHits;
  const lastStepKeyRef = useRef<string>('');
  const stepRunRef = useRef<StepRunState>(stepRun);
  stepRunRef.current = stepRun;
  const runningRef = useRef(running);
  runningRef.current = running;
  const sessionStartedAtRef = useRef<number>(0);
  const sessionHrRef = useRef<HeartRateSample[]>([]);
  const sessionBreathRef = useRef<BreathEvent[]>([]);
  const nostrilStatsRef = useRef({
    leftSnrSum: 0,
    leftCount: 0,
    rightSnrSum: 0,
    rightCount: 0,
  });
  const micSourceRef = useRef(sensors.micSource);
  micSourceRef.current = sensors.micSource;
  const micActiveRef = useRef(sensors.micActive);
  micActiveRef.current = sensors.micActive;
  const breathLiveStateRef = useRef(sensors.breathLiveState);
  breathLiveStateRef.current = sensors.breathLiveState;
  const breathLevelDbRef = useRef<number | undefined>(undefined);
  const breathSnrDbRef = useRef<number | undefined>(undefined);
  const breathNonBreathRef = useRef(false);
  const songArcRef = useRef<SongArcState>(createSongArcState());
  const [songArc, setSongArc] = useState<SongArcState>(createSongArcState);
  const sessionSoundscapeRef = useRef<SoundscapeId>('lush-chops');
  const [sessionSoundscape, setSessionSoundscape] = useState<SoundscapeId>('lush-chops');
  const pendingSoundscapeRef = useRef<SoundscapeId | null>(null);
  const cycleHeardRef = useRef(false);
  const cycleClearRef = useRef(false);
  const humAmplitudeRef = useRef(0);
  const humHzRef = useRef<number | null>(null);
  const lastArcRoundRef = useRef(1);
  const verdictRef = useRef(createPhaseVerdictState());
  const [phaseVerdict, setPhaseVerdict] = useState<SparkleSync>('neutral');
  const kumbhakaRef = useRef(createKumbhakaRadianceState());
  const [kumbhakaRadiance, setKumbhakaRadiance] = useState(0);
  const [kumbhakaCount, setKumbhakaCount] = useState(0);
  const usedLiveHeartPaceRef = useRef(false);
  const breathProfileRef = useRef(sensors.breathProfile);
  breathProfileRef.current = sensors.breathProfile;

  const effectiveTargetRounds: number | null =
    prefs.targetMode === 'open'
      ? null
      : prefs.targetMode === 'manual'
        ? prefs.manualRounds
        : prefs.progression.targetRounds;

  // Passive breath profile calibration state (collected during Nadi Shodhana)
  const calibAccumRef = useRef<ActiveCalibAccum | null>(null);
  const nadiSamplesRef = useRef<CalibrationSample[]>([]);
  const prevProfileRef = useRef<PersonalBreathProfile | null>(null);
  const hasSavedPrevRef = useRef(false);

  const styleMeta = useMemo(() => pranayamaMeta(prefs.pranayama), [prefs.pranayama]);
  const steps = useMemo(
    () => buildPranayamaSteps(prefs.pranayama, { countSec: prefs.countSec, holdSec: prefs.holdSec }),
    [prefs.pranayama, prefs.countSec, prefs.holdSec],
  );
  const stepsRef = useRef<NadiStep[]>(steps);
  stepsRef.current = steps;

  const latchStepDuration = useCallback(
    (step: NadiStep): number => {
      const p = prefsRef.current;
      if (p.pranayama === 'ujjayi' && p.outdoorWalk) {
        const paced = walkPhaseSec(
          p.walkBeatsPerBreath,
          liveBpmRef.current,
          (p.walkBeatsPerBreath / 2) * (60 / 72),
        );
        if (paced.live) usedLiveHeartPaceRef.current = true;
        setHeartPaceNote(
          paced.live
            ? `${paced.phaseSec.toFixed(1)}s · ${walkBeatRatioLabel(p.walkBeatsPerBreath)}`
            : `${paced.phaseSec.toFixed(1)}s · waiting for heart rate`,
        );
        if (step.phase === 'hold') {
          const scaled = step.durationSec * (paced.phaseSec / Math.max(1, p.walkBeatsPerBreath / 2));
          return Math.round(Math.max(1.2, Math.min(16, scaled)) * 100) / 100;
        }
        return paced.phaseSec;
      }
      if (p.paceMode !== 'heart') {
        setHeartPaceNote(null);
        return step.durationSec;
      }
      const est = getHeartPhaseSec(p.countSec, p.countSec);
      if (est.live) usedLiveHeartPaceRef.current = true;
      setHeartPaceNote(
        est.live ? `${est.phaseSec.toFixed(1)}s · ${p.countSec}♥` : `${p.countSec}s · fallback`,
      );
      if (step.durationSec === p.countSec) return est.phaseSec;
      const scaled = step.durationSec * (est.phaseSec / p.countSec);
      return Math.round(Math.max(1.2, Math.min(16.0, scaled)) * 100) / 100;
    },
    [getHeartPhaseSec],
  );

  const flushCalibSample = useCallback(() => {
    const acc = calibAccumRef.current;
    calibAccumRef.current = null;
    if (breathProfileRef.current?.source === 'manual') return;
    if (!acc || acc.activeSec < 0.35 || acc.peakSnrDb < 5.5) return;

    const sample: CalibrationSample = {
      phase: acc.phase,
      durationSec: Math.round(acc.activeSec * 100) / 100,
      snrDb: Math.round(acc.peakSnrDb * 10) / 10,
      ...(acc.centroidWeight > 0
        ? { centroidHz: Math.round(acc.centroidWeightedSum / acc.centroidWeight) }
        : {}),
      ...(acc.highLowWeight > 0
        ? { highLowRatioDb: Math.round((acc.highLowWeightedSum / acc.highLowWeight) * 10) / 10 }
        : {}),
      ...(acc.bandWeight > 0
        ? { bandProfileDb: acc.bandWeightedSums.map((s) => Math.round((s / acc.bandWeight) * 10) / 10) }
        : {}),
    };

    const updated = [...nadiSamplesRef.current, sample].slice(-16);
    nadiSamplesRef.current = updated;
    const profile = buildProfileFromLabeledSamples(updated);
    if (profile) {
      if (!hasSavedPrevRef.current) {
        prevProfileRef.current = breathProfileRef.current;
        hasSavedPrevRef.current = true;
      }
      saveBreathProfile(profile);
      const inCount = updated.filter((s) => s.phase === 'inhale').length;
      const outCount = updated.filter((s) => s.phase === 'exhale').length;
      setNadiCalibSaved(true);
      setNadiCalibNote(`Breath profile tuned from Nadi Shodhana · ${inCount} in · ${outCount} out`);
    }
  }, [saveBreathProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // storage optional
    }
  }, [prefs]);

  useEffect(() => {
    let alive = true;
    void getHitsByPoseId('nadi-shodhana')
      .then((hits) => {
        if (!alive || hits.length === 0) return;
        const sorted = [...hits].sort(
          (a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt,
        );
        setNadiHits(sorted);
        nadiHitsRef.current = sorted;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const playClosingChime = useCallback(() => {
    if (prefsRef.current.audioMode === 'silent') return;
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return;
    if (!audioCtxRef.current) audioCtxRef.current = new Ctor();
    const ctx = audioCtxRef.current;
    void ctx.resume?.().catch(() => {});
    const now = ctx.currentTime;

    for (const [freq, peak] of [
      [396, 0.11],
      [528, 0.08],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(0, now);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gain);
        gain.connect(ctx.destination);
      }
      osc.start(now);
      osc.stop(now + 2.9);
    }
  }, []);

  const playTransitionCue = useCallback(
    (phase: NadiPhase, nostril: NadiNostril, durationSec: number) => {
      const mode = prefsRef.current.audioMode;
      if (mode === 'silent') return;
      if (prefsRef.current.pranayama === 'ujjayi') {
        if (!prefsRef.current.breathToneOn || phase === 'hold') return;
        if (!ujjayiEngineRef.current) {
          ujjayiEngineRef.current = createUjjayiEngine({
            onStarTrigger: (key) => {
              starTriggerMapRef.current.set(key, performance.now());
            },
            onDrumTransient: (gateMs) => {
              breathGateUntilRef.current = Math.max(breathGateUntilRef.current, Date.now() + gateMs);
            },
          });
        }
        ujjayiEngineRef.current.playBreathTone(phase === 'exhale' ? 'exhale' : 'inhale', durationSec);
        return;
      }
      const Ctor =
        typeof window !== 'undefined'
          ? (window.AudioContext ??
            (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
          : undefined;
      if (!Ctor) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctor();
      const ctx = audioCtxRef.current;
      void ctx.resume?.().catch(() => {});

      const now = ctx.currentTime;
      const panVal = nostril === 'left' ? -0.65 : nostril === 'right' ? 0.65 : 0;
      const freq = nostril === 'left' ? 396 : nostril === 'right' ? 432 : 528;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.14, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(panVal, now);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gain);
        gain.connect(ctx.destination);
      }
      osc.start(now);
      osc.stop(now + 2.5);

      if (mode === 'swell' && phase !== 'hold') {
        const swell = ctx.createOscillator();
        const sg = ctx.createGain();
        swell.type = 'sine';
        swell.frequency.setValueAtTime(phase === 'inhale' ? 174 : 146, now);
        sg.gain.setValueAtTime(0.0001, now);
        sg.gain.exponentialRampToValueAtTime(0.045, now + durationSec * 0.45);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.5, durationSec - 0.1));
        if (typeof ctx.createStereoPanner === 'function') {
          const sp = ctx.createStereoPanner();
          sp.pan.setValueAtTime(panVal * 0.8, now);
          swell.connect(sg);
          sg.connect(sp);
          sp.connect(ctx.destination);
        } else {
          swell.connect(sg);
          sg.connect(ctx.destination);
        }
        swell.start(now);
        swell.stop(now + durationSec + 0.1);
      }
    },
    [],
  );

  // Wake Lock & local audio cleanup (shared sensors stay alive across pages!)
  useEffect(() => {
    const lock = createWakeLock();
    lockRef.current = lock;
    if (typeof document !== 'undefined') document.body.dataset.nadi = 'true';
    return () => {
      lock.dispose();
      if (typeof document !== 'undefined') {
        delete document.body.dataset.nadi;
        document.body.dataset.trataka = '';
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  // Subscribe to shared HR packets & breath frames for session trace + passive calibration
  useEffect(() => {
    const unsubHr = subscribeHrPackets((pkt) => {
      if (!runningRef.current) return;
      const tSec = Math.max(0, Math.round(stepRunRef.current.totalElapsedSec * 10) / 10);
      sessionHrRef.current.push({
        tSec,
        bpm: pkt.bpm,
        ...(pkt.rrMs.length > 0 ? { rrMs: pkt.rrMs } : {}),
      });
    });

    const unsubBreath = subscribeBreathFrames((frame) => {
      breathLevelDbRef.current = frame.levelDb;
      breathSnrDbRef.current = frame.snrDb;
      const timbreSim =
        breathProfileRef.current && frame.bandProfileDb
          ? breathTimbreSimilarity(frame.bandProfileDb, breathProfileRef.current)
          : null;
      const timbreMismatch = timbreSim !== null && timbreSim < TIMBRE_NONBREATH_THRESHOLD;
      const neuralNonBreath =
        frame.neuralVerdict?.label === 'non-breath' &&
        frame.neuralVerdict.confidence >= NEURAL_NONBREATH_CONFIDENCE;
      const plannedPhase = stepsRef.current[stepRunRef.current.stepIndex]?.phase;
      const humNow = detectExhaleHum({
        phase: plannedPhase === 'exhale' ? 'exhale' : 'inhale',
        centroidHz: frame.centroidHz,
        harmonicity: frame.harmonicity,
        snrDb: frame.snrDb,
        neuralTopLabel: frame.neuralVerdict?.topLabel,
      });
      const humMode =
        prefsRef.current.pranayama === 'ujjayi' && soundscapeUsesHum(sessionSoundscapeRef.current);
      breathNonBreathRef.current = Boolean(
        (frame.nonBreathRejected || timbreMismatch || neuralNonBreath) && !(humMode && humNow.humming),
      );
      if (humMode && humNow.humming) {
        humAmplitudeRef.current = humNow.amplitude;
        if (typeof frame.centroidHz === 'number' && Number.isFinite(frame.centroidHz)) {
          humHzRef.current = frame.centroidHz;
        }
      } else if (frame.liveState === 'quiet') {
        humAmplitudeRef.current *= 0.82;
      }
      if (!runningRef.current) return;
      if (
        prefsRef.current.pranayama === 'ujjayi' &&
        !frame.calibrating &&
        !breathNonBreathRef.current &&
        (frame.liveState === 'inhaling' || frame.liveState === 'exhaling')
      ) {
        cycleHeardRef.current = true;
        if (frame.confidence === 'clear') cycleClearRef.current = true;
      }
      if (Date.now() < breathGateUntilRef.current) return;
      const sr = stepRunRef.current;
      const curStep = stepsRef.current[sr.stepIndex];

      // Track left vs. right nostril acoustic balance only during alternate-nostril Nadi Shodhana
      if (
        prefsRef.current.pranayama === 'nadi' &&
        curStep &&
        (curStep.phase === 'inhale' || curStep.phase === 'exhale') &&
        sr.stepElapsedSec >= 0.5 &&
        !frame.calibrating &&
        (frame.liveState === 'inhaling' || frame.liveState === 'exhaling')
      ) {
        if (curStep.nostril === 'left') {
          nostrilStatsRef.current.leftSnrSum += frame.snrDb;
          nostrilStatsRef.current.leftCount += 1;
        } else if (curStep.nostril === 'right') {
          nostrilStatsRef.current.rightSnrSum += frame.snrDb;
          nostrilStatsRef.current.rightCount += 1;
        }
      }

      // Passively collect labeled inhale/exhale acoustic samples during Nadi Shodhana
      // (never overwrites a user's manual Learn my breath profile; skips initial transition grace)
      if (
        breathProfileRef.current?.source !== 'manual' &&
        curStep &&
        (curStep.phase === 'inhale' || curStep.phase === 'exhale') &&
        sr.stepElapsedSec >= 0.65 &&
        !frame.calibrating &&
        frame.snrDb >= 4.0
      ) {
        const nowSec = sr.totalElapsedSec;
        let acc = calibAccumRef.current;
        if (!acc || acc.phase !== curStep.phase) {
          acc = {
            phase: curStep.phase,
            activeSec: 0,
            lastFrameSec: nowSec,
            peakSnrDb: frame.snrDb,
            centroidWeightedSum: 0,
            centroidWeight: 0,
            highLowWeightedSum: 0,
            highLowWeight: 0,
            bandWeightedSums: new Array<number>(BREATH_BAND_COUNT).fill(0),
            bandWeight: 0,
          };
          calibAccumRef.current = acc;
        } else {
          const frameDt =
            acc.lastFrameSec !== null ? Math.max(0, Math.min(0.25, nowSec - acc.lastFrameSec)) : 0;
          acc.activeSec += frameDt;
          acc.lastFrameSec = nowSec;
          if (frame.snrDb > acc.peakSnrDb) acc.peakSnrDb = frame.snrDb;
        }
        const weight = Math.max(0.5, frame.snrDb);
        if (frame.centroidHz !== undefined && Number.isFinite(frame.centroidHz)) {
          acc.centroidWeightedSum += frame.centroidHz * weight;
          acc.centroidWeight += weight;
        }
        if (frame.highLowRatioDb !== undefined && Number.isFinite(frame.highLowRatioDb)) {
          acc.highLowWeightedSum += frame.highLowRatioDb * weight;
          acc.highLowWeight += weight;
        }
        if (
          Array.isArray(frame.bandProfileDb) &&
          frame.bandProfileDb.length === BREATH_BAND_COUNT &&
          frame.bandProfileDb.every((n) => typeof n === 'number' && Number.isFinite(n))
        ) {
          for (let i = 0; i < BREATH_BAND_COUNT; i++) {
            acc.bandWeightedSums[i] += frame.bandProfileDb[i] * weight;
          }
          acc.bandWeight += weight;
        }
      }

      if (!frame.triggered) return;
      const ev = frame.triggered;
      sessionBreathRef.current.push({
        tSec: Math.max(0, Math.round(sr.totalElapsedSec * 100) / 100),
        segmentIndex: 0,
        kind: ev.phase === 'pulse' ? 'pulse' : 'cycle',
        phase: ev.phase,
        durationSec: ev.durationSec,
        centroidHz: ev.centroidHz,
        confidence: ev.confidence,
        snrDb: ev.snrDb,
      });
    });

    return () => {
      unsubHr();
      unsubBreath();
    };
  }, [subscribeHrPackets, subscribeBreathFrames]);

  useEffect(() => {
    if (running) lockRef.current?.acquire();
    else lockRef.current?.release();
  }, [running]);

  // Trataka fade-chrome mode: dim UI chrome after stillness while running
  useEffect(() => {
    if (!running || settingsOpen) {
      setImmersed(false);
      if (typeof document !== 'undefined') document.body.dataset.trataka = '';
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      setImmersed(false);
      if (typeof document !== 'undefined') document.body.dataset.trataka = '';
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        setImmersed(true);
        if (typeof document !== 'undefined') document.body.dataset.trataka = 'true';
      }, IMMERSE_DELAY_MS);
    };

    arm();
    window.addEventListener('pointermove', arm, { passive: true });
    window.addEventListener('pointerdown', arm, { passive: true });
    window.addEventListener('keydown', arm);
    window.addEventListener('touchstart', arm, { passive: true });

    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener('pointermove', arm);
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('keydown', arm);
      window.removeEventListener('touchstart', arm);
      if (typeof document !== 'undefined') document.body.dataset.trataka = '';
    };
  }, [running, settingsOpen]);

  const finishSessionRef = useRef<(opts: { completedRounds: number; naturalFinish: boolean }) => void>(() => {});

  // Continuous step-by-step pacing timer (latches duration at each step boundary for heart-paced mode)
  useEffect(() => {
    if (!running) return;
    let lastNow = performance.now() / 1000;
    let raf = 0;

    const tick = () => {
      const now = performance.now() / 1000;
      const dt = Math.max(0, Math.min(0.25, now - lastNow));
      lastNow = now;

      const list = stepsRef.current;
      let sr = stepRunRef.current;
      let round = sr.round;
      let stepIndex = sr.stepIndex;
      let stepElapsedSec = sr.stepElapsedSec + dt;
      let stepDurationSec = sr.stepDurationSec;
      const totalElapsedSec = sr.totalElapsedSec + dt;

      if (stepElapsedSec >= stepDurationSec) {
        flushCalibSample();
        const finishedLastStepOfRound = stepIndex + 1 >= list.length;
        const target = sessionTargetRef.current;
        if (finishedLastStepOfRound && target !== null && round >= target) {
          stepRunRef.current = {
            round,
            stepIndex,
            stepElapsedSec: stepDurationSec,
            stepDurationSec,
            totalElapsedSec,
          };
          setStepRun(stepRunRef.current);
          finishSessionRef.current({ completedRounds: target, naturalFinish: true });
          return;
        }
        stepElapsedSec -= stepDurationSec;
        stepIndex += 1;
        if (stepIndex >= list.length) {
          stepIndex = 0;
          round += 1;
        }
        const nextStep = list[stepIndex];
        stepDurationSec = latchStepDuration(nextStep);
        if (stepElapsedSec >= stepDurationSec) stepElapsedSec = 0;
      }

      sr = { round, stepIndex, stepElapsedSec, stepDurationSec, totalElapsedSec };
      stepRunRef.current = sr;
      setStepRun(sr);

      const curStep = list[stepIndex];
      const stepKey = `${round}-${stepIndex}`;
      if (curStep) {
        const nextKumbhaka = stepKumbhakaRadiance(kumbhakaRef.current, {
          active: micActiveRef.current,
          phaseKey: stepKey,
          plannedPhase: curStep.phase,
          stepElapsedSec,
          stepDurationSec,
          dt,
          liveState: breathLiveStateRef.current,
          levelDb: breathLevelDbRef.current,
          snrDb: breathSnrDbRef.current,
          nonBreathAudio: breathNonBreathRef.current,
        });
        kumbhakaRef.current = nextKumbhaka;
        setKumbhakaRadiance((prev) =>
          Math.abs(nextKumbhaka.radiance - prev) > 0.005 ? nextKumbhaka.radiance : prev,
        );
        setKumbhakaCount((prev) =>
          prev === nextKumbhaka.stillHoldsCompleted ? prev : nextKumbhaka.stillHoldsCompleted,
        );

        const nextVerdict = stepPhaseVerdict(verdictRef.current, {
          active: micActiveRef.current,
          phaseKey: stepKey,
          plannedPhase: curStep.phase,
          stepElapsedSec,
          stepDurationSec,
          dt,
          liveState: breathLiveStateRef.current,
          levelDb: breathLevelDbRef.current,
          snrDb: breathSnrDbRef.current,
          recentBreathLevelDb: nextKumbhaka.recentBreathLevelDb,
          recentBreathSnrDb: nextKumbhaka.recentBreathSnrDb,
          nonBreathAudio: breathNonBreathRef.current,
        });
        verdictRef.current = nextVerdict;
        setPhaseVerdict((prev) => (prev === nextVerdict.verdict ? prev : nextVerdict.verdict));
      }
      if (curStep && stepKey !== lastStepKeyRef.current) {
        lastStepKeyRef.current = stepKey;
        playTransitionCue(curStep.phase, curStep.nostril, stepDurationSec);
        if (prefsRef.current.haptics) {
          vibratePattern(nadiHapticPattern(curStep.phase, curStep.nostril));
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      verdictRef.current = createPhaseVerdictState();
      setPhaseVerdict('neutral');
    };
  }, [running, playTransitionCue, latchStepDuration, flushCalibSample]);

  const buildSessionTrace = useCallback(
    (durationSec: number, completedRounds: number, targetRounds: number | null) => {
      const hrSamples = sessionHrRef.current;
      const breathEvents = sessionBreathRef.current;
      const hasTelemetry = hrSamples.length > 0 || breathEvents.length > 0;
      if (durationSec < 10 && completedRounds === 0 && !hasTelemetry) return null;

      const activeSteps = stepsRef.current;
      const meta = pranayamaMeta(prefsRef.current.pranayama);
      const cycleLen = activeSteps.reduce((sum, s) => sum + s.durationSec, 0);
      const walking = prefsRef.current.pranayama === 'ujjayi' && prefsRef.current.outdoorWalk;
      const roundLabel = walking
        ? `Ujjayi · Walking · ${completedRounds} round${completedRounds === 1 ? '' : 's'}`
        : `${meta.name} · ${completedRounds} round${completedRounds === 1 ? '' : 's'}`;
      const variablePace = usedLiveHeartPaceRef.current;
      const inhaleStep = activeSteps.find((s) => s.phase === 'inhale');
      const holdStep = activeSteps.find((s) => s.phase === 'hold');
      const exhaleStep = activeSteps.find((s) => s.phase === 'exhale');
      const segments = [
        {
          index: 0,
          label: roundLabel,
          kind: 'set',
          startSec: 0,
          endSec: Math.max(1, Math.round(durationSec)),
          recommendedBreaths: Math.max(
            1,
            completedRounds > 0
              ? completedRounds * meta.breathsPerRound
              : Math.round((durationSec / cycleLen) * meta.breathsPerRound),
          ),
          breathSec: cycleLen / meta.breathsPerRound,
          isPulse: false,
          variablePace,
          ...(!variablePace
            ? {
                inhaleSec: inhaleStep?.durationSec ?? prefsRef.current.countSec,
                holdSec: holdStep?.durationSec ?? 0,
                exhaleSec: exhaleStep?.durationSec ?? prefsRef.current.countSec,
              }
            : {}),
        },
      ];
      const completedAt = Date.now();
      const hrSummary = hrSamples.length > 0 ? summarizeHeartRate(hrSamples, segments) : undefined;
      const breathSummary =
        micActiveRef.current || breathEvents.length > 0
          ? summarizeBreaths(breathEvents, segments, {
              micSource: micSourceRef.current,
              cueGated: false,
              ...(prefsRef.current.pranayama === 'nadi'
                ? { nostrilStats: { ...nostrilStatsRef.current } }
                : {}),
            })
          : undefined;
      const runId = `nadi-${completedAt}-${Math.random().toString(36).slice(2, 7)}`;
      const completed = targetRounds === null ? true : completedRounds >= targetRounds;

      const trace: CardHit = {
        id: runId,
        runId,
        dateKey: localDateKey(completedAt),
        startedAt: sessionStartedAtRef.current || completedAt - durationSec * 1000,
        completedAt,
        durationSec: Math.max(1, Math.round(durationSec)),
        completed,
        ...(targetRounds !== null ? { plannedDurationSec: targetRounds * cycleLen } : {}),
        poseId: 'nadi-shodhana',
        poseOrder: 0,
        sets: 1,
        pace: prefsRef.current.countSec === 4 ? 4 : 6,
        mode: 'card',
        segments,
        ...(hrSamples.length > 0 ? { hrSamples: [...hrSamples], hrSummary } : {}),
        ...(breathSummary ? { breathEvents: [...breathEvents], breathSummary } : {}),
        activity: walking ? 'walking' : 'seated',
        ...(walking
          ? {
              walkDistanceM: Math.round(distanceMetersRef.current),
              walkTurnaround: turnaroundFiredRef.current,
              walkReturned: returnedNearRef.current,
              walkTargetMin: prefsRef.current.walkDurationMin,
            }
          : {}),
        ...(prefsRef.current.pranayama === 'ujjayi'
          ? {
              soundscapeId: sessionSoundscapeRef.current,
              peakStage: songArcRef.current.peakStage,
            }
          : {}),
      };
      return trace;
    },
    [],
  );

  const resetWalkTrackRef = useRef<() => void>(() => {});

  const resetSession = useCallback((overridePrefs?: NadiPrefs) => {
    setRunning(false);
    calibAccumRef.current = null;
    nadiSamplesRef.current = [];
    hasSavedPrevRef.current = false;
    lastStepKeyRef.current = '';
    sessionHrRef.current = [];
    sessionBreathRef.current = [];
    nostrilStatsRef.current = { leftSnrSum: 0, leftCount: 0, rightSnrSum: 0, rightCount: 0 };
    verdictRef.current = createPhaseVerdictState();
    setPhaseVerdict('neutral');
    kumbhakaRef.current = createKumbhakaRadianceState();
    setKumbhakaRadiance(0);
    setKumbhakaCount(0);
    usedLiveHeartPaceRef.current = false;
    setSessionTrace(null);
    setCompletedSummary(null);
    songArcRef.current = createSongArcState();
    setSongArc(songArcRef.current);
    pendingSoundscapeRef.current = null;
    cycleHeardRef.current = false;
    cycleClearRef.current = false;
    lastArcRoundRef.current = 1;
    humAmplitudeRef.current = 0;
    humHzRef.current = null;
    setHeartPaceNote(null);
    const p = overridePrefs ?? prefsRef.current;
    if (overridePrefs) {
      prefsRef.current = overridePrefs;
      setPrefs(overridePrefs);
    }
    const nextSteps = buildPranayamaSteps(p.pranayama, { countSec: p.countSec, holdSec: p.holdSec });
    stepsRef.current = nextSteps;
    const nextTarget =
      p.targetMode === 'open'
        ? null
        : p.targetMode === 'manual'
          ? p.manualRounds
          : p.progression.targetRounds;
    sessionTargetRef.current = nextTarget;
    setSessionTargetRounds(nextTarget);
    const fresh: StepRunState = {
      round: 1,
      stepIndex: 0,
      stepElapsedSec: 0,
      stepDurationSec: nextSteps[0]?.durationSec ?? p.countSec,
      totalElapsedSec: 0,
    };
    stepRunRef.current = fresh;
    setStepRun(fresh);
    resetWalkTrackRef.current();
  }, []);

  const watchIdRef = useRef<number | null>(null);
  const lastFixRef = useRef<GpsFix | null>(null);
  const startRef = useRef<{ lat: number; lng: number } | null>(null);
  const outboundRef = useRef<WalkRoutePoint[]>([]);
  const returnRef = useRef<WalkRoutePoint[]>([]);
  const turnaroundFiredRef = useRef(false);
  const returnedNearRef = useRef(false);
  const lastOffPathAtRef = useRef<number | null>(null);
  const distanceMetersRef = useRef(0);
  const returnModeRef = useRef(false);

  const stopGps = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const resetWalkTrack = useCallback(() => {
    stopGps();
    lastFixRef.current = null;
    startRef.current = null;
    outboundRef.current = [];
    returnRef.current = [];
    turnaroundFiredRef.current = false;
    returnedNearRef.current = false;
    lastOffPathAtRef.current = null;
    distanceMetersRef.current = 0;
    returnModeRef.current = false;
    setOutbound([]);
    setReturning([]);
    setStartPoint(null);
    setCurrentPoint(null);
    setTurnaroundPoint(null);
    setHeadingDeg(null);
    setDistanceMeters(0);
    setReturnMode(false);
    setRouteNote(null);
    setPocketOpen(false);
  }, [stopGps]);
  resetWalkTrackRef.current = resetWalkTrack;

  const onGpsFix = useCallback((fix: GpsFix) => {
    if (!runningRef.current) return;
    if (!acceptGpsFix(lastFixRef.current, fix)) return;
    lastFixRef.current = fix;
    if (!startRef.current) {
      startRef.current = { lat: fix.lat, lng: fix.lng };
      setStartPoint(startRef.current);
    }
    const point: WalkRoutePoint = {
      lat: fix.lat,
      lng: fix.lng,
      ts: fix.ts,
      hr: liveBpmRef.current,
    };
    if (returnModeRef.current) {
      returnRef.current = [...returnRef.current, point];
      setReturning(returnRef.current);
    } else {
      outboundRef.current = [...outboundRef.current, point];
      setOutbound(outboundRef.current);
    }
    setCurrentPoint({ lat: fix.lat, lng: fix.lng });
    const path = [...outboundRef.current, ...returnRef.current];
    const meters = cumulativeDistanceMeters(path);
    distanceMetersRef.current = meters;
    setDistanceMeters(meters);
    const start = startRef.current;
    if (returnModeRef.current && start) {
      const waypoint = nextReturnWaypoint(outboundRef.current, fix, start);
      setHeadingDeg(fix.heading ?? bearingDeg(fix, waypoint));
      if (haversineMeters(fix, start) <= GPS_RETURN_NEAR_M) returnedNearRef.current = true;
      const off = distanceToTrackMeters(outboundRef.current, fix);
      const now = Date.now();
      if (
        off !== null &&
        off > GPS_OFF_PATH_M &&
        (lastOffPathAtRef.current === null || now - lastOffPathAtRef.current >= GPS_OFF_PATH_COOLDOWN_MS)
      ) {
        lastOffPathAtRef.current = now;
        setRouteNote('You are off the outbound path. Ease back toward the recorded route.');
        const Ctor =
          typeof window !== 'undefined'
            ? (window.AudioContext ??
              (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
            : undefined;
        if (!audioCtxRef.current && Ctor) audioCtxRef.current = new Ctor();
        void playWalkOffPathCue(audioCtxRef.current).then((gate) => {
          if (gate > 0) breathGateUntilRef.current = Date.now() + gate;
        });
      }
    } else if (outboundRef.current.length >= 2) {
      const prev = outboundRef.current[outboundRef.current.length - 2];
      setHeadingDeg(fix.heading ?? bearingDeg(prev, fix));
    }
  }, []);

  const startGps = useCallback(() => {
    if (!(prefsRef.current.pranayama === 'ujjayi' && prefsRef.current.outdoorWalk)) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setRouteNote('GPS is unavailable on this browser. The walk can continue without the route.');
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        onGpsFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          ts: pos.timestamp,
          heading: pos.coords.heading,
        });
      },
      () => {
        setRouteNote('GPS permission was declined. The walk continues without the route.');
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    );
  }, [onGpsFix]);

  const finishSession = useCallback(
    (opts: { completedRounds: number; naturalFinish: boolean }) => {
      flushCalibSample();
      stopGps();
      setPocketOpen(false);
      setRunning(false);
      const elapsed = stepRunRef.current.totalElapsedSec;
      if (!opts.naturalFinish && opts.completedRounds === 0 && elapsed < 10) {
        resetSession();
        return;
      }

      const target = sessionTargetRef.current;
      const trace = buildSessionTrace(elapsed, opts.completedRounds, target);
      if (trace) {
        void recordCardHit(trace).catch(() => {});
        setSessionTrace(trace);
        upsertHit(trace);
        setNadiHits((prev) => {
          const next = [...prev, trace];
          nadiHitsRef.current = next;
          return next;
        });
      }

      const outcome = recordNadiOutcome(
        prefsRef.current.progression,
        opts.completedRounds,
        target,
      );
      const nextPrefs: NadiPrefs = {
        ...prefsRef.current,
        progression: outcome.next,
      };
      prefsRef.current = nextPrefs;
      setPrefs(nextPrefs);
      const nextEffectiveTarget =
        nextPrefs.targetMode === 'open'
          ? null
          : nextPrefs.targetMode === 'manual'
            ? nextPrefs.manualRounds
            : outcome.next.targetRounds;
      sessionTargetRef.current = nextEffectiveTarget;
      setSessionTargetRounds(nextEffectiveTarget);
      setCompletedSummary({
        completedRounds: opts.completedRounds,
        targetRounds: target,
        completedTarget: outcome.completedTarget,
        nextTargetRounds: outcome.next.targetRounds,
        steppedUp: outcome.steppedUp,
        steppedDown: outcome.steppedDown,
      });
      if (opts.naturalFinish) {
        playClosingChime();
        if (prefsRef.current.haptics) {
          vibratePattern(NADI_CLOSING_HAPTIC);
        }
      }
    },
    [buildSessionTrace, flushCalibSample, playClosingChime, resetSession, stopGps, upsertHit],
  );
  finishSessionRef.current = finishSession;

  const checkOut = useCallback(() => {
    const sr = stepRunRef.current;
    const progress = sr.stepDurationSec > 0 ? sr.stepElapsedSec / sr.stepDurationSec : 0;
    const doneRounds = completedNadiRoundsAt({
      round: sr.round,
      stepIndex: sr.stepIndex,
      stepCount: stepsRef.current.length,
      stepProgress: progress,
    });
    finishSession({ completedRounds: doneRounds, naturalFinish: false });
  }, [finishSession]);

  const keepGoing = useCallback(() => {
    const curTarget = sessionTargetRef.current ?? stepRunRef.current.round;
    const nextTarget = curTarget + 2;
    sessionTargetRef.current = nextTarget;
    setSessionTargetRounds(nextTarget);
    setCompletedSummary(null);
    setSessionTrace(null);
    const first = stepsRef.current[0];
    const d = first ? latchStepDuration(first) : prefsRef.current.countSec;
    const nextRound = Math.max(stepRunRef.current.round + 1, curTarget + 1);
    const continued: StepRunState = {
      round: nextRound,
      stepIndex: 0,
      stepElapsedSec: 0,
      stepDurationSec: d,
      totalElapsedSec: stepRunRef.current.totalElapsedSec,
    };
    stepRunRef.current = continued;
    setStepRun(continued);
    lastStepKeyRef.current = '';
    closeSheet();
    setRunning(true);
  }, [latchStepDuration, closeSheet]);

  const toggleRun = useCallback(() => {
    if (runningRef.current) {
      flushCalibSample();
      stopGps();
      setPocketOpen(false);
      setRunning(false);
    } else {
      if (stepRunRef.current.totalElapsedSec === 0 || completedSummary !== null) {
        const p = prefsRef.current;
        const walking = p.pranayama === 'ujjayi' && p.outdoorWalk;
        const target = walking
          ? null
          : p.targetMode === 'open'
            ? null
            : p.targetMode === 'manual'
              ? p.manualRounds
              : p.progression.targetRounds;
        sessionTargetRef.current = target;
        setSessionTargetRounds(target);
        if (walking) resetWalkTrack();
        if (p.pranayama === 'ujjayi') {
          const resolved = resolveSessionSoundscape(p.soundscapePref, p.lastAutoSoundscape);
          sessionSoundscapeRef.current = resolved.id;
          setSessionSoundscape(resolved.id);
          pendingSoundscapeRef.current = null;
          if (p.soundscapePref === 'auto') {
            const nextPrefs = { ...p, lastAutoSoundscape: resolved.nextAuto };
            prefsRef.current = nextPrefs;
            setPrefs(nextPrefs);
          }
          songArcRef.current = createSongArcState();
          setSongArc(songArcRef.current);
          cycleHeardRef.current = false;
          cycleClearRef.current = false;
          lastArcRoundRef.current = 1;
          humAmplitudeRef.current = 0;
          humHzRef.current = null;
        }
        sessionStartedAtRef.current = Date.now();
        sessionHrRef.current = [];
        sessionBreathRef.current = [];
        nostrilStatsRef.current = { leftSnrSum: 0, leftCount: 0, rightSnrSum: 0, rightCount: 0 };
        nadiSamplesRef.current = [];
        hasSavedPrevRef.current = false;
        setNadiCalibNote(null);
        setNadiCalibSaved(false);
        setCompletedSummary(null);
        kumbhakaRef.current = createKumbhakaRadianceState();
        setKumbhakaRadiance(0);
        usedLiveHeartPaceRef.current = false;
        const first = stepsRef.current[0];
        if (first) {
          const d = latchStepDuration(first);
          const initial: StepRunState = {
            round: 1,
            stepIndex: 0,
            stepElapsedSec: 0,
            stepDurationSec: d,
            totalElapsedSec: 0,
          };
          stepRunRef.current = initial;
          setStepRun(initial);
          lastStepKeyRef.current = '';
        }
      }
      setSessionTrace(null);
      closeSheet();
      setRunning(true);
      if (prefsRef.current.pranayama === 'ujjayi' && prefsRef.current.outdoorWalk) startGps();
    }
  }, [completedSummary, flushCalibSample, latchStepDuration, closeSheet, resetWalkTrack, startGps, stopGps]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'SELECT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'BUTTON' ||
          t.tagName === 'A')
      ) {
        return;
      }
      if (ev.code === 'Space' && !ev.repeat) {
        ev.preventDefault();
        toggleRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleRun]);

  const elapsedSec = stepRun.totalElapsedSec;

  useEffect(() => {
    if (!running) return;
    if (!(prefs.pranayama === 'ujjayi' && prefs.outdoorWalk)) return;
    const targetSec = prefs.walkDurationMin * 60;
    if (!shouldFireTurnaround(elapsedSec, targetSec, prefs.turnaroundRatio, turnaroundFiredRef.current)) {
      return;
    }
    turnaroundFiredRef.current = true;
    returnModeRef.current = true;
    setReturnMode(true);
    const here = lastFixRef.current;
    if (here) setTurnaroundPoint({ lat: here.lat, lng: here.lng });
    setRouteNote('Halfway — turn around and head back the way you came.');
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!audioCtxRef.current && Ctor) audioCtxRef.current = new Ctor();
    void playWalkTurnaroundCue(audioCtxRef.current).then((gate) => {
      if (gate > 0) breathGateUntilRef.current = Date.now() + gate;
    });
    navigator.vibrate?.([200, 100, 200, 100, 400]);
  }, [elapsedSec, prefs.outdoorWalk, prefs.pranayama, prefs.turnaroundRatio, prefs.walkDurationMin, running]);
  const currentStep = steps[stepRun.stepIndex] ?? steps[0];
  const phaseProgress =
    stepRun.stepDurationSec > 0
      ? Math.max(0, Math.min(1, stepRun.stepElapsedSec / stepRun.stepDurationSec))
      : 0;
  const snap = {
    round: stepRun.round,
    stepIndex: stepRun.stepIndex,
    stepCount: steps.length,
    phase: currentStep.phase,
    nostril: currentStep.nostril,
    label: currentStep.label,
    durationSec: stepRun.stepDurationSec,
    remainingSec: Math.max(0, stepRun.stepDurationSec - stepRun.stepElapsedSec),
    phaseProgress,
  };

  const liveHeartPreview =
    prefs.paceMode === 'heart' ? getHeartPhaseSec(prefs.countSec, prefs.countSec) : null;

  const breathSync: SparkleSync = running && sensors.micActive ? phaseVerdict : 'neutral';
  const isActivelyBreathing =
    sensors.breathLiveState === 'inhaling' || sensors.breathLiveState === 'exhaling';
  const sparklesSync: SparkleSync =
    breathSync === 'counter'
      ? 'counter'
      : snap.phase === 'hold'
        ? breathSync
        : isActivelyBreathing
          ? breathSync
          : 'neutral';

  useEffect(() => {
    if (!running || !sensors.micActive) {
      verdictRef.current = createPhaseVerdictState();
      setPhaseVerdict('neutral');
    }
  }, [running, sensors.micActive]);

  const warmthActive = running && sensors.micActive;
  const warmthPhaseKey = `${snap.round}-${snap.stepIndex}`;
  const warmthRef = useRef(createBreathWarmthState());
  const [breathWarmth, setBreathWarmth] = useState(0);
  useEffect(() => {
    const next = stepBreathWarmth(warmthRef.current, {
      active: warmthActive,
      phaseKey: warmthPhaseKey,
      breathSync,
    });
    warmthRef.current = next;
    setBreathWarmth((prev) => (Math.abs(next.warmth - prev) > 0.001 ? next.warmth : prev));
  }, [warmthActive, warmthPhaseKey, breathSync]);

  const dubSynthRef = useRef<DubSynth | null>(null);
  const starVoicesRef = useRef<readonly StarVoiceInput[]>([]);
  const starTriggerMapRef = useRef<Map<string, number>>(new Map());
  const handleConstellationChange = useCallback((stars: readonly StarVoiceInput[]) => {
    starVoicesRef.current = stars;
    dubSynthRef.current?.setStars(stars);
  }, []);
  const synthCycleBeats = Math.max(2, Math.min(16, Math.round(prefs.countSec)));
  const ujjayiAudio = prefs.pranayama === 'ujjayi';
  useEffect(() => {
    return () => {
      dubSynthRef.current?.dispose();
      dubSynthRef.current = null;
      ujjayiEngineRef.current?.dispose();
      ujjayiEngineRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (ujjayiAudio) {
      dubSynthRef.current?.stop();
      const pausedMid = !running && elapsedSec > 0 && completedSummary === null;
      if ((running || pausedMid) && prefs.audioMode !== 'silent') {
        if (!ujjayiEngineRef.current) {
          ujjayiEngineRef.current = createUjjayiEngine({
            onStarTrigger: (key) => {
              starTriggerMapRef.current.set(key, performance.now());
            },
            onDrumTransient: (gateMs) => {
              breathGateUntilRef.current = Math.max(breathGateUntilRef.current, Date.now() + gateMs);
            },
          });
        }
        ujjayiEngineRef.current.update({
          active: true,
          paused: pausedMid,
          liveBpm: sensors.hrStatus === 'connected' ? sensors.liveBpm : null,
          phase: snap.phase,
          phaseProgress: snap.phaseProgress,
          round: snap.round,
          breathIndex: Math.max(0, snap.round - 1),
          beatsPerBreath: prefs.outdoorWalk ? prefs.walkBeatsPerBreath : 6,
          steadyBreaths: songArc.consecutiveClear,
          stage: songArc.stage,
          breakdown: pausedMid || songArc.brokenDown,
          soundscapeId: sessionSoundscape,
          humAmplitude: humAmplitudeRef.current,
          humHz: humHzRef.current,
          stars: starVoicesRef.current,
          mixer: {
            drums: prefs.drumVolume,
            orchestra: prefs.orchestraVolume,
            breath: prefs.breathToneVolume,
            vocals: prefs.vocalsVolume,
            drumsOn: prefs.drumOn,
            orchestraOn: prefs.orchestraOn && dubSynthEnabled,
            breathOn: prefs.breathToneOn,
            vocalsOn: prefs.vocalsOn,
          },
        });
      } else {
        ujjayiEngineRef.current?.stop();
      }
      return;
    }
    ujjayiEngineRef.current?.stop();
    if (dubSynthEnabled && running && prefs.audioMode !== 'silent') {
      if (!dubSynthRef.current) {
        dubSynthRef.current = createDubSynth({
          onStarTrigger: (key) => {
            starTriggerMapRef.current.set(key, performance.now());
          },
        });
      }
      dubSynthRef.current.update({
        active: true,
        paused: false,
        liveBpm: sensors.hrStatus === 'connected' ? sensors.liveBpm : null,
        phase: snap.phase,
        nostril: snap.nostril,
        holdTier: kumbhakaCount,
        warmth: breathWarmth,
        volume: dubSynthVolume,
        cycleBeats: synthCycleBeats,
        stars: starVoicesRef.current,
      });
    } else {
      dubSynthRef.current?.stop();
    }
  }, [
    dubSynthEnabled,
    dubSynthVolume,
    running,
    prefs.audioMode,
    prefs.drumOn,
    prefs.orchestraOn,
    prefs.breathToneOn,
    prefs.vocalsOn,
    prefs.drumVolume,
    prefs.orchestraVolume,
    prefs.breathToneVolume,
    prefs.vocalsVolume,
    prefs.outdoorWalk,
    prefs.walkBeatsPerBreath,
    songArc,
    sessionSoundscape,
    elapsedSec,
    completedSummary,
    sensors.hrStatus,
    sensors.liveBpm,
    snap.phase,
    snap.phaseProgress,
    snap.nostril,
    snap.round,
    kumbhakaCount,
    breathWarmth,
    synthCycleBeats,
    ujjayiAudio,
  ]);

  useEffect(() => {
    const humOn =
      prefs.pranayama === 'ujjayi' &&
      (running || (elapsedSec > 0 && completedSummary === null)) &&
      soundscapeUsesHum(sessionSoundscape);
    setAcceptExhaleHum(humOn);
    return () => setAcceptExhaleHum(false);
  }, [
    prefs.pranayama,
    running,
    elapsedSec,
    completedSummary,
    sessionSoundscape,
    sensors.micActive,
    setAcceptExhaleHum,
  ]);

  useEffect(() => {
    if (prefs.pranayama !== 'ujjayi') return;
    const pausedMid = !running && elapsedSec > 0 && completedSummary === null;
    if (pausedMid && !songArcRef.current.paused) {
      songArcRef.current = applySongArcEvent(songArcRef.current, { type: 'pause' });
      setSongArc(songArcRef.current);
    } else if (running && songArcRef.current.paused) {
      songArcRef.current = applySongArcEvent(songArcRef.current, { type: 'resume' });
      setSongArc(songArcRef.current);
    }
  }, [prefs.pranayama, running, elapsedSec, completedSummary]);

  useEffect(() => {
    if (!running || prefs.pranayama !== 'ujjayi') return;
    if (snap.round === lastArcRoundRef.current) return;
    if (snap.round > lastArcRoundRef.current) {
      if (pendingSoundscapeRef.current) {
        sessionSoundscapeRef.current = pendingSoundscapeRef.current;
        setSessionSoundscape(pendingSoundscapeRef.current);
        pendingSoundscapeRef.current = null;
      }
      if (micActiveRef.current) {
        const synced = verdictRef.current.verdict !== 'counter';
        if (cycleHeardRef.current && cycleClearRef.current && synced) {
          songArcRef.current = applySongArcEvent(songArcRef.current, { type: 'clear-breath' });
        } else if (cycleHeardRef.current) {
          songArcRef.current = applySongArcEvent(songArcRef.current, { type: 'confidence-drop' });
        } else {
          songArcRef.current = applySongArcEvent(songArcRef.current, { type: 'missed-breath' });
        }
        setSongArc(songArcRef.current);
      }
      cycleHeardRef.current = false;
      cycleClearRef.current = false;
    }
    lastArcRoundRef.current = snap.round;
  }, [running, prefs.pranayama, snap.round]);

  const walkingSelected = prefs.pranayama === 'ujjayi' && prefs.outdoorWalk;
  const roundPillText = walkingSelected
    ? running || (elapsedSec > 0 && !completedSummary)
      ? `Round ${snap.round}`
      : `${prefs.walkDurationMin} min walk`
    : running || (elapsedSec > 0 && !completedSummary)
      ? `Round ${snap.round}${sessionTargetRounds ? ` / ${sessionTargetRounds}` : ''}`
      : effectiveTargetRounds !== null
        ? `${effectiveTargetRounds} rounds`
        : 'Open session';

  const handleReflectHit = useCallback(async (hit: CardHit) => {
    setReflectingId(hit.id);
    setReflectErrors((prev) => {
      if (!(hit.id in prev)) return prev;
      const next = { ...prev };
      delete next[hit.id];
      return next;
    });
    try {
      const label = hit.segments[0]?.label || 'Nadi Shodhana';
      const { note } = await requestSessionReflection(
        hit,
        nadiHitsRef.current,
        label,
        fetch,
        analysisStyle,
      );
      const updated: CardHit = { ...hit, reflection: note, reflectionAt: Date.now() };
      await recordCardHit(updated).catch(() => {});
      upsertHit(updated);
      setNadiHits((prev) => {
        const next = prev.map((h) => (h.id === hit.id ? updated : h));
        nadiHitsRef.current = next;
        return next;
      });
      setSessionTrace((prev) => (prev && prev.id === hit.id ? updated : prev));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not reach field-note reflection right now.';
      setReflectErrors((prev) => ({ ...prev, [hit.id]: message }));
    } finally {
      setReflectingId((prev) => (prev === hit.id ? null : prev));
    }
  }, [analysisStyle, upsertHit]);

  const handleDeleteTrace = useCallback(
    async (id: string) => {
      await deleteCardHit(id).catch(() => {});
      removeHit(id);
      setNadiHits((prev) => {
        const next = prev.filter((h) => h.id !== id);
        nadiHitsRef.current = next;
        return next;
      });
      setSessionTrace((prev) => (prev && prev.id === id ? null : prev));
    },
    [removeHit],
  );

  const twilightOpacity = Math.sin(Math.min(1, kumbhakaRadiance) * Math.PI) * 0.9;
  const invertOpacity = Math.max(0, Math.min(1, (kumbhakaRadiance - 0.1) / 0.9));
  const isSolarBright = kumbhakaRadiance >= 0.56;
  const isPausedMidSession = !running && elapsedSec > 0 && completedSummary === null;

  useEffect(() => {
    if (!running && !isPausedMidSession) return;
    return syncMediaSession({
      title: styleMeta.name,
      artist: snap.label,
      playing: running,
      onPlay: toggleRun,
      onPause: toggleRun,
    });
  }, [running, isPausedMidSession, styleMeta.name, snap.label, toggleRun]);

  const selectPranayama = useCallback(
    (kind: PranayamaKind) => {
      const meta = pranayamaMeta(kind);
      resetSession({
        ...prefsRef.current,
        pranayama: kind,
        countSec: meta.defaultCountSec,
        holdSec: meta.defaultHoldSec,
      });
    },
    [resetSession],
  );

  // Option A symmetric hyperbolic tree walk for hands-free practices (inhale -> left, exhale -> right, hold -> center)
  const treeNostril: NadiNostril =
    prefs.pranayama === 'nadi'
      ? snap.nostril
      : snap.phase === 'inhale'
        ? 'left'
        : snap.phase === 'exhale'
          ? 'right'
          : 'both';

  const walkingNow = prefs.pranayama === 'ujjayi' && prefs.outdoorWalk;
  const ratioLabel = walkingNow
    ? walkBeatRatioLabel(prefs.walkBeatsPerBreath)
    : prefs.holdSec > 0
      ? `${prefs.countSec}:${prefs.holdSec}:${prefs.countSec}`
      : null;

  const previousHitById = useMemo(() => {
    const map = new Map<string, CardHit>();
    for (let i = 1; i < nadiHits.length; i++) {
      map.set(nadiHits[i].id, nadiHits[i - 1]);
    }
    return map;
  }, [nadiHits]);

  return (
    <div
      className="ns-page"
      data-sync={breathSync}
      data-immersed={immersed ? 'true' : undefined}
      data-solar-bright={isSolarBright ? 'true' : undefined}
    >
      <div
        className="ns-solar-twilight"
        style={{ opacity: twilightOpacity.toFixed(3) }}
        aria-hidden="true"
      />
      <div
        className="ns-solar-invert"
        style={{ opacity: invertOpacity.toFixed(3) }}
        aria-hidden="true"
      />
      <BreathSparkles
        fullscreen
        active={running && sensors.micActive}
        plannedPhase={running ? snap.phase : 'rest'}
        breathSync={sparklesSync}
        intensity={sensors.breathDraft}
        warmth={breathWarmth}
        iridescence={kumbhakaRadiance}
        solarize={kumbhakaRadiance}
        holdTier={kumbhakaCount}
        liveBpm={sensors.hrStatus === 'connected' ? sensors.liveBpm : null}
        phaseKey={warmthPhaseKey}
        paused={isPausedMidSession}
        size={380}
        onConstellationChange={handleConstellationChange}
        triggeredStarKeysRef={starTriggerMapRef}
      />
      <div className="ns-shell">
        <header className="ns-top">
          <div>
            <p className="eyebrow">{styleMeta.eyebrow}</p>
            <h1 className="ns-title">{styleMeta.name}</h1>
          </div>
          <div className="ns-top-right">
            <span className="ns-round">{roundPillText}</span>
            {ratioLabel && (
              <span className="ns-pace-pill">
                {ratioLabel}
                {walkingNow || prefs.paceMode === 'heart' ? ' ♥' : 's'}
              </span>
            )}
            {prefs.paceMode === 'heart' && heartPaceNote && running && (
              <span className="ns-pace-pill">{heartPaceNote}</span>
            )}
            <button
              type="button"
              className="ns-toggle"
              aria-expanded={settingsOpen}
              onClick={() => (settingsOpen ? closeSheet() : openSheet('nadi-settings'))}
            >
              Settings
            </button>
          </div>
        </header>

        {!running && (
          <nav className="ns-style-bar" aria-label="Pranayama exercise">
            {PRANAYAMA_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                aria-pressed={prefs.pranayama === st.id}
                onClick={() => selectPranayama(st.id)}
              >
                {st.shortLabel}
              </button>
            ))}
          </nav>
        )}

        {!running && prefs.pranayama === 'ujjayi' && !completedSummary && (
          <div className="ns-walk-idle">
            <div className="ns-pills" role="group" aria-label="Outdoor Walk (GPS + Turnaround)">
              <button
                type="button"
                aria-pressed={!prefs.outdoorWalk}
                onClick={() => resetSession({ ...prefsRef.current, outdoorWalk: false })}
              >
                Seated
              </button>
              <button
                type="button"
                aria-pressed={prefs.outdoorWalk}
                onClick={() => resetSession({ ...prefsRef.current, outdoorWalk: true, pranayama: 'ujjayi' })}
              >
                Outdoor Walk (GPS + Turnaround)
              </button>
            </div>
            {prefs.outdoorWalk && (
              <>
                <div className="ns-pills" role="group" aria-label="Walk duration">
                  {WALK_DURATIONS.map((min) => (
                    <button
                      key={min}
                      type="button"
                      aria-pressed={prefs.walkDurationMin === min}
                      onClick={() => setPrefs((p) => ({ ...p, walkDurationMin: min }))}
                    >
                      {min} min
                    </button>
                  ))}
                </div>
                <div className="ns-pills" role="group" aria-label="Turnaround split">
                  <button
                    type="button"
                    aria-pressed={prefs.turnaroundRatio === 0.5}
                    onClick={() => setPrefs((p) => ({ ...p, turnaroundRatio: 0.5 }))}
                  >
                    Turn at 50%
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.turnaroundRatio === 0.48}
                    onClick={() => setPrefs((p) => ({ ...p, turnaroundRatio: 0.48 }))}
                  >
                    Turn at 48%
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        <DrawerSheet
          open={settingsOpen}
          title={`${styleMeta.name} · pace & cues`}
          subtitle="Card 0 · Esc to close"
          tone="stage"
          onClose={closeSheet}
        >
          <div className="ns-panel-inline">

            <div className="ns-field">
              <span className="ns-field-label">Pranayama practice</span>
              <div className="ns-pills" role="group" aria-label="Pranayama practice">
                {PRANAYAMA_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={prefs.pranayama === st.id}
                    onClick={() => selectPranayama(st.id)}
                  >
                    {st.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            {!(prefs.pranayama === 'ujjayi' && prefs.outdoorWalk) && (
            <div className="ns-field">
              <span className="ns-field-label">Session length (rounds)</span>
              <div className="ns-pills" role="group" aria-label="Session length">
                <button
                  type="button"
                  aria-pressed={prefs.targetMode === 'auto'}
                  onClick={() => {
                    const nextTarget = prefsRef.current.progression.targetRounds;
                    setPrefs((p) => ({ ...p, targetMode: 'auto' }));
                    if (!runningRef.current && stepRunRef.current.totalElapsedSec === 0) {
                      sessionTargetRef.current = nextTarget;
                      setSessionTargetRounds(nextTarget);
                    }
                  }}
                >
                  Auto ({prefs.progression.targetRounds})
                </button>
                {MANUAL_ROUND_PRESETS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={prefs.targetMode === 'manual' && prefs.manualRounds === r}
                    onClick={() => {
                      setPrefs((p) => ({ ...p, targetMode: 'manual', manualRounds: r }));
                      if (!runningRef.current && stepRunRef.current.totalElapsedSec === 0) {
                        sessionTargetRef.current = r;
                        setSessionTargetRounds(r);
                      }
                    }}
                  >
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={prefs.targetMode === 'open'}
                  onClick={() => {
                    setPrefs((p) => ({ ...p, targetMode: 'open' }));
                    if (!runningRef.current && stepRunRef.current.totalElapsedSec === 0) {
                      sessionTargetRef.current = null;
                      setSessionTargetRounds(null);
                    }
                  }}
                >
                  Open
                </button>
              </div>
              {prefs.targetMode === 'auto' && (
                <p className="ns-note">
                  Starts at 8 rounds · early check out sets next session to completed + 1 · grows gently up to 12.
                </p>
              )}
            </div>
            )}

            {prefs.pranayama === 'ujjayi' && (
              <div className="ns-field ns-field-divider">
                <span className="ns-field-label">Outdoor Walk (GPS + Turnaround)</span>
                <div className="ns-pills" role="group" aria-label="Outdoor walk">
                  <button
                    type="button"
                    aria-pressed={!prefs.outdoorWalk}
                    onClick={() => resetSession({ ...prefsRef.current, outdoorWalk: false })}
                  >
                    Seated
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.outdoorWalk}
                    onClick={() => resetSession({ ...prefsRef.current, outdoorWalk: true, pranayama: 'ujjayi' })}
                  >
                    Outdoor Walk
                  </button>
                </div>
                {prefs.outdoorWalk && (
                  <>
                    <div className="ns-pills" role="group" aria-label="Walk duration">
                      {WALK_DURATIONS.map((min) => (
                        <button
                          key={min}
                          type="button"
                          aria-pressed={prefs.walkDurationMin === min}
                          onClick={() => setPrefs((p) => ({ ...p, walkDurationMin: min }))}
                        >
                          {min} min
                        </button>
                      ))}
                    </div>
                    <div className="ns-pills" role="group" aria-label="Turnaround split">
                      <button
                        type="button"
                        aria-pressed={prefs.turnaroundRatio === 0.5}
                        onClick={() => setPrefs((p) => ({ ...p, turnaroundRatio: 0.5 }))}
                      >
                        Turn at 50%
                      </button>
                      <button
                        type="button"
                        aria-pressed={prefs.turnaroundRatio === 0.48}
                        onClick={() => setPrefs((p) => ({ ...p, turnaroundRatio: 0.48 }))}
                      >
                        Turn at 48%
                      </button>
                    </div>
                    <div className="ns-pills" role="group" aria-label="Heartbeats per breath">
                      {WALK_BEATS_PER_BREATH.map((beats) => (
                        <button
                          key={beats}
                          type="button"
                          aria-pressed={prefs.walkBeatsPerBreath === beats}
                          onClick={() => setPrefs((p) => ({ ...p, walkBeatsPerBreath: beats }))}
                        >
                          {walkBeatRatioLabel(beats)}
                        </button>
                      ))}
                    </div>
                    <p className="ns-note">
                      Walking pace follows the live heartbeat. Heart rate is shown as it is, with no target band.
                    </p>
                  </>
                )}
              </div>
            )}

            {prefs.pranayama === 'ujjayi' && (
              <div className="ns-field">
                <span className="ns-field-label">Ujjayi mix</span>
                <div className="ns-pills" role="group" aria-label="Ujjayi mix">
                  <button
                    type="button"
                    aria-pressed={prefs.drumOn}
                    onClick={() => setPrefs((p) => ({ ...p, drumOn: !p.drumOn }))}
                  >
                    Drum Beat {prefs.drumOn ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.orchestraOn}
                    onClick={() => setPrefs((p) => ({ ...p, orchestraOn: !p.orchestraOn }))}
                  >
                    Star Orchestra {prefs.orchestraOn ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.breathToneOn}
                    onClick={() => setPrefs((p) => ({ ...p, breathToneOn: !p.breathToneOn }))}
                  >
                    Breath Tones {prefs.breathToneOn ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.vocalsOn}
                    onClick={() => setPrefs((p) => ({ ...p, vocalsOn: !p.vocalsOn }))}
                  >
                    Vocals / Arp {prefs.vocalsOn ? 'On' : 'Off'}
                  </button>
                </div>
                <div className="ns-field">
                  <span className="ns-field-label">Soundscape</span>
                  <div className="ns-pills" role="group" aria-label="Soundscape">
                    <button
                      type="button"
                      aria-pressed={prefs.soundscapePref === 'auto'}
                      onClick={() => setPrefs((p) => ({ ...p, soundscapePref: 'auto' }))}
                    >
                      Auto-Rotate
                    </button>
                    {SOUNDSCAPE_IDS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={prefs.soundscapePref === id}
                        onClick={() => setPrefs((p) => ({ ...p, soundscapePref: id }))}
                      >
                        {soundscapeLabel(id)}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="ns-note">
                  Drum Beat
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={prefs.drumVolume}
                    onChange={(event) =>
                      setPrefs((p) => ({ ...p, drumVolume: Number(event.target.value) }))
                    }
                  />
                </label>
                <label className="ns-note">
                  Star Orchestra
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={prefs.orchestraVolume}
                    onChange={(event) =>
                      setPrefs((p) => ({ ...p, orchestraVolume: Number(event.target.value) }))
                    }
                  />
                </label>
                <label className="ns-note">
                  Breath Tones
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={prefs.breathToneVolume}
                    onChange={(event) =>
                      setPrefs((p) => ({ ...p, breathToneVolume: Number(event.target.value) }))
                    }
                  />
                </label>
                <label className="ns-note">
                  Vocals / Arp
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={prefs.vocalsVolume}
                    onChange={(event) =>
                      setPrefs((p) => ({ ...p, vocalsVolume: Number(event.target.value) }))
                    }
                  />
                </label>
              </div>
            )}

            {!(prefs.pranayama === 'ujjayi' && prefs.outdoorWalk) && (
            <>
            <div className="ns-field ns-field-divider">
              <span className="ns-field-label">Pace mode</span>
              <div className="ns-pills" role="group" aria-label="Pace mode">
                <button
                  type="button"
                  aria-pressed={prefs.paceMode === 'fixed'}
                  onClick={() => resetSession({ ...prefsRef.current, paceMode: 'fixed' })}
                >
                  Fixed (seconds)
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.paceMode === 'heart'}
                  onClick={() => resetSession({ ...prefsRef.current, paceMode: 'heart' })}
                >
                  Heart-paced (beats)
                </button>
              </div>
              {prefs.paceMode === 'heart' && liveHeartPreview && (
                <p className="ns-note">
                  {liveHeartPreview.live
                    ? `~${liveHeartPreview.phaseSec.toFixed(1)}s per phase at ${liveHeartPreview.avgBpm} bpm (last ${liveHeartPreview.beatCount} beats)`
                    : `Connect HR · falls back to ${prefs.countSec}s per phase`}
                </p>
              )}
            </div>

            <div className="ns-field">
              <span className="ns-field-label">
                {prefs.paceMode === 'heart' ? 'Beats per phase' : 'Breath count'}
              </span>
              <div className="ns-pills" role="group" aria-label="Breath count">
                {([4, 6, 8] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={prefs.countSec === n}
                    onClick={() => resetSession({ ...prefsRef.current, countSec: n })}
                  >
                    {prefs.paceMode === 'heart' ? `${n} ♥` : `${n}s · ${n}s`}
                  </button>
                ))}
              </div>
            </div>
            </>
            )}

            <div className="ns-field">
              <span className="ns-field-label">Top hold (Kumbhaka)</span>
              <div className="ns-pills" role="group" aria-label="Retention hold">
                {HOLD_SEC_OPTIONS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={prefs.holdSec === h}
                    onClick={() => resetSession({ ...prefsRef.current, holdSec: h })}
                  >
                    {h === 0 ? 'Off' : prefs.paceMode === 'heart' ? `${h} ♥` : `${h}s`}
                  </button>
                ))}
              </div>
              {prefs.holdSec > 0 && (
                <p className="ns-note">
                  Ratio {prefs.countSec} : {prefs.holdSec} : {prefs.countSec} · inhale · hold · exhale
                </p>
              )}
            </div>

            <div className="ns-field">
              <span className="ns-field-label">Stereo audio cue</span>
              <div className="ns-pills" role="group" aria-label="Audio mode">
                <button
                  type="button"
                  aria-pressed={prefs.audioMode === 'chimes'}
                  onClick={() => setPrefs((p) => ({ ...p, audioMode: 'chimes' }))}
                >
                  Stereo chimes
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.audioMode === 'swell'}
                  onClick={() => setPrefs((p) => ({ ...p, audioMode: 'swell' }))}
                >
                  Chimes + swell
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.audioMode === 'silent'}
                  onClick={() => setPrefs((p) => ({ ...p, audioMode: 'silent' }))}
                >
                  Silent
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.haptics}
                  onClick={() => setPrefs((p) => ({ ...p, haptics: !p.haptics }))}
                >
                  Haptic cues {prefs.haptics ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          </div>
        </DrawerSheet>

        <main className="ns-stage">
          <div className="ns-flame-box">
            <HyperbolicTree
              entropy={sensors.entropy}
              plannedPhase={running || isPausedMidSession ? snap.phase : 'rest'}
              activeNostril={running || isPausedMidSession ? treeNostril : 'both'}
              phaseProgress={running || isPausedMidSession ? snap.phaseProgress : 0}
              stepKey={
                running || isPausedMidSession
                  ? `${prefs.pranayama}:${snap.round}:${snap.stepIndex}:${snap.phase}:${treeNostril}`
                  : 'idle'
              }
              breathSync={breathSync}
              liveBpm={sensors.hrStatus === 'connected' ? sensors.liveBpm : null}
              breathDraft={sensors.breathDraft}
              warmth={breathWarmth}
              solarize={kumbhakaRadiance}
              paused={isPausedMidSession}
              size={340}
            />
          </div>

          <div className="ns-stage-lower">
            <div className="ns-readout">
              <p className="ns-phase-label">
                {running || (elapsedSec > 0 && !completedSummary)
                  ? snap.label
                  : completedSummary
                    ? styleMeta.closingLabel
                    : 'Rest your gaze on the center vertex'}
              </p>
            </div>

            {prefs.pranayama === 'ujjayi' && (running || (elapsedSec > 0 && !completedSummary) || !completedSummary) && (
              <div className="ns-soundscape-live">
                <p className="ns-soundscape-chip">
                  {soundscapeLabel(
                    running || elapsedSec > 0
                      ? sessionSoundscape
                      : prefs.soundscapePref === 'auto'
                        ? resolveSessionSoundscape('auto', prefs.lastAutoSoundscape).id
                        : prefs.soundscapePref,
                  )}
                  {running || elapsedSec > 0 ? ` · ${songStageLabel(songArc.stage)}` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const current =
                      running || elapsedSec > 0
                        ? sessionSoundscape
                        : prefs.soundscapePref === 'auto'
                          ? resolveSessionSoundscape('auto', prefs.lastAutoSoundscape).id
                          : prefs.soundscapePref;
                    const next = nextSwapSoundscape(current);
                    if (running || elapsedSec > 0) pendingSoundscapeRef.current = next;
                    else {
                      sessionSoundscapeRef.current = next;
                      setSessionSoundscape(next);
                      setPrefs((p) => ({ ...p, soundscapePref: next }));
                    }
                  }}
                >
                  Swap
                </button>
              </div>
            )}

            {walkingNow && (running || elapsedSec > 0) && !completedSummary && (
              <div className="ns-walk-live">
                <p className="ns-walk-telemetry">
                  {sensors.hrStatus === 'connected' && sensors.liveBpm !== null
                    ? `${Math.round(sensors.liveBpm)} bpm`
                    : 'HR —'}
                  {' · '}
                  {formatWalkDistance(distanceMeters)}
                  {' · '}
                  {returnMode ? 'Return' : 'Outbound'}
                  {' · '}
                  {prefs.walkDurationMin} min
                </p>
                <div className="ns-pills" role="group" aria-label="Heartbeats per breath">
                  {WALK_BEATS_PER_BREATH.map((beats) => (
                    <button
                      key={beats}
                      type="button"
                      aria-pressed={prefs.walkBeatsPerBreath === beats}
                      onClick={() => setPrefs((p) => ({ ...p, walkBeatsPerBreath: beats }))}
                    >
                      {walkBeatRatioLabel(beats)}
                    </button>
                  ))}
                </div>
                <WalkRouteMap
                  start={startPoint}
                  outbound={outbound}
                  returning={returning}
                  turnaround={turnaroundPoint}
                  current={currentPoint}
                  headingDeg={headingDeg}
                />
                {routeNote && <p className="ns-note">{routeNote}</p>}
                {running && (
                  <button type="button" className="ns-secondary" onClick={() => setPocketOpen(true)}>
                    Pocket / Dim
                  </button>
                )}
              </div>
            )}

            {!running && completedSummary && (
              <div className="ns-complete-banner" role="status">
                <p className="ns-complete-title">
                  {completedSummary.targetRounds !== null
                    ? completedSummary.completedTarget
                      ? `${completedSummary.completedRounds} of ${completedSummary.targetRounds} rounds complete`
                      : `${completedSummary.completedRounds} of ${completedSummary.targetRounds} rounds logged`
                    : `${completedSummary.completedRounds} round${completedSummary.completedRounds === 1 ? '' : 's'} logged`}
                </p>
                {prefs.targetMode === 'auto' && (
                  <p className="ns-complete-sub">
                    Next session: {completedSummary.nextTargetRounds} rounds
                    {completedSummary.steppedUp
                      ? ' · stepped up gently'
                      : completedSummary.steppedDown
                        ? ' · calibrated to +1'
                        : ''}
                  </p>
                )}
              </div>
            )}

            {!running && nadiCalibNote && (
              <div className="ns-calib-note" role="status">
                <span>{nadiCalibNote}</span>
                {nadiCalibSaved && (
                  <button
                    type="button"
                    className="ns-calib-undo"
                    onClick={() => {
                      if (prevProfileRef.current) saveBreathProfile(prevProfileRef.current);
                      else clearBreathProfile();
                      setNadiCalibSaved(false);
                      setNadiCalibNote(prevProfileRef.current ? 'Restored previous breath profile.' : 'Cleared tuned breath profile.');
                    }}
                  >
                    {prevProfileRef.current ? 'Undo' : 'Clear'}
                  </button>
                )}
              </div>
            )}

            {!running && sessionTrace && (
              <div className="ns-trace-wrap">
                <CardTrace
                  hit={sessionTrace}
                  previousHit={previousHitById.get(sessionTrace.id)}
                  allHits={nadiHits}
                  tone="stage"
                  analysisStyle={analysisStyle}
                  label={`${styleMeta.name} · ${completedSummary?.completedRounds ?? snap.round} round${(completedSummary?.completedRounds ?? snap.round) === 1 ? '' : 's'}`}
                  onReflect={() => void handleReflectHit(sessionTrace)}
                  onDelete={() => void handleDeleteTrace(sessionTrace.id)}
                  reflecting={reflectingId === sessionTrace.id}
                  reflectError={reflectErrors[sessionTrace.id] ?? null}
                />
              </div>
            )}
          </div>
        </main>

        <footer className="ns-controls">
          {completedSummary ? (
            <>
              <button type="button" className="ns-primary" onClick={toggleRun}>
                Begin next
              </button>
              {completedSummary.completedTarget && (
                <button type="button" className="ns-secondary" onClick={keepGoing}>
                  Keep going (+2)
                </button>
              )}
              <Link to="/practice" className="ns-secondary ns-bridge-link">
                Continue to 26 &amp; 2 →
              </Link>
            </>
          ) : (
            <>
              <button type="button" className="ns-primary" onClick={toggleRun}>
                {running ? 'Pause' : elapsedSec > 0 ? 'Resume' : 'Begin'}
              </button>
              {(running || elapsedSec > 0) && (
                <button type="button" className="ns-secondary" onClick={checkOut}>
                  Check out
                </button>
              )}
            </>
          )}
          {!running && !completedSummary && (
            <nav className="ns-deck-dock" aria-label="Unified practice deck">
              <span className="ns-deck-chip is-active">Card 0 · Breath</span>
              <Link to="/practice" className="ns-deck-link">
                26 &amp; 2 deck →
              </Link>
            </nav>
          )}
        </footer>
      </div>
      {pocketOpen && walkingNow && running && (
        <WalkPocket
          bpm={sensors.hrStatus === 'connected' ? sensors.liveBpm : null}
          elapsedLabel={formatWalkClock(elapsedSec)}
          phaseLabel={returnMode ? `${snap.label} · Return` : snap.label}
          onUnlock={() => setPocketOpen(false)}
        />
      )}
    </div>
  );
}
