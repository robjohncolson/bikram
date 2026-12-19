import { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import type { Pose, PoseMotion as Motion, RigData } from '../data';
import { RIG_LIVE, applyFigureFlag, figureRenderer, loadRigData, motionId, rigBridgeIds, rigDataIfLoaded } from '../data';
import { PoseMotion } from '../components/PoseMotion';
import { RigBoundary } from '../components/RigBoundary';
import { holdUntilLoaded } from '../components/rigFallback';
import { playAt } from '../rig';
import type { ClassSnapshot } from '../pacer';
import './StudioStage.css';

const FigureRig = lazy(() => import('../components/FigureRig'));

export interface StudioStageProps {
  snapshot: ClassSnapshot;
  paused: boolean;
  muted: boolean;
  sessionKind?: 'bikram' | 'remedial';
  flaggedPoseIds?: ReadonlySet<string>;
  onFlagPose?: (pose: Pose, segmentLabel: string) => void;
  onUnflagPose?: (poseId: string) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onBack: () => void;
  onNext: () => void;
  onEndClass: () => void;
}

const FLAG_PROMPT_MS = 4000;
const FLAG_TOAST_MS = 1600;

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

function ringScale(snapshot: ClassSnapshot): number {
  const { phase, phaseProgress, pulseActive, cadence, entering, kind } = snapshot.segment;
  const ease = (p: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, p)))) / 2;

  if (phase === 'pulse') {
    if (!pulseActive) return 0.88;
    const p = Math.min(1, Math.max(0, phaseProgress));
    return p < 0.2 ? 0.92 - (p / 0.2) * 0.12 : 0.8 + ((p - 0.2) / 0.8) * 0.12;
  }

  const isWorking = !entering && kind !== 'rest' && kind !== 'situp';
  const floor = isWorking && cadence === '80-20' ? 0.91 : 0.84;
  if (phase === 'inhale') {
    return floor + (1.0 - floor) * ease(phaseProgress);
  }
  return 1.0 - (1.0 - floor) * ease(phaseProgress);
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
  sessionKind = 'bikram',
  flaggedPoseIds,
  onFlagPose,
  onUnflagPose,
  onTogglePause,
  onToggleMute,
  onBack,
  onNext,
  onEndClass,
}: StudioStageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [stage, setStage] = useState(() => stageSize());

  // Tap-to-flag 4-second auto-dismissing confirm pill
  const [flagPrompt, setFlagPrompt] = useState<{
    pose: Pose;
    segmentLabel: string;
    alreadyFlagged: boolean;
  } | null>(null);
  const [flagToast, setFlagToast] = useState<string | null>(null);
  const promptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPromptTimer = useCallback(() => {
    if (promptTimerRef.current !== null) {
      clearTimeout(promptTimerRef.current);
      promptTimerRef.current = null;
    }
  }, []);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPromptTimer();
      clearToastTimer();
    };
  }, [clearPromptTimer, clearToastTimer]);

  const showToast = useCallback(
    (msg: string) => {
      clearToastTimer();
      setFlagToast(msg);
      toastTimerRef.current = setTimeout(() => {
        setFlagToast(null);
        toastTimerRef.current = null;
      }, FLAG_TOAST_MS);
    },
    [clearToastTimer],
  );

  const confirmFlag = useCallback(
    (prompt: { pose: Pose; segmentLabel: string; alreadyFlagged: boolean }) => {
      clearPromptTimer();
      setFlagPrompt(null);
      if (prompt.alreadyFlagged) {
        onUnflagPose?.(prompt.pose.id);
        showToast('Removed mark');
      } else {
        onFlagPose?.(prompt.pose, prompt.segmentLabel);
        showToast(`Marked difficult · ${prompt.pose.englishName.replace(/\s+Pose$/i, '')}`);
      }
    },
    [clearPromptTimer, onFlagPose, onUnflagPose, showToast],
  );

  const canFlag =
    sessionKind === 'bikram' &&
    snapshot.mode === 'active' &&
    Boolean(onFlagPose);

  const handleStageTap = useCallback(() => {
    if (!canFlag) return;
    if (flagPrompt && flagPrompt.pose.id === snapshot.pose.id) {
      confirmFlag(flagPrompt);
      return;
    }
    clearPromptTimer();
    const alreadyFlagged = Boolean(flaggedPoseIds?.has(snapshot.pose.id));
    setFlagPrompt({
      pose: snapshot.pose,
      segmentLabel: snapshot.segment.label,
      alreadyFlagged,
    });
    promptTimerRef.current = setTimeout(() => {
      setFlagPrompt(null);
      promptTimerRef.current = null;
    }, FLAG_PROMPT_MS);
  }, [canFlag, flagPrompt, snapshot.pose, snapshot.segment.label, flaggedPoseIds, confirmFlag, clearPromptTimer]);

  // Dismiss stale flag prompt when pose changes
  useEffect(() => {
    if (flagPrompt && flagPrompt.pose.id !== snapshot.pose.id) {
      clearPromptTimer();
      setFlagPrompt(null);
    }
  }, [flagPrompt, snapshot.pose.id, clearPromptTimer]);

  useEffect(() => {
    rootRef.current?.focus();
    const onResize = () => setStage(stageSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const dlg = confirmRef.current;
    if (!dlg) return;
    if (confirmOpen) dlg.showModal?.();
    else dlg.close?.();
  }, [confirmOpen]);

  const figSize = Math.round(stage * 0.78);
  const isClosing = snapshot.mode === 'closing';
  const isFlagged = Boolean(flaggedPoseIds?.has(snapshot.pose.id));

  // Remedial vault rig sheet loader (when playing a remedial:* pose)
  const remedialRigId = snapshot.remedialRigId;
  const [loadedRemedial, setLoadedRemedial] = useState<RigData | undefined>(undefined);
  useEffect(() => {
    if (!remedialRigId) {
      setLoadedRemedial(undefined);
      return;
    }
    const cached = rigDataIfLoaded(remedialRigId);
    if (cached) {
      setLoadedRemedial(cached);
      return;
    }
    let alive = true;
    loadRigData(remedialRigId)
      .then((d) => {
        if (alive) setLoadedRemedial(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [remedialRigId]);

  const remedialRigData = remedialRigId
    ? (rigDataIfLoaded(remedialRigId) ?? (loadedRemedial?.id === remedialRigId ? loadedRemedial : undefined))
    : undefined;

  // Live 3D rig resolution & hold-until-loaded guard for Bikram poses
  const { search } = useLocation();
  const override = useMemo(() => applyFigureFlag(search), [search]);
  const renderer = figureRenderer(snapshot.pose.id, override, 'class');
  const rig = renderer === 'rig' && !remedialRigId;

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

  const scale = ringScale(snapshot);
  const ringStyle: CSSProperties = { transform: `scale(${scale.toFixed(4)})` };
  const seg = snapshot.segment;
  const isPulse = seg.phase === 'pulse';
  const word = phaseLabel(snapshot);

  const breathCue =
    seg.phase === 'pulse'
      ? undefined
      : { phase: seg.phase, seconds: seg.barSec };

  const remedialBlend = useMemo(() => {
    if (!remedialRigData) return undefined;
    const elapsedInPose = Math.max(0, snapshot.seconds - snapshot.poseStartSec);
    return playAt(remedialRigData, 8, elapsedInPose);
  }, [remedialRigData, snapshot.seconds, snapshot.poseStartSec]);

  return (
    <div
      ref={rootRef}
      className="cm"
      data-state={paused ? 'paused' : isClosing ? 'closing' : 'active'}
      role="dialog"
      aria-modal="true"
      aria-label={
        isClosing
          ? 'Final savasana'
          : `${sessionKind === 'remedial' ? 'Remedial' : 'Practice'} — Posture ${snapshot.poseIdx + 1} of ${snapshot.poseCount}, ${snapshot.pose.englishName}`
      }
      tabIndex={-1}
    >
      <header className="cm-top">
        <div className="cm-top-spacer" aria-hidden="true" />
        <div className="cm-top-title">
          <p className="cm-posture">
            {isClosing
              ? 'Class complete'
              : `${sessionKind === 'remedial' ? 'Remedial ' : 'Posture '}${snapshot.poseIdx + 1} of ${snapshot.poseCount}`}
            {canFlag && isFlagged && <span className="cm-flag-tag">Flagged</span>}
          </p>
          <h2 className="cm-name">{isClosing ? 'Final savasana' : snapshot.pose.englishName}</h2>
          <p className="cm-sanskrit">
            {isClosing ? 'Lie back and let the breath go' : snapshot.pose.sanskritName}
          </p>
          {!isClosing && snapshot.remedialReason && (
            <p className="cm-remedial-reason">{snapshot.remedialReason}</p>
          )}
        </div>
        <div className="cm-top-actions">
          <span className="cm-master-clock" aria-label="Elapsed class time">
            {formatClock(snapshot.seconds)} / {formatClock(snapshot.totalSec)}
          </span>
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
            aria-label="End class"
            onClick={() => setConfirmOpen(true)}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <main className="cm-mid">
        <div
          className="cm-stage"
          style={{ width: stage, height: stage }}
          onClick={canFlag ? handleStageTap : undefined}
        >
          <div className="cm-ring-rest" aria-hidden="true" />
          <div
            className="cm-ring"
            data-phase={paused ? 'idle' : seg.phase}
            style={ringStyle}
            aria-hidden="true"
          />
          {remedialRigData && remedialBlend && figSize > 0 ? (
            <div className="cm-figure">
              <RigBoundary onFail={() => {}}>
                <Suspense fallback={null}>
                  <FigureRig
                    data={remedialRigData}
                    size={figSize}
                    pose={remedialBlend}
                    layers={{ guides: false, ghost: false }}
                    grounded
                    breath={
                      breathCue
                        ? { phase: breathCue.phase, progress: seg.phaseProgress }
                        : undefined
                    }
                  />
                </Suspense>
              </RigBoundary>
            </div>
          ) : (
            shown.motion &&
            figSize > 0 && (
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
                />
              </div>
            )
          )}

          {flagPrompt && (
            <div
              className="cm-flag-pill"
              role="status"
              aria-live="polite"
              onClick={(e) => e.stopPropagation()}
            >
              <span>
                {flagPrompt.alreadyFlagged
                  ? 'Marked difficult'
                  : `Mark ${flagPrompt.pose.englishName.replace(/\s+Pose$/i, '')} difficult?`}
              </span>
              <button
                type="button"
                className="cm-flag-pill-btn"
                onClick={() => confirmFlag(flagPrompt)}
              >
                {flagPrompt.alreadyFlagged ? 'Remove' : 'Yes'}
              </button>
            </div>
          )}

          {!flagPrompt && flagToast && (
            <div className="cm-flag-toast" role="status" aria-live="polite">
              {flagToast}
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
          {canFlag && !flagPrompt && !flagToast && (
            <p className="cm-stage-hint">Tap stage to mark difficult</p>
          )}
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
              ? `Next: ${snapshot.nextPose.englishName}`
              : 'Final savasana follows.'}
        </p>
        <div className="cm-controls">
          {isClosing ? (
            <button type="button" className="cm-primary" onClick={onEndClass}>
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
              {paused && (
                <button type="button" className="cm-quiet" onClick={() => setConfirmOpen(true)}>
                  End class
                </button>
              )}
            </>
          )}
        </div>
      </footer>

      <dialog
        ref={confirmRef}
        className="cm-confirm"
        aria-labelledby="cm-end-title"
        onCancel={(e) => {
          e.preventDefault();
          setConfirmOpen(false);
        }}
      >
        <h2 id="cm-end-title">End this class?</h2>
        <p>You can stay on the mat or return to the threshold.</p>
        <div className="cm-confirm-actions">
          <button type="button" autoFocus onClick={() => setConfirmOpen(false)}>
            Stay
          </button>
          <button
            type="button"
            className="cm-primary"
            onClick={() => {
              setConfirmOpen(false);
              onEndClass();
            }}
          >
            End class
          </button>
        </div>
      </dialog>

      <div className="cm-live" aria-live="polite">
        {seg.label}
      </div>
    </div>
  );
}
