import type { BreathProbeConfidence } from '../sensors/breathProbe';
import type { MicSourceKind } from '../sensors/SensorsContext';

export type Zone2Track = 'prescriptive_zone2';
export type ZoneBand = 'below' | 'in' | 'above';
export type Zone2CueMode = 'chimes' | 'voice' | 'off';
export type Zone2AudioMode = 'synth-cues' | 'cues' | 'silent';
export type Zone2BreathCueStyle = 'chimes' | 'swell' | 'off';
export type Zone2BreathPaceMode = 'fixed' | 'heart';
export type Zone2BreathCount = 4 | 6 | 8;
export type Zone2PaceUnit = 'mi' | 'km';
export type Zone2LockKind = 'none' | 'hr' | 'hr-breath';
export type Zone2Estimator = 'karvonen' | 'hrmax';
export type Zone2ContactQuality = 'good' | 'degraded' | 'unknown';
export type Zone2DurationMin = 30 | 35 | 40 | 45;

export interface Zone2Session {
  sessionId: string;
  track: Zone2Track;
  startedAt: number;
  endedAt: number;
  dateKey: string;
  durationSec: number;
  targetDurationSec: number;
  prescribedBoxIndex: number | null;
  weekKey: string;
  z2LowBpm: number;
  z2HighBpm: number;
  startBpm: number | null;
  avgBpm: number | null;
  minBpm: number | null;
  peakBpm: number | null;
  endBpm: number | null;
  timeBelowZoneSec: number;
  timeInZoneSec: number;
  timeAboveZoneSec: number;
  timeDropoutSec: number;
  pctInZone: number;
  firstHalfAvgBpm: number | null;
  secondHalfAvgBpm: number | null;
  hrDriftBpm: number | null;
  hrAtStopBpm: number | null;
  hrAfter60sBpm: number | null;
  hrr60DropBpm: number | null;
  avgBreathsPerMin: number | null;
  breathConfidence: BreathProbeConfidence | null;
  micSource: MicSourceKind | null;
  contactQuality: Zone2ContactQuality;
  rrAvailable: boolean;
  completedPrescription: boolean;
  manual: boolean;
  /** Fraction of elapsed time with HR + steady breath lock. Null on older sessions. */
  pctBreathLocked?: number | null;
  /** Fraction of elapsed time locked on heart rate only, when the mic was faint or off. */
  pctHrOnlyLocked?: number | null;
  /** Descriptive Star Synth notes earned this session. Not a score. */
  starsEarned?: number;
  gpsEnabled?: boolean;
  distanceMeters?: number | null;
  turnaroundAtSec?: number | null;
  returnedNearStart?: boolean;
  /** Downsampled local route. Never written into the Markdown export. */
  routePoints?: Zone2RoutePoint[];
}

export interface Zone2RoutePoint {
  lat: number;
  lng: number;
  ts: number;
  hr: number | null;
  inZone: boolean;
}

export interface Zone2Prefs {
  weeklyTarget: number;
  targetDurationMin: Zone2DurationMin;
  pctInZoneThreshold: number;
  z2LowBpm: number | null;
  z2HighBpm: number | null;
  age: number | null;
  restingHr: number | null;
  maxHr: number | null;
  estimator: Zone2Estimator;
  cueMode: Zone2CueMode;
  audioMode: Zone2AudioMode;
  breathCueStyle: Zone2BreathCueStyle;
  breathPaceMode: Zone2BreathPaceMode;
  breathCount: Zone2BreathCount;
  synthVolume: number;
  hrOnlyFallback: boolean;
  turnaroundRatio: number;
  gpsPreferred: boolean;
  paceUnit: Zone2PaceUnit;
  strictInZoneCountdown: boolean;
  breathPaceMax: number;
}

export interface Zone2HrSample {
  tSec: number;
  bpm: number;
}
