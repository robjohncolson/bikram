import { describe, expect, it } from 'vitest';
import {
  BARITONE_HARMONY_MAX_HZ,
  BARITONE_HARMONY_MIN_HZ,
  BARITONE_TRACK_MAX_HZ,
  BARITONE_TRACK_MIN_HZ,
  baritoneCloseHarmony,
  chordForBreath,
  foldHzIntoBaritone,
  hzToMidi,
  isChordToneHz,
  quantizeHzToChord,
} from './harmony';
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
  migrateSoundscapeId,
  migrateSoundscapePref,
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

  it('spaces lub-dub across successive heartbeats on 3:3 / 4:4 / 5:5 / 6:6', () => {
    for (const beats of WALK_BEATS_PER_BREATH) {
      expect(walkBeatRatioLabel(beats)).toBe(`${beats / 2}:${beats / 2}`);
      const inhaleLub = drumHitsForBeat(0, beats, 1, { stage: 2 });
      const inhaleDub = drumHitsForBeat(1, beats, 1, { stage: 2 });
      const exhaleStart = exhaleStartBeat(beats);
      const exhaleLub = drumHitsForBeat(exhaleStart, beats, 1, { stage: 2 });
      const exhaleDub = drumHitsForBeat(exhaleStart + 1, beats, 1, { stage: 2 });
      expect(inhaleLub.some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
      expect(inhaleLub.some((hit) => hit.kind === 'dub')).toBe(false);
      expect(inhaleDub.some((hit) => hit.kind === 'dub' && hit.offset === 0)).toBe(true);
      expect(exhaleLub.some((hit) => hit.kind === 'kick' && hit.offset === 0)).toBe(true);
      expect(exhaleDub.some((hit) => hit.kind === 'dub' && hit.offset === 0)).toBe(true);
      const [fillA, fillB] = turnaroundFillBeats(beats);
      expect(fillA).toBe(beats - 2);
      expect(fillB).toBe(beats - 1);
      const fill = drumHitsForBeat(fillA, beats, 1, { stage: 4, breathCycle: 1 });
      expect(fill.some((hit) => hit.kind === 'tom')).toBe(true);
    }

    const sixSixLub = drumHitsForBeat(0, 12, 1, { stage: 2 });
    const sixSixDub = drumHitsForBeat(1, 12, 1, { stage: 2 });
    const sixSixExhaleLub = drumHitsForBeat(6, 12, 1, { stage: 2 });
    const sixSixExhaleDub = drumHitsForBeat(7, 12, 1, { stage: 2 });
    expect(sixSixLub.some((hit) => hit.kind === 'kick')).toBe(true);
    expect(sixSixDub.some((hit) => hit.kind === 'dub')).toBe(true);
    expect(sixSixExhaleLub.some((hit) => hit.kind === 'kick')).toBe(true);
    expect(sixSixExhaleDub.some((hit) => hit.kind === 'dub')).toBe(true);
    expect(drumHitsForBeat(2, 12, 1, { stage: 2 }).some((hit) => hit.kind === 'kick' || hit.kind === 'dub')).toBe(
      false,
    );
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
    expect(arpNotesPerBeat(90, false)).toBe(2);
    expect(arpNotesPerBeat(140, false)).toBe(2);
    expect(arpNotesPerBeat(90, true)).toBe(2);
  });
});

describe('soundscape presets and auto-rotation', () => {
  it('exposes three lush presets and migrates removed Drive / floating ids', () => {
    expect(SOUNDSCAPE_IDS).toEqual(['lush-chops', 'lush-hum', 'lush-both']);
    expect(soundscapeLabel('lush-chops')).toBe('Lush · Low Chops');
    expect(soundscapeLabel('lush-hum')).toBe('Lush · Baritone Hum');
    expect(soundscapeLabel('lush-both')).toBe('Lush · Low Chops + Hum');
    expect(soundscapeUsesHum('lush-hum')).toBe(true);
    expect(soundscapeUsesHum('lush-chops')).toBe(false);
    expect(migrateSoundscapePref('hypnotic-choir')).toBe('lush-chops');
    expect(migrateSoundscapePref('lush-floating')).toBe('lush-chops');
    expect(migrateSoundscapeId('hypnotic-hum')).toBe('lush-hum');
    expect(migrateSoundscapeId('hypnotic-hybrid')).toBe('lush-both');
    expect(migrateSoundscapePref('auto')).toBe('auto');

    let prev: (typeof SOUNDSCAPE_IDS)[number] | null = null;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const next = nextAutoSoundscape(prev);
      seen.push(next);
      prev = next;
    }
    expect(seen).toEqual([...AUTO_ROTATE_ORDER]);
    expect(nextAutoSoundscape('lush-both')).toBe('lush-chops');
    expect(resolveSessionSoundscape('auto', 'lush-chops').id).toBe('lush-hum');
    expect(resolveSessionSoundscape('lush-both', 'lush-hum').id).toBe('lush-both');
    expect(nextSwapSoundscape('lush-both')).toBe('lush-chops');
    expect(nextSwapSoundscape('lush-chops')).toBe('lush-hum');
  });

  it('voices baritone close harmony as a chord-tone 3rd or 5th inside 85–220 Hz', () => {
    for (let breath = 0; breath < 8; breath++) {
      const chord = chordForBreath(breath);
      for (const humHz of [92, 110, 147, 175, 196]) {
        const voiced = baritoneCloseHarmony(humHz, chord);
        expect(voiced.harmonyHz).toBeGreaterThanOrEqual(BARITONE_HARMONY_MIN_HZ - 0.5);
        expect(voiced.harmonyHz).toBeLessThanOrEqual(BARITONE_HARMONY_MAX_HZ + 0.5);
        expect(isChordToneHz(voiced.harmonyHz, chord)).toBe(true);
        expect(voiced.harmonyHz).toBeLessThan(400);
        const userMidi = Math.round(
          hzToMidi(
            quantizeHzToChord(
              foldHzIntoBaritone(humHz),
              chord,
              BARITONE_TRACK_MIN_HZ,
              BARITONE_TRACK_MAX_HZ,
            ),
          ),
        );
        const harmonyMidi = Math.round(hzToMidi(voiced.harmonyHz));
        const interval = Math.abs(harmonyMidi - userMidi) % 12;
        expect([3, 4, 7]).toContain(interval);
        if (voiced.lowerFifthHz !== null) {
          expect(voiced.lowerFifthHz).toBeGreaterThanOrEqual(BARITONE_HARMONY_MIN_HZ - 0.5);
          expect(voiced.lowerFifthHz).toBeLessThanOrEqual(BARITONE_HARMONY_MAX_HZ + 0.5);
          expect(isChordToneHz(voiced.lowerFifthHz, chord)).toBe(true);
        }
      }
    }
  });
});
