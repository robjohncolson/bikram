import type { ZoneCueKind } from './zone';
import type {
  Zone2BreathCount,
  Zone2BreathCueStyle,
  Zone2BreathPaceMode,
  Zone2CueMode,
} from './types';

export const ZONE2_BREATH_GATE_MS = 1800;
export const ZONE2_VOICE_GATE_MS = 2000;
export const ZONE2_BREATH_CHIME_GATE_MS = 320;

const VOICE_LINE: Record<ZoneCueKind, string> = {
  above: 'Ease back, above zone two',
  below: 'Pick up slightly',
  back: 'Zone two',
  done: 'Target reached',
};

function tone(
  ctx: AudioContext,
  freq: number,
  start: number,
  duration: number,
  gainValue: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function playChime(ctx: AudioContext, kind: ZoneCueKind): void {
  const now = ctx.currentTime;
  if (kind === 'above') {
    tone(ctx, 620, now, 0.16, 0.12);
    tone(ctx, 440, now + 0.18, 0.22, 0.11);
    return;
  }
  if (kind === 'below') {
    tone(ctx, 440, now, 0.16, 0.11);
    tone(ctx, 620, now + 0.18, 0.22, 0.12);
    return;
  }
  if (kind === 'back') {
    tone(ctx, 523, now, 0.16, 0.11);
    return;
  }
  tone(ctx, 523, now, 0.14, 0.11);
  tone(ctx, 659, now + 0.14, 0.14, 0.12);
  tone(ctx, 784, now + 0.28, 0.24, 0.13);
}

/**
 * Duration in seconds for one Zone 2 inhale or exhale phase.
 * In heart mode, scales `count` beats smoothly to the live BPM (clamped 2–9 s).
 */
export function zone2BreathPhaseSec(
  count: Zone2BreathCount,
  paceMode: Zone2BreathPaceMode,
  liveBpm: number | null,
): number {
  if (
    paceMode === 'heart' &&
    typeof liveBpm === 'number' &&
    Number.isFinite(liveBpm) &&
    liveBpm >= 40 &&
    liveBpm <= 200
  ) {
    return Math.round(Math.min(9, Math.max(2, (count * 60) / liveBpm)) * 100) / 100;
  }
  return count;
}

/**
 * Plays Pranayama's warm 432/396 Hz inhale/exhale indicator (and optional
 * gentle breath swell) inside Zone 2. Returns the brief mic-gate duration in ms.
 */
export async function playZone2BreathCue(
  phase: 'inhale' | 'exhale',
  style: Zone2BreathCueStyle,
  durationSec: number,
  ctx: AudioContext | null,
): Promise<number> {
  if (style === 'off' || !ctx) return 0;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime;
  const freq = phase === 'inhale' ? 432 : 396;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.13, now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 2.08);

  if (style === 'swell') {
    const swell = ctx.createOscillator();
    const sg = ctx.createGain();
    swell.type = 'sine';
    swell.frequency.setValueAtTime(phase === 'inhale' ? 174 : 146, now);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.exponentialRampToValueAtTime(0.045, now + Math.max(0.25, durationSec * 0.45));
    sg.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.5, durationSec - 0.1));
    swell.connect(sg);
    sg.connect(ctx.destination);
    swell.start(now);
    swell.stop(now + durationSec + 0.08);
  }

  return ZONE2_BREATH_CHIME_GATE_MS;
}

function speak(kind: ZoneCueKind): void {
  if (typeof speechSynthesis === 'undefined') return;
  const utter = new SpeechSynthesisUtterance(VOICE_LINE[kind]);
  utter.rate = 1;
  utter.volume = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utter);
}

export const ZONE2_TURNAROUND_GATE_MS = 2800;
export const ZONE2_OFFPATH_GATE_MS = 1800;

function speakLine(line: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  const utter = new SpeechSynthesisUtterance(line);
  utter.rate = 1;
  utter.volume = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utter);
}

/** Distinct halfway cue. Returns the breath-detector gate in ms. */
export async function playZone2TurnaroundCue(
  mode: Zone2CueMode,
  ctx: AudioContext | null,
): Promise<number> {
  if (mode === 'off') return 0;
  if (ctx) {
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    tone(ctx, 392, now, 0.16, 0.06);
    tone(ctx, 523, now + 0.18, 0.16, 0.06);
    tone(ctx, 659, now + 0.36, 0.28, 0.07);
  }
  if (mode === 'voice' || mode === 'chimes') {
    speakLine('Halfway point reached — turn around and head back the way you came');
  }
  return ZONE2_TURNAROUND_GATE_MS;
}

export async function playZone2OffPathCue(
  mode: Zone2CueMode,
  ctx: AudioContext | null,
): Promise<number> {
  if (mode === 'off') return 0;
  if (mode === 'voice') {
    speakLine('Ease back toward your outbound path');
    return ZONE2_OFFPATH_GATE_MS;
  }
  if (!ctx) return 0;
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  tone(ctx, 349, ctx.currentTime, 0.18, 0.04);
  return ZONE2_BREATH_GATE_MS;
}

/** Plays a cue and returns how long breath counting should ignore mic frames. */
export async function playZone2Cue(
  kind: ZoneCueKind,
  mode: Zone2CueMode,
  ctx: AudioContext | null,
): Promise<number> {
  if (mode === 'off') return 0;
  if (mode === 'voice') {
    speak(kind);
    return ZONE2_VOICE_GATE_MS;
  }
  if (!ctx) return 0;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  playChime(ctx, kind);
  return ZONE2_BREATH_GATE_MS;
}
