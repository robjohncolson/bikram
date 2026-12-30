export type {
  CoverageWindow,
  RecencyTier,
  ConfidenceLevel,
  ContactQuality,
  CardHitMode,
  SegmentSnapshot,
  HeartRateSample,
  HeartRateSummary,
  BreathEvent,
  BreathSummary,
  CardHit,
  DeckStats,
  ExportEnvelope,
} from './types';

export {
  localDateKey,
  recordCardHit,
  getAllCardHits,
  getHitsByDateKey,
  getHitsByPoseId,
  clearAllCardHits,
  exportCardHitsJson,
  importCardHitsJson,
} from './practiceDb';

export {
  dateKeysForWindow,
  summarizeDeck,
  pickWildcardOrder,
  buildSegmentSnapshots,
  clipSegmentsToDuration,
} from './deckStats';

export type {
  ReflectSessionSummary,
  ReflectRequestPayload,
  ReflectResponseBody,
} from './reflect';

export {
  summarizeHitForReflect,
  buildReflectPayload,
  requestSessionReflection,
} from './reflect';

export type { AgeDecade } from './observatoryPrefs';
export {
  AGE_DECADE_OPTIONS,
  loadAgeDecade,
  saveAgeDecade,
} from './observatoryPrefs';
