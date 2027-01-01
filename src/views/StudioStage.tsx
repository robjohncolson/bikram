import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { PoseMotion as Motion } from '../data';
import { RIG_LIVE, applyFigureFlag, figureRenderer, loadRigData, motionId, rigBridgeIds, rigDataIfLoaded } from '../data';
import { BreathSparkles } from '../components/BreathSparkles';
import {
  readPracticeBreathSession,
  touchPracticeBreathSession,
  writePracticeBreathInversion,
} from '../components/practiceBreathSession';
import { HyperbolicTree } from '../components/HyperbolicTree';
import { useStudioChrome } from '../components/StudioChromeContext';
import {
  createBreathWarmthState,
  createPhaseVerdictState,
  createPoseSolarizeState,
  stepBreathWarmth,
  stepPhaseVerdict,
  stepPoseSolarize,
} from '../components/sparklesEngine';
import type { SparkleSync } from '../components/sparklesEngine';
import { PoseMotion } from '../components/PoseMotion';
import { holdUntilLoaded } from '../components/rigFallback';
import { createDubSynth } from '../pacer';
import type { ClassSnapshot, DubSynth, StarVoiceInput } from '../pacer';
import { createPhysicalEntropySource } from '../sensors';
import type { BreathLiveState, PhysicalEntropySource } from '../sensors';
import './StudioStage.css';

const FALLBACK_ENTROPY = createPhysicalEntropySource();

export interface StudioStageProps {
  snapshot: ClassSnapshot;
  paused: boolean;
  muted: boolean;
  loggedToast?: string | null;
  liveBpm?: number | null;
  breathLiveState?: BreathLiveState | null;
  breathDraft?: number;
  heartPaceLabel?: string | null;
  entropy?: PhysicalEntropySource;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onBack: () => void;
  onNext: () => void;
  onCheckOut: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function stageSize(): number {
  if (typeof window === 'undefined') return 280;
  const w = window.innerWidth;
  const h = window.innerHeight;
  return Math.max(140, Math.round(Math.min(w * 0.88, h - 380, 720)));
}

function phaseLabel(snapshot: ClassSnapshot): string {
  const { phase, cadence, entering, kind, pulseActive } = snapshot.segment;
  if (phase === 'pulse') return pulseActive ? 'Pulse' : 'Recover';
  const isWorking = !entering && kind !== 'rest' && kind !== 'situp';
  if (isWorking && cadence === '80-20') {
    return phase === 'inhale' ? '80/20 · sip in' : '80/20 · steady out';
  }
  if (isWorking && cadence === 'lengthen-deepen') {
    return phase === 'inhale' ? 'Inhale · lengthen' : 'Exhale · deepen';
  }
  return phase === 'inhale' ? 'Inhale' : 'Exhale';
}

function MuteIcon({ muted }: { muted: boolean }) {
  return muted ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function StudioStage({
  snapshot,
  paused,
  muted,
  loggedToast = null,
  liveBpm = null,
  breathLiveState = null,
  breathDraft = 0,
  heartPaceLabel = null,
  entropy = FALLBACK_ENTROPY,
  onTogglePause,
  onToggleMute,
  onBack,
  onNext,
  onCheckOut,
}: StudioStageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const chrome = useStudioChrome();
  const stageRef = useRef<number>(stageSize());
  const [, bumpStage] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    rootRef.current?.focus();
    const onResize = () => {
      stageRef.current = stageSize();
      bumpStage();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stage = stageRef.current;
  const figSize = Math.round(stage * 0.78);
  const isClosing = snapshot.mode === 'closing';

  // Live 3D rig resolution & hold-until-loaded guard for Bikram poses
  const { search } = useLocation();
  const override = useMemo(() => applyFigureFlag(search), [search]);
  const renderer = figureRenderer(snapshot.pose.id, override, 'class');
  const rig = renderer === 'rig';

  useEffect(() => {
    if (!rig) return;
    for (const id of [snapshot.pose.id, ...rigBridgeIds(), ...RIG_LIVE]) {
      loadRigData(id).catch(() => {});
    }
  }, [rig, snapshot.pose.id]);

  const [, sheetArrived] = useReducer((n: number) => n + 1, 0);
  const nextMotion: Motion | undefined = snapshot.figureMotion ?? snapshot.pose.motion;
  const wanted = {
    motion: nextMotion,
    pose: rig ? snapshot.figurePose : undefined,
    frame: snapshot.figureFrame?.frame,
    sheet: rig && nextMotion ? motionId(snapshot.figurePose?.motion ?? nextMotion) : undefined,
  };
  const heldRef = useRef<typeof wanted | undefined>(undefined);
  const failedRef = useRef(new Set<string>());
  const settled = (id: string) => rigDataIfLoaded(id) !== undefined || failedRef.current.has(id);
  const shown = rig ? holdUntilLoaded(heldRef.current, wanted, settled) : wanted;
  heldRef.current = shown;

  const waitingFor = wanted.sheet && shown !== wanted ? wanted.sheet : undefined;
  useEffect(() => {
    if (!waitingFor) return;
    let alive = true;
    const arrived = () => {
      if (alive) sheetArrived();
    };
    loadRigData(waitingFor).then(arrived, () => {
      failedRef.current.add(waitingFor);
      arrived();
    });
    return () => {
      alive = false;
    };
  }, [waitingFor]);

  const seg = snapshot.segment;
  const isPulse = seg.phase === 'pulse';
  const word = phaseLabel(snapshot);

  const breathCue =
    seg.phase === 'pulse'
      ? undefined
      : { phase: seg.phase, seconds: seg.barSec };

  const isRestSegment = seg.kind === 'rest' || seg.kind === 'situp';
  const isActivelyBreathing =
    breathLiveState === 'inhaling' || breathLiveState === 'exhaling';
  const sparklesActive = !paused && !isClosing && !isRestSegment && breathLiveState !== null;
  const verdictPhaseKey = `${snapshot.poseIdx}-${seg.index}-${seg.breathIndex}-${seg.phase}`;
  const verdictRef = useRef(createPhaseVerdictState());
  const lastClockRef = useRef<number | null>(null);
  const [phaseVerdict, setPhaseVerdict] = useState<SparkleSync>('neutral');

  useEffect(() => {
    if (
      !sparklesActive ||
      isRestSegment ||
      (seg.phase !== 'inhale' && seg.phase !== 'exhale')
    ) {
      verdictRef.current = createPhaseVerdictState();
      lastClockRef.current = null;
      setPhaseVerdict('neutral');
      return;
    }
    const prevClock = lastClockRef.current;
    const dt =
      prevClock === null
        ? 0.05
        : Math.max(0, Math.min(0.25, snapshot.seconds - prevClock));
    lastClockRef.current = snapshot.seconds;
    const next = stepPhaseVerdict(verdictRef.current, {
      active: true,
      phaseKey: verdictPhaseKey,
      plannedPhase: seg.phase,
      stepElapsedSec: seg.phaseProgress * seg.barSec,
      stepDurationSec: seg.barSec,
      dt,
      liveState: breathLiveState,
    });
    verdictRef.current = next;
    setPhaseVerdict((prev) => (prev === next.verdict ? prev : next.verdict));
  }, [
    sparklesActive,
    isRestSegment,
    seg.phase,
    seg.barSec,
    seg.phaseProgress,
    verdictPhaseKey,
    snapshot.seconds,
    breathLiveState,
  ]);

  const breathSync: SparkleSync =
    isClosing || isRestSegment || paused || breathLiveState === null
      ? 'neutral'
      : isPulse
        ? breathLiveState === 'pulse' || isActivelyBreathing
          ? 'aligned'
          : 'neutral'
        : phaseVerdict !== 'neutral'
          ? phaseVerdict
          : isActivelyBreathing
            ? 'aligned'
            : 'neutral';

  const sparklesSync: SparkleSync =
    breathSync === 'counter'
      ? 'counter'
      : isPulse
        ? breathSync
        : isActivelyBreathing && breathSync === 'aligned'
          ? 'aligned'
          : 'neutral';

  const warmthPhaseKey = `${snapshot.poseIdx}-${seg.index}-${seg.breathIndex}-${seg.phase}`;
  const pranaPhaseKey = isPulse ? `${snapshot.poseIdx}-${seg.index}-pulse` : warmthPhaseKey;
  const restoredBreath = readPracticeBreathSession();
  const warmthRef = useRef(restoredBreath?.warmth ?? createBreathWarmthState());
  const [breathWarmth, setBreathWarmth] = useState(restoredBreath?.warmth.warmth ?? 0);
  const poseSolarRef = useRef(restoredBreath?.solar ?? createPoseSolarizeState());
  const [poseRadianceState, setPoseRadianceState] = useState(restoredBreath?.solar.radiance ?? 0);
  useEffect(() => {
    touchPracticeBreathSession();
    if (paused) return;
    const solarActive = !isClosing && !isRestSegment && breathLiveState !== null;
    const next = stepBreathWarmth(warmthRef.current, {
      active: solarActive,
      phaseKey: warmthPhaseKey,
      breathSync,
      persist: true,
    });
    warmthRef.current = next;
    setBreathWarmth((prev) => (Math.abs(next.warmth - prev) > 0.001 ? next.warmth : prev));

    const nextSolar = stepPoseSolarize(poseSolarRef.current, {
      active: solarActive,
      phaseKey: warmthPhaseKey,
      breathSync,
      persist: true,
    });
    poseSolarRef.current = nextSolar;
    setPoseRadianceState((prev) => (Math.abs(nextSolar.radiance - prev) > 0.001 ? nextSolar.radiance : prev));
    writePracticeBreathInversion(nextSolar, next);
  }, [paused, isClosing, isRestSegment, breathLiveState, warmthPhaseKey, breathSync]);

  const poseRadiance = poseRadianceState;

  const dubSynthRef = useRef<DubSynth | null>(null);
  const starVoicesRef = useRef<readonly StarVoiceInput[]>([]);
  const starTriggerMapRef = useRef<Map<string, number>>(new Map());
  const handleConstellationChange = useCallback((stars: readonly StarVoiceInput[]) => {
    starVoicesRef.current = stars;
    dubSynthRef.current?.setStars(stars);
  }, []);
  const synthCycleBeats = Math.max(2, Math.min(16, Math.round(seg.barSec)));
  useEffect(() => {
    return () => {
      dubSynthRef.current?.dispose();
      dubSynthRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (chrome.dubSynthEnabled && !paused && !muted && !isClosing) {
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
        liveBpm,
        phase: isRestSegment ? 'rest' : seg.phase,
        nostril: 'both',
        holdTier: 0,
        warmth: breathWarmth,
        volume: chrome.dubSynthVolume,
        cycleBeats: synthCycleBeats,
        stars: starVoicesRef.current,
      });
    } else {
      dubSynthRef.current?.stop();
    }
  }, [
    chrome.dubSynthEnabled,
    chrome.dubSynthVolume,
    paused,
    muted,
    isClosing,
    liveBpm,
    isRestSegment,
    seg.phase,
    breathWarmth,
    synthCycleBeats,
  ]);
  const twilightOpacity = Math.sin(Math.min(1, poseRadiance) * Math.PI) * 0.9;
  const invertOpacity = Math.max(0, Math.min(1, (poseRadiance - 0.1) / 0.9));
  const isSolarBright = poseRadiance >= 0.56;

  const treeResting = isClosing || isRestSegment;
  const treePhase: 'inhale' | 'exhale' | 'hold' | 'rest' = treeResting
    ? 'rest'
    : seg.phase === 'pulse'
      ? 'hold'
      : seg.phase;
  const treeNostril: 'left' | 'right' | 'both' =
    treeResting || isPulse ? 'both' : seg.phase === 'inhale' ? 'left' : 'right';
  const treeProgress = treeResting || isPulse ? 0 : seg.phaseProgress;
  const treeStepKey = treeResting
    ? 'idle'
    : isPulse
      ? `${snapshot.poseIdx}:${seg.index}:pulse`
      : `${snapshot.poseIdx}:${seg.index}:${seg.breathIndex}:${seg.phase}`;

  return (
    <div
      ref={rootRef}
      className="cm"
      data-state={paused ? 'paused' : isClosing ? 'closing' : 'active'}
      data-sync={breathSync}
      data-solar-bright={isSolarBright ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={
        isClosing
          ? 'Final savasana'
          : `Practice — Posture ${snapshot.pose.order}, ${snapshot.pose.englishName}`
      }
      tabIndex={-1}
    >
      <div
        className="cm-solar-twilight"
        style={{ opacity: twilightOpacity.toFixed(3) }}
        aria-hidden="true"
      />
      <div
        className="cm-solar-invert"
        style={{ opacity: invertOpacity.toFixed(3) }}
        aria-hidden="true"
      />
      <BreathSparkles
        fullscreen
        active={sparklesActive}
        plannedPhase={isRestSegment || isClosing ? 'rest' : seg.phase}
        breathSync={sparklesSync}
        intensity={breathDraft}
        warmth={breathWarmth}
        iridescence={poseRadiance}
        solarize={poseRadiance}
        holdTier={Math.floor(poseRadiance * 3.99)}
        liveBpm={liveBpm}
        phaseKey={pranaPhaseKey}
        paused={paused}
        persistSession
        persistHold
        size={Math.round(stage * 1.2)}
        onConstellationChange={handleConstellationChange}
        triggeredStarKeysRef={starTriggerMapRef}
      />
      <header className="cm-top">
        <div className="cm-top-spacer" aria-hidden="true" />
        <div className="cm-top-title">
          <p className="cm-posture">
            {isClosing
              ? 'Closing rest'
              : `Card ${snapshot.pose.order} · ${snapshot.poseIdx + 1} of ${snapshot.poseCount}`}
          </p>
          <h2 className="cm-name">{isClosing ? 'Final savasana' : snapshot.pose.englishName}</h2>
          <p className="cm-sanskrit">
            {isClosing ? 'Lie back and let the breath go' : snapshot.pose.sanskritName}
          </p>
        </div>
        <div className="cm-top-actions">
          {breathLiveState !== null && (
            <span
              className="cm-sensor-mic"
              data-state={breathLiveState}
              aria-label={`Breath listener: ${breathLiveState}`}
              title={`Breath mic: ${breathLiveState}`}
            />
          )}
          {liveBpm !== null && (
            <span className="cm-sensor-bpm" aria-label="Live heart rate">
              {liveBpm} bpm
            </span>
          )}
          {heartPaceLabel && (
            <span className="cm-pace-pill" aria-label="Heart-paced breath duration">
              {heartPaceLabel}
            </span>
          )}
          <span className="cm-master-clock" aria-label="Elapsed practice time">
            {formatClock(snapshot.seconds)} / {formatClock(snapshot.totalSec)}
          </span>
          <button
            type="button"
            className="cm-tool-btn"
            onClick={() => chrome.openSheet('sensors')}
          >
            Settings
          </button>
          <button
            type="button"
            className="cm-tool-btn"
            onClick={() => chrome.openSheet('stats')}
          >
            Log
          </button>
          <button
            type="button"
            className="cm-icon-btn"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            onClick={onToggleMute}
          >
            <MuteIcon muted={muted} />
          </button>
          <button
            type="button"
            className="cm-icon-btn"
            aria-label="Check out"
            onClick={onCheckOut}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <main className="cm-mid">
        <div className="cm-stage" style={{ width: stage, height: stage }}>
          <div
            className="cm-tree-backdrop"
            data-rest={treeResting ? 'true' : undefined}
            aria-hidden="true"
          >
            <HyperbolicTree
              entropy={entropy}
              plannedPhase={treePhase}
              activeNostril={treeNostril}
              phaseProgress={treeProgress}
              stepKey={treeStepKey}
              breathSync={breathSync}
              liveBpm={liveBpm}
              breathDraft={breathDraft}
              warmth={breathWarmth}
              solarize={poseRadiance}
              paused={paused}
              size={stage}
            />
          </div>
          {shown.motion && figSize > 0 && (
            <div className="cm-figure">
              <PoseMotion
                motion={shown.motion}
                size={figSize}
                showStages={false}
                breath={breathCue}
                breathPaused={paused}
                breathProgress={isPulse ? undefined : seg.phaseProgress}
                layers={{
                  guides: snapshot.activeLayer === 'guides',
                  ghost: snapshot.activeLayer === 'ghost',
                }}
                fadeLayers
                frame={shown.frame}
                renderer={renderer}
                pose={shown.pose}
                themeKey={isSolarBright ? 'solar' : 'dim'}
              />
            </div>
          )}

          {loggedToast && (
            <div className="cm-logged-toast" role="status" aria-live="polite">
              {loggedToast}
            </div>
          )}
        </div>

        <div className="cm-readout">
          <div className="cm-seg-row">
            {seg.label && (
              <p className="cm-seg" data-kind={seg.kind}>
                {seg.label}
              </p>
            )}
            <span className="cm-seg-rem">{formatClock(seg.remainingSec)}</span>
          </div>

          {!isPulse && seg.breathCount <= 24 ? (
            <div
              className="cm-breaths"
              role="img"
              aria-label={`Breath ${seg.breathIndex + 1} of ${seg.breathCount}`}
            >
              {Array.from({ length: seg.breathCount }, (_, i) => (
                <span
                  key={i}
                  className={
                    'cm-dot' +
                    (i < seg.breathIndex ? ' is-done' : i === seg.breathIndex ? ' is-now' : '')
                  }
                />
              ))}
            </div>
          ) : (
            <p className="cm-pulse-count">
              {isPulse
                ? `Beat ${seg.breathIndex + 1} of ${seg.breathCount}`
                : `Breath ${seg.breathIndex + 1} of ${seg.breathCount}`}
            </p>
          )}

          <p className="cm-phase" data-phase={seg.phase}>
            <span className="cm-phase-word">{word}</span>
            {!isPulse && (
              <span className="cm-counts" aria-hidden="true">
                {Array.from({ length: seg.barSec }, (_, i) => (
                  <span key={i} className={'cm-pip' + (i <= seg.beatInBar ? ' is-on' : '')} />
                ))}
              </span>
            )}
          </p>

          <div className="cm-caption-wrap" aria-live="polite">
            {paused ? (
              <p className="cm-paused-badge">Paused</p>
            ) : (
              <p className="cm-caption" data-visible={Boolean(snapshot.activeCaption)}>
                {snapshot.activeCaption ?? ''}
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="cm-bottom">
        <div className="cm-bar" aria-hidden="true">
          <span style={{ width: `${(snapshot.progress * 100).toFixed(2)}%` }} />
        </div>
        <p className="cm-next">
          {isClosing
            ? 'The bell rings cleanly when finished.'
            : snapshot.nextPose
              ? `Next: #${snapshot.nextPose.order} ${snapshot.nextPose.englishName}`
              : 'Final savasana follows.'}
        </p>
        <div className="cm-controls">
          {isClosing ? (
            <button type="button" className="cm-primary" onClick={onCheckOut}>
              Finish early
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onBack}
                disabled={snapshot.poseIdx <= 0}
                aria-label="Previous posture"
              >
                ‹
              </button>
              <button type="button" className="cm-primary" onClick={onTogglePause}>
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={snapshot.poseIdx >= snapshot.poseCount - 1}
                aria-label="Next posture"
              >
                ›
              </button>
              <button type="button" className="cm-quiet" onClick={onCheckOut}>
                Check out
              </button>
            </>
          )}
        </div>
      </footer>

      <div className="cm-live" aria-live="polite">
        {seg.label}
      </div>
    </div>
  );
}
