export const WALK_TURNAROUND_GATE_MS = 2800;
export const WALK_OFFPATH_GATE_MS = 1800;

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
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function speakLine(line: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  const utter = new SpeechSynthesisUtterance(line);
  utter.rate = 1;
  utter.volume = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utter);
}

/** Halfway chime plus spoken cue. Returns the breath-detector gate in ms. */
export async function playWalkTurnaroundCue(ctx: AudioContext | null): Promise<number> {
  if (ctx) {
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    tone(ctx, 392, now, 0.16, 0.06);
    tone(ctx, 523, now + 0.18, 0.16, 0.06);
    tone(ctx, 659, now + 0.36, 0.28, 0.07);
  }
  speakLine('Halfway point reached — turn around and head back the way you came');
  return WALK_TURNAROUND_GATE_MS;
}

export async function playWalkOffPathCue(ctx: AudioContext | null): Promise<number> {
  speakLine('Ease back toward your outbound path');
  if (ctx && ctx.state === 'suspended') await ctx.resume().catch(() => {});
  return WALK_OFFPATH_GATE_MS;
}
