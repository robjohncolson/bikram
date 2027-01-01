export const SOUNDSCAPE_IDS = ['lush-chops', 'lush-hum', 'lush-both'] as const;

export type SoundscapeId = (typeof SOUNDSCAPE_IDS)[number];

export const AUTO_ROTATE_ORDER = SOUNDSCAPE_IDS;

export type SoundscapePref = 'auto' | SoundscapeId;

export const SOUNDSCAPE_LABELS: Record<SoundscapeId, string> = {
  'lush-chops': 'Lush · Low Chops',
  'lush-hum': 'Lush · Baritone Hum',
  'lush-both': 'Lush · Low Chops + Hum',
};

const LEGACY_SOUNDSCAPE_MAP: Record<string, SoundscapeId> = {
  'hypnotic-choir': 'lush-chops',
  'hypnotic-chops': 'lush-chops',
  'hypnotic-hum': 'lush-hum',
  'hypnotic-hybrid': 'lush-both',
  'lush-floating': 'lush-chops',
};

export function isSoundscapeId(value: unknown): value is SoundscapeId {
  return typeof value === 'string' && (SOUNDSCAPE_IDS as readonly string[]).includes(value);
}

export function migrateSoundscapeId(value: unknown): SoundscapeId | null {
  if (isSoundscapeId(value)) return value;
  if (typeof value === 'string' && value in LEGACY_SOUNDSCAPE_MAP) {
    return LEGACY_SOUNDSCAPE_MAP[value];
  }
  return null;
}

export function migrateSoundscapePref(value: unknown): SoundscapePref {
  if (value === 'auto') return 'auto';
  return migrateSoundscapeId(value) ?? 'auto';
}

export function isSoundscapePref(value: unknown): value is SoundscapePref {
  return value === 'auto' || isSoundscapeId(value);
}

export function soundscapeLabel(id: SoundscapeId): string {
  return SOUNDSCAPE_LABELS[id];
}

export function nextAutoSoundscape(previous: SoundscapeId | null): SoundscapeId {
  if (!previous) return AUTO_ROTATE_ORDER[0];
  const idx = AUTO_ROTATE_ORDER.indexOf(previous);
  if (idx < 0) return AUTO_ROTATE_ORDER[0];
  return AUTO_ROTATE_ORDER[(idx + 1) % AUTO_ROTATE_ORDER.length];
}

export function nextSwapSoundscape(current: SoundscapeId): SoundscapeId {
  const idx = SOUNDSCAPE_IDS.indexOf(current);
  const safe = idx < 0 ? 0 : idx;
  return SOUNDSCAPE_IDS[(safe + 1) % SOUNDSCAPE_IDS.length];
}

export function resolveSessionSoundscape(
  pref: SoundscapePref,
  previousAuto: SoundscapeId | null,
): { id: SoundscapeId; nextAuto: SoundscapeId } {
  if (pref === 'auto') {
    const id = nextAutoSoundscape(previousAuto);
    return { id, nextAuto: id };
  }
  return { id: pref, nextAuto: previousAuto ?? AUTO_ROTATE_ORDER[0] };
}

export function soundscapeUsesChops(id: SoundscapeId): boolean {
  return id === 'lush-chops' || id === 'lush-both';
}

export function soundscapeUsesHum(id: SoundscapeId): boolean {
  return id === 'lush-hum' || id === 'lush-both';
}
