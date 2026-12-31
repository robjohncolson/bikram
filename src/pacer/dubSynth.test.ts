import { describe, expect, it, vi } from 'vitest';
import {
  DUB_432_SCALE_HZ,
  DUB_HOLD_HARMONIC_RATIOS,
  DUB_ROOT_HZ,
  createDubSynth,
  dubStepEvents,
} from './dubSynth';
import {
  MAX_VOICES_PER_STEP,
  assignStarVoices,
  starStepTriggers,
} from './starOrchestra';
import type { StarVoiceInput } from './starOrchestra';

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

  it('runs Pure Star Orchestra mode: silent with 0 stars, triggers voices & callback with stars, silences on setStars([])', () => {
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

      const onStarTrigger = vi.fn();
      const synth = createDubSynth({ createContext: () => fakeCtx, onStarTrigger });
      synth.update({
        active: true,
        paused: false,
        liveBpm: 60,
        phase: 'inhale',
        nostril: 'left',
        holdTier: 0,
        warmth: 0.3,
        volume: 0.5,
        cycleBeats: 4,
        stars: [],
      });
      // Advance a full 4-beat cycle with 0 stars -> strictly silent
      for (let t = 0.5; t <= 4.5; t += 0.5) {
        (fakeCtx as unknown as { currentTime: number }).currentTime = t;
        vi.advanceTimersByTime(40);
      }
      expect(fakeCtx.createOscillator).not.toHaveBeenCalled();
      expect(onStarTrigger).not.toHaveBeenCalled();

      // Add a single star and verify it triggers once per cycleBeats loop and invokes callback
      const solo: StarVoiceInput[] = [
        { key: 'solo-star', x: 180, y: 260, nx: 0.45, ny: 0.35, order: 0, nurtured: 0.7 },
      ];
      synth.setStars(solo);
      const callsBefore = (fakeCtx.createOscillator as ReturnType<typeof vi.fn>).mock.calls.length;
      for (let t = 5.0; t <= 9.5; t += 0.5) {
        (fakeCtx as unknown as { currentTime: number }).currentTime = t;
        vi.advanceTimersByTime(40);
      }
      expect((fakeCtx.createOscillator as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore);
      expect(onStarTrigger).toHaveBeenCalled();
      expect(onStarTrigger.mock.calls[0][0]).toBe('solo-star');

      // Clearing stars stops further triggers
      synth.setStars([]);
      const callsAfterClear = (fakeCtx.createOscillator as ReturnType<typeof vi.fn>).mock.calls.length;
      for (let t = 10.0; t <= 14.5; t += 0.5) {
        (fakeCtx as unknown as { currentTime: number }).currentTime = t;
        vi.advanceTimersByTime(40);
      }
      expect((fakeCtx.createOscillator as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAfterClear);

      synth.update({
        active: true,
        paused: true,
        liveBpm: 60,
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

describe('starOrchestra', () => {
  it('returns silence for 0 stars and exactly 1 note per dynamic cycleBeats loop for 1 star', () => {
    expect(assignStarVoices([], 8)).toEqual([]);
    expect(starStepTriggers([], 1, 'inhale', 8)).toEqual([]);

    const solo: StarVoiceInput[] = [
      { key: 'alpha-1', x: 200, y: 300, nx: 0.5, ny: 0.4, order: 0, nurtured: 0.5 },
    ];
    for (const cycleBeats of [4, 6, 8]) {
      const voices = assignStarVoices(solo, cycleBeats);
      expect(voices).toHaveLength(1);
      let fired = 0;
      for (let step = 0; step < cycleBeats * 2; step++) {
        fired += starStepTriggers(voices, step, 'inhale', cycleBeats).length;
      }
      expect(fired).toBe(1);
    }
  });

  it('keeps percussion and bass strictly on offbeat pockets (odd steps) across cycle lengths', () => {
    const sky: StarVoiceInput[] = Array.from({ length: 18 }, (_, i) => ({
      key: `sky-${i}`,
      x: 40 + (i % 6) * 180,
      y: 60 + Math.floor(i / 6) * 200,
      nx: (i % 6) / 5,
      ny: Math.floor(i / 6) / 2,
      order: i,
      nurtured: 0.5,
    }));

    for (const cycleBeats of [4, 6, 8]) {
      const voices = assignStarVoices(sky, cycleBeats);
      for (const v of voices) {
        if (v.isPercussion || v.voice === 'bass') {
          expect(v.step % 2).toBe(1);
        }
      }
      for (let step = 0; step < cycleBeats * 2; step += 2) {
        const ev = starStepTriggers(voices, step, 'inhale', cycleBeats);
        for (const t of ev) {
          expect(t.isPercussion).toBe(false);
          expect(t.voice).not.toBe('bass');
        }
      }
    }
  });

  it('groups linked constellation stars into one shared instrument type with distinct notes and steps', () => {
    const linkedAndSolo: StarVoiceInput[] = [
      { key: 'c-a', x: 200, y: 300, nx: 0.25, ny: 0.2, order: 0, nurtured: 0.6 },
      { key: 'c-b', x: 240, y: 300, nx: 0.30, ny: 0.5, order: 1, nurtured: 0.6 },
      { key: 'c-c', x: 280, y: 300, nx: 0.35, ny: 0.8, order: 2, nurtured: 0.6 },
      { key: 'far', x: 580, y: 300, nx: 0.80, ny: 0.5, order: 3, nurtured: 0.6 },
    ];
    const voices = assignStarVoices(linkedAndSolo, 8);
    const cluster = voices.filter((v) => v.key.startsWith('c-'));
    const far = voices.find((v) => v.key === 'far')!;

    expect(cluster).toHaveLength(3);
    expect(new Set(cluster.map((v) => v.clusterId)).size).toBe(1);
    expect(new Set(cluster.map((v) => v.voice)).size).toBe(1);
    expect(new Set(cluster.map((v) => v.freqHz)).size).toBe(3);
    expect(new Set(cluster.map((v) => v.step)).size).toBe(3);
    expect(far.clusterId).not.toBe(cluster[0].clusterId);
  });

  it('stays silent on rest, thins upper percussion on hold, and caps polyphony per step', () => {
    const crowded: StarVoiceInput[] = Array.from({ length: 24 }, (_, i) => ({
      key: `crowded-${i}`,
      x: 50 + (i % 6) * 200,
      y: 80 + Math.floor(i / 6) * 200,
      nx: (i % 6) / 5,
      ny: Math.floor(i / 6) / 3,
      order: i,
      nurtured: 0.8,
    }));
    const voices = assignStarVoices(crowded, 8);
    for (let step = 0; step < 16; step++) {
      expect(starStepTriggers(voices, step, 'rest', 8)).toEqual([]);
      const inhaleTrig = starStepTriggers(voices, step, 'inhale', 8);
      expect(inhaleTrig.length).toBeLessThanOrEqual(MAX_VOICES_PER_STEP);
      const holdTrig = starStepTriggers(voices, step, 'hold', 8);
      expect(holdTrig.length).toBeLessThanOrEqual(MAX_VOICES_PER_STEP);
      for (const t of holdTrig) {
        expect(['snare', 'hihat', 'hit']).not.toContain(t.voice);
      }
    }
  });
});
