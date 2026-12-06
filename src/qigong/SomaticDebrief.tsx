// oxlint-disable react/only-export-components -- the session builder is pure
// and exported so the check-in payload can be tested without a DOM.
import { useState } from 'react';
import type { FormEvent } from 'react';
import type {
  CourseModule,
  EmotionalTone,
  PracticeContext,
  PracticeStyleMode,
  QigongSessionLog,
} from './types';
import { appendSession, daysSince, loadSessions } from './storage';
import './qigong.css';

/**
 * The post-session somatic check-in.
 *
 * Four 1–5 sliders (grounding, palm / Dan Tian warmth, breath ease, stillness
 * depth), one freeform note, and — the point of the whole state-transfer
 * loop — a single physical sensation to recall in tomorrow's baseline. The
 * card compares the sliders against the most recent earlier session and
 * persists the result through `appendSession`, so a re-render or a retried
 * save can never double-count it.
 *
 * It is presentational about *when* it appears: the player shows it after
 * `sealing-the-qi` (or the module's last form) and passes the elapsed length.
 * Skipping calls `onClose` without writing a session.
 */

export interface SomaticDebriefProps {
  /** The module that was just practised. */
  module: CourseModule;
  /** The weekly-arc context chosen at the threshold. */
  context: PracticeContext;
  /** The intention recorded at the threshold, if any. */
  intention?: string;
  /** Rehearsal or familiar flow, stored on the log when the session is saved. */
  styleMode?: PracticeStyleMode;
  /** Elapsed practice time in seconds. */
  durationSec: number;
  /** Fixed completion clock, for tests; defaults to `Date.now()`. */
  now?: number;
  /** Called once the check-in has been written (whether or not storage accepted it). */
  onSaved?: (session: QigongSessionLog) => void;
  /** Leave the debrief (after saving, or when skipping). */
  onClose?: () => void;
  /**
   * Save is skipped. Used by the top-of-card link that goes straight
   * into 26 & 2 on a morning when the screen should stay out of the way.
   * Also called after a successful "Save & Continue".
   */
  onContinue?: () => void;
}

type MetricScores = QigongSessionLog['metrics'];
type MetricKey = keyof MetricScores;

interface MetricField {
  key: MetricKey;
  label: string;
  low: string;
  high: string;
}

const METRIC_FIELDS: readonly MetricField[] = [
  { key: 'grounding', label: 'Grounding', low: 'scattered', high: 'rooted' },
  { key: 'palmWarmth', label: 'Palm / Dan Tian Warmth', low: 'cool', high: 'glowing' },
  { key: 'breathEase', label: 'Breath Ease', low: 'tight', high: 'open' },
  { key: 'stillnessDepth', label: 'Stillness Depth', low: 'restless', high: 'still' },
];

const DEFAULT_METRICS: MetricScores = {
  grounding: 3,
  palmWarmth: 3,
  breathEase: 3,
  stillnessDepth: 3,
};

/** The journal starts closed on a 3 AM onset so the save needs no typing. */
export function debriefNotesStartOpen(context: PracticeContext): boolean {
  return context !== 'sacramental-onset';
}

export const EMOTIONAL_TONE_OPTIONS: readonly { id: EmotionalTone; label: string }[] = [
  { id: 'processing', label: 'Processing / Heavy' },
  { id: 'clearing', label: 'Clearing' },
  { id: 'open-steady', label: 'Open & Steady' },
  { id: 'autonomous-clear', label: 'Autonomous & Clear' },
];

export interface DebriefSessionInput {
  id: string;
  at: number;
  module: CourseModule;
  context: PracticeContext;
  intention?: string;
  durationSec: number;
  metrics: MetricScores;
  recallAnchor?: string;
  notes?: string;
  styleMode?: PracticeStyleMode;
  emotionalTone?: EmotionalTone;
}

/** The log a debrief writes. Optional v2 fields are omitted when unset. */
export function debriefSession(input: DebriefSessionInput): QigongSessionLog {
  const anchor = input.recallAnchor?.trim().slice(0, 280) ?? '';
  const session: QigongSessionLog = {
    id: input.id,
    timestamp: new Date(input.at).toISOString(),
    moduleId: input.module.id,
    context: input.context,
    intention: (input.intention ?? '').trim().slice(0, 280),
    durationSec: Number.isFinite(input.durationSec) ? Math.max(0, Math.round(input.durationSec)) : 0,
    metrics: { ...input.metrics },
    somaticNotes: (input.notes ?? '').trim().slice(0, 2000),
  };
  if (anchor.length > 0) session.recallAnchor = anchor;
  if (input.styleMode) session.styleMode = input.styleMode;
  if (input.emotionalTone) session.emotionalTone = input.emotionalTone;
  return session;
}

const CONTEXT_LABELS: Record<PracticeContext, string> = {
  baseline: 'Baseline',
  'sacramental-onset': 'Sacramental (Onset)',
  'sacramental-plateau': 'Sacramental (Plateau)',
  integration: 'Integration',
};

/** A collision-resistant id without depending on `crypto` in older browsers. */
function createSessionId(at: number): string {
  return `qg-${at.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The most recent saved session strictly before `at`, if any. */
function latestPriorSession(at: number): QigongSessionLog | undefined {
  let best: QigongSessionLog | undefined;
  for (const session of loadSessions()) {
    const time = Date.parse(session.timestamp);
    if (Number.isFinite(time) && time < at) best = session;
  }
  return best;
}

function agoLabel(days: number): string {
  if (days <= 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function deltaLabel(diff: number): string {
  if (diff === 0) return 'same';
  return diff > 0 ? `+${diff}` : String(diff);
}

export function SomaticDebrief({
  module,
  context,
  intention = '',
  styleMode,
  durationSec,
  now,
  onSaved,
  onClose,
  onContinue,
}: SomaticDebriefProps) {
  const [draft] = useState(() => {
    const at = now ?? Date.now();
    return { at, id: createSessionId(at), prior: latestPriorSession(at) };
  });
  const [metrics, setMetrics] = useState<MetricScores>(() => ({ ...DEFAULT_METRICS }));
  const [recallAnchor, setRecallAnchor] = useState('');
  const [notes, setNotes] = useState('');
  const [emotionalTone, setEmotionalTone] = useState<EmotionalTone | undefined>(undefined);
  const [notesOpen, setNotesOpen] = useState(() => debriefNotesStartOpen(context));
  const [saved, setSaved] = useState<{ session: QigongSessionLog; persisted: boolean } | null>(null);

  const prior = draft.prior;
  const priorDays = prior ? daysSince(Date.parse(prior.timestamp), draft.at) : 0;

  const setMetric = (key: MetricKey, value: number) => {
    const clamped = Math.min(5, Math.max(1, Math.round(value)));
    setMetrics((current) => ({ ...current, [key]: clamped }));
  };

  const persist = (continueAfter: boolean) => {
    const session = debriefSession({
      id: draft.id,
      at: draft.at,
      module,
      context,
      intention,
      durationSec,
      metrics,
      recallAnchor,
      notes,
      styleMode,
      emotionalTone,
    });
    const persisted = appendSession(session);
    setSaved({ session, persisted });
    onSaved?.(session);
    if (continueAfter) onContinue?.();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    persist(false);
  };

  const debriefFooter = (
    <footer className="qg-modal-foot">
      <span className="qg-meta">{Math.round(Math.max(0, durationSec) / 60)} min</span>
      {onClose && (
        <button type="button" className="qg-btn qg-btn--quiet" onClick={onClose}>
          Skip check-in
        </button>
      )}
      <button type="submit" className="qg-btn qg-btn--primary">
        Save session
      </button>
      {onContinue && (
        <button type="button" className="qg-btn qg-btn--primary" onClick={() => persist(true)}>
          Save & Continue into 26 & 2
        </button>
      )}
    </footer>
  );

  return (
    <div className="sanctuary-root qg-modal-layer">
      <div
        className="qg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qg-debrief-title"
        tabIndex={-1}
      >
        <header className="qg-modal-head qg-debrief-head">
          {onContinue && (
            <button type="button" className="qg-text-link" onClick={onContinue}>
              Skip Debrief → Start 26 & 2
            </button>
          )}
          <div className="qg-modal-heading">
            <p className="qg-eyebrow">{saved ? 'Session complete' : 'Somatic Check-In'}</p>
            <h2 id="qg-debrief-title" className="qg-title">
              {saved ? 'What stayed with you?' : 'How does the body feel?'}
            </h2>
            <p className="qg-sub">
              {module.title} · {CONTEXT_LABELS[context]}
            </p>
          </div>
        </header>

        {saved ? (
          <div className="qg-modal-body">
            <p className="qg-sub">
              Thank you. Notice which sensation is still brightest, and let that be the one you
              carry into the week.
            </p>
            {saved.persisted ? (
              <p className="qg-saved-note">Saved to this device.</p>
            ) : (
              <p className="qg-hint">
                This browser could not save the session — your check-in is complete anyway.
              </p>
            )}

            <dl className="qg-summary">
              {METRIC_FIELDS.map(({ key, label }) => (
                <div key={key} className="qg-summary-row">
                  <dt>{label}</dt>
                  <dd>{saved.session.metrics[key]} / 5</dd>
                </div>
              ))}
            </dl>

            {saved.session.recallAnchor && (
              <div className="qg-anchor">
                <p className="qg-label">Anchor to carry into tomorrow</p>
                <p className="qg-anchor-quote">“{saved.session.recallAnchor}”</p>
              </div>
            )}

            <footer className="qg-modal-foot">
              {onContinue && (
                <button type="button" className="qg-btn qg-btn--primary" onClick={onContinue}>
                  Continue into 26 & 2
                </button>
              )}
              {onClose && (
                <button type="button" className="qg-btn qg-btn--primary" onClick={onClose}>
                  Return
                </button>
              )}
            </footer>
          </div>
        ) : (
          <form className="qg-modal-body" onSubmit={submit}>
            {context === 'sacramental-onset' && debriefFooter}
            <div className="qg-metrics">
              {METRIC_FIELDS.map(({ key, label, low, high }) => (
                <div className="qg-slider" key={key}>
                  <div className="qg-slider-head">
                    <label className="qg-label" htmlFor={`qg-metric-${key}`}>
                      {label}
                    </label>
                    <span className="qg-slider-value">{metrics[key]} / 5</span>
                  </div>
                  <input
                    id={`qg-metric-${key}`}
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={metrics[key]}
                    aria-valuetext={`${metrics[key]} of 5`}
                    onChange={(event) => setMetric(key, Number(event.target.value))}
                  />
                  <div className="qg-slider-ends">
                    <span>{low}</span>
                    <span>{high}</span>
                  </div>
                </div>
              ))}
            </div>

            {prior && (
              <div className="qg-compare">
                <p className="qg-label">Compared with your last session</p>
                <p className="qg-hint">
                  {agoLabel(priorDays)} · {CONTEXT_LABELS[prior.context]}
                </p>
                <ul>
                  {METRIC_FIELDS.map(({ key, label }) => {
                    const diff = metrics[key] - prior.metrics[key];
                    return (
                      <li key={key}>
                        {label}{' '}
                        <span className="qg-compare-delta" data-dir={diff < 0 ? 'down' : undefined}>
                          {deltaLabel(diff)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="qg-field">
              <p className="qg-label" id="qg-tone-label">
                Emotional tone
              </p>
              <div className="qg-seg" role="group" aria-labelledby="qg-tone-label">
                {EMOTIONAL_TONE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={emotionalTone === option.id}
                    onClick={() =>
                      setEmotionalTone((current) => (current === option.id ? undefined : option.id))
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="qg-field">
              <label className="qg-label" htmlFor="qg-recall-anchor">
                Recall Anchor
              </label>
              <p className="qg-hint">
                One physical sensation to bring into tomorrow's baseline practice.
              </p>
              <input
                id="qg-recall-anchor"
                className="qg-input"
                type="text"
                value={recallAnchor}
                maxLength={280}
                placeholder="e.g. the warmth in the palms after Sealing the Qi"
                onChange={(event) => setRecallAnchor(event.target.value)}
              />
            </div>

            <div className="qg-field">
              {!debriefNotesStartOpen(context) && (
                <button
                  type="button"
                  className="qg-text-link"
                  aria-expanded={notesOpen}
                  onClick={() => setNotesOpen((open) => !open)}
                >
                  + Add a quick note (optional)
                </button>
              )}
              {(debriefNotesStartOpen(context) || notesOpen) && (
                <>
                  <label className="qg-label" htmlFor="qg-somatic-notes">
                    Somatic notes
                  </label>
                  <textarea
                    id="qg-somatic-notes"
                    className="qg-textarea"
                    rows={3}
                    value={notes}
                    maxLength={2000}
                    placeholder="Anything the breath, the waist or the stillness left behind…"
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </>
              )}
            </div>

            {context !== 'sacramental-onset' && debriefFooter}
          </form>
        )}
      </div>
    </div>
  );
}
