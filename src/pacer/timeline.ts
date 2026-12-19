import type { BreathCadence, Pose, PoseMotion, PoseSegment } from '../data';
import { getPose, poses } from '../data';
import defaultOverridesJson from '../data/timeline-overrides.json';
import { clipSeconds } from './clips';
import type { CueEvent, CueLayer, PoseTrack } from './cues';
import { CLOSING_LINE, CLOSING_SECONDS, buildPoseTrack, cueLayer } from './cues';
import type { FigureFrame, FigurePose, FigureSegment, FrameStep } from './figure';
import { figureFrameAt, figurePlan, figurePoseAt, planEnd, segmentTimeline } from './figure';
import type { PoseTimelineOverride, TimelineOverrides } from './overrides';
import { quantizeBeats } from './grid';
import type { ClassProgram } from './programs';
import { programPoses } from './programs';

export interface TimelineSegment {
  index: number;
  label: string;
  kind: PoseSegment['kind'];
  startSec: number;
  endSec: number;
  entryEndSec: number;
  barSec: number;
  breathSec: number;
  breaths: number;
  pacer?: PoseSegment['pacer'];
  cadence?: BreathCadence;
  figureSeg?: FigureSegment;
  figureSteps?: FrameStep[];
}

export interface TimelinePose {
  index: number;
  pose: Pose;
  track: PoseTrack;
  startSec: number;
  endSec: number;
  segments: TimelineSegment[];
  /** Hidden remedial vault rig sheet id (e.g. `remedial:virasana`) when playing a remedial session */
  remedialRigId?: string;
  /** Short reason why this posture was prescribed in a remedial session */
  remedialReason?: string;
}

export type TimelineEventKind = CueEvent['kind'] | 'chime' | 'closing';

export interface TimelineEvent {
  id: string;
  atSec: number;
  endSec: number;
  kind: TimelineEventKind;
  text?: string;
  layer?: CueLayer;
  chime?: 'change' | 'rest' | 'set' | 'end';
  poseIdx: number;
  segIdx: number;
}

export interface ClassTimeline {
  program: ClassProgram;
  beatsPerBar: number;
  poses: TimelinePose[];
  events: TimelineEvent[];
  closingPose: Pose;
  closingStartSec: number;
  closingEndSec: number;
  closingFigureSeg?: FigureSegment;
  closingFigureSteps?: FrameStep[];
  totalSec: number;
}

export interface CompileTimelineOptions {
  beatsPerBar?: number;
  guides?: boolean;
  rotation?: number;
  overrides?: TimelineOverrides;
}

export interface ClassSnapshot {
  mode: 'active' | 'closing' | 'complete';
  seconds: number;
  totalSec: number;
  progress: number;
  poseIdx: number;
  poseCount: number;
  pose: Pose;
  nextPose?: Pose;
  previousPose?: Pose;
  poseStartSec: number;
  poseEndSec: number;
  poseRemainingSec: number;
  segment: {
    index: number;
    label: string;
    kind: PoseSegment['kind'];
    startSec: number;
    endSec: number;
    remainingSec: number;
    entering: boolean;
    breathIndex: number;
    breathCount: number;
    barSec: number;
    beatInBar: number;
    phase: 'inhale' | 'exhale' | 'pulse';
    phaseProgress: number;
    pulseActive: boolean;
    cadence?: BreathCadence;
  };
  activeCaption?: string;
  activeLayer?: CueLayer;
  figureMotion?: PoseMotion;
  figureFrame?: FigureFrame;
  figurePose?: FigurePose;
  remedialRigId?: string;
  remedialReason?: string;
}

function findPoseIdx(list: TimelinePose[], sec: number): number {
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].startSec <= sec) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function findSegIdx(segs: TimelineSegment[], sec: number): number {
  for (let i = 0; i < segs.length; i++) {
    if (sec < segs[i].endSec) return i;
  }
  return Math.max(0, segs.length - 1);
}

function applySegmentOverrides(
  baseTrack: PoseTrack,
  segOverrides: PoseTimelineOverride['segments'],
): { spans: PoseTrack['spans']; events: PoseTrack['events']; totalBeats: number } {
  if (!segOverrides?.length) {
    return { spans: baseTrack.spans, events: baseTrack.events, totalBeats: baseTrack.totalBeats };
  }
  const byIndex = new Map(segOverrides.map((s) => [s.index, s]));
  const breath = baseTrack.breathBeats;
  const oldSpans = baseTrack.spans;
  const newSpans: PoseTrack['spans'] = [];
  let cursor = 0;

  for (let i = 0; i < oldSpans.length; i++) {
    const old = oldSpans[i];
    const ov = byIndex.get(i);
    const oldEntry = old.entryBeats;
    const oldHold = Math.max(breath, old.endBeat - old.startBeat - oldEntry);
    const entryBeats =
      ov?.entrySec !== undefined
        ? ov.entrySec <= 0
          ? 0
          : quantizeBeats(ov.entrySec, breath)
        : oldEntry;
    const holdBeats = ov?.seconds !== undefined ? quantizeBeats(ov.seconds, breath) : oldHold;
    const len = entryBeats + holdBeats;
    newSpans.push({ ...old, startBeat: cursor, endBeat: cursor + len, entryBeats });
    cursor += len;
  }

  const totalBeats = cursor;
  const newEvents: PoseTrack['events'] = [];
  for (const ev of baseTrack.events) {
    if (ev.kind === 'warn') continue;
    const oldIdx = Math.max(
      0,
      oldSpans.findIndex((sp) => ev.atBeat < sp.endBeat),
    );
    const oldSp = oldSpans[oldIdx];
    const newSp = newSpans[oldIdx];
    if (ev.kind === 'segment') {
      // Preserve distance before the closing boundary of its segment
      const distFromEnd = oldSp.endBeat - ev.atBeat;
      const atBeat = Math.max(newSp.startBeat + 1, newSp.endBeat - distFromEnd);
      newEvents.push({ ...ev, atBeat });
    } else {
      const offsetInSeg = ev.atBeat - oldSp.startBeat;
      const atBeat = Math.min(newSp.endBeat - 1, newSp.startBeat + Math.max(0, offsetInSeg));
      newEvents.push({ ...ev, atBeat });
    }
  }
  if (totalBeats >= 12) {
    for (let i = 3; i >= 1; i--) newEvents.push({ atBeat: totalBeats - i, kind: 'warn' });
  }
  newEvents.sort((a, b) => a.atBeat - b.atBeat);
  return { spans: newSpans, events: newEvents, totalBeats };
}

/**
 * Compile an entire Bikram program + final 2-minute Savasana onto a single
 * continuous canonical clock (60 BPM reference: 1 beat = 1.0 real second).
 * Every pose, segment, audio cue, chime, breath ring phase, and 3D rig curve
 * derives from this single immutable timeline.
 */
export function compileClassTimeline(
  program: ClassProgram,
  opts: CompileTimelineOptions = {},
): ClassTimeline {
  const beatsPerBar = opts.beatsPerBar ?? 6;
  const overrides = opts.overrides ?? (defaultOverridesJson as TimelineOverrides);
  const list = programPoses(program);
  const timelinePoses: TimelinePose[] = [];
  const events: TimelineEvent[] = [];

  let cursor = 0;
  let prevEnd: { motion: PoseMotion; stage?: number } | undefined;

  list.forEach((pose, idx) => {
    const baseTrack = buildPoseTrack(pose, 60, {
      beatsPerBar,
      guides: opts.guides ?? true,
      rotation: opts.rotation ?? 0,
    });
    const poseOv = overrides[pose.id];
    const patched = applySegmentOverrides(baseTrack, poseOv?.segments);
    const track: PoseTrack = {
      ...baseTrack,
      spans: patched.spans,
      events: patched.events,
      totalBeats: patched.totalBeats,
    };

    const plan = figurePlan(pose, {
      track,
      beatSeconds: 1,
      leadBeats: track.barBeats,
      clipSeconds,
      previous: prevEnd?.motion,
      previousStage: prevEnd?.stage,
    });
    prevEnd = planEnd(pose) ?? prevEnd;

    const startSec = cursor;
    const endSec = cursor + track.totalBeats;
    const poseLen = track.totalBeats;

    const segments: TimelineSegment[] = track.spans.map((span, segIdx) => {
      const segStart = startSec + span.startBeat;
      const segEnd = startSec + span.endBeat;
      const segMeta = pose.segments?.[segIdx];
      const figureSeg = plan?.segments[segIdx];
      const figureSteps =
        figureSeg?.kind === 'stages' ? segmentTimeline(figureSeg, segEnd - segStart) : undefined;
      return {
        index: segIdx,
        label: segMeta?.label ?? '',
        kind: (segMeta?.kind ?? span.kind) as PoseSegment['kind'],
        startSec: segStart,
        endSec: segEnd,
        entryEndSec: segStart + span.entryBeats,
        barSec: track.barBeats,
        breathSec: track.breathBeats,
        breaths: Math.max(1, Math.round((span.endBeat - span.startBeat) / track.breathBeats)),
        pacer: segMeta?.pacer,
        cadence: pose.breathCadence,
        figureSeg,
        figureSteps,
      };
    });

    if (idx > 0) {
      events.push({
        id: `p${idx}-chime`,
        atSec: startSec,
        endSec: startSec,
        kind: 'chime',
        chime: 'change',
        poseIdx: idx,
        segIdx: 0,
      });
    }

    const cueOvQueue = new Map<string, { atSec?: number; disabled?: boolean }[]>();
    if (poseOv?.cues) {
      for (const c of poseOv.cues) {
        const arr = cueOvQueue.get(c.text) ?? [];
        arr.push({ atSec: c.atSec, disabled: c.disabled });
        cueOvQueue.set(c.text, arr);
      }
    }

    track.events.forEach((ev, evIdx) => {
      const rawAt = startSec + ev.atBeat;
      const segIdx = Math.max(
        0,
        track.spans.findIndex((sp) => ev.atBeat < sp.endBeat),
      );
      if (ev.kind === 'warn') {
        events.push({
          id: `p${idx}-e${evIdx}`,
          atSec: rawAt,
          endSec: rawAt,
          kind: 'warn',
          poseIdx: idx,
          segIdx,
        });
        return;
      }

      const ovList = ev.text ? cueOvQueue.get(ev.text) : undefined;
      const ov = ovList?.length ? ovList.shift() : undefined;
      if (ov?.disabled) return;

      const defaultAt = ev.kind === 'announce' && idx > 0 ? rawAt + 0.6 : rawAt;
      const atSec =
        typeof ov?.atSec === 'number'
          ? startSec + Math.max(0, Math.min(Math.max(0, poseLen - 0.5), ov.atSec))
          : defaultAt;
      const relAt = atSec - startSec;
      const resolvedSegIdx = Math.max(
        0,
        track.spans.findIndex((sp) => relAt < sp.endBeat),
      );
      const dur = ev.text ? clipSeconds(ev.text) : 0;
      events.push({
        id: `p${idx}-e${evIdx}`,
        atSec,
        endSec: atSec + dur,
        kind: ev.kind,
        text: ev.text,
        layer: ev.layer,
        chime: ev.chime,
        poseIdx: idx,
        segIdx: resolvedSegIdx,
      });
    });

    if (poseOv?.addedCues) {
      poseOv.addedCues.forEach((ac, acIdx) => {
        const clampedRel = Math.max(0, Math.min(Math.max(0, poseLen - 0.5), ac.atSec));
        const atSec = startSec + clampedRel;
        const dur = clipSeconds(ac.text);
        const segIdx = Math.max(
          0,
          track.spans.findIndex((sp) => clampedRel < sp.endBeat),
        );
        events.push({
          id: `p${idx}-add${acIdx}`,
          atSec,
          endSec: atSec + dur,
          kind: 'guide',
          text: ac.text,
          layer: cueLayer(ac.text),
          poseIdx: idx,
          segIdx,
        });
      });
    }

    timelinePoses.push({ index: idx, pose, track, startSec, endSec, segments });
    cursor = endSec;
  });

  const closingStartSec = cursor;
  const closingEndSec = cursor + CLOSING_SECONDS;
  const savasanaPose = getPose('savasana') ?? poses.find((p) => p.id === 'savasana') ?? list[list.length - 1];
  const closingPlan = savasanaPose
    ? figurePlan(
        { ...savasanaPose, segments: undefined },
        { beatSeconds: 1, previous: prevEnd?.motion, previousStage: prevEnd?.stage },
      )
    : undefined;
  const closingFigureSeg = closingPlan?.segments[0];
  const closingFigureSteps =
    closingFigureSeg?.kind === 'stages' ? segmentTimeline(closingFigureSeg, CLOSING_SECONDS) : undefined;

  events.push({
    id: 'closing-chime',
    atSec: closingStartSec,
    endSec: closingStartSec,
    kind: 'chime',
    chime: 'change',
    poseIdx: list.length,
    segIdx: 0,
  });
  events.push({
    id: 'closing-line',
    atSec: closingStartSec + 0.6,
    endSec: closingStartSec + 0.6 + clipSeconds(CLOSING_LINE),
    kind: 'closing',
    text: CLOSING_LINE,
    poseIdx: list.length,
    segIdx: 0,
  });
  events.push({
    id: 'closing-end',
    atSec: closingEndSec,
    endSec: closingEndSec,
    kind: 'chime',
    chime: 'end',
    poseIdx: list.length,
    segIdx: 0,
  });

  events.sort((a, b) => a.atSec - b.atSec);

  return {
    program,
    beatsPerBar,
    poses: timelinePoses,
    events,
    closingPose: savasanaPose,
    closingStartSec,
    closingEndSec,
    closingFigureSeg,
    closingFigureSteps,
    totalSec: closingEndSec,
  };
}

/** Locate the active posture and segment on the global clock (clamped inside active class). */
export function segmentAtGlobalSec(
  timeline: ClassTimeline,
  seconds: number,
): { pose: TimelinePose; segment: TimelineSegment } | null {
  if (seconds < 0 || seconds >= timeline.closingStartSec || timeline.poses.length === 0) return null;
  const pose = timeline.poses[findPoseIdx(timeline.poses, seconds)];
  const segment = pose.segments[findSegIdx(pose.segments, seconds)];
  return { pose, segment };
}

/**
 * Pure snapshot of the entire class UI, breath ring, active narration caption,
 * teaching layer flash, and 3D figure pose at continuous second `rawSeconds`.
 * Every component reads from this single calculation so visuals never drift
 * or jump ahead by one beat.
 */
export function snapshotAt(timeline: ClassTimeline, rawSeconds: number): ClassSnapshot {
  const t = Math.max(0, Math.min(timeline.totalSec, rawSeconds));
  const totalSec = timeline.totalSec;
  const progress = totalSec > 0 ? t / totalSec : 1;

  // Find active spoken caption (stays softly visible for 0.8s after clip finishes)
  let activeCaption: string | undefined;
  for (let i = timeline.events.length - 1; i >= 0; i--) {
    const ev = timeline.events[i];
    if (ev.atSec <= t) {
      if (ev.text && t <= ev.endSec + 0.8) {
        activeCaption = ev.text;
        break;
      }
      if (ev.atSec < t - 14) break;
    }
  }

  if (t >= timeline.totalSec) {
    const lastPose = timeline.poses[timeline.poses.length - 1]?.pose ?? timeline.closingPose;
    return {
      mode: 'complete',
      seconds: totalSec,
      totalSec,
      progress: 1,
      poseIdx: timeline.poses.length,
      poseCount: timeline.poses.length,
      pose: timeline.closingPose,
      previousPose: lastPose,
      poseStartSec: timeline.closingStartSec,
      poseEndSec: timeline.closingEndSec,
      poseRemainingSec: 0,
      segment: {
        index: 0,
        label: 'Final savasana',
        kind: 'rest',
        startSec: timeline.closingStartSec,
        endSec: timeline.closingEndSec,
        remainingSec: 0,
        entering: false,
        breathIndex: 9,
        breathCount: 10,
        barSec: 6,
        beatInBar: 5,
        phase: 'exhale',
        phaseProgress: 1,
        pulseActive: false,
      },
      figureMotion: timeline.closingPose.motion,
    };
  }

  if (t >= timeline.closingStartSec) {
    const inClosing = t - timeline.closingStartSec;
    const barSec = 6;
    const breathSec = 12;
    const breathCount = Math.max(1, Math.round(CLOSING_SECONDS / breathSec));
    const breathIndex = Math.min(breathCount - 1, Math.floor(inClosing / breathSec));
    const inBreath = inClosing - breathIndex * breathSec;
    const phase: 'inhale' | 'exhale' = inBreath < barSec ? 'inhale' : 'exhale';
    const inBar = phase === 'inhale' ? inBreath : inBreath - barSec;
    const phaseProgress = Math.min(1, Math.max(0, inBar / barSec));
    const clock = {
      seconds: inClosing,
      total: CLOSING_SECONDS,
      beatProgress: inClosing % 1,
      breath: { phase, progress: phaseProgress },
    };
    const figureFrame = timeline.closingFigureSeg
      ? figureFrameAt(timeline.closingFigureSeg, clock, timeline.closingFigureSteps)
      : undefined;
    const figurePose = timeline.closingFigureSeg
      ? figurePoseAt(timeline.closingFigureSeg, clock, timeline.closingFigureSteps)
      : undefined;

    return {
      mode: 'closing',
      seconds: t,
      totalSec,
      progress,
      poseIdx: timeline.poses.length,
      poseCount: timeline.poses.length,
      pose: timeline.closingPose,
      previousPose: timeline.poses[timeline.poses.length - 1]?.pose,
      poseStartSec: timeline.closingStartSec,
      poseEndSec: timeline.closingEndSec,
      poseRemainingSec: Math.max(0, timeline.closingEndSec - t),
      segment: {
        index: 0,
        label: 'Final savasana',
        kind: 'rest',
        startSec: timeline.closingStartSec,
        endSec: timeline.closingEndSec,
        remainingSec: Math.max(0, timeline.closingEndSec - t),
        entering: false,
        breathIndex,
        breathCount,
        barSec,
        beatInBar: Math.min(barSec - 1, Math.floor(inBar)),
        phase,
        phaseProgress,
        pulseActive: false,
      },
      activeCaption,
      figureMotion: figureFrame?.motion ?? timeline.closingPose.motion,
      figureFrame,
      figurePose,
    };
  }

  const pIdx = findPoseIdx(timeline.poses, t);
  const tPose = timeline.poses[pIdx];
  const sIdx = findSegIdx(tPose.segments, t);
  const seg = tPose.segments[sIdx];
  const inSeg = Math.max(0, t - seg.startSec);
  const isPulse = seg.barSec <= 1;

  let phase: 'inhale' | 'exhale' | 'pulse';
  let beatInBar: number;
  let breathIndex: number;
  let phaseProgress: number;
  let pulseActive = false;

  if (isPulse) {
    phase = 'pulse';
    beatInBar = 0;
    breathIndex = Math.min(seg.breaths - 1, Math.floor(inSeg));
    const entryOffset = seg.entryEndSec - seg.startSec;
    const ppb = seg.pacer?.pulsesPerBeat ?? 1;
    const pulses = seg.pacer?.pulses;
    const pulseElapsed = inSeg - entryOffset;
    const pulseIdx = Math.floor(pulseElapsed * ppb);
    pulseActive = pulseElapsed >= 0 && (pulses === undefined || pulseIdx < pulses);
    phaseProgress = pulseActive ? ((pulseElapsed * ppb) % 1 + 1) % 1 : 0;
  } else {
    breathIndex = Math.min(seg.breaths - 1, Math.floor(inSeg / seg.breathSec));
    const inBreath = inSeg - breathIndex * seg.breathSec;
    const isInhale = inBreath < seg.barSec;
    phase = isInhale ? 'inhale' : 'exhale';
    const inBar = isInhale ? inBreath : inBreath - seg.barSec;
    beatInBar = Math.min(seg.barSec - 1, Math.floor(inBar));
    phaseProgress = Math.min(1, Math.max(0, inBar / seg.barSec));
  }

  // Active teaching layer flash (guides or mistake ghost) for one breath after a coaching cue
  let activeLayer: CueLayer | undefined;
  for (let i = timeline.events.length - 1; i >= 0; i--) {
    const ev = timeline.events[i];
    if (ev.poseIdx === pIdx && ev.layer && ev.atSec <= t && t < ev.atSec + tPose.track.breathBeats) {
      activeLayer = ev.layer;
      break;
    }
    if (ev.atSec < tPose.startSec) break;
  }

  // 3D figure evaluation: pulse segments track exact audible beat; breathing segments
  // lead by 1 bar so transitions begin on the exhale change cue as the teacher speaks.
  let figureFrame: FigureFrame | undefined;
  let figurePose: FigurePose | undefined;
  if (isPulse && seg.figureSeg) {
    const clock = {
      seconds: inSeg,
      total: seg.endSec - seg.startSec,
      beatProgress: ((inSeg % 1) + 1) % 1,
    };
    figureFrame = figureFrameAt(seg.figureSeg, clock, seg.figureSteps);
    figurePose = figurePoseAt(seg.figureSeg, clock, seg.figureSteps);
  } else {
    const figT = Math.min(tPose.endSec - 0.0001, t + seg.barSec);
    const figSegIdx = findSegIdx(tPose.segments, figT);
    const figSeg = tPose.segments[figSegIdx];
    if (figSeg.figureSeg) {
      const clock = {
        seconds: Math.max(0, figT - figSeg.startSec),
        total: figSeg.endSec - figSeg.startSec,
        beatProgress: ((figT - figSeg.startSec) % 1 + 1) % 1,
        breath: phase === 'pulse' ? undefined : { phase, progress: phaseProgress },
      };
      figureFrame = figureFrameAt(figSeg.figureSeg, clock, figSeg.figureSteps);
      figurePose = figurePoseAt(figSeg.figureSeg, clock, figSeg.figureSteps);
    }
  }

  return {
    mode: 'active',
    seconds: t,
    totalSec,
    progress,
    poseIdx: pIdx,
    poseCount: timeline.poses.length,
    pose: tPose.pose,
    nextPose: timeline.poses[pIdx + 1]?.pose,
    previousPose: timeline.poses[pIdx - 1]?.pose,
    poseStartSec: tPose.startSec,
    poseEndSec: tPose.endSec,
    poseRemainingSec: Math.max(0, tPose.endSec - t),
    segment: {
      index: sIdx,
      label: seg.label,
      kind: seg.kind,
      startSec: seg.startSec,
      endSec: seg.endSec,
      remainingSec: Math.max(0, seg.endSec - t),
      entering: t < seg.entryEndSec,
      breathIndex,
      breathCount: seg.breaths,
      barSec: seg.barSec,
      beatInBar,
      phase,
      phaseProgress,
      pulseActive,
      cadence: seg.cadence,
    },
    activeCaption,
    activeLayer,
    figureMotion: figureFrame?.motion ?? tPose.pose.motion,
    figureFrame,
    figurePose,
    remedialRigId: tPose.remedialRigId,
    remedialReason: tPose.remedialReason,
  };
}

/**
 * Clean re-anchor time when resuming from a pause: snaps back to the start of
 * the interrupted breath inside non-pulse segments so the user always resumes
 * on a calm inhale. Pulse & closing segments resume on the exact floored second.
 */
export function breathStartAt(timeline: ClassTimeline, rawSeconds: number): number {
  const t = Math.max(0, Math.min(timeline.totalSec, rawSeconds));
  const loc = segmentAtGlobalSec(timeline, t);
  if (!loc) return Math.floor(t);
  const { segment } = loc;
  if (segment.barSec <= 1) return Math.floor(t);
  const inSeg = Math.max(0, t - segment.startSec);
  const breathIdx = Math.floor(inSeg / segment.breathSec);
  return segment.startSec + breathIdx * segment.breathSec;
}
