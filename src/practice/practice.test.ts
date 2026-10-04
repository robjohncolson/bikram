import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RigData } from '../data';
import { getLibraryAsana, libraryAsanas } from '../data/library';
import { compilePosture, compilePractice, emptyProgram, practiceItem, searchLibrary, validateProgram } from './compiler';
import { PRACTICE_PROFILES } from './profiles';
import { currentSegment, initialPractice, practiceReducer, segmentPose } from './player';
import { loadPracticeDraft, loadPracticeHistory, PRACTICE_DRAFT_KEY, PRACTICE_HISTORY_KEY, savePracticeDraft, savePracticeRecord } from './storage';
import type { PracticePlan, PracticeProgram } from './types';
import { narrate } from './speech';

const sheets = Object.fromEntries(Object.values(import.meta.glob<RigData>('../data/rig/library/*.json', { eager: true, import: 'default' })).map((s) => [s.id, s]));
const load = async (id: string) => sheets[id];
const one = (id = 'utthita-trikonasana'): PracticeProgram => ({ ...emptyProgram(), items: [practiceItem(id, 'first')], restSeconds: 0 });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the entire library is executable', () => {
  it('covers exactly all 56 entries with valid, ordered, positive holds', () => {
    expect(Object.keys(PRACTICE_PROFILES).sort()).toEqual(libraryAsanas.map((a) => a.id).sort());
    expect(libraryAsanas).toHaveLength(56);
    for (const a of libraryAsanas) {
      const profile = PRACTICE_PROFILES[a.id];
      const sheet = sheets[`library:${a.id}`];
      const track = compilePosture(a, practiceItem(a.id, a.id), sheet);
      expect(track.filter((s) => s.kind === 'hold').length, a.id).toBeGreaterThan(0);
      expect(new Set(track.map((s) => s.id)).size, a.id).toBe(track.length);
      for (const [stage, seconds] of profile.holds) {
        expect(sheet.stages[stage], `${a.id} stage ${stage}`).toBeDefined();
        expect(seconds).toBeGreaterThan(0);
      }
      const covered = new Set(track.flatMap((s) => s.path));
      const last = profile.end ?? sheet.stages.length - 1;
      expect([...covered].sort((x, y) => x - y), a.id).toEqual(Array.from({ length: last + 1 }, (_, i) => i));
      for (const step of a.steps) expect(track.some((s) => s.text.includes(step.text)), `${a.id}: omitted instruction`).toBe(true);
      for (const seg of track) for (const stage of seg.path) expect(sheet.stages[stage], a.id).toBeDefined();
    }
  });

  it.each([
    ['utthita-trikonasana', ['Triangle right', 'Triangle left']],
    ['virabhadrasana-i', ['Warrior right', 'Warrior left']],
    ['padmasana', ['Lotus', 'Lotus (reversed)']],
    ['matsyasana', ['Arch onto the crown', 'Arch onto the crown (other crossing)']],
    ['parvatasana', ['Arms up', 'Arms up (other crossing)']],
    ['baddha-padmasana', ['Head back', 'Head back (other crossing)']],
    ['yoga-mudrasana', ['Fold', 'Fold (other crossing)']],
    ['parsva-pindasana-in-sarvangasana', ['Knees to the right', 'Knees to the left', 'Other knees right', 'Other knees left']],
    ['pindasana-in-sarvangasana', ['Fold down', 'Other fold down']],
    ['salamba-sirsasana-i', ['Headstand']],
    ['salamba-sarvangasana-i', ['Shoulderstand']],
    ['urdhva-dandasana', ['Legs level']],
  ])('holds the intended form and both crossings/sides: %s', (id, labels) => {
    const a = getLibraryAsana(id as string)!;
    const track = compilePosture(a, practiceItem(a.id, 'one'), sheets[`library:${a.id}`]);
    expect(track.filter((s) => s.kind === 'hold').map((s) => s.label)).toEqual(labels);
  });

  it('announces the changed lotus crossing before holding its first side', () => {
    const a = getLibraryAsana('parsva-pindasana-in-sarvangasana')!;
    const track = compilePosture(a, practiceItem(a.id, 'one'), sheets[`library:${a.id}`]);
    const cue = track.findIndex((s) => s.text.includes('Place the left foot first'));
    const hold = track.findIndex((s) => s.kind === 'hold' && s.path[0] === 14);
    expect(cue).toBeGreaterThanOrEqual(0);
    expect(cue).toBeLessThan(hold);
    expect(track[cue].path).toEqual([10, 11, 12, 13, 14]);
  });

  it('builds all postures and preparations, preserving repeat and occurrence identity', async () => {
    const plan = await compilePractice({ ...emptyProgram(), items: libraryAsanas.map((a) => practiceItem(a.id, a.id)) }, load);
    expect(plan.figureFailures).toEqual([]);
    expect(plan.occurrences).toHaveLength(58); // 56, a second cobra, closing rest
    expect(new Set(plan.occurrences.map((o) => o.id)).size).toBe(58);
    const lotus = plan.occurrences.find((o) => o.postureId === 'parvatasana')!;
    expect(lotus.segments[0].sheet?.id).toBe('library:padmasana');
    expect(lotus.segments.find((s) => s.kind === 'checkpoint')).toBeDefined();
    expect(lotus.segments.at(-1)?.label).toBe('Legs long (other crossing)');
    expect(plan.estimatedSeconds).toBe(plan.occurrences.flatMap((o) => o.segments).reduce((n, s) => n + s.seconds, 0));
  });

  it('keeps unanimated exits as explicit checkpoints, with no inaccurate figure', async () => {
    const plan = await compilePractice(one('urdhva-dandasana'), load);
    const final = plan.occurrences[0].segments.at(-1)!;
    expect(final.kind).toBe('checkpoint');
    expect(final.text).toContain('Raise the head and rest.');
    expect(final.sheet).toBeUndefined();
  });

  it('never turns the Great Seal practice duration into an automatic breath-retention timer', async () => {
    const plan = await compilePractice(one('maha-mudra'), load);
    const holdIndex = plan.occurrences[0].segments.findIndex((s) => s.kind === 'hold');
    const state = { ...initialPractice(plan), phase: 'running' as const, segment: holdIndex, elapsed: 1000 };
    const after = practiceReducer(plan, state, { type: 'tick', seconds: 1, automatic: true, speaking: false });
    expect(after.segment).toBe(holdIndex);
    expect(after.progress[0].seconds).toBe(1);
    expect(currentSegment(plan, after).manual).toBe(true);
  });

  it('retains every instruction and equal side timers when a rig cannot load', async () => {
    const program = one(); program.items[0].holdSeconds = 45;
    const plan = await compilePractice(program, async () => { throw new Error('offline'); });
    expect(plan.figureFailures).toEqual(['utthita-trikonasana']);
    const segments = plan.occurrences[0].segments;
    expect(segments.filter((s) => s.kind === 'hold').map((s) => s.seconds)).toEqual([45, 45]);
    for (const s of getLibraryAsana('utthita-trikonasana')!.steps) expect(segments.some((seg) => seg.text.includes(s.text))).toBe(true);
  });

  it('allows a repeated posture and arbitrary order but rejects malformed imports', () => {
    const program = { ...one(), items: [practiceItem('uttanasana', 'x'), practiceItem('tadasana', 'y'), practiceItem('uttanasana', 'z')] };
    expect(validateProgram(program).items.map((p) => p.postureId)).toEqual(['uttanasana', 'tadasana', 'uttanasana']);
    for (const invalid of [
      { ...program, version: 2 }, { ...program, restSeconds: -1 }, { ...program, items: [] },
      { ...program, items: [program.items[0], program.items[0]] },
      { ...one(), items: [{ ...one().items[0], postureId: '__proto__' }] },
      { ...one(), items: [{ ...one().items[0], repeats: 100 }] },
      { ...one(), items: [{ ...one().items[0], holdSeconds: '20' }] },
    ]) expect(() => validateProgram(invalid)).toThrow();
    expect(searchLibrary('TRIANGLE').length).toBeGreaterThan(0);
    expect(searchLibrary('', 'inversion')).toHaveLength(13);
  });
});

function tinyPlan(): PracticePlan {
  return { program: one(), estimatedSeconds: 3, figureFailures: [], occurrences: [
    { id: 'first:1', postureId: 'tadasana', name: 'Mountain', round: 1, segments: [
      { id: 'move', kind: 'move', text: 'Stand.', label: 'Stand', seconds: 1, path: [0, 1, 2] },
      { id: 'hold', kind: 'hold', text: '', label: 'Hold', seconds: 1, path: [2] },
      { id: 'exit', kind: 'checkpoint', text: 'Release.', label: 'Exit', seconds: 0, path: [] },
    ] },
    { id: 'second:1', postureId: 'tadasana', name: 'Mountain', round: 1, segments: [
      { id: 'hold', kind: 'hold', text: '', label: 'Hold', seconds: 1, path: [0] },
    ] },
  ] };
}

describe('session lifecycle', () => {
  it('does not advance until speech finishes; pauses and hidden time are not credited', () => {
    const plan = tinyPlan(); let state = initialPractice(plan);
    const tick = (seconds: number, speaking = false) => state = practiceReducer(plan, state, { type: 'tick', seconds, automatic: true, speaking });
    tick(1); expect(state.progress[0].seconds).toBe(0);
    state = practiceReducer(plan, state, { type: 'begin' });
    tick(1, true); expect(state.segment).toBe(0);
    tick(.1); expect(state.segment).toBe(1);
    tick(30); expect(state.phase).toBe('paused');
    expect(state.progress[0].seconds).toBeCloseTo(1.1);
    tick(1); expect(state.progress[0].seconds).toBeCloseTo(1.1);
    state = practiceReducer(plan, state, { type: 'resume' });
    tick(1); expect(currentSegment(plan, state).kind).toBe('checkpoint');
    tick(1); expect(state.segment).toBe(2);
    expect(state.progress[0].seconds).toBeCloseTo(2.1);
    state = practiceReducer(plan, state, { type: 'next' });
    expect(state.phase).toBe('ready'); expect(state.occurrence).toBe(1);
    expect(state.progress[0].completed).toBe(true);
    tick(1); expect(state.progress[1].seconds).toBe(0);
  });
  it('supports manual holds, backtracking, skip and early end without fabricating completion', () => {
    const plan = tinyPlan(); let s = practiceReducer(plan, initialPractice(plan), { type: 'begin' });
    s = practiceReducer(plan, s, { type: 'tick', seconds: 2, automatic: false, speaking: false });
    expect(s.segment).toBe(0);
    s = practiceReducer(plan, s, { type: 'next' });
    s = practiceReducer(plan, s, { type: 'back' }); expect(s.segment).toBe(0);
    expect(s.progress[0].seconds).toBe(2);
    s = practiceReducer(plan, s, { type: 'skip' });
    expect(s.progress[0]).toMatchObject({ seconds: 2, skipped: true, completed: false });
    s = practiceReducer(plan, s, { type: 'end' });
    expect(s.phase).toBe('done'); expect(s.progress[1].completed).toBe(false);
  });
  it('renders each intermediate stage instead of cutting across the recross', () => {
    const seg = tinyPlan().occurrences[0].segments[0];
    expect(segmentPose(seg, 0)).toEqual({ from: 0, to: 1, t: 0 });
    expect(segmentPose(seg, .5)).toEqual({ from: 1, to: 2, t: 0 });
    expect(segmentPose(seg, 1)).toEqual({ from: 1, to: 2, t: 1 });
  });
});

describe('persistence', () => {
  function storage() {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
    return data;
  }
  it('round-trips drafts and protects newer versions', () => {
    const data = storage();
    expect(savePracticeDraft(one())).toBe(true);
    expect(loadPracticeDraft().program).toEqual(one());
    data.set(PRACTICE_DRAFT_KEY, JSON.stringify({ version: 2 }));
    expect(loadPracticeDraft().error).toContain('unsupported');
    expect(savePracticeDraft(one())).toBe(false);
    expect(JSON.parse(data.get(PRACTICE_DRAFT_KEY)!).version).toBe(2);
  });
  it('upserts actual progress without duplicate sessions or altering older snapshots', () => {
    const data = storage();
    const record = { id: 'session', startedAt: 1, endedAt: 2, status: 'interrupted' as const, program: one(), progress: initialPractice(tinyPlan()).progress };
    expect(savePracticeRecord(record)).toBe(true);
    expect(savePracticeRecord({ ...record, endedAt: 3, status: 'ended' })).toBe(true);
    expect(loadPracticeHistory()).toHaveLength(1);
    expect(loadPracticeHistory()[0].endedAt).toBe(3);
    record.program.name = 'Changed later';
    expect(loadPracticeHistory()[0].program.name).not.toBe('Changed later');
    data.set(PRACTICE_HISTORY_KEY, JSON.stringify({ version: 2, records: [] }));
    expect(savePracticeRecord(record)).toBe(false);
  });
  it('fails visibly when storage is unavailable', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(savePracticeDraft(one())).toBe(false);
    expect(loadPracticeDraft().error).toBeDefined();
  });
});

describe('narration lifecycle', () => {
  it('does not finish a later instruction when an old utterance is cancelled', () => {
    vi.useFakeTimers();
    class Utterance { text: string; onend?: () => void; constructor(text: string) { this.text = text; } }
    const spoken: Utterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    vi.stubGlobal('window', { speechSynthesis: { cancel: vi.fn(), resume: vi.fn(), getVoices: () => [], speak: (u: Utterance) => spoken.push(u) } });
    const old = vi.fn(); const next = vi.fn();
    const cancel = narrate('First step', '', old); cancel();
    const cancelNext = narrate('Next step', '', next);
    spoken[0].onend?.(); expect(old).not.toHaveBeenCalled(); expect(next).not.toHaveBeenCalled();
    spoken[1].onend?.(); expect(next).toHaveBeenCalledOnce();
    cancelNext();
  });
  it('reports unavailable speech rather than silently waiting forever', () => {
    vi.stubGlobal('window', {});
    const done = vi.fn(); narrate('Begin', '', done);
    expect(done).toHaveBeenCalledWith(expect.stringContaining('unavailable'));
  });
});
