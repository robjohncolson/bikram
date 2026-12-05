import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, UNSAFE_DataRouterContext, useBlocker, useLocation } from 'react-router-dom';
import { RigBoundary } from '../components/RigBoundary';
import { getLibraryAsana, libraryFamilies, sourceLine } from '../data/library';
import type { LibraryEntry } from '../data/library';
import { createWakeLock, watchVoices, unlockSpeech } from '../pacer';
import type { VoiceChoice } from '../pacer';
import { loadJournal, saveJournal, touchPracticeDay } from '../trainer';
import { compilePractice, MAX_ITEMS, practiceItem, searchLibrary, validateProgram, PRACTICE_PROFILES,
  currentSegment, initialPractice, practiceReducer, segmentPose,
  loadPracticeDraft, loadPracticeHistory, savePracticeDraft, savePracticeRecord, narrate } from '../practice';
import type { PracticeAction, PracticeRecord, PracticePlan, PracticeProgram } from '../practice';
import './LibraryPractice.css';

const FigureRig = lazy(() => import('../components/FigureRig'));

function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function PracticeCautions({ a }: { a: LibraryEntry }) {
  return <details className="lpr-cautions">
    <summary>Before practicing {a.english}</summary>
    <p className="text-soft">{sourceLine(a)}. These are the source’s teaching notes.</p>
    <ul>{a.cautions.map((c, i) => <li key={i}>{c.text} <span className="text-faint">(p. {c.page})</span></li>)}</ul>
    <Link to={`/library/${a.id}`}>Read the full posture guide</Link>
  </details>;
}

function LibraryPracticeGuard({ active, onPause }: { active: boolean; onPause: () => void }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => active &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (blocker.state === 'blocked') { onPause(); dialog.current?.showModal(); }
    else dialog.current?.close();
  }, [blocker.state, onPause]);
  return <dialog ref={dialog} className="card lpr-leave" onCancel={(e) => { e.preventDefault(); blocker.reset?.(); }} aria-labelledby="lpr-leave-title">
    <h2 id="lpr-leave-title">Leave this practice?</h2>
    <p>Your completed posture rounds and active practice time will be saved.</p>
    <div className="lpr-actions">
      <button type="button" autoFocus onClick={() => blocker.reset?.()}>Stay</button>
      <button type="button" onClick={() => blocker.proceed?.()}>Save and leave</button>
    </div>
  </dialog>;
}

function PracticeSession({ plan, onExit }: { plan: PracticePlan; onExit: () => void }) {
  const [state, setState] = useState(() => initialPractice(plan));
  const current = useRef(state);
  const [identity] = useState(() => ({ id: crypto.randomUUID(), startedAt: Date.now() }));
  const [automatic, setAutomatic] = useState(false);
  const [spoken, setSpoken] = useState(true);
  const [voiceName, setVoiceName] = useState('');
  const [voices, setVoices] = useState<VoiceChoice[]>([]);
  const [voiceError, setVoiceError] = useState('');
  const [replay, setReplay] = useState(0);
  const speaking = useRef(false);
  const [figureOff, setFigureOff] = useState(false);
  const [saveOK, setSaveOK] = useState(true);
  const [size, setSize] = useState(() => typeof window === 'undefined' ? 300 : Math.min(360, window.innerWidth - 64));
  const router = useContext(UNSAFE_DataRouterContext);
  const occurrence = plan.occurrences[state.occurrence];
  const a = getLibraryAsana(occurrence.postureId);
  const seg = currentSegment(plan, state);
  const active = state.phase !== 'done';

  const send = useCallback((action: PracticeAction) => {
    if (action.type === 'begin' || action.type === 'resume') unlockSpeech();
    const next = practiceReducer(plan, current.current, action);
    current.current = next;
    setState(next);
  }, [plan]);
  const pause = useCallback(() => send({ type: 'pause' }), [send]);
  const persist = useCallback(() => {
    const s = current.current;
    if (!s.progress.some((p) => p.seconds > 0 || p.completed || p.skipped)) return true;
    const complete = s.progress.every((p) => p.completed);
    const endedAt = Date.now();
    const saved = savePracticeRecord({ ...identity, endedAt, program: plan.program, progress: s.progress,
      status: s.phase !== 'done' ? 'interrupted' : complete ? 'finished' : 'ended' });
    if (!s.progress.some((p) => p.seconds > 0 || p.completed)) return saved;
    const journal = loadJournal();
    touchPracticeDay(journal, endedAt);
    return saveJournal(journal) && saved;
  }, [identity, plan]);

  useEffect(() => watchVoices(setVoices), []);
  useEffect(() => {
    const resize = () => setSize(Math.min(360, window.innerWidth - 64));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    const lock = createWakeLock();
    if (state.phase === 'running') lock.acquire();
    return () => lock.dispose();
  }, [state.phase]);
  useEffect(() => {
    if (state.phase !== 'running') return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const seconds = (now - last) / 1000;
      last = now;
      send({ type: 'tick', seconds, automatic, speaking: speaking.current });
    }, 100);
    return () => clearInterval(timer);
  }, [state.phase, automatic, send]);
  useEffect(() => {
    if (state.phase !== 'running' || !spoken || !seg.text) { speaking.current = false; return; }
    speaking.current = true;
    const cancel = narrate(seg.text, voiceName, (error) => {
      speaking.current = false;
      if (error) { setVoiceError(error); send({ type: 'pause' }); }
    });
    return () => { cancel(); speaking.current = false; };
  }, [seg, state.phase, spoken, voiceName, replay, send]);
  useEffect(() => {
    if (state.phase !== 'running') setSaveOK(persist());
  }, [state.phase, state.occurrence, persist]);
  useEffect(() => {
    const visibility = () => {
      if (document.visibilityState === 'hidden') { send({ type: 'interrupt' }); persist(); }
    };
    const unload = (e: BeforeUnloadEvent) => {
      if (current.current.phase === 'done') return;
      e.preventDefault(); e.returnValue = '';
    };
    const pagehide = () => { send({ type: 'interrupt' }); persist(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('beforeunload', unload);
    window.addEventListener('pagehide', pagehide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('pagehide', pagehide);
      persist();
    };
  }, [send, persist]);

  if (state.phase === 'done') return <section className="card lpr-session">
    <h2>{state.progress.every((p) => p.completed) ? 'Practice complete' : 'Practice ended'}</h2>
    <p>{clock(state.progress.reduce((s, p) => s + p.seconds, 0))} of active practice. {state.progress.filter((p) => p.completed && p.postureId !== 'rest').length} posture rounds completed.</p>
    <p role="status">{!state.progress.some((p) => p.seconds > 0 || p.completed || p.skipped) ? 'No practice was recorded.' : saveOK ? 'Your practice has been saved on this device.' : 'Practice could not be saved on this device.'}</p>
    <button type="button" onClick={onExit}>Back to your practice</button>
  </section>;

  return <section className="card lpr-session" aria-label="Guided library practice">
    {router && <LibraryPracticeGuard active={active} onPause={pause} />}
    <div className="lpr-session-head">
      <div>
        <p className="eyebrow">{state.occurrence + 1} of {plan.occurrences.length} · Round {occurrence.round}</p>
        <h2>{occurrence.name}</h2>
        <p className="text-soft">{plan.program.name}</p>
      </div>
      <button type="button" onClick={() => send({ type: 'end' })}>End practice</button>
    </div>
    {state.phase === 'ready' ? <div className="lpr-ready">
      <p>Take your time to change position. Begin when you are ready for this posture.</p>
      {a && <><p className="text-soft">Source timing: {a.hold}</p><PracticeCautions a={a} /></>}
      <div className="lpr-actions">
        <button className="lpr-primary" type="button" onClick={() => send({ type: 'begin' })}>Begin {occurrence.name}</button>
        <button type="button" onClick={() => send({ type: 'skip' })}>Skip posture</button>
        {state.occurrence === 0 && <button type="button" onClick={onExit}>Edit practice</button>}
      </div>
    </div> : <>
      <div className="lpr-stage">
        <div className="lpr-figure" aria-label={seg.label}>
          {seg.sheet && !figureOff ? <RigBoundary onFail={() => setFigureOff(true)}>
            <Suspense fallback={<p>Loading the figure…</p>}>
              <FigureRig data={seg.sheet} size={size} pose={segmentPose(seg, state.elapsed)} grounded
                layers={{ guides: true, ghost: false }} onUnavailable={() => setFigureOff(true)} />
            </Suspense>
          </RigBoundary> : <p className="text-soft">{seg.kind === 'rest' || seg.kind === 'checkpoint' ? 'Take your time.' : 'Follow the written steps. The live figure is unavailable.'}</p>}
        </div>
        <div className="lpr-instruction">
          <p className="eyebrow">{seg.kind === 'hold' ? 'Hold' : seg.kind === 'checkpoint' ? 'At your pace' : 'Guidance'} · Step {state.segment + 1} of {occurrence.segments.length}</p>
          <h3>{seg.label}</h3>
          <p aria-live="polite">{seg.text || 'Stay within the form you can hold comfortably. Move on whenever you need to.'}</p>
          {seg.manual ? <p className="text-soft">Self-paced practice. This timer does not pace or time a held breath. Choose Next step when you are ready.</p> : seg.kind !== 'checkpoint' && <p className="lpr-clock" aria-label="Time remaining">{clock(seg.seconds - state.elapsed)} <span className="text-soft">{automatic ? 'remaining' : 'suggested time remaining'}</span></p>}
          {state.interrupted && <p role="status">Practice paused after an interruption. Resume when you are ready.</p>}
          {state.phase === 'paused' && !state.interrupted && <p role="status">Paused</p>}
        </div>
      </div>
      <div className="lpr-actions">
        <button type="button" disabled={state.segment === 0} onClick={() => send({ type: 'back' })}>Previous step</button>
        <button type="button" onClick={() => send({ type: state.phase === 'paused' ? 'resume' : 'pause' })}>{state.phase === 'paused' ? 'Resume' : 'Pause'}</button>
        <button className="lpr-primary" type="button" onClick={() => send({ type: 'next' })}>{seg.kind === 'checkpoint' ? 'Ready to continue' : 'Next step'}</button>
        <button type="button" onClick={() => send({ type: 'skip' })}>Skip posture</button>
        {spoken && seg.text && <button type="button" onClick={() => { setReplay((r) => r + 1); send({ type: 'resume' }); }}>Replay instruction</button>}
      </div>
      {a && <PracticeCautions a={a} />}
    </>}
    <fieldset className="lpr-options">
      <legend>Guidance</legend>
      <label><input type="checkbox" checked={automatic} onChange={(e) => setAutomatic(e.target.checked)} /> Advance steps automatically</label>
      <label><input type="checkbox" checked={spoken} onChange={(e) => { setSpoken(e.target.checked); setVoiceError(''); }} /> Spoken instructions</label>
      {spoken && <label>Voice <select value={voiceName} onChange={(e) => setVoiceName(e.target.value)}>
        <option value="">Device default</option>{voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
      </select></label>}
      <p className="text-soft">Breathe naturally unless the instruction specifies otherwise. Each new posture waits for you. Voice availability offline depends on your device.</p>
    </fieldset>
    {voiceError && <p role="alert">{voiceError}</p>}
    {!saveOK && <p role="alert">Your practice could not be saved on this device.</p>}
  </section>;
}

function initialSelection(search: string) {
  const saved = loadPracticeDraft();
  const id = new URLSearchParams(search).get('pose');
  if (!id) return saved;
  if (!getLibraryAsana(id)) return { ...saved, error: `There is no library posture called “${id}”.` };
  return { program: { ...saved.program, name: getLibraryAsana(id)!.english, items: [practiceItem(id)] } };
}

export function LibraryPractice() {
  const { search } = useLocation();
  const [initial] = useState(() => initialSelection(search));
  const [program, setProgram] = useState(initial.program);
  const [error, setError] = useState(initial.error ?? '');
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<PracticePlan>();
  const [history, setHistory] = useState(loadPracticeHistory);
  const [status, setStatus] = useState('');
  const applied = useRef(search);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (applied.current === search || plan) return;
    applied.current = search;
    const selected = initialSelection(search);
    setProgram(selected.program); setError(selected.error ?? '');
  }, [search, plan]);
  function edit(next: PracticeProgram) {
    setProgram(next); setError('');
    setStatus(savePracticeDraft(next) ? 'Practice saved on this device.' : 'Your changes could not be saved on this device.');
  }
  function add(id: string) {
    if (program.items.length >= MAX_ITEMS) { setError(`A practice can contain up to ${MAX_ITEMS} items.`); return; }
    edit({ ...program, items: [...program.items, practiceItem(id)] });
  }
  function move(index: number, by: number) {
    const items = [...program.items];
    [items[index], items[index + by]] = [items[index + by], items[index]];
    edit({ ...program, items });
  }
  async function prepare() {
    setError(''); setBusy(true);
    try {
      const compiled = await compilePractice(program);
      if (alive.current) { setPlan(compiled); savePracticeDraft(compiled.program); }
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : 'The practice could not be prepared.'); }
    finally { if (alive.current) setBusy(false); }
  }
  function download() {
    const blob = new Blob([JSON.stringify(validateProgram(program), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'library-practice.json'; anchor.click();
    URL.revokeObjectURL(url);
  }
  async function upload(file?: File) {
    if (!file) return;
    try {
      if (file.size > 100_000) throw new Error('This practice file is too large.');
      const imported = validateProgram(JSON.parse(await file.text()));
      if (alive.current) edit(imported);
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : 'Invalid practice file.'); }
  }
  const matches = searchLibrary(query, family);
  return <div className="page container lpr">
    <header className="lpr-hero">
      <p className="eyebrow">Practice · the whole library</p>
      <h1>Make the library your practice</h1>
      <p className="text-soft">Choose from all 56 postures. Arrange your sequence, adjust the holds, and follow the spoken steps with the live figure.</p>
      <div className="lpr-actions"><Link to="/bikram">26 &amp; 2 classes</Link><Link to="/library">Browse the posture guides</Link></div>
    </header>
    {plan ? <>
      <p className="text-soft">About {Math.ceil(plan.estimatedSeconds / 60)} minutes with automatic steps, plus your pauses and hand-offs.</p>
      {plan.figureFailures.length > 0 && <p role="status">Some figures could not load. All instructions and timers are available; return to editing and try again to reload the figures.</p>}
      <PracticeSession plan={plan} onExit={() => { setPlan(undefined); setHistory(loadPracticeHistory()); }} />
    </> : <>
      <fieldset className="lpr-builder" disabled={busy}>
        <section className="card lpr-selection" aria-labelledby="lpr-selection-title">
          <h2 id="lpr-selection-title">Your sequence</h2>
          <label>Practice name<input maxLength={80} value={program.name} onChange={(e) => edit({ ...program, name: e.target.value })} /></label>
          {program.items.length === 0 && <p className="text-soft">Add a posture from the library below to begin.</p>}
          <ol className="lpr-queue">{program.items.map((item, i) => {
            const a = getLibraryAsana(item.postureId)!;
            const profile = PRACTICE_PROFILES[a.id];
            return <li key={item.id}>
              <h3><Link to={`/library/${a.id}`}>{a.english}</Link></h3>
              <p className="text-soft">{a.hold}</p>
              <div className="lpr-item-settings">
                <label>Each hold<select aria-label={`Hold for item ${i + 1}`} value={item.holdSeconds ?? ''} onChange={(e) => {
                  const seconds = e.target.value ? Number(e.target.value) : undefined;
                  edit({ ...program, items: program.items.map((p) => p.id === item.id ? { ...p, holdSeconds: seconds } : p) });
                }}>
                  <option value="">{profile.timer ? 'Practice timers' : 'Source-based timers'} ({profile.holds.map((h) => `${h[1]}s`).join(' / ')})</option>
                  {[...new Set([10, 20, 30, 45, 60, 90, 120, 180, 300, ...(item.holdSeconds ? [item.holdSeconds] : [])])].sort((x, y) => x - y).map((s) => <option key={s} value={s}>{s} seconds per hold</option>)}
                </select></label>
                <label>Rounds<select aria-label={`Rounds for item ${i + 1}`} value={item.repeats} onChange={(e) => edit({ ...program, items: program.items.map((p) => p.id === item.id ? { ...p, repeats: Number(e.target.value) } : p) })}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </select></label>
              </div>
              {profile.timer && <p className="text-faint">Some stages have no fixed source duration. Their timers are adjustable practice settings.</p>}
              {profile.manualHolds && <p className="text-soft">The breath technique stays self-paced, including in automatic mode. These durations are estimates for the practice, never breath-retention targets.</p>}
              <p className="text-faint">{profile.holds.length} hold{profile.holds.length === 1 ? '' : 's'} per round; authored sides and crossings are included.</p>
              <div className="lpr-actions">
                <button type="button" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" aria-label={`Move item ${i + 1} down`} disabled={i === program.items.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" onClick={() => add(item.postureId)}>Repeat later</button>
                <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => edit({ ...program, items: program.items.filter((p) => p.id !== item.id) })}>Remove</button>
              </div>
              <PracticeCautions a={a} />
            </li>;
          })}</ol>
          <label>Closing rest<select value={program.restSeconds} onChange={(e) => edit({ ...program, restSeconds: Number(e.target.value) })}>
            {[...new Set([0, 30, 60, 120, 300, program.restSeconds])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s ? `${s} seconds` : 'No closing rest'}</option>)}
          </select></label>
          <div className="lpr-actions">
            <button type="button" className="lpr-primary" disabled={busy || !program.items.length} onClick={prepare}>{busy ? 'Preparing figures…' : 'Prepare practice'}</button>
            <button type="button" disabled={!program.items.length || !program.name.trim()} onClick={download}>Export practice</button>
            <label className="lpr-import">Import practice<input type="file" accept=".json,application/json" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
          <p className="text-soft">You choose the order. This builder does not assess suitability or prescribe a sequence. Read the posture notes before beginning.</p>
          {status && <p role="status" className="text-soft">{status}</p>}
          {error && <p role="alert">{error}</p>}
        </section>
        <section className="lpr-catalog" aria-labelledby="lpr-catalog-title">
          <h2 id="lpr-catalog-title">Choose postures</h2>
          <div className="lpr-filters">
            <label>Search<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="English or Sanskrit name" /></label>
            <label>Family<select value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">All families</option>{libraryFamilies.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
            </select></label>
          </div>
          <p className="text-soft">{matches.length} postures</p>
          <ul className="lpr-results">{matches.map((a) => <li className="card" key={a.id}>
            <div><Link to={`/library/${a.id}`}><strong>{a.english}</strong></Link><p className="text-soft">{a.sanskrit}</p></div>
            <button type="button" disabled={program.items.length >= MAX_ITEMS} onClick={() => add(a.id)} aria-label={`Add ${a.english}`}>Add</button>
          </li>)}</ul>
        </section>
      </fieldset>
      <PracticeHistory records={history} />
    </>}
  </div>;
}

function PracticeHistory({ records }: { records: PracticeRecord[] }) {
  if (!records.length) return null;
  return <section className="lpr-history" aria-labelledby="lpr-history-title">
    <h2 id="lpr-history-title">Recent library practice</h2>
    <ul>{records.slice(-10).reverse().map((r) => <li key={r.id}>
      <strong>{r.program.name}</strong> · {new Date(r.startedAt).toLocaleDateString()} · {clock(r.progress.reduce((s, p) => s + p.seconds, 0))} · {r.status}
      <p className="text-soft">{r.progress.filter((p) => p.seconds > 0 || p.completed).map((p) => `${getLibraryAsana(p.postureId)?.english ?? 'Rest'}${p.skipped ? ' (skipped)' : p.completed ? '' : ' (partial)'}`).join(' · ')}</p>
    </li>)}</ul>
  </section>;
}
