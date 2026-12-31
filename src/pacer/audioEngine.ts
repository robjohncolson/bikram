import { clipFor, clipSeconds, playClip, silenceVoice, unlockClips } from './clips';
import { announceText } from './cues';
import type { ClassTimeline, TimelineEvent } from './timeline';
import { breathStartAt, segmentAtGlobalSec } from './timeline';
import { speak } from './voice';

export type BreathAudioStyle = 'ticks' | 'swell' | 'off';
export type CueToneKind = 'warn' | 'change' | 'end' | 'rest' | 'set';

const LOOKAHEAD_S = 0.2;
const TICK_MS = 40;
const STALL_THRESHOLD_S = 1.5;
const MAX_CACHED_BUFFERS = 64;

export type AudioEngineState = 'idle' | 'running' | 'paused' | 'stopped';

export interface AudioPrefs {
  breathAudio: BreathAudioStyle;
  voiceEnabled: boolean;
  volume: number;
  muted: boolean;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  breathAudio: 'swell',
  voiceEnabled: true,
  volume: 0.75,
  muted: false,
};

export interface ClassAudioEngineOptions {
  wallNow?: () => number;
  createContext?: () => AudioContext | null;
  fetchClip?: (url: string) => Promise<ArrayBuffer>;
  onComplete?: () => void;
}

export interface ClassAudioEngine {
  readonly state: AudioEngineState;
  readonly prefs: AudioPrefs;
  start(timeline: ClassTimeline, startSec?: number): void;
  pause(): void;
  resume(): void;
  seek(targetSec: number): void;
  stop(): void;
  updatePrefs(partial: Partial<AudioPrefs>): void;
  setTempoRate(rate: number): void;
  getTempoRate(): number;
  currentSeconds(): number;
  dispose(): void;
}

export function createClassAudioEngine(opts: ClassAudioEngineOptions = {}): ClassAudioEngine {
  const wallNow = opts.wallNow ?? (() => performance.now() / 1000);
  const makeCtx =
    opts.createContext ??
    (() => (typeof AudioContext !== 'undefined' ? new AudioContext() : null));
  const fetchClipBytes =
    opts.fetchClip ??
    (async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    });

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let breathGain: GainNode | null = null;
  let cueGain: GainNode | null = null;

  let state: AudioEngineState = 'idle';
  let prefs: AudioPrefs = { ...DEFAULT_AUDIO_PREFS };
  let timeline: ClassTimeline | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  let anchorAudioTime = 0;
  let anchorWallTime = 0;
  let anchorTimelineSec = 0;
  let tempoRate = 1;
  let pausedAtSec = 0;
  let nextBeatSec = 0;
  let nextEventIdx = 0;
  let completed = false;
  let lastResumeAttemptWall = -Infinity;

  function whenForTimelineSec(tlSec: number): number {
    return anchorAudioTime + (tlSec - anchorTimelineSec) / tempoRate;
  }

  const activeNodes = new Set<{ stop: (when?: number) => void }>();
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const decodedCache = new Map<string, AudioBuffer>();
  const inFlight = new Map<string, Promise<AudioBuffer | null>>();

  function ensureAudio(): boolean {
    if (ctx) return true;
    ctx = makeCtx();
    if (!ctx) return false;
    masterGain = ctx.createGain();
    masterGain.gain.value = prefs.muted ? 0 : prefs.volume;
    masterGain.connect(ctx.destination);

    breathGain = ctx.createGain();
    breathGain.gain.value = 1;
    breathGain.connect(masterGain);

    cueGain = ctx.createGain();
    cueGain.gain.value = 1;
    cueGain.connect(masterGain);

    ctx.addEventListener?.('statechange', keepAlive);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', keepAlive);
    }
    return true;
  }

  function keepAlive() {
    if (state !== 'running' || !ctx) return;
    if (ctx.state !== 'running') {
      void ctx.resume?.().catch(() => {});
    } else {
      schedule();
    }
  }

  function trackNode<T extends { stop: (when?: number) => void; onended: ((ev: Event) => unknown) | null }>(
    node: T,
  ): T {
    activeNodes.add(node);
    node.onended = () => {
      activeNodes.delete(node);
    };
    return node;
  }

  function cancelAllScheduled() {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
    for (const node of activeNodes) {
      try {
        node.stop(0);
      } catch {
        // already stopped
      }
    }
    activeNodes.clear();
    silenceVoice();
    if (ctx && breathGain) {
      try {
        breathGain.gain.cancelScheduledValues(ctx.currentTime);
        breathGain.gain.setValueAtTime(1, ctx.currentTime);
      } catch {
        breathGain.gain.value = 1;
      }
    }
  }

  function blip(when: number, freq: number, peak: number, decay: number, targetGain: GainNode | null) {
    if (!ctx || !targetGain) return;
    const osc = trackNode(ctx.createOscillator());
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, when);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, when + decay * 0.7);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(gain);
    gain.connect(targetGain);
    osc.start(when);
    osc.stop(when + decay + 0.05);
  }

  function bowl(when: number, freq: number, peak: number, attack: number, decay: number) {
    if (!ctx || !cueGain) return;
    const osc = trackNode(ctx.createOscillator());
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    osc.connect(gain);
    gain.connect(cueGain);
    osc.start(when);
    osc.stop(when + attack + decay + 0.05);
  }

  function playChime(when: number, kind: CueToneKind) {
    if (kind === 'warn') {
      blip(when, 880, 0.45, 0.08, cueGain);
    } else if (kind === 'change') {
      bowl(when, 523.25, 0.42, 0.02, 0.45);
      bowl(when + 0.18, 659.25, 0.42, 0.02, 0.55);
    } else if (kind === 'rest') {
      bowl(when, 329.63, 0.36, 0.028, 0.7);
      bowl(when + 0.22, 246.94, 0.38, 0.028, 0.85);
    } else if (kind === 'set') {
      bowl(when, 293.66, 0.36, 0.028, 0.65);
      bowl(when + 0.2, 440.0, 0.38, 0.028, 0.75);
    } else {
      bowl(when, 659.25, 0.48, 0.025, 0.5);
      bowl(when + 0.35, 523.25, 0.48, 0.025, 0.55);
      bowl(when + 0.7, 392.0, 0.52, 0.025, 0.85);
    }
  }

  function swellSound(when: number, inhale: boolean, barSec: number, is8020: boolean) {
    if (!ctx || !breathGain) return;
    const span = Math.min(4.8, Math.max(0.6, barSec * 0.75));
    const fStart = inhale ? (is8020 ? 261.63 : 220) : is8020 ? 293.66 : 261.63;
    const fEnd = inhale ? (is8020 ? 293.66 : 261.63) : is8020 ? 246.94 : 196.0;
    const attack = inhale ? Math.min(0.9, span * (is8020 ? 0.25 : 0.4)) : Math.min(0.45, span * 0.2);
    const release = Math.max(0.35, span - attack);
    const peak = is8020 ? 0.32 : 0.3;

    const osc = trackNode(ctx.createOscillator());
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, when);
    osc.frequency.exponentialRampToValueAtTime(fEnd, when + span);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + release);
    osc.connect(gain);
    gain.connect(breathGain);
    osc.start(when);
    osc.stop(when + attack + release + 0.05);
  }

  function scheduleBeatAudio(beatSec: number) {
    if (!timeline || !ctx || prefs.breathAudio === 'off') return;
    const loc = segmentAtGlobalSec(timeline, beatSec);
    if (!loc) return;
    const { segment } = loc;
    const inSeg = beatSec - segment.startSec;
    const when = whenForTimelineSec(beatSec);

    if (segment.barSec <= 1) {
      const entryOffset = segment.entryEndSec - segment.startSec;
      const ppb = segment.pacer?.pulsesPerBeat ?? 1;
      const pulses = segment.pacer?.pulses;
      const pulseStartBeat = inSeg - entryOffset;
      if (pulseStartBeat < 0) return;
      for (let sub = 0; sub < ppb; sub++) {
        const pulseIdx = pulseStartBeat * ppb + sub;
        if (pulses !== undefined && pulseIdx >= pulses) break;
        blip(when + (sub / ppb) / tempoRate, 560, 0.85, 0.09, breathGain);
      }
      return;
    }

    const inBreath = inSeg % segment.breathSec;
    const inhale = inBreath < segment.barSec;
    const beatInBar = inhale ? inBreath : inBreath - segment.barSec;

    if (prefs.breathAudio === 'swell') {
      if (beatInBar === 0) {
        swellSound(when, inhale, segment.barSec / tempoRate, segment.cadence === '80-20');
      }
      return;
    }

    if (beatInBar === 0) {
      blip(when, inhale ? 780 : 470, 0.9, inhale ? 0.14 : 0.16, breathGain);
    } else {
      blip(when, 620, 0.3, 0.06, breathGain);
    }
  }

  function duckBreath(when: number, durationSec: number) {
    if (!ctx || !breathGain) return;
    try {
      breathGain.gain.setTargetAtTime(0.42, when, 0.04);
      breathGain.gain.setTargetAtTime(1.0, when + Math.max(0.2, durationSec), 0.15);
    } catch {
      // fake contexts may omit automation methods
    }
  }

  function scheduleSpokenEvent(ev: TimelineEvent, when: number) {
    if (!ev.text || !prefs.voiceEnabled || !ctx) return;
    const text = ev.text;
    const url = clipFor(text);
    const buf = url ? decodedCache.get(url) : undefined;
    if (buf && cueGain && typeof ctx.createBufferSource === 'function') {
      const src = trackNode(ctx.createBufferSource());
      src.buffer = buf;
      src.connect(cueGain);
      src.start(when);
      duckBreath(when, buf.duration);
      return;
    }
    const estDur = clipSeconds(text);
    duckBreath(when, estDur);
    const delayMs = Math.max(0, (when - ctx.currentTime) * 1000);
    const id = setTimeout(() => {
      pendingTimers.delete(id);
      if (state !== 'running') return;
      if (url) {
        playClip(url, {
          volume: prefs.muted ? 0 : prefs.volume,
          interrupt: ev.kind === 'announce' || ev.kind === 'closing',
          fallback: () => speak(text, { interrupt: false, volume: prefs.muted ? 0 : prefs.volume }),
        });
      } else {
        speak(text, {
          interrupt: ev.kind === 'announce' || ev.kind === 'closing',
          volume: prefs.muted ? 0 : prefs.volume,
        });
      }
    }, delayMs);
    pendingTimers.add(id);
  }

  function loadClipBuffer(url: string): Promise<AudioBuffer | null> {
    if (decodedCache.has(url)) return Promise.resolve(decodedCache.get(url)!);
    const existing = inFlight.get(url);
    if (existing) return existing;
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return Promise.resolve(null);
    const activeCtx = ctx;
    const p = fetchClipBytes(url)
      .then((buf) => activeCtx.decodeAudioData(buf))
      .then((decoded) => {
        if (decodedCache.size >= MAX_CACHED_BUFFERS) {
          const oldest = decodedCache.keys().next().value;
          if (oldest !== undefined) decodedCache.delete(oldest);
        }
        decodedCache.set(url, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        inFlight.delete(url);
      });
    inFlight.set(url, p);
    return p;
  }

  function prefetchAround(sec: number) {
    if (!timeline || !prefs.voiceEnabled || !ctx || typeof ctx.decodeAudioData !== 'function') return;
    const loc = segmentAtGlobalSec(timeline, sec);
    const currentPoseIdx = loc ? loc.pose.index : timeline.poses.length;
    const maxPoseIdx = Math.min(timeline.poses.length, currentPoseIdx + 2);
    for (const ev of timeline.events) {
      if (ev.poseIdx >= currentPoseIdx && ev.poseIdx <= maxPoseIdx && ev.text) {
        const url = clipFor(ev.text);
        if (url && !decodedCache.has(url)) void loadClipBuffer(url);
      }
    }
  }

  function alignIndicesTo(sec: number) {
    if (!timeline) return;
    nextBeatSec = Math.floor(sec);
    nextEventIdx = timeline.events.findIndex((ev) => ev.atSec >= sec - 0.001);
    if (nextEventIdx < 0) nextEventIdx = timeline.events.length;
  }

  function schedule() {
    if (state !== 'running' || !timeline || !ctx) return;
    const nowWall = wallNow();
    if (ctx.state && ctx.state !== 'running') {
      if (nowWall - lastResumeAttemptWall >= 0.5) {
        lastResumeAttemptWall = nowWall;
        void ctx.resume?.().catch(() => {});
      }
      const wallSec = Math.max(
        0,
        Math.min(timeline.totalSec, anchorTimelineSec + (nowWall - anchorWallTime) * tempoRate),
      );
      if (wallSec >= timeline.totalSec && !completed) {
        completed = true;
        stop();
        opts.onComplete?.();
      }
      return;
    }

    const now = ctx.currentTime;
    const wallElapsed = nowWall - anchorWallTime;
    const audioElapsed = now - anchorAudioTime;

    // Stall recovery after background tab / phone lock: advance clock silently
    if (wallElapsed - audioElapsed > STALL_THRESHOLD_S) {
      const prevPose = segmentAtGlobalSec(
        timeline,
        anchorTimelineSec + audioElapsed * tempoRate,
      )?.pose.index;
      const newElapsed = Math.min(timeline.totalSec, anchorTimelineSec + wallElapsed * tempoRate);
      anchorTimelineSec = newElapsed;
      anchorAudioTime = now;
      anchorWallTime = nowWall;
      const nextPose = segmentAtGlobalSec(timeline, newElapsed)?.pose.index;
      alignIndicesTo(newElapsed);
      if (
        prevPose !== undefined &&
        nextPose !== undefined &&
        nextPose !== prevPose &&
        prefs.voiceEnabled &&
        !prefs.muted
      ) {
        const p = timeline.poses[nextPose].pose;
        playChime(now + 0.02, 'change');
        const text = announceText(p, false);
        const url = clipFor(text);
        if (url) {
          playClip(url, {
            volume: prefs.volume,
            interrupt: true,
            fallback: () => speak(text, { interrupt: true, volume: prefs.volume }),
          });
        } else {
          speak(text, { interrupt: true, volume: prefs.volume });
        }
      }
    }

    const curSec = anchorTimelineSec + (now - anchorAudioTime) * tempoRate;
    if (curSec >= timeline.totalSec && nextEventIdx >= timeline.events.length) {
      if (!completed) {
        completed = true;
        stop();
        opts.onComplete?.();
      }
      return;
    }

    const horizonSec = Math.min(timeline.totalSec, curSec + LOOKAHEAD_S * tempoRate);

    while (nextBeatSec <= Math.floor(horizonSec) && nextBeatSec < timeline.closingStartSec) {
      if (nextBeatSec >= curSec - 0.05 * tempoRate) {
        scheduleBeatAudio(nextBeatSec);
      }
      nextBeatSec += 1;
    }

    while (nextEventIdx < timeline.events.length) {
      const ev = timeline.events[nextEventIdx];
      if (ev.atSec > horizonSec) break;
      const when = Math.max(now + 0.005, whenForTimelineSec(ev.atSec));
      if (ev.kind === 'warn') {
        playChime(when, 'warn');
      } else {
        if (ev.chime) playChime(when, ev.chime);
        if (ev.text) scheduleSpokenEvent(ev, when);
      }
      nextEventIdx += 1;
    }

    // Keep upcoming poses decoded ahead of time
    if (Math.floor(curSec) % 15 === 0) prefetchAround(curSec);
  }

  function startLoop() {
    if (timer !== null) clearInterval(timer);
    timer = setInterval(schedule, TICK_MS);
  }

  function stopLoop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function currentSeconds(): number {
    if (!timeline || state === 'idle') return 0;
    if (state === 'paused' || state === 'stopped') return pausedAtSec;
    if (!ctx) return pausedAtSec;
    if (ctx.state && ctx.state !== 'running') {
      return Math.max(
        0,
        Math.min(timeline.totalSec, anchorTimelineSec + (wallNow() - anchorWallTime) * tempoRate),
      );
    }
    return Math.max(
      0,
      Math.min(timeline.totalSec, anchorTimelineSec + (ctx.currentTime - anchorAudioTime) * tempoRate),
    );
  }

  function stop() {
    stopLoop();
    cancelAllScheduled();
    if (timeline) {
      pausedAtSec = currentSeconds();
    }
    state = 'stopped';
  }

  return {
    get state() {
      return state;
    },
    get prefs() {
      return prefs;
    },
    start(tl, startSec = 0) {
      unlockClips();
      if (!ensureAudio() || !ctx) return;
      void ctx.resume?.().catch(() => {});
      cancelAllScheduled();
      stopLoop();
      timeline = tl;
      completed = false;
      const clamped = Math.max(0, Math.min(tl.totalSec, startSec));
      tempoRate = 1;
      pausedAtSec = clamped;
      anchorTimelineSec = clamped;
      anchorAudioTime = ctx.currentTime;
      anchorWallTime = wallNow();
      alignIndicesTo(clamped);
      state = 'running';
      prefetchAround(clamped);
      schedule();
      startLoop();
    },
    pause() {
      if (state !== 'running' || !timeline) return;
      pausedAtSec = currentSeconds();
      state = 'paused';
      stopLoop();
      cancelAllScheduled();
    },
    resume() {
      if (state !== 'paused' || !timeline || !ctx) return;
      void ctx.resume?.().catch(() => {});
      const resumeSec = breathStartAt(timeline, pausedAtSec);
      pausedAtSec = resumeSec;
      anchorTimelineSec = resumeSec;
      anchorAudioTime = ctx.currentTime;
      anchorWallTime = wallNow();
      alignIndicesTo(resumeSec);
      state = 'running';
      prefetchAround(resumeSec);
      schedule();
      startLoop();
    },
    seek(targetSec) {
      if (!timeline) return;
      cancelAllScheduled();
      const clamped = Math.max(0, Math.min(timeline.totalSec, targetSec));
      pausedAtSec = clamped;
      alignIndicesTo(clamped);
      if (state === 'running' && ctx) {
        anchorTimelineSec = clamped;
        anchorAudioTime = ctx.currentTime;
        anchorWallTime = wallNow();
        prefetchAround(clamped);
        schedule();
      }
    },
    stop,
    updatePrefs(partial) {
      prefs = { ...prefs, ...partial };
      if (masterGain && ctx) {
        const gainVal = prefs.muted ? 0 : prefs.volume;
        try {
          masterGain.gain.setTargetAtTime(gainVal, ctx.currentTime, 0.02);
        } catch {
          masterGain.gain.value = gainVal;
        }
      }
      if (state === 'running' && timeline) prefetchAround(currentSeconds());
    },
    setTempoRate(rate) {
      if (!Number.isFinite(rate)) return;
      const nextRate = Math.max(0.5, Math.min(2.5, rate));
      if (Math.abs(nextRate - tempoRate) < 0.001) return;
      if (state === 'running' && ctx && timeline) {
        anchorTimelineSec = currentSeconds();
        anchorAudioTime = ctx.currentTime;
        anchorWallTime = wallNow();
      }
      tempoRate = nextRate;
    },
    getTempoRate() {
      return tempoRate;
    },
    currentSeconds,
    dispose() {
      stop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', keepAlive);
      }
      if (ctx) {
        ctx.removeEventListener?.('statechange', keepAlive);
        void ctx.close?.();
        ctx = null;
      }
      masterGain = null;
      breathGain = null;
      cueGain = null;
      decodedCache.clear();
      inFlight.clear();
      state = 'idle';
    },
  };
}
