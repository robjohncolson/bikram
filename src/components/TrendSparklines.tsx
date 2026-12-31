import type { CardHit } from '../storage';
import './TrendSparklines.css';

export interface TrendSeries {
  key: 'settling' | 'rmssd' | 'coherence' | 'nostril' | 'recovery' | 'peakRise' | 'steadiness';
  label: string;
  unit: string;
  values: number[];
  signed?: boolean;
}

const SPARK_W = 120;
const SPARK_H = 28;
const PAD_X = 4;
const PAD_Y = 5;

function formatVal(v: number, unit: string, signed?: boolean): string {
  const rounded = Number.isInteger(v) ? String(v) : v.toFixed(1);
  const sign = signed && v > 0 ? '+' : '';
  return unit === '%' ? `${sign}${rounded}%` : `${sign}${rounded} ${unit}`;
}

export function buildTrendSeries(
  hits: readonly CardHit[],
  mode: 'breath' | 'poses' = 'breath',
): TrendSeries[] {
  const recent = [...hits]
    .sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt)
    .slice(-14);

  const out: TrendSeries[] = [];

  if (mode === 'poses') {
    const recovery: number[] = [];
    const peakRise: number[] = [];
    const rmssd: number[] = [];
    const steadiness: number[] = [];
    for (const h of recent) {
      if (typeof h.hrSummary?.recoveryDropBpm === 'number' && Number.isFinite(h.hrSummary.recoveryDropBpm)) {
        recovery.push(h.hrSummary.recoveryDropBpm);
      }
      if (h.hrSummary) {
        const rise = h.hrSummary.peakBpm - h.hrSummary.startBpm;
        if (Number.isFinite(rise) && rise >= 0) peakRise.push(rise);
      }
      if (typeof h.hrSummary?.rmssdMs === 'number' && Number.isFinite(h.hrSummary.rmssdMs)) {
        rmssd.push(h.hrSummary.rmssdMs);
      }
      if (h.breathSummary && h.breathSummary.recommendedCount > 0) {
        steadiness.push(
          Math.min(100, Math.round((h.breathSummary.heardCount / h.breathSummary.recommendedCount) * 100)),
        );
      }
    }
    if (recovery.length >= 2) {
      out.push({ key: 'recovery', label: 'Rest recovery', unit: 'bpm', values: recovery });
    }
    if (peakRise.length >= 2) {
      out.push({ key: 'peakRise', label: 'Peak rise', unit: 'bpm', values: peakRise, signed: true });
    }
    if (rmssd.length >= 2) {
      out.push({ key: 'rmssd', label: 'HRV (RMSSD)', unit: 'ms', values: rmssd });
    }
    if (steadiness.length >= 2) {
      out.push({ key: 'steadiness', label: 'Breath steadiness', unit: '%', values: steadiness });
    }
    return out;
  }

  const settling: number[] = [];
  const rmssd: number[] = [];
  const coherence: number[] = [];
  const nostril: number[] = [];

  for (const h of recent) {
    if (typeof h.hrSummary?.settlingDeltaBpm === 'number' && Number.isFinite(h.hrSummary.settlingDeltaBpm)) {
      settling.push(h.hrSummary.settlingDeltaBpm);
    }
    if (typeof h.hrSummary?.rmssdMs === 'number' && Number.isFinite(h.hrSummary.rmssdMs)) {
      rmssd.push(h.hrSummary.rmssdMs);
    }
    if (typeof h.hrSummary?.coherence === 'number' && Number.isFinite(h.hrSummary.coherence)) {
      coherence.push(Math.round(h.hrSummary.coherence * 100));
    }
    if (
      typeof h.breathSummary?.leftNostrilSnrDb === 'number' &&
      typeof h.breathSummary?.rightNostrilSnrDb === 'number' &&
      Number.isFinite(h.breathSummary.leftNostrilSnrDb) &&
      Number.isFinite(h.breathSummary.rightNostrilSnrDb)
    ) {
      nostril.push(
        Math.round((h.breathSummary.leftNostrilSnrDb - h.breathSummary.rightNostrilSnrDb) * 10) / 10,
      );
    }
  }

  if (settling.length >= 2) {
    out.push({ key: 'settling', label: 'HR change', unit: 'bpm', values: settling, signed: true });
  }
  if (rmssd.length >= 2) {
    out.push({ key: 'rmssd', label: 'HRV (RMSSD)', unit: 'ms', values: rmssd });
  }
  if (coherence.length >= 2) {
    out.push({ key: 'coherence', label: 'Breath-wave R²', unit: '%', values: coherence });
  }
  if (nostril.length >= 2) {
    out.push({ key: 'nostril', label: 'Nostril L−R', unit: 'dB', values: nostril, signed: true });
  }
  return out;
}

export interface TrendSparklinesProps {
  hits: readonly CardHit[];
  mode?: 'breath' | 'poses';
  tone?: 'surface' | 'stage';
}

export function TrendSparklines({ hits, mode = 'breath', tone = 'surface' }: TrendSparklinesProps) {
  const series = buildTrendSeries(hits, mode);
  if (series.length === 0) return null;

  return (
    <div className="ts-grid" data-tone={tone} aria-label="Recent session trends">
      {series.map((s) => {
        const min = Math.min(...s.values);
        const max = Math.max(...s.values);
        const span = Math.max(1, max - min);
        const stepX = s.values.length > 1 ? (SPARK_W - PAD_X * 2) / (s.values.length - 1) : 0;
        const pts = s.values.map((v, i) => {
          const x = PAD_X + i * stepX;
          const y = SPARK_H - PAD_Y - ((v - min) / span) * (SPARK_H - PAD_Y * 2);
          return { x, y };
        });
        const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        const last = pts[pts.length - 1];
        const firstVal = s.values[0];
        const lastVal = s.values[s.values.length - 1];

        return (
          <div key={s.key} className="ts-card">
            <div className="ts-head">
              <span className="ts-label">{s.label}</span>
              <span className="ts-readout">
                {formatVal(firstVal, s.unit, s.signed)} → {formatVal(lastVal, s.unit, s.signed)}
              </span>
            </div>
            <svg
              className="ts-svg"
              viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
              role="img"
              aria-label={`${s.label}: ${s.values.length} sessions, from ${formatVal(firstVal, s.unit, s.signed)} to ${formatVal(lastVal, s.unit, s.signed)}`}
            >
              {s.signed && min < 0 && max > 0 && (
                <line
                  className="ts-zero"
                  x1={PAD_X}
                  y1={SPARK_H - PAD_Y - ((0 - min) / span) * (SPARK_H - PAD_Y * 2)}
                  x2={SPARK_W - PAD_X}
                  y2={SPARK_H - PAD_Y - ((0 - min) / span) * (SPARK_H - PAD_Y * 2)}
                />
              )}
              <polyline className="ts-line" data-key={s.key} points={poly} />
              <circle className="ts-dot" data-key={s.key} cx={last.x} cy={last.y} r={2.4} />
            </svg>
          </div>
        );
      })}
    </div>
  );
}
