import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSensors } from '../sensors';
import type { EntropySourceKind } from '../sensors';
import { BreathCalibration } from './BreathCalibration';
import { DrawerSheet } from './DrawerSheet';
import { useStudioChrome } from './StudioChromeContext';
import './SensorsSheet.css';

const ENTROPY_LABEL: Record<EntropySourceKind, string> = {
  crypto: 'Hardware RNG',
  mic: 'Mic acoustics',
  motion: 'Accelerometer',
  'hr-timing': 'HR timing',
};

export function SensorsSheet() {
  const sensors = useSensors();
  const { refreshMics } = sensors;
  const chrome = useStudioChrome();
  const open = chrome.activeSheet === 'sensors';

  useEffect(() => {
    if (open) void refreshMics();
  }, [open, refreshMics]);

  return (
    <DrawerSheet
      open={open}
      title="Sensors & calibration"
      subtitle="Shared across Breath (Card 0), 26 & 2, and Zone 2 · Esc to close"
      onClose={chrome.closeSheet}
    >
      <div className="sh-section">
        <span className="sh-label">Heart rate &amp; breath mic</span>
        <div className="sh-pills">
          <button
            type="button"
            disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
            aria-pressed={sensors.hrStatus === 'connected'}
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
            aria-pressed={sensors.micActive}
            onClick={() => void sensors.toggleMic('standard')}
          >
            {sensors.micActive ? 'Breath mic On' : 'Turn mic on'}
          </button>
          {sensors.micActive && (
            <button type="button" onClick={sensors.flipBreathPolarity}>
              Swap In/Out
            </button>
          )}
          {sensors.lastHrDeviceName && sensors.hrStatus !== 'connected' && sensors.btSupported && (
            <button type="button" onClick={() => void sensors.reconnectLastHr()}>
              Reconnect {sensors.lastHrDeviceName}
            </button>
          )}
        </div>
        {sensors.hrStatus === 'connected' && sensors.hrDeviceName && (
          <p className="sh-note">{sensors.hrDeviceName} connected · tap HR button to disconnect.</p>
        )}
        <p className="sh-note">
          Powerbeats Pro 2: ensure Heart Rate Sensor is enabled, then double-press and hold the “b”
          button on either earbud to advertise Powerbeats HR.
        </p>
        {sensors.hrError && <p className="sh-note">{sensors.hrError}</p>}
        {sensors.micActive && sensors.micLabel && (
          <p className="sh-note">Active mic: {sensors.micLabel}</p>
        )}
        {sensors.micError && <p className="sh-note">{sensors.micError}</p>}
      </div>

      {sensors.availableMics.length > 0 && (
        <div className="sh-section">
          <label className="sh-label" htmlFor="sh-mic-select">
            Breath microphone
          </label>
          <select
            id="sh-mic-select"
            className="sh-select"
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
        </div>
      )}

      {sensors.micActive && (
        <div className="sh-section">
          <span className="sh-label">26 &amp; 2 speaker guard</span>
          <div className="sh-pills">
            <button
              type="button"
              aria-pressed={chrome.cueGateMic}
              onClick={() => chrome.setCueGateMic(!chrome.cueGateMic)}
            >
              {chrome.cueGateMic ? 'Speaker cue-gate On' : 'Speaker cue-gate Off'}
            </button>
          </div>
          <p className="sh-note">
            Mutes breath detection briefly while spoken voice cues play through speakers.
          </p>
        </div>
      )}

      <div className="sh-section">
        <span className="sh-label">Star synth</span>
        <div className="sh-pills">
          <button
            type="button"
            aria-pressed={chrome.dubSynthEnabled}
            onClick={() => chrome.setDubSynthEnabled(!chrome.dubSynthEnabled)}
          >
            {chrome.dubSynthEnabled ? 'Star synth On' : 'Star synth Off'}
          </button>
        </div>
        {chrome.dubSynthEnabled && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              type="range"
              min="10"
              max="100"
              value={Math.round(chrome.dubSynthVolume * 100)}
              aria-label="Star synth volume"
              onChange={(e) => chrome.setDubSynthVolume(Number(e.target.value) / 100)}
              style={{ flex: 1 }}
            />
            <span className="sh-note" style={{ minWidth: 36, textAlign: 'right' }}>
              {Math.round(chrome.dubSynthVolume * 100)}%
            </span>
          </div>
        )}
        <p className="sh-note">
          {sensors.hrStatus === 'connected' && sensors.liveBpm
            ? `Each star plays a 432 Hz voice synced to your breath count and offbeat to ${sensors.liveBpm} bpm; linked stars share an instrument.`
            : 'Each earned star adds a 432 Hz voice synced to your breath count and offbeat to your heartbeat; linked stars share an instrument (headphones recommended with mic).'}
        </p>
      </div>

      <div className="sh-section">
        <span className="sh-label">Noisy room filter (Neural net)</span>
        <div className="sh-pills">
          <button
            type="button"
            aria-pressed={sensors.neuralEnabled}
            disabled={sensors.neuralStatus === 'loading'}
            onClick={() => void sensors.setNeuralEnabled(!sensors.neuralEnabled)}
          >
            {sensors.neuralStatus === 'loading'
              ? 'Loading neural model…'
              : sensors.neuralEnabled
                ? 'Cafe neural filter On'
                : 'Cafe neural filter Off'}
          </button>
        </div>
        {sensors.neuralStatus === 'ready' && (
          <p className="sh-note">
            Ready{sensors.neuralTopLabel ? ` · ${sensors.neuralTopLabel}` : ''}
          </p>
        )}
        {sensors.neuralStatus === 'error' && sensors.neuralError && (
          <p className="sh-note">Unavailable ({sensors.neuralError}) — using DSP filters.</p>
        )}
        <p className="sh-note">
          Runs locally on-device (YAMNet) to reject cafe speech, music, clatter &amp; highway/car noise. Audio never leaves your device.
        </p>
      </div>

      <div className="sh-section">
        <BreathCalibration tone="surface" />
      </div>

      <div className="sh-section sh-footer">
        <p className="sh-note">
          Entropy sources: {sensors.activeEntropySources.map((s) => ENTROPY_LABEL[s]).join(' · ')}
        </p>
        <Link to="/sensors" className="sh-link" onClick={chrome.closeSheet}>
          Advanced sensor diagnostics
        </Link>
      </div>
    </DrawerSheet>
  );
}
