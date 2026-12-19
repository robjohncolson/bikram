import type { Pose, PoseMotion, PoseSegment } from '../data';
import { getPose, poses } from '../data';
import { getRemedialVaultPose } from '../data/remedial/catalog';
import {
  CLOSING_SECONDS,
  buildPoseTrack,
  clipSeconds,
  figurePlan,
  firstSetOnly,
  planEnd,
  quantizeBeats,
  segmentTimeline,
} from '../pacer';
import type {
  ClassTimeline,
  TimelineEvent,
  TimelinePose,
  TimelineSegment,
} from '../pacer';
import type { RemedialPlan } from './types';

const SPEECH_GAP_S = 1.0;

function makeVaultPose(id: string, order: number, englishName: string, sanskritName: string, setup: string[], cues: string[], caution: string): Pose {
  return {
    id,
    order,
    englishName,
    sanskritName,
    category: 'floor',
    sets: 1,
    timing: 'Remedial hold',
    approxTotalSeconds: 48,
    summary: '',
    setup,
    cues,
    breath: 'Steady, calm breaths.',
    benefits: [],
    contraindications: [caution],
    chakras: [],
    muscles: [],
    mnemonic: '',
    sequenceNote: '',
    breathCadence: 'lengthen-deepen',
  };
}

/**
 * Compile a DeepSeek/fallback RemedialPlan onto the exact same ClassTimeline
 * interface used by StudioStage & ClassAudioEngine, with zero spoken overlaps
 * and a gentle 60-second closing Savasana.
 */
export function compileRemedialTimeline(
  plan: RemedialPlan,
  opts: { beatsPerBar?: number } = {},
): ClassTimeline {
  const barSec = opts.beatsPerBar ?? 6;
  const breathSec = barSec * 2;
  const timelinePoses: TimelinePose[] = [];
  const events: TimelineEvent[] = [];

  let cursor = 0;
  let prevEnd: { motion: PoseMotion; stage?: number } | undefined;

  plan.items.forEach((item, idx) => {
    const vault = getRemedialVaultPose(item.id);
    const startSec = cursor;

    if (vault) {
      const announceText = `${vault.englishName}. ${item.reason}`;
      const announceAtOffset = idx > 0 ? 0.6 : 0;
      const announceDur = clipSeconds(announceText);

      // Schedule setup lines strictly without overlap inside entry
      const setupEvents: { rel: number; text: string; dur: number }[] = [];
      let speechCursor = Math.ceil((announceAtOffset + announceDur + SPEECH_GAP_S) / barSec) * barSec;
      let lastEnd = announceAtOffset + announceDur;
      for (const line of vault.setup) {
        const d = clipSeconds(line);
        setupEvents.push({ rel: speechCursor, text: line, dur: d });
        lastEnd = speechCursor + d;
        speechCursor = Math.ceil((lastEnd + SPEECH_GAP_S) / barSec) * barSec;
      }

      const firstEntryBeats = Math.max(breathSec, Math.ceil((lastEnd + SPEECH_GAP_S) / breathSec) * breathSec);
      const holdBeats = quantizeBeats(item.holdSeconds, breathSec);

      const segDefs: { label: string; kind: PoseSegment['kind']; entry: number; hold: number; cue?: string }[] =
        vault.bilateral
          ? [
              { label: 'Right side', kind: 'side', entry: firstEntryBeats, hold: holdBeats },
              { label: 'Left side', kind: 'side', entry: breathSec, hold: holdBeats, cue: 'Change sides gently.' },
            ]
          : [{ label: 'Steady hold', kind: 'set', entry: firstEntryBeats, hold: holdBeats }];

      const segments: TimelineSegment[] = [];
      const spans = [];
      let local = 0;
      for (let sIdx = 0; sIdx < segDefs.length; sIdx++) {
        const def = segDefs[sIdx];
        const segLen = def.entry + def.hold;
        spans.push({ startBeat: local, endBeat: local + segLen, kind: def.kind, phrase: '', entryBeats: def.entry });
        segments.push({
          index: sIdx,
          label: def.label,
          kind: def.kind,
          startSec: startSec + local,
          endSec: startSec + local + segLen,
          entryEndSec: startSec + local + def.entry,
          barSec,
          breathSec,
          breaths: Math.max(1, Math.round(segLen / breathSec)),
          cadence: 'lengthen-deepen',
        });
        local += segLen;
      }

      const poseLen = local;
      const endSec = startSec + poseLen;
      const poseObj = makeVaultPose(
        vault.id,
        idx + 1,
        vault.englishName,
        vault.sanskritName,
        vault.setup,
        vault.cues,
        vault.caution,
      );

      if (idx > 0) {
        events.push({
          id: `rem-p${idx}-chime`,
          atSec: startSec,
          endSec: startSec,
          kind: 'chime',
          chime: 'change',
          poseIdx: idx,
          segIdx: 0,
        });
      }

      events.push({
        id: `rem-p${idx}-announce`,
        atSec: startSec + announceAtOffset,
        endSec: startSec + announceAtOffset + announceDur,
        kind: 'announce',
        text: announceText,
        poseIdx: idx,
        segIdx: 0,
      });

      setupEvents.forEach((se, si) => {
        events.push({
          id: `rem-p${idx}-setup${si}`,
          atSec: startSec + se.rel,
          endSec: startSec + se.rel + se.dur,
          kind: 'guide',
          text: se.text,
          poseIdx: idx,
          segIdx: 0,
        });
      });

      // Place one calm mid-hold cue per segment if it fits cleanly without overlap
      if (vault.cues.length > 0) {
        segments.forEach((seg, sIdx) => {
          const cueText = vault.cues[sIdx % vault.cues.length];
          const dur = clipSeconds(cueText);
          const candidate = seg.entryEndSec;
          const boundaryReserve = sIdx < segments.length - 1 ? Math.max(barSec, 4) : 2;
          if (candidate + dur + SPEECH_GAP_S <= seg.endSec - boundaryReserve) {
            events.push({
              id: `rem-p${idx}-cue${sIdx}`,
              atSec: candidate,
              endSec: candidate + dur,
              kind: 'guide',
              text: cueText,
              poseIdx: idx,
              segIdx: sIdx,
            });
          }
        });
      }

      // Boundary cue for bilateral second side
      if (vault.bilateral && segments.length === 2) {
        const cueText = 'Change sides gently.';
        const dur = clipSeconds(cueText);
        const lead = Math.max(barSec, Math.ceil(dur + SPEECH_GAP_S));
        const atSec = Math.max(segments[0].startSec + 1, segments[1].startSec - lead);
        events.push({
          id: `rem-p${idx}-seg1`,
          atSec,
          endSec: atSec + dur,
          kind: 'segment',
          text: cueText,
          chime: 'set',
          poseIdx: idx,
          segIdx: 0,
        });
      }

      timelinePoses.push({
        index: idx,
        pose: poseObj,
        track: {
          pose: poseObj,
          totalBeats: poseLen,
          barBeats: barSec,
          breathBeats: breathSec,
          spans,
          events: [],
        },
        startSec,
        endSec,
        segments,
        remedialRigId: vault.rigId,
        remedialReason: item.reason,
      });

      cursor = endSec;
      return;
    }

    // Standard Bikram pose prescribed as remedial (first set only)
    const rawPose = getPose(item.id);
    if (!rawPose) return;
    const pose = firstSetOnly(rawPose);
    const track = buildPoseTrack(pose, 60, { beatsPerBar: barSec, guides: true });
    const fPlan = figurePlan(pose, {
      track,
      beatSeconds: 1,
      leadBeats: track.barBeats,
      clipSeconds,
      previous: prevEnd?.motion,
      previousStage: prevEnd?.stage,
    });
    prevEnd = planEnd(pose) ?? prevEnd;

    const endSec = startSec + track.totalBeats;
    const segments: TimelineSegment[] = track.spans.map((span, segIdx) => {
      const segStart = startSec + span.startBeat;
      const segEnd = startSec + span.endBeat;
      const segMeta = pose.segments?.[segIdx];
      const figureSeg = fPlan?.segments[segIdx];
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
        id: `rem-p${idx}-chime`,
        atSec: startSec,
        endSec: startSec,
        kind: 'chime',
        chime: 'change',
        poseIdx: idx,
        segIdx: 0,
      });
    }

    track.events.forEach((ev, evIdx) => {
      const rawAt = startSec + ev.atBeat;
      const segIdx = Math.max(0, track.spans.findIndex((sp) => ev.atBeat < sp.endBeat));
      if (ev.kind === 'warn') {
        events.push({ id: `rem-p${idx}-e${evIdx}`, atSec: rawAt, endSec: rawAt, kind: 'warn', poseIdx: idx, segIdx });
        return;
      }
      const atSec = ev.kind === 'announce' && idx > 0 ? rawAt + 0.6 : rawAt;
      const dur = ev.text ? clipSeconds(ev.text) : 0;
      events.push({
        id: `rem-p${idx}-e${evIdx}`,
        atSec,
        endSec: atSec + dur,
        kind: ev.kind,
        text: ev.text,
        layer: ev.layer,
        chime: ev.chime,
        poseIdx: idx,
        segIdx,
      });
    });

    timelinePoses.push({
      index: idx,
      pose,
      track,
      startSec,
      endSec,
      segments,
      remedialReason: item.reason,
    });
    cursor = endSec;
  });

  const closingSec = Math.min(60, CLOSING_SECONDS);
  const closingStartSec = cursor;
  const closingEndSec = cursor + closingSec;
  const savasanaPose = getPose('savasana') ?? poses.find((p) => p.id === 'savasana') ?? poses[0];
  const closingPlan = figurePlan(
    { ...savasanaPose, segments: undefined },
    { beatSeconds: 1, previous: prevEnd?.motion, previousStage: prevEnd?.stage },
  );
  const closingFigureSeg = closingPlan?.segments[0];
  const closingFigureSteps =
    closingFigureSeg?.kind === 'stages' ? segmentTimeline(closingFigureSeg, closingSec) : undefined;

  const closingLine = 'Remedial practice complete. Rest quietly for a minute.';
  events.push({
    id: 'rem-closing-chime',
    atSec: closingStartSec,
    endSec: closingStartSec,
    kind: 'chime',
    chime: 'change',
    poseIdx: timelinePoses.length,
    segIdx: 0,
  });
  events.push({
    id: 'rem-closing-line',
    atSec: closingStartSec + 0.6,
    endSec: closingStartSec + 0.6 + clipSeconds(closingLine),
    kind: 'closing',
    text: closingLine,
    poseIdx: timelinePoses.length,
    segIdx: 0,
  });
  events.push({
    id: 'rem-closing-end',
    atSec: closingEndSec,
    endSec: closingEndSec,
    kind: 'chime',
    chime: 'end',
    poseIdx: timelinePoses.length,
    segIdx: 0,
  });

  events.sort((a, b) => a.atSec - b.atSec);

  return {
    program: {
      id: 'remedial',
      name: 'Remedial poses',
      blurb: plan.summary,
      items: [],
    },
    beatsPerBar: barSec,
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
