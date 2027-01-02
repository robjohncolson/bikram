import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSensors } from '../sensors';
import { resetToSaneDefaults } from '../prefs/saneDefaults';
import { requestSetupWizard } from '../prefs/setupWizard';
import { DrawerSheet } from './DrawerSheet';
import { useActivitySettings } from './ActivitySettingsContext';
import { useStudioChrome } from './StudioChromeContext';
import './SensorsSheet.css';

const HOLD_SEC_OPTIONS = [0, 2, 4, 6, 7, 8] as const;
const WALK_DURATIONS = [20, 30, 40, 45] as const;

export interface SensorsSheetProps {
  advancedOpen?: boolean;
}

function calibrationBadge(
  fingerprint: { micCategory: string } | null,
  micSource: string,
): string {
  if (!fingerprint) return 'Default detector';
  const category =
    fingerprint.micCategory === 'earbud' || fingerprint.micCategory === 'built-in'
      ? fingerprint.micCategory
      : micSource;
  return category === 'earbud' ? 'Calibrated · headset' : 'Calibrated · built-in';
}

export function SensorsSheet({ advancedOpen: advancedOpenProp }: SensorsSheetProps) {
  const sensors = useSensors();
  const { refreshMics } = sensors;
  const chrome = useStudioChrome();
  const activity = useActivitySettings();
  const open = chrome.activeSheet === 'sensors';
  const [advancedState, setAdvancedState] = useState(false);
  const advancedOpen = advancedOpenProp ?? advancedState;

  useEffect(() => {
    if (open) void refreshMics();
  }, [open, refreshMics]);

  useEffect(() => {
    if (!open && advancedOpenProp === undefined) setAdvancedState(false);
  }, [open, advancedOpenProp]);

  const hrLabel =
    sensors.hrStatus === 'connected'
      ? `Connected · ${sensors.liveBpm ?? '—'} bpm`
      : sensors.hrStatus === 'connecting'
        ? 'Connecting…'
        : 'Connect HR';

  return (
    <DrawerSheet
      open={open}
      title="Settings"
      subtitle="Daily controls · Esc to close"
      onClose={chrome.closeSheet}
    >
      <section className="sh-row" aria-label="Sensors and setup">
        <span className="sh-label">Sensors &amp; Setup</span>
        <div className="sh-pills">
          <button
            type="button"
            disabled={!sensors.btSupported || sensors.hrStatus === 'connecting'}
            aria-pressed={sensors.hrStatus === 'connected'}
            onClick={() =>
              sensors.hrStatus === 'connected' ? sensors.disconnectHr() : void sensors.connectHr()
            }
          >
            {hrLabel}
          </button>
          <button
            type="button"
            aria-pressed={sensors.micActive}
            onClick={() => void sensors.toggleMic('standard')}
          >
            {sensors.micActive ? 'Mic On' : 'Mic Off'}
          </button>
          <button
            type="button"
            onClick={() => {
              chrome.closeSheet();
              requestSetupWizard();
            }}
          >
            Setup / Calibrate
          </button>
        </div>
        <p className="sh-badge">
          {calibrationBadge(sensors.breathFingerprint, sensors.micSource)}
        </p>
        {sensors.hrError && <p className="sh-note">{sensors.hrError}</p>}
        {sensors.micError && <p className="sh-note">{sensors.micError}</p>}
      </section>

      {activity.screen === 'nadi' && activity.nadi && (
        <section className="sh-row" aria-label="Breath / Hold">
          <span className="sh-label">Breath / Hold</span>
          <p className="sh-ratio">
            {activity.nadi.countSec}:{activity.nadi.holdSec}:{activity.nadi.countSec}
          </p>
          <div className="sh-pills" role="group" aria-label="Breath count">
            {([4, 6, 8] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={activity.nadi!.countSec === n}
                onClick={() => activity.nadi!.setCountSec(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="sh-pills" role="group" aria-label="Retention hold">
            {HOLD_SEC_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={activity.nadi!.holdSec === h}
                onClick={() => activity.nadi!.setHoldSec(h)}
              >
                {h === 0 ? 'Off' : h}
              </button>
            ))}
          </div>
        </section>
      )}

      {activity.screen === 'ujjayi' && activity.nadi && (
        <section className="sh-row" aria-label="Ujjayi pace">
          <span className="sh-label">Pace</span>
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
        </section>
      )}

      {activity.screen === 'practice' && activity.practice && (
        <section className="sh-row" aria-label="Narration Voice">
          <span className="sh-label">Narration Voice</span>
          <div className="sh-pills">
            <button
              type="button"
              aria-pressed={activity.practice.voiceEnabled}
              onClick={() => activity.practice!.setVoiceEnabled(!activity.practice!.voiceEnabled)}
            >
              {activity.practice.voiceEnabled ? 'Narration Voice On' : 'Narration Voice Off'}
            </button>
          </div>
        </section>
      )}

      <section className="sh-row" aria-label="Environment">
        <span className="sh-label">Environment</span>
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
      </section>

      <section className="sh-advanced">
        <button
          type="button"
          className="sh-advanced-toggle"
          aria-expanded={advancedOpen}
          onClick={() => {
            if (advancedOpenProp === undefined) setAdvancedState((openNow) => !openNow);
          }}
        >
          {advancedOpen ? 'Advanced ▾' : 'Advanced ▸'}
        </button>

        {advancedOpen && (
          <div className="sh-advanced-body">
            <div className="sh-section">
              <span className="sh-label">Breath meter</span>
              <div className="sh-pills">
                <button
                  type="button"
                  aria-pressed={sensors.breathMeterEnabled}
                  onClick={() => sensors.setBreathMeterEnabled(!sensors.breathMeterEnabled)}
                >
                  {sensors.breathMeterEnabled ? 'Show Breath Meter On' : 'Show Breath Meter Off'}
                </button>
              </div>
            </div>
            <div className="sh-section">
              <span className="sh-label">Audio mixer</span>
              <div className="sh-pills">
                <button
                  type="button"
                  aria-pressed={chrome.dubSynthEnabled}
                  onClick={() => chrome.setDubSynthEnabled(!chrome.dubSynthEnabled)}
                >
                  {chrome.dubSynthEnabled ? 'Star Synth On' : 'Star Synth Off'}
                </button>
              </div>
              {chrome.dubSynthEnabled && (
                <label className="sh-note">
                  Star Synth
                  <input
                    className="sh-range"
                    type="range"
                    min="10"
                    max="100"
                    value={Math.round(chrome.dubSynthVolume * 100)}
                    aria-label="Star synth volume"
                    onChange={(e) => chrome.setDubSynthVolume(Number(e.target.value) / 100)}
                  />
                </label>
              )}
              {activity.nadi && (activity.screen === 'ujjayi' || activity.screen === 'nadi') && (
                <>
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
                      aria-label="Drum Beat level"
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
                      aria-label="Star Orchestra level"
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
                      aria-label="Breath Tones level"
                      onChange={(event) => activity.nadi!.setBreathToneVolume(Number(event.target.value))}
                    />
                  </label>
                </>
              )}
            </div>

            <div className="sh-section">
              <span className="sh-label">Hardware overrides</span>
              {sensors.availableMics.length > 0 && (
                <select
                  id="sh-mic-select"
                  className="sh-select"
                  aria-label="Breath microphone"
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
              )}
              <div className="sh-pills" role="group" aria-label="Speaker cue-gate">
                {(['auto', 'on', 'off'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={chrome.cueGateMode === mode}
                    onClick={() => chrome.setCueGateMode(mode)}
                  >
                    {mode === 'auto' ? 'Cue-Gate Auto' : mode === 'on' ? 'Cue-Gate On' : 'Cue-Gate Off'}
                  </button>
                ))}
              </div>
            </div>

            {activity.screen === 'nadi' && activity.nadi && (
              <div className="sh-section">
                <span className="sh-label">Nadi session</span>
                <div className="sh-pills">
                  <button
                    type="button"
                    aria-pressed={activity.nadi.haptics}
                    onClick={() => activity.nadi!.setHaptics(!activity.nadi!.haptics)}
                  >
                    Haptic cues {activity.nadi.haptics ? 'On' : 'Off'}
                  </button>
                </div>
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

            {activity.screen === 'ujjayi' && activity.nadi && (
              <div className="sh-section">
                <span className="sh-label">Ujjayi session</span>
                <div className="sh-pills" role="group" aria-label="Ujjayi hold">
                  {HOLD_SEC_OPTIONS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={activity.nadi!.holdSec === h}
                      onClick={() => activity.nadi!.setHoldSec(h)}
                    >
                      {h === 0 ? 'Hold Off' : `Hold ${h}`}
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
                  </>
                )}
              </div>
            )}

            {activity.screen === 'practice' && activity.practice && (
              <div className="sh-section">
                <span className="sh-label">26 &amp; 2 overrides</span>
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
                <div className="sh-pills" role="group" aria-label="Classic breath sound">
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

            <div className="sh-section">
              <span className="sh-label">Maintenance</span>
              <div className="sh-pills">
                <button type="button" onClick={() => sensors.clearBreathFingerprint()}>
                  Reset Breath Calibration
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetToSaneDefaults();
                    window.location.reload();
                  }}
                >
                  Reset to Sane Defaults
                </button>
              </div>
              <Link to="/sensors" className="sh-link" onClick={chrome.closeSheet}>
                Advanced sensor diagnostics
              </Link>
            </div>
          </div>
        )}
      </section>
    </DrawerSheet>
  );
}
