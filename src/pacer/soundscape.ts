export const SOUNDSCAPE_IDS = [
  'hypnotic-choir',
  'hypnotic-chops',
  'hypnotic-hum',
  'hypnotic-hybrid',
  'lush-floating',
] as const;

export type SoundscapeId = (typeof SOUNDSCAPE_IDS)[number];

export const AUTO_ROTATE_ORDER = [
  'hypnotic-choir',
  'hypnotic-chops',
  'hypnotic-hum',
  'hypnotic-hybrid',
] as const;

export type SoundscapePref = 'auto' | SoundscapeId;

export const SOUNDSCAPE_LABELS: Record<SoundscapeId, string> = {
  'hypnotic-choir': 'Drive · Formant Choir',
  'hypnotic-chops': 'Drive · Vocal Chops',
  'hypnotic-hum': 'Drive · Hum Halo',
  'hypnotic-hybrid': 'Drive · Choir + Chops + Hum',
  'lush-floating': 'Drift · Lush Floating',
};

export function isSoundscapeId(value: unknown): value is SoundscapeId {
  return typeof value === 'string' && (SOUNDSCAPE_IDS as readonly string[]).includes(value);
}

export function isSoundscapePref(value: unknown): value is SoundscapePref {
  return value === 'auto' || isSoundscapeId(value);
}

export function soundscapeLabel(id: SoundscapeId): string {
  return SOUNDSCAPE_LABELS[id];
}

export function nextAutoSoundscape(previous: SoundscapeId | null): SoundscapeId {
  if (!previous) return AUTO_ROTATE_ORDER[0];
  const idx = AUTO_ROTATE_ORDER.indexOf(previous as (typeof AUTO_ROTATE_ORDER)[number]);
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

export function soundscapeUsesChoir(id: SoundscapeId): boolean {
  return id === 'hypnotic-choir' || id === 'hypnotic-hybrid' || id === 'lush-floating';
}

export function soundscapeUsesChops(id: SoundscapeId): boolean {
  return id === 'hypnotic-chops' || id === 'hypnotic-hybrid';
}

export function soundscapeUsesHum(id: SoundscapeId): boolean {
  return id === 'hypnotic-hum' || id === 'hypnotic-hybrid';
}

export function soundscapeIsFloating(id: SoundscapeId): boolean {
  return id === 'lush-floating';
}
