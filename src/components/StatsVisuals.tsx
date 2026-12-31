import { useState } from 'react';
import {
  PERSONAL_NORMAL_MIN_OTHER_SESSIONS,
  analyzeSettlingAcrossSessions,
  buildScatterPair,
  computeBreathWaveFit,
  computeMetricDistributions,
  computePhaseFoldedBreathWave,
  describeSessionHrDrift,
  extractSetComparisonPairs,
  formatPValue,
  normalPdf,
  studentTPdf,
} from '../sensors/statistics';
import type {
  BreathWaveFit,
  MetricDistribution,
  PhaseFoldedBreathWave,
  ScatterDataset,
  SessionHrDrift,
  SessionLevelTTest,
  SetComparisonPair,
} from '../sensors/statistics';
import type { CardHit } from '../storage';
import './StatsVisuals.css';

const CURVE_W = 240;
const CURVE_H = 68;
const CURVE_PAD_X = 12;
const CURVE_PAD_TOP = 8;
const CURVE_BASE_Y = 50;

function curvePath(
  minX: number,
  maxX: number,
  pdf: (x: number) => number,
  maxPdf: number,
  steps = 64,
  w = CURVE_W,
  baseY = CURVE_BASE_Y,
  padTop = CURVE_PAD_TOP,
  padX = CURVE_PAD_X,
): { line: string; xAt: (x: number) => number; yAt: (y: number) => number } {
  const usableW = w - padX * 2;
  const usableH = baseY - padTop;
  const xAt = (x: number) => padX + ((x - minX) / (maxX - minX)) * usableW;
  const yAt = (y: number) => baseY - (y / maxPdf) * usableH;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = minX + ((maxX - minX) * i) / steps;
    pts.push(`${i === 0 ? 'M' : 'L'}${xAt(x).toFixed(1)},${yAt(pdf(x)).toFixed(1)}`);
  }
  return { line: pts.join(' '), xAt, yAt };
}

function shadedPath(
  fromX: number,
  toX: number,
  pdf: (x: number) => number,
  xAt: (x: number) => number,
  yAt: (y: number) => number,
  baseY: number,
  steps = 36,
): string {
  if (toX <= fromX) return '';
  const pts: string[] = [`M${xAt(fromX).toFixed(1)},${baseY.toFixed(1)}`];
  for (let i = 0; i <= steps; i++) {
    const x = fromX + ((toX - fromX) * i) / steps;
    pts.push(`L${xAt(x).toFixed(1)},${yAt(pdf(x)).toFixed(1)}`);
  }
  pts.push(`L${xAt(toX).toFixed(1)},${baseY.toFixed(1)}Z`);
  return pts.join(' ');
}

function formatMetricVal(value: number, unit: string): string {
  return unit === '%'
    ? `${Math.round(value)}%`
    : `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`;
}

export interface NormalCurveSvgProps {
  dist: MetricDistribution;
  compact?: boolean;
  tone?: 'surface' | 'stage';
}

export function NormalCurveSvg({
  dist,
  compact = false,
  tone = 'surface',
}: NormalCurveSvgProps) {
  const est = dist.personal;
  if (!est) return null;

  const zClamped = Math.max(-3.1, Math.min(3.1, est.z));
  const maxPdf = normalPdf(0);
  const w = compact ? 92 : CURVE_W;
  const h = compact ? 28 : CURVE_H;
  const baseY = compact ? 24 : CURVE_BASE_Y;
  const padTop = compact ? 3 : CURVE_PAD_TOP;
  const padX = compact ? 3 : CURVE_PAD_X;
  const { line, xAt, yAt } = curvePath(
    -3.2,
    3.2,
    normalPdf,
    maxPdf,
    compact ? 32 : 64,
    w,
    baseY,
    padTop,
    padX,
  );
  const fill = shadedPath(-3.2, zClamped, normalPdf, xAt, yAt, baseY, compact ? 18 : 36);
  const pinX = xAt(zClamped);
  const pinY = yAt(normalPdf(zClamped));

  if (compact) {
    return (
      <svg
        className="sv-svg sv-svg--compact"
        data-tone={tone}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${dist.label}: z ${est.z.toFixed(2)}, ${est.percentile}th percentile of other sits`}
      >
        <path className="sv-shade" d={fill} />
        <path className="sv-curve" d={line} />
        <line className="sv-axis" x1={padX} y1={baseY} x2={w - padX} y2={baseY} />
        <line className="sv-pin" x1={pinX} y1={baseY} x2={pinX} y2={pinY} />
        <circle className="sv-dot" cx={pinX} cy={pinY} r={2.2} />
      </svg>
    );
  }

  const band2 = shadedPath(-2, 2, normalPdf, xAt, yAt, baseY, 32);
  const band1 = shadedPath(-1, 1, normalPdf, xAt, yAt, baseY, 24);
  const ticks = [-2, -1, 0, 1, 2];

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">{dist.label}</span>
        <span className="sv-card-stat">
          z = {est.z >= 0 ? '+' : ''}
          {est.z.toFixed(2)} · {est.percentile}th pct (n = {est.n} other)
        </span>
      </div>
      <p className="sv-meaning">{dist.plainMeaning}</p>
      <svg
        className="sv-svg"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${dist.label} personal normal curve: ${est.sentence}`}
      >
        <path className="sv-band-2" d={band2} />
        <path className="sv-band-1" d={band1} />
        <path className="sv-shade" d={fill} />
        <path className="sv-curve" d={line} />
        <line className="sv-axis" x1={padX} y1={baseY} x2={w - padX} y2={baseY} />
        {ticks.map((tk) => (
          <g key={tk}>
            <line className="sv-tick" x1={xAt(tk)} y1={baseY - 2} x2={xAt(tk)} y2={baseY + 2} />
            <text className="sv-tick-label" x={xAt(tk)} y={h - 3} textAnchor="middle">
              {tk === 0 ? 'μ' : `${tk > 0 ? '+' : ''}${tk}σ`}
            </text>
          </g>
        ))}
        <line className="sv-pin" x1={pinX} y1={baseY} x2={pinX} y2={pinY} />
        <circle className="sv-dot" cx={pinX} cy={pinY} r={3} />
      </svg>
      <p className="sv-sentence">{est.sentence}</p>
    </div>
  );
}

export interface PriorDotplotSvgProps {
  dist: MetricDistribution;
  tone?: 'surface' | 'stage';
}

export function PriorDotplotSvg({ dist, tone = 'surface' }: PriorDotplotSvgProps) {
  const prior = dist.priorRange;
  if (!prior) return null;

  const w = 240;
  const h = 38;
  const padX = 16;
  const lineY = 17;
  const allVals = [...prior.values, dist.value];
  const min = Math.min(...allVals);
  const max = Math.max(...allVals);
  const span = Math.max(0.5, max - min);
  const xAt = (v: number) => padX + ((v - min) / span) * (w - padX * 2);

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">{dist.label}</span>
        <span className="sv-card-stat">
          {formatMetricVal(dist.value, dist.unit)} · {prior.n} other sit{prior.n === 1 ? '' : 's'}
        </span>
      </div>
      <p className="sv-meaning">{dist.plainMeaning}</p>
      <svg
        className="sv-svg sv-svg--dotplot"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${dist.label}: ${formatMetricVal(dist.value, dist.unit)} vs ${prior.n} other sits ranging ${prior.min.toFixed(1)} to ${prior.max.toFixed(1)}`}
      >
        <line className="sv-axis" x1={padX} y1={lineY} x2={w - padX} y2={lineY} />
        <line
          className="sv-tick"
          x1={xAt(prior.mean)}
          y1={lineY - 6}
          x2={xAt(prior.mean)}
          y2={lineY + 6}
        />
        {prior.values.map((v, i) => (
          <circle key={i} className="sv-scatter-pt" cx={xAt(v)} cy={lineY} r={3} />
        ))}
        <circle className="sv-dot" cx={xAt(dist.value)} cy={lineY} r={4} />
        <text className="sv-tick-label" x={padX} y={h - 3} textAnchor="start">
          {min.toFixed(1)}
        </text>
        <text className="sv-tick-label" x={w - padX} y={h - 3} textAnchor="end">
          {max.toFixed(1)}
        </text>
      </svg>
      <p className="sv-meta">
        Other sits mean {prior.mean.toFixed(1)} {dist.unit} (range {prior.min.toFixed(1)}–{prior.max.toFixed(1)}). Normal curve unlocks at {PERSONAL_NORMAL_MIN_OTHER_SESSIONS}+ other sits.
      </p>
    </div>
  );
}

export interface WithinSessionDriftCardProps {
  drift: SessionHrDrift;
  tone?: 'surface' | 'stage';
}

export function WithinSessionDriftCard({ drift, tone = 'surface' }: WithinSessionDriftCardProps) {
  const slopeSign = drift.slopeBpmPerMin > 0 ? '+' : '';
  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">Within-sit HR drift (descriptive)</span>
        <span className="sv-card-stat">
          {drift.earlyMeanBpm.toFixed(0)} → {drift.lateMeanBpm.toFixed(0)} bpm · {slopeSign}
          {drift.slopeBpmPerMin.toFixed(1)}/min
        </span>
      </div>
      <p className="sv-sentence">{drift.sentence}</p>
    </div>
  );
}

export interface TTestCurveSvgProps {
  test: SessionLevelTTest;
  tone?: 'surface' | 'stage';
}

export function TTestCurveSvg({ test, tone = 'surface' }: TTestCurveSvgProps) {
  const df = Math.max(1, test.df);
  const maxPdf = studentTPdf(0, df);
  const tAbs = Math.min(3.7, Math.abs(test.t));
  const { line, xAt, yAt } = curvePath(-3.8, 3.8, (x) => studentTPdf(x, df), maxPdf, 68);
  const leftTail = shadedPath(-3.8, -tAbs, (x) => studentTPdf(x, df), xAt, yAt, CURVE_BASE_Y, 20);
  const rightTail = shadedPath(tAbs, 3.8, (x) => studentTPdf(x, df), xAt, yAt, CURVE_BASE_Y, 20);
  const pinX = xAt(Math.max(-3.7, Math.min(3.7, test.t)));
  const pinY = yAt(studentTPdf(Math.max(-3.7, Math.min(3.7, test.t)), df));

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">{test.label}</span>
        <span className="sv-card-stat">
          t = {test.t >= 0 ? '+' : ''}
          {test.t.toFixed(2)} · df = {df.toFixed(1)} · p {formatPValue(test.pTwoSided)}
        </span>
      </div>
      <svg
        className="sv-svg"
        viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
        role="img"
        aria-label={`${test.label}: t ${test.t.toFixed(2)}, df ${df.toFixed(1)}, p ${formatPValue(test.pTwoSided)}`}
      >
        <path className="sv-tail" d={leftTail} />
        <path className="sv-tail" d={rightTail} />
        <path className="sv-curve sv-curve--t" d={line} />
        <line
          className="sv-axis"
          x1={CURVE_PAD_X}
          y1={CURVE_BASE_Y}
          x2={CURVE_W - CURVE_PAD_X}
          y2={CURVE_BASE_Y}
        />
        {[-3, -2, -1, 0, 1, 2, 3].map((tk) => (
          <g key={tk}>
            <line
              className="sv-tick"
              x1={xAt(tk)}
              y1={CURVE_BASE_Y - 2}
              x2={xAt(tk)}
              y2={CURVE_BASE_Y + 2}
            />
            <text className="sv-tick-label" x={xAt(tk)} y={CURVE_H - 3} textAnchor="middle">
              {tk}
            </text>
          </g>
        ))}
        <line className="sv-pin" x1={pinX} y1={CURVE_BASE_Y} x2={pinX} y2={pinY} />
        <circle className="sv-dot" cx={pinX} cy={pinY} r={3} />
      </svg>
      <p className="sv-sentence">{test.sentence}</p>
      <p className="sv-meta">{test.detail}</p>
    </div>
  );
}

export interface ScatterLsrlSvgProps {
  dataset: ScatterDataset;
  tone?: 'surface' | 'stage';
}

export function ScatterLsrlSvg({ dataset, tone = 'surface' }: ScatterLsrlSvgProps) {
  const w = 240;
  const h = 92;
  const padL = 28;
  const padR = 12;
  const padT = 10;
  const padB = 22;

  const xs = dataset.points.map((p) => p.x);
  const ys = dataset.points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(0.5, maxX - minX);
  const spanY = Math.max(0.5, maxY - minY);
  const xAt = (x: number) => padL + ((x - minX) / spanX) * (w - padL - padR);
  const yAt = (y: number) => h - padB - ((y - minY) / spanY) * (h - padT - padB);

  const { regression } = dataset;
  const ly1 = regression.intercept + regression.slope * minX;
  const ly2 = regression.intercept + regression.slope * maxX;

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">
          {dataset.xLabel} vs. {dataset.yLabel}
        </span>
        <span className="sv-card-stat">
          r = {regression.r >= 0 ? '+' : ''}
          {regression.r.toFixed(2)} · r² = {regression.r2.toFixed(2)} · n = {regression.n}
        </span>
      </div>
      <svg
        className="sv-svg sv-svg--scatter"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`Scatterplot of ${dataset.xLabel} vs ${dataset.yLabel}: r ${regression.r.toFixed(2)}, r squared ${regression.r2.toFixed(2)}, p ${formatPValue(regression.pTwoSided)}`}
      >
        <line className="sv-axis" x1={padL} y1={padT} x2={padL} y2={h - padB} />
        <line className="sv-axis" x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} />
        <line
          className="sv-lsrl"
          x1={xAt(minX)}
          y1={Math.max(padT, Math.min(h - padB, yAt(ly1)))}
          x2={xAt(maxX)}
          y2={Math.max(padT, Math.min(h - padB, yAt(ly2)))}
        />
        {dataset.points.map((pt) => (
          <circle
            key={pt.id}
            className={pt.isCurrent ? 'sv-dot' : 'sv-scatter-pt'}
            cx={xAt(pt.x)}
            cy={yAt(pt.y)}
            r={pt.isCurrent ? 3.5 : 2.5}
          />
        ))}
        <text className="sv-tick-label" x={padL - 4} y={padT + 4} textAnchor="end">
          {maxY.toFixed(0)}
        </text>
        <text className="sv-tick-label" x={padL - 4} y={h - padB} textAnchor="end">
          {minY.toFixed(0)}
        </text>
        <text className="sv-tick-label" x={(padL + w - padR) / 2} y={h - 5} textAnchor="middle">
          {dataset.xLabel} ({dataset.xUnit})
        </text>
      </svg>
      <p className="sv-meta">
        ŷ = {regression.intercept.toFixed(1)} {regression.slope >= 0 ? '+' : '−'}{' '}
        {Math.abs(regression.slope).toFixed(2)}x · p {formatPValue(regression.pTwoSided)}
      </p>
    </div>
  );
}

export interface BreathWaveFitSvgProps {
  fit: BreathWaveFit;
  tone?: 'surface' | 'stage';
}

export function BreathWaveFitSvg({ fit, tone = 'surface' }: BreathWaveFitSvgProps) {
  if (fit.points.length < 4) return null;
  const w = 240;
  const h = 72;
  const padL = 26;
  const padR = 10;
  const padT = 8;
  const padB = 18;
  const tMin = fit.points[0].tSec;
  const tMax = fit.points[fit.points.length - 1].tSec;
  const tSpan = Math.max(1, tMax - tMin);
  let maxAbs = 1;
  for (const p of fit.points) {
    maxAbs = Math.max(maxAbs, Math.abs(p.residualBpm), Math.abs(p.fittedBpm));
  }
  const yMid = padT + (h - padT - padB) / 2;
  const yScale = (h - padT - padB) * 0.46;
  const xAt = (t: number) => padL + ((t - tMin) / tSpan) * (w - padL - padR);
  const yAt = (v: number) => yMid - (v / maxAbs) * yScale;

  const actualLine = fit.points
    .map((p) => `${xAt(p.tSec).toFixed(1)},${yAt(p.residualBpm).toFixed(1)}`)
    .join(' ');
  const fittedLine = fit.points
    .map((p) => `${xAt(p.tSec).toFixed(1)},${yAt(p.fittedBpm).toFixed(1)}`)
    .join(' ');
  const r2Pct = Math.round(fit.r2 * 100);

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">Breath-wave R² = {r2Pct}%</span>
        <span className="sv-card-stat">RSA {fit.rsaAmplitudeBpm.toFixed(1)} bpm · {fit.breathSec}s cycle</span>
      </div>
      <svg
        className="sv-svg sv-svg--wave"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`Detrended heart rate with fitted ${fit.breathSec}-second sine wave, R squared ${r2Pct}%, RSA ${fit.rsaAmplitudeBpm.toFixed(1)} bpm`}
      >
        <line className="sv-axis" x1={padL} y1={yMid} x2={w - padR} y2={yMid} />
        <polyline className="sv-wave-actual" points={actualLine} />
        <polyline className="sv-wave-fit" points={fittedLine} />
        <text className="sv-tick-label" x={padL - 4} y={padT + 8} textAnchor="end">
          +{maxAbs.toFixed(0)}
        </text>
        <text className="sv-tick-label" x={padL - 4} y={h - padB} textAnchor="end">
          −{maxAbs.toFixed(0)}
        </text>
        <text className="sv-tick-label" x={(padL + w - padR) / 2} y={h - 3} textAnchor="middle">
          Solid: detrended HR · Dashed: breath sine wave
        </text>
      </svg>
      <p className="sv-meta">
        R² is the % of detrended HR wiggle explained by a sine wave at your {fit.breathSec}s breath cycle; RSA is its peak-to-trough swing.
      </p>
    </div>
  );
}

export interface SetComparisonSvgProps {
  pairs: readonly SetComparisonPair[];
  tone?: 'surface' | 'stage';
}

export function SetComparisonSvg({ pairs, tone = 'surface' }: SetComparisonSvgProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  if (pairs.length === 0) return null;

  const safeIdx = Math.min(activeIdx, pairs.length - 1);
  const pair = pairs[safeIdx];

  const w = 240;
  const h = 76;
  const padL = 28;
  const padR = 10;
  const padT = 8;
  const padB = 20;

  let minBpm = Infinity;
  let maxBpm = -Infinity;
  for (const p of pair.set1Points) {
    if (p.bpm < minBpm) minBpm = p.bpm;
    if (p.bpm > maxBpm) maxBpm = p.bpm;
  }
  for (const p of pair.set2Points) {
    if (p.bpm < minBpm) minBpm = p.bpm;
    if (p.bpm > maxBpm) maxBpm = p.bpm;
  }
  const lo = minBpm - 3;
  const hi = maxBpm + 3;
  const bpmSpan = Math.max(1, hi - lo);
  const tSpan = Math.max(1, pair.maxDurationSec);
  const xAt = (tSec: number) => padL + (tSec / tSpan) * (w - padL - padR);
  const yAt = (bpm: number) => h - padB - ((bpm - lo) / bpmSpan) * (h - padT - padB);

  const set1Line = pair.set1Points
    .map((p) => `${xAt(p.tSec).toFixed(1)},${yAt(p.bpm).toFixed(1)}`)
    .join(' ');
  const set2Line = pair.set2Points
    .map((p) => `${xAt(p.tSec).toFixed(1)},${yAt(p.bpm).toFixed(1)}`)
    .join(' ');
  const title =
    pairs.length === 1 && pair.label !== 'Hold'
      ? `Set 1 vs. Set 2 · ${pair.label}`
      : 'Set 1 vs. Set 2';

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">{title}</span>
        <span className="sv-card-stat">
          S1 {pair.set1StartBpm}→{pair.set1PeakBpm} · S2 {pair.set2StartBpm}→{pair.set2PeakBpm} bpm
        </span>
      </div>
      {pairs.length > 1 && (
        <div className="sv-pills" role="group" aria-label="Posture segment">
          {pairs.map((p, i) => (
            <button
              key={p.key || `seg-${i}`}
              type="button"
              aria-pressed={i === safeIdx}
              onClick={() => setActiveIdx(i)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <svg
        className="sv-svg sv-svg--sets"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${title}: Set 1 ${pair.set1StartBpm} to ${pair.set1PeakBpm} bpm over ${Math.round(pair.set1DurationSec)}s, Set 2 ${pair.set2StartBpm} to ${pair.set2PeakBpm} bpm over ${Math.round(pair.set2DurationSec)}s`}
      >
        <line className="sv-axis" x1={padL} y1={padT} x2={padL} y2={h - padB} />
        <line className="sv-axis" x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} />
        <polyline className="sv-set1-line" points={set1Line} />
        <polyline className="sv-set2-line" points={set2Line} />
        <text className="sv-tick-label" x={padL - 4} y={padT + 8} textAnchor="end">
          {Math.round(hi)}
        </text>
        <text className="sv-tick-label" x={padL - 4} y={h - padB} textAnchor="end">
          {Math.round(lo)}
        </text>
        <text className="sv-tick-label" x={padL} y={h - 4} textAnchor="start">
          0s
        </text>
        <text className="sv-tick-label" x={(padL + w - padR) / 2} y={h - 4} textAnchor="middle">
          Dashed: Set 1 · Solid: Set 2
        </text>
        <text className="sv-tick-label" x={w - padR} y={h - 4} textAnchor="end">
          {Math.round(pair.maxDurationSec)}s
        </text>
      </svg>
      <p className="sv-meta">
        Shared clock (0–{Math.round(pair.maxDurationSec)}s: Set 1 {Math.round(pair.set1DurationSec)}s, Set 2 {Math.round(pair.set2DurationSec)}s).
      </p>
    </div>
  );
}

export interface PhaseFoldedWaveSvgProps {
  fold: PhaseFoldedBreathWave;
  tone?: 'surface' | 'stage';
}

function formatSignedBpm(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
}

export function PhaseFoldedWaveSvg({ fold, tone = 'surface' }: PhaseFoldedWaveSvgProps) {
  const populated = fold.bins.filter((b) => b.meanBpm !== null);
  if (populated.length < 4) return null;

  const w = 240;
  const h = 76;
  const padL = 26;
  const padR = 10;
  const padT = fold.bands ? 15 : 8;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const yMid = padT + plotH / 2;

  let maxAbs = 0.8;
  for (const b of populated) {
    const val = Math.abs(b.meanBpm!) + (b.seBpm ?? 0);
    if (val > maxAbs) maxAbs = val;
  }
  const yScale = plotH * 0.44;
  const xAt = (frac: number) => padL + frac * plotW;
  const yAt = (v: number) => yMid - (v / maxAbs) * yScale;

  const meanLine = populated
    .map((b) => `${xAt(b.centerFrac).toFixed(1)},${yAt(b.meanBpm!).toFixed(1)}`)
    .join(' ');

  // Build ±1 SE ribbons across contiguous runs of bins with n >= 2
  const ribbonPaths: string[] = [];
  let run: typeof fold.bins = [];
  const flushRun = () => {
    if (run.length >= 2) {
      const upper = run.map(
        (b) => `${xAt(b.centerFrac).toFixed(1)},${yAt(b.meanBpm! + b.seBpm!).toFixed(1)}`,
      );
      const lower = [...run]
        .reverse()
        .map((b) => `${xAt(b.centerFrac).toFixed(1)},${yAt(b.meanBpm! - b.seBpm!).toFixed(1)}`);
      ribbonPaths.push(`M${upper.join(' L')} L${lower.join(' L')}Z`);
    }
    run = [];
  };
  for (const b of fold.bins) {
    if (b.meanBpm !== null && b.seBpm !== null) run.push(b);
    else flushRun();
  }
  flushRun();

  const bands = fold.bands;
  const statLabel =
    bands && bands.inhaleMeanBpm !== null && bands.exhaleMeanBpm !== null
      ? `In ${formatSignedBpm(bands.inhaleMeanBpm)} · Ex ${formatSignedBpm(bands.exhaleMeanBpm)} bpm`
      : `${fold.cycles} cycles · ${fold.breathSec}s breath`;

  return (
    <div className="sv-card" data-tone={tone}>
      <div className="sv-card-head">
        <span className="sv-card-title">Cycle fold (1 breath)</span>
        <span className="sv-card-stat">{statLabel}</span>
      </div>
      <svg
        className="sv-svg sv-svg--fold"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={
          bands
            ? `Phase-folded breath wave across ${fold.cycles} cycles (${fold.breathSec}s): ${statLabel}`
            : `Cycle phase-folded heart rate across ${fold.cycles} cycles (${fold.breathSec}s)`
        }
      >
        {bands && (
          <>
            <rect
              className="sv-fold-band-inhale"
              x={xAt(0)}
              y={padT}
              width={Math.max(1, xAt(bands.inhaleEndFrac) - xAt(0))}
              height={plotH}
            />
            {bands.holdSec > 0 && (
              <rect
                className="sv-fold-band-hold"
                x={xAt(bands.inhaleEndFrac)}
                y={padT}
                width={Math.max(1, xAt(bands.holdEndFrac) - xAt(bands.inhaleEndFrac))}
                height={plotH}
              />
            )}
            <rect
              className="sv-fold-band-exhale"
              x={xAt(bands.holdEndFrac)}
              y={padT}
              width={Math.max(1, xAt(1) - xAt(bands.holdEndFrac))}
              height={plotH}
            />
            <text
              className="sv-tick-label"
              x={(xAt(0) + xAt(bands.inhaleEndFrac)) / 2}
              y={11}
              textAnchor="middle"
            >
              In
            </text>
            {bands.holdSec > 0 && (
              <text
                className="sv-tick-label"
                x={(xAt(bands.inhaleEndFrac) + xAt(bands.holdEndFrac)) / 2}
                y={11}
                textAnchor="middle"
              >
                Hold
              </text>
            )}
            <text
              className="sv-tick-label"
              x={(xAt(bands.holdEndFrac) + xAt(1)) / 2}
              y={11}
              textAnchor="middle"
            >
              Ex
            </text>
          </>
        )}
        <line className="sv-axis" x1={padL} y1={yMid} x2={w - padR} y2={yMid} />
        {ribbonPaths.map((d, i) => (
          <path key={i} className="sv-fold-se" d={d} />
        ))}
        <polyline className="sv-fold-mean" points={meanLine} />
        {populated.map((b) => (
          <circle
            key={b.index}
            className="sv-fold-dot"
            cx={xAt(b.centerFrac)}
            cy={yAt(b.meanBpm!)}
            r={2}
          />
        ))}
        <text className="sv-tick-label" x={padL - 4} y={padT + 8} textAnchor="end">
          +{maxAbs.toFixed(1)}
        </text>
        <text className="sv-tick-label" x={padL - 4} y={h - padB} textAnchor="end">
          −{maxAbs.toFixed(1)}
        </text>
        <text className="sv-tick-label" x={(padL + w - padR) / 2} y={h - 3} textAnchor="middle">
          {bands
            ? `1 breath cycle (${fold.breathSec}s · ${fold.cycles} cycles)`
            : `Cycle phase (0% → 100% · ${fold.cycles} cycles)`}
        </text>
      </svg>
      <p className="sv-meta">
        {bands
          ? `Joint-detrended mean ± 1 SE (n ≥ 2 bins); inhale and exhale means exclude holds.`
          : `Joint-detrended mean ± 1 SE (n ≥ 2 bins) folded by cycle phase.`}
      </p>
    </div>
  );
}

export interface SessionStatsPanelProps {
  hit: CardHit;
  allHits: readonly CardHit[];
  tone?: 'surface' | 'stage';
}

export function SessionStatsPanel({
  hit,
  allHits,
  tone = 'surface',
}: SessionStatsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [waveView, setWaveView] = useState<'fold' | 'time'>('fold');

  const isBreathCard = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
  const mode = isBreathCard ? 'breath' : 'poses';

  // Strictly pose-pure comparisons: never pool Card 0 with 26 & 2 or mix different postures.
  const samePoseHits = allHits.filter((h) => h.poseId === hit.poseId);
  if (!samePoseHits.some((h) => h.id === hit.id)) samePoseHits.push(hit);

  const drift = isBreathCard ? describeSessionHrDrift(hit.hrSamples) : null;
  const waveFit = isBreathCard ? computeBreathWaveFit(hit.hrSamples, hit.segments) : null;
  const phaseFold = isBreathCard ? computePhaseFoldedBreathWave(hit.hrSamples, hit.segments) : null;
  const acrossSettling = isBreathCard ? analyzeSettlingAcrossSessions(samePoseHits) : null;
  const setPairs = !isBreathCard ? extractSetComparisonPairs(hit.hrSamples, hit.segments) : [];
  const dists = computeMetricDistributions(hit, samePoseHits);
  const scatter = buildScatterPair(samePoseHits, hit.id, mode);

  if (!drift && !waveFit && !phaseFold && !acrossSettling && setPairs.length === 0 && dists.length === 0) {
    return null;
  }

  const previewDist = dists.find((d) => Boolean(d.personal)) ?? null;
  const primarySynthesis = isBreathCard
    ? (drift?.shortLabel ??
      (waveFit ? `Breath-wave R² ${Math.round(waveFit.r2 * 100)}%` : dists[0]?.plainMeaning ?? ''))
    : (dists[0]
        ? `${dists[0].label}: ${formatMetricVal(dists[0].value, dists[0].unit)}`
        : setPairs.length > 0
          ? 'Set 1 vs. Set 2 available'
          : '');

  return (
    <div className="sv-panel" data-tone={tone}>
      <div className="sv-bar">
        <div className="sv-bar-text">
          <span className="sv-bar-summary">{primarySynthesis}</span>
          {previewDist && <NormalCurveSvg dist={previewDist} compact tone={tone} />}
        </div>
        <button
          type="button"
          className="sv-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? 'Hide stats ▾' : 'Stats & curves ▸'}
        </button>
      </div>

      {expanded && (
        <div className="sv-body">
          {setPairs.length > 0 && <SetComparisonSvg pairs={setPairs} tone={tone} />}
          {phaseFold && waveFit ? (
            <>
              <div className="sv-pills" role="group" aria-label="Breath wave view">
                <button
                  type="button"
                  aria-pressed={waveView === 'fold'}
                  onClick={() => setWaveView('fold')}
                >
                  Cycle fold
                </button>
                <button
                  type="button"
                  aria-pressed={waveView === 'time'}
                  onClick={() => setWaveView('time')}
                >
                  Time wave
                </button>
              </div>
              {waveView === 'fold' ? (
                <PhaseFoldedWaveSvg fold={phaseFold} tone={tone} />
              ) : (
                <BreathWaveFitSvg fit={waveFit} tone={tone} />
              )}
            </>
          ) : phaseFold ? (
            <PhaseFoldedWaveSvg fold={phaseFold} tone={tone} />
          ) : waveFit ? (
            <BreathWaveFitSvg fit={waveFit} tone={tone} />
          ) : null}
          {drift && <WithinSessionDriftCard drift={drift} tone={tone} />}
          {acrossSettling && <TTestCurveSvg test={acrossSettling} tone={tone} />}

          {dists.map((d) => {
            if (d.personal) {
              return <NormalCurveSvg key={d.key} dist={d} tone={tone} />;
            }
            if (d.priorRange) {
              return <PriorDotplotSvg key={d.key} dist={d} tone={tone} />;
            }
            return (
              <div key={d.key} className="sv-card" data-tone={tone}>
                <div className="sv-card-head">
                  <span className="sv-card-title">{d.label}</span>
                  <span className="sv-card-stat">{formatMetricVal(d.value, d.unit)}</span>
                </div>
                <p className="sv-meaning">{d.plainMeaning}</p>
                <p className="sv-meta">
                  First recorded sit with this metric — personal comparisons build as you log more sits of this card.
                </p>
              </div>
            );
          })}

          {scatter && <ScatterLsrlSvg dataset={scatter} tone={tone} />}
        </div>
      )}
    </div>
  );
}
