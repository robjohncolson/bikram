import type { AgeDecade } from '../storage/observatoryPrefs';
import type { CardHit, HeartRateSample } from '../storage/types';

/** Abramowitz & Stegun 7.1.26 error function approximation (max |err| < 1.5e-7). */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
    Math.exp(-ax * ax);
  return sign * (1 - poly);
}

/** Standard normal CDF Phi(z) = P(Z <= z). */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return z < 0 ? 0 : 1;
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

/** Standard normal PDF phi(z). */
export function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/** Lanczos approximation of ln(Gamma(z)). */
function logGamma(z: number): number {
  const c = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.001208650973866179,
    -0.000005395239384953,
  ];
  let y = z;
  let tmp = z + 5.5;
  tmp -= (z + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < c.length; j++) {
    y += 1;
    ser += c[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / z);
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
function betai(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Student t PDF with df degrees of freedom. */
export function studentTPdf(t: number, df: number): number {
  const v = Math.max(1, df);
  const coeff = Math.exp(logGamma((v + 1) / 2) - logGamma(v / 2)) / Math.sqrt(v * Math.PI);
  return coeff * Math.pow(1 + (t * t) / v, -(v + 1) / 2);
}

/** Student t CDF P(T <= t) for df > 0. */
export function studentTCdf(t: number, df: number): number {
  if (!Number.isFinite(t)) return t < 0 ? 0 : 1;
  const v = Math.max(1, df);
  const x = v / (v + t * t);
  const ib = betai(v / 2, 0.5, x);
  return t >= 0 ? 1 - 0.5 * ib : 0.5 * ib;
}

/** Two-sided p-value P(|T_df| >= |t|). */
export function studentTTwoSidedP(t: number, df: number): number {
  const v = Math.max(1, df);
  if (!Number.isFinite(t)) return 0;
  const x = v / (v + t * t);
  return Math.max(0, Math.min(1, betai(v / 2, 0.5, x)));
}

/** Two-sided 95% critical value t* for P(-t* <= T_df <= t*) = 0.95. */
export function studentTCritical95(df: number): number {
  const v = Math.max(1, df);
  if (v > 500) return 1.96;
  let lo = 1.9;
  let hi = 13.0;
  for (let i = 0; i < 42; i++) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, v) < 0.975) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function formatPValue(p: number): string {
  if (p < 0.001) return '< 0.001';
  if (p < 0.01) return p.toFixed(3);
  return p.toFixed(2);
}

export function sampleStats(values: readonly number[]): { n: number; mean: number; sd: number } | null {
  const finite = values.filter((v) => Number.isFinite(v));
  const n = finite.length;
  if (n === 0) return null;
  const mean = finite.reduce((s, v) => s + v, 0) / n;
  if (n === 1) return { n: 1, mean, sd: 0 };
  let sq = 0;
  for (const v of finite) {
    const d = v - mean;
    sq += d * d;
  }
  return { n, mean, sd: Math.sqrt(sq / (n - 1)) };
}

export interface WelchTTestResult {
  n1: number;
  mean1: number;
  sd1: number;
  n2: number;
  mean2: number;
  sd2: number;
  /** Group 2 minus Group 1 (late minus early). */
  diff: number;
  se: number;
  t: number;
  df: number;
  pTwoSided: number;
  ciLow: number;
  ciHigh: number;
}

/** Two-sample Welch t-test comparing group 1 (early) vs. group 2 (late). */
export function welchTTest(early: readonly number[], late: readonly number[]): WelchTTestResult | null {
  const s1 = sampleStats(early);
  const s2 = sampleStats(late);
  if (!s1 || !s2 || s1.n < 2 || s2.n < 2) return null;

  const v1 = (s1.sd * s1.sd) / s1.n;
  const v2 = (s2.sd * s2.sd) / s2.n;
  const se = Math.sqrt(v1 + v2);
  const diff = s2.mean - s1.mean;

  if (se === 0 || !Number.isFinite(se)) {
    return {
      n1: s1.n,
      mean1: s1.mean,
      sd1: s1.sd,
      n2: s2.n,
      mean2: s2.mean,
      sd2: s2.sd,
      diff,
      se: 0,
      t: 0,
      df: s1.n + s2.n - 2,
      pTwoSided: 1,
      ciLow: diff,
      ciHigh: diff,
    };
  }

  const denom = (v1 * v1) / (s1.n - 1) + (v2 * v2) / (s2.n - 1);
  const rawDf = denom > 0 ? ((v1 + v2) * (v1 + v2)) / denom : s1.n + s2.n - 2;
  const df = Math.max(1, Math.round(rawDf * 10) / 10);
  const t = diff / se;
  const pTwoSided = studentTTwoSidedP(t, df);
  const tCrit = studentTCritical95(df);
  return {
    n1: s1.n,
    mean1: s1.mean,
    sd1: s1.sd,
    n2: s2.n,
    mean2: s2.mean,
    sd2: s2.sd,
    diff,
    se,
    t,
    df,
    pTwoSided,
    ciLow: diff - tCrit * se,
    ciHigh: diff + tCrit * se,
  };
}

export interface SessionSettlingAnalysis extends WelchTTestResult {
  label: string;
  unit: string;
  verdict: 'convincing-settling' | 'convincing-rise' | 'steady';
  shortLabel: string;
  sentence: string;
}

/** Split a session's 1 Hz heart-rate trace into early vs. late halves and run Welch's t-test. */
export function analyzeSessionSettling(
  hrSamples?: readonly HeartRateSample[],
): SessionSettlingAnalysis | null {
  if (!hrSamples || hrSamples.length < 8) return null;
  const valid = hrSamples
    .filter((s) => Number.isFinite(s.bpm) && s.bpm > 0 && Number.isFinite(s.tSec))
    .sort((a, b) => a.tSec - b.tSec);
  if (valid.length < 8) return null;

  const mid = Math.floor(valid.length / 2);
  const early = valid.slice(0, mid).map((s) => s.bpm);
  const late = valid.slice(mid).map((s) => s.bpm);
  const res = welchTTest(early, late);
  if (!res) return null;

  const sign = res.diff > 0 ? '+' : '';
  const diffStr = `${sign}${res.diff.toFixed(1)} bpm`;
  const ciStr = `[${res.ciLow > 0 ? '+' : ''}${res.ciLow.toFixed(1)}, ${res.ciHigh > 0 ? '+' : ''}${res.ciHigh.toFixed(1)}]`;

  let verdict: SessionSettlingAnalysis['verdict'];
  let shortLabel: string;
  let sentence: string;
  if (res.pTwoSided < 0.05 && res.diff < 0) {
    verdict = 'convincing-settling';
    shortLabel = `Settled ${res.diff.toFixed(1)} bpm (p ${formatPValue(res.pTwoSided)})`;
    sentence = `Convincing evidence your pulse settled during this session (${diffStr}, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`;
  } else if (res.pTwoSided < 0.05 && res.diff > 0) {
    verdict = 'convincing-rise';
    shortLabel = `Rose +${res.diff.toFixed(1)} bpm (p ${formatPValue(res.pTwoSided)})`;
    sentence = `Convincing evidence your pulse rose in the second half (${diffStr}, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}) — common during warming or exertion.`;
  } else {
    verdict = 'steady';
    shortLabel = `Steady pulse (${diffStr}, p ${formatPValue(res.pTwoSided)})`;
    sentence = `Not convincing evidence of a shift between halves (${diffStr}, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}); your heart held a steady baseline.`;
  }

  return {
    ...res,
    label: 'Early vs. late half HR',
    unit: 'bpm',
    verdict,
    shortLabel,
    sentence,
  };
}

export interface LinearRegressionResult {
  n: number;
  slope: number;
  intercept: number;
  r: number;
  r2: number;
  tStat: number;
  df: number;
  pTwoSided: number;
}

export function computeLinearRegression(
  points: readonly { x: number; y: number }[],
): LinearRegressionResult | null {
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const n = valid.length;
  if (n < 3) return null;

  let sx = 0;
  let sy = 0;
  for (const p of valid) {
    sx += p.x;
    sy += p.y;
  }
  const mx = sx / n;
  const my = sy / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of valid) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx <= 0 || syy <= 0) return null;

  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  const r2 = r * r;
  const df = n - 2;
  const denom = Math.max(0, 1 - r2);
  const tStat = denom === 0 ? (r >= 0 ? 1e6 : -1e6) : r * Math.sqrt(df / denom);
  const pTwoSided = denom === 0 ? 0 : studentTTwoSidedP(tStat, df);

  return { n, slope, intercept, r, r2, tStat, df, pTwoSided };
}

export type MetricKey =
  | 'rsaAmplitudeBpm'
  | 'rmssdMs'
  | 'settlingDeltaBpm'
  | 'coherence'
  | 'breathsPerMin'
  | 'endBpm';

interface AgeRefSpec {
  mean: number;
  sd: number;
  context: string;
}

/** Approximate adult reference distributions for calm slow-breathing orientation (not clinical). */
export const AGE_METRIC_REFS: Partial<
  Record<MetricKey, Partial<Record<Exclude<AgeDecade, 'off'>, AgeRefSpec>>>
> = {
  rsaAmplitudeBpm: {
    '20s': { mean: 13.0, sd: 4.5, context: '20s slow-breathing reference' },
    '30s': { mean: 11.0, sd: 4.0, context: '30s slow-breathing reference' },
    '40s': { mean: 9.0, sd: 3.5, context: '40s slow-breathing reference' },
    '50s': { mean: 7.2, sd: 3.0, context: '50s slow-breathing reference' },
    '60s+': { mean: 5.6, sd: 2.5, context: '60s+ slow-breathing reference' },
  },
  rmssdMs: {
    '20s': { mean: 52, sd: 20, context: '20s resting HRV reference' },
    '30s': { mean: 43, sd: 17, context: '30s resting HRV reference' },
    '40s': { mean: 36, sd: 15, context: '40s resting HRV reference' },
    '50s': { mean: 30, sd: 13, context: '50s resting HRV reference' },
    '60s+': { mean: 25, sd: 11, context: '60s+ resting HRV reference' },
  },
  endBpm: {
    '20s': { mean: 71, sd: 10, context: 'adult resting HR reference' },
    '30s': { mean: 72, sd: 10, context: 'adult resting HR reference' },
    '40s': { mean: 72, sd: 10, context: 'adult resting HR reference' },
    '50s': { mean: 72, sd: 10, context: 'adult resting HR reference' },
    '60s+': { mean: 71, sd: 10, context: 'adult resting HR reference' },
  },
  breathsPerMin: {
    '20s': { mean: 5.5, sd: 1.2, context: 'resonance breath pace reference' },
    '30s': { mean: 5.5, sd: 1.2, context: 'resonance breath pace reference' },
    '40s': { mean: 5.5, sd: 1.2, context: 'resonance breath pace reference' },
    '50s': { mean: 5.5, sd: 1.2, context: 'resonance breath pace reference' },
    '60s+': { mean: 5.5, sd: 1.2, context: 'resonance breath pace reference' },
  },
};

export interface DistributionEstimate {
  n?: number;
  decade?: Exclude<AgeDecade, 'off'>;
  mean: number;
  sd: number;
  z: number;
  percentile: number;
  sentence: string;
}

export interface MetricDistribution {
  key: MetricKey;
  label: string;
  unit: string;
  value: number;
  plainMeaning: string;
  personal?: DistributionEstimate;
  ageRef?: DistributionEstimate;
}

function readMetricFromHit(hit: CardHit, key: MetricKey): number | undefined {
  switch (key) {
    case 'rsaAmplitudeBpm':
      return hit.hrSummary?.rsaAmplitudeBpm;
    case 'rmssdMs':
      return hit.hrSummary?.rmssdMs;
    case 'settlingDeltaBpm':
      return hit.hrSummary?.settlingDeltaBpm;
    case 'coherence':
      return hit.hrSummary?.coherence !== undefined
        ? Math.round(hit.hrSummary.coherence * 100)
        : undefined;
    case 'breathsPerMin':
      return hit.breathSummary?.breathsPerMin;
    case 'endBpm':
      return hit.hrSummary?.endBpm;
  }
}

function plainMeaningFor(key: MetricKey, value: number): string {
  switch (key) {
    case 'rsaAmplitudeBpm':
      if (value < 4) {
        return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — modest coupling, so your heart stayed fairly steady rather than riding each breath.`;
      }
      if (value < 8) {
        return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — a gentle vagal wave tracking your breathing.`;
      }
      return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — a clear, supple wave moving closely with your breath.`;
    case 'rmssdMs':
      return `Beat-to-beat flexibility: consecutive heartbeats varied by ${Math.round(value)} ms — higher usually reflects calmer autonomic tone in the moment.`;
    case 'settlingDeltaBpm':
      if (value >= 3) {
        return `Session settling: your pulse eased down by ${Math.round(value)} bpm from the opening quarter to the closing quarter.`;
      }
      if (value <= -3) {
        return `Session settling: your pulse ran ${Math.abs(Math.round(value))} bpm higher near the close than the start — typical of effort or warming.`;
      }
      return `Session settling: your pulse finished within ${Math.abs(Math.round(value))} bpm of where it opened.`;
    case 'coherence':
      if (value < 25) {
        return `Breath–heart lock: ${Math.round(value)}% of your HR variation followed the breath cycle — mostly independent rhythm this time.`;
      }
      if (value < 55) {
        return `Breath–heart lock: ${Math.round(value)}% of your HR variation aligned with the breath cycle — partial resonance.`;
      }
      return `Breath–heart lock: ${Math.round(value)}% of your HR variation moved in step with your breathing — strong coherence.`;
    case 'breathsPerMin':
      return `Average pace: about ${value.toFixed(1)} breaths per minute across the session (classic resonance pace sits around 5–6 br/min).`;
    case 'endBpm':
      return `Closing pulse: your heart finished around ${Math.round(value)} bpm at the end of the session.`;
  }
}

function buildSentence(value: number, unit: string, mean: number, sd: number, z: number, pct: number, sourceText: string): string {
  const dir = z >= 0 ? 'above' : 'below';
  const valStr = unit === '%' ? `${Math.round(value)}%` : `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`;
  const meanStr = unit === '%' ? `${Math.round(mean)}%` : `${mean.toFixed(1)} ${unit}`;
  return `${valStr} is ${Math.abs(z).toFixed(2)} SD ${dir} the mean of ${meanStr} (≈ ${pct}th pct of ${sourceText}; s = ${sd.toFixed(1)}).`;
}

const METRIC_META: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'rsaAmplitudeBpm', label: 'RSA amplitude', unit: 'bpm' },
  { key: 'coherence', label: 'Breath–heart coherence', unit: '%' },
  { key: 'rmssdMs', label: 'HRV (RMSSD)', unit: 'ms' },
  { key: 'settlingDeltaBpm', label: 'Settling delta', unit: 'bpm' },
  { key: 'breathsPerMin', label: 'Breath rate', unit: 'br/min' },
  { key: 'endBpm', label: 'Closing HR', unit: 'bpm' },
];

export function computeMetricDistributions(
  hit: CardHit,
  allHits: readonly CardHit[],
  ageDecade: AgeDecade = 'off',
): MetricDistribution[] {
  const peers = allHits.filter((h) => h.poseId === hit.poseId);
  const out: MetricDistribution[] = [];

  for (const meta of METRIC_META) {
    const val = readMetricFromHit(hit, meta.key);
    if (val === undefined || !Number.isFinite(val)) continue;

    const peerVals = peers
      .map((h) => readMetricFromHit(h, meta.key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const stats = sampleStats(peerVals);
    let personal: DistributionEstimate | undefined;
    if (stats && stats.n >= 3 && stats.sd > 0.001) {
      const z = (val - stats.mean) / stats.sd;
      const percentile = Math.round(normalCdf(z) * 100);
      personal = {
        n: stats.n,
        mean: stats.mean,
        sd: stats.sd,
        z,
        percentile,
        sentence: buildSentence(
          val,
          meta.unit,
          stats.mean,
          stats.sd,
          z,
          percentile,
          `your ${stats.n} sessions`,
        ),
      };
    }

    let ageRef: DistributionEstimate | undefined;
    if (ageDecade !== 'off') {
      const spec = AGE_METRIC_REFS[meta.key]?.[ageDecade];
      if (spec) {
        const z = (val - spec.mean) / spec.sd;
        const percentile = Math.round(normalCdf(z) * 100);
        ageRef = {
          decade: ageDecade,
          mean: spec.mean,
          sd: spec.sd,
          z,
          percentile,
          sentence: buildSentence(
            val,
            meta.unit,
            spec.mean,
            spec.sd,
            z,
            percentile,
            spec.context,
          ),
        };
      }
    }

    out.push({
      key: meta.key,
      label: meta.label,
      unit: meta.unit,
      value: val,
      plainMeaning: plainMeaningFor(meta.key, val),
      ...(personal ? { personal } : {}),
      ...(ageRef ? { ageRef } : {}),
    });
  }

  return out;
}

export interface ScatterPoint {
  x: number;
  y: number;
  id: string;
  isCurrent: boolean;
}

export interface ScatterDataset {
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  points: ScatterPoint[];
  regression: LinearRegressionResult;
}

export function buildScatterPair(
  allHits: readonly CardHit[],
  currentHitId?: string,
): ScatterDataset | null {
  const candidates: readonly {
    xLabel: string;
    yLabel: string;
    xUnit: string;
    yUnit: string;
    xOf: (h: CardHit) => number | undefined;
    yOf: (h: CardHit) => number | undefined;
  }[] = [
    {
      xLabel: 'Breath rate',
      yLabel: 'RSA amplitude',
      xUnit: 'br/min',
      yUnit: 'bpm',
      xOf: (h) => h.breathSummary?.breathsPerMin,
      yOf: (h) => h.hrSummary?.rsaAmplitudeBpm,
    },
    {
      xLabel: 'Duration',
      yLabel: 'Settling delta',
      xUnit: 'min',
      yUnit: 'bpm',
      xOf: (h) => (h.durationSec > 0 ? Math.round((h.durationSec / 60) * 10) / 10 : undefined),
      yOf: (h) => h.hrSummary?.settlingDeltaBpm,
    },
    {
      xLabel: 'HRV (RMSSD)',
      yLabel: 'Closing HR',
      xUnit: 'ms',
      yUnit: 'bpm',
      xOf: (h) => h.hrSummary?.rmssdMs,
      yOf: (h) => h.hrSummary?.endBpm,
    },
    {
      xLabel: 'Breath rate',
      yLabel: 'Closing HR',
      xUnit: 'br/min',
      yUnit: 'bpm',
      xOf: (h) => h.breathSummary?.breathsPerMin,
      yOf: (h) => h.hrSummary?.endBpm,
    },
  ];

  for (const c of candidates) {
    const pts: ScatterPoint[] = [];
    for (const h of allHits) {
      const x = c.xOf(h);
      const y = c.yOf(h);
      if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
        pts.push({ x, y, id: h.id, isCurrent: h.id === currentHitId });
      }
    }
    const regression = computeLinearRegression(pts);
    if (regression) {
      return {
        xLabel: c.xLabel,
        yLabel: c.yLabel,
        xUnit: c.xUnit,
        yUnit: c.yUnit,
        points: pts,
        regression,
      };
    }
  }
  return null;
}

export interface RecentComparisonTest extends WelchTTestResult {
  label: string;
  unit: string;
  sentence: string;
}

/** Compare the earlier half vs. recent half of sessions across the richest available metric. */
export function compareRecentVsEarlier(hits: readonly CardHit[]): RecentComparisonTest | null {
  const sorted = [...hits].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  const candidates: readonly { key: MetricKey; label: string; unit: string }[] = [
    { key: 'rmssdMs', label: 'HRV (RMSSD) · recent vs. earlier', unit: 'ms' },
    { key: 'rsaAmplitudeBpm', label: 'RSA amplitude · recent vs. earlier', unit: 'bpm' },
    { key: 'settlingDeltaBpm', label: 'Settling delta · recent vs. earlier', unit: 'bpm' },
    { key: 'endBpm', label: 'Closing HR · recent vs. earlier', unit: 'bpm' },
  ];

  for (const c of candidates) {
    const vals = sorted
      .map((h) => readMetricFromHit(h, c.key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length < 6) continue;
    const mid = Math.floor(vals.length / 2);
    const res = welchTTest(vals.slice(0, mid), vals.slice(mid));
    if (!res) continue;
    const sign = res.diff > 0 ? '+' : '';
    const verdict =
      res.pTwoSided < 0.05
        ? `Convincing evidence of a shift (${sign}${res.diff.toFixed(1)} ${c.unit}, p ${formatPValue(res.pTwoSided)}).`
        : `No convincing shift yet (${sign}${res.diff.toFixed(1)} ${c.unit}, p ${formatPValue(res.pTwoSided)}).`;
    return {
      ...res,
      label: c.label,
      unit: c.unit,
      sentence: verdict,
    };
  }
  return null;
}
