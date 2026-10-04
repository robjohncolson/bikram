/** Library practice's public surface. The 26 & 2 engine remains in pacer/. */
export { compilePractice, compilePosture, emptyProgram, MAX_ITEMS, MAX_REPEATS, practiceItem, searchLibrary, validateProgram } from './compiler';
export { PRACTICE_PROFILES } from './profiles';
export { currentSegment, initialPractice, practiceReducer, segmentPose } from './player';
export { loadPracticeDraft, loadPracticeHistory, savePracticeDraft, savePracticeRecord } from './storage';
export { narrate } from './speech';
export type { PracticeProfile } from './profiles';
export type { OccurrenceProgress, PracticeAction, PracticeState } from './player';
export type { PracticeRecord } from './storage';
export type * from './types';
