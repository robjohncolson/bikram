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

  let contactReported = 0;
  let contactDetected = 0;

  for (const s of valid) {
    const bpm = Math.round(s.bpm);
    if (bpm > peakBpm) peakBpm = bpm;
    if (bpm < minBpm) minBpm = bpm;
    if (s.rrMs && s.rrMs.length > 0) hasRrIntervals = true;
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
  for (const seg of segments) {
    if (seg.kind !== 'rest') continue;
    let peakBefore = -Infinity;
    let minInRest = Infinity;
    for (const s of valid) {
      const bpm = Math.round(s.bpm);
      if (s.tSec <= seg.startSec && bpm > peakBefore) peakBefore = bpm;
      if (s.tSec >= seg.startSec && s.tSec <= seg.endSec && bpm < minInRest) minInRest = bpm;
    }
    if (Number.isFinite(peakBefore) && Number.isFinite(minInRest)) {
      const drop = peakBefore - minInRest;
      if (drop > 0 && (recoveryDropBpm === undefined || drop > recoveryDropBpm)) {
        recoveryDropBpm = drop;
      }
    }
  }

  return {
    startBpm,
    peakBpm,
    minBpm,
    endBpm,
    ...(recoveryDropBpm !== undefined ? { recoveryDropBpm } : {}),
    sampleCount: valid.length,
    hasRrIntervals,
    contactQuality,
  };
}

/**
 * Pure descriptive summary of acoustic breath events compared against the
 * pose's recommended breath grid.
 */
export function summarizeBreaths(
  events: readonly BreathEvent[],
  segments: readonly SegmentSnapshot[],
  opts: { micSource: 'earbud' | 'built-in' | 'default' | 'unknown'; cueGated: boolean },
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

  return {
    heardCount,
    recommendedCount,
    confidence,
    micSource: opts.micSource,
    cueGated: opts.cueGated,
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
