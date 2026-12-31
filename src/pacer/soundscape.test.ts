import { describe, expect, it } from 'vitest';
import { chordForBreath, isChordToneHz } from './harmony';
import {
  ARP_MAX_HZ,
  ARP_MIN_HZ,
  arpFilterHz,
  arpNoteAt,
  arpNoteOnChord,
  arpNotesPerBeat,
} from './breathArp';
import {
  AUTO_ROTATE_ORDER,
  SOUNDSCAPE_IDS,
  nextAutoSoundscape,
  nextSwapSoundscape,
  resolveSessionSoundscape,
  soundscapeLabel,
  soundscapeUsesHum,
} from './soundscape';
import {
  drumHitsForBeat,
  exhaleStartBeat,
  turnaroundFillBeats,
} from './drumGroove';
import { WALK_BEATS_PER_BREATH, WALK_DEFAULT_BEATS, walkBeatRatioLabel, walkPhaseSec } from './walkPace';

describe('Outdoor Walk 6:6 default and beat alignment', () => {
  it('defaults Outdoor Walk pacing to 12 heartbeats / 6:6', () => {
    expect(WALK_DEFAULT_BEATS).toBe(12);
    expect(walkBeatRatioLabel(WALK_DEFAULT_BEATS)).toBe('6:6');
    expect(walkPhaseSec(12, 90, 4).phaseSec).toBeCloseTo(4, 2);
  });

  it('keeps inhale, exhale, lub-dub, and turnaround aligned on 3:3 / 4:4 / 5:5 / 6:6', () => {
    for (const beats of WALK_BEATS_PER_BREATH) {
      expect(walkBeatRatioLabel(beats)).toBe(`${beats / 2}:${beats / 2}`);
      const inhale = drumHitsForBeat(0, beats, 1, { stage: 2 });
      const boundary = drumHitsForBeat(exhaleStartBeat(beats), beats, 1, { stage: 2 });
      expect(inhale.some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
      expect(inhale.some((hit) => hit.kind === 'dub' && hit.offset === 0.375)).toBe(true);
      expect(boundary.some((hit) => hit.kind === 'hat')).toBe(true);
      const [fillA, fillB] = turnaroundFillBeats(beats);
      expect(fillA).toBe(beats - 2);
      expect(fillB).toBe(beats - 1);
      const fill = drumHitsForBeat(fillA, beats, 1, { stage: 4, breathCycle: 1 });
      expect(fill.some((hit) => hit.kind === 'tom')).toBe(true);
    }
  });
});

describe('breath-swept arpeggiator', () => {
  it('quantizes every arp note to the active chord inside the 700–3000 Hz pocket', () => {
    for (let breath = 0; breath < 8; breath++) {
      const chord = chordForBreath(breath);
      for (let step = 0; step < 16; step++) {
        const inhale = arpNoteAt(chord, step, 'inhale');
        const exhale = arpNoteAt(chord, step, 'exhale');
        expect(arpNoteOnChord(inhale, chord)).toBe(true);
        expect(arpNoteOnChord(exhale, chord)).toBe(true);
        expect(isChordToneHz(inhale.freqHz, chord)).toBe(true);
        expect(inhale.freqHz).toBeGreaterThanOrEqual(ARP_MIN_HZ - 0.01);
        expect(inhale.freqHz).toBeLessThanOrEqual(ARP_MAX_HZ + 0.01);
      }
    }
  });

  it('opens the filter on the inhale and warms it down on the exhale', () => {
    expect(arpFilterHz('inhale', 0)).toBeCloseTo(500, 0);
    expect(arpFilterHz('inhale', 1)).toBeCloseTo(2400, 0);
    expect(arpFilterHz('exhale', 0)).toBeCloseTo(2400, 0);
    expect(arpFilterHz('exhale', 1)).toBeCloseTo(650, 0);
    expect(arpNotesPerBeat(90, false)).toBe(4);
    expect(arpNotesPerBeat(140, false)).toBe(2);
    expect(arpNotesPerBeat(90, true)).toBe(2);
  });
});

describe('soundscape presets and auto-rotation', () => {
  it('exposes five presets and rotates the four driving labs', () => {
    expect(SOUNDSCAPE_IDS).toHaveLength(5);
    expect(soundscapeLabel('hypnotic-choir')).toContain('Formant Choir');
    expect(soundscapeLabel('lush-floating')).toContain('Lush Floating');
    expect(soundscapeUsesHum('hypnotic-hum')).toBe(true);
    expect(soundscapeUsesHum('hypnotic-choir')).toBe(false);

    let prev: (typeof SOUNDSCAPE_IDS)[number] | null = null;
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = nextAutoSoundscape(prev);
      seen.push(next);
      prev = next;
    }
    expect(seen).toEqual([...AUTO_ROTATE_ORDER]);
    expect(nextAutoSoundscape('hypnotic-hybrid')).toBe('hypnotic-choir');
    expect(resolveSessionSoundscape('auto', 'hypnotic-choir').id).toBe('hypnotic-chops');
    expect(resolveSessionSoundscape('lush-floating', 'hypnotic-hum').id).toBe('lush-floating');
    expect(nextSwapSoundscape('hypnotic-hybrid')).toBe('lush-floating');
    expect(nextSwapSoundscape('lush-floating')).toBe('hypnotic-choir');
  });
});
