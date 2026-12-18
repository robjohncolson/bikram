import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { UNSAFE_DataRouterContext, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import {
  DEFAULT_AUDIO_PREFS,
  FULL_CLASS,
  SHORT_CLASS,
  compileClassTimeline,
  createClassAudioEngine,
  createWakeLock,
  snapshotAt,
} from '../pacer';
import type { BreathAudioStyle, ClassAudioEngine, ClassProgram, WakeLock } from '../pacer';
import { applyFigureFlag, figureRenderer, poses, preloadRigData, rigBridgeIds } from '../data';
import { PoseFigure } from '../components/PoseFigure';
import { PoseMotion } from '../components/PoseMotion';
import { preloadRig } from '../components/rigPreload';
import { useRestingBreath } from '../components/useRestingBreath';
import { practiceQuery, shouldBlockClassNavigation } from '../navigation';
import { StudioStage } from './StudioStage';
import './Practice.css';

const STORAGE_KEY = 'bikram-practice-v2';

type PracticeState = 'threshold' | 'active' | 'paused' | 'closing' | 'complete';

interface PracticePrefs {
  pace: 6 | 4;
  breathAudio: BreathAudioStyle;
  voiceEnabled: boolean;
  volume: number;
  muted: boolean;
}

const DEFAULT_PREFS: PracticePrefs = {
  pace: 6,
  breathAudio: DEFAULT_AUDIO_PREFS.breathAudio,
  voiceEnabled: DEFAULT_AUDIO_PREFS.voiceEnabled,
  volume: DEFAULT_AUDIO_PREFS.volume,
  muted: DEFAULT_AUDIO_PREFS.muted,
};

function restorePrefs(): PracticePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<PracticePrefs>;
    return {
      pace: p.pace === 4 ? 4 : 6,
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
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function dayIndex(): number {
  const d = new Date();
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
}

function parseSelection(search: string): { program: ClassProgram; fromOrder: number | null } {
  const q = new URLSearchParams(search);
  const from = Number(q.get('from'));
  if (Number.isInteger(from) && from >= 1 && from <= poses.length) {
    return { program: FULL_CLASS, fromOrder: from };
  }
  const prog = q.get('program');
  return {
    program: prog === 'short' ? SHORT_CLASS : FULL_CLASS,
    fromOrder: null,
  };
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
      <h2 id="pr-leave-title">End the class?</h2>
      <p>Leaving now will end your current practice session.</p>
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
          End and leave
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

  const [prefs, setPrefs] = useState<PracticePrefs>(restorePrefs);
  const [state, setState] = useState<PracticeState>('threshold');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const initial = useMemo(() => parseSelection(search), [search]);
  const [program, setProgram] = useState<ClassProgram>(initial.program);
  const [fromOrder, setFromOrder] = useState<number | null>(initial.fromOrder);

  const selectionKey = practiceQuery(search);
  const appliedKey = useRef(selectionKey);
  useEffect(() => {
    if (state !== 'threshold' || appliedKey.current === selectionKey) return;
    appliedKey.current = selectionKey;
    const sel = parseSelection(selectionKey);
    setProgram(sel.program);
    setFromOrder(sel.fromOrder);
  }, [selectionKey, state]);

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
  const timeline = useMemo(
    () => compileClassTimeline(program, { beatsPerBar: prefs.pace, rotation }),
    [program, prefs.pace, rotation],
  );

  const startPoseIdx = useMemo(() => {
    if (fromOrder === null) return 0;
    const idx = timeline.poses.findIndex((tp) => tp.pose.order >= fromOrder);
    return idx >= 0 ? idx : 0;
  }, [timeline, fromOrder]);

  const [clockSec, setClockSec] = useState(0);
  const sessionStartSecRef = useRef(0);
  const practicedSecRef = useRef(0);

  const engineRef = useRef<ClassAudioEngine | null>(null);
  const lockRef = useRef<WakeLock | null>(null);
  const stateRef = useRef<PracticeState>(state);
  stateRef.current = state;

  useEffect(() => {
    const engine = createClassAudioEngine({
      onComplete: () => {
        setClockSec(timeline.totalSec);
        setState('complete');
      },
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [timeline.totalSec]);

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

  // Warn on browser tab close while class is running or paused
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

  // Single continuous rAF loop driving clock, ring, captions, layers, and 3D rig
  useEffect(() => {
    if (state !== 'active' && state !== 'closing') return;
    let raf = 0;
    const tick = () => {
      const engine = engineRef.current;
      if (engine) {
        const sec = engine.currentSeconds();
        setClockSec(sec);
        practicedSecRef.current = Math.max(0, sec - sessionStartSecRef.current);
        if (sec >= timeline.closingStartSec && stateRef.current === 'active') {
          setState('closing');
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, timeline.closingStartSec]);

  const beginClass = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    void preloadRigData([...timeline.poses.map((tp) => tp.pose.id), ...rigBridgeIds()]);
    const startSec = timeline.poses[startPoseIdx]?.startSec ?? 0;
    sessionStartSecRef.current = startSec;
    practicedSecRef.current = 0;
    setClockSec(startSec);
    setSettingsOpen(false);
    engine.updatePrefs({
      breathAudio: prefs.breathAudio,
      voiceEnabled: prefs.voiceEnabled,
      volume: prefs.volume,
      muted: prefs.muted,
    });
    engine.start(timeline, startSec);
    setState('active');
  }, [timeline, startPoseIdx, prefs]);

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

  const endClass = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      practicedSecRef.current = Math.max(
        practicedSecRef.current,
        engine.currentSeconds() - sessionStartSecRef.current,
      );
      engine.stop();
    }
    setState('complete');
  }, []);

  const returnToThreshold = useCallback(() => {
    engineRef.current?.stop();
    setClockSec(0);
    setState('threshold');
  }, []);

  const snapshot = useMemo(() => snapshotAt(timeline, clockSec), [timeline, clockSec]);

  const skipPose = useCallback(
    (dir: -1 | 1) => {
      const targetIdx = snapshot.poseIdx + dir;
      if (targetIdx < 0 || targetIdx >= timeline.poses.length) return;
      const targetSec = timeline.poses[targetIdx].startSec;
      engineRef.current?.seek(targetSec);
      setClockSec(targetSec);
    },
    [snapshot.poseIdx, timeline.poses],
  );

  const toggleMute = useCallback(() => {
    setPrefs((p) => ({ ...p, muted: !p.muted }));
  }, []);

  // Keyboard controls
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
        if (stateRef.current === 'threshold') beginClass();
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
  }, [beginClass, togglePause, skipPose, toggleMute]);

  const previewPose = timeline.poses[startPoseIdx]?.pose ?? poses[0];
  const restingBreath = useRestingBreath(prefs.pace);
  const totalMinutes = Math.round(timeline.totalSec / 60);
  const practicedMinutes = Math.max(1, Math.round(practicedSecRef.current / 60));

  return (
    <div className="page pr-page">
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
          <p className="pr-meta">
            {totalMinutes} minutes · {program.id === 'short' ? '8 postures' : '26 postures & 2 breaths'}
          </p>
          {fromOrder !== null && (
            <div className="pr-from-banner">
              <span>
                Starting from #{previewPose.order} · {previewPose.englishName}
              </span>
              <button
                type="button"
                className="pr-from-reset"
                onClick={() => {
                  setFromOrder(null);
                  void navigate('/', { replace: true });
                }}
              >
                Reset
              </button>
            </div>
          )}
        </div>

        <div className="pr-seg" role="group" aria-label="Class length">
          <button
            type="button"
            aria-pressed={program.id === 'full'}
            onClick={() => {
              setProgram(FULL_CLASS);
              setFromOrder(null);
            }}
          >
            Full 26 &amp; 2
          </button>
          <button
            type="button"
            aria-pressed={program.id === 'short'}
            onClick={() => {
              setProgram(SHORT_CLASS);
              setFromOrder(null);
            }}
          >
            Short
          </button>
        </div>

        <div className="pr-actions">
          <button type="button" className="pr-begin" onClick={beginClass}>
            Begin
          </button>
          <button
            type="button"
            className="pr-settings-toggle"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            Audio &amp; pace
          </button>
        </div>

        {settingsOpen && (
          <section className="pr-popover" aria-label="Audio and pace preferences">
            <div className="pr-field">
              <div className="pr-field-head">
                <span>Breath pace</span>
                <span className="pr-field-val">{prefs.pace} in · {prefs.pace} out</span>
              </div>
              <div className="pr-pills" role="group" aria-label="Breath pace">
                <button
                  type="button"
                  aria-pressed={prefs.pace === 6}
                  onClick={() => setPrefs((p) => ({ ...p, pace: 6 }))}
                >
                  6 · 6 Classic
                </button>
                <button
                  type="button"
                  aria-pressed={prefs.pace === 4}
                  onClick={() => setPrefs((p) => ({ ...p, pace: 4 }))}
                >
                  4 · 4 Gentle
                </button>
              </div>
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
                <span className="pr-field-val">{prefs.voiceEnabled ? 'Studio voice' : 'Chimes only'}</span>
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
          </section>
        )}
      </div>

      {inSession &&
        createPortal(
          <StudioStage
            snapshot={snapshot}
            paused={state === 'paused'}
            muted={prefs.muted}
            onTogglePause={togglePause}
            onToggleMute={toggleMute}
            onBack={() => skipPose(-1)}
            onNext={() => skipPose(1)}
            onEndClass={endClass}
          />,
          document.body,
        )}

      {state === 'complete' &&
        createPortal(
          <div className="pr-complete" role="dialog" aria-modal="true" aria-label="Practice complete">
            <p className="eyebrow">26 &amp; 2</p>
            <h1>Practice complete</h1>
            <p>{practicedMinutes} minutes on the mat. Rest gently in savasana.</p>
            <button type="button" className="pr-complete-btn" onClick={returnToThreshold}>
              Return
            </button>
          </div>,
          document.body,
        )}

      {dataRouter && <ClassNavigationGuard active={inSession} onLeave={endClass} />}
    </div>
  );
}
