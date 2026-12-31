import { useState } from 'react';
import { plainSessionTakeaway } from '../storage';
import type { CardHit, ReflectStyle } from '../storage';
import { SessionStatsPanel } from './StatsVisuals';
import './CardTrace.css';

export interface CardTraceProps {
  hit: CardHit;
  previousHit?: CardHit;
  allHits?: readonly CardHit[];
  tone?: 'surface' | 'stage';
  label?: string;
  showDate?: boolean;
  analysisStyle?: ReflectStyle;
  onReflect?: () => void;
  reflecting?: boolean;
  reflectError?: string | null;
  onSelectPose?: () => void;
  onDelete?: () => void;
}

const SVG_W = 320;
const SVG_H = 58;
const HR_TOP = 6;
const HR_BOTTOM = 36;
const GRID_Y1 = 44;
const GRID_Y2 = 54;
const BREATH_Y1 = 40;
const BREATH_Y2 = 50;

function formatTimestamp(epochMs: number, showDate: boolean): string {
  const d = new Date(epochMs);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!showDate) return time;
  const date = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${date} · ${time}`;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function CardTrace({
  hit,
  previousHit,
  allHits,
  tone = 'surface',
  label,
  showDate = false,
  analysisStyle = 'technical',
  onReflect,
  reflecting = false,
  reflectError = null,
  onSelectPose,
  onDelete,
}: CardTraceProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const hrSamples = hit.hrSamples ?? [];
  const prevHrSamples = previousHit?.hrSamples ?? [];
  const breathEvents = hit.breathEvents ?? [];
  const hasPrevHr = prevHrSamples.length > 0;
  const hasTrace = hrSamples.length > 0 || breathEvents.length > 0 || hasPrevHr;

  const totalSec = Math.max(1, hit.durationSec, hasPrevHr && previousHit ? previousHit.durationSec : 0);
  const xAt = (tSec: number) => Math.max(0, Math.min(SVG_W, (tSec / totalSec) * SVG_W));

  let hrPoints = '';
  let hrSingle: { x: number; y: number } | null = null;
  let prevHrPoints = '';
  let prevHrSingle: { x: number; y: number } | null = null;
  if (hrSamples.length > 0 || prevHrSamples.length > 0) {
    let minBpm = Infinity;
    let maxBpm = -Infinity;
    for (const s of hrSamples) {
      if (s.bpm < minBpm) minBpm = s.bpm;
      if (s.bpm > maxBpm) maxBpm = s.bpm;
    }
    for (const s of prevHrSamples) {
      if (s.bpm < minBpm) minBpm = s.bpm;
      if (s.bpm > maxBpm) maxBpm = s.bpm;
    }
    const lo = minBpm - 4;
    const hi = maxBpm + 4;
    const span = Math.max(1, hi - lo);
    const yAt = (bpm: number) => HR_BOTTOM - ((bpm - lo) / span) * (HR_BOTTOM - HR_TOP);

    if (prevHrSamples.length === 1) {
      prevHrSingle = { x: xAt(prevHrSamples[0].tSec), y: yAt(prevHrSamples[0].bpm) };
    } else if (prevHrSamples.length > 1) {
      prevHrPoints = prevHrSamples
        .map((s) => `${xAt(s.tSec).toFixed(1)},${yAt(s.bpm).toFixed(1)}`)
        .join(' ');
    }

    if (hrSamples.length === 1) {
      hrSingle = { x: xAt(hrSamples[0].tSec), y: yAt(hrSamples[0].bpm) };
    } else if (hrSamples.length > 1) {
      hrPoints = hrSamples
        .map((s) => `${xAt(s.tSec).toFixed(1)},${yAt(s.bpm).toFixed(1)}`)
        .join(' ');
    }
  }

  const gridTicks: number[] = [];
  for (const seg of hit.segments) {
    if (seg.recommendedBreaths <= 0) continue;
    const segLen = Math.max(0, seg.endSec - seg.startSec);
    if (segLen <= 0) continue;
    const step = segLen / seg.recommendedBreaths;
    for (let i = 0; i < seg.recommendedBreaths; i++) {
      gridTicks.push(xAt(seg.startSec + i * step + step * 0.5));
    }
  }

  const hasPlanned =
    hit.completed === false &&
    typeof hit.plannedDurationSec === 'number' &&
    hit.plannedDurationSec > hit.durationSec;

  const summaryParts: string[] = [];
  if (hit.breathSummary) {
    const { heardCount, recommendedCount, confidence } = hit.breathSummary;
    const confNote = confidence === 'clear' ? '' : ` (${confidence})`;
    summaryParts.push(`~${heardCount}/${recommendedCount} breaths${confNote}`);
  }
  if (hit.hrSummary) {
    const { startBpm, peakBpm, endBpm, recoveryDropBpm } = hit.hrSummary;
    const dropNote = recoveryDropBpm ? ` · −${recoveryDropBpm} rest` : '';
    summaryParts.push(`HR ${startBpm} → ${peakBpm} → ${endBpm}${dropNote}`);
  }
  if (summaryParts.length === 0) {
    summaryParts.push(
      hasPlanned
        ? `${formatDuration(hit.durationSec)} of ${formatDuration(hit.plannedDurationSec!)} logged`
        : `${formatDuration(hit.durationSec)} logged`,
    );
  }

  const partialSuffix =
    hit.completed === false
      ? hasPlanned
        ? ` · ${formatDuration(hit.durationSec)} of ${formatDuration(hit.plannedDurationSec!)} · partial`
        : ` · ${formatDuration(hit.durationSec)} · partial`
      : '';

  let prevNote: string | null = null;
  if (previousHit) {
    const prevParts: string[] = [
      formatTimestamp(previousHit.completedAt, previousHit.dateKey !== hit.dateKey || showDate),
    ];
    if (previousHit.breathSummary) {
      const { heardCount, recommendedCount, confidence } = previousHit.breathSummary;
      const confNote = confidence === 'clear' ? '' : ` (${confidence})`;
      prevParts.push(`~${heardCount}/${recommendedCount} breaths${confNote}`);
    }
    if (previousHit.hrSummary) {
      const { startBpm, peakBpm, endBpm } = previousHit.hrSummary;
      prevParts.push(`HR ${startBpm} → ${peakBpm} → ${endBpm}`);
    }
    if (!previousHit.breathSummary && !previousHit.hrSummary) {
      prevParts.push(formatDuration(previousHit.durationSec));
    }
    prevNote = `Prev · ${prevParts.join(' · ')}`;
  }

  const isBreathCard = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
  const hrSummary = hit.hrSummary;
  const breathSummary = hit.breathSummary;
  const insightParts: string[] = [];
  if (isBreathCard) {
    if (hrSummary?.settlingDeltaBpm !== undefined && hrSummary.settlingDeltaBpm >= 2) {
      insightParts.push(`HR −${hrSummary.settlingDeltaBpm} bpm`);
    }
    if (
      hrSummary?.rsaAmplitudeBpm !== undefined &&
      hrSummary.rsaAmplitudeBpm >= 1.5 &&
      hrSummary.coherence !== undefined
    ) {
      insightParts.push(
        `RSA ${hrSummary.rsaAmplitudeBpm} bpm · R² ${Math.round(hrSummary.coherence * 100)}%`,
      );
    }
  } else {
    if (hrSummary && hrSummary.peakBpm - hrSummary.startBpm >= 4) {
      insightParts.push(`Peak +${hrSummary.peakBpm - hrSummary.startBpm} bpm`);
    }
    if (hrSummary?.recoveryRateBpmPerMin !== undefined && hrSummary.recoveryRateBpmPerMin >= 4) {
      insightParts.push(`${hrSummary.recoveryRateBpmPerMin} bpm/min recovery`);
    }
  }
  if (hrSummary?.rmssdEarlyMs !== undefined && hrSummary?.rmssdLateMs !== undefined) {
    insightParts.push(`HRV ${hrSummary.rmssdEarlyMs} → ${hrSummary.rmssdLateMs} ms`);
  } else if (hrSummary?.rmssdMs !== undefined) {
    insightParts.push(`HRV ${hrSummary.rmssdMs} ms`);
  }
  if (breathSummary?.breathsPerMin !== undefined) {
    insightParts.push(`${breathSummary.breathsPerMin} br/min`);
  }
  if (isBreathCard) {
    if (breathSummary?.nostrilBalance === 'balanced') {
      insightParts.push('Nostrils balanced');
    } else if (breathSummary?.nostrilBalance === 'left-open') {
      insightParts.push('Left nostril clearer');
    } else if (breathSummary?.nostrilBalance === 'right-open') {
      insightParts.push('Right nostril clearer');
    }
  }
  if (breathSummary?.holdGapCount && breathSummary.longestGapSec) {
    insightParts.push(
      `${breathSummary.holdGapCount} breath pause${breathSummary.holdGapCount === 1 ? '' : 's'} (${breathSummary.longestGapSec}s)`,
    );
  }

  return (
    <article className="ct">
      <div className="ct-head">
        {onSelectPose ? (
          <button type="button" className="ct-title ct-title-btn" onClick={onSelectPose}>
            {label ?? `#${hit.poseOrder}`}
          </button>
        ) : (
          <span className="ct-title">{label ?? `#${hit.poseOrder}`}</span>
        )}
        <span className="ct-meta">
          {formatTimestamp(hit.completedAt, showDate)} · {hit.sets} {hit.sets === 1 ? 'set' : 'sets'}
          {partialSuffix}
        </span>
      </div>

      {analysisStyle === 'plain' ? (
        (() => {
          const takeaway = plainSessionTakeaway(hit, previousHit);
          return (
            <div className="ct-plain">
              <p className="ct-plain-verdict">{takeaway.verdict}</p>
              <p className="ct-plain-detail">{takeaway.detail}</p>
              {takeaway.tip && <p className="ct-plain-tip">{takeaway.tip}</p>}
            </div>
          );
        })()
      ) : (
        <>
          <p className="ct-summary">{summaryParts.join(' · ')}</p>
          {insightParts.length > 0 && <p className="ct-insights">{insightParts.join(' · ')}</p>}
          {prevNote && <p className="ct-prev-note">{prevNote}</p>}
        </>
      )}

      {hasTrace && (
        <svg
          className="ct-svg"
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label={`Trace: ${summaryParts.join(', ')}`}
          preserveAspectRatio="none"
        >
          {hit.segments
            .filter((seg) => seg.kind === 'rest')
            .map((seg) => {
              const x1 = xAt(seg.startSec);
              const x2 = xAt(seg.endSec);
              return (
                <rect
                  key={`rest-${seg.index}`}
                  className="ct-band-rest"
                  x={x1}
                  y={0}
                  width={Math.max(1, x2 - x1)}
                  height={SVG_H}
                />
              );
            })}

          {breathEvents
            .filter(
              (ev) =>
                (ev.phase === 'inhale' || ev.phase === 'exhale') &&
                ev.durationSec !== undefined &&
                ev.durationSec > 0,
            )
            .map((ev, i) => {
              const x1 = xAt(ev.tSec);
              const x2 = xAt(ev.tSec + (ev.durationSec ?? 0));
              return (
                <rect
                  key={`bb-${i}`}
                  className="ct-breath-band"
                  data-phase={ev.phase}
                  x={x1}
                  y={2}
                  width={Math.max(2, x2 - x1)}
                  height={HR_BOTTOM - 2}
                />
              );
            })}

          {gridTicks.map((x, i) => (
            <line
              key={`g-${i}`}
              className="ct-grid-tick"
              x1={x}
              y1={GRID_Y1}
              x2={x}
              y2={GRID_Y2}
            />
          ))}

          {breathEvents.map((ev, i) => (
            <line
              key={`b-${i}`}
              className="ct-breath-tick"
              data-phase={ev.phase ?? ev.kind}
              x1={xAt(ev.tSec)}
              y1={BREATH_Y1}
              x2={xAt(ev.tSec)}
              y2={BREATH_Y2}
            />
          ))}

          {prevHrPoints && <polyline className="ct-hr-prev-line" points={prevHrPoints} />}
          {prevHrSingle && (
            <circle className="ct-hr-prev-dot" cx={prevHrSingle.x} cy={prevHrSingle.y} r={2.5} />
          )}
          {hrPoints && <polyline className="ct-hr-line" points={hrPoints} />}
          {hrSingle && <circle className="ct-hr-dot" cx={hrSingle.x} cy={hrSingle.y} r={3} />}
        </svg>
      )}

      {analysisStyle !== 'plain' &&
        (hit.hrSummary || hit.breathSummary || (hit.hrSamples?.length ?? 0) >= 8) && (
          <SessionStatsPanel
            hit={hit}
            allHits={allHits ?? (previousHit ? [previousHit, hit] : [hit])}
            tone={tone}
          />
        )}

      {hit.reflection && <p className="ct-reflection">{hit.reflection}</p>}

      {(onReflect || onDelete) && (
        <div className="ct-reflect-row">
          {onReflect && (
            <button
              type="button"
              className={hit.reflection ? 'ct-rewrite-btn' : 'ct-reflect-btn'}
              disabled={reflecting}
              onClick={onReflect}
            >
              {reflecting
                ? analysisStyle === 'plain'
                  ? 'Writing summary…'
                  : 'Writing field note…'
                : hit.reflection
                  ? 'Rewrite'
                  : analysisStyle === 'plain'
                    ? 'Plain summary'
                    : 'Field note'}
            </button>
          )}
          {onDelete &&
            (confirmDelete ? (
              <span className="ct-delete-group">
                <button
                  type="button"
                  className="ct-delete-confirm"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDelete();
                  }}
                >
                  Remove?
                </button>
                <button
                  type="button"
                  className="ct-delete-cancel"
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="ct-delete-btn"
                onClick={() => setConfirmDelete(true)}
              >
                Delete
              </button>
            ))}
          {reflectError && <span className="ct-reflect-err">{reflectError}</span>}
        </div>
      )}
    </article>
  );
}
