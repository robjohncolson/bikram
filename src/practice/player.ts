import type { PracticePlan, PracticeSegment } from './types';

export interface OccurrenceProgress {
  id: string;
  postureId: string;
  seconds: number;
  completed: boolean;
  skipped: boolean;
}
export interface PracticeState {
  phase: 'ready' | 'running' | 'paused' | 'done';
  occurrence: number;
  segment: number;
  elapsed: number;
  progress: OccurrenceProgress[];
  interrupted: boolean;
}
export type PracticeAction =
  | { type: 'begin' | 'pause' | 'resume' | 'next' | 'back' | 'skip' | 'end' | 'interrupt' }
  | { type: 'tick'; seconds: number; automatic: boolean; speaking: boolean };

export function initialPractice(plan: PracticePlan): PracticeState {
  return { phase: 'ready', occurrence: 0, segment: 0, elapsed: 0, interrupted: false,
    progress: plan.occurrences.map((o) => ({ id: o.id, postureId: o.postureId, seconds: 0, completed: false, skipped: false })) };
}

export function currentSegment(plan: PracticePlan, state: PracticeState): PracticeSegment {
  return plan.occurrences[state.occurrence].segments[state.segment];
}

function nextOccurrence(plan: PracticePlan, state: PracticeState, skipped: boolean): PracticeState {
  const progress = state.progress.map((p, i) => i === state.occurrence ? { ...p, completed: !skipped, skipped } : p);
  const final = state.occurrence === plan.occurrences.length - 1;
  return { ...state, progress, phase: final ? 'done' : 'ready', occurrence: final ? state.occurrence : state.occurrence + 1, segment: final ? state.segment : 0, elapsed: 0 };
}

function nextSegment(plan: PracticePlan, state: PracticeState): PracticeState {
  if (state.segment + 1 === plan.occurrences[state.occurrence].segments.length) return nextOccurrence(plan, state, false);
  return { ...state, segment: state.segment + 1, elapsed: 0 };
}

/** Pure session clock. Large stalls pause; no hidden-tab time is invented as
 * practice and no backlog of instructions can fire in a catch-up burst. */
export function practiceReducer(plan: PracticePlan, state: PracticeState, action: PracticeAction): PracticeState {
  if (state.phase === 'done') return state;
  switch (action.type) {
    case 'begin': return state.phase === 'ready' ? { ...state, phase: 'running', interrupted: false } : state;
    case 'resume': return state.phase === 'paused' ? { ...state, phase: 'running', interrupted: false } : state;
    case 'pause': return state.phase === 'running' ? { ...state, phase: 'paused' } : state;
    case 'interrupt': return state.phase === 'running' ? { ...state, phase: 'paused', interrupted: true } : state;
    case 'end': return { ...state, phase: 'done' };
    case 'skip': return nextOccurrence(plan, state, true);
    case 'next': return state.phase === 'running' || state.phase === 'paused' ? nextSegment(plan, state) : state;
    case 'back': return state.segment > 0 && state.phase !== 'ready' ? { ...state, segment: state.segment - 1, elapsed: 0 } : state;
    case 'tick': {
      if (state.phase !== 'running' || !Number.isFinite(action.seconds) || action.seconds <= 0) return state;
      if (action.seconds > 2) return { ...state, phase: 'paused', interrupted: true };
      const seg = currentSegment(plan, state);
      // Checkpoints await a gesture and never accumulate active practice time.
      if (seg.kind === 'checkpoint') return state;
      const next = { ...state, elapsed: state.elapsed + action.seconds,
        progress: state.progress.map((p, i) => i === state.occurrence ? { ...p, seconds: p.seconds + action.seconds } : p) };
      if (action.automatic && !seg.manual && !action.speaking && next.elapsed >= seg.seconds) return nextSegment(plan, next);
      return next;
    }
  }
}

/** Walk every authored stage, never a shortcut through a crossing. */
export function segmentPose(seg: PracticeSegment, elapsed: number) {
  if (!seg.path.length) return { from: 0, to: 0, t: 1 };
  const hops = seg.path.length - 1;
  if (!hops) return { from: seg.path[0], to: seg.path[0], t: 1 };
  const travel = Math.min(1, Math.max(0, elapsed / seg.seconds)) * hops;
  const i = Math.min(hops - 1, Math.floor(travel));
  const t = travel - i;
  return { from: seg.path[i], to: seg.path[i + 1], t: t * t * (3 - 2 * t) };
}
