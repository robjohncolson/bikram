/**
 * Deterministic procedural Ujjayi harmony.
 * A weighted Markov walk with anti-loop memory, slow key travel, and
 * minimum-movement voice leading. Shared by pads, bass, breath tones, and chops.
 */

import {
  CHORD_HOLD_BREATHS,
  hzToMidi,
  midiToHz,
  type UjjayiChord,
} from './harmony';

function fnv1a32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function seededUnit(seed: number, salt = 0): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 0x1_0000_0000;
}

export const PAD_VOICE_MIN_HZ = 130;
export const PAD_VOICE_MAX_HZ = 440;
export const KEY_TRAVEL_MIN_BREATHS = 6;
export const KEY_TRAVEL_MAX_BREATHS = 10;

export type LushQuality = 'maj9' | 'm9' | 'add9' | '69' | 'm11';

const PC_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const QUALITY_INTERVALS: Record<LushQuality, readonly number[]> = {
  maj9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  add9: [0, 4, 7, 2],
  '69': [0, 4, 7, 9, 2],
  m11: [0, 3, 5, 7, 10, 2],
};

interface WalkChord extends UjjayiChord {
  quality: LushQuality;
  keyPc: number;
}

interface WalkState {
  chords: WalkChord[];
  voices: number[][];
  keyPc: number;
  breathsSinceTravel: number;
  travelEvery: number;
  pendingArrival: WalkChord | null;
}

const walk: WalkState = {
  chords: [],
  voices: [],
  keyPc: 0,
  breathsSinceTravel: 0,
  travelEvery: 8,
  pendingArrival: null,
};

function pc(n: number): number {
  return ((n % 12) + 12) % 12;
}

function chordName(rootPc: number, quality: LushQuality): string {
  return `${PC_NAMES[pc(rootPc)]}${quality}`;
}

export function makeLushChord(rootPc: number, quality: LushQuality, keyPc: number): WalkChord {
  const root = pc(rootPc);
  const intervals = QUALITY_INTERVALS[quality];
  const pitchClasses = intervals.map((iv) => pc(root + iv));
  const ninthPc = pc(root + 2);
  return {
    name: chordName(root, quality),
    pitchClasses,
    rootPc: root,
    fifthPc: pc(root + 7),
    ninthPc,
    quality,
    keyPc: pc(keyPc),
  };
}

function diatonicPalette(keyPc: number): WalkChord[] {
  const k = pc(keyPc);
  return [
    makeLushChord(k, 'maj9', k),
    makeLushChord(k + 2, 'm9', k),
    makeLushChord(k + 4, 'm11', k),
    makeLushChord(k + 5, 'add9', k),
    makeLushChord(k + 7, '69', k),
    makeLushChord(k + 9, 'm9', k),
    makeLushChord(k + 5, 'maj9', k),
  ];
}

function rootMotionWeight(fromRoot: number, toRoot: number): number {
  const dist = Math.min(pc(toRoot - fromRoot), pc(fromRoot - toRoot));
  if (dist === 0) return 1.1;
  if (dist === 5 || dist === 7) return 3.4;
  if (dist === 3 || dist === 4) return 2.6;
  if (dist === 1 || dist === 2) return 2.2;
  if (dist === 6) return 0.35;
  return 0.8;
}

function sharedToneCount(a: UjjayiChord, b: UjjayiChord): number {
  const set = new Set(a.pitchClasses);
  let n = 0;
  for (const tone of b.pitchClasses) if (set.has(tone)) n += 1;
  return n;
}

function transitionKey(from: string, to: string): string {
  return `${from}>${to}`;
}

function pickWeighted(candidates: readonly { chord: WalkChord; weight: number }[], seed: number): WalkChord {
  const total = candidates.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  if (total <= 0) return candidates[0].chord;
  let ticket = seededUnit(seed, 17) * total;
  for (const candidate of candidates) {
    ticket -= Math.max(0, candidate.weight);
    if (ticket <= 0) return candidate.chord;
  }
  return candidates[candidates.length - 1].chord;
}

function nextTravelInterval(slot: number): number {
  const span = KEY_TRAVEL_MAX_BREATHS - KEY_TRAVEL_MIN_BREATHS + 1;
  return KEY_TRAVEL_MIN_BREATHS + Math.floor(seededUnit(fnv1a32(`travel:${slot}`), 3) * span);
}

function modulate(current: WalkChord, slot: number): { pivot: WalkChord; arrival: WalkChord; keyPc: number } {
  const roll = seededUnit(fnv1a32(`mod:${slot}:${current.name}`), 9);
  const fifthDir = roll < 0.5 ? 7 : -7;
  const mediantDir = roll < 0.75 ? 4 : -4;
  const useMediant = roll >= 0.62;
  const nextKey = pc(current.keyPc + (useMediant ? mediantDir : fifthDir));
  const oldPalette = diatonicPalette(current.keyPc);
  const newPalette = diatonicPalette(nextKey);

  let pivot = oldPalette[0];
  let pivotScore = -1;
  for (const candidate of oldPalette) {
    if (candidate.name === current.name) continue;
    let bestShare = 0;
    for (const dest of newPalette) {
      bestShare = Math.max(bestShare, sharedToneCount(candidate, dest));
    }
    const score = bestShare + sharedToneCount(current, candidate) * 0.25;
    if (score > pivotScore) {
      pivotScore = score;
      pivot = candidate;
    }
  }

  let arrival = newPalette[0];
  let arrivalShare = -1;
  for (const dest of newPalette) {
    const share = sharedToneCount(pivot, dest);
    if (share > arrivalShare) {
      arrivalShare = share;
      arrival = dest;
    }
  }

  if (useMediant) {
    const mediantRoot = pc(current.keyPc + mediantDir);
    const mediant = makeLushChord(mediantRoot, 'maj9', nextKey);
    if (sharedToneCount(current, mediant) > 0) {
      arrival = mediant;
    }
  }

  return { pivot, arrival, keyPc: nextKey };
}

function markovNext(current: WalkChord, history: readonly WalkChord[], slot: number): WalkChord {
  const palette = diatonicPalette(current.keyPc);
  const recentNames = history.slice(-4).map((c) => c.name);
  const recentMoves = new Set(
    history.slice(-8).map((chord, i, arr) => (i === 0 ? '' : transitionKey(arr[i - 1].name, chord.name))),
  );
  const candidates = palette
    .filter((chord) => chord.name !== current.name)
    .map((chord) => {
      let weight = rootMotionWeight(current.rootPc, chord.rootPc);
      weight *= 1 + sharedToneCount(current, chord) * 0.18;
      if (recentNames.includes(chord.name)) weight *= 0.12;
      if (recentMoves.has(transitionKey(current.name, chord.name))) weight *= 0.18;
      return { chord, weight };
    });
  return pickWeighted(candidates, fnv1a32(`markov:${slot}:${current.name}:${history.length}`));
}

function midiCandidates(pitchClass: number, minMidi: number, maxMidi: number): number[] {
  const out: number[] = [];
  for (let midi = Math.ceil(minMidi); midi <= Math.floor(maxMidi); midi++) {
    if (pc(midi) === pc(pitchClass)) out.push(midi);
  }
  return out;
}

function nearestMidi(target: number, options: readonly number[]): number {
  let best = options[0];
  let bestDist = Math.abs(best - target);
  for (let i = 1; i < options.length; i++) {
    const dist = Math.abs(options[i] - target);
    if (dist < bestDist) {
      best = options[i];
      bestDist = dist;
    }
  }
  return best;
}

function padToneClasses(chord: UjjayiChord): number[] {
  const third = chord.pitchClasses.find((tone) => {
    const dist = Math.min(pc(tone - chord.rootPc), pc(chord.rootPc - tone));
    return dist === 3 || dist === 4;
  });
  const color =
    chord.pitchClasses.find((tone) => tone !== chord.rootPc && tone !== third && tone !== chord.fifthPc) ??
    chord.ninthPc;
  return [chord.rootPc, third ?? chord.pitchClasses[1] ?? chord.rootPc, chord.fifthPc, color];
}

function voicingDistance(prevMidi: readonly number[], nextMidi: readonly number[]): number {
  const a = [...prevMidi].sort((x, y) => x - y);
  const b = [...nextMidi].sort((x, y) => x - y);
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
  return sum;
}

function openingVoicing(chord: UjjayiChord, minMidi: number, maxMidi: number): number[] {
  const tones = padToneClasses(chord);
  const center = (minMidi + maxMidi) * 0.5;
  const voiced = tones.map((tone, i) => {
    const options = midiCandidates(tone, minMidi, maxMidi);
    if (options.length === 0) return Math.round(center);
    return nearestMidi(center - 4 + i * 3, options);
  });
  voiced.sort((a, b) => a - b);
  return voiced;
}

/** Minimum total semitone movement from the previous pad voicing. */
export function voiceLeadPad(prevHz: readonly number[] | null, chord: UjjayiChord): number[] {
  const minMidi = hzToMidi(PAD_VOICE_MIN_HZ);
  const maxMidi = hzToMidi(PAD_VOICE_MAX_HZ);
  if (!prevHz || prevHz.length === 0) {
    return openingVoicing(chord, minMidi, maxMidi).map((midi) => midiToHz(midi));
  }

  const prevMidi = prevHz.map((hz) => hzToMidi(hz));
  const optionSets = padToneClasses(chord).map((tone) => {
    const options = midiCandidates(tone, minMidi, maxMidi);
    return options.length > 0 ? options : [Math.round(minMidi)];
  });

  let best: number[] | null = null;
  let bestScore = Infinity;
  const search = (index: number, chosen: number[]) => {
    if (index === optionSets.length) {
      const unique = new Set(chosen);
      if (unique.size < chosen.length) return;
      const score = voicingDistance(prevMidi, chosen);
      if (score < bestScore) {
        bestScore = score;
        best = [...chosen].sort((a, b) => a - b);
      }
      return;
    }
    for (const midi of optionSets[index]) search(index + 1, [...chosen, midi]);
  };
  search(0, []);

  const voiced = best ?? openingVoicing(chord, minMidi, maxMidi);
  return voiced.map((midi) => midiToHz(midi));
}

export function voiceLeadDistance(prevHz: readonly number[], nextHz: readonly number[]): number {
  const n = Math.min(prevHz.length, nextHz.length);
  let sum = 0;
  const a = [...prevHz].map(hzToMidi).sort((x, y) => x - y);
  const b = [...nextHz].map(hzToMidi).sort((x, y) => x - y);
  for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
  return sum;
}

function resetWalk(): void {
  walk.chords = [];
  walk.voices = [];
  walk.keyPc = 0;
  walk.breathsSinceTravel = 0;
  walk.travelEvery = nextTravelInterval(0);
  walk.pendingArrival = null;
}

function ensureSlot(slot: number): void {
  if (slot < walk.chords.length) return;
  if (walk.chords.length === 0) {
    const opening = makeLushChord(0, 'maj9', 0);
    walk.chords.push(opening);
    walk.voices.push(voiceLeadPad(null, opening));
    walk.keyPc = 0;
  }
  while (walk.chords.length <= slot) {
    const prev = walk.chords[walk.chords.length - 1];
    const nextSlot = walk.chords.length;
    walk.breathsSinceTravel += CHORD_HOLD_BREATHS;
    let next: WalkChord;
    if (walk.pendingArrival) {
      next = walk.pendingArrival;
      walk.keyPc = next.keyPc;
      walk.pendingArrival = null;
      walk.breathsSinceTravel = 0;
      walk.travelEvery = nextTravelInterval(nextSlot);
    } else if (walk.breathsSinceTravel >= walk.travelEvery) {
      const moved = modulate(prev, nextSlot);
      next = moved.pivot.name === prev.name ? moved.arrival : moved.pivot;
      if (next.name === moved.arrival.name) {
        walk.keyPc = moved.keyPc;
        walk.breathsSinceTravel = 0;
        walk.travelEvery = nextTravelInterval(nextSlot);
      } else {
        walk.pendingArrival = moved.arrival;
      }
    } else {
      next = markovNext(prev, walk.chords, nextSlot);
    }
    walk.chords.push(next);
    walk.voices.push(voiceLeadPad(walk.voices[walk.voices.length - 1], next));
  }
}

export function chordForBreath(breathIndex: number): UjjayiChord {
  const safe = Number.isFinite(breathIndex) ? Math.max(0, Math.floor(breathIndex)) : 0;
  const slot = Math.floor(safe / CHORD_HOLD_BREATHS);
  ensureSlot(slot);
  return walk.chords[slot];
}

export function padVoicesForBreath(breathIndex: number): number[] {
  const safe = Number.isFinite(breathIndex) ? Math.max(0, Math.floor(breathIndex)) : 0;
  const slot = Math.floor(safe / CHORD_HOLD_BREATHS);
  ensureSlot(slot);
  return walk.voices[slot];
}

export function chordWalkSnapshot(slots: number): UjjayiChord[] {
  const count = Math.max(1, Math.floor(slots));
  ensureSlot(count - 1);
  return walk.chords.slice(0, count);
}

export function resetChordWalkForTests(): void {
  resetWalk();
}

export function keyTravelBreathsForSlot(slot: number): number {
  return nextTravelInterval(slot);
}
