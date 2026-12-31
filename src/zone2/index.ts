export type {
  Zone2Track,
  ZoneBand,
  Zone2CueMode,
  Zone2AudioMode,
  Zone2BreathCueStyle,
  Zone2BreathPaceMode,
  Zone2BreathCount,
  Zone2PaceUnit,
  Zone2LockKind,
  Zone2Estimator,
  Zone2ContactQuality,
  Zone2DurationMin,
  Zone2Session,
  Zone2RoutePoint,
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
  parseDraftNumber,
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
export {
  playZone2Cue,
  playZone2BreathCue,
  playZone2TurnaroundCue,
  playZone2OffPathCue,
  zone2BreathPhaseSec,
  ZONE2_BREATH_GATE_MS,
  ZONE2_BREATH_CHIME_GATE_MS,
  ZONE2_VOICE_GATE_MS,
  ZONE2_TURNAROUND_GATE_MS,
} from './cues';

export {
  ZONE2_BREATH_MIN,
  ZONE2_HR_ONLY_STAR_MS,
  breathRhythmSteady,
  recentBreathRate,
  evaluateLockIn,
  createStarEarner,
} from './lockIn';
export type { LockInInput, LockInState, StarEarner, StarEarnSnapshot } from './lockIn';

export {
  beatMsFromBpm,
  clampSynthBpm,
  smoothBpm,
  activeStarSlots,
  notesForBeat,
  synthMixFor,
} from './starSynthMath';
export { createStarSynth } from './starSynth';
export type { StarSynthHandle } from './starSynth';

export {
  GPS_MAX_ACCURACY_M,
  GPS_MIN_DISPLACEMENT_M,
  GPS_OFF_PATH_M,
  GPS_RETURN_NEAR_M,
  GPS_OFF_PATH_COOLDOWN_MS,
  haversineMeters,
  bearingDeg,
  acceptGpsFix,
  cumulativeDistanceMeters,
  paceMinutes,
  formatPace,
  shouldFireTurnaround,
  nearestTrackIndex,
  distanceToTrackMeters,
  returnDistanceMeters,
  nextReturnWaypoint,
  downsampleRoute,
  mapsDirUrl,
} from './gps';
export type { GpsFix } from './gps';

export { googleMapsApiKey, loadGoogleMaps } from './maps';
