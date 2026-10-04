import { loadRigData } from '../data';
import type { RigData } from '../data';
import { getLibraryAsana, libraryAsanas, libraryRigId } from '../data/library';
import type { LibraryEntry } from '../data/library';
import { PRACTICE_PROFILES } from './profiles';
import type { PracticeItem, PracticeOccurrence, PracticePlan, PracticeProgram, PracticeSegment } from './types';

export const MAX_ITEMS = 56;
export const MAX_REPEATS = 3;

export function practiceItem(postureId: string, id: string = crypto.randomUUID()): PracticeItem {
  if (!getLibraryAsana(postureId) || !PRACTICE_PROFILES[postureId]) throw new Error('Unknown library posture.');
  return { id, postureId, repeats: PRACTICE_PROFILES[postureId].repeats ?? 1 };
}

export function emptyProgram(): PracticeProgram {
  return { version: 1, name: 'My library practice', items: [], restSeconds: 60 };
}

/** Imported and persisted input is validated, never silently shortened. */
export function validateProgram(raw: unknown, allowEmpty = false): PracticeProgram {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid practice.');
  const p = raw as PracticeProgram;
  if (p.version !== 1) throw new Error('This practice uses an unsupported version.');
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) throw new Error('Give the practice a name of up to 80 characters.');
  if (!Array.isArray(p.items) || p.items.length > MAX_ITEMS || (!allowEmpty && !p.items.length)) throw new Error(`Choose between 1 and ${MAX_ITEMS} postures.`);
  if (!Number.isInteger(p.restSeconds) || p.restSeconds < 0 || p.restSeconds > 600) throw new Error('Closing rest must be between 0 and 600 seconds.');
  const ids = new Set<string>();
  const items = p.items.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || item.id.length > 100 || ids.has(item.id)) throw new Error('Each practice item needs a unique ID.');
    ids.add(item.id);
    if (!getLibraryAsana(item.postureId) || !Object.hasOwn(PRACTICE_PROFILES, item.postureId)) throw new Error(`Unknown library posture: ${String(item.postureId)}`);
    if (!Number.isInteger(item.repeats) || item.repeats < 1 || item.repeats > MAX_REPEATS) throw new Error('Choose one to three rounds.');
    if (item.holdSeconds !== undefined && (!Number.isInteger(item.holdSeconds) || item.holdSeconds < 5 || item.holdSeconds > 900)) throw new Error('Holds must be between 5 and 900 seconds.');
    return { id: item.id, postureId: item.postureId, repeats: item.repeats,
      ...(item.holdSeconds === undefined ? {} : { holdSeconds: item.holdSeconds }) };
  });
  return { version: 1, name: p.name.trim(), items, restSeconds: p.restSeconds };
}

function instructionSeconds(text: string, hops: number): number {
  return Math.ceil(Math.max(4, hops * 2, text.split(/\s+/).length / 2 + 2));
}

/** Group existing teaching by its explicit stage bindings. Preserve unstaged
 * entry/exit instructions and all intermediate rig stages, including recrosses. */
export function compilePosture(a: LibraryEntry, item: PracticeItem, sheet?: RigData, through?: number): PracticeSegment[] {
  const profile = PRACTICE_PROFILES[a.id];
  const last = through ?? profile.end ?? (sheet ? sheet.stages.length - 1 : Math.max(...a.steps.map((s) => s.stage ?? 0)));
  const texts = new Map<number, string[]>();
  const finish: string[] = [];
  a.steps.forEach((step, i) => {
    // An unbound finish deliberately has no matching rig pose. Speak it at
    // a user-controlled checkpoint, rather than showing the previous shape
    // while claiming that the body has already completed the release.
    if (step.stage === undefined && !a.steps.slice(i + 1).some((s) => s.stage !== undefined)) {
      if (through === undefined) finish.push(step.text);
      return;
    }
    const boundStage = step.stage === undefined ? undefined : profile.instructionStages?.[step.stage] ?? step.stage;
    const stage = boundStage ?? (i === a.steps.length - 1 ? last : a.steps.slice(i + 1).find((s) => s.stage !== undefined)?.stage ?? last);
    if (stage > last) return;
    texts.set(stage, [...texts.get(stage) ?? [], step.text]);
  });
  const holds = through === undefined ? new Map(profile.holds) : new Map<number, number>();
  const targets = [...new Set([0, last, ...texts.keys(), ...holds.keys()])].filter((s) => s <= last).sort((x, y) => x - y);
  const segments: PracticeSegment[] = [];
  let previous = 0;
  for (const stage of targets) {
    if (sheet && !sheet.stages[stage]) throw new Error(`Missing practice stage ${stage} in ${a.id}.`);
    const label = sheet?.stages[stage]?.label ?? `Step ${stage + 1}`;
    const text = texts.get(stage)?.join(' ') ?? label;
    const path = Array.from({ length: stage - previous + 1 }, (_, i) => previous + i);
    segments.push({ id: `${a.id}:move:${stage}`, kind: 'move', label, text, seconds: instructionSeconds(text, stage - previous), sheet, path });
    const hold = holds.get(stage);
    if (hold !== undefined) segments.push({ id: `${a.id}:hold:${stage}`, kind: 'hold', label,
      text: '', seconds: item.holdSeconds ?? hold, manual: profile.manualHolds, sheet, path: [stage] });
    previous = stage;
  }
  if (through === undefined && (profile.exit || finish.length)) segments.push({ id: `${a.id}:exit`, kind: 'checkpoint',
    label: 'Release and settle', text: [...finish, ...(profile.exit ? [profile.exit] : [])].join(' '), seconds: 0, path: [] });
  return segments;
}

/** Loading a figure is optional; unavailable WebGL/data never removes teaching. */
export async function compilePractice(raw: unknown, load: (id: string) => Promise<RigData> = loadRigData): Promise<PracticePlan> {
  const program = validateProgram(raw);
  const ids = new Set(program.items.flatMap((item) => {
    const prep = PRACTICE_PROFILES[item.postureId].preparation;
    return [item.postureId, ...(prep ? [prep.id] : [])];
  }));
  const sheets = new Map<string, RigData>();
  const figureFailures: string[] = [];
  await Promise.all([...ids].map(async (id) => {
    try { sheets.set(id, await load(libraryRigId(id))); }
    catch { figureFailures.push(id); }
  }));
  const occurrences: PracticeOccurrence[] = [];
  for (const item of program.items) {
    const a = getLibraryAsana(item.postureId)!;
    const prep = PRACTICE_PROFILES[a.id].preparation;
    for (let round = 1; round <= item.repeats; round++) {
      const segments: PracticeSegment[] = [];
      if (prep) {
        const entry = getLibraryAsana(prep.id)!;
        segments.push(...compilePosture(entry, item, sheets.get(prep.id), prep.through));
        segments.push({ id: `${a.id}:ready`, kind: 'checkpoint', label: `Ready for ${a.english}`,
          text: 'Continue when you are settled in the starting position.', seconds: 0, path: [] });
      }
      segments.push(...compilePosture(a, item, sheets.get(a.id)));
      occurrences.push({ id: `${item.id}:${round}`, postureId: a.id, name: a.english, round, segments });
    }
  }
  if (program.restSeconds) occurrences.push({ id: 'closing-rest', postureId: 'rest', name: 'Closing rest', round: 1,
    segments: [{ id: 'rest', kind: 'rest', label: 'Rest', text: 'Settle into a comfortable resting position. Let your breathing find its own rhythm.', seconds: program.restSeconds, path: [] }] });
  return { program, occurrences, estimatedSeconds: occurrences.reduce((s, o) => s + o.segments.reduce((n, seg) => n + seg.seconds, 0), 0), figureFailures };
}

export function searchLibrary(query: string, family = '') {
  const q = query.trim().toLocaleLowerCase();
  return libraryAsanas.filter((a) => (!family || a.family === family) && `${a.english} ${a.sanskrit} ${a.id}`.toLocaleLowerCase().includes(q));
}
