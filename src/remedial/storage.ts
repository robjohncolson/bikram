import type { RemedialPlan } from './types';

export const REMEDIAL_STORAGE_KEY = 'bikram-remedial-v1';

export function loadRemedialPlan(): RemedialPlan | null {
  try {
    const raw = localStorage.getItem(REMEDIAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RemedialPlan;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveRemedialPlan(plan: RemedialPlan): void {
  try {
    localStorage.setItem(REMEDIAL_STORAGE_KEY, JSON.stringify(plan));
  } catch {
    // storage optional
  }
}

export function clearRemedialPlan(): void {
  try {
    localStorage.removeItem(REMEDIAL_STORAGE_KEY);
  } catch {
    // storage optional
  }
}
