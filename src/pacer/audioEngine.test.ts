import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHORT_CLASS } from './programs';
import { compileClassTimeline } from './timeline';
import { createClassAudioEngine } from './audioEngine';

function createFakeAudio() {
  let time = 10;
  const startedOsc: { startAt: number; stopAt?: number; stoppedImmediately?: boolean }[] = [];
  const startedBuffers: { startAt: number; stoppedImmediately?: boolean }[] = [];

  const makeParam = (initial = 1) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const ctx = {
    get currentTime() {
      return time;
    },
    state: 'running',
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createGain: () => ({
      gain: makeParam(1),
      connect: vi.fn(),
    }),
    createOscillator: () => {
      const rec = { startAt: 0, stopAt: undefined as number | undefined, stoppedImmediately: false };
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect: vi.fn(),
        onended: null as (() => void) | null,
        start: (when = 0) => {
          rec.startAt = when;
          startedOsc.push(rec);
        },
        stop: (when = 0) => {
          if (when === 0) rec.stoppedImmediately = true;
          else rec.stopAt = when;
        },
      };
    },
    createBufferSource: () => {
      const rec = { startAt: 0, stoppedImmediately: false };
      return {
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        onended: null as (() => void) | null,
        start: (when = 0) => {
          rec.startAt = when;
          startedBuffers.push(rec);
        },
        stop: (when = 0) => {
          if (when === 0) rec.stoppedImmediately = true;
        },
      };
    },
    decodeAudioData: vi.fn(async () => ({ duration: 2.5 } as AudioBuffer)),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    advance: (sec: number) => {
      time += sec;
    },
    startedOsc,
    startedBuffers,
  };
}

describe('createClassAudioEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('synchronizes breath swells, events, pause freeze, breath-start resume, and seek', async () => {
    const fake = createFakeAudio();
    let wall = 100;
    const onComplete = vi.fn();
    const timeline = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6 });

    const engine = createClassAudioEngine({
      wallNow: () => wall,
      createContext: () => fake.ctx,
      fetchClip: async () => new ArrayBuffer(8),
      onComplete,
    });

    engine.start(timeline, 0);
    expect(engine.state).toBe('running');
    expect(engine.currentSeconds()).toBeCloseTo(0, 5);
    expect(fake.startedOsc.length).toBeGreaterThan(0);

    // Advance 4.2 seconds along the audio & wall clock
    fake.advance(4.2);
    wall += 4.2;
    vi.advanceTimersByTime(4200);
    expect(engine.currentSeconds()).toBeCloseTo(4.2, 2);

    // Pause freezes clock and stops all active oscillators immediately
    engine.pause();
    expect(engine.state).toBe('paused');
    const frozen = engine.currentSeconds();
    expect(frozen).toBeCloseTo(4.2, 2);
    expect(fake.startedOsc.every((o) => o.stoppedImmediately)).toBe(true);

    // Time passing while paused does not advance the class clock
    fake.advance(5);
    wall += 5;
    vi.advanceTimersByTime(5000);
    expect(engine.currentSeconds()).toBeCloseTo(frozen, 2);

    // Resume snaps back to start of interrupted breath (0s) cleanly
    engine.resume();
    expect(engine.state).toBe('running');
    expect(engine.currentSeconds()).toBeCloseTo(0, 2);

    // Seek directly to Pose 2 startSec
    const pose2Start = timeline.poses[1].startSec;
    engine.seek(pose2Start);
    expect(engine.currentSeconds()).toBeCloseTo(pose2Start, 2);

    // Stall catch-up: wall advances 10s while audio clock stood still
    wall += 10;
    vi.advanceTimersByTime(100);
    expect(engine.currentSeconds()).toBeCloseTo(pose2Start + 10, 1);

    // Seeking to end triggers completion
    engine.seek(timeline.totalSec);
    vi.advanceTimersByTime(50);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(engine.state).toBe('stopped');

    engine.dispose();
  });

  it('plays decoded voice buffers when prefetched', async () => {
    const fake = createFakeAudio();
    let wall = 10;
    const timeline = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6 });

    const engine = createClassAudioEngine({
      wallNow: () => wall,
      createContext: () => fake.ctx,
      fetchClip: async () => new ArrayBuffer(8),
    });

    engine.start(timeline, 0);
    // Flush fetch + decodeAudioData + cache store microtasks
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // Advance to the first walk-in guide clip (already decoded in cache!)
    const firstGuide = timeline.events.find((e) => e.kind === 'guide' && e.atSec > 0)!;
    fake.advance(firstGuide.atSec);
    wall += firstGuide.atSec;
    vi.advanceTimersByTime(100);

    expect(fake.startedBuffers.length).toBeGreaterThan(0);
    engine.dispose();
  });

  it('maintains clock continuity across live setTempoRate changes', () => {
    const fake = createFakeAudio();
    let wall = 20;
    const timeline = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6 });

    const engine = createClassAudioEngine({
      wallNow: () => wall,
      createContext: () => fake.ctx,
      fetchClip: async () => new ArrayBuffer(8),
    });

    engine.start(timeline, 0);
    expect(engine.getTempoRate()).toBe(1);

    // Run 4 real seconds at 1.0× -> 4.0 timeline sec
    fake.advance(4);
    wall += 4;
    expect(engine.currentSeconds()).toBeCloseTo(4, 3);

    // Speed up to 1.5× -> 4 real seconds advance 6.0 timeline sec (total 10.0)
    engine.setTempoRate(1.5);
    expect(engine.getTempoRate()).toBeCloseTo(1.5, 3);
    expect(engine.currentSeconds()).toBeCloseTo(4, 3);
    fake.advance(4);
    wall += 4;
    expect(engine.currentSeconds()).toBeCloseTo(10, 3);

    // Slow down to 0.75× -> 4 real seconds advance 3.0 timeline sec (total 13.0)
    engine.setTempoRate(0.75);
    expect(engine.currentSeconds()).toBeCloseTo(10, 3);
    fake.advance(4);
    wall += 4;
    expect(engine.currentSeconds()).toBeCloseTo(13, 3);

    engine.dispose();
  });

  it('advances along wall clock and retries resume when AudioContext is suspended', () => {
    let time = 10;
    let state: AudioContextState = 'suspended';
    const resume = vi.fn(() => Promise.resolve());
    const startedOsc: number[] = [];
    const makeParam = (initial = 1) => ({
      value: initial,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const fakeCtx = {
      get currentTime() {
        return time;
      },
      get state() {
        return state;
      },
      destination: {},
      resume,
      close: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createGain: () => ({ gain: makeParam(1), connect: vi.fn() }),
      createOscillator: () => ({
        type: 'sine',
        frequency: makeParam(440),
        connect: vi.fn(),
        onended: null as (() => void) | null,
        start: (when = 0) => startedOsc.push(when),
        stop: vi.fn(),
      }),
    } as unknown as AudioContext;

    let wall = 50;
    const timeline = compileClassTimeline(SHORT_CLASS, { beatsPerBar: 6 });
    const engine = createClassAudioEngine({
      wallNow: () => wall,
      createContext: () => fakeCtx,
    });

    engine.start(timeline, 0);
    // Wall clock moves 2.5s while AudioContext stays suspended and currentTime stays frozen
    wall += 2.5;
    vi.advanceTimersByTime(600);
    expect(engine.currentSeconds()).toBeCloseTo(2.5, 2);
    expect(resume.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(startedOsc.length).toBe(0);

    // Once AudioContext resumes, stall recovery resyncs clock and breath swells play
    state = 'running';
    wall += 0.1;
    vi.advanceTimersByTime(100);
    expect(engine.currentSeconds()).toBeCloseTo(2.6, 1);

    // Advance to 5.9s so the 6.0s breath swell enters the 200ms lookahead window
    time += 3.3;
    wall += 3.3;
    vi.advanceTimersByTime(100);
    expect(startedOsc.length).toBeGreaterThan(0);
    engine.dispose();
  });
});
