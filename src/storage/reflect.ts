import {
  analyzeSessionSettling,
  computeMetricDistributions,
} from '../sensors/statistics';
import type { AgeDecade } from './observatoryPrefs';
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
  settlingTest?: {
    diffBpm: number;
    t: number;
    df: number;
    pTwoSided: number;
    ciLow: number;
    ciHigh: number;
    verdict: string;
  };
  distributions: Array<{
    label: string;
    value: number;
    unit: string;
    plainMeaning: string;
    personalZ?: number;
    personalPct?: number;
    personalN?: number;
    ageDecade?: string;
    agePct?: number;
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
  ageDecade: AgeDecade = 'off',
): ReflectRequestPayload {
  const recent = recentHits
    .filter((h) => h.poseId === hit.poseId && h.id !== hit.id)
    .sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt)
    .slice(-5)
    .map((h) => summarizeHitForReflect(h, label));

  const settling = analyzeSessionSettling(hit.hrSamples);
  const allForDist = recentHits.some((h) => h.id === hit.id) ? recentHits : [...recentHits, hit];
  const dists = computeMetricDistributions(hit, allForDist, ageDecade);

  const statsContext: ReflectStatsContext | undefined =
    settling || dists.length > 0
      ? {
          ...(settling
            ? {
                settlingTest: {
                  diffBpm: Number(settling.diff.toFixed(1)),
                  t: Number(settling.t.toFixed(2)),
                  df: settling.df,
                  pTwoSided: Number(settling.pTwoSided.toFixed(4)),
                  ciLow: Number(settling.ciLow.toFixed(1)),
                  ciHigh: Number(settling.ciHigh.toFixed(1)),
                  verdict: settling.verdict,
                },
              }
            : {}),
          distributions: dists.map((d) => ({
            label: d.label,
            value: d.value,
            unit: d.unit,
            plainMeaning: d.plainMeaning,
            ...(d.personal
              ? {
                  personalZ: Number(d.personal.z.toFixed(2)),
                  personalPct: d.personal.percentile,
                  personalN: d.personal.n,
                }
              : {}),
            ...(d.ageRef
              ? {
                  ageDecade: d.ageRef.decade,
                  agePct: d.ageRef.percentile,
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
  ageDecade: AgeDecade = 'off',
): Promise<ReflectResponseBody> {
  const payload = buildReflectPayload(hit, recentHits, label, ageDecade);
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
