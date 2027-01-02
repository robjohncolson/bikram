/**
 * Sample-accurate Ujjayi sidechain pump.
 * Kick and dub timestamps drive a gain envelope; Breath Tones stay off this bus.
 */

import { clampDrumBpm, drumBeatSec } from './drumGroove';
import type { SongStage } from './songArc';

export const SIDECHAIN_REST_GAIN = 1;
export const SIDECHAIN_RECOVERY_BEAT_FRAC = 0.72;
export const SIDECHAIN_RECOVERY_MIN_SEC = 0.28;
export const SIDECHAIN_RECOVERY_MAX_SEC = 0.75;
export const SIDECHAIN_STAGE1_DEPTH = 0.65;
export const SIDECHAIN_LUB_DEPTH = 0.26;
export const SIDECHAIN_DUB_DEPTH = 0.43;
export const SIDECHAIN_STAGE1_ATTACK_SEC = 0.008;
export const SIDECHAIN_HOUSE_ATTACK_SEC = 0.007;
export const SIDECHAIN_MUTE_RELEASE_SEC = 0.08;

export type SidechainHitKind = 'kick' | 'dub';

export interface SidechainDuckEvent {
  at: number;
  depth: number;
  attackSec: number;
  recoverySec: number;
  fromGain: number;
}

export function sidechainRecoverySec(bpm: number): number {
  const beat = drumBeatSec(clampDrumBpm(bpm));
  const swell = beat * SIDECHAIN_RECOVERY_BEAT_FRAC;
  return Math.max(SIDECHAIN_RECOVERY_MIN_SEC, Math.min(SIDECHAIN_RECOVERY_MAX_SEC, swell));
}

export function sidechainDepth(stage: SongStage, kind: SidechainHitKind): number {
  if (stage <= 1) return SIDECHAIN_STAGE1_DEPTH;
  return kind === 'dub' ? SIDECHAIN_DUB_DEPTH : SIDECHAIN_LUB_DEPTH;
}

export function sidechainAttackSec(stage: SongStage): number {
  return stage <= 1 ? SIDECHAIN_STAGE1_ATTACK_SEC : SIDECHAIN_HOUSE_ATTACK_SEC;
}

function clampGain(gain: number): number {
  if (!Number.isFinite(gain)) return SIDECHAIN_REST_GAIN;
  return Math.max(0.0001, Math.min(SIDECHAIN_REST_GAIN, gain));
}

/** Exponential swell from the ducked floor back to unity. */
export function sidechainReleaseGain(depth: number, progress: number): number {
  const floor = clampGain(depth);
  const u = Math.max(0, Math.min(1, progress));
  if (u <= 0) return floor;
  if (u >= 1) return SIDECHAIN_REST_GAIN;
  return floor ** (1 - u);
}

export function sidechainGainAt(
  time: number,
  events: readonly SidechainDuckEvent[],
  drumsOn: boolean,
): number {
  if (!drumsOn) return SIDECHAIN_REST_GAIN;
  let gain = SIDECHAIN_REST_GAIN;
  for (const event of events) {
    if (time < event.at) break;
    const attackEnd = event.at + event.attackSec;
    if (time < attackEnd) {
      const span = Math.max(1e-4, event.attackSec);
      const u = (time - event.at) / span;
      gain = event.fromGain + (event.depth - event.fromGain) * u;
      continue;
    }
    const releaseEnd = attackEnd + event.recoverySec;
    if (time >= releaseEnd) {
      gain = SIDECHAIN_REST_GAIN;
      continue;
    }
    const u = (time - attackEnd) / Math.max(1e-4, event.recoverySec);
    gain = sidechainReleaseGain(event.depth, u);
  }
  return clampGain(gain);
}

export function planSidechainDuck(
  at: number,
  stage: SongStage,
  kind: SidechainHitKind,
  bpm: number,
  previous: readonly SidechainDuckEvent[],
  drumsOn: boolean,
): SidechainDuckEvent | null {
  if (!drumsOn) return null;
  return {
    at,
    depth: sidechainDepth(stage, kind),
    attackSec: sidechainAttackSec(stage),
    recoverySec: sidechainRecoverySec(bpm),
    fromGain: sidechainGainAt(at, previous, true),
  };
}

export function sidechainReleaseCurve(depth: number, steps = 24): Float32Array {
  const curve = new Float32Array(Math.max(2, steps));
  for (let i = 0; i < curve.length; i++) {
    curve[i] = sidechainReleaseGain(depth, i / (curve.length - 1));
  }
  return curve;
}
