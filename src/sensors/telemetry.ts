import type { TimelineEvent } from '../pacer';
import type {
  BreathEvent,
  BreathSummary,
  ConfidenceLevel,
  ContactQuality,
  HeartRateSample,
  HeartRateSummary,
  SegmentSnapshot,
} from '../storage';

function computeRmssd(rrs: readonly number[]): number | undefined {
  if (rrs.length < 2) return undefined;
  let sumSq = 0;
  let count = 0;
  for (let i = 1; i < rrs.length; i++) {
    const diff = rrs[i] - rrs[i - 1];
    sumSq += diff * diff;
    count += 1;
  }
  return count > 0 ? Math.round(Math.sqrt(sumSq / count)) : undefined;
}

/**
 * Pure descriptive summary of 1 Hz heart rate samples across a single card hit.
 * Returns undefined when no samples were recorded.
 */
export function summarizeHeartRate(
  samples: readonly HeartRateSample[],
  segments: readonly SegmentSnapshot[],
): HeartRateSummary | undefined {
  const valid = samples.filter((s) => Number.isFinite(s.bpm) && s.bpm > 0);
  if (valid.length === 0) return undefined;

  const startBpm = Math.round(valid[0].bpm);
  const endBpm = Math.round(valid[valid.length - 1].bpm);
  let peakBpm = -Infinity;
  let minBpm = Infinity;
  let hasRrIntervals = false;
  const allRr: number[] = [];

  let contactReported = 0;
  let contactDetected = 0;

  for (const s of valid) {
    const bpm = Math.round(s.bpm);
    if (bpm > peakBpm) peakBpm = bpm;
    if (bpm < minBpm) minBpm = bpm;
    if (s.rrMs && s.rrMs.length > 0) {
      hasRrIntervals = true;
      for (const rr of s.rrMs) {
        if (Number.isFinite(rr) && rr >= 300 && rr <= 2000) {
          allRr.push(rr);
        }
      }
    }
    if (s.contact !== undefined) {
      contactReported += 1;
      if (s.contact) contactDetected += 1;
    }
  }

  let contactQuality: ContactQuality = 'good';
  if (contactReported > 0) {
    const ratio = contactDetected / contactReported;
    contactQuality = ratio >= 0.85 ? 'good' : ratio >= 0.5 ? 'intermittent' : 'poor';
  }

  let recoveryDropBpm: number | undefined;
  let recoveryRateBpmPerMin: number | undefined;
  for (const seg of segments) {
    if (seg.kind !== 'rest') continue;
    let peakBefore = -Infinity;
    let minInRest = Infinity;
    let tAtMin = seg.startSec;
    for (const s of valid) {
      const bpm = Math.round(s.bpm);
      if (s.tSec <= seg.startSec && bpm > peakBefore) peakBefore = bpm;
      if (s.tSec >= seg.startSec && s.tSec <= seg.endSec && bpm < minInRest) {
        minInRest = bpm;
        tAtMin = s.tSec;
      }
    }
    if (Number.isFinite(peakBefore) && Number.isFinite(minInRest)) {
      const drop = peakBefore - minInRest;
      if (drop > 0 && (recoveryDropBpm === undefined || drop > recoveryDropBpm)) {
        recoveryDropBpm = drop;
      }
      const elapsed = tAtMin - seg.startSec;
      if (drop >= 3 && elapsed >= 5) {
        const rate = Math.round((drop / elapsed) * 60);
        if (recoveryRateBpmPerMin === undefined || rate > recoveryRateBpmPerMin) {
          recoveryRateBpmPerMin = rate;
        }
      }
    }
  }

  // Within-session settling delta (first quarter mean BPM minus final quarter mean BPM)
  let settlingDeltaBpm: number | undefined;
  const timeSpanSec = valid[valid.length - 1].tSec - valid[0].tSec;
  if (valid.length >= 8 && timeSpanSec >= 20) {
    const q = Math.max(2, Math.floor(valid.length / 4));
    let firstSum = 0;
    let lastSum = 0;
    for (let i = 0; i < q; i++) firstSum += valid[i].bpm;
    for (let i = valid.length - q; i < valid.length; i++) lastSum += valid[i].bpm;
    settlingDeltaBpm = Math.round(firstSum / q - lastSum / q);
  }

  // Within-session HRV (RMSSD overall and early vs. late shift)
  const rmssdMs = allRr.length >= 4 ? computeRmssd(allRr) : undefined;
  let rmssdEarlyMs: number | undefined;
  let rmssdLateMs: number | undefined;
  if (allRr.length >= 12) {
    const mid = Math.floor(allRr.length / 2);
    rmssdEarlyMs = computeRmssd(allRr.slice(0, mid));
    rmssdLateMs = computeRmssd(allRr.slice(mid));
  }

  // RSA wave amplitude & heart–breath coherence at the active breath cycle period
  let rsaAmplitudeBpm: number | undefined;
  let coherence: number | undefined;
  const primarySeg = segments.find((s) => s.kind !== 'rest' && !s.isPulse && s.breathSec >= 4);
  if (primarySeg && valid.length >= 12 && timeSpanSec >= primarySeg.breathSec * 1.8) {
    const n = valid.length;
    let sumT = 0;
    let sumY = 0;
    for (const s of valid) {
      sumT += s.tSec;
      sumY += s.bpm;
    }
    const meanT = sumT / n;
    const meanY = sumY / n;
    let stt = 0;
    let sty = 0;
    for (const s of valid) {
      const dt = s.tSec - meanT;
      stt += dt * dt;
      sty += dt * (s.bpm - meanY);
    }
    const slope = stt > 0 ? sty / stt : 0;
    const intercept = meanY - slope * meanT;

    const omega = (2 * Math.PI) / primarySeg.breathSec;
    let sCC = 0;
    let sSS = 0;
    let sCS = 0;
    let sCR = 0;
    let sSR = 0;
    let totalVar = 0;
    for (const s of valid) {
      const r = s.bpm - (intercept + slope * s.tSec);
      const c = Math.cos(omega * s.tSec);
      const sin = Math.sin(omega * s.tSec);
      sCC += c * c;
      sSS += sin * sin;
      sCS += c * sin;
      sCR += c * r;
      sSR += sin * r;
      totalVar += r * r;
    }
    const det = sCC * sSS - sCS * sCS;
    if (det > 1e-6 && totalVar > 0) {
      const a = (sSS * sCR - sCS * sSR) / det;
      const b = (-sCS * sCR + sCC * sSR) / det;
      const amp = Math.hypot(a, b);
      rsaAmplitudeBpm = Math.round(2 * amp * 10) / 10;
      const totalMeanSq = totalVar / n;
      if (totalMeanSq > 0.25) {
        let fittedVar = 0;
        for (const s of valid) {
          const f = a * Math.cos(omega * s.tSec) + b * Math.sin(omega * s.tSec);
          fittedVar += f * f;
        }
        coherence = Math.round(Math.max(0, Math.min(1, fittedVar / totalVar)) * 100) / 100;
      } else {
        coherence = 0;
      }
    }
  }

  return {
    startBpm,
    peakBpm,
    minBpm,
    endBpm,
    ...(recoveryDropBpm !== undefined ? { recoveryDropBpm } : {}),
    ...(recoveryRateBpmPerMin !== undefined ? { recoveryRateBpmPerMin } : {}),
    ...(settlingDeltaBpm !== undefined ? { settlingDeltaBpm } : {}),
    ...(rmssdMs !== undefined ? { rmssdMs } : {}),
    ...(rmssdEarlyMs !== undefined ? { rmssdEarlyMs } : {}),
    ...(rmssdLateMs !== undefined ? { rmssdLateMs } : {}),
    ...(rsaAmplitudeBpm !== undefined ? { rsaAmplitudeBpm } : {}),
    ...(coherence !== undefined ? { coherence } : {}),
    sampleCount: valid.length,
    hasRrIntervals,
    contactQuality,
  };
}

export interface NostrilAcousticStats {
  leftSnrSum: number;
  leftCount: number;
  rightSnrSum: number;
  rightCount: number;
}

/**
 * Pure descriptive summary of acoustic breath events compared against the
 * pose's recommended breath grid.
 */
export function summarizeBreaths(
  events: readonly BreathEvent[],
  segments: readonly SegmentSnapshot[],
  opts: {
    micSource: 'earbud' | 'built-in' | 'default' | 'unknown';
    cueGated: boolean;
    nostrilStats?: NostrilAcousticStats;
  },
): BreathSummary {
  const recommendedCount = segments.reduce((sum, seg) => sum + seg.recommendedBreaths, 0);
  let pulseCount = 0;
  let standardCount = 0;
  let clearCount = 0;
  let noisyCount = 0;

  for (const ev of events) {
    if (ev.phase === 'pulse' || ev.kind === 'pulse') pulseCount += 1;
    else standardCount += 1;

    if (ev.confidence === 'clear') clearCount += 1;
    else if (ev.confidence === 'noisy') noisyCount += 1;
  }

  const heardCount = pulseCount + Math.floor(standardCount / 2);

  let confidence: ConfidenceLevel = 'faint';
  if (events.length > 0) {
    if (noisyCount > events.length / 2) confidence = 'noisy';
    else if (clearCount >= events.length / 2) confidence = 'clear';
  }

  // Cadence across non-rest, non-pulse segments
  let activeDurationSec = 0;
  for (const seg of segments) {
    if (seg.kind !== 'rest' && !seg.isPulse) {
      activeDurationSec += Math.max(0, seg.endSec - seg.startSec);
    }
  }
  const allPulse = segments.length > 0 && segments.every((s) => s.isPulse);
  const breathsPerMin =
    !allPulse && activeDurationSec >= 15 && heardCount >= 2
      ? Math.round((heardCount / (activeDurationSec / 60)) * 10) / 10
      : undefined;

  // Unconscious breath-holding pause detection (active 26 & 2 postures only; Nadi has intentional Kumbhaka holds)
  let longestGapSec: number | undefined;
  let holdGapCount = 0;
  if (events.length > 0) {
    for (const seg of segments) {
      if (seg.kind === 'rest' || seg.isPulse || seg.label.startsWith('Nadi Shodhana')) continue;
      if (seg.endSec - seg.startSec < 15) continue;

      const inside = events
        .filter((ev) => ev.tSec >= seg.startSec && ev.tSec <= seg.endSec)
        .sort((a, b) => a.tSec - b.tSec);

      let cursor = seg.startSec;
      for (const ev of inside) {
        const gap = ev.tSec - cursor;
        if (gap >= 10) {
          holdGapCount += 1;
          if (longestGapSec === undefined || gap > longestGapSec) longestGapSec = gap;
        }
        const evEnd = ev.tSec + Math.max(0, ev.durationSec ?? 0);
        if (evEnd > cursor) cursor = evEnd;
      }
      const tailGap = seg.endSec - cursor;
      if (tailGap >= 10) {
        holdGapCount += 1;
        if (longestGapSec === undefined || tailGap > longestGapSec) longestGapSec = tailGap;
      }
    }
  }

  let leftNostrilSnrDb: number | undefined;
  let rightNostrilSnrDb: number | undefined;
  let nostrilBalance: BreathSummary['nostrilBalance'];
  if (opts.nostrilStats && opts.nostrilStats.leftCount >= 5 && opts.nostrilStats.rightCount >= 5) {
    leftNostrilSnrDb =
      Math.round((opts.nostrilStats.leftSnrSum / opts.nostrilStats.leftCount) * 10) / 10;
    rightNostrilSnrDb =
      Math.round((opts.nostrilStats.rightSnrSum / opts.nostrilStats.rightCount) * 10) / 10;
    const diff = leftNostrilSnrDb - rightNostrilSnrDb;
    nostrilBalance = Math.abs(diff) <= 2.5 ? 'balanced' : diff > 2.5 ? 'left-open' : 'right-open';
  }

  return {
    heardCount,
    recommendedCount,
    confidence,
    micSource: opts.micSource,
    cueGated: opts.cueGated,
    ...(breathsPerMin !== undefined ? { breathsPerMin } : {}),
    ...(holdGapCount > 0 && longestGapSec !== undefined
      ? { holdGapCount, longestGapSec: Math.round(longestGapSec) }
      : {}),
    ...(leftNostrilSnrDb !== undefined ? { leftNostrilSnrDb } : {}),
    ...(rightNostrilSnrDb !== undefined ? { rightNostrilSnrDb } : {}),
    ...(nostrilBalance !== undefined ? { nostrilBalance } : {}),
  };
}

/**
 * True when `globalSec` sits inside (or slightly adjacent to) a spoken cue event.
 * Used for optional speaker-mode cue-gating so teacher audio isn't counted as a breath.
 */
export function isCueWindowAt(events: readonly TimelineEvent[], globalSec: number): boolean {
  const padSec = 0.15;
  for (const ev of events) {
    if (!ev.text) continue;
    if (globalSec >= ev.atSec - padSec && globalSec <= ev.endSec + padSec) {
      return true;
    }
  }
  return false;
}
