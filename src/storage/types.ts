export type CoverageWindow = 'today' | '7d';
export type RecencyTier = 'today' | 'recent' | 'fading' | 'untouched';
export type ConfidenceLevel = 'clear' | 'faint' | 'noisy';
export type ContactQuality = 'good' | 'intermittent' | 'poor';
export type CardHitMode = 'card' | 'ladder' | 'class';

export interface SegmentSnapshot {
  index: number;
  label: string;
  kind: string;
  startSec: number;
  endSec: number;
  recommendedBreaths: number;
  breathSec: number;
  isPulse: boolean;
  inhaleSec?: number;
  holdSec?: number;
  exhaleSec?: number;
  variablePace?: boolean;
}

export interface HeartRateSample {
  tSec: number;
  bpm: number;
  contact?: boolean;
  rrMs?: number[];
}

export interface HeartRateSummary {
  startBpm: number;
  peakBpm: number;
  minBpm: number;
  endBpm: number;
  recoveryDropBpm?: number;
  recoveryRateBpmPerMin?: number;
  settlingDeltaBpm?: number;
  rmssdMs?: number;
  rmssdEarlyMs?: number;
  rmssdLateMs?: number;
  rsaAmplitudeBpm?: number;
  coherence?: number;
  sampleCount: number;
  hasRrIntervals: boolean;
  contactQuality: ContactQuality;
}

export interface BreathEvent {
  tSec: number;
  segmentIndex: number;
  kind: 'cycle' | 'pulse';
  phase?: 'inhale' | 'exhale' | 'pulse';
  durationSec?: number;
  centroidHz?: number;
  confidence: ConfidenceLevel;
  snrDb?: number;
}

export interface BreathSummary {
  heardCount: number;
  recommendedCount: number;
  confidence: ConfidenceLevel;
  micSource: 'earbud' | 'built-in' | 'default' | 'unknown';
  cueGated: boolean;
  breathsPerMin?: number;
  longestGapSec?: number;
  holdGapCount?: number;
  leftNostrilSnrDb?: number;
  rightNostrilSnrDb?: number;
  nostrilBalance?: 'balanced' | 'left-open' | 'right-open';
}

export interface CardHit {
  id: string;
  runId: string;
  dateKey: string;
  startedAt: number;
  completedAt: number;
  durationSec: number;
  /** True or omitted when the full pose finished; false when checked out partway. */
  completed?: boolean;
  plannedDurationSec?: number;
  poseId: string;
  poseOrder: number;
  sets: 1 | 2;
  pace: 6 | 4;
  mode: CardHitMode;
  segments: SegmentSnapshot[];
  hrSamples?: HeartRateSample[];
  hrSummary?: HeartRateSummary;
  breathEvents?: BreathEvent[];
  breathSummary?: BreathSummary;
  reflection?: string;
  reflectionAt?: number;
  /** Seated Card 0 is the default. Walking Ujjayi is kept out of seated baselines. */
  activity?: 'seated' | 'walking';
  walkDistanceM?: number;
  walkTurnaround?: boolean;
  walkReturned?: boolean;
  walkTargetMin?: number;
  /** Descriptive Ujjayi audio tags. Not a score. */
  soundscapeId?: string;
  peakStage?: 1 | 2 | 3 | 4;
}

export interface DeckStats {
  todayKey: string;
  todayCountByPoseId: Record<string, number>;
  weekCountByPoseId: Record<string, number>;
  lastHitByPoseId: Record<string, CardHit>;
  daysSinceByPoseId: Record<string, number>;
  recencyByPoseId: Record<string, RecencyTier>;
  todayTotalHits: number;
  todayUniqueCards: number;
  weekTotalHits: number;
  weekUniqueCards: number;
  frontierOrder: number;
}

export interface ExportEnvelope {
  version: 1;
  exportedAt: string;
  hits: CardHit[];
}
