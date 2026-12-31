import { describe, expect, it, vi } from 'vitest';
import {
  DUB_432_SCALE_HZ,
  DUB_HOLD_HARMONIC_RATIOS,
  DUB_ROOT_HZ,
  createDubSynth,
  dubStepEvents,
} from './dubSynth';

describe('dubSynth', () => {
  it('tunes the dub bass scale to 432 Hz just-intonation ratios', () => {
    expect(DUB_ROOT_HZ).toBe(54);
    expect(DUB_432_SCALE_HZ[0]).toBeCloseTo(54, 5);
    expect(DUB_432_SCALE_HZ[1]).toBeCloseTo(64.8, 5);
    expect(DUB_432_SCALE_HZ[2]).toBeCloseTo(72, 5);
    expect(DUB_432_SCALE_HZ[3]).toBeCloseTo(81, 5);
    expect(DUB_432_SCALE_HZ[4]).toBeCloseTo(97.2, 5);
    expect(DUB_HOLD_HARMONIC_RATIOS.length).toBe(10);
  });

  it('never fires drums or bass on the heartbeat itself (even steps 0, 2, 4, 6)', () => {
    for (const phase of ['inhale', 'exhale', 'hold', 'pulse', 'rest'] as const) {
      for (const bar of [0, 1, 2, 3]) {
        for (const step of [0, 2, 4, 6]) {
          const ev = dubStepEvents(step, bar, { phase, nostril: 'left', holdTier: 2, warmth: 0.5 });
          expect(ev.subDrop).toBe(false);
          expect(ev.rim).toBe(false);
          expect(ev.bassHz).toBeNull();
          expect(ev.padHz).toBeNull();
        }
      }
    }
  });

  it('plays offbeat meditative dub groove during breathing, drops rim & swells 432 Hz pad on hold, and rests silently', () => {
    const in1 = dubStepEvents(1, 0, { phase: 'inhale', nostril: 'left', holdTier: 0, warmth: 0.5 });
    const in3 = dubStepEvents(3, 0, { phase: 'inhale', nostril: 'left', holdTier: 0, warmth: 0.5 });
    const ex5 = dubStepEvents(5, 1, { phase: 'exhale', nostril: 'right', holdTier: 0, warmth: 0.5 });
    expect(in1.rim).toBe(true);
    expect(in1.bassHz).toBe(DUB_ROOT_HZ);
    expect(in1.pan).toBeLessThan(0);
    expect(in3.subDrop).toBe(true);
    expect(ex5.rim).toBe(true);
    expect(ex5.bassHz).toBe(DUB_432_SCALE_HZ[1]);
    expect(ex5.pan).toBeGreaterThan(0);
    expect(in1.filterCutoffHz).toBeGreaterThan(ex5.filterCutoffHz);

    // Hold drops upper percussion, thins subDrop to step 7, and rises padHz with holdTier
    const hold1 = dubStepEvents(1, 0, { phase: 'hold', nostril: 'both', holdTier: 0, warmth: 0.5 });
    const hold5 = dubStepEvents(5, 0, { phase: 'hold', nostril: 'both', holdTier: 0, warmth: 0.5 });
    const hold7 = dubStepEvents(7, 0, { phase: 'hold', nostril: 'both', holdTier: 0, warmth: 0.5 });
    const holdHigh = dubStepEvents(1, 0, { phase: 'hold', nostril: 'both', holdTier: 9, warmth: 0.5 });
    expect(hold1.rim).toBe(false);
    expect(hold5.rim).toBe(false);
    expect(hold1.subDrop).toBe(false);
    expect(hold7.subDrop).toBe(true);
    expect(hold1.padHz).toBe(216);
    expect(holdHigh.padHz!).toBeGreaterThan(hold1.padHz!);

    // Rest emits zero hits
    for (let s = 0; s < 8; s++) {
      const r = dubStepEvents(s, 0, { phase: 'rest', nostril: 'both', holdTier: 3, warmth: 1 });
      expect(r.subDrop).toBe(false);
      expect(r.rim).toBe(false);
      expect(r.bassHz).toBeNull();
      expect(r.padHz).toBeNull();
    }
  });

  it('starts, updates, pauses/stops, and disposes cleanly with a stub AudioContext', () => {
    vi.useFakeTimers();
    try {
      const makeParam = () => ({
        value: 0,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      });
      const makeNode = () => ({
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        gain: makeParam(),
        frequency: makeParam(),
        Q: makeParam(),
        delayTime: makeParam(),
        pan: makeParam(),
        type: 'sine',
      });
      const fakeCtx = {
        currentTime: 0,
        state: 'running',
        destination: {},
        resume: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
        createGain: vi.fn(makeNode),
        createDelay: vi.fn(makeNode),
        createBiquadFilter: vi.fn(makeNode),
        createOscillator: vi.fn(makeNode),
        createStereoPanner: vi.fn(makeNode),
      } as unknown as AudioContext;

      const synth = createDubSynth({ createContext: () => fakeCtx });
      synth.update({
        active: true,
        paused: false,
        liveBpm: 72,
        phase: 'inhale',
        nostril: 'left',
        holdTier: 0,
        warmth: 0.3,
        volume: 0.5,
      });
      // Step 0 is on the heartbeat -> zero oscillators fired at t=0
      expect(fakeCtx.createOscillator).not.toHaveBeenCalled();

      // Advance past the first offbeat (step 1) -> rim + bass oscillators fire
      (fakeCtx as unknown as { currentTime: number }).currentTime = 0.5;
      vi.advanceTimersByTime(40);
      expect(fakeCtx.createOscillator).toHaveBeenCalled();

      synth.update({
        active: true,
        paused: true,
        liveBpm: 72,
        phase: 'hold',
        nostril: 'both',
        holdTier: 2,
        warmth: 0.6,
        volume: 0.5,
      });
      synth.stop();
      synth.dispose();
      expect(fakeCtx.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
