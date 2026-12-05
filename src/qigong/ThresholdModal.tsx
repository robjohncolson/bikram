import { useState } from 'react';
import type { FormEvent } from 'react';
import type { CourseModule, PracticeContext, QigongAudioMode } from './types';
import { isBaselineContext, loadRecallAnchor } from './storage';
import type { RecallAnchorInfo } from './storage';
import './qigong.css';

/**
 * The calm, skippable entry card shown before a Qigong session begins.
 *
 * It collects the four choices the player needs — the weekly-arc context,
 * an optional one-line intention, the audio mode and whether to show the
 * subtle-body overlay — and, when the chosen context is a sober one,
 * remembers the last sacramental `recallAnchor` so the practitioner is
 * returning to a specific sensation rather than a vague memory.
 *
 * The card is self-contained: it brings its own Sanctuary tokens (via
 * `.sanctuary-root`) and loads the previous anchor from storage when the
 * parent does not pass one. The parent owns persistence of the choices.
 */

/** Everything the threshold card hands back to the practice player. */
export interface ThresholdSettings {
  context: PracticeContext;
  intention: string;
  audioMode: QigongAudioMode;
  showEnergyOverlay: boolean;
}

export interface ThresholdModalProps {
  /** The module about to be practised; supplies the frame and suggested context. */
  module: CourseModule;
  /**
   * The most recent sacramental anchor. Pass `null` to show none, or omit
   * it to load the anchor from the qigong session store.
   */
  previousAnchor?: RecallAnchorInfo | null;
  /** Context preselected by the parent (defaults to the module's recommendation). */
  initialContext?: PracticeContext;
  initialIntention?: string;
  initialAudioMode?: QigongAudioMode;
  initialShowEnergyOverlay?: boolean;
  /** Begin with these choices. */
  onStart: (settings: ThresholdSettings) => void;
  /** Skip the card; the parent decides what defaults to use. */
  onSkip: () => void;
}

const CONTEXT_OPTIONS: readonly { id: PracticeContext; label: string; hint: string }[] = [
  {
    id: 'baseline',
    label: 'Baseline',
    hint: 'A sober daily session that recalls the anchor.',
  },
  {
    id: 'sacramental-onset',
    label: 'Sacramental (Onset)',
    hint: 'The opening half, as attention deepens.',
  },
  {
    id: 'sacramental-plateau',
    label: 'Sacramental (Plateau)',
    hint: 'The long middle, held in heightened quiet.',
  },
  {
    id: 'integration',
    label: 'Integration',
    hint: 'Ordinary waking life, carrying it back.',
  },
];

const AUDIO_OPTIONS: readonly { id: QigongAudioMode; label: string; hint: string }[] = [
  {
    id: 'chimes-only',
    label: 'Chimes only',
    hint: 'Singing bowls and breath turns, with no voice.',
  },
  {
    id: 'chimes-and-sparse-voice',
    label: 'Chimes + voice',
    hint: 'The same sound, with a few sparse spoken cues.',
  },
  {
    id: 'silent',
    label: 'Silent',
    hint: 'No sound at all; the breath halo keeps the pace.',
  },
];

const INTENTION_SUGGESTIONS: readonly string[] = [
  'Stay with the breath at the navel',
  'Let the shoulders soften',
  'Follow the warmth in the palms',
];

/** The choices the module recommends when the card is skipped. */
export function thresholdDefaults(module: CourseModule): ThresholdSettings {
  return {
    context: module.recommendedContext[0] ?? 'baseline',
    intention: '',
    audioMode: 'chimes-only',
    showEnergyOverlay: true,
  };
}

/** "today" / "yesterday" / "3 days ago" for the anchor reminder. */
function anchorAge(daysAgo: number): string {
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  return `${daysAgo} days ago`;
}

export function ThresholdModal({
  module,
  previousAnchor,
  initialContext,
  initialIntention = '',
  initialAudioMode = 'chimes-only',
  initialShowEnergyOverlay = true,
  onStart,
  onSkip,
}: ThresholdModalProps) {
  const [context, setContext] = useState<PracticeContext>(
    () => initialContext ?? module.recommendedContext[0] ?? 'baseline',
  );
  const [intention, setIntention] = useState(initialIntention);
  const [audioMode, setAudioMode] = useState<QigongAudioMode>(initialAudioMode);
  const [showEnergyOverlay, setShowEnergyOverlay] = useState(initialShowEnergyOverlay);
  const [anchor] = useState<RecallAnchorInfo | null>(() => {
    if (previousAnchor !== undefined) return previousAnchor;
    return loadRecallAnchor(Date.now()) ?? null;
  });

  const audioHint = AUDIO_OPTIONS.find((option) => option.id === audioMode)?.hint ?? '';
  const showAnchor = isBaselineContext(context) && anchor !== null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onStart({
      context,
      intention: intention.trim(),
      audioMode,
      showEnergyOverlay,
    });
  };

  return (
    <div className="sanctuary-root qg-modal-layer">
      <div
        className="qg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qg-threshold-title"
        aria-describedby="qg-threshold-desc"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onSkip();
          }
        }}
      >
        <header className="qg-modal-head">
          <div className="qg-modal-heading">
            <p className="qg-eyebrow">Threshold</p>
            <h2 id="qg-threshold-title" className="qg-title">
              Before you begin
            </h2>
            <p id="qg-threshold-desc" className="qg-sub">
              {module.title} · {module.subtitle}
            </p>
          </div>
          <button type="button" className="qg-btn qg-btn--quiet" onClick={onSkip}>
            Skip
          </button>
        </header>

        <form className="qg-modal-body" onSubmit={submit}>
          <p className="qg-hint">{module.framingText}</p>

          <div className="qg-field">
            <p className="qg-label" id="qg-context-label">
              Context
            </p>
            <div className="qg-contexts" role="group" aria-labelledby="qg-context-label">
              {CONTEXT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="qg-choice"
                  aria-pressed={context === option.id}
                  onClick={() => setContext(option.id)}
                >
                  <strong>{option.label}</strong>
                  <span>{option.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {showAnchor && anchor && (
            <div className="qg-anchor">
              <p className="qg-label">Your last sacramental anchor</p>
              <p className="qg-anchor-quote">“{anchor.anchor}”</p>
              <p className="qg-anchor-meta">
                Set {anchorAge(anchor.daysAgo)} — let it find you again today.
              </p>
            </div>
          )}

          <div className="qg-field">
            <label className="qg-label" htmlFor="qg-intention">
              Intention
            </label>
            <input
              id="qg-intention"
              className="qg-input"
              type="text"
              value={intention}
              maxLength={280}
              placeholder="One line — what are you listening for?"
              onChange={(event) => setIntention(event.target.value)}
            />
            <div className="qg-suggests">
              {INTENTION_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="qg-suggest"
                  onClick={() => setIntention(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div className="qg-field">
            <p className="qg-label" id="qg-audio-label">
              Sound
            </p>
            <div className="qg-seg" role="group" aria-labelledby="qg-audio-label">
              {AUDIO_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={audioMode === option.id}
                  onClick={() => setAudioMode(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="qg-hint">{audioHint}</p>
          </div>

          <label className="qg-switch">
            <input
              type="checkbox"
              checked={showEnergyOverlay}
              onChange={(event) => setShowEnergyOverlay(event.target.checked)}
            />
            <span className="qg-switch-text">
              <span className="qg-switch-title">Subtle-body overlay</span>
              <span className="qg-switch-desc">
                Soft light at the Dan Tian, palms and soles; the orbit travels with the breath.
              </span>
            </span>
          </label>

          <footer className="qg-modal-foot">
            <span className="qg-meta">~{module.estimatedMinutes} min</span>
            <button type="button" className="qg-btn qg-btn--quiet" onClick={onSkip}>
              Not now
            </button>
            <button type="submit" className="qg-btn qg-btn--primary">
              Begin practice
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
