import type { BreathProbeConfidence } from '../sensors/breathProbe';
import type { MicSourceKind } from '../sensors/SensorsContext';

export type Zone2Track = 'prescriptive_zone2';
export type ZoneBand = 'below' | 'in' | 'above';
export type Zone2CueMode = 'chimes' | 'voice' | 'off';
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
  strictInZoneCountdown: boolean;
  breathPaceMax: number;
}

export interface Zone2HrSample {
  tSec: number;
  bpm: number;
}
