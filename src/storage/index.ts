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
  deleteCardHit,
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
  ReflectStyle,
  PlainTakeaway,
  ReflectSessionSummary,
  ReflectRequestPayload,
  ReflectResponseBody,
} from './reflect';

export {
  plainSessionTakeaway,
  summarizeHitForReflect,
  buildReflectPayload,
  requestSessionReflection,
} from './reflect';

export type { LlmExportOptions } from './llmExport';
export { buildLlmContextMarkdown } from './llmExport';
