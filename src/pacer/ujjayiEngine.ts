import {
  chordDegreeHz,
  chordRootHz,
  lowVocalChopHz,
} from './harmony';
import { chordForBreath, padVoicesForBreath, PAD_VOICE_MAX_HZ, PAD_VOICE_MIN_HZ } from './chordEngine';
import {
  DRUM_DUB_END_HZ,
  DRUM_DUB_LOWPASS_HZ,
  DRUM_DUB_START_HZ,
  DRUM_DUB_SWEEP_SEC,
  DRUM_KICK_END_HZ,
  DRUM_KICK_LOWPASS_HZ,
  DRUM_KICK_START_HZ,
  DRUM_KICK_SWEEP_SEC,
  DRUM_MIC_GATE_MS,
  drumBeatSec,
  drumHitsForBeat,
  grooveGainForStage,
  smoothDrumBpm,
  type DrumHit,
} from './drumGroove';
import type { SongStage } from './songArc';
import { arrangementTierForStage } from './songArc';
import type { StarVoiceInput } from './starOrchestra';
import {
  MAX_MELODIC_VOICES,
  bassPulseHz,
  createVoicePool,
  starPluckFor,
} from './ujjayiOrchestra';
import type { WalkBeatsPerBreath } from './walkPace';
import {
  SIDECHAIN_MUTE_RELEASE_SEC,
  SIDECHAIN_REST_GAIN,
  planSidechainDuck,
  sidechainReleaseCurve,
  type SidechainDuckEvent,
  type SidechainHitKind,
} from './sidechainPump';

/** +2.0 dB soprano lift, inside the requested 1.5–2.5 dB spotlight. */
export const PAD_SOPRANO_LIFT = 10 ** (2 / 20);

export const SIGNATURE_SOUNDSCAPE_ID = 'lush-procedural';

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
  phaseProgress: number;
  round: number;
  breathIndex: number;
  beatsPerBreath: WalkBeatsPerBreath;
  steadyBreaths: number;
  stage: SongStage;
  breakdown: boolean;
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
const CHOP_VOWELS = [
  [620, 980, 2280],
  [480, 760, 2210],
  [510, 1680, 2320],
] as const;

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
  let padBus: GainNode | null = null;
  let bassBus: GainNode | null = null;
  let breathBus: GainNode | null = null;
  let vocalBus: GainNode | null = null;
  let sidechainDuckGain: GainNode | null = null;
  let stageFilter: BiquadFilterNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let sidechainEvents: SidechainDuckEvent[] = [];
  let sidechainReleased = true;

  let smoothedBpm: number | null = null;
  let beatIndex = 0;
  let nextBeatTime = 0;
  let running = false;
  let knownStars = new Set<string>();
  const voices = createVoicePool();
  const liveMelodic: Array<{ stop: () => void }> = [];
  let delayL: DelayNode | null = null;
  let delayR: DelayNode | null = null;

  function capVoice(list: Array<{ stop: () => void }>, voice: { stop: () => void }, max: number) {
    list.push(voice);
    while (list.length > max) list.shift()?.stop();
  }

  let current: UjjayiEngineState = {
    active: false,
    paused: false,
    liveBpm: null,
    phase: 'rest',
    phaseProgress: 0,
    round: 1,
    breathIndex: 0,
    beatsPerBreath: 6,
    steadyBreaths: 0,
    stage: 1,
    breakdown: false,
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

    stageFilter = ctx.createBiquadFilter();
    stageFilter.type = 'lowpass';
    stageFilter.frequency.value = 12000;
    stageFilter.Q.value = 0.7;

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
    padBus = ctx.createGain();
    bassBus = ctx.createGain();
    breathBus = ctx.createGain();
    vocalBus = ctx.createGain();
    sidechainDuckGain = ctx.createGain();
    sidechainDuckGain.gain.value = SIDECHAIN_REST_GAIN;

    const vocalHigh = ctx.createBiquadFilter();
    vocalHigh.type = 'highpass';
    vocalHigh.frequency.value = 70;
    const vocalLow = ctx.createBiquadFilter();
    vocalLow.type = 'lowpass';
    vocalLow.frequency.value = 1600;

    drumBus.connect(eqLow);
    orchestraBus.connect(eqLow);
    padBus.connect(sidechainDuckGain);
    bassBus.connect(sidechainDuckGain);
    sidechainDuckGain.connect(eqLow);
    breathBus.connect(eqLow);
    vocalBus.connect(vocalHigh);
    vocalHigh.connect(vocalLow);
    vocalLow.connect(eqLow);
    eqLow.connect(eqHigh);
    eqHigh.connect(stageFilter);
    stageFilter.connect(limiter);
    limiter.connect(master);
    master.connect(ctx.destination);

    delayL = ctx.createDelay(1.2);
    delayR = ctx.createDelay(1.2);
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.28;
    const delayLp = ctx.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = 1600;
    delayL.connect(delayLp);
    delayLp.connect(delayFb);
    delayFb.connect(delayR);
    delayR.connect(delayL);
    delayL.connect(sidechainDuckGain);
    delayR.connect(sidechainDuckGain);
    return true;
  }

  function releaseSidechain(when: number) {
    if (!ctx || !sidechainDuckGain) return;
    sidechainDuckGain.gain.cancelScheduledValues(when);
    sidechainDuckGain.gain.setTargetAtTime(SIDECHAIN_REST_GAIN, when, SIDECHAIN_MUTE_RELEASE_SEC);
    sidechainEvents = [];
    sidechainReleased = true;
  }

  function triggerSidechain(when: number, kind: SidechainHitKind) {
    if (!ctx || !sidechainDuckGain || !current.mixer.drumsOn || current.paused) return;
    const planned = planSidechainDuck(
      when,
      current.stage,
      kind,
      smoothedBpm ?? 72,
      sidechainEvents,
      true,
    );
    if (!planned) return;
    const param = sidechainDuckGain.gain;
    param.cancelScheduledValues(when);
    param.setValueAtTime(Math.max(0.0001, planned.fromGain), when);
    param.linearRampToValueAtTime(planned.depth, when + planned.attackSec);
    try {
      param.setValueCurveAtTime(
        sidechainReleaseCurve(planned.depth),
        when + planned.attackSec,
        planned.recoverySec,
      );
    } catch {
      param.exponentialRampToValueAtTime(
        SIDECHAIN_REST_GAIN,
        when + planned.attackSec + planned.recoverySec,
      );
    }
    sidechainEvents.push(planned);
    if (sidechainEvents.length > 12) sidechainEvents.shift();
    sidechainReleased = false;
  }

  function setBus(bus: GainNode | null, on: boolean, volume: number) {
    if (!ctx || !bus) return;
    const target = on ? Math.max(0, Math.min(1, volume)) : 0.0001;
    bus.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
  }

  function setBreakdown(closed: boolean) {
    if (!ctx || !stageFilter) return;
    stageFilter.frequency.setTargetAtTime(closed ? 620 : 12000, ctx.currentTime, closed ? 0.28 : 0.16);
  }

  function playKickSweep(
    when: number,
    velocity: number,
    startHz: number,
    endHz: number,
    sweepSec: number,
    lowpassHz: number,
    decaySec: number,
  ) {
    if (!ctx || !drumBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, when);
    osc.frequency.exponentialRampToValueAtTime(endHz, when + sweepSec);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(lowpassHz, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.55 * velocity, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decaySec);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    osc.start(when);
    osc.stop(when + decaySec + 0.02);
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

  function playNoiseHit(when: number, velocity: number, freq: number, dur: number, peak: number) {
    if (!ctx || !drumBus) return;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak * velocity, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    src.start(when);
    src.stop(when + dur + 0.01);
  }

  function playTom(when: number, velocity: number) {
    if (!ctx || !drumBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(168, when);
    osc.frequency.exponentialRampToValueAtTime(92, when + 0.12);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.16 * velocity, when + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(drumBus);
    osc.start(when);
    osc.stop(when + 0.18);
  }

  function playDrumHit(hit: DrumHit, when: number) {
    if (hit.kind === 'kick') {
      playKickSweep(
        when,
        hit.velocity,
        DRUM_KICK_START_HZ,
        DRUM_KICK_END_HZ,
        DRUM_KICK_SWEEP_SEC,
        DRUM_KICK_LOWPASS_HZ,
        0.22,
      );
      triggerSidechain(when, 'kick');
    } else if (hit.kind === 'dub') {
      playKickSweep(
        when,
        hit.velocity,
        DRUM_DUB_START_HZ,
        DRUM_DUB_END_HZ,
        DRUM_DUB_SWEEP_SEC,
        DRUM_DUB_LOWPASS_HZ,
        0.14,
      );
      triggerSidechain(when, 'dub');
    } else if (hit.kind === 'rim') playRim(when, hit.velocity, false);
    else if (hit.kind === 'ghost') playRim(when, hit.velocity, true);
    else if (hit.kind === 'hat') playNoiseHit(when, hit.velocity, 6400, 0.12, 0.035);
    else if (hit.kind === 'tom') playTom(when, hit.velocity);
    else playNoiseHit(when, hit.velocity, 5200, 0.05, 0.045);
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
    capVoice(liveMelodic, voice, MAX_MELODIC_VOICES);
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
      og.gain.exponentialRampToValueAtTime(0.028 * velocity, when + 0.02);
      og.gain.exponentialRampToValueAtTime(0.0001, when + decaySec * 0.8);
      oct.connect(og);
      og.connect(orchestraBus);
      oct.start(when);
      oct.stop(when + decaySec);
    }
  }

  function playBass(when: number, freqHz: number) {
    if (!ctx || !bassBus) return;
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
    gain.connect(bassBus);
    osc.start(when);
    osc.stop(when + 0.46);
  }

  function playPadVoice(
    when: number,
    freq: number,
    dur: number,
    cutoffHz: number,
    peak: number,
  ) {
    if (!ctx || !padBus) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, when);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(PAD_VOICE_MIN_HZ, Math.min(PAD_VOICE_MAX_HZ, freq)), when);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(padBus);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  function playPad(when: number, freqs: readonly number[], dur: number, warm: boolean) {
    if (!ctx || !padBus || freqs.length === 0) return;
    const ranked = [...freqs].sort((a, b) => a - b);
    const top = ranked[ranked.length - 1];
    const peak = warm ? 0.068 : 0.05;
    const cutoff = warm ? 720 : 900;
    for (const freq of ranked.slice(0, -1)) {
      playPadVoice(when, freq, dur, cutoff, peak);
    }
    playPadVoice(when, top, dur, warm ? 980 : 1240, peak * PAD_SOPRANO_LIFT);
  }

  function playChop(when: number, freqHz: number, vowel: number, pan: number) {
    if (!ctx || !vocalBus) return;
    const formants = CHOP_VOWELS[vowel % CHOP_VOWELS.length];
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freqHz, when);
    const mix = ctx.createGain();
    mix.gain.setValueAtTime(0.0001, when);
    mix.gain.exponentialRampToValueAtTime(0.038, when + 0.008);
    mix.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
    for (const freq of formants) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      filter.Q.value = 7;
      osc.connect(filter);
      filter.connect(mix);
    }
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, when);
      mix.connect(panner);
      panner.connect(vocalBus);
      if (delayL && delayR) {
        panner.connect(pan < 0 ? delayL : delayR);
      }
    } else {
      mix.connect(vocalBus);
      mix.connect(delayL ?? vocalBus);
    }
    osc.start(when);
    osc.stop(when + 0.18);
    opts.onDrumTransient?.(40);
  }

  function spawnNewStars(when: number) {
    const tier = arrangementTierForStage(current.stage);
    for (const star of current.stars) {
      if (knownStars.has(star.key)) continue;
      knownStars.add(star.key);
      const pluck = starPluckFor(star, current.breathIndex, tier);
      voices.spawn({ id: star.key, freqHz: pluck.freqHz, spawnedAt: when });
      playPluck(pluck.freqHz, when, pluck.decaySec, pluck.velocity, pluck.pan, pluck.shimmer);
      opts.onStarTrigger?.(star.key);
    }
  }

  function scheduleBeat(when: number) {
    const chord = chordForBreath(current.breathIndex);
    const floating = true;
    const beatInCycle = beatIndex % current.beatsPerBreath;
    const beatSec = drumBeatSec(smoothedBpm ?? 72);
    const quiet = current.paused || current.breakdown;

    if (current.mixer.orchestraOn) {
      playPad(when, padVoicesForBreath(current.breathIndex), beatSec * (quiet ? 2 : 1), current.stage >= 4);
      if (!quiet) {
        if (beatInCycle === 0) playBass(when, bassPulseHz(chord));
        spawnNewStars(when);
      }
    }

    if (!quiet && current.mixer.drumsOn) {
      const gain = grooveGainForStage(current.stage, current.steadyBreaths);
      const hits = drumHitsForBeat(beatIndex, current.beatsPerBreath, gain, {
        stage: current.stage,
        breathCycle: current.breathIndex,
        floating,
      });
      for (const hit of hits) playDrumHit(hit, when + hit.offset * beatSec);
    }

    if (!quiet && current.stage >= 3 && beatInCycle % 4 === 1) {
      const dotted = beatSec * 0.75;
      if (delayL) delayL.delayTime.setTargetAtTime(dotted, when, 0.05);
      if (delayR) delayR.delayTime.setTargetAtTime(dotted, when, 0.05);
      playChop(
        when + beatSec * 0.5,
        lowVocalChopHz(chord, beatIndex),
        beatIndex,
        beatInCycle % 8 === 1 ? -0.45 : 0.45,
      );
    }
  }

  function tick() {
    if (!ctx || !running || !current.active) return;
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
    setBus(drumBus, current.mixer.drumsOn && !current.paused, current.mixer.drums);
    setBus(orchestraBus, current.mixer.orchestraOn, current.mixer.orchestra);
    setBus(padBus, current.mixer.orchestraOn, current.mixer.orchestra);
    setBus(bassBus, current.mixer.orchestraOn, current.mixer.orchestra);
    setBus(breathBus, current.mixer.breathOn && !current.paused, current.mixer.breath);
    setBus(vocalBus, !current.paused, 0.72);
    if ((!current.mixer.drumsOn || current.paused || current.breakdown) && !sidechainReleased) {
      releaseSidechain(ctx.currentTime);
    }
    setBreakdown(current.paused || current.breakdown);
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
      if (state.active && state.phase !== 'rest') startClock();
      else stopClock();
      if (ctx) {
        setBus(drumBus, state.mixer.drumsOn && !state.paused, state.mixer.drums);
        setBus(orchestraBus, state.mixer.orchestraOn, state.mixer.orchestra);
        setBus(padBus, state.mixer.orchestraOn, state.mixer.orchestra);
        setBus(bassBus, state.mixer.orchestraOn, state.mixer.orchestra);
        setBus(breathBus, state.mixer.breathOn && !state.paused, state.mixer.breath);
        setBus(vocalBus, !state.paused && state.stage >= 3, 0.72);
        setBreakdown(state.paused || state.breakdown);
        if ((!state.mixer.drumsOn || state.paused || state.breakdown) && !sidechainReleased) {
          releaseSidechain(ctx.currentTime);
        }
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
      drumBus = null;
      orchestraBus = null;
      padBus = null;
      bassBus = null;
      breathBus = null;
      vocalBus = null;
      sidechainDuckGain = null;
      sidechainEvents = [];
      sidechainReleased = true;
    },
  };
}
