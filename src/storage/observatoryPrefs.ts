export type AgeDecade = 'off' | '20s' | '30s' | '40s' | '50s' | '60s+';

export const AGE_DECADE_OPTIONS: readonly { value: AgeDecade; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: '20s', label: '20s' },
  { value: '30s', label: '30s' },
  { value: '40s', label: '40s' },
  { value: '50s', label: '50s' },
  { value: '60s+', label: '60s+' },
];

const STORAGE_KEY = 'bikram-observatory-prefs-v1';

const VALID_DECADES = new Set<AgeDecade>(['off', '20s', '30s', '40s', '50s', '60s+']);

export function loadAgeDecade(): AgeDecade {
  try {
    if (typeof localStorage === 'undefined') return 'off';
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return 'off';
    const parsed = JSON.parse(raw) as { ageDecade?: unknown };
    return typeof parsed.ageDecade === 'string' && VALID_DECADES.has(parsed.ageDecade as AgeDecade)
      ? (parsed.ageDecade as AgeDecade)
      : 'off';
  } catch {
    return 'off';
  }
}

export function saveAgeDecade(ageDecade: AgeDecade): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ageDecade }));
  } catch {
    // storage optional
  }
}
