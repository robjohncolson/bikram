import { getPose, poses } from '../data';
import { REMEDIAL_VAULT, getRemedialVaultPose } from '../data/remedial/catalog';
import type { FlaggedPose, RemedialPlan, RemedialPrescriptionItem } from './types';

const EXCLUDED_BIKRAM_IDS = new Set(['pranayama', 'kapalbhati', 'situp', 'savasana']);

const ELIGIBLE_BIKRAM = poses.filter((p) => !EXCLUDED_BIKRAM_IDS.has(p.id));
const ALLOWED_IDS = new Set<string>([
  ...REMEDIAL_VAULT.map((p) => p.id),
  ...ELIGIBLE_BIKRAM.map((p) => p.id),
]);

function roundHold(sec: unknown): number {
  const n = typeof sec === 'number' && Number.isFinite(sec) ? sec : 36;
  const clamped = Math.min(72, Math.max(24, n));
  return Math.round(clamped / 6) * 6;
}

function makePlanId(): string {
  return `rem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildRemedialPrompt(flagged: FlaggedPose[]): { role: 'system' | 'user'; content: string }[] {
  const flaggedLines = flagged.map((f) => {
    const pose = getPose(f.poseId);
    if (!pose) return `- ${f.poseName} (segment: ${f.segmentLabel || 'hold'})`;
    const strengths = pose.muscles.filter((m) => m.action === 'strengthens').map((m) => m.id).join(', ');
    const stretches = pose.muscles.filter((m) => m.action === 'stretches').map((m) => m.id).join(', ');
    const guard = pose.alignment?.jointGuardrail ?? '';
    return [
      `- ${pose.englishName} [id: ${pose.id}] (flagged during: ${f.segmentLabel || 'hold'})`,
      strengths ? `  strengthens: ${strengths}` : '',
      stretches ? `  stretches: ${stretches}` : '',
      guard ? `  guardrail: ${guard}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  });

  const vaultCatalog = REMEDIAL_VAULT.map(
    (v) =>
      `- ${v.id} | ${v.englishName} (${v.family}) | targets: ${v.targets.join(', ')} | helps: ${v.helpsWith.join(', ')}`,
  ).join('\n');

  const bikramCatalog = ELIGIBLE_BIKRAM.map(
    (p) =>
      `- ${p.id} | ${p.englishName} (Bikram #${p.order}) | muscles: ${p.muscles.slice(0, 4).map((m) => `${m.id}:${m.action}`).join(', ')}`,
  ).join('\n');

  const system = `You are a calm, practical yoga movement coach helping a Bikram 26 & 2 practitioner build a short remedial mini-session to support the specific postures they found difficult during class.

Rules:
- Select 3 to 5 poses ONLY from the allowed catalog IDs provided below. Prefer accessible preparatory poses from the therapeutic vault (remedial:*) when they unlock mobility, strength, or balance for the flagged Bikram poses.
- Never make medical claims or diagnose injuries. Keep explanations grounded in mobility, strength, balance, and breath.
- Keep each "reason" to one calm, concrete sentence (under 110 characters) naming how it supports the flagged posture.
- Keep "summary" to one calm sentence (under 140 characters).
- "holdSeconds" must be an integer between 24 and 72 (multiples of 6 work best).
- Respond ONLY with valid JSON matching this exact shape:
{
  "summary": "string",
  "poses": [
    { "id": "remedial:virasana", "holdSeconds": 48, "reason": "string" }
  ]
}`;

  const user = `Flagged postures from this session:
${flaggedLines.join('\n')}

Allowed therapeutic vault poses (preferred for preparatory work):
${vaultCatalog}

Allowed gentle Bikram poses:
${bikramCatalog}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function validateRemedialResponse(
  raw: unknown,
  flagged: FlaggedPose[],
  source: 'deepseek' | 'fallback' = 'deepseek',
): RemedialPlan | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const record = obj as { summary?: unknown; poses?: unknown };
  if (typeof record.summary !== 'string' || !record.summary.trim()) return null;
  if (!Array.isArray(record.poses)) return null;

  const seen = new Set<string>();
  const items: RemedialPrescriptionItem[] = [];
  for (const entry of record.poses) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as { id?: unknown; holdSeconds?: unknown; reason?: unknown };
    if (typeof e.id !== 'string' || !ALLOWED_IDS.has(e.id) || seen.has(e.id)) continue;
    if (typeof e.reason !== 'string' || !e.reason.trim()) continue;
    seen.add(e.id);
    items.push({
      id: e.id,
      holdSeconds: roundHold(e.holdSeconds),
      reason: e.reason.trim().slice(0, 160),
    });
    if (items.length >= 5) break;
  }

  if (items.length < 2) return null;

  return {
    id: makePlanId(),
    createdAt: Date.now(),
    flagged,
    summary: record.summary.trim().slice(0, 200),
    items,
    source,
  };
}

export function buildFallbackRemedialPlan(flagged: FlaggedPose[]): RemedialPlan {
  const flaggedIds = new Set(flagged.map((f) => f.poseId));
  const muscleWeights = new Map<string, number>();

  for (const f of flagged) {
    const pose = getPose(f.poseId);
    if (!pose) continue;
    for (const m of pose.muscles) {
      const w = m.emphasis === 'primary' ? 2 : 1;
      muscleWeights.set(m.id, (muscleWeights.get(m.id) ?? 0) + w);
    }
  }

  const scored = REMEDIAL_VAULT.map((vp) => {
    let score = 0;
    const matchedPoses: string[] = [];
    for (const fid of flaggedIds) {
      if (vp.helpsWith.includes(fid)) {
        score += 5;
        const p = getPose(fid);
        if (p) matchedPoses.push(p.englishName.replace(/\s+Pose$/i, ''));
      }
    }
    for (const t of vp.targets) {
      score += muscleWeights.get(t) ?? 0;
    }
    return { vp, score, matchedPoses };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const items: RemedialPrescriptionItem[] = scored.map(({ vp, matchedPoses }) => {
    const targetText =
      matchedPoses.length > 0
        ? matchedPoses.slice(0, 2).join(' and ')
        : 'your flagged postures';
    const focus = vp.targets.slice(0, 2).map((t) => t.replace(/-/g, ' ')).join(' and ');
    return {
      id: vp.id,
      holdSeconds: roundHold(vp.defaultHoldSec),
      reason: `Opens and steadies ${focus} to support ${targetText}.`,
    };
  });

  const poseNames = [...new Set(flagged.map((f) => f.poseName.replace(/\s+Pose$/i, '')))].slice(0, 3);
  return {
    id: makePlanId(),
    createdAt: Date.now(),
    flagged,
    summary: `A short preparatory sequence to build ease and support for ${poseNames.join(', ')}.`,
    items,
    source: 'fallback',
  };
}

export function resolveRemedialName(id: string): string {
  return getRemedialVaultPose(id)?.englishName ?? getPose(id)?.englishName ?? id;
}
