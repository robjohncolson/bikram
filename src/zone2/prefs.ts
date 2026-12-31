import {
  ZONE2_DEFAULT_DURATION_MIN,
  ZONE2_DEFAULT_PCT,
  ZONE2_DEFAULT_WEEKLY,
  clampWeeklyTarget,
} from './prescription';
import type {
  Zone2AudioMode,
  Zone2BreathCount,
  Zone2BreathCueStyle,
  Zone2BreathPaceMode,
  Zone2CueMode,
  Zone2DurationMin,
  Zone2Estimator,
  Zone2PaceUnit,
  Zone2Prefs,
} from './types';

export const ZONE2_PREFS_KEY = 'bikram-zone2-prefs-v1';

const DURATIONS: readonly Zone2DurationMin[] = [30, 35, 40, 45];

export const DEFAULT_ZONE2_PREFS: Zone2Prefs = {
  weeklyTarget: ZONE2_DEFAULT_WEEKLY,
  targetDurationMin: ZONE2_DEFAULT_DURATION_MIN,
  pctInZoneThreshold: ZONE2_DEFAULT_PCT,
  z2LowBpm: null,
  z2HighBpm: null,
  age: null,
  restingHr: null,
  maxHr: null,
  estimator: 'karvonen',
  cueMode: 'chimes',
  audioMode: 'synth-cues',
  breathCueStyle: 'chimes',
  breathPaceMode: 'fixed',
  breathCount: 4,
  synthVolume: 0.55,
  hrOnlyFallback: true,
  turnaroundRatio: 0.5,
  gpsPreferred: true,
  paceUnit: 'mi',
  strictInZoneCountdown: false,
  breathPaceMax: 20,
};

function asDuration(value: unknown): Zone2DurationMin {
  return DURATIONS.includes(value as Zone2DurationMin)
    ? (value as Zone2DurationMin)
    : ZONE2_DEFAULT_DURATION_MIN;
}

function asCueMode(value: unknown): Zone2CueMode {
  return value === 'voice' || value === 'off' || value === 'chimes' ? value : 'chimes';
}

function asAudioMode(value: unknown, cueMode: Zone2CueMode): Zone2AudioMode {
  if (value === 'synth-cues' || value === 'cues' || value === 'silent') return value;
  return cueMode === 'off' ? 'silent' : 'synth-cues';
}

function asBreathCueStyle(value: unknown): Zone2BreathCueStyle {
  return value === 'swell' || value === 'off' || value === 'chimes' ? value : 'chimes';
}

function asBreathPaceMode(value: unknown): Zone2BreathPaceMode {
  return value === 'heart' ? 'heart' : 'fixed';
}

function asBreathCount(value: unknown): Zone2BreathCount {
  return value === 6 || value === 8 ? value : 4;
}

function asPaceUnit(value: unknown): Zone2PaceUnit {
  return value === 'km' ? 'km' : 'mi';
}

function asEstimator(value: unknown): Zone2Estimator {
  return value === 'hrmax' ? 'hrmax' : 'karvonen';
}

function asOptionalInt(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

/**
 * Parses an in-progress numeric text draft without wiping partial multi-digit
 * keystrokes (e.g. typing "1" on the way to "125" for a [40, 220] field).
 */
export function parseDraftNumber(
  raw: string,
  min: number,
  max: number,
  opts: { allowEmpty?: boolean; clamp?: boolean } = {},
): { valid: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return opts.allowEmpty
      ? { valid: true, value: null }
      : { valid: false, value: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null };
  }
  const rounded = Math.round(num);
  if (rounded >= min && rounded <= max) {
    return { valid: true, value: rounded };
  }
  if (opts.clamp) {
    return { valid: true, value: Math.min(max, Math.max(min, rounded)) };
  }
  return { valid: false, value: null };
}

export function normalizeZone2Prefs(raw: Partial<Zone2Prefs> | null | undefined): Zone2Prefs {
  const src = raw ?? {};
  const low = asOptionalInt(src.z2LowBpm, 40, 220);
  const high = asOptionalInt(src.z2HighBpm, 40, 220);
  const threshold =
    typeof src.pctInZoneThreshold === 'number' && Number.isFinite(src.pctInZoneThreshold)
      ? Math.min(1, Math.max(0.5, src.pctInZoneThreshold))
      : ZONE2_DEFAULT_PCT;
  const breathPaceMax =
    typeof src.breathPaceMax === 'number' && Number.isFinite(src.breathPaceMax)
      ? Math.min(40, Math.max(6, Math.round(src.breathPaceMax)))
      : 20;
  const cueMode = asCueMode(src.cueMode);
  const synthVolume =
    typeof src.synthVolume === 'number' && Number.isFinite(src.synthVolume)
      ? Math.min(1, Math.max(0, src.synthVolume))
      : 0.55;
  const turnaroundRatio =
    typeof src.turnaroundRatio === 'number' && Number.isFinite(src.turnaroundRatio)
      ? Math.min(0.5, Math.max(0.48, src.turnaroundRatio))
      : 0.5;
  return {
    weeklyTarget: clampWeeklyTarget(
      typeof src.weeklyTarget === 'number' ? src.weeklyTarget : ZONE2_DEFAULT_WEEKLY,
    ),
    targetDurationMin: asDuration(src.targetDurationMin),
    pctInZoneThreshold: threshold,
    z2LowBpm: low !== null && high !== null && low < high ? low : low,
    z2HighBpm: low !== null && high !== null && low < high ? high : high,
    age: asOptionalInt(src.age, 10, 100),
    restingHr: asOptionalInt(src.restingHr, 30, 120),
    maxHr: asOptionalInt(src.maxHr, 100, 230),
    estimator: asEstimator(src.estimator),
    cueMode,
    audioMode: asAudioMode(src.audioMode, cueMode),
    breathCueStyle: asBreathCueStyle(src.breathCueStyle),
    breathPaceMode: asBreathPaceMode(src.breathPaceMode),
    breathCount: asBreathCount(src.breathCount),
    synthVolume,
    hrOnlyFallback: src.hrOnlyFallback !== false,
    turnaroundRatio,
    gpsPreferred: src.gpsPreferred !== false,
    paceUnit: asPaceUnit(src.paceUnit),
    strictInZoneCountdown: src.strictInZoneCountdown === true,
    breathPaceMax,
  };
}

export function zoneBoundsReady(prefs: Zone2Prefs): boolean {
  return (
    prefs.z2LowBpm !== null &&
    prefs.z2HighBpm !== null &&
    prefs.z2LowBpm < prefs.z2HighBpm
  );
}

export function loadZone2Prefs(): Zone2Prefs {
  try {
    const raw = localStorage.getItem(ZONE2_PREFS_KEY);
    if (!raw) return { ...DEFAULT_ZONE2_PREFS };
    return normalizeZone2Prefs(JSON.parse(raw) as Partial<Zone2Prefs>);
  } catch {
    return { ...DEFAULT_ZONE2_PREFS };
  }
}

export function saveZone2Prefs(prefs: Zone2Prefs): Zone2Prefs {
  const next = normalizeZone2Prefs(prefs);
  try {
    localStorage.setItem(ZONE2_PREFS_KEY, JSON.stringify(next));
  } catch {
    // storage optional
  }
  return next;
}
