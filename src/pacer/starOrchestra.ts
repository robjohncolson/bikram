/**
 * Pure star-voice clustering and breath-cycle sequencing engine for the
 * meditative Pure Star Orchestra. Zero DOM or external dependencies.
 *
 * Each living prana star becomes one voice firing once per breath-count cycle
 * (`cycleBeats` heartbeats = `cycleBeats * 2` eighth-note steps). Stars linked
 * within `linkDistPx` (the same threshold as the constellation threads) share
 * their cluster's single instrument type while contributing distinct notes and
 * steps. Percussion and bass stay strictly on offbeat pockets (odd steps).
 */

export const STAR_VOICE_TYPES = [
  'bass',
  'kick',
  'tom',
  'snare',
  'hit',
  'hihat',
  'lead',
  'chord',
  'arp',
] as const;

export type StarVoiceType = (typeof STAR_VOICE_TYPES)[number];

export const PERCUSSION_VOICES: ReadonlySet<StarVoiceType> = new Set([
  'kick',
  'tom',
  'snare',
  'hit',
  'hihat',
]);

const UPPER_HOLD_THIN_VOICES: ReadonlySet<StarVoiceType> = new Set([
  'snare',
  'hihat',
  'hit',
]);

export const STAR_LINK_DIST_PX = 120;
export const MAX_VOICES_PER_STEP = 4;

export interface StarVoiceInput {
  key: string;
  nx: number;
  ny: number;
  x: number;
  y: number;
  order: number;
  nurtured: number;
}

export interface AssignedStarVoice {
  key: string;
  clusterId: number;
  clusterSize: number;
  memberIndex: number;
  voice: StarVoiceType;
  step: number;
  freqHz: number;
  chordHz?: readonly number[];
  pan: number;
  velocity: number;
  isPercussion: boolean;
}

export interface StarStepTrigger {
  key: string;
  clusterId: number;
  voice: StarVoiceType;
  freqHz: number;
  chordHz?: readonly number[];
  pan: number;
  velocity: number;
  isPercussion: boolean;
}

// 432 Hz just-intonation pentatonic palettes (A, C, D, E, G)
const VOICE_PALETTES_HZ: Record<StarVoiceType, readonly number[]> = {
  bass: [54, 64.8, 72, 81, 97.2, 108],
  kick: [54, 58, 64.8, 72],
  tom: [97.2, 108, 129.6, 144, 162],
  chord: [108, 129.6, 144, 162, 194.4],
  lead: [216, 259.2, 288, 324, 388.8, 432],
  arp: [216, 259.2, 288, 324, 388.8, 432, 518.4],
  snare: [388.8, 432, 486, 518.4],
  hit: [288, 324, 388.8, 432, 518.4],
  hihat: [1080, 1296, 1440, 1620],
};

function fnv1a32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Clamps the breath-count cycle length in heartbeats to [2, 16] (default 6). */
export function clampCycleBeats(cycleBeats?: number): number {
  if (typeof cycleBeats !== 'number' || !Number.isFinite(cycleBeats)) return 6;
  return Math.max(2, Math.min(16, Math.round(cycleBeats)));
}

function pickClusterVoice(
  clusterRank: number,
  rootHash: number,
  firstWasPercussion: boolean,
): StarVoiceType {
  if (clusterRank === 0) {
    const opener: readonly StarVoiceType[] = ['bass', 'chord', 'arp', 'kick'];
    return opener[rootHash % opener.length];
  }
  if (clusterRank === 1) {
    const second: readonly StarVoiceType[] = firstWasPercussion
      ? ['bass', 'chord', 'arp', 'lead']
      : ['kick', 'tom', 'bass', 'arp'];
    return second[rootHash % second.length];
  }
  return STAR_VOICE_TYPES[rootHash % STAR_VOICE_TYPES.length];
}

/**
 * Groups living stars into connected constellation clusters (matching the
 * visual thread threshold), assigns one shared instrument type per cluster,
 * and distributes distinct notes & steps across the dynamic `cycleBeats` loop.
 */
export function assignStarVoices(
  stars: readonly StarVoiceInput[],
  cycleBeats?: number,
  linkDistPx = STAR_LINK_DIST_PX,
): AssignedStarVoice[] {
  if (stars.length === 0) return [];

  const M = clampCycleBeats(cycleBeats);
  const T = M * 2;

  const sorted = [...stars].sort(
    (a, b) => a.order - b.order || a.key.localeCompare(b.key),
  );
  const n = sorted.length;
  const visited = new Uint8Array(n);
  const clusters: StarVoiceInput[][] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const queue = [i];
    const group: StarVoiceInput[] = [];
    while (queue.length > 0) {
      const idx = queue.shift()!;
      const cur = sorted[idx];
      group.push(cur);
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        const other = sorted[j];
        if (Math.hypot(cur.x - other.x, cur.y - other.y) < linkDistPx) {
          visited[j] = 1;
          queue.push(j);
        }
      }
    }
    clusters.push(group);
  }

  // Order clusters deterministically by their earliest member
  clusters.sort((ca, cb) => {
    const a = ca[0];
    const b = cb[0];
    return a.order - b.order || a.key.localeCompare(b.key);
  });

  const out: AssignedStarVoice[] = [];
  let firstWasPercussion = false;

  for (let clusterId = 0; clusterId < clusters.length; clusterId++) {
    const rawGroup = clusters[clusterId];
    const rootStar = rawGroup[0];
    const rootHash = fnv1a32(rootStar.key);
    const voice = pickClusterVoice(clusterId, rootHash, firstWasPercussion);
    const isPercussion = PERCUSSION_VOICES.has(voice);
    if (clusterId === 0) firstWasPercussion = isPercussion;

    // Sort members left-to-right so linked phrases sweep across the sky
    const members = [...rawGroup].sort(
      (a, b) => a.x - b.x || a.key.localeCompare(b.key),
    );
    const palette = VOICE_PALETTES_HZ[voice];
    const usedSlots = new Set<number>();
    const usedSteps = new Set<number>();
    const usedNoteIdx = new Set<number>();
    const velScale = 1 / Math.sqrt(Math.max(1, members.length * 0.6));

    for (let m = 0; m < members.length; m++) {
      const member = members[m];
      let step: number;
      if (isPercussion || voice === 'bass') {
        // Strict offbeat pocket: odd steps 1, 3, ..., 2*M - 1
        const baseSlot = rootHash % M;
        let slot = (baseSlot + Math.floor((m * M) / Math.min(M, members.length))) % M;
        if (usedSlots.size < M) {
          while (usedSlots.has(slot)) slot = (slot + 1) % M;
        }
        usedSlots.add(slot);
        step = 1 + slot * 2;
      } else {
        // Harmonic/melodic voices start offbeat and spread evenly across T steps
        const baseStep = 1 + (rootHash % M) * 2;
        if (members.length === 1) {
          step = baseStep;
        } else {
          let st = (baseStep + Math.floor((m * T) / Math.min(T, members.length))) % T;
          if (usedSteps.size < T) {
            while (usedSteps.has(st)) st = (st + 1) % T;
          }
          usedSteps.add(st);
          step = st;
        }
      }

      // Distinct note per cluster member mapped from vertical screen position
      let noteIdx = Math.round((1 - clamp01(member.ny)) * (palette.length - 1));
      noteIdx = clamp(noteIdx, 0, palette.length - 1);
      if (usedNoteIdx.size < palette.length) {
        while (usedNoteIdx.has(noteIdx)) {
          noteIdx = (noteIdx + 1) % palette.length;
        }
      }
      usedNoteIdx.add(noteIdx);

      const freqHz = palette[noteIdx];
      const chordHz =
        voice === 'chord' ? [freqHz, freqHz * (6 / 5), freqHz * 1.5] : undefined;
      const pan = clamp((member.nx - 0.5) * 1.4, -0.75, 0.75);
      const velocity = clamp((0.55 + clamp01(member.nurtured) * 0.35) * velScale, 0.18, 0.95);

      out.push({
        key: member.key,
        clusterId,
        clusterSize: members.length,
        memberIndex: m,
        voice,
        step,
        freqHz,
        ...(chordHz ? { chordHz } : {}),
        pan,
        velocity,
        isPercussion,
      });
    }
  }

  return out;
}

/**
 * Selects up to `MAX_VOICES_PER_STEP` star voices firing on `stepIdx` inside
 * the current `cycleBeats` loop. Returns silence on `'rest'` and softly thins
 * upper percussion (`snare`, `hihat`, `hit`) during `'hold'`.
 */
export function starStepTriggers(
  voices: readonly AssignedStarVoice[],
  stepIdx: number,
  phase: 'inhale' | 'exhale' | 'hold' | 'pulse' | 'rest',
  cycleBeats?: number,
): StarStepTrigger[] {
  if (phase === 'rest' || voices.length === 0) return [];
  const T = clampCycleBeats(cycleBeats) * 2;
  const step = ((stepIdx % T) + T) % T;

  const candidates = voices.filter((v) => {
    if (v.step !== step) return false;
    if (phase === 'hold' && UPPER_HOLD_THIN_VOICES.has(v.voice)) return false;
    return true;
  });
  if (candidates.length === 0) return [];

  // Prioritize distinct voice types first, then higher velocity
  const byVel = [...candidates].sort((a, b) => b.velocity - a.velocity);
  const picked: AssignedStarVoice[] = [];
  const seenVoices = new Set<StarVoiceType>();
  const deferred: AssignedStarVoice[] = [];

  for (const v of byVel) {
    if (!seenVoices.has(v.voice)) {
      seenVoices.add(v.voice);
      picked.push(v);
      if (picked.length >= MAX_VOICES_PER_STEP) break;
    } else {
      deferred.push(v);
    }
  }
  for (const v of deferred) {
    if (picked.length >= MAX_VOICES_PER_STEP) break;
    picked.push(v);
  }

  return picked.map((v) => ({
    key: v.key,
    clusterId: v.clusterId,
    voice: v.voice,
    freqHz: v.freqHz,
    ...(v.chordHz ? { chordHz: v.chordHz } : {}),
    pan: v.pan,
    velocity: v.velocity,
    isPercussion: v.isPercussion,
  }));
}
