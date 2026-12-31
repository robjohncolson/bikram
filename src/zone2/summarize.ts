import type { BreathProbeConfidence } from '../sensors/breathProbe';

export function dominantConfidence(
  counts: Record<BreathProbeConfidence, number>,
): BreathProbeConfidence | null {
  const entries = (Object.entries(counts) as Array<[BreathProbeConfidence, number]>).filter(
    ([, n]) => n > 0,
  );
  if (entries.length === 0) return null;
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

export function breathsPerMin(breathCount: number, durationSec: number): number | null {
  if (durationSec <= 0 || breathCount < 0) return null;
  return (breathCount / durationSec) * 60;
}

export function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mm = Math.floor(safe / 60);
  const ss = safe % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatPct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}
