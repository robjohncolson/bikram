import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import defaultOverridesJson from '../data/timeline-overrides.json';
import { poses } from '../data';
import {
  clipSeconds,
  compileClassTimeline,
  createClassAudioEngine,
  detectTimelineOverlaps,
  snapshotAt,
  validateOverrides,
} from '../pacer';
import type {
  ClassAudioEngine,
  PoseTimelineOverride,
  TimelineEvent,
  TimelineOverrides,
} from '../pacer';
import { PoseMotion } from '../components/PoseMotion';
import './TimelineEditor.css';

function fmtTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function TimelineEditor() {
  const [poseOrder, setPoseOrder] = useState(1);
  const [pace, setPace] = useState<6 | 4>(6);
  const [zoom, setZoom] = useState<8 | 12 | 18>(12);
  const [overrides, setOverrides] = useState<TimelineOverrides>(() =>
    validateOverrides(defaultOverridesJson),
  );
  const [playheadSec, setPlayheadSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedSegIdx, setSelectedSegIdx] = useState<number | null>(null);
  const [pinText, setPinText] = useState('');
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const engineRef = useRef<ClassAudioEngine | null>(null);

  const pose = useMemo(
    () => poses.find((p) => p.order === poseOrder) ?? poses[0],
    [poseOrder],
  );

  const singleProgram = useMemo(
    () => ({
      id: 'editor',
      name: pose.englishName,
      blurb: '',
      items: [{ order: pose.order }],
    }),
    [pose],
  );

  const timeline = useMemo(
    () =>
      compileClassTimeline(singleProgram, {
        beatsPerBar: pace,
        overrides,
      }),
    [singleProgram, pace, overrides],
  );

  const poseLengthSec = timeline.poses[0]?.endSec ?? 60;
  const poseTimeline = timeline.poses[0];
  const poseEvents = useMemo(
    () => timeline.events.filter((e) => e.poseIdx === 0 && e.text !== undefined),
    [timeline.events],
  );
  const overlaps = useMemo(() => {
    const raw = detectTimelineOverlaps({
      ...timeline,
      events: timeline.events.filter((e) => e.poseIdx === 0),
    });
    return raw;
  }, [timeline]);

  const overlappingIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of overlaps) {
      set.add(o.firstId);
      set.add(o.secondId);
    }
    return set;
  }, [overlaps]);

  const selectedEvent: TimelineEvent | undefined = useMemo(
    () => poseEvents.find((e) => e.id === selectedEventId),
    [poseEvents, selectedEventId],
  );

  const selectedSeg =
    selectedSegIdx !== null ? poseTimeline?.segments[selectedSegIdx] : undefined;

  const currentPoseOv: PoseTimelineOverride = overrides[pose.id] ?? {};

  const mutedCues = useMemo(
    () => (currentPoseOv.cues ?? []).filter((c) => c.disabled),
    [currentPoseOv.cues],
  );

  const authoredPool = useMemo(() => {
    const all = [...pose.setup, ...pose.cues, pose.breath].filter(Boolean);
    const activeTexts = new Set(poseEvents.map((e) => e.text));
    return [...new Set(all)].filter((t) => !activeTexts.has(t));
  }, [pose, poseEvents]);

  useEffect(() => {
    const engine = createClassAudioEngine({
      onComplete: () => setPlaying(false),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const engine = engineRef.current;
      if (engine) {
        const sec = engine.currentSeconds();
        if (sec >= poseLengthSec) {
          engine.stop();
          setPlaying(false);
          setPlayheadSec(poseLengthSec);
          return;
        }
        setPlayheadSec(sec);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, poseLengthSec]);

  const stopAudition = useCallback(() => {
    engineRef.current?.stop();
    setPlaying(false);
  }, []);

  const playFrom = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(poseLengthSec - 0.1, sec));
      setPlayheadSec(clamped);
      engineRef.current?.start(timeline, clamped);
      setPlaying(true);
    },
    [poseLengthSec, timeline],
  );

  const togglePlay = useCallback(() => {
    if (playing) {
      stopAudition();
    } else {
      playFrom(playheadSec >= poseLengthSec - 0.5 ? 0 : playheadSec);
    }
  }, [playing, stopAudition, playFrom, playheadSec, poseLengthSec]);

  const updatePoseOv = useCallback(
    (updater: (prev: PoseTimelineOverride) => PoseTimelineOverride) => {
      setOverrides((prev) => {
        const nextPose = updater(prev[pose.id] ?? {});
        const next = { ...prev };
        if (
          !nextPose.segments?.length &&
          !nextPose.cues?.length &&
          !nextPose.addedCues?.length
        ) {
          delete next[pose.id];
        } else {
          next[pose.id] = nextPose;
        }
        return next;
      });
      setSaveMsg(null);
    },
    [pose.id],
  );

  const nudgeCue = useCallback(
    (ev: TimelineEvent, nextSec: number) => {
      if (!ev.text) return;
      const clamped = Math.max(0, Math.min(Math.max(0, poseLengthSec - 0.5), Math.round(nextSec * 10) / 10));
      if (ev.id.includes('-add')) {
        const addIdx = Number(ev.id.split('-add')[1]);
        updatePoseOv((prev) => {
          const added = [...(prev.addedCues ?? [])];
          if (added[addIdx]) added[addIdx] = { ...added[addIdx], atSec: clamped };
          return { ...prev, addedCues: added };
        });
        return;
      }
      const text = ev.text;
      updatePoseOv((prev) => {
        const cues = [...(prev.cues ?? [])];
        const i = cues.findIndex((c) => c.text === text && !c.disabled);
        if (i >= 0) cues[i] = { ...cues[i], atSec: clamped };
        else cues.push({ text, atSec: clamped });
        return { ...prev, cues };
      });
    },
    [poseLengthSec, updatePoseOv],
  );

  const muteCue = useCallback(
    (ev: TimelineEvent) => {
      if (!ev.text) return;
      if (ev.id.includes('-add')) {
        const addIdx = Number(ev.id.split('-add')[1]);
        updatePoseOv((prev) => ({
          ...prev,
          addedCues: (prev.addedCues ?? []).filter((_, i) => i !== addIdx),
        }));
        setSelectedEventId(null);
        return;
      }
      const text = ev.text;
      updatePoseOv((prev) => {
        const cues = [...(prev.cues ?? []).filter((c) => c.text !== text)];
        cues.push({ text, disabled: true });
        return { ...prev, cues };
      });
      setSelectedEventId(null);
    },
    [updatePoseOv],
  );

  const restoreCue = useCallback(
    (text: string) => {
      updatePoseOv((prev) => ({
        ...prev,
        cues: (prev.cues ?? []).filter((c) => !(c.text === text && c.disabled)),
      }));
    },
    [updatePoseOv],
  );

  const adjustSegment = useCallback(
    (segIdx: number, field: 'seconds' | 'entrySec', delta: number) => {
      const seg = poseTimeline?.segments[segIdx];
      if (!seg) return;
      const curEntry = seg.entryEndSec - seg.startSec;
      const curHold = seg.endSec - seg.entryEndSec;
      const nextVal =
        field === 'entrySec'
          ? Math.max(0, curEntry + delta)
          : Math.max(seg.breathSec, curHold + delta);

      updatePoseOv((prev) => {
        const list = [...(prev.segments ?? [])];
        const existingIdx = list.findIndex((s) => s.index === segIdx);
        const updated =
          existingIdx >= 0
            ? { ...list[existingIdx], [field]: nextVal }
            : { index: segIdx, [field]: nextVal };
        if (existingIdx >= 0) list[existingIdx] = updated;
        else list.push(updated);
        return { ...prev, segments: list };
      });
    },
    [poseTimeline, updatePoseOv],
  );

  const pinCueAtPlayhead = useCallback(() => {
    if (!pinText) return;
    const at = Math.round(playheadSec * 10) / 10;
    updatePoseOv((prev) => ({
      ...prev,
      addedCues: [...(prev.addedCues ?? []), { atSec: at, text: pinText }],
    }));
    setPinText('');
  }, [pinText, playheadSec, updatePoseOv]);

  const resetPose = useCallback(() => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[pose.id];
      return next;
    });
    setSelectedEventId(null);
    setSelectedSegIdx(null);
    setSaveMsg('Reset pose overrides (unsaved)');
  }, [pose.id]);

  const saveToRepo = useCallback(async () => {
    try {
      const res = await fetch('/api/__editor/overrides', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(overrides),
      });
      if (res.ok) setSaveMsg('Saved to src/data/timeline-overrides.json');
      else setSaveMsg('Save endpoint only runs in npm run dev — use Copy JSON.');
    } catch {
      setSaveMsg('Could not reach dev save endpoint — use Copy JSON.');
    }
  }, [overrides]);

  const copyJson = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(overrides, null, 2));
      setSaveMsg('Copied overrides JSON');
    } catch {
      setSaveMsg('Clipboard blocked');
    }
  }, [overrides]);

  const snap = useMemo(() => snapshotAt(timeline, playheadSec), [timeline, playheadSec]);
  const canvasWidth = Math.max(700, Math.ceil(poseLengthSec * zoom) + 40);
  const ticks: number[] = [];
  for (let t = 0; t <= poseLengthSec; t += pace) ticks.push(t);

  return (
    <div className="page container te-page">
      <header className="te-header">
        <div className="te-title-group">
          <p className="eyebrow">Dev Workbench · Unlisted</p>
          <h1 className="te-title">Speech Cue &amp; Timing Map Editor</h1>
        </div>
        <div className="te-toolbar">
          <select
            className="te-select"
            aria-label="Choose posture"
            value={poseOrder}
            onChange={(e) => {
              stopAudition();
              setPoseOrder(Number(e.target.value));
              setPlayheadSec(0);
              setSelectedEventId(null);
              setSelectedSegIdx(null);
            }}
          >
            {poses.map((p) => (
              <option key={p.id} value={p.order}>
                {p.order}. {p.englishName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="te-btn"
            aria-pressed={pace === 6}
            onClick={() => {
              stopAudition();
              setPace(6);
            }}
          >
            6·6
          </button>
          <button
            type="button"
            className="te-btn"
            aria-pressed={pace === 4}
            onClick={() => {
              stopAudition();
              setPace(4);
            }}
          >
            4·4
          </button>
          <button type="button" className="te-btn te-btn-primary" onClick={togglePlay}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="te-btn" onClick={() => void saveToRepo()}>
            Save to repo
          </button>
          <button type="button" className="te-btn" onClick={() => void copyJson()}>
            Copy JSON
          </button>
          <button type="button" className="te-btn" onClick={resetPose}>
            Reset pose
          </button>
        </div>
      </header>

      {saveMsg && <p className="te-toast">{saveMsg}</p>}
      {overlaps.length > 0 && (
        <p className="te-overlap-warn">
          {overlaps.length} spoken cue overlap{overlaps.length === 1 ? '' : 's'} detected — nudge or mute highlighted blocks below.
        </p>
      )}

      <div className="te-top-grid">
        <section className="card te-preview">
          {snap.figureMotion && (
            <PoseMotion
              motion={snap.figureMotion}
              size={180}
              showStages={false}
              frame={snap.figureFrame?.frame}
              renderer="rig"
              pose={snap.figurePose}
              breath={
                snap.segment.phase === 'pulse'
                  ? undefined
                  : { phase: snap.segment.phase, seconds: snap.segment.barSec }
              }
              breathProgress={snap.segment.phase === 'pulse' ? undefined : snap.segment.phaseProgress}
            />
          )}
          <span className="te-playhead-readout">
            {fmtTime(playheadSec)} / {fmtTime(poseLengthSec)}
          </span>
          <span className="te-status-line">
            {snap.segment.label || 'Hold'} · {snap.segment.phase}
          </span>
        </section>

        <section className="card te-inspector">
          {selectedEvent ? (
            <>
              <h2>Selected cue · {selectedEvent.kind}</h2>
              <p className="te-cue-text">{selectedEvent.text}</p>
              <p className="te-status-line">
                {fmtTime(selectedEvent.atSec)} → {fmtTime(selectedEvent.endSec)} (clip {clipSeconds(selectedEvent.text ?? '').toFixed(1)}s)
              </p>
              <div className="te-controls-row">
                <button type="button" className="te-btn" onClick={() => nudgeCue(selectedEvent, selectedEvent.atSec - 6)}>
                  −6s
                </button>
                <button type="button" className="te-btn" onClick={() => nudgeCue(selectedEvent, selectedEvent.atSec - 1)}>
                  −1s
                </button>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={poseLengthSec}
                  className="te-num"
                  aria-label="Cue start seconds"
                  value={selectedEvent.atSec}
                  onChange={(e) => nudgeCue(selectedEvent, Number(e.target.value))}
                />
                <button type="button" className="te-btn" onClick={() => nudgeCue(selectedEvent, selectedEvent.atSec + 1)}>
                  +1s
                </button>
                <button type="button" className="te-btn" onClick={() => nudgeCue(selectedEvent, selectedEvent.atSec + 6)}>
                  +6s
                </button>
                <button type="button" className="te-btn" onClick={() => playFrom(Math.max(0, selectedEvent.atSec - 1))}>
                  Play from here
                </button>
                <button type="button" className="te-btn" onClick={() => muteCue(selectedEvent)}>
                  Mute
                </button>
              </div>
            </>
          ) : selectedSeg ? (
            <>
              <h2>Selected segment · {selectedSeg.label || 'Hold'}</h2>
              <p className="te-status-line">
                Entry {Math.round(selectedSeg.entryEndSec - selectedSeg.startSec)}s · Hold{' '}
                {Math.round(selectedSeg.endSec - selectedSeg.entryEndSec)}s · Breath {selectedSeg.breathSec}s
              </p>
              <div className="te-controls-row">
                <button type="button" className="te-btn" onClick={() => adjustSegment(selectedSeg.index, 'seconds', -selectedSeg.breathSec)}>
                  Hold −1 breath
                </button>
                <button type="button" className="te-btn" onClick={() => adjustSegment(selectedSeg.index, 'seconds', selectedSeg.breathSec)}>
                  Hold +1 breath
                </button>
                <button type="button" className="te-btn" onClick={() => adjustSegment(selectedSeg.index, 'entrySec', -selectedSeg.breathSec)}>
                  Entry −1 breath
                </button>
                <button type="button" className="te-btn" onClick={() => adjustSegment(selectedSeg.index, 'entrySec', selectedSeg.breathSec)}>
                  Entry +1 breath
                </button>
              </div>
            </>
          ) : (
            <>
              <h2>Inspector</h2>
              <p className="te-status-line">
                Click any segment block or spoken cue block below to adjust its timing, audition it, or mute it. Click the ruler to scrub the playhead.
              </p>
            </>
          )}

          {authoredPool.length > 0 && (
            <div className="te-add-row">
              <select
                className="te-select"
                aria-label="Pin authored cue"
                value={pinText}
                onChange={(e) => setPinText(e.target.value)}
              >
                <option value="">Pin authored cue at {fmtTime(playheadSec)}…</option>
                {authoredPool.map((line) => (
                  <option key={line} value={line}>
                    {line.slice(0, 72)}
                  </option>
                ))}
              </select>
              <button type="button" className="te-btn" disabled={!pinText} onClick={pinCueAtPlayhead}>
                + Pin cue
              </button>
            </div>
          )}

          {mutedCues.length > 0 && (
            <div className="te-muted-list">
              <p className="eyebrow">Muted cues</p>
              {mutedCues.map((m) => (
                <div key={m.text} className="te-muted-item">
                  <span>{m.text}</span>
                  <button type="button" className="te-btn" onClick={() => restoreCue(m.text)}>
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card te-timeline-card">
        <div className="te-timeline-head">
          <h2>Timeline ({Math.round(poseLengthSec)}s total)</h2>
          <div className="te-controls-row">
            {([8, 12, 18] as const).map((z) => (
              <button
                key={z}
                type="button"
                className="te-btn"
                aria-pressed={zoom === z}
                onClick={() => setZoom(z)}
              >
                {z} px/s
              </button>
            ))}
          </div>
        </div>

        <div className="te-scroll">
          <div className="te-canvas" style={{ width: canvasWidth }}>
            <div
              className="te-ruler"
              role="slider"
              aria-label="Scrub playhead"
              aria-valuemin={0}
              aria-valuemax={poseLengthSec}
              aria-valuenow={Math.round(playheadSec)}
              tabIndex={0}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const sec = Math.max(0, Math.min(poseLengthSec, (e.clientX - rect.left) / zoom));
                setPlayheadSec(sec);
                if (playing) playFrom(sec);
              }}
            >
              {ticks.map((t) => (
                <span
                  key={t}
                  className="te-tick"
                  data-breath={t % (pace * 2) === 0 ? '' : undefined}
                  style={{ left: t * zoom }}
                >
                  {t}s
                </span>
              ))}
            </div>

            <div className="te-lane" aria-label="Segments lane">
              {poseTimeline?.segments.map((seg) => {
                const width = Math.max(24, (seg.endSec - seg.startSec) * zoom);
                const entryWidth = Math.max(0, (seg.entryEndSec - seg.startSec) * zoom);
                return (
                  <button
                    key={seg.index}
                    type="button"
                    className="te-seg-block"
                    data-selected={selectedSegIdx === seg.index ? 'true' : undefined}
                    style={{ left: seg.startSec * zoom, width }}
                    onClick={() => {
                      setSelectedSegIdx(seg.index);
                      setSelectedEventId(null);
                    }}
                  >
                    {entryWidth > 0 && <span className="te-seg-entry" style={{ width: entryWidth }} />}
                    <span>{seg.label || seg.kind}</span>
                  </button>
                );
              })}
            </div>

            <div className="te-lane te-lane-cues" aria-label="Spoken cues lane">
              {poseEvents.map((ev) => {
                const width = Math.max(20, (ev.endSec - ev.atSec) * zoom);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className="te-cue-block"
                    data-kind={ev.kind}
                    data-overlap={overlappingIds.has(ev.id) ? 'true' : undefined}
                    data-selected={selectedEventId === ev.id ? 'true' : undefined}
                    style={{ left: ev.atSec * zoom, width }}
                    title={`${fmtTime(ev.atSec)} — ${ev.text}`}
                    onClick={() => {
                      setSelectedEventId(ev.id);
                      setSelectedSegIdx(null);
                    }}
                  >
                    {ev.text}
                  </button>
                );
              })}
            </div>

            <div className="te-playhead" style={{ left: playheadSec * zoom }} aria-hidden="true" />
          </div>
        </div>
      </section>
    </div>
  );
}
