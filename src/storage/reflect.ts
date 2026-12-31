import {
  analyzeSettlingAcrossSessions,
  computeMetricDistributions,
  describeSessionHrDrift,
} from '../sensors/statistics';
import type { BreathSummary, CardHit, HeartRateSummary } from './types';

export interface ReflectSessionSummary {
  label: string;
  poseId: string;
  dateKey: string;
  durationSec: number;
  completed: boolean;
  plannedDurationSec?: number;
  sets: 1 | 2;
  pace: 4 | 6;
  hrSummary?: HeartRateSummary;
  breathSummary?: BreathSummary;
}

export interface ReflectStatsContext {
  withinSessionDrift?: {
    sampleCount: number;
    earlyMeanBpm: number;
    lateMeanBpm: number;
    diffBpm: number;
    slopeBpmPerMin: number;
  };
  acrossSessionsSettlingTest?: {
    n: number;
    meanBpm: number;
    t: number;
    df: number;
    pTwoSided: number;
    ciLow: number;
    ciHigh: number;
  };
  distributions: Array<{
    label: string;
    value: number;
    unit: string;
    plainMeaning: string;
    otherSessionsN: number;
    otherMean?: number;
    otherSd?: number;
    otherMin?: number;
    otherMax?: number;
    z?: number;
    percentile?: number;
  }>;
}

export type ReflectStyle = 'technical' | 'plain';

export interface PlainTakeaway {
  verdict: string;
  detail: string;
  tip?: string;
}

/**
 * Generates an everyday, jargon-free session summary so anyone trying the app
 * immediately understands how their practice went (zero RSA / R² / RMSSD / z-score terms).
 */
export function plainSessionTakeaway(hit: CardHit, previousHit?: CardHit): PlainTakeaway {
  const isBreathCard = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
  const hr = hit.hrSummary;
  const br = hit.breathSummary;
  const partial = hit.completed === false;
  const heardRatio =
    br && br.recommendedCount > 0 ? br.heardCount / br.recommendedCount : null;

  let verdict: string;
  const sentences: string[] = [];
  let tip: string | undefined;

  if (isBreathCard) {
    const settled = hr?.settlingDeltaBpm ?? 0;
    const clearSync = (hr?.rsaAmplitudeBpm ?? 0) >= 3.5 && (hr?.coherence ?? 0) >= 0.3;
    const lightSync = (hr?.rsaAmplitudeBpm ?? 0) >= 1.5;

    if (partial && hit.durationSec < 45) {
      verdict = 'Short check-in';
    } else if (!partial && (clearSync || (settled >= 3 && (heardRatio === null || heardRatio >= 0.7)))) {
      verdict = 'Strong, calming session';
    } else if (!partial || (heardRatio !== null && heardRatio >= 0.65) || settled >= 2) {
      verdict = 'Good, steady practice';
    } else {
      verdict = 'Gentle warm-up sit';
    }

    if (hr) {
      if (settled >= 3) {
        sentences.push(`Your heart slowed down by ${settled} bpm as you settled in.`);
      } else if (settled <= -3) {
        sentences.push(`Your heart stayed a little energized (+${Math.abs(settled)} bpm) during this sit.`);
      } else {
        sentences.push(`Your heart stayed calm and steady around ${hr.endBpm} bpm.`);
      }
      if (clearSync) {
        sentences.push('Your heartbeat synced nicely with your breathing — a strong sign your body shifted into rest mode.');
      } else if (lightSync) {
        sentences.push('Your heartbeat started gently following your breath rhythm.');
      }
    }

    if (br) {
      const paceNote = br.breathsPerMin !== undefined ? ` at a calm pace (~${br.breathsPerMin} breaths/min)` : '';
      sentences.push(`We picked up ${br.heardCount} of ${br.recommendedCount} breaths${paceNote}.`);
      if (br.nostrilBalance === 'balanced') {
        sentences.push('Both nostrils sounded evenly open.');
      } else if (br.nostrilBalance === 'left-open') {
        sentences.push('Your left nostril sounded clearer than your right.');
      } else if (br.nostrilBalance === 'right-open') {
        sentences.push('Your right nostril sounded clearer than your left.');
      }
    }

    if (previousHit?.hrSummary?.settlingDeltaBpm !== undefined && hr?.settlingDeltaBpm !== undefined) {
      if (hr.settlingDeltaBpm >= previousHit.hrSummary.settlingDeltaBpm + 2) {
        sentences.push('Your heart settled lower than your previous sit.');
      }
    }

    if (partial) {
      tip = 'Even a short sit counts — try one extra relaxed round next time if it feels good.';
    } else if (hr && !clearSync) {
      tip = 'Try making the exhale slightly slower and softer to help your heart rate settle even more.';
    } else if (br && heardRatio !== null && heardRatio < 0.65) {
      tip = 'Sit a little closer to your mic (or use earbuds) so every quiet breath comes through clearly.';
    }
  } else {
    const rise = hr ? hr.peakBpm - hr.startBpm : 0;
    const drop = hr?.recoveryDropBpm ?? 0;

    if (partial && hit.durationSec < 25) {
      verdict = 'Short check-in';
    } else if (rise >= 8 && drop >= 8) {
      verdict = 'Strong effort & quick recovery';
    } else if (rise >= 6 || (heardRatio !== null && heardRatio >= 0.7)) {
      verdict = 'Solid work in this pose';
    } else {
      verdict = 'Steady hold';
    }

    if (hr) {
      if (rise >= 4 && drop >= 4) {
        sentences.push(`Your heart worked harder (+${rise} bpm) in the hold, then bounced back down by ${drop} bpm during rest.`);
      } else if (rise >= 4) {
        sentences.push(`Your heart stepped up (+${rise} bpm) to support the effort, finishing at ${hr.endBpm} bpm.`);
      } else {
        sentences.push(`Your heart stayed steady around ${hr.endBpm} bpm throughout the pose.`);
      }
    }

    if (br) {
      sentences.push(`We picked up ${br.heardCount} of ${br.recommendedCount} breaths while you held.`);
    }

    if (previousHit?.hrSummary?.recoveryDropBpm !== undefined && drop > previousHit.hrSummary.recoveryDropBpm + 2) {
      sentences.push('You recovered faster than your last time in this pose.');
    }

    if (br && heardRatio !== null && heardRatio < 0.6) {
      tip = 'Focus on smooth, steady breathing through the hardest seconds of the hold.';
    } else if (rise >= 12 && drop < 4) {
      tip = 'Take a full slow exhale as soon as you release the pose to help your heart unwind.';
    }
  }

  if (sentences.length === 0) {
    sentences.push(
      partial
        ? `You checked in for ${Math.max(1, Math.round(hit.durationSec))} seconds.`
        : `Completed ${Math.max(1, Math.round(hit.durationSec))} seconds of focused practice.`,
    );
  }

  return {
    verdict,
    detail: sentences.join(' '),
    ...(tip ? { tip } : {}),
  };
}

export interface ReflectRequestPayload {
  session: ReflectSessionSummary;
  recent: ReflectSessionSummary[];
  statsContext?: ReflectStatsContext;
  style?: ReflectStyle;
}

export interface ReflectResponseBody {
  note: string;
  model: string;
}

export function summarizeHitForReflect(hit: CardHit, label: string): ReflectSessionSummary {
  return {
    label,
    poseId: hit.poseId,
    dateKey: hit.dateKey,
    durationSec: hit.durationSec,
    completed: hit.completed !== false,
    ...(hit.plannedDurationSec !== undefined ? { plannedDurationSec: hit.plannedDurationSec } : {}),
    sets: hit.sets,
    pace: hit.pace,
    ...(hit.hrSummary ? { hrSummary: hit.hrSummary } : {}),
    ...(hit.breathSummary ? { breathSummary: hit.breathSummary } : {}),
  };
}

export function buildReflectPayload(
  hit: CardHit,
  recentHits: readonly CardHit[],
  label: string,
  style: ReflectStyle = 'technical',
): ReflectRequestPayload {
  const samePoseOthers = recentHits
    .filter(
      (h) =>
        h.poseId === hit.poseId &&
        h.id !== hit.id &&
        (h.activity === 'walking') === (hit.activity === 'walking'),
    )
    .sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt);
  const recent = samePoseOthers.slice(-5).map((h) => summarizeHitForReflect(h, label));

  const samePoseAll = [...samePoseOthers, hit];
  const isBreathCard = hit.poseOrder === 0 || hit.poseId === 'nadi-shodhana';
  const drift = isBreathCard ? describeSessionHrDrift(hit.hrSamples) : null;
  const settlingAcross = isBreathCard ? analyzeSettlingAcrossSessions(samePoseAll) : null;
  const dists = computeMetricDistributions(hit, samePoseAll);

  const statsContext: ReflectStatsContext | undefined =
    drift || settlingAcross || dists.length > 0
      ? {
          ...(drift
            ? {
                withinSessionDrift: {
                  sampleCount: drift.sampleCount,
                  earlyMeanBpm: Number(drift.earlyMeanBpm.toFixed(1)),
                  lateMeanBpm: Number(drift.lateMeanBpm.toFixed(1)),
                  diffBpm: Number(drift.diffBpm.toFixed(1)),
                  slopeBpmPerMin: Number(drift.slopeBpmPerMin.toFixed(1)),
                },
              }
            : {}),
          ...(settlingAcross
            ? {
                acrossSessionsSettlingTest: {
                  n: settlingAcross.n,
                  meanBpm: Number(settlingAcross.diff.toFixed(1)),
                  t: Number(settlingAcross.t.toFixed(2)),
                  df: settlingAcross.df,
                  pTwoSided: Number(settlingAcross.pTwoSided.toFixed(4)),
                  ciLow: Number(settlingAcross.ciLow.toFixed(1)),
                  ciHigh: Number(settlingAcross.ciHigh.toFixed(1)),
                },
              }
            : {}),
          distributions: dists.map((d) => ({
            label: d.label,
            value: d.value,
            unit: d.unit,
            plainMeaning: d.plainMeaning,
            otherSessionsN: d.personal?.n ?? d.priorRange?.n ?? 0,
            ...(d.personal
              ? {
                  otherMean: Number(d.personal.mean.toFixed(1)),
                  otherSd: Number(d.personal.sd.toFixed(1)),
                  otherMin: Number(d.personal.min.toFixed(1)),
                  otherMax: Number(d.personal.max.toFixed(1)),
                  z: Number(d.personal.z.toFixed(2)),
                  percentile: d.personal.percentile,
                }
              : d.priorRange
                ? {
                    otherMean: Number(d.priorRange.mean.toFixed(1)),
                    otherMin: Number(d.priorRange.min.toFixed(1)),
                    otherMax: Number(d.priorRange.max.toFixed(1)),
                  }
                : {}),
          })),
        }
      : undefined;

  return {
    session: summarizeHitForReflect(hit, label),
    recent,
    ...(statsContext ? { statsContext } : {}),
    ...(style === 'plain' ? { style: 'plain' } : {}),
  };
}

const NOT_CONFIGURED_MSG =
  'Field notes are not configured yet (add DEEPSEEK_API_KEY in Vercel settings).';

export async function requestSessionReflection(
  hit: CardHit,
  recentHits: readonly CardHit[],
  label: string,
  fetchImpl: typeof fetch = fetch,
  style: ReflectStyle = 'technical',
): Promise<ReflectResponseBody> {
  const payload = buildReflectPayload(hit, recentHits, label, style);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16_000);
  try {
    const res = await fetchImpl('/api/reflect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (res.status === 503) {
      throw new Error(NOT_CONFIGURED_MSG);
    }
    if (!res.ok) {
      throw new Error('Could not reach field-note reflection right now.');
    }
    const data = (await res.json()) as { note?: unknown; model?: unknown };
    if (typeof data.note !== 'string' || !data.note.trim()) {
      throw new Error('Could not reach field-note reflection right now.');
    }
    return {
      note: data.note.trim(),
      model:
        typeof data.model === 'string' && data.model.trim() ? data.model.trim() : 'deepseek-chat',
    };
  } catch (err) {
    if (err instanceof Error && err.message === NOT_CONFIGURED_MSG) {
      throw err;
    }
    throw new Error('Could not reach field-note reflection right now.', { cause: err });
  } finally {
    clearTimeout(timer);
  }
}
