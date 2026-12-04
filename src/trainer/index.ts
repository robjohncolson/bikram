/**
 * Trainer learning engine — the only import surface for views.
 * Knowledge DAG + Bayesian knowledge tracing + spaced repetition.
 */
export type * from './types';
export { ARCS, arcOf, kcNodes, allCards, cardById } from './graph';
export { BKT_BY_KIND, SPACED_GAP_MS, bktUpdate, leafP, nodeP, meanLeafP, applyEvidence, band, decayedP, decayHalfLifeDays } from './bkt';
export { AGAIN_MINUTES, newCardState, gradeCard, relearnAgain, isDue } from './srs';
export { STORAGE_KEY, emptyStore, loadStore, saveStore, resetStore } from './store';
export {
  JOURNAL_KEY,
  emptyJournal,
  dayKey,
  loadJournal,
  saveJournal,
  touchPracticeDay,
  recordClass,
  amendLastClass,
  lastClass,
  daysSince,
  practiceStreak,
  classesInLast,
  latestPoseNotes,
  dismissPoseNote,
} from './journal';
export type { Journal, ClassRecord, CheckInTag, PoseCheckInNote } from './journal';
export {
  NEW_PER_SESSION,
  QUEUE_CAP,
  DRILL_CAP,
  RELEARN_GAP,
  interleave,
  relearnSlot,
  schedulesOn,
  buildQueue,
  buildDrillQueue,
  dueCount,
  unseenCount,
  recordAnswer,
} from './engine';
export type { QueueEntry } from './engine';
