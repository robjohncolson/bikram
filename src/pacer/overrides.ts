import type { ClassTimeline } from './timeline';

export interface SegmentOverride {
  /** 0-based index into the pose's segments */
  index: number;
  /** Override hold duration in canonical seconds (quantised to whole breaths) */
  seconds?: number;
  /** Override entry/walk-in duration in canonical seconds (quantised to whole breaths) */
  entrySec?: number;
}

export interface CueOverride {
  /** Exact spoken text of the cue to override */
  text: string;
  /** Move this cue to `atSec` seconds from the start of the pose */
  atSec?: number;
  /** Mute/remove this cue from the compiled pose */
  disabled?: boolean;
}

export interface AddedCue {
  /** Seconds from the start of the pose */
  atSec: number;
  /** Spoken cue text (ideally an authored setup/cue/breath line so it uses a studio .ogg clip) */
  text: string;
}

export interface PoseTimelineOverride {
  segments?: SegmentOverride[];
  cues?: CueOverride[];
  addedCues?: AddedCue[];
}

export type TimelineOverrides = Record<string, PoseTimelineOverride>;

export interface TimelineOverlap {
  firstId: string;
  secondId: string;
  overlapSec: number;
}

function isFiniteNonNeg(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

/** Validate and sanitize arbitrary JSON into a clean `TimelineOverrides` map. */
export function validateOverrides(raw: unknown): TimelineOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: TimelineOverrides = {};
  for (const [poseId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const cleaned: PoseTimelineOverride = {};

    if (Array.isArray(obj.segments)) {
      const segs: SegmentOverride[] = [];
      for (const s of obj.segments) {
        if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
        const so = s as Record<string, unknown>;
        if (typeof so.index !== 'number' || !Number.isInteger(so.index) || so.index < 0) continue;
        const item: SegmentOverride = { index: so.index };
        if (isFiniteNonNeg(so.seconds) && so.seconds >= 6) item.seconds = Math.round(so.seconds);
        if (isFiniteNonNeg(so.entrySec)) item.entrySec = Math.round(so.entrySec);
        if (item.seconds !== undefined || item.entrySec !== undefined) segs.push(item);
      }
      if (segs.length) cleaned.segments = segs;
    }

    if (Array.isArray(obj.cues)) {
      const cues: CueOverride[] = [];
      for (const c of obj.cues) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const co = c as Record<string, unknown>;
        if (typeof co.text !== 'string' || !co.text.trim()) continue;
        const item: CueOverride = { text: co.text };
        if (isFiniteNonNeg(co.atSec)) item.atSec = Math.round(co.atSec * 10) / 10;
        if (co.disabled === true) item.disabled = true;
        if (item.atSec !== undefined || item.disabled !== undefined) cues.push(item);
      }
      if (cues.length) cleaned.cues = cues;
    }

    if (Array.isArray(obj.addedCues)) {
      const added: AddedCue[] = [];
      for (const a of obj.addedCues) {
        if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
        const ao = a as Record<string, unknown>;
        if (typeof ao.text !== 'string' || !ao.text.trim() || !isFiniteNonNeg(ao.atSec)) continue;
        added.push({ atSec: Math.round(ao.atSec * 10) / 10, text: ao.text });
      }
      if (added.length) cleaned.addedCues = added;
    }

    if (cleaned.segments || cleaned.cues || cleaned.addedCues) {
      out[poseId] = cleaned;
    }
  }
  return out;
}

/** Detect any spoken cue pairs that overlap or crowd within 0.49s on a compiled timeline. */
export function detectTimelineOverlaps(timeline: ClassTimeline): TimelineOverlap[] {
  const spoken = timeline.events.filter((e) => e.text !== undefined).sort((a, b) => a.atSec - b.atSec);
  const overlaps: TimelineOverlap[] = [];
  for (let i = 0; i < spoken.length - 1; i++) {
    const a = spoken[i];
    const b = spoken[i + 1];
    const overlap = a.endSec + 0.49 - b.atSec;
    if (overlap > 0) {
      overlaps.push({ firstId: a.id, secondId: b.id, overlapSec: Math.round(overlap * 100) / 100 });
    }
  }
  return overlaps;
}
