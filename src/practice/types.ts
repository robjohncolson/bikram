import type { RigData } from '../data';

export interface PracticeItem {
  id: string;
  postureId: string;
  /** Applies equally to every main hold, including the other side/crossing. */
  holdSeconds?: number;
  repeats: number;
}
export interface PracticeProgram {
  version: 1;
  name: string;
  items: PracticeItem[];
  restSeconds: number;
}
export interface PracticeSegment {
  id: string;
  kind: 'move' | 'hold' | 'checkpoint' | 'rest';
  label: string;
  text: string;
  seconds: number;
  manual?: boolean;
  sheet?: RigData;
  /** Every intervening authored stage stays on the movement path. */
  path: number[];
}
export interface PracticeOccurrence {
  id: string;
  postureId: string;
  name: string;
  round: number;
  segments: PracticeSegment[];
}
export interface PracticePlan {
  program: PracticeProgram;
  occurrences: PracticeOccurrence[];
  estimatedSeconds: number;
  figureFailures: string[];
}
