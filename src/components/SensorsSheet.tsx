import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSensors } from '../sensors';
import type { EntropySourceKind } from '../sensors';
import { settingsSectionsFor } from '../prefs/saneDefaults';
import { BreathCalibration } from './BreathCalibration';
import { DrawerSheet } from './DrawerSheet';
import { useActivitySettings } from './ActivitySettingsContext';
import { useStudioChrome } from './StudioChromeContext';
import './SensorsSheet.css';

const ENTROPY_LABEL: Record<EntropySourceKind, string> = {
  crypto: 'Hardware RNG',
  mic: 'Mic acoustics',
  motion: 'Accelerometer',
  'hr-timing': 'HR timing',
};

const HOLD_SEC_OPTIONS = [0, 2, 4, 6, 7, 8] as const;
const WALK_DURATIONS = [20, 30, 40, 45] as const;

export function SensorsSheet() {
  const sensors = useSensors();
  const { refreshMics } = sensors;
  const chrome = useStudioChrome();
  const activity = useActivitySettings();
  const open = chrome.activeSheet === 'sensors';
  const sections = settingsSectionsFor(activity.screen);

  useEffect(() => {
    if (open) void refreshMics();
  }, [open, refreshMics]);

  const cueLabel =
    chrome.cueGateMode === 'auto'
      ? chrome.cueGateMic
        ? 'Auto · On'
        : 'Auto · Off'
      : chrome.cueGateMode === 'on'
        ? 'On'
        : 'Off';

  return (
    <DrawerSheet
      open={open}
      title="Settings"
      subtitle="Sensors, audio, and this screen · Esc to close"
      onClose={chrome.closeSheet}
    >
      <div className="sh-section">
        <span className="sh-label">Sensors &amp; audio</span>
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
            <option value="">Auto (prefer headset)</option>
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

      <div className="sh-section">
        <span className="sh-label">Personal breath calibration</span>
        <BreathCalibration tone="surface" />
      </div>

      {sensors.micActive && (
        <div className="sh-section">
          <span className="sh-label">Speaker cue-gate</span>
          <div className="sh-pills">
            {(['auto', 'on', 'off'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={chrome.cueGateMode === mode}
                onClick={() => chrome.setCueGateMode(mode)}
              >
                {mode === 'auto' ? `Auto (${cueLabel.replace('Auto · ', '')})` : mode === 'on' ? 'On' : 'Off'}
              </button>
            ))}
          </div>
          <p className="sh-note">
            Auto stays off with a headset mic and on with the built-in speaker and mic.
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
      </div>

      <div className="sh-section">
        <span className="sh-label">Noisy Room Filter (YAMNet)</span>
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
                ? 'Noisy Room Filter On'
                : 'Noisy Room Filter Off'}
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
          Optional local filter for crowded rooms. Leave it off for quiet nasal and Ujjayi breaths.
        </p>
      </div>

      {sections.nadi && activity.nadi && (
        <div className="sh-section">
          <span className="sh-label">Nadi Shodhana</span>
          <p className="sh-note">
            {activity.nadi.hrConnected
              ? 'Heart-paced while HR is connected'
              : '6:6 while HR is disconnected'}
          </p>
          <div className="sh-pills" role="group" aria-label="Breath count">
            {([4, 6, 8] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={activity.nadi!.countSec === n}
                onClick={() => activity.nadi!.setCountSec(n)}
              >
                {activity.nadi!.hrConnected ? `${n} ♥` : `${n}s · ${n}s`}
              </button>
            ))}
          </div>
          <span className="sh-label">Kumbhaka hold</span>
          <div className="sh-pills" role="group" aria-label="Retention hold">
            {HOLD_SEC_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={activity.nadi!.holdSec === h}
                onClick={() => activity.nadi!.setHoldSec(h)}
              >
                {h === 0 ? 'Off' : activity.nadi!.hrConnected ? `${h} ♥` : `${h}s`}
              </button>
            ))}
          </div>
          <p className="sh-note">Stereo chimes stay on for left and right nostril cues.</p>
          <div className="sh-pills">
            <button
              type="button"
              aria-pressed={activity.nadi.haptics}
              onClick={() => activity.nadi!.setHaptics(!activity.nadi!.haptics)}
            >
              Haptic cues {activity.nadi.haptics ? 'On' : 'Off'}
            </button>
          </div>
          <span className="sh-label">Session length</span>
          <div className="sh-pills" role="group" aria-label="Session length">
            <button
              type="button"
              aria-pressed={activity.nadi.targetMode === 'auto'}
              onClick={() => activity.nadi!.setTargetMode('auto')}
            >
              Auto ({activity.nadi.autoTargetRounds})
            </button>
            {[5, 8, 10, 12].map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={activity.nadi!.targetMode === 'manual' && activity.nadi!.manualRounds === r}
                onClick={() => activity.nadi!.setTargetMode('manual', r)}
              >
                {r}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={activity.nadi.targetMode === 'open'}
              onClick={() => activity.nadi!.setTargetMode('open')}
            >
              Open
            </button>
          </div>
        </div>
      )}

      {sections.ujjayi && activity.nadi && (
        <div className="sh-section">
          <span className="sh-label">Ujjayi / Outdoor Walk</span>
          <p className="sh-note">
            {activity.nadi.hrConnected
              ? 'Heart-paced while HR is connected'
              : '6:6 while HR is disconnected'}
          </p>
          {!activity.nadi.outdoorWalk && (
            <>
              <span className="sh-label">Breath count</span>
              <div className="sh-pills" role="group" aria-label="Ujjayi breath count">
                {([4, 6, 8] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={activity.nadi!.countSec === n}
                    onClick={() => activity.nadi!.setCountSec(n)}
                  >
                    {activity.nadi!.hrConnected ? `${n} ♥` : `${n}s · ${n}s`}
                  </button>
                ))}
              </div>
              <span className="sh-label">Session length</span>
              <div className="sh-pills" role="group" aria-label="Ujjayi session length">
                <button
                  type="button"
                  aria-pressed={activity.nadi.targetMode === 'auto'}
                  onClick={() => activity.nadi!.setTargetMode('auto')}
                >
                  Auto ({activity.nadi.autoTargetRounds})
                </button>
                {[5, 8, 10, 12].map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={activity.nadi!.targetMode === 'manual' && activity.nadi!.manualRounds === r}
                    onClick={() => activity.nadi!.setTargetMode('manual', r)}
                  >
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={activity.nadi.targetMode === 'open'}
                  onClick={() => activity.nadi!.setTargetMode('open')}
                >
                  Open
                </button>
              </div>
            </>
          )}
          <span className="sh-label">Hold</span>
          <div className="sh-pills" role="group" aria-label="Ujjayi hold">
            {HOLD_SEC_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={activity.nadi!.holdSec === h}
                onClick={() => activity.nadi!.setHoldSec(h)}
              >
                {h === 0 ? 'Off' : activity.nadi!.hrConnected ? `${h} ♥` : `${h}s`}
              </button>
            ))}
          </div>
          <div className="sh-pills">
            <button
              type="button"
              aria-pressed={activity.nadi.haptics}
              onClick={() => activity.nadi!.setHaptics(!activity.nadi!.haptics)}
            >
              Haptic cues {activity.nadi.haptics ? 'On' : 'Off'}
            </button>
          </div>
          <div className="sh-pills" role="group" aria-label="Outdoor walk">
            <button
              type="button"
              aria-pressed={!activity.nadi.outdoorWalk}
              onClick={() => activity.nadi!.setOutdoorWalk(false)}
            >
              Seated
            </button>
            <button
              type="button"
              aria-pressed={activity.nadi.outdoorWalk}
              onClick={() => activity.nadi!.setOutdoorWalk(true)}
            >
              Outdoor Walk
            </button>
          </div>
          {activity.nadi.outdoorWalk && (
            <>
              <div className="sh-pills" role="group" aria-label="Walk duration">
                {WALK_DURATIONS.map((min) => (
                  <button
                    key={min}
                    type="button"
                    aria-pressed={activity.nadi!.walkDurationMin === min}
                    onClick={() => activity.nadi!.setWalkDurationMin(min)}
                  >
                    {min} min
                  </button>
                ))}
              </div>
              <div className="sh-pills" role="group" aria-label="Turnaround split">
                <button
                  type="button"
                  aria-pressed={activity.nadi.turnaroundRatio === 0.5}
                  onClick={() => activity.nadi!.setTurnaroundRatio(0.5)}
                >
                  Turn at 50%
                </button>
                <button
                  type="button"
                  aria-pressed={activity.nadi.turnaroundRatio === 0.48}
                  onClick={() => activity.nadi!.setTurnaroundRatio(0.48)}
                >
                  Turn at 48%
                </button>
              </div>
              <div className="sh-pills" role="group" aria-label="Heartbeats per breath">
                {activity.nadi.walkBeatOptions.map((beats) => (
                  <button
                    key={beats}
                    type="button"
                    aria-pressed={activity.nadi!.walkBeatsPerBreath === beats}
                    onClick={() => activity.nadi!.setWalkBeatsPerBreath(beats)}
                  >
                    {activity.nadi!.walkBeatLabel(beats)}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="sh-pills" role="group" aria-label="Ujjayi mix">
            <button
              type="button"
              aria-pressed={activity.nadi.drumOn}
              onClick={() => activity.nadi!.setDrumOn(!activity.nadi!.drumOn)}
            >
              Drum Beat {activity.nadi.drumOn ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={activity.nadi.orchestraOn}
              onClick={() => activity.nadi!.setOrchestraOn(!activity.nadi!.orchestraOn)}
            >
              Star Orchestra {activity.nadi.orchestraOn ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={activity.nadi.breathToneOn}
              onClick={() => activity.nadi!.setBreathToneOn(!activity.nadi!.breathToneOn)}
            >
              Breath Tones {activity.nadi.breathToneOn ? 'On' : 'Off'}
            </button>
          </div>
          <label className="sh-note">
            Drum Beat
            <input
              className="sh-range"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activity.nadi.drumVolume}
              onChange={(event) => activity.nadi!.setDrumVolume(Number(event.target.value))}
            />
          </label>
          <label className="sh-note">
            Star Orchestra
            <input
              className="sh-range"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activity.nadi.orchestraVolume}
              onChange={(event) => activity.nadi!.setOrchestraVolume(Number(event.target.value))}
            />
          </label>
          <label className="sh-note">
            Breath Tones
            <input
              className="sh-range"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activity.nadi.breathToneVolume}
              onChange={(event) => activity.nadi!.setBreathToneVolume(Number(event.target.value))}
            />
          </label>
        </div>
      )}

      {sections.practice && activity.practice && (
        <div className="sh-section">
          <span className="sh-label">26 &amp; 2</span>
          <div className="sh-pills" role="group" aria-label="Sets per card">
            <button
              type="button"
              aria-pressed={activity.practice.sets === 1}
              onClick={() => activity.practice!.setSets(1)}
            >
              1 set
            </button>
            <button
              type="button"
              aria-pressed={activity.practice.sets === 2}
              onClick={() => activity.practice!.setSets(2)}
            >
              2 sets
            </button>
          </div>
          <div className="sh-pills" role="group" aria-label="History range">
            <button
              type="button"
              aria-pressed={activity.practice.coverageWindow === 'today'}
              onClick={() => activity.practice!.setCoverageWindow('today')}
            >
              Today
            </button>
            <button
              type="button"
              aria-pressed={activity.practice.coverageWindow === '7d'}
              onClick={() => activity.practice!.setCoverageWindow('7d')}
            >
              Last 7 days
            </button>
          </div>
          <p className="sh-note">
            {activity.practice.hrConnected
              ? 'Heart-paced while HR is connected'
              : '6:6 while HR is disconnected'}
          </p>
          <div className="sh-pills" role="group" aria-label="Breath sound">
            <button
              type="button"
              aria-pressed={activity.practice.breathAudio === 'swell'}
              onClick={() => activity.practice!.setBreathAudio('swell')}
            >
              Swell
            </button>
            <button
              type="button"
              aria-pressed={activity.practice.breathAudio === 'ticks'}
              onClick={() => activity.practice!.setBreathAudio('ticks')}
            >
              Ticks
            </button>
            <button
              type="button"
              aria-pressed={activity.practice.breathAudio === 'off'}
              onClick={() => activity.practice!.setBreathAudio('off')}
            >
              Silent
            </button>
          </div>
          <div className="sh-pills" role="group" aria-label="Voice narration">
            <button
              type="button"
              aria-pressed={activity.practice.voiceEnabled}
              onClick={() => activity.practice!.setVoiceEnabled(true)}
            >
              Narration On
            </button>
            <button
              type="button"
              aria-pressed={!activity.practice.voiceEnabled}
              onClick={() => activity.practice!.setVoiceEnabled(false)}
            >
              Narration Off
            </button>
          </div>
          <div className="sh-pills">
            <button type="button" aria-pressed={activity.practice.muted} onClick={activity.practice.toggleMute}>
              {activity.practice.muted ? 'Unmute' : 'Mute'}
            </button>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(activity.practice.volume * 100)}
            aria-label="Volume"
            onChange={(e) => activity.practice!.setVolume(Number(e.target.value) / 100)}
          />
          <div className="sh-pills">
            <button type="button" onClick={activity.practice.exportJson}>
              Export JSON
            </button>
            <button type="button" onClick={activity.practice.openImport}>
              Import JSON
            </button>
          </div>
          {activity.practice.transferMsg && <p className="sh-note">{activity.practice.transferMsg}</p>}
        </div>
      )}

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
