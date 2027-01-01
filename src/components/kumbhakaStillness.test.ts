import { describe, expect, it } from 'vitest';
import {
  KUMBHAKA_ENTRY_GRACE_SEC,
  KUMBHAKA_STILLNESS_RESUME_SEC,
  createKumbhakaStillnessState,
  stepKumbhakaStillness,
} from './kumbhakaStillness';

describe('stillness-gated Kumbhaka', () => {
  it('pauses hold progress on detected breath and resumes after stillness', () => {
    let state = createKumbhakaStillnessState();
    for (let i = 0; i < 8; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: true,
        inHold: true,
        dt: 0.1,
        liveState: 'quiet',
        snrDb: 1,
      });
    }
    expect(state.holdElapsedSec).toBeCloseTo(0.8, 5);
    expect(state.paused).toBe(false);

    for (let i = 0; i < 4; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: true,
        inHold: true,
        dt: 0.1,
        liveState: 'inhaling',
        snrDb: 12,
      });
    }
    const pausedAt = state.holdElapsedSec;
    expect(state.paused).toBe(true);

    state = stepKumbhakaStillness(state, {
      micActive: true,
      inHold: true,
      dt: 0.2,
      liveState: 'exhaling',
      snrDb: 11,
    });
    expect(state.holdElapsedSec).toBeCloseTo(pausedAt, 5);

    const resumeSteps = Math.ceil(KUMBHAKA_STILLNESS_RESUME_SEC / 0.1);
    for (let i = 0; i < resumeSteps; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: true,
        inHold: true,
        dt: 0.1,
        liveState: 'quiet',
        snrDb: 1,
      });
    }
    expect(state.paused).toBe(false);
    expect(state.holdElapsedSec).toBeGreaterThan(pausedAt);
  });

  it('ignores trailing breath during the Kumbhaka entry grace window', () => {
    let state = createKumbhakaStillnessState();
    const graceSteps = Math.floor(KUMBHAKA_ENTRY_GRACE_SEC / 0.1);
    for (let i = 0; i < graceSteps; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: true,
        inHold: true,
        dt: 0.1,
        liveState: 'exhaling',
        snrDb: 12,
      });
    }
    expect(state.paused).toBe(false);
    expect(state.holdElapsedSec).toBeCloseTo(graceSteps * 0.1, 5);

    for (let i = 0; i < 4; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: true,
        inHold: true,
        dt: 0.1,
        liveState: 'inhaling',
        snrDb: 12,
      });
    }
    expect(state.paused).toBe(true);
  });

  it('keeps timed progression when the mic is off', () => {
    let state = createKumbhakaStillnessState();
    for (let i = 0; i < 10; i++) {
      state = stepKumbhakaStillness(state, {
        micActive: false,
        inHold: true,
        dt: 0.1,
        liveState: 'inhaling',
        snrDb: 14,
      });
    }
    expect(state.paused).toBe(false);
    expect(state.holdElapsedSec).toBeCloseTo(1, 5);
  });
});
