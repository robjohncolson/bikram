/**
 * Deterministic procedural Ujjayi harmony.
 * A weighted Markov walk with anti-loop memory, slow key travel, and
 * melodic top-note inversions over smooth inner voices. Shared by pads, bass,
 * breath tones, and chops.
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
/** Singing soprano floor, D4, kept inside the current pad register. */
export const SOPRANO_MIN_MIDI = 62;
/** Pad ceiling is A4 / MIDI 69, so the example F#5 cap stays inside 130–440 Hz. */
export const SOPRANO_MAX_MIDI = 69;
export const PHRASE_MIN_CHORDS = 4;
export const PHRASE_MAX_CHORDS = 8;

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

interface PhraseContour {
  direction: 1 | -1;
  remaining: number;
  riseLen: number;
  fallLen: number;
  phraseIndex: number;
  recentTops: number[];
}

interface WalkState {
  chords: WalkChord[];
  voices: number[][];
  keyPc: number;
  breathsSinceTravel: number;
  travelEvery: number;
  pendingArrival: WalkChord | null;
  contour: PhraseContour;
}

function phraseLens(phraseIndex: number): { rise: number; fall: number; length: number } {
  const span = PHRASE_MAX_CHORDS - PHRASE_MIN_CHORDS + 1;
  const length = PHRASE_MIN_CHORDS + Math.floor(seededUnit(fnv1a32(`phrase:${phraseIndex}`), 5) * span);
  const rise = 2 + Math.floor(seededUnit(fnv1a32(`rise:${phraseIndex}`), 8) * 3);
  const fall = Math.max(2, Math.min(4, length - Math.max(2, Math.min(4, rise))));
  const riseClamped = Math.max(2, Math.min(4, length - fall));
  return { rise: riseClamped, fall, length };
}

function freshContour(): PhraseContour {
  const lens = phraseLens(0);
  return {
    direction: 1,
    remaining: lens.rise,
    riseLen: lens.rise,
    fallLen: lens.fall,
    phraseIndex: 0,
    recentTops: [],
  };
}

const walk: WalkState = {
  chords: [],
  voices: [],
  keyPc: 0,
  breathsSinceTravel: 0,
  travelEvery: 8,
  pendingArrival: null,
  contour: freshContour(),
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

export interface PadContourHint {
  direction: 1 | -1;
  atTurn: boolean;
  recentTops: readonly number[];
}

function sopranoCeiling(maxMidi: number): number {
  return Math.min(SOPRANO_MAX_MIDI, Math.floor(maxMidi));
}

function sopranoFloor(minMidi: number, maxMidi: number): number {
  return Math.max(Math.ceil(minMidi), Math.min(SOPRANO_MIN_MIDI, sopranoCeiling(maxMidi)));
}

function chordToneMidisInPad(chord: UjjayiChord, minMidi: number, maxMidi: number): number[] {
  const out: number[] = [];
  for (const tone of chord.pitchClasses) {
    out.push(...midiCandidates(tone, minMidi, maxMidi));
  }
  return out.sort((a, b) => a - b);
}

function sopranoCandidates(chord: UjjayiChord, minMidi: number, maxMidi: number): number[] {
  const floor = sopranoFloor(minMidi, maxMidi);
  const ceiling = sopranoCeiling(maxMidi);
  const inBand = chordToneMidisInPad(chord, floor, ceiling);
  if (inBand.length > 0) return inBand;
  const all = chordToneMidisInPad(chord, minMidi, maxMidi);
  return all.length > 0 ? [all[all.length - 1]] : [Math.round(ceiling)];
}

function innerVoicing(
  chord: UjjayiChord,
  topMidi: number,
  prevInner: readonly number[],
  minMidi: number,
): number[] | null {
  const classes = padToneClasses(chord);
  const topPc = pc(topMidi);
  const remaining = classes.filter((tone) => pc(tone) !== topPc);
  while (remaining.length < 3) remaining.push(classes[remaining.length % classes.length] ?? chord.rootPc);

  const optionSets = remaining.slice(0, 3).map((tone) => {
    const options = midiCandidates(tone, minMidi, topMidi - 1);
    return options;
  });
  if (optionSets.some((options) => options.length === 0)) return null;

  let best: number[] | null = null;
  let bestScore = Infinity;
  const search = (index: number, chosen: number[]) => {
    if (index === optionSets.length) {
      const unique = new Set(chosen);
      if (unique.size < chosen.length || chosen.some((midi) => midi >= topMidi)) return;
      const score = prevInner.length > 0 ? voicingDistance(prevInner, chosen) : chosen.reduce((sum, midi) => sum + midi, 0) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = [...chosen].sort((a, b) => a - b);
      }
      return;
    }
    for (const midi of optionSets[index]) search(index + 1, [...chosen, midi]);
  };
  search(0, []);
  return best;
}

function contourTarget(contour: PadContourHint): number {
  return contour.direction > 0 ? SOPRANO_MAX_MIDI - 1 : SOPRANO_MIN_MIDI + 1;
}

function topMotionScore(
  prevTop: number | null,
  top: number,
  contour: PadContourHint,
): number {
  let score = 0;
  const floor = SOPRANO_MIN_MIDI;
  const ceiling = SOPRANO_MAX_MIDI;
  if (top < floor) score += (floor - top) * 4;
  if (top > ceiling) score += (top - ceiling) * 4;
  score += Math.abs(top - contourTarget(contour)) * 0.55;

  if (prevTop === null) {
    score += Math.abs(top - 64) * 0.8;
    return score;
  }

  const delta = top - prevTop;
  const step = Math.abs(delta);
  const recent = contour.recentTops;
  const repeats = recent.length > 0 && recent[recent.length - 1] === top;
  const triple = repeats && recent.length > 1 && recent[recent.length - 2] === top;

  if (step === 0) score += triple ? 36 : 18;
  else if (step > 7) score += 28;
  else if (step > 5) score += 9;

  const movingWithContour = delta === 0 ? false : Math.sign(delta) === contour.direction;
  if (movingWithContour && step >= 1 && step <= 3) score -= 16;
  else if (movingWithContour && step <= 5) score -= contour.atTurn ? 11 : 5;
  else if (!movingWithContour && step > 0 && step <= 2) score += contour.atTurn ? 1 : 4;
  else if (!movingWithContour && step > 2) score += 12;

  return score;
}

function openingVoicing(chord: UjjayiChord, minMidi: number, maxMidi: number): number[] {
  const contour: PadContourHint = { direction: 1, atTurn: false, recentTops: [] };
  return chooseMelodicVoicing(null, chord, contour, minMidi, maxMidi);
}

function chooseMelodicVoicing(
  prevMidi: readonly number[] | null,
  chord: UjjayiChord,
  contour: PadContourHint,
  minMidi: number,
  maxMidi: number,
): number[] {
  const prevSorted = prevMidi ? [...prevMidi].sort((a, b) => a - b) : [];
  const prevTop = prevSorted.length > 0 ? prevSorted[prevSorted.length - 1] : null;
  const prevInner = prevSorted.slice(0, -1);
  let best: number[] | null = null;
  let bestScore = Infinity;

  for (const top of sopranoCandidates(chord, minMidi, maxMidi)) {
    const inner = innerVoicing(chord, top, prevInner, minMidi);
    if (!inner) continue;
    const voiced = [...inner, top].sort((a, b) => a - b);
    if (new Set(voiced).size < voiced.length) continue;
    const innerScore = prevInner.length > 0 ? voicingDistance(prevInner, inner) : 0;
    const score = topMotionScore(prevTop, top, contour) + innerScore * 0.72;
    if (score < bestScore) {
      bestScore = score;
      best = voiced;
    }
  }

  if (best) return best;

  const tones = padToneClasses(chord);
  const fallback = tones.map((tone, i) => {
    const options = midiCandidates(tone, minMidi, maxMidi);
    if (options.length === 0) return Math.round((minMidi + maxMidi) * 0.5);
    return nearestMidi(58 + i * 3, options);
  });
  fallback.sort((a, b) => a - b);
  return fallback;
}

function contourHint(contour: PhraseContour): PadContourHint {
  const nearEdge =
    contour.recentTops.length > 0 &&
    ((contour.direction > 0 && contour.recentTops[contour.recentTops.length - 1] >= SOPRANO_MAX_MIDI - 1) ||
      (contour.direction < 0 && contour.recentTops[contour.recentTops.length - 1] <= SOPRANO_MIN_MIDI + 1));
  return {
    direction: contour.direction,
    atTurn: contour.remaining <= 1 || nearEdge,
    recentTops: contour.recentTops,
  };
}

function advanceContour(contour: PhraseContour, topMidi: number): void {
  contour.recentTops.push(topMidi);
  if (contour.recentTops.length > 4) contour.recentTops.shift();
  contour.remaining -= 1;
  const hitCeiling = contour.direction > 0 && topMidi >= SOPRANO_MAX_MIDI - 1;
  const hitFloor = contour.direction < 0 && topMidi <= SOPRANO_MIN_MIDI + 1;
  if (!hitCeiling && !hitFloor && contour.remaining > 0) return;

  if (contour.direction > 0) {
    contour.direction = -1;
    contour.remaining = contour.fallLen;
    return;
  }

  contour.phraseIndex += 1;
  const lens = phraseLens(contour.phraseIndex);
  contour.direction = 1;
  contour.riseLen = lens.rise;
  contour.fallLen = lens.fall;
  contour.remaining = lens.rise;
}

/** Choose a pad inversion whose soprano follows the phrase contour. */
export function voiceLeadPad(
  prevHz: readonly number[] | null,
  chord: UjjayiChord,
  contour: PadContourHint = { direction: 1, atTurn: false, recentTops: [] },
): number[] {
  const minMidi = hzToMidi(PAD_VOICE_MIN_HZ);
  const maxMidi = hzToMidi(PAD_VOICE_MAX_HZ);
  const prevMidi = prevHz && prevHz.length > 0 ? prevHz.map((hz) => hzToMidi(hz)) : null;
  const voiced = prevMidi
    ? chooseMelodicVoicing(prevMidi, chord, contour, minMidi, maxMidi)
    : openingVoicing(chord, minMidi, maxMidi);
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
  walk.contour = freshContour();
}

function rememberVoicing(chord: WalkChord, prevHz: readonly number[] | null): void {
  const voiced = voiceLeadPad(prevHz, chord, contourHint(walk.contour));
  walk.voices.push(voiced);
  const top = Math.max(...voiced.map((hz) => hzToMidi(hz)));
  advanceContour(walk.contour, top);
}

function ensureSlot(slot: number): void {
  if (slot < walk.chords.length) return;
  if (walk.chords.length === 0) {
    const opening = makeLushChord(0, 'maj9', 0);
    walk.chords.push(opening);
    rememberVoicing(opening, null);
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
    rememberVoicing(next, walk.voices[walk.voices.length - 1]);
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
