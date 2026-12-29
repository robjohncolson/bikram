import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CandleFlame } from '../components/CandleFlame';
import { createWakeLock, nadiSnapshotAt } from '../pacer';
import type { NadiNostril, NadiPhase, WakeLock } from '../pacer';
import {
  createHeartRateClient,
  createMicBreathProbe,
  createPhysicalEntropySource,
  isLikelyBluetoothMic,
  isWebBluetoothSupported,
  listAudioInputs,
} from '../sensors';
import type {
  AudioInputDevice,
  BreathLiveState,
  EntropySourceKind,
  HeartRateClient,
  HrSensorStatus,
  MicBreathProbe,
} from '../sensors';
import './NadiShodhana.css';

type NadiAudioMode = 'chimes' | 'swell' | 'silent';

const STORAGE_KEY = 'bikram-nadi-v1';

interface NadiPrefs {
  countSec: 4 | 6 | 8;
  holdSec: 0 | 2 | 4;
  audioMode: NadiAudioMode;
  preferredMicId?: string;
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
      preferredMicId: typeof p.preferredMicId === 'string' ? p.preferredMicId : undefined,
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
  const [prefs, setPrefs] = useState<NadiPrefs>(restorePrefs);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Sensors
  const [btSupported, setBtSupported] = useState(false);
  const [hrStatus, setHrStatus] = useState<HrSensorStatus>('idle');
  const [hrDeviceName, setHrDeviceName] = useState('');
  const [hrError, setHrError] = useState('');
  const [liveBpm, setLiveBpm] = useState<number | null>(null);

  const [micActive, setMicActive] = useState(false);
  const [micLabel, setMicLabel] = useState('');
  const [micError, setMicError] = useState('');
  const [availableMics, setAvailableMics] = useState<AudioInputDevice[]>([]);
  const [breathLiveState, setBreathLiveState] = useState<BreathLiveState | null>(null);
  const [breathDraft, setBreathDraft] = useState(0);
  const [activeEntropy, setActiveEntropy] = useState<EntropySourceKind[]>(['crypto']);

  const entropyRef = useRef(createPhysicalEntropySource());
  const hrClientRef = useRef<HeartRateClient | null>(null);
  const micProbeRef = useRef<MicBreathProbe | null>(null);
  const micActiveRef = useRef(false);
  micActiveRef.current = micActive;
  const lockRef = useRef<WakeLock | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const prefsRef = useRef<NadiPrefs>(prefs);
  prefsRef.current = prefs;
  const lastStepKeyRef = useRef<string>('');
  const startWallRef = useRef<number>(0);
  const baseElapsedRef = useRef<number>(0);
  const runningRef = useRef(running);
  runningRef.current = running;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // storage optional
    }
  }, [prefs]);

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

  // Initialize entropy motion listener, Wake Lock, HR client, and breath mic
  useEffect(() => {
    const entropy = entropyRef.current;
    const detachMotion = entropy.attachMotionListener();

    const lock = createWakeLock();
    lockRef.current = lock;

    const supported = isWebBluetoothSupported();
    setBtSupported(supported);
    if (!supported) setHrStatus('unsupported');

    const hrClient = createHeartRateClient({
      onStatus: (status, detail) => {
        setHrStatus(status);
        if (status === 'error' && detail) setHrError(detail);
        else if (status === 'connected' || status === 'idle') setHrError('');
        if (status === 'idle' || status === 'disconnected') setLiveBpm(null);
      },
      onPacket: (pkt) => {
        setLiveBpm(pkt.bpm);
        entropy.pushTimingEntropy(pkt.receivedAt, pkt.bpm);
      },
    });
    hrClientRef.current = hrClient;

    const micProbe = createMicBreathProbe({
      onFrame: (next) => {
        setBreathLiveState(next.liveState);
        entropy.pushAudioEntropy(next.levelDb, next.centroidHz);
        const draft =
          next.liveState === 'exhaling' || next.liveState === 'inhaling'
            ? Math.min(1, next.snrDb / 18)
            : 0;
        setBreathDraft(draft);
      },
      onError: (msg) => {
        setMicError(msg);
        setMicActive(false);
        setBreathLiveState(null);
        setBreathDraft(0);
      },
    });
    micProbeRef.current = micProbe;

    const entropyPoll = setInterval(() => {
      setActiveEntropy(entropy.getActiveSources());
    }, 1500);

    return () => {
      clearInterval(entropyPoll);
      detachMotion();
      lock.dispose();
      hrClient.disconnect();
      micProbe.stop();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (running) lockRef.current?.acquire();
    else lockRef.current?.release();
  }, [running]);

  // Continuous pacing timer
  useEffect(() => {
    if (!running) return;
    startWallRef.current = performance.now() / 1000;
    let raf = 0;
    const tick = () => {
      const next = baseElapsedRef.current + (performance.now() / 1000 - startWallRef.current);
      setElapsedSec(next);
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

  const toggleRun = useCallback(() => {
    if (runningRef.current) {
      baseElapsedRef.current += performance.now() / 1000 - startWallRef.current;
      setElapsedSec(baseElapsedRef.current);
      setRunning(false);
    } else {
      setSettingsOpen(false);
      setRunning(true);
    }
  }, []);

  const resetSession = useCallback(() => {
    setRunning(false);
    baseElapsedRef.current = 0;
    lastStepKeyRef.current = '';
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

  const refreshMics = useCallback(async () => {
    try {
      const inputs = await listAudioInputs();
      setAvailableMics(inputs);
      return inputs;
    } catch {
      return [] as AudioInputDevice[];
    }
  }, []);

  useEffect(() => {
    if (settingsOpen) void refreshMics();
  }, [settingsOpen, refreshMics]);

  const startMicWithDevice = useCallback(
    async (deviceId?: string) => {
      const probe = micProbeRef.current;
      if (!probe) return;
      setMicError('');
      try {
        const inputs = await refreshMics();
        const preferred = deviceId ?? prefsRef.current.preferredMicId;
        const candidate =
          (preferred ? inputs.find((d) => d.deviceId === preferred) : undefined) ??
          inputs.find((d) => isLikelyBluetoothMic(d.label) && d.deviceId !== 'communications') ??
          inputs.find((d) => !d.likelyBluetooth && d.deviceId && d.deviceId !== 'default');
        const info = await probe.start({ deviceId: candidate?.deviceId, mode: 'standard' });
        const unlocked = await refreshMics();
        const matched = unlocked.find(
          (d) => d.label === info.label && d.deviceId !== 'default' && d.deviceId !== 'communications',
        );
        if (deviceId || (!prefsRef.current.preferredMicId && matched?.deviceId)) {
          setPrefs((p) => ({ ...p, preferredMicId: deviceId ?? matched?.deviceId }));
        }
        setMicLabel(info.label);
        setMicActive(true);
      } catch {
        setMicActive(false);
        setBreathLiveState(null);
        setBreathDraft(0);
      }
    },
    [refreshMics],
  );

  const toggleBreathMic = useCallback(async () => {
    if (micActiveRef.current) {
      micProbeRef.current?.stop();
      setMicActive(false);
      setMicLabel('');
      setBreathLiveState(null);
      setBreathDraft(0);
      return;
    }
    await startMicWithDevice();
  }, [startMicWithDevice]);

  const handleSelectMic = useCallback(
    async (deviceId: string) => {
      setPrefs((p) => ({ ...p, preferredMicId: deviceId || undefined }));
      if (micActiveRef.current) await startMicWithDevice(deviceId || undefined);
    },
    [startMicWithDevice],
  );

  const connectHr = useCallback(async () => {
    setHrError('');
    try {
      const info = await hrClientRef.current?.connect();
      if (info) setHrDeviceName(info.deviceName);
    } catch {
      // handled by onStatus
    }
  }, []);

  const disconnectHr = useCallback(() => {
    hrClientRef.current?.disconnect();
    setHrDeviceName('');
    setLiveBpm(null);
  }, []);

  const snap = useMemo(
    () => nadiSnapshotAt(elapsedSec, { countSec: prefs.countSec, holdSec: prefs.holdSec }),
    [elapsedSec, prefs.countSec, prefs.holdSec],
  );

  const breathSync: 'neutral' | 'aligned' | 'counter' =
    running &&
    (breathLiveState === 'inhaling' || breathLiveState === 'exhaling') &&
    (snap.phase === 'inhale' || snap.phase === 'exhale')
      ? (breathLiveState === 'inhaling' && snap.phase === 'inhale') ||
        (breathLiveState === 'exhaling' && snap.phase === 'exhale')
        ? 'aligned'
        : 'counter'
      : 'neutral';

  const hrPeriodSec =
    liveBpm !== null && liveBpm >= 35 && liveBpm <= 220 ? 60 / liveBpm : null;

  return (
    <div className="ns-page" data-sync={breathSync}>
      <div className="ns-sync-wash" data-sync={breathSync} aria-hidden="true" />

      <div className="ns-shell">
        <header className="ns-top">
          <div>
            <p className="eyebrow">Trataka · Alternate Nostril</p>
            <h1 className="ns-title">Nadi Shodhana</h1>
          </div>
          <div className="ns-top-right">
            {running && <span className="ns-round">Round {snap.round}</span>}
            {hrStatus === 'connected' && liveBpm !== null && (
              <span className="ns-bpm-pill">{liveBpm} bpm</span>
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
              <span className="ns-field-label">Sensors &amp; flame entropy</span>
              <div className="ns-pills">
                <button
                  type="button"
                  disabled={!btSupported || hrStatus === 'connecting'}
                  aria-pressed={hrStatus === 'connected'}
                  onClick={() => (hrStatus === 'connected' ? disconnectHr() : void connectHr())}
                >
                  {hrStatus === 'connected'
                    ? `HR · ${liveBpm ?? '—'} bpm`
                    : hrStatus === 'connecting'
                      ? 'Connecting…'
                      : 'Connect HR'}
                </button>
                <button
                  type="button"
                  aria-pressed={micActive}
                  onClick={() => void toggleBreathMic()}
                >
                  {micActive ? 'Breath mic On' : 'Breath mic Off'}
                </button>
                {micActive && (
                  <button type="button" onClick={() => micProbeRef.current?.flipPolarity()}>
                    Swap In/Out
                  </button>
                )}
              </div>
              {availableMics.length > 0 && (
                <select
                  className="ns-select"
                  aria-label="Breath microphone"
                  value={prefs.preferredMicId ?? ''}
                  onChange={(e) => void handleSelectMic(e.target.value)}
                >
                  <option value="">Auto (prefer Powerbeats)</option>
                  {availableMics
                    .filter((d) => d.deviceId !== 'communications')
                    .map((d) => (
                      <option key={d.deviceId || d.label} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                </select>
              )}
              {hrStatus === 'connected' && hrDeviceName && (
                <p className="ns-note">{hrDeviceName} connected · tap HR button to disconnect.</p>
              )}
              {hrError && <p className="ns-note">{hrError}</p>}
              {micActive && micLabel && <p className="ns-note">Mic: {micLabel}</p>}
              {micError && <p className="ns-note">{micError}</p>}
              <p className="ns-note">
                Entropy sources: {activeEntropy.map((s) => ENTROPY_LABEL[s]).join(' · ')}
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
              entropy={entropyRef.current}
              plannedPhase={running ? snap.phase : 'rest'}
              activeNostril={running ? snap.nostril : 'both'}
              phaseProgress={running ? snap.phaseProgress : 0}
              breathSync={breathSync}
              liveBpm={liveBpm}
              breathDraft={breathDraft}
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
