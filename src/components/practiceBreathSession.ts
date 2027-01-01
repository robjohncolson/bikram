import {
  createBreathWarmthState,
  createPoseSolarizeState,
} from './sparklesEngine';
import type {
  BreathWarmthState,
  PoseSolarizeState,
  SparkleDissolve,
  SparkleDust,
  SparkleFlight,
  SparkleKind,
  SparkleParticle,
} from './sparklesEngine';

export const PRACTICE_BREATH_IDLE_MS = 45 * 60 * 1000;

export interface PracticeBreathSnapshot {
  lastActiveAt: number;
  particles: SparkleParticle[];
  spawnCarry: number;
  dust: SparkleDust[];
  flights: SparkleFlight[];
  dissolves: SparkleDissolve[];
  seatSeq: number;
  dustSeq: number;
  lastAlignedPhaseKey: string;
  lastAlignedKind: SparkleKind;
  holdCharge: number;
  solar: PoseSolarizeState;
  warmth: BreathWarmthState;
}

let session: PracticeBreathSnapshot | null = null;

function emptySnapshot(now: number): PracticeBreathSnapshot {
  return {
    lastActiveAt: now,
    particles: [],
    spawnCarry: 0,
    dust: [],
    flights: [],
    dissolves: [],
    seatSeq: 0,
    dustSeq: 0,
    lastAlignedPhaseKey: '',
    lastAlignedKind: 'inhale',
    holdCharge: 0,
    solar: createPoseSolarizeState(),
    warmth: createBreathWarmthState(),
  };
}

export function resetPracticeBreathSession(): void {
  session = null;
}

export function practiceBreathSessionExpired(now = Date.now()): boolean {
  if (!session) return true;
  return now - session.lastActiveAt > PRACTICE_BREATH_IDLE_MS;
}

export function ensurePracticeBreathSession(now = Date.now()): PracticeBreathSnapshot {
  if (!session || practiceBreathSessionExpired(now)) {
    session = emptySnapshot(now);
  } else {
    session = { ...session, lastActiveAt: now };
  }
  return session;
}

export function readPracticeBreathSession(now = Date.now()): PracticeBreathSnapshot | null {
  if (!session || practiceBreathSessionExpired(now)) {
    if (session && practiceBreathSessionExpired(now)) session = null;
    return null;
  }
  return session;
}

export function touchPracticeBreathSession(now = Date.now()): void {
  if (!session || practiceBreathSessionExpired(now)) return;
  session = { ...session, lastActiveAt: now };
}

export function writePracticeBreathStars(
  patch: Partial<Omit<PracticeBreathSnapshot, 'solar' | 'warmth' | 'lastActiveAt'>>,
  now = Date.now(),
): void {
  if (!session || practiceBreathSessionExpired(now)) return;
  session = {
    ...session,
    ...patch,
    particles: patch.particles ? patch.particles.map((p) => ({ ...p })) : session.particles,
    lastActiveAt: now,
  };
}

export function writePracticeBreathInversion(
  solar: PoseSolarizeState,
  warmth: BreathWarmthState,
  now = Date.now(),
): void {
  if (!session || practiceBreathSessionExpired(now)) return;
  session = {
    ...session,
    solar: { ...solar },
    warmth: { ...warmth },
    lastActiveAt: now,
  };
}
