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

export interface ReflectRequestPayload {
  session: ReflectSessionSummary;
  recent: ReflectSessionSummary[];
  statsContext?: ReflectStatsContext;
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
): ReflectRequestPayload {
  const samePoseOthers = recentHits
    .filter((h) => h.poseId === hit.poseId && h.id !== hit.id)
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
  };
}

const NOT_CONFIGURED_MSG =
  'Field notes are not configured yet (add DEEPSEEK_API_KEY in Vercel settings).';

export async function requestSessionReflection(
  hit: CardHit,
  recentHits: readonly CardHit[],
  label: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReflectResponseBody> {
  const payload = buildReflectPayload(hit, recentHits, label);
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
