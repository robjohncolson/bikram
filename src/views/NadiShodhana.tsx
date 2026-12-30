import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BreathCalibration } from '../components/BreathCalibration';
import { CandleFlame } from '../components/CandleFlame';
import { CardTrace } from '../components/CardTrace';
import { createWakeLock, nadiSnapshotAt } from '../pacer';
import type { NadiNostril, NadiPhase, WakeLock } from '../pacer';
import { summarizeBreaths, summarizeHeartRate, useSensors } from '../sensors';
import type { EntropySourceKind } from '../sensors';
import { localDateKey } from '../storage';
import type { BreathEvent, CardHit, HeartRateSample } from '../storage';
import './NadiShodhana.css';

type NadiAudioMode = 'chimes' | 'swell' | 'silent';

const STORAGE_KEY = 'bikram-nadi-v1';
const IMMERSE_DELAY_MS = 3200;

interface NadiPrefs {
  countSec: 4 | 6 | 8;
  holdSec: 0 | 2 | 4;
  audioMode: NadiAudioMode;
}

const DEFAULT_PREFS: NadiPrefs = {
  countSec: 6,
  holdSec: 0,
  audioMode: 'chimes',
};

function restorePrefs(): NadiPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<NadiPrefs>;
    return {
      countSec: p.countSec === 4 || p.countSec === 8 ? p.countSec : 6,
      holdSec: p.holdSec === 2 || p.holdSec === 4 ? p.holdSec : 0,
      audioMode: p.audioMode === 'swell' || p.audioMode === 'silent' ? p.audioMode : 'chimes',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

const ENTROPY_LABEL: Record<EntropySourceKind, string> = {
  crypto: 'Hardware RNG',
  mic: 'Mic acoustics',
  motion: 'Accelerometer',
  'hr-timing': 'HR timing',
};

export function NadiShodhana() {
  const sensors = useSensors();
  const { refreshMics, subscribeHrPackets, subscribeBreathFrames } = sensors;
  const [prefs, setPrefs] = useState<NadiPrefs>(restorePrefs);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [immersed, setImmersed] = useState(false);
  const [sessionTrace, setSessionTrace] = useState<CardHit | null>(null);

  const lockRef = useRef<WakeLock | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const prefsRef = useRef<NadiPrefs>(prefs);
  prefsRef.current = prefs;
  const lastStepKeyRef = useRef<string>('');
  const startWallRef = useRef<number>(0);
  const baseElapsedRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);
  elapsedRef.current = elapsedSec;
  const runningRef = useRef(running);
  runningRef.current = running;
  const sessionStartedAtRef = useRef<number>(0);
  const sessionHrRef = useRef<HeartRateSample[]>([]);
  const sessionBreathRef = useRef<BreathEvent[]>([]);
  const micSourceRef = useRef(sensors.micSource);
  micSourceRef.current = sensors.micSource;
  const micActiveRef = useRef(sensors.micActive);
  micActiveRef.current = sensors.micActive;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // storage optional
    }
  }, [prefs]);

  useEffect(() => {
    if (settingsOpen) void refreshMics();
  }, [settingsOpen, refreshMics]);

  const playTransitionCue = useCallback(
    (phase: NadiPhase, nostril: NadiNostril, durationSec: number) => {
      const mode = prefsRef.current.audioMode;
      if (mode === 'silent') return;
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
    return () => {
      lock.dispose();
      if (typeof document !== 'undefined') document.body.dataset.trataka = '';
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  // Subscribe to shared HR packets & breath frames for session trace
  useEffect(() => {
    const unsubHr = subscribeHrPackets((pkt) => {
      if (!runningRef.current) return;
      const tSec = Math.max(0, Math.round(elapsedRef.current * 10) / 10);
      sessionHrRef.current.push({
        tSec,
        bpm: pkt.bpm,
        ...(pkt.rrMs.length > 0 ? { rrMs: pkt.rrMs } : {}),
      });
    });

    const unsubBreath = subscribeBreathFrames((frame) => {
      if (!runningRef.current || !frame.triggered) return;
      const ev = frame.triggered;
      sessionBreathRef.current.push({
        tSec: Math.max(0, Math.round(elapsedRef.current * 100) / 100),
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

  // Continuous pacing timer
  useEffect(() => {
    if (!running) return;
    startWallRef.current = performance.now() / 1000;
    let raf = 0;
    const tick = () => {
      const next = baseElapsedRef.current + (performance.now() / 1000 - startWallRef.current);
      setElapsedSec(next);
      elapsedRef.current = next;
      const snap = nadiSnapshotAt(next, {
        countSec: prefsRef.current.countSec,
        holdSec: prefsRef.current.holdSec,
      });
      const stepKey = `${snap.round}-${snap.stepIndex}`;
      if (stepKey !== lastStepKeyRef.current) {
        lastStepKeyRef.current = stepKey;
        playTransitionCue(snap.phase, snap.nostril, snap.durationSec);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, playTransitionCue]);

  const buildSessionTrace = useCallback((durationSec: number) => {
    const hrSamples = sessionHrRef.current;
    const breathEvents = sessionBreathRef.current;
    const hasTelemetry = hrSamples.length > 0 || breathEvents.length > 0;
    if (durationSec < 10 && !hasTelemetry) return null;

    const cycleLen = prefsRef.current.countSec * 4 + prefsRef.current.holdSec * 2;
    const segments = [
      {
        index: 0,
        label: 'Nadi Shodhana',
        kind: 'set',
        startSec: 0,
        endSec: Math.max(1, Math.round(durationSec)),
        recommendedBreaths: Math.max(1, Math.round((durationSec / cycleLen) * 2)),
        breathSec: prefsRef.current.countSec * 2 + prefsRef.current.holdSec,
        isPulse: false,
      },
    ];
    const completedAt = Date.now();
    const hrSummary = hrSamples.length > 0 ? summarizeHeartRate(hrSamples, segments) : undefined;
    const breathSummary =
      micActiveRef.current || breathEvents.length > 0
        ? summarizeBreaths(breathEvents, segments, {
            micSource: micSourceRef.current,
            cueGated: false,
          })
        : undefined;

    const trace: CardHit = {
      id: 'nadi-session',
      runId: 'nadi',
      dateKey: localDateKey(completedAt),
      startedAt: sessionStartedAtRef.current || completedAt - durationSec * 1000,
      completedAt,
      durationSec: Math.max(1, Math.round(durationSec)),
      poseId: 'nadi-shodhana',
      poseOrder: 0,
      sets: 1,
      pace: 6,
      mode: 'card',
      segments,
      ...(hrSamples.length > 0 ? { hrSamples: [...hrSamples], hrSummary } : {}),
      ...(breathSummary ? { breathEvents: [...breathEvents], breathSummary } : {}),
    };
    return trace;
  }, []);

  const toggleRun = useCallback(() => {
    if (runningRef.current) {
      baseElapsedRef.current += performance.now() / 1000 - startWallRef.current;
      setElapsedSec(baseElapsedRef.current);
      setSessionTrace(buildSessionTrace(baseElapsedRef.current));
      setRunning(false);
    } else {
      if (baseElapsedRef.current === 0) {
        sessionStartedAtRef.current = Date.now();
        sessionHrRef.current = [];
        sessionBreathRef.current = [];
      }
      setSessionTrace(null);
      setSettingsOpen(false);
      setRunning(true);
    }
  }, [buildSessionTrace]);

  const resetSession = useCallback(() => {
    setRunning(false);
    baseElapsedRef.current = 0;
    lastStepKeyRef.current = '';
    sessionHrRef.current = [];
    sessionBreathRef.current = [];
    setSessionTrace(null);
    setElapsedSec(0);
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

  const snap = useMemo(
    () => nadiSnapshotAt(elapsedSec, { countSec: prefs.countSec, holdSec: prefs.holdSec }),
    [elapsedSec, prefs.countSec, prefs.holdSec],
  );

  const breathSync: 'neutral' | 'aligned' | 'counter' =
    running &&
    (sensors.breathLiveState === 'inhaling' || sensors.breathLiveState === 'exhaling') &&
    (snap.phase === 'inhale' || snap.phase === 'exhale')
      ? (sensors.breathLiveState === 'inhaling' && snap.phase === 'inhale') ||
        (sensors.breathLiveState === 'exhaling' && snap.phase === 'exhale')
        ? 'aligned'
        : 'counter'
      : 'neutral';

  const hrPeriodSec =
    sensors.liveBpm !== null && sensors.liveBpm >= 35 && sensors.liveBpm <= 220
      ? 60 / sensors.liveBpm
      : null;

  const canReconnectHr =
    sensors.hadHrConnection &&
    (sensors.hrStatus === 'disconnected' || sensors.hrStatus === 'error');

  return (
    <div
      className="ns-page"
      data-sync={breathSync}
      data-immersed={immersed ? 'true' : undefined}
    >
      <div className="ns-sync-wash" data-sync={breathSync} aria-hidden="true" />

      <div className="ns-shell">
        <header className="ns-top">
          <div>
            <p className="eyebrow">Trataka · Alternate Nostril</p>
            <h1 className="ns-title">Nadi Shodhana</h1>
          </div>
          <div className="ns-top-right">
            {running && <span className="ns-round">Round {snap.round}</span>}
            {sensors.hrStatus === 'connected' && sensors.liveBpm !== null && (
              <span className="ns-bpm-pill">{sensors.liveBpm} bpm</span>
            )}
            {canReconnectHr && (
              <button
                type="button"
                className="ns-reconnect-btn"
                onClick={() => void sensors.connectHr()}
              >
                Reconnect HR
              </button>
            )}
            <button
              type="button"
              className="ns-toggle"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              Settings &amp; sensors
            </button>
          </div>
        </header>

        {settingsOpen && (
          <section className="ns-panel" aria-label="Nadi Shodhana settings and sensors">
            <div className="ns-field">
              <span className="ns-field-label">Breath count</span>
              <div className="ns-pills" role="group" aria-label="Breath count">
                {([4, 6, 8] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={prefs.countSec === n}
                    onClick={() => {
                      resetSession();
                      setPrefs((p) => ({ ...p, countSec: n }));
                    }}
                  >
                    {n} · {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="ns-field">
              <span className="ns-field-label">Top hold (Kumbhaka)</span>
              <div className="ns-pills" role="group" aria-label="Retention hold">
                {([0, 2, 4] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={prefs.holdSec === h}
                    onClick={() => {
                      resetSession();
                      setPrefs((p) => ({ ...p, holdSec: h }));
                    }}
                  >
                    {h === 0 ? 'Off' : `${h}s`}
                  </button>
                ))}
              </div>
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
              </div>
            </div>

            <div className="ns-field ns-field-divider">
              <span className="ns-field-label">Sensors &amp; flame entropy (shared)</span>
              <div className="ns-pills">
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
                  onClick={() => void sensors.toggleMic('standard')}
                >
                  {sensors.micActive ? 'Breath mic On' : 'Breath mic Off'}
                </button>
                {sensors.micActive && (
                  <button type="button" onClick={sensors.flipBreathPolarity}>
                    Swap In/Out
                  </button>
                )}
              </div>
              {sensors.availableMics.length > 0 && (
                <select
                  className="ns-select"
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
              {sensors.hrStatus === 'connected' && sensors.hrDeviceName && (
                <p className="ns-note">{sensors.hrDeviceName} connected · tap HR button to disconnect.</p>
              )}
              {sensors.hrError && <p className="ns-note">{sensors.hrError}</p>}
              {sensors.micActive && sensors.micLabel && <p className="ns-note">Mic: {sensors.micLabel}</p>}
              {sensors.micError && <p className="ns-note">{sensors.micError}</p>}
              <BreathCalibration tone="stage" />
              <p className="ns-note">
                Entropy sources: {sensors.activeEntropySources.map((s) => ENTROPY_LABEL[s]).join(' · ')}
              </p>
            </div>
          </section>
        )}

        <main className="ns-stage">
          <div className="ns-flame-box">
            {hrPeriodSec !== null && running && (
              <div
                className="ns-hr-halo"
                style={{ '--hr-period': `${hrPeriodSec.toFixed(3)}s` } as React.CSSProperties}
                aria-hidden="true"
              />
            )}
            <CandleFlame
              entropy={sensors.entropy}
              plannedPhase={running ? snap.phase : 'rest'}
              activeNostril={running ? snap.nostril : 'both'}
              phaseProgress={running ? snap.phaseProgress : 0}
              breathSync={breathSync}
              liveBpm={sensors.hrStatus === 'connected' ? sensors.liveBpm : null}
              breathDraft={sensors.breathDraft}
              paused={!running && elapsedSec > 0}
              size={340}
            />
          </div>

          <div className="ns-readout">
            <p className="ns-phase-label">
              {running || elapsedSec > 0 ? snap.label : 'Soften your gaze on the candle core'}
            </p>
            <div className="ns-pips" aria-hidden="true">
              {Array.from({ length: snap.durationSec }, (_, i) => (
                <span
                  key={i}
                  className={
                    'ns-pip' + (running && i <= snap.beatInStep ? ' is-on' : '')
                  }
                />
              ))}
            </div>
            {breathSync !== 'neutral' && (
              <p className="ns-sync-note" data-sync={breathSync}>
                {breathSync === 'aligned' ? 'Breath in sync' : 'Breath reversed'}
              </p>
            )}
          </div>

          {!running && sessionTrace && (
            <div className="ns-trace-wrap">
              <CardTrace hit={sessionTrace} label={`Nadi Shodhana · Round ${snap.round}`} />
            </div>
          )}
        </main>

        <footer className="ns-controls">
          <button type="button" className="ns-primary" onClick={toggleRun}>
            {running ? 'Pause' : elapsedSec > 0 ? 'Resume' : 'Begin'}
          </button>
          {elapsedSec > 0 && (
            <button type="button" className="ns-secondary" onClick={resetSession}>
              Reset
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
