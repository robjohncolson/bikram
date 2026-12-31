import {
  analyzeSettlingAcrossSessions,
  compareRecentVsEarlier,
} from '../sensors/statistics';
import type { SessionLevelTTest } from '../sensors/statistics';
import type { CardHit, HeartRateSample, SegmentSnapshot } from './types';
import type { Zone2Session } from '../zone2/types';
import { weekKeyFor } from '../zone2/prescription';

export interface LlmExportOptions {
  /** Human-readable scope description, e.g. "All sessions", "Breath (Card 0)", or "#16 Cobra Pose". */
  scopeLabel?: string;
  /** Optional pose label resolver (e.g. from poses list). Falls back to hit.segments[0]?.label or poseId. */
  labelForHit?: (hit: CardHit) => string;
  /** Export timestamp ISO string (defaults to new Date().toISOString()). */
  exportedAt?: string;
  /** Optional max number of recent sessions to list in full detail (default: all hits). */
  maxSessions?: number;
  /** Prescriptive Zone 2 sessions. Kept out of Card 0 and 26 & 2 baselines. */
  zone2Sessions?: readonly Zone2Session[];
  /** Weekly prescription size used for the Zone 2 compliance line. */
  zone2WeeklyTarget?: number;
}

function isBreathHit(hit: CardHit): boolean {
  return hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
}

function defaultLabel(hit: CardHit): string {
  if (isBreathHit(hit)) {
    return hit.segments[0]?.label || 'Card 0 · Nadi Shodhana';
  }
  return hit.poseOrder > 0 ? `Card #${hit.poseOrder} (${hit.poseId})` : hit.poseId;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function sampleSd(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  const sumSq = values.reduce((sum, v) => sum + (v - m) * (v - m), 0);
  return Math.sqrt(sumSq / (values.length - 1));
}

function fmtStat(values: readonly number[], unit: string, digits = 1): string | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  const m = mean(valid);
  const lo = Math.min(...valid);
  const hi = Math.max(...valid);
  const suffix = unit ? ` ${unit}` : '';
  if (valid.length === 1) {
    return `${m.toFixed(digits)}${suffix} (n=1)`;
  }
  const sd = sampleSd(valid);
  return `${m.toFixed(digits)} ± ${sd.toFixed(digits)}${suffix} (min ${lo.toFixed(digits)}, max ${hi.toFixed(digits)}, n=${valid.length})`;
}

function fmtPValue(p: number): string {
  if (!Number.isFinite(p)) return 'n/a';
  if (p < 0.001) return '< 0.001';
  return `= ${p.toFixed(3)}`;
}

function fmtTestLine(test: SessionLevelTTest): string {
  const sign = test.diff > 0 ? '+' : '';
  return `**Cross-session test (${test.label}):** t = ${test.t.toFixed(2)}, df = ${test.df.toFixed(1)}, p ${fmtPValue(test.pTwoSided)}, diff = ${sign}${test.diff.toFixed(1)} ${test.unit} (95% CI [${test.ciLow.toFixed(1)}, ${test.ciHigh.toFixed(1)}], n=${test.n}). ${test.sentence}`;
}

function fmtClockTime(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function fmtSigned(v: number, digits = 0): string {
  const s = v.toFixed(digits);
  return v > 0 ? `+${s}` : s;
}

function hasVariablePace(hit: CardHit): boolean {
  return hit.segments.some((s) => s.variablePace === true);
}

function formatProtocol(hit: CardHit): string {
  const seg = hit.segments.find((s) => s.kind !== 'rest') ?? hit.segments[0];
  if (seg?.variablePace) return 'variable heart pace';
  if (
    seg &&
    typeof seg.inhaleSec === 'number' &&
    typeof seg.exhaleSec === 'number'
  ) {
    const hold = typeof seg.holdSec === 'number' ? seg.holdSec : 0;
    return `${seg.inhaleSec}:${hold}:${seg.exhaleSec}s`;
  }
  return `pace ${hit.pace}s`;
}

function summarizeSegmentHr(
  seg: SegmentSnapshot,
  samples: readonly HeartRateSample[],
): string | null {
  const inside = samples.filter(
    (s) =>
      Number.isFinite(s.bpm) &&
      s.bpm > 0 &&
      s.tSec >= seg.startSec &&
      s.tSec <= seg.endSec,
  );
  if (inside.length === 0) return null;
  const start = Math.round(inside[0].bpm);
  const end = Math.round(inside[inside.length - 1].bpm);
  let peak = -Infinity;
  let min = Infinity;
  for (const s of inside) {
    const b = Math.round(s.bpm);
    if (b > peak) peak = b;
    if (b < min) min = b;
  }
  return `${start}→${peak}→${end} bpm (min ${min}, n=${inside.length})`;
}

/**
 * Generates a self-contained, LLM-ready Markdown export combining app context,
 * sensor caveats, exact biomarker definitions, personal baselines (strictly
 * keeping Card 0 breathwork separate from per-posture 26 & 2 groups), and a
 * compact chronological session log without raw 1 Hz sample arrays.
 */
export function buildLlmContextMarkdown(
  hits: readonly CardHit[],
  opts: LlmExportOptions = {},
): string {
  const scopeLabel = opts.scopeLabel ?? 'All sessions';
  const labelForHit = opts.labelForHit ?? defaultLabel;
  const exportedAt = opts.exportedAt ?? new Date().toISOString();

  const sorted = [...hits].sort(
    (a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt,
  );
  const breathHits = sorted.filter(isBreathHit);
  const poseHits = sorted.filter((h) => !isBreathHit(h));
  const distinctPoseIds = new Set(poseHits.map((h) => h.poseId));
  const zone2Sessions = [...(opts.zone2Sessions ?? [])].sort(
    (a, b) => a.endedAt - b.endedAt || a.startedAt - b.startedAt,
  );
  const zone2WeeklyTarget = opts.zone2WeeklyTarget ?? 4;

  const dateKeys = [
    ...sorted.map((h) => h.dateKey),
    ...zone2Sessions.map((s) => s.dateKey),
  ].sort();
  const dateRange = dateKeys.length > 0 ? `${dateKeys[0]} → ${dateKeys[dateKeys.length - 1]}` : 'none';

  const lines: string[] = [];

  // Header & metadata
  lines.push('# Personal Yoga & Breathwork Biomarker Log');
  lines.push('');
  lines.push(`- **Scope:** ${scopeLabel}`);
  lines.push(`- **Exported:** ${exportedAt}`);
  lines.push(`- **Total sessions:** ${sorted.length + zone2Sessions.length}`);
  lines.push(`- **Date range:** ${dateRange}`);
  lines.push(
    `- **Split:** Card 0 · Pranayama: ${breathHits.length} | 26 & 2 Postures: ${poseHits.length} across ${distinctPoseIds.size} distinct pose${distinctPoseIds.size === 1 ? '' : 's'} | Prescriptive Zone 2: ${zone2Sessions.length}`,
  );
  lines.push('');

  // Section 1: App & Recording Context
  lines.push('## 1. App & Recording Context');
  lines.push('');
  lines.push(
    'This log was recorded in a personal, non-medical practice observatory combining three separate tracks:',
  );
  lines.push(
    '- **Card 0 · Pranayama family (seated / resting):** Alternate-nostril breathing (*Nadi Shodhana*), *Sama Vritti* (box breathing), *4–7–8* breathing, and *Ujjayi* (coherent breathing).',
  );
  lines.push(
    '- **26 & 2 Postures (Cards 1–26, active / often heated room):** Traditional Bikram 26 & 2 sequence (standing work, savasana/rest windows, and floor series).',
  );
  lines.push(
    '- **Prescriptive Zone 2 aerobic:** Steady 30–45 minute sessions kept apart from resting breathwork and hot-room postures. Optical heart rate may arrive without RR intervals.',
  );
  lines.push('');
  lines.push('### Sensor capture & caveats');
  lines.push(
    '- **Heart rate & HRV:** Bluetooth Low Energy (`0x2A37`) heart-rate strap/monitor sampled at ~1 Hz BPM, plus raw RR intervals (ms, filtered to `300–2000 ms`) when the strap transmits them.',
  );
  lines.push(
    '- **Breath acoustics:** Local microphone DSP (`60–6800 Hz` 7-band spectral detector) plus an optional on-device YAMNet non-breath filter that rejects speech, music, clatter, and highway/car noise. Breath counts and SNR are acoustic observations influenced by mic placement (`earbud` / `built-in` / `default`) and room noise (`clear` / `faint` / `noisy`), not clinical spirometry.',
  );
  lines.push('');
  lines.push('### Methodological guardrails for analysis');
  lines.push(
    '1. Never pool resting Card 0 breathwork with hot-room / active 26 & 2 postures, never pool different 26 & 2 postures into one combined HR trend, and never pool Prescriptive Zone 2 aerobic sessions with either track.',
  );
  lines.push(
    '2. Single-session 1 Hz HR traces are autocorrelated time series; statistical inference (`t`-tests / `p`-values) applies only across independent sessions, never across beats within one sit.',
  );
  lines.push(
    '3. Treat this as a personal-only observatory: compare against the practitioner’s own baselines; avoid medical diagnoses, prescriptive HR targets, or gamified scores.',
  );
  lines.push('');

  // Section 2: Biomarker Glossary
  lines.push('## 2. Biomarker Glossary (Exact App Definitions)');
  lines.push('');
  lines.push(
    '- **`startBpm`, `peakBpm`, `minBpm`, `endBpm` & Peak rise (`peakBpm - startBpm`):** Heart-rate trajectory across the recorded sit.',
  );
  lines.push(
    '- **`settlingDeltaBpm`:** First-quarter mean BPM minus final-quarter mean BPM (`firstQuarterMean - lastQuarterMean`). **Positive = heart rate settled lower across the sit**; negative = rose. Descriptive within one sit; primarily meaningful on seated Card 0 breathwork.',
  );
  lines.push(
    '- **`recoveryDropBpm` & `recoveryRateBpmPerMin`:** Peak BPM before a post-effort rest/savasana segment minus minimum BPM reached inside that rest segment (and drop rate in bpm/min when drop `>= 3 bpm` over `>= 5 s`). Recorded on floor-series 26 & 2 postures with rest windows.',
  );
  lines.push(
    '- **`rmssdMs` (`rmssdEarlyMs` → `rmssdLateMs`):** Root Mean Square of Successive RR Differences (ms) from valid BLE RR intervals (`>= 4` intervals overall; `>= 12` for early-half vs. late-half split). Short-term vagal / parasympathetic HRV index.',
  );
  lines.push(
    '- **`rsaAmplitudeBpm` & `coherence` (`R²`, 0–1):** Joint OLS fit `[1, t, cos(2πt/T), sin(2πt/T)]` to the 1 Hz HR trace at planned breath period `T = breathSec`. `rsaAmplitudeBpm` is peak-to-trough respiratory sinus arrhythmia swing (`2 × harmonic amplitude`); `coherence` is `R²` (`fittedVar / totalVar` over linearly detrended residuals). Omitted on `variablePace` (heart-paced) sits where cycle period varies beat-to-beat, and physiologically meaningful primarily on seated Card 0 sits.',
  );
  lines.push(
    '- **`heardCount / recommendedCount`, `breathsPerMin`, `confidence`, `micSource`:** Acoustic breath detection compared against the planned breath grid.',
  );
  lines.push(
    '- **`longestGapSec` & `holdGapCount`:** Unplanned pauses `>= 10 s` inside active 26 & 2 posture segments (excluded during intentional Nadi Kumbhaka holds and rest segments).',
  );
  lines.push(
    '- **`leftNostrilSnrDb`, `rightNostrilSnrDb`, `nostrilBalance`:** Acoustic SNR balance (`balanced` / `left-open` / `right-open`) measured across left vs. right nostril phases during Nadi Shodhana.',
  );
  lines.push(
    '- **Protocol fields:** `inhaleSec:holdSec:exhaleSec` (or `variable heart pace` when `variablePace === true`), `sets` (`1` or `2`), and `full` vs. `partial` checkout (`durationSec / plannedDurationSec`).',
  );
  lines.push('');

  // Section 3: Personal Baselines & Cross-Session Tests
  lines.push('## 3. Personal Baselines & Cross-Session Tests');
  lines.push('');

  if (sorted.length === 0 && zone2Sessions.length === 0) {
    lines.push('No sessions match this export scope yet.');
    lines.push('');
  } else {
    if (breathHits.length > 0) {
      lines.push('### Card 0 · Breathwork Baselines');
      const dur = fmtStat(
        breathHits.map((h) => h.durationSec),
        's',
        0,
      );
      const endHr = fmtStat(
        breathHits.map((h) => h.hrSummary?.endBpm).filter((v): v is number => v !== undefined),
        'bpm',
        1,
      );
      const settling = fmtStat(
        breathHits
          .map((h) => h.hrSummary?.settlingDeltaBpm)
          .filter((v): v is number => v !== undefined),
        'bpm',
        1,
      );
      const rmssd = fmtStat(
        breathHits.map((h) => h.hrSummary?.rmssdMs).filter((v): v is number => v !== undefined),
        'ms',
        1,
      );
      const rsa = fmtStat(
        breathHits
          .filter((h) => !hasVariablePace(h))
          .map((h) => h.hrSummary?.rsaAmplitudeBpm)
          .filter((v): v is number => v !== undefined),
        'bpm',
        1,
      );
      const r2 = fmtStat(
        breathHits
          .filter((h) => !hasVariablePace(h))
          .map((h) => h.hrSummary?.coherence)
          .filter((v): v is number => v !== undefined),
        '',
        2,
      );
      const br = fmtStat(
        breathHits
          .map((h) => h.breathSummary?.breathsPerMin)
          .filter((v): v is number => v !== undefined),
        'br/min',
        1,
      );

      if (dur) lines.push(`- **Duration:** ${dur}`);
      if (endHr) lines.push(`- **Closing HR:** ${endHr}`);
      if (settling) lines.push(`- **Settling delta (first − last quarter):** ${settling}`);
      if (rmssd) lines.push(`- **RMSSD:** ${rmssd}`);
      if (rsa) lines.push(`- **RSA amplitude (fixed-pace sits):** ${rsa}`);
      if (r2) lines.push(`- **Breath-wave R² (fixed-pace sits):** ${r2}`);
      if (br) lines.push(`- **Breath rate:** ${br}`);

      const breathTest =
        compareRecentVsEarlier(breathHits, 'breath') ?? analyzeSettlingAcrossSessions(breathHits);
      if (breathTest) {
        lines.push(`- ${fmtTestLine(breathTest)}`);
      }
      lines.push('');
    }

    if (poseHits.length > 0) {
      lines.push('### 26 & 2 Per-Posture Baselines');
      lines.push('');
      const byPose = new Map<string, CardHit[]>();
      for (const h of poseHits) {
        const list = byPose.get(h.poseId);
        if (list) list.push(h);
        else byPose.set(h.poseId, [h]);
      }
      const groups = [...byPose.entries()].sort(
        (a, b) => a[1][0].poseOrder - b[1][0].poseOrder,
      );

      lines.push(
        '| Posture | Sits | Avg Dur | Avg Start→Peak→End HR | Peak Rise | Rest Recovery | Avg RMSSD |',
      );
      lines.push('| --- | ---: | ---: | --- | ---: | ---: | ---: |');
      const poseTests: string[] = [];

      for (const [, list] of groups) {
        const label = labelForHit(list[0]);
        const avgDur = `${Math.round(mean(list.map((h) => h.durationSec)))}s`;
        const hrList = list.map((h) => h.hrSummary).filter((v): v is NonNullable<typeof v> => Boolean(v));
        const hrText =
          hrList.length > 0
            ? `${Math.round(mean(hrList.map((s) => s.startBpm)))}→${Math.round(mean(hrList.map((s) => s.peakBpm)))}→${Math.round(mean(hrList.map((s) => s.endBpm)))} bpm`
            : '—';
        const peakRises = hrList.map((s) => s.peakBpm - s.startBpm);
        const riseText =
          peakRises.length > 0 ? `${fmtSigned(Math.round(mean(peakRises)))} bpm` : '—';
        const recs = hrList
          .map((s) => s.recoveryDropBpm)
          .filter((v): v is number => typeof v === 'number');
        const recText = recs.length > 0 ? `-${Math.round(mean(recs))} bpm (n=${recs.length})` : '—';
        const rmssds = hrList
          .map((s) => s.rmssdMs)
          .filter((v): v is number => typeof v === 'number');
        const rmssdText = rmssds.length > 0 ? `${Math.round(mean(rmssds))} ms (n=${rmssds.length})` : '—';

        lines.push(
          `| ${label} | ${list.length} | ${avgDur} | ${hrText} | ${riseText} | ${recText} | ${rmssdText} |`,
        );

        const poseTest = compareRecentVsEarlier(list, 'poses');
        if (poseTest) {
          poseTests.push(`- **${label}** — ${fmtTestLine(poseTest)}`);
        }
      }
      lines.push('');
      if (poseTests.length > 0) {
        for (const t of poseTests) lines.push(t);
        lines.push('');
      }
    }

    if (zone2Sessions.length > 0) {
      appendZone2Baselines(lines, zone2Sessions, zone2WeeklyTarget, exportedAt);
    }
  }

  // Section 4: Chronological Session Log
  lines.push('## 4. Chronological Session Log');
  lines.push('');

  const detailHits =
    typeof opts.maxSessions === 'number' && opts.maxSessions > 0 && sorted.length > opts.maxSessions
      ? sorted.slice(-opts.maxSessions)
      : sorted;

  if (detailHits.length === 0 && zone2Sessions.length === 0) {
    lines.push('_No recorded sessions in this scope._');
    lines.push('');
  } else {
    if (detailHits.length < sorted.length) {
      lines.push(`_Showing the most recent ${detailHits.length} of ${sorted.length} sessions._`);
      lines.push('');
    }
    for (const hit of detailHits) {
      const timeStr = fmtClockTime(hit.completedAt);
      const headingTime = timeStr ? `${hit.dateKey} ${timeStr}` : hit.dateKey;
      const status =
        hit.completed === false
          ? hit.plannedDurationSec
            ? `partial ${hit.durationSec}s/${Math.round(hit.plannedDurationSec)}s`
            : `partial ${hit.durationSec}s`
          : 'full';
      const label = labelForHit(hit);
      const varPace = hasVariablePace(hit);

      lines.push(`### ${headingTime} — ${label} (${status})`);
      lines.push(
        `Mode: ${hit.mode} · Sets: ${hit.sets} · Protocol: ${formatProtocol(hit)} · Duration: ${hit.durationSec}s`,
      );

      if (hit.hrSummary) {
        const s = hit.hrSummary;
        const parts: string[] = [
          `HR: ${s.startBpm}→${s.peakBpm}→${s.endBpm} bpm (min ${s.minBpm})`,
          `peak rise ${fmtSigned(s.peakBpm - s.startBpm)}`,
        ];
        if (s.settlingDeltaBpm !== undefined) {
          parts.push(`settling ${fmtSigned(s.settlingDeltaBpm)} bpm`);
        }
        if (s.recoveryDropBpm !== undefined) {
          const ratePart =
            s.recoveryRateBpmPerMin !== undefined ? ` (${s.recoveryRateBpmPerMin} bpm/min)` : '';
          parts.push(`recovery -${s.recoveryDropBpm} bpm${ratePart}`);
        }
        if (s.rmssdMs !== undefined) {
          const split =
            s.rmssdEarlyMs !== undefined && s.rmssdLateMs !== undefined
              ? ` (${s.rmssdEarlyMs}→${s.rmssdLateMs})`
              : '';
          parts.push(`RMSSD ${s.rmssdMs} ms${split}`);
        }
        if (!varPace && s.rsaAmplitudeBpm !== undefined) {
          const r2Part = s.coherence !== undefined ? ` (R²=${s.coherence.toFixed(2)})` : '';
          parts.push(`RSA ${s.rsaAmplitudeBpm.toFixed(1)} bpm${r2Part}`);
        }
        parts.push(`contact=${s.contactQuality} (n=${s.sampleCount}, RR=${s.hasRrIntervals ? 'yes' : 'no'})`);
        lines.push(parts.join(' · '));
      }

      if (hit.breathSummary) {
        const b = hit.breathSummary;
        const parts: string[] = [`Breath: ${b.heardCount}/${b.recommendedCount}`];
        if (b.breathsPerMin !== undefined) parts.push(`${b.breathsPerMin.toFixed(1)} br/min`);
        parts.push(`confidence=${b.confidence}`);
        parts.push(`mic=${b.micSource}`);
        if (b.longestGapSec !== undefined && b.holdGapCount !== undefined && b.holdGapCount > 0) {
          parts.push(`longest gap ${Math.round(b.longestGapSec)}s (${b.holdGapCount} holds >=10s)`);
        }
        if (b.leftNostrilSnrDb !== undefined && b.rightNostrilSnrDb !== undefined) {
          const bal = b.nostrilBalance ? ` (${b.nostrilBalance})` : '';
          parts.push(
            `nostril L ${b.leftNostrilSnrDb.toFixed(1)} / R ${b.rightNostrilSnrDb.toFixed(1)} dB SNR${bal}`,
          );
        }
        lines.push(parts.join(' · '));
      }

      if (hit.segments.length > 1 && hit.hrSamples && hit.hrSamples.length > 0) {
        for (const seg of hit.segments) {
          const segHr = summarizeSegmentHr(seg, hit.hrSamples);
          if (segHr) {
            lines.push(
              `- ${seg.label} (${Math.round(seg.startSec)}–${Math.round(seg.endSec)}s): ${segHr}`,
            );
          }
        }
      }

      if (hit.reflection) {
        const singleLine = hit.reflection.replace(/\s+/g, ' ').trim();
        if (singleLine) lines.push(`Field note: "${singleLine}"`);
      }

      lines.push('');
    }
    for (const session of zone2Sessions) {
      appendZone2LogEntry(lines, session);
    }
  }

  // Section 5: Suggested Prompts
  lines.push('## 5. Suggested Prompts to Ask Your LLM');
  lines.push('');
  lines.push(
    '- Explain what my Card 0 `settlingDeltaBpm`, `RMSSD`, `RSA`, and breath-wave `R²` numbers suggest relative to my own baseline — and flag where sample size is still too small to conclude a trend.',
  );
  lines.push(
    '- Compare Set 1 vs. Set 2 heart-rate effort and rest recovery across my 26 & 2 postures (without pooling different poses together).',
  );
  lines.push(
    '- Point out any low-confidence mic readings, poor strap contact, or `>= 10s` breath pauses that could skew interpretation of these sessions.',
  );
  lines.push(
    '- Suggest one calm, concrete thing to notice on my next sit — no scores, streaks, or medical claims.',
  );
  if (zone2Sessions.length > 0) {
    lines.push(
      '- Looking only at the Prescriptive Zone 2 sessions, describe time in the stated bounds, aerobic drift, and HRR60 against my own Zone 2 history. Do not mix those numbers with Card 0 or 26 & 2.',
    );
  }
  lines.push('');

  return lines.join('\n');
}

function appendZone2Baselines(
  lines: string[],
  sessions: readonly Zone2Session[],
  weeklyTarget: number,
  exportedAt: string,
): void {
  const sensor = sessions.filter((s) => !s.manual);
  const weekKey = weekKeyFor(Date.parse(exportedAt) || Date.now());
  const weekSensor = sensor.filter((s) => s.weekKey === weekKey && s.completedPrescription);
  const weekManual = sessions.filter((s) => s.weekKey === weekKey && s.manual && s.completedPrescription);
  const checked = Math.min(weeklyTarget, weekSensor.length + weekManual.length);

  lines.push('### Prescriptive Practice · Zone 2 Baselines');
  lines.push(
    `- **Weekly compliance:** ${checked} / ${weeklyTarget} boxes checked green this week`,
  );
  const dur = fmtStat(sensor.map((s) => s.durationSec), 's', 0);
  const avgHr = fmtStat(
    sensor.map((s) => s.avgBpm).filter((v): v is number => v !== null),
    'bpm',
    1,
  );
  const pct = fmtStat(
    sensor.map((s) => s.pctInZone * 100),
    '%',
    0,
  );
  const drift = fmtStat(
    sensor.map((s) => s.hrDriftBpm).filter((v): v is number => v !== null),
    'bpm',
    1,
  );
  const hrr = fmtStat(
    sensor.map((s) => s.hrr60DropBpm).filter((v): v is number => v !== null),
    'bpm',
    1,
  );
  const breath = fmtStat(
    sensor.map((s) => s.avgBreathsPerMin).filter((v): v is number => v !== null),
    'br/min',
    1,
  );
  const breathLock = fmtStat(
    sensor
      .map((s) => s.pctBreathLocked)
      .filter((v): v is number => typeof v === 'number')
      .map((v) => v * 100),
    '%',
    0,
  );
  const distance = fmtStat(
    sensor.map((s) => s.distanceMeters).filter((v): v is number => typeof v === 'number' && v > 0),
    'm',
    0,
  );
  if (dur) lines.push(`- **Avg duration:** ${dur}`);
  if (avgHr) lines.push(`- **Avg HR:** ${avgHr}`);
  if (pct) lines.push(`- **Avg % in Zone 2:** ${pct}`);
  if (drift) lines.push(`- **Avg HR drift (H2 − H1):** ${drift}`);
  if (hrr) lines.push(`- **Avg HRR60:** ${hrr}`);
  if (breath) lines.push(`- **Avg breath rate:** ${breath}`);
  if (breathLock) lines.push(`- **Avg breath-locked time:** ${breathLock}`);
  if (distance) lines.push(`- **Avg GPS distance:** ${distance}`);
  lines.push(
    '- Manual check-offs are listed in the session log and excluded from these sensor baselines. Star Synth notes are descriptive feedback, not a score. Figures are personal and descriptive, not a diagnosis.',
  );
  lines.push('');
}

function appendZone2LogEntry(lines: string[], session: Zone2Session): void {
  const timeStr = fmtClockTime(session.endedAt);
  const headingTime = timeStr ? `${session.dateKey} ${timeStr}` : session.dateKey;
  const kind = session.manual
    ? 'manual'
    : session.completedPrescription
      ? 'full'
      : 'partial';
  lines.push(`### ${headingTime} — Zone 2 Aerobic (${kind})`);
  if (session.manual) {
    lines.push('Manual check-off · excluded from sensor baselines');
    lines.push('');
    return;
  }
  lines.push(
    `Duration: ${session.durationSec}s / target ${session.targetDurationSec}s · Bounds: ${session.z2LowBpm}–${session.z2HighBpm} bpm · ${Math.round(session.pctInZone * 100)}% in zone`,
  );
  lines.push(
    `Zone split: below ${session.timeBelowZoneSec}s / in ${session.timeInZoneSec}s / above ${session.timeAboveZoneSec}s · dropout ${session.timeDropoutSec}s`,
  );
  if (session.avgBpm !== null && session.startBpm !== null && session.peakBpm !== null && session.endBpm !== null) {
    lines.push(
      `HR: ${session.startBpm}→${session.peakBpm}→${session.endBpm} bpm (avg ${session.avgBpm.toFixed(1)}, min ${session.minBpm ?? '—'})`,
    );
  }
  if (session.hrDriftBpm !== null) {
    lines.push(`HR drift (H2 − H1): ${fmtSigned(session.hrDriftBpm, 1)} bpm`);
  }
  if (session.hrr60DropBpm !== null) {
    lines.push(`HRR60: −${session.hrr60DropBpm} bpm`);
  }
  const breathBits: string[] = [];
  if (session.avgBreathsPerMin !== null) breathBits.push(`${session.avgBreathsPerMin.toFixed(1)} br/min`);
  if (session.breathConfidence) breathBits.push(`confidence=${session.breathConfidence}`);
  if (session.micSource) breathBits.push(`mic=${session.micSource}`);
  breathBits.push(`contact=${session.contactQuality}`);
  breathBits.push(`RR=${session.rrAvailable ? 'yes' : 'no'}`);
  lines.push(`Breath: ${breathBits.join(' · ')}`);
  const lockBits: string[] = [];
  if (typeof session.pctBreathLocked === 'number') {
    lockBits.push(`breath-locked ${Math.round(session.pctBreathLocked * 100)}%`);
  }
  if (typeof session.pctHrOnlyLocked === 'number' && session.pctHrOnlyLocked > 0) {
    lockBits.push(`HR-only lock ${Math.round(session.pctHrOnlyLocked * 100)}%`);
  }
  if (typeof session.starsEarned === 'number') {
    lockBits.push(`Star Synth notes ${session.starsEarned} (descriptive, not a score)`);
  }
  if (lockBits.length > 0) lines.push(`Lock-in: ${lockBits.join(' · ')}`);
  if (session.gpsEnabled) {
    const meters =
      typeof session.distanceMeters === 'number' ? `${Math.round(session.distanceMeters)} m` : 'distance unavailable';
    const turn =
      typeof session.turnaroundAtSec === 'number'
        ? `turnaround at ${Math.round(session.turnaroundAtSec)}s`
        : 'no turnaround recorded';
    const back = session.returnedNearStart ? 'returned near start' : 'return to start not confirmed';
    lines.push(`Route: ${meters} · ${turn} · ${back}`);
  } else if (session.gpsEnabled === false) {
    lines.push('Route: indoor / no GPS');
  }
  lines.push('');
}
