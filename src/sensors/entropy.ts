export type EntropySourceKind = 'crypto' | 'mic' | 'motion' | 'hr-timing';

export interface FlameForces {
  /** Horizontal lean/draft in [-1, 1] driven by damped hardware/air turbulence. */
  draftX: number;
  /** Flame height/brightness energy modulation in [0, 1]. */
  flicker: number;
  /** Upper-tip curl/whip in [-1, 1]. */
  tipCurl: number;
  /** Subtle high-frequency core shimmer in [0, 1]. */
  shimmer: number;
  /** Currently contributing entropy sources. */
  activeSources: EntropySourceKind[];
}

export interface PhysicalEntropySource {
  pushAudioEntropy(levelDb: number, centroidHz?: number): void;
  pushTimingEntropy(timestampMs: number, value: number): void;
  attachMotionListener(): () => void;
  step(dtSec: number, breathDraft?: number): FlameForces;
  getActiveSources(): EntropySourceKind[];
}

/** Mix an arbitrary numeric reading into a 4-word xorshift-style entropy pool. */
export function mixEntropyPool(pool: Uint32Array, value: number): void {
  if (pool.length === 0 || !Number.isFinite(value)) return;
  const scaled = Math.imul(Math.floor(value * 1000) | 0, 0x9e3779b1) >>> 0;
  const frac = Math.imul(Math.floor((value - Math.floor(value)) * 1_000_000) | 0, 0x85ebca6b) >>> 0;
  const prev0 = pool[0] ?? 0;
  const next0 = ((prev0 ^ scaled ^ ((prev0 << 13) | (prev0 >>> 19))) >>> 0);
  pool[0] = next0;
  for (let i = 1; i < pool.length; i++) {
    const p = pool[i];
    const mix = (p ^ frac ^ Math.imul(pool[i - 1], 0xc2b2ae35)) >>> 0;
    pool[i] = ((mix << 7) | (mix >>> 25)) >>> 0;
  }
}

/** Extract a [0, 1) sample combining hardware RNG with accumulated sensor entropy. */
export function readNormalizedEntropy(
  pool: Uint32Array,
  hardwareRandom?: () => number,
): number {
  let hw = 0;
  if (hardwareRandom) {
    hw = hardwareRandom() >>> 0;
  } else if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    hw = buf[0];
  } else {
    hw = Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
  }

  let acc = hw;
  for (let i = 0; i < pool.length; i++) {
    acc = (acc ^ Math.imul(pool[i], 0x27d4eb2d + i * 2)) >>> 0;
    acc = ((acc << 11) | (acc >>> 21)) >>> 0;
  }
  return acc / 0x1_0000_0000;
}

export function createPhysicalEntropySource(
  hardwareRandom?: () => number,
): PhysicalEntropySource {
  const pool = new Uint32Array([0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344]);
  const hasCrypto =
    Boolean(hardwareRandom) ||
    (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function');

  let audioActive = false;
  let motionActive = false;
  let hrTimingActive = false;
  let lastAudioAt = 0;
  let lastMotionAt = 0;
  let lastHrAt = 0;

  let externalTurbulence = 0;
  let motionSway = 0;

  // Damped spring / Ornstein-Uhlenbeck physical flame state
  let draftX = 0;
  let draftVel = 0;
  let flicker = 0.5;
  let flickerTarget = 0.5;
  let tipCurl = 0;
  let tipVel = 0;
  let shimmer = 0.5;
  let targetAccumSec = 0;
  let swayPhase = 0;

  function sampleCentered(): number {
    return readNormalizedEntropy(pool, hardwareRandom) * 2 - 1;
  }

  function getActiveSources(): EntropySourceKind[] {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const out: EntropySourceKind[] = [];
    if (hasCrypto) out.push('crypto');
    if (audioActive && now - lastAudioAt < 5000) out.push('mic');
    if (motionActive && now - lastMotionAt < 5000) out.push('motion');
    if (hrTimingActive && now - lastHrAt < 10_000) out.push('hr-timing');
    return out;
  }

  return {
    pushAudioEntropy(levelDb: number, centroidHz?: number) {
      mixEntropyPool(pool, levelDb);
      if (centroidHz !== undefined) mixEntropyPool(pool, centroidHz);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      mixEntropyPool(pool, now);
      audioActive = true;
      lastAudioAt = now;

      // Subtle room-air turbulence nudge from acoustic level above quiet floor
      const energy = Math.max(0, Math.min(1, (levelDb + 75) / 40));
      externalTurbulence = Math.min(1, externalTurbulence * 0.8 + energy * 0.35);
    },

    pushTimingEntropy(timestampMs: number, value: number) {
      mixEntropyPool(pool, timestampMs);
      mixEntropyPool(pool, value);
      hrTimingActive = true;
      lastHrAt = typeof performance !== 'undefined' ? performance.now() : timestampMs;
    },

    attachMotionListener(): () => void {
      if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
        return () => {};
      }
      const onMotion = (ev: DeviceMotionEvent) => {
        const acc = ev.accelerationIncludingGravity ?? ev.acceleration;
        if (!acc) return;
        const x = acc.x ?? 0;
        const y = acc.y ?? 0;
        const z = acc.z ?? 0;
        mixEntropyPool(pool, x * 17.3 + y * 31.7 + z * 47.1);
        motionActive = true;
        lastMotionAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        // Gentle physical lean from device tilt/micro-vibration
        motionSway = Math.max(-0.55, Math.min(0.55, x * 0.08));
      };
      window.addEventListener('devicemotion', onMotion, { passive: true });
      return () => {
        window.removeEventListener('devicemotion', onMotion);
      };
    },

    step(rawDtSec: number, breathDraft = 0): FlameForces {
      const dt = Math.max(0.004, Math.min(0.08, rawDtSec));
      const clampedBreath = Math.max(0, Math.min(1, breathDraft));

      swayPhase += dt * (1.2 + readNormalizedEntropy(pool, hardwareRandom) * 0.5);

      targetAccumSec += dt;
      if (targetAccumSec >= 0.075) {
        targetAccumSec = 0;
        const rnd = readNormalizedEntropy(pool, hardwareRandom);
        flickerTarget = Math.max(0, Math.min(1, 0.24 + rnd * 0.58 + externalTurbulence * 0.24));
      }

      // Organic Ornstein-Uhlenbeck gusts + gentle damped spring
      const gustScale = 0.9 + externalTurbulence * 1.4 + clampedBreath * 1.6;
      const randomKick = sampleCentered() * gustScale;
      const breezeTarget =
        motionSway +
        Math.sin(swayPhase) * 0.22 +
        clampedBreath * 0.45 * (sampleCentered() > 0 ? 1 : -1);

      draftVel += (breezeTarget - draftX) * 5.8 * dt + randomKick * 3.4 * dt;
      draftVel *= Math.exp(-2.6 * dt);
      draftX = Math.max(-1, Math.min(1, draftX + draftVel * dt));

      tipVel += (-draftX * 1.25 - tipCurl) * 12.5 * dt + sampleCentered() * gustScale * 6.0 * dt;
      tipVel *= Math.exp(-3.8 * dt);
      tipCurl = Math.max(-1, Math.min(1, tipCurl + tipVel * dt));

      flicker += (flickerTarget - flicker) * Math.min(1, dt * 8.0);
      flicker = Math.max(0, Math.min(1, flicker));

      shimmer = Math.max(
        0,
        Math.min(1, shimmer * 0.72 + readNormalizedEntropy(pool, hardwareRandom) * 0.28),
      );

      externalTurbulence *= Math.exp(-2.8 * dt);
      motionSway *= Math.exp(-1.8 * dt);

      return {
        draftX,
        flicker,
        tipCurl,
        shimmer,
        activeSources: getActiveSources(),
      };
    },

    getActiveSources,
  };
}
