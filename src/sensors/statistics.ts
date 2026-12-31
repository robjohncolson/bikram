import { segmentKey } from '../pacer/grid';
import type { CardHit, HeartRateSample, SegmentSnapshot } from '../storage/types';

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

/** Lanczos approximation of ln(Gamma(z)) with IEEE-754 safe literals. */
function logGamma(z: number): number {
  const c = [
    76.1800917294715,
    -86.5053203294168,
    24.0140982408309,
    -1.23173957245016,
    0.001208650973866,
    -0.000005395239385,
  ];
  let y = z;
  let tmp = z + 5.5;
  tmp -= (z + 0.5) * Math.log(tmp);
  let ser = 1.00000000019;
  for (let j = 0; j < c.length; j++) {
    y += 1;
    ser += c[j] / y;
  }
  return -tmp + Math.log((2.506628274631 * ser) / z);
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

export interface OneSampleTTestResult {
  n: number;
  mean: number;
  sd: number;
  se: number;
  t: number;
  df: number;
  pTwoSided: number;
  ciLow: number;
  ciHigh: number;
}

/** One-sample Student t-test on independent session-level summaries (requires n >= 4). */
export function oneSampleTTest(
  values: readonly number[],
  mu0 = 0,
): OneSampleTTestResult | null {
  const stats = sampleStats(values);
  if (!stats || stats.n < 4) return null;
  const df = stats.n - 1;
  const se = stats.sd / Math.sqrt(stats.n);
  const diff = stats.mean - mu0;
  if (se === 0 || !Number.isFinite(se)) {
    return {
      n: stats.n,
      mean: stats.mean,
      sd: stats.sd,
      se: 0,
      t: 0,
      df,
      pTwoSided: diff === 0 ? 1 : 0,
      ciLow: stats.mean,
      ciHigh: stats.mean,
    };
  }
  const t = diff / se;
  const pTwoSided = studentTTwoSidedP(t, df);
  const tCrit = studentTCritical95(df);
  return {
    n: stats.n,
    mean: stats.mean,
    sd: stats.sd,
    se,
    t,
    df,
    pTwoSided,
    ciLow: stats.mean - tCrit * se,
    ciHigh: stats.mean + tCrit * se,
  };
}

export interface WelchTTestResult {
  n1: number;
  mean1: number;
  sd1: number;
  n2: number;
  mean2: number;
  sd2: number;
  /** Group 2 minus Group 1 (recent minus earlier). */
  diff: number;
  se: number;
  t: number;
  df: number;
  pTwoSided: number;
  ciLow: number;
  ciHigh: number;
}

/** Two-sample Welch t-test for independent session-level groups (never 1 Hz time-series points). */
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

export interface SessionHrDrift {
  sampleCount: number;
  earlyMeanBpm: number;
  lateMeanBpm: number;
  /** Late half mean minus early half mean (descriptive only). */
  diffBpm: number;
  slopeBpmPerMin: number;
  shortLabel: string;
  sentence: string;
}

/**
 * Purely descriptive within-session heart-rate drift.
 * Because ~1 Hz samples from one sit are autocorrelated, we intentionally do NOT
 * attach a t-statistic or p-value to a single session's trace.
 */
export function describeSessionHrDrift(
  hrSamples?: readonly HeartRateSample[],
): SessionHrDrift | null {
  if (!hrSamples || hrSamples.length < 8) return null;
  const valid = hrSamples
    .filter((s) => Number.isFinite(s.bpm) && s.bpm > 0 && Number.isFinite(s.tSec))
    .sort((a, b) => a.tSec - b.tSec);
  if (valid.length < 8) return null;

  const mid = Math.floor(valid.length / 2);
  const early = sampleStats(valid.slice(0, mid).map((s) => s.bpm));
  const late = sampleStats(valid.slice(mid).map((s) => s.bpm));
  if (!early || !late) return null;

  const diffBpm = late.mean - early.mean;
  const timesMin = valid.map((s) => s.tSec / 60);
  const meanT = timesMin.reduce((a, b) => a + b, 0) / timesMin.length;
  const meanY = valid.reduce((a, s) => a + s.bpm, 0) / valid.length;
  let stt = 0;
  let sty = 0;
  for (let i = 0; i < valid.length; i++) {
    const dt = timesMin[i] - meanT;
    stt += dt * dt;
    sty += dt * (valid[i].bpm - meanY);
  }
  const slopeBpmPerMin = stt > 0 ? sty / stt : 0;

  const sign = diffBpm > 0 ? '+' : '';
  const slopeSign = slopeBpmPerMin > 0 ? '+' : '';
  const shortLabel = `Within-sit HR: ${early.mean.toFixed(0)} → ${late.mean.toFixed(0)} bpm (${sign}${diffBpm.toFixed(1)})`;
  const sentence = `Descriptive within one sit (${valid.length} samples): early half averaged ${early.mean.toFixed(1)} bpm, late half ${late.mean.toFixed(1)} bpm (${slopeSign}${slopeBpmPerMin.toFixed(1)} bpm/min). No single-session p-value is computed because successive beats are correlated; inference runs across independent sits.`;

  return {
    sampleCount: valid.length,
    earlyMeanBpm: early.mean,
    lateMeanBpm: late.mean,
    diffBpm,
    slopeBpmPerMin,
    shortLabel,
    sentence,
  };
}

export interface SessionLevelTTest {
  kind: 'one-sample' | 'two-sample';
  label: string;
  unit: string;
  n: number;
  diff: number;
  t: number;
  df: number;
  pTwoSided: number;
  ciLow: number;
  ciHigh: number;
  detail: string;
  sentence: string;
}

/**
 * One-sample t-test across independent sessions of a homogeneous list testing
 * whether mean session settling delta (opening quarter − closing quarter) differs from 0.
 */
export function analyzeSettlingAcrossSessions(
  hits: readonly CardHit[],
  label = 'Mean settling across sits',
): SessionLevelTTest | null {
  const deltas = hits
    .map((h) => h.hrSummary?.settlingDeltaBpm)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const res = oneSampleTTest(deltas, 0);
  if (!res) return null;

  const sign = res.mean > 0 ? '+' : '';
  const ciStr = `[${res.ciLow > 0 ? '+' : ''}${res.ciLow.toFixed(1)}, ${res.ciHigh > 0 ? '+' : ''}${res.ciHigh.toFixed(1)}]`;
  let sentence: string;
  if (res.pTwoSided < 0.05 && res.mean > 0) {
    sentence = `Across ${res.n} independent sits, convincing evidence your pulse tends to settle (mean ${sign}${res.mean.toFixed(1)} bpm, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`;
  } else if (res.pTwoSided < 0.05 && res.mean < 0) {
    sentence = `Across ${res.n} independent sits, convincing evidence your pulse tends to rise by the close (mean ${res.mean.toFixed(1)} bpm, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`;
  } else {
    sentence = `Across ${res.n} independent sits, not convincing evidence of a consistent settling shift yet (mean ${sign}${res.mean.toFixed(1)} bpm, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`;
  }

  return {
    kind: 'one-sample',
    label,
    unit: 'bpm',
    n: res.n,
    diff: res.mean,
    t: res.t,
    df: res.df,
    pTwoSided: res.pTwoSided,
    ciLow: res.ciLow,
    ciHigh: res.ciHigh,
    detail: `n = ${res.n} sits · mean ${sign}${res.mean.toFixed(1)} bpm · s = ${res.sd.toFixed(1)} · 95% CI ${ciStr}`,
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

export interface BreathHarmonicFit {
  intercept: number;
  slope: number;
  a: number;
  b: number;
  rsaAmplitudeBpm: number;
  /** R² in [0, 1] of harmonic variation over joint linearly detrended residuals. */
  r2: number;
  residuals: number[];
  fitted: number[];
}

/** 4×4 Gaussian elimination with partial pivoting. Returns null if singular. */
function solveLinear4(matrix: readonly (readonly number[])[], rhs: readonly number[]): number[] | null {
  const m = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < 4; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(m[col][col]);
    for (let r = col + 1; r < 4; r++) {
      const val = Math.abs(m[r][col]);
      if (val > pivotAbs) {
        pivotAbs = val;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = m[col];
      m[col] = m[pivotRow];
      m[pivotRow] = tmp;
    }
    const pivot = m[col][col];
    for (let j = col; j <= 4; j++) m[col][j] /= pivot;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const factor = m[r][col];
      for (let j = col; j <= 4; j++) m[r][j] -= factor * m[col][j];
    }
  }
  return [m[0][4], m[1][4], m[2][4], m[3][4]];
}

/**
 * Joint 4-parameter OLS fit for [1, t, cos(omega*t), sin(omega*t)] so a linear
 * drift cannot leak into RSA amplitude or R² on short sits.
 */
export function fitBreathHarmonic(
  validSamples: readonly HeartRateSample[],
  breathSec: number,
): BreathHarmonicFit | null {
  if (validSamples.length < 12 || !Number.isFinite(breathSec) || breathSec < 4) return null;

  const n = validSamples.length;
  let sumT = 0;
  for (const s of validSamples) sumT += s.tSec;
  const meanT = sumT / n;
  const omega = (2 * Math.PI) / breathSec;

  const gram = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const rhs = [0, 0, 0, 0];

  for (const s of validSamples) {
    const u = s.tSec - meanT;
    const c = Math.cos(omega * s.tSec);
    const sin = Math.sin(omega * s.tSec);
    const row = [1, u, c, sin];
    for (let i = 0; i < 4; i++) {
      rhs[i] += row[i] * s.bpm;
      for (let j = 0; j < 4; j++) {
        gram[i][j] += row[i] * row[j];
      }
    }
  }

  const theta = solveLinear4(gram, rhs);
  if (!theta) return null;

  const slope = theta[1];
  const intercept = theta[0] - slope * meanT;
  const a = theta[2];
  const b = theta[3];

  const residuals: number[] = [];
  const fitted: number[] = [];
  let totalVar = 0;
  let fittedVar = 0;
  for (const s of validSamples) {
    const r = s.bpm - (intercept + slope * s.tSec);
    const f = a * Math.cos(omega * s.tSec) + b * Math.sin(omega * s.tSec);
    residuals.push(r);
    fitted.push(f);
    totalVar += r * r;
    fittedVar += f * f;
  }
  if (totalVar <= 0) return null;

  const rsaAmplitudeBpm = Math.round(2 * Math.hypot(a, b) * 10) / 10;
  const r2 =
    totalVar / n > 0.25
      ? Math.round(Math.max(0, Math.min(1, fittedVar / totalVar)) * 100) / 100
      : 0;

  return {
    intercept,
    slope,
    a,
    b,
    rsaAmplitudeBpm,
    r2,
    residuals,
    fitted,
  };
}

export interface BreathWaveFitPoint {
  tSec: number;
  residualBpm: number;
  fittedBpm: number;
}

export interface BreathWaveFit {
  breathSec: number;
  rsaAmplitudeBpm: number;
  /** R² in [0, 1] of a breath-period sine wave fitted jointly with linear trend. */
  r2: number;
  points: BreathWaveFitPoint[];
}

/**
 * Fits a sine wave at the planned breath cycle period (omega = 2π / breathSec)
 * jointly with a linear trend [1, t, cos, sin]. Skips variable heart-paced sits.
 */
export function computeBreathWaveFit(
  hrSamples?: readonly HeartRateSample[],
  segments?: readonly SegmentSnapshot[],
): BreathWaveFit | null {
  if (!hrSamples || !segments) return null;
  const primarySeg = segments.find((s) => s.kind !== 'rest' && !s.isPulse && s.breathSec >= 4);
  if (!primarySeg || primarySeg.variablePace) return null;

  const valid = hrSamples
    .filter((s) => Number.isFinite(s.bpm) && s.bpm > 0 && Number.isFinite(s.tSec))
    .sort((a, b) => a.tSec - b.tSec);
  if (valid.length < 12) return null;
  const span = valid[valid.length - 1].tSec - valid[0].tSec;
  if (span < primarySeg.breathSec * 1.8) return null;

  const fit = fitBreathHarmonic(valid, primarySeg.breathSec);
  if (!fit) return null;

  const fullPts: BreathWaveFitPoint[] = valid.map((s, i) => ({
    tSec: s.tSec,
    residualBpm: fit.residuals[i],
    fittedBpm: fit.fitted[i],
  }));

  // Downsample to at most 80 points for compact SVG rendering
  const stride = fullPts.length > 80 ? Math.ceil(fullPts.length / 80) : 1;
  const points = stride === 1 ? fullPts : fullPts.filter((_, i) => i % stride === 0 || i === fullPts.length - 1);

  return {
    breathSec: primarySeg.breathSec,
    rsaAmplitudeBpm: fit.rsaAmplitudeBpm,
    r2: fit.r2,
    points,
  };
}

export interface PhaseFoldBin {
  index: number;
  centerFrac: number;
  n: number;
  meanBpm: number | null;
  seBpm: number | null;
}

export interface PhaseFoldBands {
  inhaleSec: number;
  holdSec: number;
  exhaleSec: number;
  inhaleEndFrac: number;
  holdEndFrac: number;
  /** Mean joint-detrended HR during inhale (hold excluded). */
  inhaleMeanBpm: number | null;
  /** Mean joint-detrended HR during exhale (hold excluded). */
  exhaleMeanBpm: number | null;
}

export interface PhaseFoldedBreathWave {
  breathSec: number;
  cycles: number;
  bins: PhaseFoldBin[];
  /** Present only when explicit phase durations were recorded (never guessed on legacy hits). */
  bands?: PhaseFoldBands;
}

/**
 * Folds joint-detrended HR across one breath cycle (0–100%) into 8 bins.
 * Requires >= 3 full cycles and skips variable heart-paced sits.
 */
export function computePhaseFoldedBreathWave(
  hrSamples?: readonly HeartRateSample[],
  segments?: readonly SegmentSnapshot[],
): PhaseFoldedBreathWave | null {
  if (!hrSamples || !segments) return null;
  const primarySeg = segments.find((s) => s.kind !== 'rest' && !s.isPulse && s.breathSec >= 4);
  if (!primarySeg || primarySeg.variablePace) return null;

  const valid = hrSamples
    .filter((s) => Number.isFinite(s.bpm) && s.bpm > 0 && Number.isFinite(s.tSec))
    .sort((a, b) => a.tSec - b.tSec);
  if (valid.length < 12) return null;
  const span = valid[valid.length - 1].tSec - valid[0].tSec;
  if (span < primarySeg.breathSec * 3) return null;

  const fit = fitBreathHarmonic(valid, primarySeg.breathSec);
  if (!fit) return null;

  const BIN_COUNT = 8;
  const buckets: number[][] = Array.from({ length: BIN_COUNT }, () => []);
  const inhaleVals: number[] = [];
  const exhaleVals: number[] = [];

  const hasExplicitBands =
    typeof primarySeg.inhaleSec === 'number' &&
    primarySeg.inhaleSec > 0 &&
    Number.isFinite(primarySeg.inhaleSec) &&
    typeof primarySeg.exhaleSec === 'number' &&
    primarySeg.exhaleSec > 0 &&
    Number.isFinite(primarySeg.exhaleSec);

  const holdSec = hasExplicitBands ? Math.max(0, primarySeg.holdSec ?? 0) : 0;
  const bandTotal = hasExplicitBands
    ? primarySeg.inhaleSec! + holdSec + primarySeg.exhaleSec!
    : 0;
  const inhaleEndFrac = hasExplicitBands && bandTotal > 0 ? primarySeg.inhaleSec! / bandTotal : 0;
  const holdEndFrac =
    hasExplicitBands && bandTotal > 0 ? (primarySeg.inhaleSec! + holdSec) / bandTotal : 0;

  const breathSec = primarySeg.breathSec;
  for (let i = 0; i < valid.length; i++) {
    const rel = valid[i].tSec - primarySeg.startSec;
    const phase = (((rel % breathSec) + breathSec) % breathSec) / breathSec;
    const r = fit.residuals[i];
    const binIdx = Math.min(BIN_COUNT - 1, Math.floor(phase * BIN_COUNT));
    buckets[binIdx].push(r);

    if (hasExplicitBands && bandTotal > 0) {
      if (phase < inhaleEndFrac) inhaleVals.push(r);
      else if (phase >= holdEndFrac) exhaleVals.push(r);
    }
  }

  let populated = 0;
  const bins: PhaseFoldBin[] = buckets.map((vals, index) => {
    const st = sampleStats(vals);
    if (!st) {
      return {
        index,
        centerFrac: (index + 0.5) / BIN_COUNT,
        n: 0,
        meanBpm: null,
        seBpm: null,
      };
    }
    populated += 1;
    return {
      index,
      centerFrac: (index + 0.5) / BIN_COUNT,
      n: st.n,
      meanBpm: Math.round(st.mean * 100) / 100,
      seBpm: st.n >= 2 ? Math.round((st.sd / Math.sqrt(st.n)) * 100) / 100 : null,
    };
  });

  if (populated < 4) return null;

  const bands: PhaseFoldBands | undefined =
    hasExplicitBands && bandTotal > 0
      ? {
          inhaleSec: primarySeg.inhaleSec!,
          holdSec,
          exhaleSec: primarySeg.exhaleSec!,
          inhaleEndFrac,
          holdEndFrac,
          inhaleMeanBpm:
            inhaleVals.length > 0
              ? Math.round((inhaleVals.reduce((s, v) => s + v, 0) / inhaleVals.length) * 10) / 10
              : null,
          exhaleMeanBpm:
            exhaleVals.length > 0
              ? Math.round((exhaleVals.reduce((s, v) => s + v, 0) / exhaleVals.length) * 10) / 10
              : null,
        }
      : undefined;

  return {
    breathSec,
    cycles: Math.floor(span / breathSec),
    bins,
    ...(bands ? { bands } : {}),
  };
}

export type MetricKey =
  | 'rsaAmplitudeBpm'
  | 'rmssdMs'
  | 'settlingDeltaBpm'
  | 'coherence'
  | 'breathsPerMin'
  | 'endBpm'
  | 'peakRiseBpm'
  | 'recoveryDropBpm'
  | 'recoveryRateBpmPerMin'
  | 'breathCoveragePct';

export const PERSONAL_NORMAL_MIN_OTHER_SESSIONS = 5;

export interface PersonalBaselineEstimate {
  n: number;
  mean: number;
  sd: number;
  min: number;
  max: number;
  z: number;
  percentile: number;
  sentence: string;
}

export interface PriorRangeSummary {
  n: number;
  mean: number;
  min: number;
  max: number;
  values: number[];
}

export interface MetricDistribution {
  key: MetricKey;
  label: string;
  unit: string;
  value: number;
  plainMeaning: string;
  /** Leave-one-out personal Normal curve when >= 5 other same-pose sessions exist. */
  personal?: PersonalBaselineEstimate;
  /** Honest dotplot range when 1–4 other same-pose sessions exist (no premature bell curve). */
  priorRange?: PriorRangeSummary;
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
    case 'peakRiseBpm':
      return hit.hrSummary
        ? Math.max(0, hit.hrSummary.peakBpm - hit.hrSummary.startBpm)
        : undefined;
    case 'recoveryDropBpm':
      return hit.hrSummary?.recoveryDropBpm;
    case 'recoveryRateBpmPerMin':
      return hit.hrSummary?.recoveryRateBpmPerMin;
    case 'breathCoveragePct':
      return hit.breathSummary && hit.breathSummary.recommendedCount > 0
        ? Math.min(
            100,
            Math.round((hit.breathSummary.heardCount / hit.breathSummary.recommendedCount) * 100),
          )
        : undefined;
  }
}

function plainMeaningFor(key: MetricKey, value: number): string {
  switch (key) {
    case 'rsaAmplitudeBpm':
      if (value < 4) {
        return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — modest coupling, so your heart stayed fairly independent of the breath cycle.`;
      }
      if (value < 8) {
        return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — a gentle vagal wave tracking your breathing.`;
      }
      return `Heart–breath wave: your pulse swung ${value.toFixed(1)} bpm per breath — a clear, supple wave moving closely with your breath.`;
    case 'rmssdMs':
      return `Beat-to-beat flexibility: consecutive heartbeats varied by ${Math.round(value)} ms — higher usually reflects calmer autonomic tone in the moment.`;
    case 'settlingDeltaBpm':
      if (value >= 3) {
        return `HR change: your pulse eased down by ${Math.round(value)} bpm from the opening quarter to the closing quarter.`;
      }
      if (value <= -3) {
        return `HR change: your pulse ran ${Math.abs(Math.round(value))} bpm higher near the close than the start — typical of effort or warming.`;
      }
      return `HR change: your pulse finished within ${Math.abs(Math.round(value))} bpm of where it opened.`;
    case 'coherence':
      if (value < 25) {
        return `Breath-wave R²: ${Math.round(value)}% of your detrended HR wiggle is explained by a sine wave at your breath pace — mostly independent rhythm this sit.`;
      }
      if (value < 55) {
        return `Breath-wave R²: ${Math.round(value)}% of your detrended HR wiggle is explained by a sine wave at your breath pace — partial coupling.`;
      }
      return `Breath-wave R²: ${Math.round(value)}% of your detrended HR wiggle is explained by a sine wave at your breath pace — strong coupling.`;
    case 'breathsPerMin':
      return `Average pace: about ${value.toFixed(1)} breaths per minute across this sit.`;
    case 'endBpm':
      return `Closing pulse: your heart finished around ${Math.round(value)} bpm at the end of this sit.`;
    case 'peakRiseBpm':
      return `Effort rise: your pulse climbed ${Math.round(value)} bpm above its opening pace during the posture.`;
    case 'recoveryDropBpm':
      return `Rest recovery: your pulse dropped ${Math.round(value)} bpm during the rest window after peak effort.`;
    case 'recoveryRateBpmPerMin':
      return `Recovery speed: your pulse came down at roughly ${Math.round(value)} bpm per minute in rest.`;
    case 'breathCoveragePct':
      return `Breath steadiness: about ${Math.round(value)}% of the recommended breaths were heard across the posture.`;
  }
}

const BREATH_METRIC_META: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'rsaAmplitudeBpm', label: 'RSA amplitude', unit: 'bpm' },
  { key: 'coherence', label: 'Breath-wave R²', unit: '%' },
  { key: 'rmssdMs', label: 'HRV (RMSSD)', unit: 'ms' },
  { key: 'settlingDeltaBpm', label: 'HR change', unit: 'bpm' },
  { key: 'breathsPerMin', label: 'Breath rate', unit: 'br/min' },
  { key: 'endBpm', label: 'Closing HR', unit: 'bpm' },
];

const POSE_METRIC_META: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'recoveryDropBpm', label: 'Rest recovery', unit: 'bpm' },
  { key: 'recoveryRateBpmPerMin', label: 'Recovery speed', unit: 'bpm/min' },
  { key: 'peakRiseBpm', label: 'Peak rise', unit: 'bpm' },
  { key: 'breathCoveragePct', label: 'Breath steadiness', unit: '%' },
  { key: 'rmssdMs', label: 'HRV (RMSSD)', unit: 'ms' },
  { key: 'endBpm', label: 'Closing HR', unit: 'bpm' },
];

/**
 * Pure personal, leave-one-out distribution comparisons against OTHER sessions
 * of the exact same `poseId`. Never includes `hit` in its own baseline, and
 * never fits a Normal bell curve until at least 5 other sits exist.
 * Selects posture-native metrics (Peak rise, Rest recovery, Breath steadiness)
 * for 26 & 2 poses and seated-breath metrics (HR change, RSA, Breath-wave R²)
 * for Nadi Shodhana.
 */
export function computeMetricDistributions(
  hit: CardHit,
  allHits: readonly CardHit[],
): MetricDistribution[] {
  const isBreathCard = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
  const metaList = isBreathCard ? BREATH_METRIC_META : POSE_METRIC_META;
  const otherSamePose = allHits.filter((h) => h.poseId === hit.poseId && h.id !== hit.id);
  const out: MetricDistribution[] = [];

  for (const meta of metaList) {
    const val = readMetricFromHit(hit, meta.key);
    if (val === undefined || !Number.isFinite(val)) continue;

    const otherVals = otherSamePose
      .map((h) => readMetricFromHit(h, meta.key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    let personal: PersonalBaselineEstimate | undefined;
    let priorRange: PriorRangeSummary | undefined;

    if (otherVals.length > 0) {
      const stats = sampleStats(otherVals)!;
      const min = Math.min(...otherVals);
      const max = Math.max(...otherVals);
      if (stats.n >= PERSONAL_NORMAL_MIN_OTHER_SESSIONS && stats.sd > 0.001) {
        const z = (val - stats.mean) / stats.sd;
        const percentile = Math.round(normalCdf(z) * 100);
        const dir = z >= 0 ? 'above' : 'below';
        const valStr =
          meta.unit === '%'
            ? `${Math.round(val)}%`
            : `${Number.isInteger(val) ? val : val.toFixed(1)} ${meta.unit}`;
        const meanStr =
          meta.unit === '%' ? `${Math.round(stats.mean)}%` : `${stats.mean.toFixed(1)} ${meta.unit}`;
        personal = {
          n: stats.n,
          mean: stats.mean,
          sd: stats.sd,
          min,
          max,
          z,
          percentile,
          sentence: `${valStr} is ${Math.abs(z).toFixed(2)} SD ${dir} your other ${stats.n} sits (mean ${meanStr}, s = ${stats.sd.toFixed(1)}; ≈ ${percentile}th pct).`,
        };
      } else {
        priorRange = {
          n: stats.n,
          mean: stats.mean,
          min,
          max,
          values: otherVals,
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
      ...(priorRange ? { priorRange } : {}),
    });
  }

  return out;
}

export type StatsMode = 'breath' | 'poses';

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

interface ScatterCandidate {
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  xOf: (h: CardHit) => number | undefined;
  yOf: (h: CardHit) => number | undefined;
}

const BREATH_SCATTER_CANDIDATES: readonly ScatterCandidate[] = [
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

const POSE_SCATTER_CANDIDATES: readonly ScatterCandidate[] = [
  {
    xLabel: 'Peak rise',
    yLabel: 'Rest recovery',
    xUnit: 'bpm',
    yUnit: 'bpm',
    xOf: (h) => readMetricFromHit(h, 'peakRiseBpm'),
    yOf: (h) => readMetricFromHit(h, 'recoveryDropBpm'),
  },
  {
    xLabel: 'Breath steadiness',
    yLabel: 'Rest recovery',
    xUnit: '%',
    yUnit: 'bpm',
    xOf: (h) => readMetricFromHit(h, 'breathCoveragePct'),
    yOf: (h) => readMetricFromHit(h, 'recoveryDropBpm'),
  },
  {
    xLabel: 'Peak rise',
    yLabel: 'Closing HR',
    xUnit: 'bpm',
    yUnit: 'bpm',
    xOf: (h) => readMetricFromHit(h, 'peakRiseBpm'),
    yOf: (h) => readMetricFromHit(h, 'endBpm'),
  },
  {
    xLabel: 'HRV (RMSSD)',
    yLabel: 'Closing HR',
    xUnit: 'ms',
    yUnit: 'bpm',
    xOf: (h) => readMetricFromHit(h, 'rmssdMs'),
    yOf: (h) => readMetricFromHit(h, 'endBpm'),
  },
];

/** Build an LSRL scatterplot from the caller's homogeneous list of sessions. */
export function buildScatterPair(
  hits: readonly CardHit[],
  currentHitId?: string,
  mode: StatsMode = 'breath',
): ScatterDataset | null {
  const candidates = mode === 'poses' ? POSE_SCATTER_CANDIDATES : BREATH_SCATTER_CANDIDATES;

  for (const c of candidates) {
    const pts: ScatterPoint[] = [];
    for (const h of hits) {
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

const BREATH_COMPARE_CANDIDATES: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'rmssdMs', label: 'HRV (RMSSD) · recent vs. earlier sits', unit: 'ms' },
  { key: 'rsaAmplitudeBpm', label: 'RSA amplitude · recent vs. earlier sits', unit: 'bpm' },
  { key: 'settlingDeltaBpm', label: 'Settling delta · recent vs. earlier sits', unit: 'bpm' },
  { key: 'endBpm', label: 'Closing HR · recent vs. earlier sits', unit: 'bpm' },
];

const POSE_COMPARE_CANDIDATES: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'recoveryDropBpm', label: 'Rest recovery · recent vs. earlier sits', unit: 'bpm' },
  { key: 'peakRiseBpm', label: 'Peak rise · recent vs. earlier sits', unit: 'bpm' },
  { key: 'rmssdMs', label: 'HRV (RMSSD) · recent vs. earlier sits', unit: 'ms' },
  { key: 'breathCoveragePct', label: 'Breath steadiness · recent vs. earlier sits', unit: '%' },
  { key: 'endBpm', label: 'Closing HR · recent vs. earlier sits', unit: 'bpm' },
];

/**
 * Compare the earlier half vs. recent half of independent sessions from a
 * homogeneous list (same pose or category) using Welch's two-sample t-test.
 */
export function compareRecentVsEarlier(
  hits: readonly CardHit[],
  mode: StatsMode = 'breath',
): SessionLevelTTest | null {
  const sorted = [...hits].sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  const candidates = mode === 'poses' ? POSE_COMPARE_CANDIDATES : BREATH_COMPARE_CANDIDATES;

  for (const c of candidates) {
    const vals = sorted
      .map((h) => readMetricFromHit(h, c.key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length < 6) continue;
    const mid = Math.floor(vals.length / 2);
    const res = welchTTest(vals.slice(0, mid), vals.slice(mid));
    if (!res) continue;
    const sign = res.diff > 0 ? '+' : '';
    const ciStr = `[${res.ciLow > 0 ? '+' : ''}${res.ciLow.toFixed(1)}, ${res.ciHigh > 0 ? '+' : ''}${res.ciHigh.toFixed(1)}]`;
    const sentence =
      res.pTwoSided < 0.05
        ? `Convincing evidence of a shift across sits (${sign}${res.diff.toFixed(1)} ${c.unit}, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`
        : `Not convincing evidence of a shift across sits yet (${sign}${res.diff.toFixed(1)} ${c.unit}, 95% CI ${ciStr}, p ${formatPValue(res.pTwoSided)}).`;
    return {
      kind: 'two-sample',
      label: c.label,
      unit: c.unit,
      n: res.n1 + res.n2,
      diff: res.diff,
      t: res.t,
      df: res.df,
      pTwoSided: res.pTwoSided,
      ciLow: res.ciLow,
      ciHigh: res.ciHigh,
      detail: `Earlier ${res.mean1.toFixed(1)} (n=${res.n1}) → Recent ${res.mean2.toFixed(1)} (n=${res.n2}) · 95% CI ${ciStr}`,
      sentence,
    };
  }
  return null;
}

export interface SetComparisonPoint {
  tSec: number;
  bpm: number;
}

export interface SetComparisonPair {
  key: string;
  label: string;
  set1DurationSec: number;
  set2DurationSec: number;
  maxDurationSec: number;
  set1StartBpm: number;
  set1PeakBpm: number;
  set2StartBpm: number;
  set2PeakBpm: number;
  set1Points: SetComparisonPoint[];
  set2Points: SetComparisonPoint[];
}

function formatSegmentPairLabel(key: string): string {
  if (!key) return 'Hold';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Extracts matching Set 1 vs. Set 2 work segments on a shared local elapsed clock
 * (true seconds from segment start). Rest and sit-up segments are excluded.
 */
export function extractSetComparisonPairs(
  hrSamples?: readonly HeartRateSample[],
  segments?: readonly SegmentSnapshot[],
): SetComparisonPair[] {
  if (!hrSamples || !segments || hrSamples.length < 4) return [];

  const valid = hrSamples
    .filter((s) => Number.isFinite(s.bpm) && s.bpm > 0 && Number.isFinite(s.tSec))
    .sort((a, b) => a.tSec - b.tSec);
  if (valid.length < 4) return [];

  const firstOrder: string[] = [];
  const firstByKey = new Map<string, SegmentSnapshot>();
  const secondByKey = new Map<string, SegmentSnapshot>();

  for (const seg of segments) {
    if (seg.kind === 'rest' || seg.kind === 'situp') continue;
    const norm = seg.label.toLowerCase().replace(/\s+/g, ' ').trim();
    const isFirst = /^first set(?:\s*[—–-]|$)/.test(norm);
    const isSecond = /^second set(?:\s*[—–-]|$)/.test(norm);
    if (!isFirst && !isSecond) continue;

    const key = segmentKey(seg.label);
    if (isFirst && !firstByKey.has(key)) {
      firstOrder.push(key);
      firstByKey.set(key, seg);
    } else if (isSecond && !secondByKey.has(key)) {
      secondByKey.set(key, seg);
    }
  }

  const pairs: SetComparisonPair[] = [];
  for (const key of firstOrder) {
    const s1 = firstByKey.get(key);
    const s2 = secondByKey.get(key);
    if (!s1 || !s2) continue;

    const set1Points = valid
      .filter((s) => s.tSec >= s1.startSec && s.tSec <= s1.endSec)
      .map((s) => ({ tSec: s.tSec - s1.startSec, bpm: s.bpm }));
    const set2Points = valid
      .filter((s) => s.tSec >= s2.startSec && s.tSec <= s2.endSec)
      .map((s) => ({ tSec: s.tSec - s2.startSec, bpm: s.bpm }));

    if (set1Points.length < 2 || set2Points.length < 2) continue;

    const set1DurationSec = Math.max(1, s1.endSec - s1.startSec);
    const set2DurationSec = Math.max(1, s2.endSec - s2.startSec);
    const maxDurationSec = Math.max(set1DurationSec, set2DurationSec);

    pairs.push({
      key,
      label: formatSegmentPairLabel(key),
      set1DurationSec,
      set2DurationSec,
      maxDurationSec,
      set1StartBpm: Math.round(set1Points[0].bpm),
      set1PeakBpm: Math.round(Math.max(...set1Points.map((p) => p.bpm))),
      set2StartBpm: Math.round(set2Points[0].bpm),
      set2PeakBpm: Math.round(Math.max(...set2Points.map((p) => p.bpm))),
      set1Points,
      set2Points,
    });
  }

  return pairs;
}
