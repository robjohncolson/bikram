import { useState } from 'react';
import {
  analyzeSessionSettling,
  buildScatterPair,
  computeMetricDistributions,
  formatPValue,
  normalPdf,
  studentTPdf,
} from '../sensors/statistics';
import type {
  MetricDistribution,
  RecentComparisonTest,
  ScatterDataset,
  SessionSettlingAnalysis,
} from '../sensors/statistics';
import { AGE_DECADE_OPTIONS } from '../storage';
import type { AgeDecade, CardHit } from '../storage';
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

export interface NormalCurveSvgProps {
  dist: MetricDistribution;
  lens: 'personal' | 'age';
  compact?: boolean;
  tone?: 'surface' | 'stage';
}

export function NormalCurveSvg({
  dist,
  lens,
  compact = false,
  tone = 'surface',
}: NormalCurveSvgProps) {
  const est = lens === 'age' ? dist.ageRef : dist.personal;
  if (!est) return null;

  const zClamped = Math.max(-3.1, Math.min(3.1, est.z));
  const maxPdf = normalPdf(0);
  const w = compact ? 92 : CURVE_W;
  const h = compact ? 28 : CURVE_H;
  const baseY = compact ? 24 : CURVE_BASE_Y;
  const padTop = compact ? 3 : CURVE_PAD_TOP;
  const padX = compact ? 3 : CURVE_PAD_X;
  const { line, xAt, yAt } = curvePath(-3.2, 3.2, normalPdf, maxPdf, compact ? 32 : 64, w, baseY, padTop, padX);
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
        aria-label={`${dist.label}: z ${est.z.toFixed(2)}, ${est.percentile}th percentile`}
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
          {est.z.toFixed(2)} · {est.percentile}th pct
        </span>
      </div>
      <p className="sv-meaning">{dist.plainMeaning}</p>
      <svg
        className="sv-svg"
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${dist.label} normal curve: ${est.sentence}`}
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

export interface TTestCurveSvgProps {
  test: SessionSettlingAnalysis | RecentComparisonTest;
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
  const sign = test.diff > 0 ? '+' : '';
  const ciStr = `[${test.ciLow > 0 ? '+' : ''}${test.ciLow.toFixed(1)}, ${test.ciHigh > 0 ? '+' : ''}${test.ciHigh.toFixed(1)}]`;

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
        aria-label={`Welch t-test: t ${test.t.toFixed(2)}, df ${df.toFixed(1)}, p ${formatPValue(test.pTwoSided)}, 95% CI ${ciStr}`}
      >
        <path className="sv-tail" d={leftTail} />
        <path className="sv-tail" d={rightTail} />
        <path className="sv-curve sv-curve--t" d={line} />
        <line className="sv-axis" x1={CURVE_PAD_X} y1={CURVE_BASE_Y} x2={CURVE_W - CURVE_PAD_X} y2={CURVE_BASE_Y} />
        {[-3, -2, -1, 0, 1, 2, 3].map((tk) => (
          <g key={tk}>
            <line className="sv-tick" x1={xAt(tk)} y1={CURVE_BASE_Y - 2} x2={xAt(tk)} y2={CURVE_BASE_Y + 2} />
            <text className="sv-tick-label" x={xAt(tk)} y={CURVE_H - 3} textAnchor="middle">
              {tk}
            </text>
          </g>
        ))}
        <line className="sv-pin" x1={pinX} y1={CURVE_BASE_Y} x2={pinX} y2={pinY} />
        <circle className="sv-dot" cx={pinX} cy={pinY} r={3} />
      </svg>
      <p className="sv-sentence">
        {test.sentence}
      </p>
      <p className="sv-meta">
        Early {test.mean1.toFixed(1)} (n={test.n1}) → Late {test.mean2.toFixed(1)} (n={test.n2}) · Δ {sign}
        {test.diff.toFixed(1)} {test.unit} · 95% CI {ciStr}
      </p>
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

export interface SessionStatsPanelProps {
  hit: CardHit;
  allHits: readonly CardHit[];
  ageDecade: AgeDecade;
  onChangeAgeDecade?: (decade: AgeDecade) => void;
  tone?: 'surface' | 'stage';
}

export function SessionStatsPanel({
  hit,
  allHits,
  ageDecade,
  onChangeAgeDecade,
  tone = 'surface',
}: SessionStatsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [lens, setLens] = useState<'personal' | 'age'>(ageDecade !== 'off' ? 'age' : 'personal');

  const settling = analyzeSessionSettling(hit.hrSamples);
  const dists = computeMetricDistributions(hit, allHits, ageDecade);
  const scatter = buildScatterPair(allHits, hit.id);

  if (!settling && dists.length === 0) return null;

  const hasPersonal = dists.some((d) => Boolean(d.personal));
  const hasAge = dists.some((d) => Boolean(d.ageRef));
  const effectiveLens: 'personal' | 'age' =
    lens === 'age' && hasAge ? 'age' : hasPersonal ? 'personal' : 'age';

  const previewDist =
    dists.find((d) => (effectiveLens === 'age' ? Boolean(d.ageRef) : Boolean(d.personal))) ?? null;
  const primarySynthesis = settling?.shortLabel ?? dists[0]?.plainMeaning ?? '';

  return (
    <div className="sv-panel" data-tone={tone}>
      <div className="sv-bar">
        <div className="sv-bar-text">
          <span className="sv-bar-summary">{primarySynthesis}</span>
          {previewDist && (
            <NormalCurveSvg dist={previewDist} lens={effectiveLens} compact tone={tone} />
          )}
        </div>
        <button
          type="button"
          className="sv-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? 'Hide stats ▾' : 'Stats (z · t · CI) ▸'}
        </button>
      </div>

      {expanded && (
        <div className="sv-body">
          <div className="sv-lens-row">
            <div className="sv-pills" role="group" aria-label="Comparison baseline">
              <button
                type="button"
                aria-pressed={effectiveLens === 'personal'}
                onClick={() => setLens('personal')}
              >
                Your baseline
              </button>
              <button
                type="button"
                aria-pressed={effectiveLens === 'age'}
                onClick={() => setLens('age')}
              >
                Age reference{ageDecade !== 'off' ? ` (${ageDecade})` : ''}
              </button>
            </div>
            {onChangeAgeDecade && (
              <div className="sv-decade-row" role="group" aria-label="Age decade">
                {AGE_DECADE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={ageDecade === opt.value}
                    onClick={() => {
                      onChangeAgeDecade(opt.value);
                      if (opt.value !== 'off') setLens('age');
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {settling && <TTestCurveSvg test={settling} tone={tone} />}

          {dists.map((d) => {
            const hasCurve = effectiveLens === 'age' ? Boolean(d.ageRef) : Boolean(d.personal);
            if (hasCurve) {
              return (
                <NormalCurveSvg
                  key={`${d.key}-${effectiveLens}`}
                  dist={d}
                  lens={effectiveLens}
                  tone={tone}
                />
              );
            }
            return (
              <div key={d.key} className="sv-card" data-tone={tone}>
                <div className="sv-card-head">
                  <span className="sv-card-title">{d.label}</span>
                  <span className="sv-card-stat">
                    {d.unit === '%' ? `${Math.round(d.value)}%` : `${Number.isInteger(d.value) ? d.value : d.value.toFixed(1)} ${d.unit}`}
                  </span>
                </div>
                <p className="sv-meaning">{d.plainMeaning}</p>
                <p className="sv-meta">
                  {effectiveLens === 'personal'
                    ? 'Needs 3+ sessions of this card for your personal Normal curve.'
                    : 'Choose an age decade above to overlay an adult reference curve (not medical advice).'}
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
