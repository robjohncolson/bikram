import { poses } from '../data';
import { COACH_PROGRAM_ID, saveCoachProgram, validateProposal } from '../coach';
import type { PoseSegment } from '../data';
import { phaseAtBeat, programById, segmentAtBeat, silenceVoice } from '../pacer';
import type { ClassProgram, Metronome, WakeLock, PacerSettings, PoseTrack } from '../pacer';

/** Rehearsal: beats between the hand-off chime and the announce. */
const REHEARSAL_DELAY_BEATS = 4;

export function stopClassPlayback(
  metronome: Pick<Metronome, 'cue' | 'stop' | 'setQuiet'> | null,
  lock: Pick<WakeLock, 'release'> | null,
  clearPending: () => void,
  bell: boolean,
): void {
  silenceVoice();
  if (bell) metronome?.cue('end');
  metronome?.stop();
  lock?.release();
  metronome?.setQuiet(false);
  clearPending();
}

export function segmentSettings(settings: PacerSettings, override?: PoseSegment['pacer']): Metronome['settings'] {
  return { ...settings, ...override, pulsesPerBeat: override?.pulsesPerBeat, pulses: override?.pulses };
}

/** Address pulse counts from the hold, so entry, pause and catch-up cannot add pulses. */
export function segmentBeatPhase(track: PoseTrack, atBeat: number) {
  const ph = phaseAtBeat(track, atBeat);
  const segment = segmentAtBeat(track, atBeat);
  const span = segment ? track.spans[segment.index] : undefined;
  const pacer = segment ? track.pose.segments?.[segment.index]?.pacer : undefined;
  const pulseBeat = span ? atBeat - span.startBeat - span.entryBeats : 0;
  const quiet = pacer?.pulses !== undefined &&
    (pulseBeat < 0 || pulseBeat * (pacer.pulsesPerBeat ?? 1) >= pacer.pulses);
  return { beat: ph.beatInBar, bar: ph.bar, pacer: pacer ?? { beatsPerBar: track.barBeats }, pulseBeat, quiet };
}

export function rehearsalDelay(rehearse: boolean, idx: number, from: number): number {
  return rehearse && idx !== from ? REHEARSAL_DELAY_BEATS : 0;
}

export function eligibleHandoff(track: PoseTrack, beat: number, previousOrder?: number): boolean {
  const announce = track.events.find((event) => event.kind === 'announce')?.atBeat ?? 0;
  return announce > 0 && beat > announce && previousOrder === track.pose.order - 1;
}

export function practicedSpan(orders: Set<number>): { fromOrder: number; toOrder: number } | null {
  return orders.size ? { fromOrder: Math.min(...orders), toOrder: Math.max(...orders) } : null;
}

export function guardClassUnload(target: EventTarget, onLeave: () => void): () => void {
  const beforeUnload = (event: Event) => {
    event.preventDefault();
    (event as BeforeUnloadEvent).returnValue = '';
  };
  // pagehide runs only after a confirmed departure, never on cancel.
  target.addEventListener('beforeunload', beforeUnload);
  target.addEventListener('pagehide', onLeave);
  return () => {
    target.removeEventListener('beforeunload', beforeUnload);
    target.removeEventListener('pagehide', onLeave);
  };
}

export function shouldReorient(handoff: boolean, beat: number, announceAt: number): boolean {
  return handoff && beat > announceAt;
}

export function practiceSaveMessage(saved: boolean): string {
  return saved ? 'Practice saved.' : 'Your practice could not be saved on this device.';
}

/** Pulses follow the consumed audible beat; other figures retain their movement lead. */
export function classFigurePosition(track: PoseTrack, budget: number, left: number) {
  const audible = Math.max(0, budget - left - 1);
  const current = segmentAtBeat(track, audible);
  if (current && track.pose.segments?.[current.index]?.pacer?.pulses !== undefined) return current;
  return segmentAtBeat(track, Math.min(track.totalBeats - 1, budget - left + track.barBeats));
}

/** A subdivision snapshot keeps the current beat's tempo until the next integer beat. */
export function figureBeatProgress(now: number, stamp: number, seconds: number, subdivision = 0, divisions = 1) {
  return Math.min(1, Math.max(0, subdivision / divisions + (now - stamp) / (seconds * 1000)));
}

export function keepPausedPulseFrame(
  paused: boolean, kind: string, poseId: string, segment: number,
  previous?: { poseId: string; segment: number },
): boolean {
  return paused && kind === 'pulse' && previous?.poseId === poseId && previous.segment === segment;
}

/**
 * `/bikram?program=short|coach` picks a program; `/bikram?from=<order>` implies
 * the full class; `/bikram?build=<base64 json>` carries a proposed class in
 * the coach's format (a link handed over after a debrief elsewhere) — it
 * is validated like any proposal and, when it holds, saved as the coach's
 * build and started from.
 */
export function pacerSelection(search: string, coach?: ClassProgram, phase = 'idle') {
  if (phase !== 'idle') return undefined;
  const q = new URLSearchParams(search);
  const from = Number(q.get('from'));
  const startIdx = Number.isInteger(from) && from >= 1 && from <= poses.length ? from - 1 : 0;
  const build = q.get('build');
  if (build) {
    try {
      const r = validateProposal(JSON.parse(atob(build.replace(/-/g, '+').replace(/_/g, '/'))));
      if (r.ok) {
        saveCoachProgram(r.proposal.program);
        return { program: r.proposal.program, startIdx };
      }
    } catch {
      /* not a build link: fall through */
    }
  }
  if (q.get('from')) return { program: programById('full'), startIdx };
  const id = q.get('program');
  if (id === COACH_PROGRAM_ID && coach) return { program: coach, startIdx };
  return { program: programById(id), startIdx };
}
