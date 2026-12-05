import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BOWL_BASE_HZ,
  BOWL_BEAT_HZ,
  BOWL_PARTIALS,
  BREATH_CUE_ASCENT,
  BREATH_CUE_BASE_HZ,
  BREATH_CUE_DESCENT,
  QigongAudioEngine,
  createQigongAudioEngine,
} from './audio';

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
  cancelScheduledValues = vi.fn();
  setTargetAtTime = vi.fn();
}

class FakeOscillator {
  type: OscillatorType = 'sine';
  frequency = new FakeParam();
  detune = new FakeParam();
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class FakeGain {
  gain = new FakeParam();
  connect = vi.fn();
}

class FakeContext {
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = {};
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => Promise.resolve());
  createOscillator = vi.fn(() => {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  });
  createGain = vi.fn(() => {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  });
}

function installContext(): FakeContext {
  const ctx = new FakeContext();
  vi.stubGlobal('AudioContext', function MockAudioContext() {
    return ctx;
  });
  return ctx;
}

/** First scheduled frequency of an oscillator, i.e. its voice's pitch. */
function startFreq(osc: FakeOscillator): number {
  return osc.frequency.setValueAtTime.mock.calls[0][0] as number;
}

/** The target of the first exponential frequency ramp, i.e. where a ping lands. */
function rampTarget(osc: FakeOscillator): number {
  return osc.frequency.exponentialRampToValueAtTime.mock.calls[0][0] as number;
}

class FakeUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  lang = '';
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('QigongAudioEngine in a host without Web Audio', () => {
  it('treats every call as a quiet no-op and disposes cleanly', () => {
    const engine = new QigongAudioEngine('chimes-only');
    expect(() => {
      engine.start();
      engine.playBowl();
      engine.playBreathCue('inhale');
      engine.playSoftTick();
      engine.speakCue('Rest in the lower Dan Tian.');
      engine.stopVoice();
      engine.dispose();
      engine.dispose();
    }).not.toThrow();
  });
});

describe('singing bowl', () => {
  it('layers three warm partials as paired voices beating 1.5 Hz apart', () => {
    const ctx = installContext();
    const engine = createQigongAudioEngine('chimes-only');
    engine.start();
    engine.playBowl();

    // Two detuned voices for each of the three partials.
    expect(ctx.oscillators).toHaveLength(BOWL_PARTIALS.length * 2);
    expect(ctx.oscillators.every((osc) => osc.type === 'sine')).toBe(true);

    const frequencies = ctx.oscillators.map(startFreq);
    const near = (expected: number) =>
      frequencies.some((freq) => Math.abs(freq - expected) < 1e-9);
    for (const partial of BOWL_PARTIALS) {
      const centre = BOWL_BASE_HZ * partial;
      expect(near(centre - BOWL_BEAT_HZ / 2)).toBe(true);
      expect(near(centre + BOWL_BEAT_HZ / 2)).toBe(true);
    }

    // Every voice rings, begins with a gentle attack and ends by decay.
    for (const osc of ctx.oscillators) {
      expect(osc.start).toHaveBeenCalledOnce();
      expect(osc.stop).toHaveBeenCalledOnce();
      const gainEnvelopes = ctx.gains.slice(1); // [0] is the master
      expect(gainEnvelopes.length).toBe(ctx.oscillators.length);
    }
    const envelope = ctx.gains[1];
    expect(envelope.gain.exponentialRampToValueAtTime).toHaveBeenCalledTimes(2);
    const attack = envelope.gain.exponentialRampToValueAtTime.mock.calls[0][1] as number;
    expect(attack).toBeGreaterThan(0.01);
    expect(attack).toBeLessThan(0.2);

    // One shared master at a sane level, routed to the destination.
    expect(ctx.gains[0].gain.value).toBe(0.9);
    expect(ctx.gains[0].connect).toHaveBeenCalledWith(ctx.destination);
  });

  it('accepts a custom pitch and duration without losing the partial shape', () => {
    const ctx = installContext();
    const engine = new QigongAudioEngine();
    engine.playBowl(108, 6);
    expect(ctx.oscillators).toHaveLength(6);
    const frequencies = ctx.oscillators.map(startFreq);
    expect(frequencies.some((freq) => Math.abs(freq - 108) < 1e-9)).toBe(false);
    expect(frequencies.some((freq) => Math.abs(freq - (108 - BOWL_BEAT_HZ / 2)) < 1e-9)).toBe(true);
  });
});

describe('breath turn chime', () => {
  it('rises a fifth on the inhale and falls a fourth on the exhale', () => {
    const ctx = installContext();
    const engine = new QigongAudioEngine('chimes-only');

    engine.playBreathCue('inhale');
    engine.playBreathCue('exhale');

    expect(ctx.oscillators).toHaveLength(2);
    const [inhale, exhale] = ctx.oscillators;
    expect(inhale.type).toBe('triangle');
    expect(exhale.type).toBe('triangle');

    expect(startFreq(inhale)).toBe(BREATH_CUE_BASE_HZ);
    expect(rampTarget(inhale)).toBeCloseTo(BREATH_CUE_BASE_HZ * BREATH_CUE_ASCENT);
    expect(rampTarget(inhale)).toBeGreaterThan(startFreq(inhale));

    expect(startFreq(exhale)).toBe(BREATH_CUE_BASE_HZ);
    expect(rampTarget(exhale)).toBeCloseTo(BREATH_CUE_BASE_HZ * BREATH_CUE_DESCENT);
    expect(rampTarget(exhale)).toBeLessThan(startFreq(exhale));
  });

  it('keeps the turn cue quiet', () => {
    const ctx = installContext();
    new QigongAudioEngine().playBreathCue('inhale');
    const envelope = ctx.gains[1];
    const peak = envelope.gain.exponentialRampToValueAtTime.mock.calls[0][0] as number;
    expect(peak).toBeLessThanOrEqual(0.1);
  });
});

describe('soft woodblock tick', () => {
  it('is a short, muted percussive pulse', () => {
    const ctx = installContext();
    new QigongAudioEngine().playSoftTick();
    expect(ctx.oscillators).toHaveLength(1);
    const [tick] = ctx.oscillators;
    expect(tick.type).toBe('triangle');
    expect(startFreq(tick)).toBeGreaterThan(rampTarget(tick));
    const envelope = ctx.gains[1];
    const peak = envelope.gain.exponentialRampToValueAtTime.mock.calls[0][0] as number;
    expect(peak).toBeLessThan(0.2);
  });
});

describe('mode handling', () => {
  it('silent mode creates no audio at all, even after start()', () => {
    const ctx = installContext();
    const engine = new QigongAudioEngine('chimes-only');
    engine.setMode('silent');
    expect(engine.mode).toBe('silent');
    engine.start();
    engine.playBowl();
    engine.playBreathCue('inhale');
    engine.playSoftTick();
    expect(ctx.createGain).not.toHaveBeenCalled();
    expect(ctx.createOscillator).not.toHaveBeenCalled();
  });

  it('resumes a suspended context on start()', () => {
    const ctx = installContext();
    ctx.state = 'suspended';
    new QigongAudioEngine().start();
    expect(ctx.resume).toHaveBeenCalledOnce();
  });

  it('falls back to webkitAudioContext where only the legacy name exists', () => {
    const ctx = new FakeContext();
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', function LegacyAudioContext() {
      return ctx;
    });
    const engine = new QigongAudioEngine();
    engine.playSoftTick();
    expect(ctx.oscillators).toHaveLength(1);
    engine.dispose();
    expect(ctx.close).toHaveBeenCalledOnce();
  });
});

describe('sparse voice cue', () => {
  it('speaks one trimmed line only in the sparse-voice mode', () => {
    installContext();
    const synth = { speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);

    const engine = new QigongAudioEngine('chimes-and-sparse-voice');
    engine.speakCue('  Rest the attention in the lower Dan Tian.  ');

    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalledOnce();
    const spoken = synth.speak.mock.calls[0][0] as FakeUtterance;
    expect(spoken.text).toBe('Rest the attention in the lower Dan Tian.');
    expect(spoken.rate).toBeLessThan(1);
    expect(spoken.lang).toBe('en-US');

    engine.setMode('chimes-only');
    engine.speakCue('This line stays silent.');
    expect(synth.speak).toHaveBeenCalledTimes(1);
  });

  it('never speaks an empty line', () => {
    const synth = { speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    new QigongAudioEngine('chimes-and-sparse-voice').speakCue('   ');
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('degrades to silence when the host has no speech engine', () => {
    const engine = new QigongAudioEngine('chimes-and-sparse-voice');
    expect(() => engine.speakCue('A line with no engine to say it.')).not.toThrow();
  });
});

describe('disposal', () => {
  it('closes the context once and refuses to make further sound', () => {
    const ctx = installContext();
    const engine = new QigongAudioEngine();
    engine.playBowl();
    expect(ctx.oscillators).toHaveLength(6);

    engine.dispose();
    expect(ctx.close).toHaveBeenCalledOnce();

    engine.playBowl();
    engine.playSoftTick();
    expect(ctx.oscillators).toHaveLength(6);

    engine.dispose();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it('cancels narration when disposed', () => {
    const synth = { speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    const engine = new QigongAudioEngine('chimes-and-sparse-voice');
    engine.speakCue('Sealing the qi.');
    synth.cancel.mockClear();
    engine.dispose();
    expect(synth.cancel).toHaveBeenCalled();
  });
});
