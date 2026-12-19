import { buildFallbackRemedialPlan, buildRemedialPrompt, validateRemedialResponse } from './prompt';
import type { FlaggedPose, RemedialPlan } from './types';

const REQUEST_TIMEOUT_MS = 15_000;

export async function requestRemedialPlan(flagged: FlaggedPose[]): Promise<RemedialPlan> {
  if (flagged.length === 0) {
    return buildFallbackRemedialPlan(flagged);
  }
  const messages = buildRemedialPrompt(flagged);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch('/api/remedial', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return buildFallbackRemedialPlan(flagged);
    }
    const data = (await res.json()) as { content?: unknown };
    const validated = validateRemedialResponse(data.content, flagged, 'deepseek');
    return validated ?? buildFallbackRemedialPlan(flagged);
  } catch {
    return buildFallbackRemedialPlan(flagged);
  } finally {
    clearTimeout(timer);
  }
}
