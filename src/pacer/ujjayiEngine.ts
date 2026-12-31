import {
  chordDegreeHz,
  chordForBreath,
  chordRootHz,
} from './harmony';
import {
  DRUM_KICK_END_HZ,
  DRUM_KICK_LOWPASS_HZ,
  DRUM_KICK_START_HZ,
  DRUM_KICK_SWEEP_SEC,
  DRUM_MIC_GATE_MS,
  drumBeatSec,
  drumHitsForBeat,
  grooveGainForRound,
  smoothDrumBpm,
  type DrumHit,
} from './drumGroove';
import type { StarVoiceInput } from './starOrchestra';
import {
  MAX_MELODIC_VOICES,
  arrangementTier,
  bassPulseHz,
  createVoicePool,
  padVoicingHz,
  starPluckFor,
} from './ujjayiOrchestra';
import type { WalkBeatsPerBreath } from './walkPace';

export interface UjjayiMixer {
  drums: number;
  orchestra: number;
  breath: number;
  drumsOn: boolean;
  orchestraOn: boolean;
  breathOn: boolean;
}

export interface UjjayiEngineState {
  active: boolean;
  paused: boolean;
  liveBpm: number | null;
  phase: 'inhale' | 'exhale' | 'hold' | 'rest';
  round: number;
  breathIndex: number;
  beatsPerBreath: WalkBeatsPerBreath;
  steadyBreaths: number;
  stars: readonly StarVoiceInput[];
  mixer: UjjayiMixer;
}

export interface UjjayiEngine {
  update(state: UjjayiEngineState): void;
  playBreathTone(phase: 'inhale' | 'exhale', durationSec: number): void;
  stop(): void;
  dispose(): void;
}

const SCHEDULER_MS = 30;
const LOOKAHEAD_SEC = 0.12;

function makeContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

export function createUjjayiEngine(
  opts: {
    createContext?: () => AudioContext | null;
    onStarTrigger?: (starKey: string) => void;
    onDrumTransient?: (gateMs: number) => void;
  } = {},
): UjjayiEngine {
  const createContext = opts.createContext ?? makeContext;
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let drumBus: GainNode | null = null;
  let orchestraBus: GainNode | null = null;
  let breathBus: GainNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  let smoothedBpm: number | null = null;
  let beatIndex = 0;
  let nextBeatTime = 0;
  let running = false;
  let knownStars = new Set<string>();
  const voices = createVoicePool();
  const liveMelodic: Array<{ stop: () => void }> = [];

  function capMelodic(voice: { stop: () => void }) {
    liveMelodic.push(voice);
    while (liveMelodic.length > MAX_MELODIC_VOICES) {
      liveMelodic.shift()?.stop();
    }
  }

  let current: UjjayiEngineState = {
    active: false,
    paused: false,
    liveBpm: null,
    phase: 'rest',
    round: 1,
    breathIndex: 0,
    beatsPerBreath: 6,
    steadyBreaths: 0,
    stars: [],
    mixer: {
      drums: 0.7,
      orchestra: 0.7,
      breath: 0.7,
      drumsOn: true,
      orchestraOn: true,
      breathOn: true,
    },
  };

  function ensureGraph(): boolean {
    if (ctx && master) return true;
    ctx = createContext();
    if (!ctx) return false;

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 180;
    eqLow.gain.value = 1.2;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 2800;
    eqHigh.gain.value = -1.5;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.knee.value = 12;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.006;
    limiter.release.value = 0.18;

    master = ctx.createGain();
    master.gain.value = 0.0001;
    drumBus = ctx.createGain();
    orchestraBus = ctx.createGain();
    breathBus = ctx.createGain();
    drumBus.connect(eqLow);
    orchestraBus.connect(eqLow);
    breathBus.connect(eqLow);
    eqLow.connect(eqHigh);
    eqHigh.connect(limiter);
    limiter.connect(master);
    master.connect(ctx.destination);
    return true;
  }

  function setBus(bus: GainNode | null, on: boolean, volume: number) {
    if (!ctx || !bus) return;
    const target = on ? Math.max(0, Math.min(1, volume)) : 0.0001;
    bus.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
  }

  function playKick(when: number, velocity: number) {
    if (!ctx || !drumBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(DRUM_KICK_START_HZ, when);
    osc.frequency.exponentialRampToValueAtTime(DRUM_KICK_END_HZ, when + DRUM_KICK_SWEEP_SEC);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(DRUM_KICK_LOWPASS_HZ, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.55 * velocity, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    osc.start(when);
    osc.stop(when + 0.24);
  }

  function playRim(when: number, velocity: number, ghost: boolean) {
    if (!ctx || !drumBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(ghost ? 420 : 540, when);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(ghost ? 680 : 920, when);
    filter.Q.value = 1.4;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime((ghost ? 0.08 : 0.12) * velocity, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    osc.start(when);
    osc.stop(when + 0.1);
  }

  function playShaker(when: number, velocity: number) {
    if (!ctx || !drumBus) return;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 5200;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.045 * velocity, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    src.start(when);
    src.stop(when + 0.05);
  }

  function playDrumHit(hit: DrumHit, when: number) {
    if (hit.kind === 'kick') playKick(when, hit.velocity);
    else if (hit.kind === 'rim') playRim(when, hit.velocity, false);
    else if (hit.kind === 'ghost') playRim(when, hit.velocity, true);
    else playShaker(when, hit.velocity);
    opts.onDrumTransient?.(DRUM_MIC_GATE_MS);
  }

  function playPluck(freqHz: number, when: number, decaySec: number, velocity: number, pan: number, shimmer: boolean) {
    if (!ctx || !orchestraBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.16 * velocity, when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decaySec);
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, when);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(orchestraBus);
    } else {
      osc.connect(gain);
      gain.connect(orchestraBus);
    }
    osc.start(when);
    osc.stop(when + decaySec + 0.03);
    const voice = {
      stop: () => {
        try {
          osc.stop();
        } catch {
          // already stopped
        }
      },
    };
    capMelodic(voice);
    osc.onended = () => {
      const idx = liveMelodic.indexOf(voice);
      if (idx >= 0) liveMelodic.splice(idx, 1);
    };
    if (shimmer) {
      const oct = ctx.createOscillator();
      const og = ctx.createGain();
      oct.type = 'sine';
      oct.frequency.setValueAtTime(Math.min(2400, freqHz * 2), when);
      og.gain.setValueAtTime(0.0001, when);
      og.gain.exponentialRampToValueAtTime(0.04 * velocity, when + 0.02);
      og.gain.exponentialRampToValueAtTime(0.0001, when + decaySec * 0.8);
      oct.connect(og);
      og.connect(orchestraBus);
      oct.start(when);
      oct.stop(when + decaySec);
    }
  }

  function playBass(when: number, freqHz: number) {
    if (!ctx || !orchestraBus) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.min(179, freqHz), when);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(180, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.18, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(orchestraBus);
    osc.start(when);
    osc.stop(when + 0.46);
  }

  function playPad(when: number, freqs: readonly number[], dur: number) {
    if (!ctx || !orchestraBus) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, when);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.05, when + 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    filter.connect(gain);
    gain.connect(orchestraBus);
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(Math.max(250, Math.min(900, freq)), when);
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    }
  }

  function spawnNewStars(when: number) {
    const tier = arrangementTier(current.round);
    for (const star of current.stars) {
      if (knownStars.has(star.key)) continue;
      knownStars.add(star.key);
      const pluck = starPluckFor(star, current.breathIndex, tier);
      const retired = voices.spawn({ id: star.key, freqHz: pluck.freqHz, spawnedAt: when });
      if (retired) {
        // FIFO replacement: the oldest voice has already decayed or is released by the cap.
      }
      playPluck(pluck.freqHz, when, pluck.decaySec, pluck.velocity, pluck.pan, pluck.shimmer);
      opts.onStarTrigger?.(star.key);
    }
  }

  function scheduleBeat(when: number) {
    if (!current.mixer.orchestraOn && !current.mixer.drumsOn) return;
    const chord = chordForBreath(current.breathIndex);
    const tier = arrangementTier(current.round);
    const beatInCycle = beatIndex % current.beatsPerBreath;

    if (current.mixer.drumsOn) {
      const gain = grooveGainForRound(current.round, current.steadyBreaths);
      const hits = drumHitsForBeat(beatIndex, current.beatsPerBreath, gain);
      const beatSec = drumBeatSec(smoothedBpm ?? 72);
      for (const hit of hits) playDrumHit(hit, when + hit.offset * beatSec);
    }

    if (current.mixer.orchestraOn) {
      if (beatInCycle === 0) playBass(when, bassPulseHz(chord));
      if (tier !== 'early' && beatInCycle % 2 === 1) {
        const notes = chord.pitchClasses;
        const pc = notes[beatInCycle % notes.length] ?? chord.rootPc;
        playPluck(chordDegreeHz(chord, pc, 72), when, 0.32, 0.45, beatInCycle % 2 === 0 ? -0.35 : 0.35, false);
      }
      if (tier === 'deep' && beatInCycle === 0) {
        playPad(when, padVoicingHz(chord), drumBeatSec(smoothedBpm ?? 72) * current.beatsPerBreath);
      }
      spawnNewStars(when);
    }
  }

  function tick() {
    if (!ctx || !running || current.paused || !current.active) return;
    const sample = current.liveBpm && current.liveBpm >= 40 ? current.liveBpm : 72;
    smoothedBpm = smoothDrumBpm(smoothedBpm, sample);
    const beatSec = drumBeatSec(smoothedBpm);
    const now = ctx.currentTime;
    if (nextBeatTime < now - 0.05) nextBeatTime = now + 0.02;
    while (nextBeatTime < now + LOOKAHEAD_SEC) {
      scheduleBeat(nextBeatTime);
      beatIndex += 1;
      nextBeatTime += beatSec;
    }
  }

  function startClock() {
    if (!ensureGraph() || !ctx || !master) return;
    void ctx.resume?.().catch(() => {});
    master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.08);
    setBus(drumBus, current.mixer.drumsOn, current.mixer.drums);
    setBus(orchestraBus, current.mixer.orchestraOn, current.mixer.orchestra);
    setBus(breathBus, current.mixer.breathOn, current.mixer.breath);
    if (!running) {
      running = true;
      nextBeatTime = ctx.currentTime + 0.05;
      beatIndex = 0;
      timer = setInterval(tick, SCHEDULER_MS);
    }
  }

  function stopClock() {
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
    if (ctx && master) master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.06);
  }

  return {
    update(state) {
      current = state;
      if (state.active && !state.paused && state.phase !== 'rest') startClock();
      else stopClock();
      if (ctx) {
        setBus(drumBus, state.mixer.drumsOn, state.mixer.drums);
        setBus(orchestraBus, state.mixer.orchestraOn, state.mixer.orchestra);
        setBus(breathBus, state.mixer.breathOn, state.mixer.breath);
      }
    },

    playBreathTone(phase, durationSec) {
      if (!current.mixer.breathOn || !ensureGraph() || !ctx || !breathBus) return;
      void ctx.resume?.().catch(() => {});
      const chord = chordForBreath(current.breathIndex);
      const now = ctx.currentTime;
      const dur = Math.max(0.6, durationSec);
      const root = chordRootHz(chord, 60);
      const lift = phase === 'inhale' ? chordDegreeHz(chord, chord.fifthPc, 67) : chordRootHz(chord, 48);

      const tone = ctx.createOscillator();
      const toneGain = ctx.createGain();
      const toneFilter = ctx.createBiquadFilter();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(phase === 'inhale' ? root : chordDegreeHz(chord, chord.ninthPc, 64), now);
      tone.frequency.exponentialRampToValueAtTime(Math.max(80, lift), now + dur * 0.85);
      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(phase === 'inhale' ? 700 : 1400, now);
      toneFilter.frequency.exponentialRampToValueAtTime(phase === 'inhale' ? 1600 : 420, now + dur);
      toneGain.gain.setValueAtTime(0.0001, now);
      toneGain.gain.setTargetAtTime(0.07, now, 0.08);
      toneGain.gain.setTargetAtTime(0.0001, now + dur * 0.72, 0.08);
      tone.connect(toneFilter);
      toneFilter.connect(toneGain);
      toneGain.connect(breathBus);
      tone.start(now);
      tone.stop(now + dur + 0.04);

      const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const noise = noiseBuf.getChannelData(0);
      for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
      const air = ctx.createBufferSource();
      air.buffer = noiseBuf;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(phase === 'inhale' ? 420 : 1100, now);
      airFilter.frequency.exponentialRampToValueAtTime(phase === 'inhale' ? 1100 : 480, now + dur);
      airFilter.Q.value = 0.7;
      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.setTargetAtTime(0.018, now, 0.06);
      airGain.gain.setTargetAtTime(0.0001, now + dur * 0.75, 0.07);
      air.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(breathBus);
      air.start(now);
      air.stop(now + dur + 0.02);

      if (phase === 'exhale') {
        const low = ctx.createOscillator();
        const lowGain = ctx.createGain();
        low.type = 'sine';
        low.frequency.setValueAtTime(root / 2, now);
        lowGain.gain.setValueAtTime(0.0001, now);
        lowGain.gain.setTargetAtTime(0.04, now, 0.08);
        lowGain.gain.setTargetAtTime(0.0001, now + dur * 0.75, 0.08);
        low.connect(lowGain);
        lowGain.connect(breathBus);
        low.start(now);
        low.stop(now + dur + 0.03);
      }
    },

    stop() {
      stopClock();
    },

    dispose() {
      stopClock();
      voices.clear();
      liveMelodic.length = 0;
      knownStars = new Set();
      if (ctx) void ctx.close().catch(() => {});
      ctx = null;
      master = null;
    },
  };
}
