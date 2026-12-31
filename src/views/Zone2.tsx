import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Zone2Pocket } from '../components/Zone2Pocket';
import { Zone2RouteMap } from '../components/Zone2RouteMap';
import { Zone2Starfield } from '../components/Zone2Starfield';
import { createWakeLock } from '../pacer/wakelock';
import { useSensors } from '../sensors';
import type { BreathProbeConfidence } from '../sensors/breathProbe';
import { getAllCardHits, localDateKey, scheduleLiveLogSync } from '../storage';
import {
  GPS_OFF_PATH_COOLDOWN_MS,
  GPS_OFF_PATH_M,
  GPS_RETURN_NEAR_M,
  acceptGpsFix,
  bearingDeg,
  buildWeekBoxes,
  completedPrescriptionFor,
  createStarEarner,
  createStarSynth,
  createZone2Engine,
  cumulativeDistanceMeters,
  deleteZone2Session,
  distanceToTrackMeters,
  dominantConfidence,
  downsampleRoute,
  evaluateLockIn,
  recentBreathRate,
  formatMmSs,
  formatPace,
  formatPct,
  getAllZone2Sessions,
  haversineMeters,
  loadZone2Prefs,
  manualSessionId,
  nextOpenBoxIndex,
  nextReturnWaypoint,
  paceMinutes,
  parseDraftNumber,
  playZone2BreathCue,
  playZone2Cue,
  playZone2OffPathCue,
  playZone2TurnaroundCue,
  returnDistanceMeters,
  saveZone2Prefs,
  shouldFireTurnaround,
  suggestZoneBounds,
  upsertZone2Session,
  weekIsComplete,
  weekKeyFor,
  zone2BreathPhaseSec,
  zoneBoundsReady,
  ZONE2_BREATH_MIN,
} from '../zone2';
import type {
  GpsFix,
  LockInState,
  StarEarner,
  StarSynthHandle,
  Zone2AudioMode,
  Zone2BreathCount,
  Zone2BreathCueStyle,
  Zone2BreathPaceMode,
  Zone2CueMode,
  Zone2DurationMin,
  Zone2Engine,
  Zone2LiveSnapshot,
  Zone2Prefs,
  Zone2RoutePoint,
  Zone2Session,
} from '../zone2';
import './Zone2.css';

type Phase = 'idle' | 'live' | 'paused' | 'cooldown' | 'review';

const DURATIONS: Zone2DurationMin[] = [30, 35, 40, 45];
const BREATH_COUNTS: Zone2BreathCount[] = [4, 6, 8];
const BREATH_CUE_STYLES: Array<{ id: Zone2BreathCueStyle; label: string }> = [
  { id: 'chimes', label: 'Chimes' },
  { id: 'swell', label: 'Swell' },
  { id: 'off', label: 'Off' },
];
const AUDIO_MODES: Array<{ id: Zone2AudioMode; label: string }> = [
  { id: 'synth-cues', label: 'Star Synth + Cues' },
  { id: 'cues', label: 'Cues Only' },
  { id: 'silent', label: 'Silent' },
];

function emptyConfidence(): Record<BreathProbeConfidence, number> {
  return { clear: 0, faint: 0, noisy: 0 };
}

function bandCopy(band: Zone2LiveSnapshot['band'], dropout: boolean): string {
  if (dropout) return 'Adjust earbud fit';
  if (band === 'below') return 'Slightly low — nudge effort up';
  if (band === 'above') return 'Above Zone 2 — ease pace back';
  if (band === 'in') return 'Locked in Zone 2';
  return 'Waiting for heart rate';
}

function effectiveCueMode(prefs: Zone2Prefs): Zone2CueMode {
  if (prefs.audioMode === 'silent') return 'off';
  return prefs.cueMode === 'off' ? 'chimes' : prefs.cueMode;
}

const IDLE_LOCK: LockInState = {
  locked: false,
  kind: 'none',
  hrInZone: false,
  breathSteady: false,
  label: 'Adjust Pace',
};

interface NumericDraftInputProps {
  value: number | null;
  min: number;
  max: number;
  allowEmpty?: boolean;
  placeholder?: string;
  onCommit: (next: number | null) => void;
}

function NumericDraftInput({
  value,
  min,
  max,
  allowEmpty = false,
  placeholder,
  onCommit,
}: NumericDraftInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const displayValue = focused ? draft : value === null ? '' : String(value);

  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      placeholder={placeholder}
      value={displayValue}
      onFocus={() => {
        setDraft(value === null ? '' : String(value));
        setFocused(true);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = parseDraftNumber(raw, min, max, { allowEmpty });
        if (parsed.valid) onCommit(parsed.value);
      }}
      onBlur={() => {
        const parsed = parseDraftNumber(draft, min, max, { allowEmpty, clamp: true });
        if (parsed.valid) onCommit(parsed.value);
        setFocused(false);
      }}
    />
  );
}

export function Zone2() {
  const sensors = useSensors();
  const [prefs, setPrefs] = useState<Zone2Prefs>(() => loadZone2Prefs());
  const [sessions, setSessions] = useState<Zone2Session[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [snap, setSnap] = useState<Zone2LiveSnapshot | null>(null);
  const [liveBreaths, setLiveBreaths] = useState<number | null>(null);
  const [pacerPhase, setPacerPhase] = useState<'inhale' | 'exhale'>('inhale');
  const [breathConfidence, setBreathConfidence] = useState<BreathProbeConfidence | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(60);
  const [status, setStatus] = useState<string | null>(null);
  const [lock, setLock] = useState<LockInState>(IDLE_LOCK);
  const [starsEarned, setStarsEarned] = useState(0);
  const [beatPhase, setBeatPhase] = useState(0);
  const [showMap, setShowMap] = useState(false);
  const [pocket, setPocket] = useState(false);
  const [returnMode, setReturnMode] = useState(false);
  const [routeNote, setRouteNote] = useState<string | null>(null);
  const [startPoint, setStartPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [turnaroundPoint, setTurnaroundPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [currentPoint, setCurrentPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [headingDeg, setHeadingDeg] = useState<number | null>(null);
  const [outbound, setOutbound] = useState<Zone2RoutePoint[]>([]);
  const [returning, setReturning] = useState<Zone2RoutePoint[]>([]);
  const [distanceMeters, setDistanceMeters] = useState(0);

  const engineRef = useRef<Zone2Engine | null>(null);
  const settingsSectionRef = useRef<HTMLElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const startedAtRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);
  const synthRef = useRef<StarSynthHandle | null>(null);
  const earnerRef = useRef<StarEarner>(createStarEarner());
  const breathGateUntilRef = useRef(0);
  const breathPhaseRef = useRef<'inhale' | 'exhale'>('inhale');
  const breathPhaseElapsedRef = useRef(0);
  const breathPhaseDurRef = useRef(4);
  const lastBreathTickRef = useRef<number | null>(null);
  const breathEventsRef = useRef<number[]>([]);
  const confidenceCountsRef = useRef(emptyConfidence());
  const lastBreathCountRef = useRef<number | null>(null);
  const breathGainedRef = useRef(0);
  const hrAfterRef = useRef<number | null>(null);
  const liveBpmRef = useRef<number | null>(null);
  liveBpmRef.current = sensors.liveBpm;
  const rrAvailableRef = useRef(false);
  const hrAtStopRef = useRef<number | null>(null);
  const pendingTotalsRef = useRef<ReturnType<Zone2Engine['totals']> | null>(null);
  const wakeRef = useRef<ReturnType<typeof createWakeLock> | null>(null);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const watchIdRef = useRef<number | null>(null);
  const lastFixRef = useRef<GpsFix | null>(null);
  const outboundRef = useRef<Zone2RoutePoint[]>([]);
  const returnRef = useRef<Zone2RoutePoint[]>([]);
  const startRef = useRef<{ lat: number; lng: number } | null>(null);
  const returnModeRef = useRef(false);
  const turnaroundFiredRef = useRef(false);
  const turnaroundAtRef = useRef<number | null>(null);
  const returnedNearRef = useRef(false);
  const lastOffPathAtRef = useRef<number | null>(null);
  const gpsEnabledRef = useRef(false);
  const breathConfidenceRef = useRef<BreathProbeConfidence | null>(null);

  const weekKey = weekKeyFor(Date.now());
  const boxes = useMemo(
    () => buildWeekBoxes(sessions, weekKey, prefs.weeklyTarget),
    [sessions, weekKey, prefs.weeklyTarget],
  );
  const weekDone = weekIsComplete(boxes);
  const checked = boxes.filter((b) => b.done).length;

  const refresh = useCallback(async () => {
    const all = await getAllZone2Sessions().catch(() => [] as Zone2Session[]);
    setSessions(all);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    void getAllCardHits()
      .then((hits) => {
        if (cancelled) return;
        const breath = hits.filter((h) => h.poseOrder === 0 || h.poseId === 'nadi-shodhana');
        const latest = breath[breath.length - 1];
        const minBpm = latest?.hrSummary?.minBpm;
        if (typeof minBpm === 'number' && loadZone2Prefs().restingHr === null) {
          setPrefs((prev) => saveZone2Prefs({ ...prev, restingHr: Math.round(minBpm) }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const stopGps = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
  }, []);

  useEffect(() => {
    const lockWake = createWakeLock();
    wakeRef.current = lockWake;
    return () => {
      lockWake.dispose();
      stopGps();
      synthRef.current?.stop();
      if (audioRef.current) {
        void audioRef.current.close().catch(() => {});
        audioRef.current = null;
      }
    };
  }, [stopGps]);

  const persistPrefs = useCallback((next: Zone2Prefs) => {
    setPrefs(saveZone2Prefs(next));
  }, []);

  const fireCue = useCallback(
    async (kind: 'above' | 'below' | 'back' | 'done') => {
      const gate = await playZone2Cue(kind, effectiveCueMode(prefsRef.current), audioRef.current);
      if (gate > 0) breathGateUntilRef.current = Date.now() + gate;
    },
    [],
  );

  const fireBreathCue = useCallback(
    async (nextPhase: 'inhale' | 'exhale', durationSec: number) => {
      const p = prefsRef.current;
      if (p.audioMode === 'silent' || p.breathCueStyle === 'off') return;
      const gate = await playZone2BreathCue(
        nextPhase,
        p.breathCueStyle,
        durationSec,
        audioRef.current,
      );
      if (gate > 0) {
        breathGateUntilRef.current = Math.max(breathGateUntilRef.current, Date.now() + gate);
      }
    },
    [],
  );

  const refreshLock = useCallback((now: number, paused: boolean) => {
    const engine = engineRef.current;
    const liveSnap = engine?.snapshot() ?? null;
    const breathRate = recentBreathRate(breathEventsRef.current, now);
    const nextLock = evaluateLockIn({
      cueBand: liveSnap?.cueBand ?? null,
      dropout: liveSnap?.dropout ?? true,
      breathRate,
      breathEvents: breathEventsRef.current,
      now,
      confidence: breathConfidenceRef.current,
      micActive: sensors.micActive,
      hrOnlyFallback: prefsRef.current.hrOnlyFallback,
      breathMin: ZONE2_BREATH_MIN,
      breathMax: prefsRef.current.breathPaceMax,
    });
    const earned = earnerRef.current.tick(now, nextLock, breathGainedRef.current, paused);
    setLock(nextLock);
    setStarsEarned(earned.starsEarned);
    setLiveBreaths(breathRate === null ? null : Math.round(breathRate));
    const bpm = liveSnap?.bpm ?? liveBpmRef.current;
    if (bpm) {
      const beatMs = 60000 / bpm;
      setBeatPhase((now % beatMs) / beatMs);
    }
    synthRef.current?.setState({
      bpm,
      lockKind: nextLock.kind,
      dropout: liveSnap?.dropout ?? false,
      starsEarned: earned.starsEarned,
      shimmer: earnerRef.current.consumeShimmer(),
      silent: prefsRef.current.audioMode !== 'synth-cues' || paused,
    });
    return nextLock;
  }, [sensors.micActive]);

  const maybeTurnaround = useCallback(
    async (elapsedSec: number) => {
      if (!gpsEnabledRef.current) return;
      const target = prefsRef.current.targetDurationMin * 60;
      if (
        !shouldFireTurnaround(
          elapsedSec,
          target,
          prefsRef.current.turnaroundRatio,
          turnaroundFiredRef.current,
        )
      ) {
        return;
      }
      turnaroundFiredRef.current = true;
      turnaroundAtRef.current = elapsedSec;
      returnModeRef.current = true;
      setReturnMode(true);
      const here = lastFixRef.current;
      if (here) setTurnaroundPoint({ lat: here.lat, lng: here.lng });
      const gate = await playZone2TurnaroundCue(effectiveCueMode(prefsRef.current), audioRef.current);
      if (gate > 0) breathGateUntilRef.current = Date.now() + gate;
      navigator.vibrate?.([200, 100, 200, 100, 400]);
      setRouteNote('Halfway — turn around and head back the way you came.');
    },
    [],
  );

  const onGpsFix = useCallback(
    (fix: GpsFix) => {
      if (phaseRef.current !== 'live') return;
      if (!acceptGpsFix(lastFixRef.current, fix)) return;
      lastFixRef.current = fix;
      if (!startRef.current) {
        startRef.current = { lat: fix.lat, lng: fix.lng };
        setStartPoint(startRef.current);
      }
      const engine = engineRef.current;
      const liveSnap = engine?.snapshot();
      const point: Zone2RoutePoint = {
        lat: fix.lat,
        lng: fix.lng,
        ts: fix.ts,
        hr: liveSnap?.bpm ?? liveBpmRef.current,
        inZone: liveSnap?.cueBand === 'in' && !liveSnap.dropout,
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
      setDistanceMeters(cumulativeDistanceMeters(path));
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
          void playZone2OffPathCue(effectiveCueMode(prefsRef.current), audioRef.current).then((gate) => {
            if (gate > 0) breathGateUntilRef.current = Date.now() + gate;
          });
        }
      } else if (outboundRef.current.length >= 2) {
        const prev = outboundRef.current[outboundRef.current.length - 2];
        setHeadingDeg(fix.heading ?? bearingDeg(prev, fix));
      }
    },
    [],
  );

  const startGps = useCallback(() => {
    if (!prefsRef.current.gpsPreferred) {
      gpsEnabledRef.current = false;
      setRouteNote('Indoor / No GPS');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      gpsEnabledRef.current = false;
      setRouteNote('GPS is unavailable on this browser. The session can continue indoors.');
      return;
    }
    gpsEnabledRef.current = true;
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
        setRouteNote('GPS permission was declined. Zone 2 coaching continues without the route.');
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    );
  }, [onGpsFix]);

  useEffect(() => {
    const unsubHr = sensors.subscribeHrPackets((pkt) => {
      if (pkt.rrMs.length > 0) rrAvailableRef.current = true;
      const engine = engineRef.current;
      if (!engine || phaseRef.current !== 'live') return;
      const cue = engine.onHeartRate(Date.now(), pkt.bpm, {
        contactDetected: pkt.contactDetected,
        rrAvailable: pkt.rrMs.length > 0,
      });
      setSnap(engine.snapshot());
      if (cue) void fireCue(cue);
    });
    const unsubBreath = sensors.subscribeBreathFrames((frame) => {
      if (Date.now() < breathGateUntilRef.current) return;
      if (phaseRef.current !== 'live' && phaseRef.current !== 'paused') return;
      breathConfidenceRef.current = frame.confidence;
      setBreathConfidence(frame.confidence);
      confidenceCountsRef.current[frame.confidence] += 1;
      if (lastBreathCountRef.current === null) {
        lastBreathCountRef.current = frame.breathCount;
      } else if (frame.breathCount > lastBreathCountRef.current) {
        const gained = frame.breathCount - lastBreathCountRef.current;
        const now = Date.now();
        for (let i = 0; i < gained; i++) breathEventsRef.current.push(now);
        if (phaseRef.current === 'live') breathGainedRef.current += gained;
        lastBreathCountRef.current = frame.breathCount;
      }
      const cutoff = Date.now() - 60_000;
      breathEventsRef.current = breathEventsRef.current.filter((t) => t >= cutoff);
      if (phaseRef.current === 'live') {
        const rate = recentBreathRate(breathEventsRef.current, Date.now());
        setLiveBreaths(rate === null ? null : Math.round(rate));
      }
    });
    return () => {
      unsubHr();
      unsubBreath();
    };
  }, [fireCue, sensors]);

  useEffect(() => {
    if (phase !== 'live') return;
    const id = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const now = Date.now();
      const cue = engine.onTick(now);
      const liveSnap = engine.snapshot();
      setSnap(liveSnap);
      refreshLock(now, false);
      void maybeTurnaround(liveSnap.elapsedSec);
      if (cue) void fireCue(cue);

      const dtSec =
        lastBreathTickRef.current === null
          ? 0
          : Math.max(0, Math.min(1, (now - lastBreathTickRef.current) / 1000));
      lastBreathTickRef.current = now;
      breathPhaseElapsedRef.current += dtSec;
      if (breathPhaseElapsedRef.current >= breathPhaseDurRef.current) {
        const prevDur = breathPhaseDurRef.current;
        const nextPhase: 'inhale' | 'exhale' =
          breathPhaseRef.current === 'inhale' ? 'exhale' : 'inhale';
        const p = prefsRef.current;
        const nextDur = zone2BreathPhaseSec(
          p.breathCount,
          p.breathPaceMode,
          liveSnap.bpm ?? liveBpmRef.current,
        );
        breathPhaseRef.current = nextPhase;
        breathPhaseDurRef.current = nextDur;
        breathPhaseElapsedRef.current = Math.min(0.25, Math.max(0, breathPhaseElapsedRef.current - prevDur));
        setPacerPhase(nextPhase);
        void fireBreathCue(nextPhase, nextDur);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [fireBreathCue, fireCue, maybeTurnaround, phase, refreshLock]);

  useEffect(() => {
    if (phase !== 'cooldown') return;
    const started = Date.now();
    const id = window.setInterval(() => {
      const left = Math.max(0, 60 - Math.floor((Date.now() - started) / 1000));
      setCooldownLeft(left);
      if (left === 0) {
        window.clearInterval(id);
        hrAfterRef.current = liveBpmRef.current;
        setPhase('review');
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  function ensureAudio(): AudioContext | null {
    if (audioRef.current) return audioRef.current;
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioRef.current = new Ctor();
    return audioRef.current;
  }

  function beginSession(): void {
    if (!zoneBoundsReady(prefs) || prefs.z2LowBpm === null || prefs.z2HighBpm === null) {
      setSettingsOpen(true);
      setStatus('Set your Zone 2 bounds before starting.');
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          settingsSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }
    const ctx = ensureAudio();
    void ctx?.resume().catch(() => {});
    if (ctx) {
      synthRef.current = createStarSynth(ctx);
      void synthRef.current.unlock();
      synthRef.current.setVolume(prefs.synthVolume);
      if (prefs.audioMode === 'synth-cues') synthRef.current.start();
    }
    const now = Date.now();
    sessionIdRef.current = crypto.randomUUID();
    startedAtRef.current = now;
    rrAvailableRef.current = false;
    breathEventsRef.current = [];
    confidenceCountsRef.current = emptyConfidence();
    lastBreathCountRef.current = null;
    breathGainedRef.current = 0;
    hrAfterRef.current = null;
    earnerRef.current.reset();
    lastFixRef.current = null;
    outboundRef.current = [];
    returnRef.current = [];
    startRef.current = null;
    returnModeRef.current = false;
    turnaroundFiredRef.current = false;
    turnaroundAtRef.current = null;
    returnedNearRef.current = false;
    lastOffPathAtRef.current = null;
    setOutbound([]);
    setReturning([]);
    setStartPoint(null);
    setTurnaroundPoint(null);
    setCurrentPoint(null);
    setDistanceMeters(0);
    setReturnMode(false);
    setRouteNote(null);
    setStarsEarned(0);
    setLock(IDLE_LOCK);
    setLiveBreaths(null);
    setShowMap(false);
    setPocket(false);
    const engine = createZone2Engine({
      z2LowBpm: prefs.z2LowBpm,
      z2HighBpm: prefs.z2HighBpm,
      targetDurationSec: prefs.targetDurationMin * 60,
      strictInZoneCountdown: prefs.strictInZoneCountdown,
    });
    engine.start(now);
    engineRef.current = engine;
    const firstBreathDur = zone2BreathPhaseSec(
      prefs.breathCount,
      prefs.breathPaceMode,
      liveBpmRef.current,
    );
    breathPhaseRef.current = 'inhale';
    breathPhaseElapsedRef.current = 0;
    breathPhaseDurRef.current = firstBreathDur;
    lastBreathTickRef.current = now;
    setPacerPhase('inhale');
    void fireBreathCue('inhale', firstBreathDur);
    setSnap(engine.snapshot());
    setPhase('live');
    setStatus(null);
    wakeRef.current?.acquire();
    startGps();
  }

  function pauseSession(): void {
    lastBreathTickRef.current = null;
    engineRef.current?.pause(Date.now());
    setSnap(engineRef.current?.snapshot() ?? null);
    setPhase('paused');
    synthRef.current?.setState({
      bpm: liveBpmRef.current,
      lockKind: 'none',
      dropout: false,
      starsEarned,
      shimmer: false,
      silent: true,
    });
  }

  function resumeSession(): void {
    const now = Date.now();
    lastBreathTickRef.current = now;
    engineRef.current?.resume(now);
    setPhase('live');
  }

  function endSession(): void {
    const engine = engineRef.current;
    if (!engine) return;
    engine.pause(Date.now());
    const totals = engine.totals();
    pendingTotalsRef.current = totals;
    hrAtStopRef.current = totals.endBpm;
    setSnap(totals);
    setCooldownLeft(60);
    setPhase('cooldown');
    setPocket(false);
    stopGps();
    synthRef.current?.stop();
  }

  function skipCooldown(): void {
    hrAfterRef.current = null;
    setPhase('review');
  }

  async function saveSession(opts: { hrAfter60sBpm: number | null }): Promise<void> {
    const totals = pendingTotalsRef.current;
    const sessionId = sessionIdRef.current;
    if (!totals || !sessionId || prefs.z2LowBpm === null || prefs.z2HighBpm === null) return;
    const endedAt = Date.now();
    const durationSec = Math.round(totals.elapsedSec);
    const earned = earnerRef.current.snapshot();
    const routePoints = downsampleRoute([...outboundRef.current, ...returnRef.current]);
    const draft: Zone2Session = {
      sessionId,
      track: 'prescriptive_zone2',
      startedAt: startedAtRef.current,
      endedAt,
      dateKey: localDateKey(endedAt),
      durationSec,
      targetDurationSec: prefs.targetDurationMin * 60,
      prescribedBoxIndex: null,
      weekKey: weekKeyFor(startedAtRef.current),
      z2LowBpm: prefs.z2LowBpm,
      z2HighBpm: prefs.z2HighBpm,
      startBpm: totals.startBpm,
      avgBpm: totals.avgBpm,
      minBpm: totals.minBpm,
      peakBpm: totals.peakBpm,
      endBpm: totals.endBpm,
      timeBelowZoneSec: Math.round(totals.timeBelowZoneSec),
      timeInZoneSec: Math.round(totals.timeInZoneSec),
      timeAboveZoneSec: Math.round(totals.timeAboveZoneSec),
      timeDropoutSec: Math.round(totals.timeDropoutSec),
      pctInZone: totals.pctInZone,
      firstHalfAvgBpm: totals.firstHalfAvgBpm,
      secondHalfAvgBpm: totals.secondHalfAvgBpm,
      hrDriftBpm: totals.hrDriftBpm,
      hrAtStopBpm: hrAtStopRef.current,
      hrAfter60sBpm: opts.hrAfter60sBpm,
      hrr60DropBpm:
        hrAtStopRef.current !== null && opts.hrAfter60sBpm !== null
          ? hrAtStopRef.current - opts.hrAfter60sBpm
          : null,
      avgBreathsPerMin: breathsFromSession(durationSec),
      breathConfidence: dominantConfidence(confidenceCountsRef.current),
      micSource: sensors.micActive ? sensors.micSource : null,
      contactQuality: totals.timeDropoutSec > 0 ? 'degraded' : totals.startBpm === null ? 'unknown' : 'good',
      rrAvailable: rrAvailableRef.current,
      completedPrescription: false,
      manual: false,
      pctBreathLocked: earned.pctBreathLocked,
      pctHrOnlyLocked: earned.pctHrOnlyLocked,
      starsEarned: earned.starsEarned,
      gpsEnabled: gpsEnabledRef.current,
      distanceMeters: gpsEnabledRef.current ? Math.round(distanceMeters) : null,
      turnaroundAtSec: turnaroundAtRef.current,
      returnedNearStart: returnedNearRef.current,
      routePoints,
    };
    draft.completedPrescription = completedPrescriptionFor(draft, prefs.pctInZoneThreshold);
    const weekBoxes = buildWeekBoxes(sessions, draft.weekKey, prefs.weeklyTarget);
    draft.prescribedBoxIndex = draft.completedPrescription ? nextOpenBoxIndex(weekBoxes) : null;
    await upsertZone2Session(draft);
    scheduleLiveLogSync();
    await refresh();
    engineRef.current = null;
    pendingTotalsRef.current = null;
    wakeRef.current?.release();
    setPhase('idle');
    setSnap(null);
    setStatus(
      draft.completedPrescription
        ? 'Session saved. A weekly box is checked.'
        : 'Session saved. It stays off the weekly boxes until duration and time in zone meet the prescription.',
    );
  }

  function breathsFromSession(durationSec: number): number | null {
    const gained = breathGainedRef.current;
    if (!sensors.micActive || durationSec <= 0 || gained === 0) return null;
    return (gained / durationSec) * 60;
  }

  async function toggleManual(boxIndex: number, manualSession: string | null): Promise<void> {
    if (manualSession) {
      await deleteZone2Session(manualSession);
    } else {
      const now = Date.now();
      const record: Zone2Session = {
        sessionId: manualSessionId(weekKey, boxIndex),
        track: 'prescriptive_zone2',
        startedAt: now,
        endedAt: now,
        dateKey: localDateKey(now),
        durationSec: 0,
        targetDurationSec: prefs.targetDurationMin * 60,
        prescribedBoxIndex: boxIndex,
        weekKey,
        z2LowBpm: prefs.z2LowBpm ?? 0,
        z2HighBpm: prefs.z2HighBpm ?? 0,
        startBpm: null,
        avgBpm: null,
        minBpm: null,
        peakBpm: null,
        endBpm: null,
        timeBelowZoneSec: 0,
        timeInZoneSec: 0,
        timeAboveZoneSec: 0,
        timeDropoutSec: 0,
        pctInZone: 0,
        firstHalfAvgBpm: null,
        secondHalfAvgBpm: null,
        hrDriftBpm: null,
        hrAtStopBpm: null,
        hrAfter60sBpm: null,
        hrr60DropBpm: null,
        avgBreathsPerMin: null,
        breathConfidence: null,
        micSource: null,
        contactQuality: 'unknown',
        rrAvailable: false,
        completedPrescription: true,
        manual: true,
      };
      await upsertZone2Session(record);
    }
    scheduleLiveLogSync();
    await refresh();
  }

  function applySuggestion(): void {
    const bounds = suggestZoneBounds(prefs);
    if (!bounds) {
      setStatus('Enter age or max HR, and resting HR for the Karvonen helper.');
      return;
    }
    persistPrefs({ ...prefs, z2LowBpm: bounds.low, z2HighBpm: bounds.high });
    setStatus('Suggested bounds filled. Fine-tune them with the nasal or talk test.');
  }

  const live = phase === 'live' || phase === 'paused';
  const band = snap?.dropout ? 'dropout' : snap?.band ?? 'wait';
  const pace = formatPace(
    paceMinutes(distanceMeters, snap?.elapsedSec ?? 0, prefs.paceUnit),
    prefs.paceUnit,
  );
  const backMeters =
    returnMode && startPoint && currentPoint
      ? Math.round(returnDistanceMeters(outbound, currentPoint, startPoint))
      : null;

  return (
    <div className="z2-page">
      <div className="container z2-shell">
        <header className="z2-head" data-done={weekDone ? 'true' : 'false'}>
          <p className="z2-kicker">Suggested Prescriptive Practice</p>
          <h1>Zone 2 aerobic</h1>
          <p className="z2-status" data-done={weekDone ? 'true' : 'false'}>
            {weekDone
              ? `${checked}/${prefs.weeklyTarget} completed this week`
              : `not done · ${checked}/${prefs.weeklyTarget} completed this week`}
          </p>
        </header>

        {!live && phase !== 'cooldown' && phase !== 'review' && (
          <>
            <ol className="z2-boxes" aria-label="Weekly Zone 2 sessions">
              {boxes.map((box) => (
                <li key={box.index}>
                  <button
                    type="button"
                    className="z2-box"
                    data-done={box.done ? 'true' : 'false'}
                    onClick={() => {
                      if (!box.done) void toggleManual(box.index, null);
                      else if (box.manual) void toggleManual(box.index, box.sessionId);
                    }}
                  >
                    <span className="z2-box-mark">{box.done ? '✓' : box.index + 1}</span>
                    <span className="z2-box-label">
                      {box.done
                        ? box.manual
                          ? 'Manual'
                          : `${box.dateKey ?? ''} · ${formatMmSs(box.durationSec ?? 0)} · ${formatPct(box.pctInZone ?? 0)}`
                        : 'Not done'}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="z2-note">
              A box turns green after a sensor session of at least {prefs.targetDurationMin} min with{' '}
              {formatPct(prefs.pctInZoneThreshold)} of accounted time inside your exact Zone 2 bounds.
              Tap an empty box to mark it manually. Manual checks stay out of the sensor baselines.
            </p>

            <div className="z2-actions">
              <button type="button" className="z2-primary" onClick={beginSession}>
                Begin Zone 2
              </button>
              <button type="button" className="z2-secondary" onClick={() => setSettingsOpen((v) => !v)}>
                {settingsOpen ? 'Hide settings' : 'Zone 2 settings'}
              </button>
            </div>

            <label className="z2-check">
              <input
                type="checkbox"
                checked={!prefs.gpsPreferred}
                onChange={(e) => persistPrefs({ ...prefs, gpsPreferred: !e.target.checked })}
              />
              Indoor / No GPS
            </label>

            <div className="z2-sensor-row">
              <button
                type="button"
                className="z2-secondary"
                disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
                onClick={() =>
                  sensors.hrStatus === 'connected' ? sensors.disconnectHr() : void sensors.connectHr()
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
                className="z2-secondary"
                onClick={() => void sensors.toggleMic('standard')}
              >
                {sensors.micActive ? 'Breath mic on' : 'Turn mic on'}
              </button>
            </div>
            <p className="z2-note">
              Powerbeats Pro 2: ensure Heart Rate Sensor is enabled, then double-press and hold the
              “b” button on either earbud to advertise Powerbeats HR. Pairing heart rate to this
              browser can disconnect the earbuds’ audio link to the phone.
            </p>
            {sensors.hrError && <p className="z2-note">{sensors.hrError}</p>}
            {status && <p className="z2-note">{status}</p>}

            {settingsOpen && (
              <section ref={settingsSectionRef} className="z2-settings" aria-label="Zone 2 settings">
                <label>
                  Sessions this week
                  <NumericDraftInput
                    min={2}
                    max={6}
                    value={prefs.weeklyTarget}
                    onCommit={(next) => {
                      if (next !== null) persistPrefs({ ...prefs, weeklyTarget: next });
                    }}
                  />
                </label>
                <fieldset>
                  <legend>Session length</legend>
                  <div className="z2-pills">
                    {DURATIONS.map((min) => (
                      <button
                        key={min}
                        type="button"
                        aria-pressed={prefs.targetDurationMin === min}
                        onClick={() => persistPrefs({ ...prefs, targetDurationMin: min })}
                      >
                        {min} min
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="z2-bounds">
                  <label>
                    Zone low
                    <span className="z2-stepper">
                      <button
                        type="button"
                        onClick={() =>
                          persistPrefs({
                            ...prefs,
                            z2LowBpm: (prefs.z2LowBpm ?? 120) - 1,
                          })
                        }
                      >
                        −1
                      </button>
                      <NumericDraftInput
                        min={40}
                        max={220}
                        allowEmpty
                        placeholder="e.g. 120"
                        value={prefs.z2LowBpm}
                        onCommit={(next) => persistPrefs({ ...prefs, z2LowBpm: next })}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          persistPrefs({
                            ...prefs,
                            z2LowBpm: (prefs.z2LowBpm ?? 120) + 1,
                          })
                        }
                      >
                        +1
                      </button>
                    </span>
                  </label>
                  <label>
                    Zone high
                    <span className="z2-stepper">
                      <button
                        type="button"
                        onClick={() =>
                          persistPrefs({
                            ...prefs,
                            z2HighBpm: (prefs.z2HighBpm ?? 140) - 1,
                          })
                        }
                      >
                        −1
                      </button>
                      <NumericDraftInput
                        min={40}
                        max={220}
                        allowEmpty
                        placeholder="e.g. 138"
                        value={prefs.z2HighBpm}
                        onCommit={(next) => persistPrefs({ ...prefs, z2HighBpm: next })}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          persistPrefs({
                            ...prefs,
                            z2HighBpm: (prefs.z2HighBpm ?? 140) + 1,
                          })
                        }
                      >
                        +1
                      </button>
                    </span>
                  </label>
                </div>
                <p className="z2-note">
                  Manual bounds are the ones the session uses. The helper below is a non-medical
                  starting point. Fine-tune with nasal breathing or the talk test.
                </p>
                <div className="z2-helper">
                  <label>
                    Age
                    <NumericDraftInput
                      min={10}
                      max={100}
                      allowEmpty
                      placeholder="e.g. 40"
                      value={prefs.age}
                      onCommit={(next) => persistPrefs({ ...prefs, age: next })}
                    />
                  </label>
                  <label>
                    Resting HR
                    <NumericDraftInput
                      min={30}
                      max={120}
                      allowEmpty
                      placeholder="e.g. 60"
                      value={prefs.restingHr}
                      onCommit={(next) => persistPrefs({ ...prefs, restingHr: next })}
                    />
                  </label>
                  <label>
                    Max HR
                    <NumericDraftInput
                      min={100}
                      max={230}
                      allowEmpty
                      placeholder="optional"
                      value={prefs.maxHr}
                      onCommit={(next) => persistPrefs({ ...prefs, maxHr: next })}
                    />
                  </label>
                  <div className="z2-pills">
                    <button
                      type="button"
                      aria-pressed={prefs.estimator === 'karvonen'}
                      onClick={() => persistPrefs({ ...prefs, estimator: 'karvonen' })}
                    >
                      Karvonen 60–70%
                    </button>
                    <button
                      type="button"
                      aria-pressed={prefs.estimator === 'hrmax'}
                      onClick={() => persistPrefs({ ...prefs, estimator: 'hrmax' })}
                    >
                      65–75% HRmax
                    </button>
                  </div>
                  <button type="button" className="z2-secondary" onClick={applySuggestion}>
                    Fill suggested bounds
                  </button>
                </div>
                <label>
                  In-zone threshold
                  <NumericDraftInput
                    min={50}
                    max={100}
                    value={Math.round(prefs.pctInZoneThreshold * 100)}
                    onCommit={(next) => {
                      if (next !== null) persistPrefs({ ...prefs, pctInZoneThreshold: next / 100 });
                    }}
                  />
                </label>
                <label>
                  Steady breath ceiling (br/min)
                  <NumericDraftInput
                    min={6}
                    max={40}
                    value={prefs.breathPaceMax}
                    onCommit={(next) => {
                      if (next !== null) persistPrefs({ ...prefs, breathPaceMax: next });
                    }}
                  />
                </label>
                <fieldset>
                  <legend>Breath indicators</legend>
                  <div className="z2-pills">
                    {BREATH_CUE_STYLES.map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        aria-pressed={prefs.breathCueStyle === style.id}
                        onClick={() => persistPrefs({ ...prefs, breathCueStyle: style.id })}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                  {prefs.breathCueStyle !== 'off' && (
                    <>
                      <div className="z2-pills">
                        {BREATH_COUNTS.map((count) => (
                          <button
                            key={count}
                            type="button"
                            aria-pressed={prefs.breathCount === count}
                            onClick={() => persistPrefs({ ...prefs, breathCount: count })}
                          >
                            {count}
                            {prefs.breathPaceMode === 'heart' ? '♥' : 's'}
                          </button>
                        ))}
                      </div>
                      <div className="z2-pills">
                        {(['fixed', 'heart'] as Zone2BreathPaceMode[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={prefs.breathPaceMode === mode}
                            onClick={() => persistPrefs({ ...prefs, breathPaceMode: mode })}
                          >
                            {mode === 'fixed' ? 'Fixed' : 'Heart ♥'}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </fieldset>
                <fieldset>
                  <legend>Eyes-free cues</legend>
                  <div className="z2-pills">
                    {(['chimes', 'voice', 'off'] as Zone2CueMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={prefs.cueMode === mode}
                        onClick={() => persistPrefs({ ...prefs, cueMode: mode })}
                      >
                        {mode === 'chimes' ? 'Chimes' : mode === 'voice' ? 'Voice' : 'Off'}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Star Synth</legend>
                  <div className="z2-pills">
                    {AUDIO_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={prefs.audioMode === mode.id}
                        onClick={() => persistPrefs({ ...prefs, audioMode: mode.id })}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label>
                  Star Synth volume
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(prefs.synthVolume * 100)}
                    onChange={(e) =>
                      persistPrefs({ ...prefs, synthVolume: Number(e.target.value) / 100 })
                    }
                  />
                </label>
                <label className="z2-check">
                  <input
                    type="checkbox"
                    checked={prefs.hrOnlyFallback}
                    onChange={(e) => persistPrefs({ ...prefs, hrOnlyFallback: e.target.checked })}
                  />
                  Keep Star Synth active on HR lock if wind obscures mic
                </label>
                <fieldset>
                  <legend>Halfway turnaround</legend>
                  <div className="z2-pills">
                    <button
                      type="button"
                      aria-pressed={prefs.turnaroundRatio === 0.5}
                      onClick={() => persistPrefs({ ...prefs, turnaroundRatio: 0.5 })}
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      aria-pressed={prefs.turnaroundRatio === 0.48}
                      onClick={() => persistPrefs({ ...prefs, turnaroundRatio: 0.48 })}
                    >
                      48%
                    </button>
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Pace</legend>
                  <div className="z2-pills">
                    <button
                      type="button"
                      aria-pressed={prefs.paceUnit === 'mi'}
                      onClick={() => persistPrefs({ ...prefs, paceUnit: 'mi' })}
                    >
                      min/mi
                    </button>
                    <button
                      type="button"
                      aria-pressed={prefs.paceUnit === 'km'}
                      onClick={() => persistPrefs({ ...prefs, paceUnit: 'km' })}
                    >
                      min/km
                    </button>
                  </div>
                </fieldset>
                <label className="z2-check">
                  <input
                    type="checkbox"
                    checked={prefs.strictInZoneCountdown}
                    onChange={(e) =>
                      persistPrefs({ ...prefs, strictInZoneCountdown: e.target.checked })
                    }
                  />
                  Strict in-zone countdown
                </label>
              </section>
            )}

            <nav className="z2-deck" aria-label="Other practice tracks">
              <Link to="/">Card 0 · Breath</Link>
              <Link to="/practice">26 &amp; 2 deck</Link>
            </nav>
          </>
        )}

        {live && snap && (
          <section className="z2-live" data-band={band} aria-live="polite">
            <Zone2Starfield
              starsEarned={starsEarned}
              locked={lock.locked}
              dropout={snap.dropout}
              beatPhase={beatPhase}
              compact
            />
            <p className="z2-lock" data-kind={lock.kind}>
              {snap.dropout ? 'Adjust Pace' : lock.label}
            </p>
            <p className="z2-bpm">{snap.bpm ?? '—'}</p>
            <p className="z2-bpm-unit">bpm</p>
            <div className="z2-gauge" aria-hidden="true">
              <span className="z2-gauge-low">{prefs.z2LowBpm}</span>
              <span className="z2-gauge-track">
                <span
                  className="z2-gauge-needle"
                  style={{
                    left: `${needlePct(snap.bpm, prefs.z2LowBpm, prefs.z2HighBpm)}%`,
                  }}
                />
              </span>
              <span className="z2-gauge-high">{prefs.z2HighBpm}</span>
            </div>
            <p className="z2-coach">{bandCopy(snap.band, snap.dropout)}</p>
            <p className="z2-stars">Stars noted {starsEarned}</p>
            <div className="z2-timers">
              <div>
                <span>Elapsed</span>
                <strong>
                  {formatMmSs(snap.elapsedSec)} / {prefs.targetDurationMin}:00
                </strong>
              </div>
              <div>
                <span>In Zone 2</span>
                <strong>
                  {formatMmSs(snap.timeInZoneSec)} · {formatPct(snap.pctInZone)}
                </strong>
              </div>
              {prefs.strictInZoneCountdown && (
                <div>
                  <span>In-zone left</span>
                  <strong>{formatMmSs(snap.inZoneCountdownSec)}</strong>
                </div>
              )}
              <div>
                <span>{returnMode ? 'Heading Back' : 'Outbound'}</span>
                <strong>
                  {Math.round(distanceMeters)} m · {pace}
                </strong>
              </div>
            </div>
            {backMeters !== null && (
              <p className="z2-note">
                {backMeters} m back to start
                {headingDeg !== null ? ` · bearing ${Math.round((headingDeg + 360) % 360)}°` : ''}
              </p>
            )}
            {routeNote && <p className="z2-note">{routeNote}</p>}
            <p className="z2-breath" data-steady={lock.breathSteady ? 'true' : 'false'}>
              {prefs.breathCueStyle !== 'off'
                ? `${pacerPhase === 'inhale' ? 'Inhale' : 'Exhale'} · `
                : ''}
              Breath {liveBreaths ?? '—'} br/min
              {breathConfidence ? ` · ${breathConfidence}` : ''}
              {sensors.micActive ? '' : ' · mic off'}
            </p>
            <div className="z2-actions">
              <button type="button" className="z2-secondary" onClick={() => setShowMap((v) => !v)}>
                {showMap ? 'Hide map' : 'Show map'}
              </button>
              <button type="button" className="z2-secondary" onClick={() => setPocket(true)}>
                Pocket / Dim Starfield
              </button>
              {phase === 'live' ? (
                <button type="button" className="z2-secondary" onClick={pauseSession}>
                  Pause
                </button>
              ) : (
                <button type="button" className="z2-primary" onClick={resumeSession}>
                  Resume
                </button>
              )}
              <button type="button" className="z2-primary" onClick={endSession}>
                End session
              </button>
            </div>
            {showMap && (
              <Zone2RouteMap
                start={startPoint}
                outbound={outbound}
                returning={returning}
                turnaround={turnaroundPoint}
                current={currentPoint}
                headingDeg={headingDeg}
              />
            )}
          </section>
        )}

        {phase === 'cooldown' && (
          <section className="z2-live">
            <p className="z2-kicker">Optional cooldown</p>
            <h2>60s standing or seated</h2>
            <p className="z2-bpm">{cooldownLeft}</p>
            <p className="z2-note">
              Heart-rate recovery over 60 seconds is stored only if you finish this countdown.
            </p>
            <div className="z2-actions">
              <button type="button" className="z2-secondary" onClick={skipCooldown}>
                Skip cooldown
              </button>
            </div>
          </section>
        )}

        {phase === 'review' && (
          <section className="z2-live">
            <h2>Save this Zone 2 session</h2>
            <p className="z2-note">
              {snap
                ? `${formatMmSs(snap.elapsedSec)} · ${formatPct(snap.pctInZone)} in zone · drift ${
                    pendingTotalsRef.current?.hrDriftBpm?.toFixed(1) ?? '—'
                  } bpm`
                : 'Ready to save.'}
            </p>
            <div className="z2-actions">
              <button
                type="button"
                className="z2-primary"
                onClick={() => void saveSession({ hrAfter60sBpm: hrAfterRef.current })}
              >
                Save session
              </button>
            </div>
          </section>
        )}
      </div>
      {pocket && live && snap && (
        <Zone2Pocket
          bpm={snap.bpm}
          elapsedLabel={formatMmSs(snap.elapsedSec)}
          starsEarned={starsEarned}
          locked={lock.locked}
          dropout={snap.dropout}
          beatPhase={beatPhase}
          onUnlock={() => setPocket(false)}
        />
      )}
    </div>
  );
}

function needlePct(bpm: number | null, low: number | null, high: number | null): number {
  if (bpm === null || low === null || high === null) return 50;
  const span = Math.max(20, high - low + 20);
  const min = low - 10;
  return Math.min(100, Math.max(0, ((bpm - min) / span) * 100));
}
