import { describe, expect, it, vi } from 'vitest';
import {
  ZONE2_BREATH_CHIME_GATE_MS,
  playZone2BreathCue,
  zone2BreathPhaseSec,
} from './cues';
import { DEFAULT_ZONE2_PREFS, normalizeZone2Prefs } from './prefs';

function makeStubAudioContext() {
  const oscs: Array<{ freq: number; type: string }> = [];
  const makeParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: vi.fn(async () => {}),
    createOscillator: vi.fn(() => {
      const freqParam = {
        value: 0,
        setValueAtTime: vi.fn((v: number) => {
          record.freq = v;
        }),
      };
      const record = { freq: 0, type: 'sine' };
      oscs.push(record);
      return {
        type: 'sine',
        frequency: freqParam,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }),
    createGain: vi.fn(() => ({
      gain: makeParam(),
      connect: vi.fn(),
    })),
  } as unknown as AudioContext;
  return { ctx, oscs };
}

describe('Zone 2 Pranayama breath cues', () => {
  it('computes fixed and heart-paced breath phase durations cleanly', () => {
    expect(zone2BreathPhaseSec(4, 'fixed', 120)).toBe(4);
    expect(zone2BreathPhaseSec(6, 'fixed', null)).toBe(6);
    expect(zone2BreathPhaseSec(8, 'fixed', 90)).toBe(8);

    // Heart mode scales beats to live BPM and clamps to [2, 9]
    expect(zone2BreathPhaseSec(6, 'heart', 120)).toBe(3);
    expect(zone2BreathPhaseSec(8, 'heart', 120)).toBe(4);
    expect(zone2BreathPhaseSec(4, 'heart', 180)).toBe(2);
    expect(zone2BreathPhaseSec(8, 'heart', 45)).toBe(9);
    // Invalid or missing BPM falls back cleanly to count
    expect(zone2BreathPhaseSec(6, 'heart', null)).toBe(6);
    expect(zone2BreathPhaseSec(6, 'heart', 20)).toBe(6);
  });

  it('plays 432/396 Hz chimes and optional swell layers', async () => {
    const off = makeStubAudioContext();
    expect(await playZone2BreathCue('inhale', 'off', 4, off.ctx)).toBe(0);
    expect(off.oscs).toHaveLength(0);

    const inhaleChime = makeStubAudioContext();
    expect(await playZone2BreathCue('inhale', 'chimes', 4, inhaleChime.ctx)).toBe(
      ZONE2_BREATH_CHIME_GATE_MS,
    );
    expect(inhaleChime.oscs.map((o) => o.freq)).toEqual([432]);

    const exhaleChime = makeStubAudioContext();
    expect(await playZone2BreathCue('exhale', 'chimes', 4, exhaleChime.ctx)).toBe(
      ZONE2_BREATH_CHIME_GATE_MS,
    );
    expect(exhaleChime.oscs.map((o) => o.freq)).toEqual([396]);

    const inhaleSwell = makeStubAudioContext();
    expect(await playZone2BreathCue('inhale', 'swell', 6, inhaleSwell.ctx)).toBe(
      ZONE2_BREATH_CHIME_GATE_MS,
    );
    expect(inhaleSwell.oscs.map((o) => o.freq)).toEqual([432, 174]);

    const exhaleSwell = makeStubAudioContext();
    expect(await playZone2BreathCue('exhale', 'swell', 6, exhaleSwell.ctx)).toBe(
      ZONE2_BREATH_CHIME_GATE_MS,
    );
    expect(exhaleSwell.oscs.map((o) => o.freq)).toEqual([396, 146]);
  });

  it('defaults and normalizes breath indicator prefs safely', () => {
    expect(DEFAULT_ZONE2_PREFS.breathCueStyle).toBe('chimes');
    expect(DEFAULT_ZONE2_PREFS.breathPaceMode).toBe('fixed');
    expect(DEFAULT_ZONE2_PREFS.breathCount).toBe(4);

    const valid = normalizeZone2Prefs({
      breathCueStyle: 'swell',
      breathPaceMode: 'heart',
      breathCount: 8,
    });
    expect(valid.breathCueStyle).toBe('swell');
    expect(valid.breathPaceMode).toBe('heart');
    expect(valid.breathCount).toBe(8);

    const invalid = normalizeZone2Prefs({
      breathCueStyle: 'bogus' as 'chimes',
      breathPaceMode: 'bogus' as 'fixed',
      breathCount: 11 as 4,
    });
    expect(invalid.breathCueStyle).toBe('chimes');
    expect(invalid.breathPaceMode).toBe('fixed');
    expect(invalid.breathCount).toBe(4);
  });
});
