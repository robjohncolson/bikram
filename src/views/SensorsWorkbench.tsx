import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { clipFor, playClip, silenceVoice, speak } from '../pacer';
import { isLikelyBluetoothMic, summarizeRrIntervals, useSensors } from '../sensors';
import type {
  BreathDetectorFrame,
  BreathProbeEvent,
  BreathProbeMode,
  HrSensorStatus,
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
  const sensors = useSensors();
  const {
    refreshMics,
    subscribeHrPackets,
    subscribeBreathFrames,
    connectHr: sensorsConnectHr,
    startMic: sensorsStartMic,
    setMicMode: sensorsSetMicMode,
    recalibrateMic: sensorsRecalibrateMic,
  } = sensors;

  const [packets, setPackets] = useState<ParsedHeartRatePacket[]>([]);
  const [rrWindow, setRrWindow] = useState<number[]>([]);
  const [rrSeen, setRrSeen] = useState<boolean>(false);

  const [audioMsg, setAudioMsg] = useState<string>('');
  const toneCtxRef = useRef<AudioContext | null>(null);

  const [selectedMicId, setSelectedMicId] = useState<string>(sensors.preferredMicId);
  const [probeMode, setProbeMode] = useState<BreathProbeMode>('standard');
  const [frame, setFrame] = useState<BreathDetectorFrame | null>(null);
  const [breathEvents, setBreathEvents] = useState<BreathProbeEvent[]>([]);

  const [exportMsg, setExportMsg] = useState<string>('');

  useEffect(() => {
    void refreshMics();
    const unsubHr = subscribeHrPackets((packet) => {
      setPackets((prev) => [packet, ...prev].slice(0, MAX_PACKET_LOG));
      if (packet.rrMs.length > 0) {
        setRrSeen(true);
        setRrWindow((prev) => [...prev, ...packet.rrMs].slice(-MAX_RR_WINDOW));
      }
    });
    const unsubBreath = subscribeBreathFrames((next) => {
      setFrame(next);
      if (next.triggered) {
        const ev = next.triggered;
        setBreathEvents((prev) => [ev, ...prev].slice(0, MAX_BREATH_EVENTS));
      }
    });

    return () => {
      unsubHr();
      unsubBreath();
      silenceVoice();
      if (toneCtxRef.current) {
        void toneCtxRef.current.close().catch(() => {});
        toneCtxRef.current = null;
      }
    };
  }, [refreshMics, subscribeHrPackets, subscribeBreathFrames]);

  useEffect(() => {
    if (!selectedMicId && sensors.availableMics.length > 0) {
      const builtIn = sensors.availableMics.find((d) => !d.likelyBluetooth);
      setSelectedMicId(sensors.preferredMicId || builtIn?.deviceId || sensors.availableMics[0].deviceId);
    }
  }, [selectedMicId, sensors.availableMics, sensors.preferredMicId]);

  const connectHr = useCallback(
    async (acceptAllDevices: boolean) => {
      setPackets([]);
      setRrWindow([]);
      setRrSeen(false);
      await sensorsConnectHr({ acceptAllDevices });
    },
    [sensorsConnectHr],
  );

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

  const startMic = useCallback(
    async (deviceIdOverride?: string) => {
      setBreathEvents([]);
      setFrame(null);
      await sensorsStartMic({
        deviceId: deviceIdOverride ?? (selectedMicId || undefined),
        mode: probeMode,
      });
    },
    [selectedMicId, probeMode, sensorsStartMic],
  );

  const builtInMicFallback = useMemo(
    () => sensors.availableMics.find((d) => !d.likelyBluetooth && d.deviceId && d.deviceId !== 'default'),
    [sensors.availableMics],
  );
  const usingBluetoothMic = Boolean(sensors.activeTrack && isLikelyBluetoothMic(sensors.activeTrack.label));

  const changeMode = useCallback(
    (mode: BreathProbeMode) => {
      setProbeMode(mode);
      sensorsSetMicMode(mode);
    },
    [sensorsSetMicMode],
  );

  const recalibrateMic = useCallback(() => {
    setBreathEvents([]);
    sensorsRecalibrateMic();
  }, [sensorsRecalibrateMic]);

  const downloadDiagnosticJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      environment: {
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
        webBluetoothSupported: sensors.btSupported,
      },
      heartRate: {
        status: sensors.hrStatus,
        deviceName: sensors.hrDeviceName || null,
        rrIntervalsDetected: rrSeen,
        rrStats,
        packetRateHz,
        recentPackets: packets,
      },
      microphone: {
        enumeratedInputs: sensors.availableMics,
        selectedDeviceId: selectedMicId || null,
        activeTrack: sensors.activeTrack,
        mode: probeMode,
        profile: sensors.breathProfile,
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
    sensors.btSupported,
    sensors.hrStatus,
    sensors.hrDeviceName,
    sensors.availableMics,
    sensors.activeTrack,
    rrSeen,
    rrStats,
    packetRateHz,
    packets,
    selectedMicId,
    probeMode,
    sensors.breathProfile,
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
              Connections made here stay live when you navigate back to Practice or Nadi Shodhana.
            </p>
          </div>
          <Link to="/" className="sw-back-link">
            ← Back to deck
          </Link>
        </header>

        <section className="card sw-card" aria-labelledby="sw-hr-title">
          <div className="sw-card-head">
            <h2 id="sw-hr-title">1. Heart Rate Monitor (BLE 0x180D / 0x2A37)</h2>
            <span className="pill sw-status-pill" data-status={sensors.hrStatus}>
              <span className="dot" aria-hidden="true" />
              {statusLabel(sensors.hrStatus)}
            </span>
          </div>

          <p className="sw-hint">
            Being paired for Windows audio alone does not advertise BLE <code>0x180D</code>. Enable Heart Rate Sensor in the Beats app once, put <strong>both earbuds in your ears</strong>, and <strong>double-press and hold the &ldquo;b&rdquo; button</strong> until you hear the tone so they broadcast as <code>Powerbeats HR</code>. (If Windows still hides them, try Android Chrome.)
          </p>

          {!sensors.btSupported && (
            <p className="sw-note">
              Web Bluetooth is unavailable in this browser. Open this page in Chrome or Edge on Windows/Android over <code>localhost</code> or HTTPS.
            </p>
          )}

          <div className="sw-actions">
            <button
              type="button"
              className="sw-btn-primary"
              disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
              onClick={() => void connectHr(false)}
            >
              Connect Heart Rate
            </button>
            <button
              type="button"
              className="sw-btn"
              disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
              onClick={() => void connectHr(true)}
            >
              Scan All BLE (debug)
            </button>
            <button
              type="button"
              className="sw-btn"
              disabled={sensors.hrStatus !== 'connected' && sensors.hrStatus !== 'connecting'}
              onClick={sensors.disconnectHr}
            >
              Disconnect
            </button>
          </div>

          {sensors.hrError && <p className="sw-detail">{sensors.hrError}</p>}

          <div className="sw-metrics">
            <div className="sw-metric">
              <span className="sw-metric-label">Live BPM</span>
              <span className="sw-metric-val sw-metric-bpm">
                {sensors.liveBpm !== null ? sensors.liveBpm : latestPacket ? latestPacket.bpm : '—'}
              </span>
            </div>
            <div className="sw-metric">
              <span className="sw-metric-label">Device</span>
              <span className="sw-metric-val">{sensors.hrDeviceName || '—'}</span>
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
            <h2 id="sw-mic-title">3. Acoustic Breath Probe (Built-in / Earbud Mic)</h2>
            <span className="pill sw-status-pill" data-status={sensors.micActive ? 'connected' : 'idle'}>
              <span className="dot" aria-hidden="true" />
              {sensors.micActive ? 'Listening' : 'Stopped'}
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
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedMicId(id);
                  void sensors.selectMic(id);
                }}
              >
                {sensors.availableMics.length === 0 ? (
                  <option value="">Default microphone</option>
                ) : (
                  sensors.availableMics.map((d) => (
                    <option key={d.deviceId || d.label} value={d.deviceId}>
                      {d.label}
                      {d.likelyBluetooth ? ' [Bluetooth — may trigger HFP]' : ''}
                    </option>
                  ))
                )}
              </select>
              <button type="button" className="sw-btn" onClick={() => void sensors.refreshMics()}>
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
            {!sensors.micActive ? (
              <button type="button" className="sw-btn-primary" onClick={() => void startMic()}>
                Start mic
              </button>
            ) : (
              <>
                <button type="button" className="sw-btn" onClick={sensors.flipBreathPolarity}>
                  Swap In/Out
                </button>
                <button type="button" className="sw-btn" onClick={recalibrateMic}>
                  Recalibrate floor
                </button>
                <button type="button" className="sw-btn" onClick={sensors.stopMic}>
                  Stop mic
                </button>
              </>
            )}
          </div>

          {sensors.micError && <p className="sw-note">{sensors.micError}</p>}

          {sensors.activeTrack && (
            <p className="sw-detail">
              Active: <strong>{sensors.activeTrack.label}</strong>
              {sensors.activeTrack.sampleRate ? ` · ${sensors.activeTrack.sampleRate} Hz` : ''}
              {` · NS ${formatBool(sensors.activeTrack.noiseSuppression)} · EC ${formatBool(sensors.activeTrack.echoCancellation)} · AGC ${formatBool(sensors.activeTrack.autoGainControl)}`}
            </p>
          )}

          {usingBluetoothMic && builtInMicFallback && (
            <div className="sw-note sw-actions">
              <span>
                Using Bluetooth headset mic (can degrade earbuds to HFP call mode).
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
              <span>Breath band (180–6500 Hz · +60–180 Hz jet)</span>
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

          {(sensors.breathProfile || frame?.classifierScore !== undefined) && (
            <p className="sw-detail">
              {sensors.breathProfile
                ? `Profile (${sensors.breathProfile.source ?? 'saved'}): sep ${sensors.breathProfile.bandSeparationDb ?? '—'} dB`
                : 'Profile: none'}
              {frame?.classifierScore !== undefined
                ? ` · Fisher score ${frame.classifierScore >= 0 ? '+' : ''}${frame.classifierScore.toFixed(2)}`
                : ''}
            </p>
          )}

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
