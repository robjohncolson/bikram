import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { clipFor, playClip, silenceVoice, speak } from '../pacer';
import {
  createHeartRateClient,
  createMicBreathProbe,
  isLikelyBluetoothMic,
  isWebBluetoothSupported,
  listAudioInputs,
  summarizeRrIntervals,
} from '../sensors';
import type {
  ActiveTrackInfo,
  AudioInputDevice,
  BreathDetectorFrame,
  BreathProbeEvent,
  BreathProbeMode,
  HeartRateClient,
  HrSensorStatus,
  MicBreathProbe,
  ParsedHeartRatePacket,
} from '../sensors';
import './SensorsWorkbench.css';

const SAMPLE_VOICE_TEXT = 'Posture 1. Standing Deep Breathing Pose.';
const MAX_PACKET_LOG = 20;
const MAX_RR_WINDOW = 40;
const MAX_BREATH_EVENTS = 16;

function dbToPercent(db: number): number {
  return Math.max(0, Math.min(100, ((db + 80) / 80) * 100));
}

function formatBool(v: boolean | undefined): string {
  if (v === undefined) return 'unknown';
  return v ? 'on' : 'off';
}

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function liveStateLabel(state: BreathDetectorFrame['liveState']): string {
  switch (state) {
    case 'calibrating':
      return 'Calibrating…';
    case 'quiet':
      return 'Quiet';
    case 'inhaling':
      return 'Inhaling';
    case 'exhaling':
      return 'Exhaling';
    case 'pulse':
      return 'Pulse';
  }
}

function statusLabel(status: HrSensorStatus): string {
  switch (status) {
    case 'unsupported':
      return 'Unsupported';
    case 'idle':
      return 'Idle';
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return 'Connected';
    case 'disconnected':
      return 'Disconnected';
    case 'error':
      return 'Error';
  }
}

export function SensorsWorkbench() {
  // ————————————————————————————————————————————— Heart Rate (BLE)
  const [btSupported, setBtSupported] = useState<boolean>(false);
  const [hrStatus, setHrStatus] = useState<HrSensorStatus>('idle');
  const [hrDetail, setHrDetail] = useState<string>('');
  const [hrDeviceName, setHrDeviceName] = useState<string>('');
  const [packets, setPackets] = useState<ParsedHeartRatePacket[]>([]);
  const [rrWindow, setRrWindow] = useState<number[]>([]);
  const [rrSeen, setRrSeen] = useState<boolean>(false);
  const hrClientRef = useRef<HeartRateClient | null>(null);

  // ————————————————————————————————————————————— Audio A2DP Test
  const [audioMsg, setAudioMsg] = useState<string>('');
  const toneCtxRef = useRef<AudioContext | null>(null);

  // ————————————————————————————————————————————— Acoustic Breath Probe
  const [mics, setMics] = useState<AudioInputDevice[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [probeMode, setProbeMode] = useState<BreathProbeMode>('standard');
  const [micActive, setMicActive] = useState<boolean>(false);
  const [micError, setMicError] = useState<string>('');
  const [trackInfo, setTrackInfo] = useState<ActiveTrackInfo | null>(null);
  const [frame, setFrame] = useState<BreathDetectorFrame | null>(null);
  const [breathEvents, setBreathEvents] = useState<BreathProbeEvent[]>([]);
  const probeRef = useRef<MicBreathProbe | null>(null);

  const [exportMsg, setExportMsg] = useState<string>('');

  const refreshMics = useCallback(async () => {
    try {
      const inputs = await listAudioInputs();
      setMics(inputs);
      setSelectedMicId((prev) => {
        if (prev && inputs.some((d) => d.deviceId === prev)) return prev;
        const builtIn = inputs.find((d) => !d.likelyBluetooth);
        return builtIn?.deviceId ?? inputs[0]?.deviceId ?? '';
      });
    } catch {
      // enumerateDevices may reject when blocked
    }
  }, []);

  useEffect(() => {
    const supported = isWebBluetoothSupported();
    setBtSupported(supported);
    if (!supported) setHrStatus('unsupported');

    const hrClient = createHeartRateClient({
      onStatus: (status, detail) => {
        setHrStatus(status);
        setHrDetail(detail ?? '');
      },
      onPacket: (packet) => {
        setPackets((prev) => [packet, ...prev].slice(0, MAX_PACKET_LOG));
        if (packet.rrMs.length > 0) {
          setRrSeen(true);
          setRrWindow((prev) => [...prev, ...packet.rrMs].slice(-MAX_RR_WINDOW));
        }
      },
    });
    hrClientRef.current = hrClient;

    const probe = createMicBreathProbe({
      onFrame: (next) => {
        setFrame(next);
        if (next.triggered) {
          const ev = next.triggered;
          setBreathEvents((prev) => [ev, ...prev].slice(0, MAX_BREATH_EVENTS));
        }
      },
      onError: (msg) => {
        setMicError(msg);
        setMicActive(false);
      },
    });
    probeRef.current = probe;

    void refreshMics();

    return () => {
      hrClient.disconnect();
      probe.stop();
      silenceVoice();
      if (toneCtxRef.current) {
        void toneCtxRef.current.close().catch(() => {});
        toneCtxRef.current = null;
      }
    };
  }, [refreshMics]);

  const connectHr = useCallback(async (acceptAllDevices: boolean) => {
    setPackets([]);
    setRrWindow([]);
    setRrSeen(false);
    setHrDetail('');
    try {
      const info = await hrClientRef.current?.connect({ acceptAllDevices });
      if (info) setHrDeviceName(info.deviceName);
    } catch {
      // status & error message already reported via onStatus
    }
  }, []);

  const disconnectHr = useCallback(() => {
    hrClientRef.current?.disconnect();
    setHrDeviceName('');
  }, []);

  const latestPacket = packets[0] ?? null;
  const rrStats = useMemo(() => summarizeRrIntervals(rrWindow), [rrWindow]);

  const packetRateHz = useMemo(() => {
    if (packets.length < 2) return null;
    const spanMs = packets[0].receivedAt - packets[packets.length - 1].receivedAt;
    if (spanMs <= 0) return null;
    return Math.round(((packets.length - 1) / (spanMs / 1000)) * 10) / 10;
  }, [packets]);

  const playSwellAndChime = useCallback(() => {
    try {
      const Ctor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        setAudioMsg('Web Audio API unavailable.');
        return;
      }
      if (!toneCtxRef.current) toneCtxRef.current = new Ctor();
      const ctx = toneCtxRef.current;
      void ctx.resume?.().catch(() => {});
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 2.3);

      const swellOsc = ctx.createOscillator();
      const swellGain = ctx.createGain();
      swellOsc.type = 'sine';
      swellOsc.frequency.setValueAtTime(196, now + 0.4);
      swellGain.gain.setValueAtTime(0.0001, now + 0.4);
      swellGain.gain.exponentialRampToValueAtTime(0.08, now + 1.8);
      swellGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      swellOsc.connect(swellGain);
      swellGain.connect(ctx.destination);
      swellOsc.start(now + 0.4);
      swellOsc.stop(now + 3.3);

      setAudioMsg('Played 440 Hz chime + soft breath swell.');
    } catch {
      setAudioMsg('Could not play Web Audio tone.');
    }
  }, []);

  const playVoiceCue = useCallback(() => {
    const url = clipFor(SAMPLE_VOICE_TEXT);
    if (url) {
      playClip(url, {
        volume: 0.9,
        interrupt: true,
        fallback: () => speak(SAMPLE_VOICE_TEXT, { interrupt: true, volume: 0.9 }),
      });
      setAudioMsg('Played recorded voice cue.');
    } else {
      speak(SAMPLE_VOICE_TEXT, { interrupt: true, volume: 0.9 });
      setAudioMsg('Spoke sample cue via browser TTS.');
    }
  }, []);

  const startMic = useCallback(async (deviceIdOverride?: string) => {
    setMicError('');
    setBreathEvents([]);
    setFrame(null);
    const chosenId = deviceIdOverride ?? (selectedMicId || undefined);
    try {
      const info = await probeRef.current?.start({
        deviceId: chosenId,
        mode: probeMode,
      });
      if (info) {
        setTrackInfo(info);
        setMicActive(true);
        // After permission grant, labels become populated on most browsers
        void refreshMics();
      }
    } catch {
      setMicActive(false);
    }
  }, [selectedMicId, probeMode, refreshMics]);

  const builtInMicFallback = useMemo(
    () => mics.find((d) => !d.likelyBluetooth && d.deviceId && d.deviceId !== 'default'),
    [mics],
  );
  const usingBluetoothMic = Boolean(trackInfo && isLikelyBluetoothMic(trackInfo.label));

  const stopMic = useCallback(() => {
    probeRef.current?.stop();
    setMicActive(false);
    setTrackInfo(null);
    setFrame(null);
  }, []);

  const changeMode = useCallback((mode: BreathProbeMode) => {
    setProbeMode(mode);
    probeRef.current?.setMode(mode);
  }, []);

  const recalibrateMic = useCallback(() => {
    setBreathEvents([]);
    probeRef.current?.recalibrate();
  }, []);

  const swapPolarity = useCallback(() => {
    probeRef.current?.flipPolarity();
  }, []);

  const downloadDiagnosticJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      environment: {
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
        webBluetoothSupported: btSupported,
      },
      heartRate: {
        status: hrStatus,
        deviceName: hrDeviceName || null,
        rrIntervalsDetected: rrSeen,
        rrStats,
        packetRateHz,
        recentPackets: packets,
      },
      microphone: {
        enumeratedInputs: mics,
        selectedDeviceId: selectedMicId || null,
        activeTrack: trackInfo,
        mode: probeMode,
        lastFrame: frame,
        recentEvents: breathEvents,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bikram-sensors-diag-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExportMsg('Downloaded diagnostic JSON.');
  }, [
    btSupported,
    hrStatus,
    hrDeviceName,
    rrSeen,
    rrStats,
    packetRateHz,
    packets,
    mics,
    selectedMicId,
    trackInfo,
    probeMode,
    frame,
    breathEvents,
  ]);

  const levelPct = frame ? dbToPercent(frame.levelDb) : 0;
  const floorPct = frame ? dbToPercent(frame.floorDb) : 25;

  return (
    <div className="page sw-page">
      <div className="container sw-shell">
        <header className="sw-head">
          <div>
            <p className="eyebrow">Hardware Diagnostic</p>
            <h1 className="sw-title">Sensors Workbench</h1>
            <p className="sw-sub">
              Verify Powerbeats Pro 2 Web Bluetooth heart rate, RR-interval availability, simultaneous A2DP audio, and built-in mic breath detection.
            </p>
          </div>
          <Link to="/" className="sw-back-link">
            ← Back to deck
          </Link>
        </header>

        <section className="card sw-card" aria-labelledby="sw-hr-title">
          <div className="sw-card-head">
            <h2 id="sw-hr-title">1. Heart Rate Monitor (BLE 0x180D / 0x2A37)</h2>
            <span className="pill sw-status-pill" data-status={hrStatus}>
              <span className="dot" aria-hidden="true" />
              {statusLabel(hrStatus)}
            </span>
          </div>

          <p className="sw-hint">
            Being paired for Windows audio alone does not advertise BLE <code>0x180D</code>. Enable Heart Rate Sensor in the Beats app once, put <strong>both earbuds in your ears</strong>, and <strong>double-press and hold the &ldquo;b&rdquo; button</strong> until you hear the tone so they broadcast as <code>Powerbeats HR</code>. (If Windows still hides them, try Android Chrome.)
          </p>

          {!btSupported && (
            <p className="sw-note">
              Web Bluetooth is unavailable in this browser. Open this page in Chrome or Edge on Windows/Android over <code>localhost</code> or HTTPS.
            </p>
          )}

          <div className="sw-actions">
            <button
              type="button"
              className="sw-btn-primary"
              disabled={!btSupported || hrStatus === 'connecting'}
              onClick={() => void connectHr(false)}
            >
              Connect Heart Rate
            </button>
            <button
              type="button"
              className="sw-btn"
              disabled={!btSupported || hrStatus === 'connecting'}
              onClick={() => void connectHr(true)}
            >
              Scan All BLE (debug)
            </button>
            <button
              type="button"
              className="sw-btn"
              disabled={hrStatus !== 'connected' && hrStatus !== 'connecting'}
              onClick={disconnectHr}
            >
              Disconnect
            </button>
          </div>

          {hrDetail && <p className="sw-detail">{hrDetail}</p>}

          <div className="sw-metrics">
            <div className="sw-metric">
              <span className="sw-metric-label">Live BPM</span>
              <span className="sw-metric-val sw-metric-bpm">
                {latestPacket ? latestPacket.bpm : '—'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Device</span>
              <span className="sw-metric-val">{hrDeviceName || '—'}</span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Contact</span>
              <span className="sw-metric-val">
                {!latestPacket || !latestPacket.contactSupported
                  ? 'Not reported'
                  : latestPacket.contactDetected
                    ? 'Detected'
                    : 'Not detected'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Rate</span>
              <span className="sw-metric-val">
                {packetRateHz !== null ? `${packetRateHz} Hz` : '—'}
              </span>
            </div>
          </div>

          <div className="sw-rr-box" data-present={rrSeen ? 'true' : 'false'}>
            <strong>RR Intervals (flags &amp; 0x10):</strong>{' '}
            {packets.length === 0
              ? 'Waiting for first packet…'
              : rrSeen
                ? `Emitted (${rrStats.count} recent · mean ${rrStats.meanMs} ms${rrStats.rmssdMs !== undefined ? ` · RMSSD ${rrStats.rmssdMs} ms` : ''})`
                : 'Not emitted (BPM only)'}
          </div>

          {packets.length > 0 && (
            <div className="sw-log-wrap">
              <table className="sw-log-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>BPM</th>
                    <th>RR (ms)</th>
                    <th>Raw hex</th>
                  </tr>
                </thead>
                <tbody>
                  {packets.map((pkt, i) => (
                    <tr key={`${pkt.receivedAt}-${i}`}>
                      <td>{formatTime(pkt.receivedAt)}</td>
                      <td>{pkt.bpm}</td>
                      <td>{pkt.rrMs.length > 0 ? pkt.rrMs.join(', ') : '—'}</td>
                      <td>
                        <code>{pkt.rawHex}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card sw-card" aria-labelledby="sw-audio-title">
          <div className="sw-card-head">
            <h2 id="sw-audio-title">2. Simultaneous Audio Check (A2DP)</h2>
          </div>
          <p className="sw-hint">
            Run these while Heart Rate and the Microphone Probe are both active. Confirm earbuds stay in crisp stereo (not tinny phone-call HFP mode) and that HR packets keep arriving.
          </p>
          <div className="sw-actions">
            <button type="button" className="sw-btn-primary" onClick={playSwellAndChime}>
              Play breath swell &amp; chime
            </button>
            <button type="button" className="sw-btn" onClick={playVoiceCue}>
              Play voice cue
            </button>
          </div>
          {audioMsg && <p className="sw-detail">{audioMsg}</p>}
        </section>

        <section className="card sw-card" aria-labelledby="sw-mic-title">
          <div className="sw-card-head">
            <h2 id="sw-mic-title">3. Acoustic Breath Probe (Built-in Mic)</h2>
            <span className="pill sw-status-pill" data-status={micActive ? 'connected' : 'idle'}>
              <span className="dot" aria-hidden="true" />
              {micActive ? 'Listening' : 'Stopped'}
            </span>
          </div>

          <div className="sw-mic-row">
            <label className="sw-select-label" htmlFor="sw-mic-select">
              Microphone input
            </label>
            <div className="sw-mic-controls">
              <select
                id="sw-mic-select"
                className="sw-select"
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
                disabled={micActive}
              >
                {mics.length === 0 ? (
                  <option value="">Default microphone</option>
                ) : (
                  mics.map((d) => (
                    <option key={d.deviceId || d.label} value={d.deviceId}>
                      {d.label}
                      {d.likelyBluetooth ? ' [Bluetooth — may trigger HFP]' : ''}
                    </option>
                  ))
                )}
              </select>
              <button type="button" className="sw-btn" onClick={() => void refreshMics()}>
                Refresh mics
              </button>
            </div>
          </div>

          <div className="sw-actions">
            <div className="sw-seg" role="group" aria-label="Breath detection mode">
              <button
                type="button"
                aria-pressed={probeMode === 'standard'}
                onClick={() => changeMode('standard')}
              >
                Standard (hold)
              </button>
              <button
                type="button"
                aria-pressed={probeMode === 'pulse'}
                onClick={() => changeMode('pulse')}
              >
                Kapalbhati (pulse)
              </button>
            </div>
            {!micActive ? (
              <button type="button" className="sw-btn-primary" onClick={() => void startMic()}>
                Start mic
              </button>
            ) : (
              <>
                <button type="button" className="sw-btn" onClick={swapPolarity}>
                  Swap In/Out
                </button>
                <button type="button" className="sw-btn" onClick={recalibrateMic}>
                  Recalibrate floor
                </button>
                <button type="button" className="sw-btn" onClick={stopMic}>
                  Stop mic
                </button>
              </>
            )}
          </div>

          {micError && <p className="sw-note">{micError}</p>}

          {trackInfo && (
            <p className="sw-detail">
              Active: <strong>{trackInfo.label}</strong>
              {trackInfo.sampleRate ? ` · ${trackInfo.sampleRate} Hz` : ''}
              {` · NS ${formatBool(trackInfo.noiseSuppression)} · EC ${formatBool(trackInfo.echoCancellation)} · AGC ${formatBool(trackInfo.autoGainControl)}`}
            </p>
          )}

          {usingBluetoothMic && builtInMicFallback && (
            <div className="sw-note sw-actions">
              <span>
                Grabbed the Bluetooth headset mic (can degrade earbuds to HFP call mode).
              </span>
              <button
                type="button"
                className="sw-btn-primary"
                onClick={() => {
                  setSelectedMicId(builtInMicFallback.deviceId);
                  void startMic(builtInMicFallback.deviceId);
                }}
              >
                Switch to built-in mic
              </button>
            </div>
          )}

          <div className="sw-meter-block">
            <div className="sw-meter-head">
              <span>Breath band (220–3800 Hz)</span>
              <span>
                {frame
                  ? `${frame.levelDb.toFixed(1)} dBFS · floor ${frame.floorDb.toFixed(1)} · SNR +${frame.snrDb.toFixed(1)} dB`
                  : 'Idle'}
              </span>
            </div>
            <div className="sw-meter-track" aria-hidden="true">
              <div className="sw-meter-fill" style={{ width: `${levelPct.toFixed(1)}%` }} />
              <div className="sw-meter-floor" style={{ left: `${floorPct.toFixed(1)}%` }} />
            </div>
          </div>

          <div className="sw-metrics">
            <div className="sw-metric">
              <span className="sw-metric-label">State</span>
              <span className="sw-metric-val">
                {frame ? liveStateLabel(frame.liveState) : '—'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Full breaths</span>
              <span className="sw-metric-val sw-metric-bpm">{frame ? frame.breathCount : 0}</span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">In / Out</span>
              <span className="sw-metric-val">
                {frame ? `${frame.inhaleCount} in · ${frame.exhaleCount} out` : '0 in · 0 out'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Centroid</span>
              <span className="sw-metric-val">
                {frame?.centroidHz !== undefined ? `${Math.round(frame.centroidHz)} Hz` : '—'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Signal</span>
              <span className="sw-metric-val">{frame ? frame.confidence : '—'}</span>
            </div>
          </div>

          {breathEvents.length > 0 && (
            <div className="sw-log-wrap">
              <table className="sw-log-table" aria-label="Recent detected breath events">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Phase</th>
                    <th>Dur</th>
                    <th>SNR</th>
                    <th>Centroid</th>
                    <th>Hi/Lo</th>
                    <th>Signal</th>
                  </tr>
                </thead>
                <tbody>
                  {breathEvents.map((ev, i) => (
                    <tr key={`${ev.tSec}-${i}`}>
                      <td>{ev.tSec.toFixed(2)}s</td>
                      <td>{ev.phase}</td>
                      <td>{ev.durationSec > 0 ? `${ev.durationSec.toFixed(2)}s` : '—'}</td>
                      <td>+{ev.snrDb.toFixed(1)} dB</td>
                      <td>{ev.centroidHz !== undefined ? `${ev.centroidHz} Hz` : '—'}</td>
                      <td>
                        {ev.highLowRatioDb !== undefined
                          ? `${ev.highLowRatioDb >= 0 ? '+' : ''}${ev.highLowRatioDb.toFixed(1)} dB`
                          : '—'}
                      </td>
                      <td>{ev.confidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card sw-card" aria-labelledby="sw-export-title">
          <div className="sw-card-head">
            <h2 id="sw-export-title">4. Export Diagnostic Log</h2>
          </div>
          <p className="sw-hint">
            Saves browser environment, recent raw BLE packets, RR-interval status, enumerated mic info, active track DSP flags, and recent breath events to a local JSON file.
          </p>
          <div className="sw-actions">
            <button type="button" className="sw-btn" onClick={downloadDiagnosticJson}>
              Download diagnostic JSON
            </button>
            {exportMsg && <span className="sw-detail">{exportMsg}</span>}
          </div>
        </section>
      </div>
    </div>
  );
}
