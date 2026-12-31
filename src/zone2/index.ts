export type {
  Zone2Track,
  ZoneBand,
  Zone2CueMode,
  Zone2Estimator,
  Zone2ContactQuality,
  Zone2DurationMin,
  Zone2Session,
  Zone2Prefs,
  Zone2HrSample,
} from './types';

export {
  estimateMaxHrFromAge,
  resolveMaxHr,
  karvonenZoneBounds,
  hrMaxZoneBounds,
  suggestZoneBounds,
} from './estimate';

export {
  ZONE2_HYSTERESIS_BPM,
  ZONE2_PERSIST_MS,
  ZONE2_CUE_COOLDOWN_MS,
  ZONE2_DROPOUT_MS,
  classifyZone,
  pctInZone,
  createZone2Engine,
} from './zone';
export type { ZoneCueKind, Zone2EngineOptions, Zone2LiveSnapshot, Zone2EngineTotals, Zone2Engine } from './zone';

export {
  ZONE2_WEEKLY_MIN,
  ZONE2_WEEKLY_MAX,
  ZONE2_DEFAULT_WEEKLY,
  ZONE2_DEFAULT_DURATION_MIN,
  ZONE2_DEFAULT_PCT,
  clampWeeklyTarget,
  weekKeyFor,
  sensorSessionQualifies,
  completedPrescriptionFor,
  buildWeekBoxes,
  weekIsComplete,
  nextOpenBoxIndex,
  manualSessionId,
} from './prescription';
export type { PrescriptionBox } from './prescription';

export {
  ZONE2_PREFS_KEY,
  DEFAULT_ZONE2_PREFS,
  normalizeZone2Prefs,
  zoneBoundsReady,
  loadZone2Prefs,
  saveZone2Prefs,
} from './prefs';

export {
  upsertZone2Session,
  getAllZone2Sessions,
  deleteZone2Session,
  clearAllZone2Sessions,
  isZone2Session,
} from './store';

export { dominantConfidence, breathsPerMin, formatMmSs, formatPct } from './summarize';
export { playZone2Cue, ZONE2_BREATH_GATE_MS, ZONE2_VOICE_GATE_MS } from './cues';
