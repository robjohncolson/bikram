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

export interface ReflectRequestPayload {
  session: ReflectSessionSummary;
  recent: ReflectSessionSummary[];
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
  const recent = recentHits
    .filter((h) => h.poseId === hit.poseId && h.id !== hit.id)
    .sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt)
    .slice(-5)
    .map((h) => summarizeHitForReflect(h, label));

  return {
    session: summarizeHitForReflect(hit, label),
    recent,
  };
}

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
      throw new Error(
        'Field notes are not configured yet (add DEEPSEEK_API_KEY in Vercel settings).',
      );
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
      model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : 'deepseek-chat',
    };
  } catch (err) {
    if (
      err instanceof Error &&
      err.message ===
        'Field notes are not configured yet (add DEEPSEEK_API_KEY in Vercel settings).'
    ) {
      throw err;
    }
    throw new Error('Could not reach field-note reflection right now.');
  } finally {
    clearTimeout(timer);
  }
}
