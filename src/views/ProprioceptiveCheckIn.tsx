import { useState } from 'react';
import type { Pose } from '../data';
import { amendLastClass, loadJournal, saveJournal } from '../trainer';
import type { CheckInTag, PoseCheckInNote } from '../trainer';
import './ProprioceptiveCheckIn.css';

interface DraftEntry {
  poseId: string;
  tag: CheckInTag;
  note: string;
}

/**
 * Lightweight post-flow check-in: tag 1–2 postures that felt restricted or
 * unstable and save a short alignment note to highlight before the next class.
 */
export function ProprioceptiveCheckIn({
  poses,
  onSaved,
}: {
  poses: Pose[];
  onSaved?: (saved: PoseCheckInNote[]) => void;
}) {
  const selectable = poses.filter((p) => p.category !== 'breathing' && p.id !== 'savasana' && p.id !== 'situp');
  const pool = selectable.length > 0 ? selectable : poses;
  const [selected, setSelected] = useState<DraftEntry[]>([]);
  const [saved, setSaved] = useState<PoseCheckInNote[] | null>(null);

  if (pool.length === 0) return null;

  const togglePose = (pose: Pose) => {
    setSelected((cur) => {
      const idx = cur.findIndex((item) => item.poseId === pose.id);
      if (idx >= 0) return cur.filter((_, i) => i !== idx);
      if (cur.length >= 2) return [cur[1], { poseId: pose.id, tag: 'restricted', note: '' }];
      return [...cur, { poseId: pose.id, tag: 'restricted', note: '' }];
    });
  };

  const setTag = (poseId: string, tag: CheckInTag) => {
    setSelected((cur) => cur.map((item) => (item.poseId === poseId ? { ...item, tag } : item)));
  };

  const setNote = (poseId: string, note: string) => {
    setSelected((cur) => cur.map((item) => (item.poseId === poseId ? { ...item, note: note.slice(0, 240) } : item)));
  };

  const save = () => {
    if (selected.length === 0) return;
    const checkIn: PoseCheckInNote[] = selected.map((item) => ({
      poseId: item.poseId,
      tag: item.tag,
      note: item.note.trim(),
    }));
    const journal = loadJournal();
    const ok = amendLastClass(journal, { checkIn }) && saveJournal(journal);
    if (ok) {
      setSaved(checkIn);
      onSaved?.(checkIn);
    }
  };

  const byId = new Map(pool.map((p) => [p.id, p]));

  return (
    <section className="card pci" aria-label="Post-session proprioceptive check-in">
      <div className="pci-head">
        <p className="eyebrow">Proprioceptive check-in</p>
        <h4 className="pci-title">Log 1–2 postures to refine next time</h4>
        <p className="text-soft pci-sub">
          Tag anything that felt restricted or unstable and leave a quick alignment reminder.
        </p>
      </div>

      {saved ? (
        <div className="pci-saved">
          <p className="pci-saved-msg">Saved for your next practice:</p>
          <ul className="pci-saved-list">
            {saved.map((item) => {
              const p = byId.get(item.poseId);
              return (
                <li key={item.poseId}>
                  <strong>{p ? `${p.order}. ${p.englishName}` : item.poseId}</strong>{' '}
                  <span className="pill" data-tag={item.tag}>{item.tag}</span>
                  {item.note && <span className="text-soft"> — {item.note}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <>
          <div className="pci-chips" role="group" aria-label="Select up to two postures">
            {pool.map((p) => {
              const isPicked = selected.some((s) => s.poseId === p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  className="pci-chip"
                  aria-pressed={isPicked}
                  onClick={() => togglePose(p)}
                >
                  <span className="pci-chip-num">{p.order}</span>
                  <span>{p.englishName}</span>
                </button>
              );
            })}
          </div>

          {selected.length > 0 && (
            <div className="pci-forms">
              {selected.map((entry) => {
                const pose = byId.get(entry.poseId);
                if (!pose) return null;
                const suggestions = [
                  pose.alignment?.groundingAnchor,
                  pose.alignment?.antagonistEngagement,
                  pose.alignment?.jointGuardrail,
                ].filter((s): s is string => Boolean(s));

                return (
                  <div key={pose.id} className="pci-form">
                    <div className="pci-form-head">
                      <span className="pci-form-name">
                        {pose.order} · {pose.englishName}
                      </span>
                      <div className="pci-tags" role="group" aria-label={`Tag for ${pose.englishName}`}>
                        {(['restricted', 'unstable'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            className="pci-tag"
                            aria-pressed={entry.tag === t}
                            onClick={() => setTag(pose.id, t)}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      className="pci-input"
                      value={entry.note}
                      maxLength={240}
                      placeholder="Quick alignment cue for next session (e.g., anchor standing heel first)"
                      aria-label={`Alignment note for ${pose.englishName}`}
                      onChange={(e) => setNote(pose.id, e.target.value)}
                    />
                    {suggestions.length > 0 && (
                      <div className="pci-suggestions">
                        {suggestions.slice(0, 2).map((s, i) => (
                          <button
                            key={i}
                            type="button"
                            className="pci-suggest"
                            onClick={() => setNote(pose.id, s)}
                          >
                            Use cue: {s.length > 68 ? `${s.slice(0, 65)}…` : s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="pci-actions">
            <button
              type="button"
              className="pc-btn pc-btn-primary"
              disabled={selected.length === 0}
              onClick={save}
            >
              Save check-in ({selected.length}/2)
            </button>
          </div>
        </>
      )}
    </section>
  );
}
