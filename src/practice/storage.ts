import { emptyProgram, validateProgram } from './compiler';
import type { PracticeProgram } from './types';
import type { OccurrenceProgress } from './player';

export const PRACTICE_DRAFT_KEY = 'yoga-library-practice-v1';
export const PRACTICE_HISTORY_KEY = 'yoga-library-history-v1';
export interface PracticeRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  status: 'finished' | 'ended' | 'interrupted';
  program: PracticeProgram;
  progress: OccurrenceProgress[];
}
interface PracticeHistory { version: 1; records: PracticeRecord[] }

function read(key: string): unknown {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}

function writable(key: string): boolean {
  try {
    const value = read(key);
    return !value || typeof value !== 'object' || !('version' in value) || value.version === 1;
  } catch { return true; }
}

export function loadPracticeDraft(): { program: PracticeProgram; error?: string } {
  try {
    const raw = read(PRACTICE_DRAFT_KEY);
    return { program: raw ? validateProgram(raw, true) : emptyProgram() };
  } catch (e) { return { program: emptyProgram(), error: e instanceof Error ? e.message : 'The saved practice could not be read.' }; }
}

export function savePracticeDraft(program: PracticeProgram): boolean {
  try {
    if (!writable(PRACTICE_DRAFT_KEY)) return false;
    localStorage.setItem(PRACTICE_DRAFT_KEY, JSON.stringify(validateProgram(program, true)));
    return true;
  } catch { return false; }
}

export function loadPracticeHistory(): PracticeRecord[] {
  try {
    const value = read(PRACTICE_HISTORY_KEY) as PracticeHistory | undefined;
    if (!value || value.version !== 1 || !Array.isArray(value.records)) return [];
    return value.records.filter((r) => {
      try {
        validateProgram(r.program);
        return typeof r.id === 'string' && Number.isFinite(r.startedAt) && Number.isFinite(r.endedAt)
          && ['finished', 'ended', 'interrupted'].includes(r.status) && Array.isArray(r.progress)
          && r.progress.every((p) => p && typeof p.id === 'string' && typeof p.postureId === 'string'
            && Number.isFinite(p.seconds) && p.seconds >= 0 && typeof p.completed === 'boolean' && typeof p.skipped === 'boolean');
      } catch { return false; }
    }).slice(-200);
  } catch { return []; }
}

/** Upsert by session ID so visibility, departure, and completion cannot
 * double-count a session. Legacy numbered class records stay untouched. */
export function savePracticeRecord(record: PracticeRecord): boolean {
  try {
    if (!writable(PRACTICE_HISTORY_KEY)) return false;
    const records = [...loadPracticeHistory().filter((r) => r.id !== record.id), record].slice(-200);
    localStorage.setItem(PRACTICE_HISTORY_KEY, JSON.stringify({ version: 1, records }));
    return true;
  } catch { return false; }
}
