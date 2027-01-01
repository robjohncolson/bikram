import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildNadiSteps } from '../pacer/nadiShodhana';
import {
  buildBreathFingerprintProfile,
  matchBreathFingerprint,
} from '../sensors/breathFingerprint';
import { BREATH_HANGOVER_SEC, createBreathDetector } from '../sensors/breathProbe';
import {
  KUMBHAKA_ENTRY_GRACE_SEC,
  createKumbhakaStillnessState,
  stepKumbhakaStillness,
} from './kumbhakaStillness';
import { buildKumbhakaFractal } from './hopfFractal';
import {
  createKumbhakaRadianceState,
  createPhaseVerdictState,
  stepKumbhakaRadiance,
  stepPhaseVerdict,
  stepSparkles,
} from './sparklesEngine';
import type { SparkleSync } from './sparklesEngine';

const here = dirname(fileURLToPath(import.meta.url));
const quietBand = [0.02, 0.02, 0.03, 0.03, 0.02, 0.02, 0.01];
const openBreath = [0.04, 0.05, 0.12, 0.22, 0.28, 0.18, 0.08];
const leftNostril = [0.03, 0.04, 0.05, 0.08, 0.12, 0.22, 0.26];
const rightNostril = [0.05, 0.06, 0.07, 0.09, 0.11, 0.2, 0.24];

function nadiSparklesSync(
  phase: 'inhale' | 'exhale' | 'hold' | 'rest',
  verdict: SparkleSync,
  liveState: string | null,
): SparkleSync {
  if (verdict === 'counter') return 'counter';
  if (phase === 'hold') return verdict;
  if (liveState === 'inhaling' || liveState === 'exhaling') return verdict;
  return 'neutral';
}

function runNadiRounds(opts: {
  rounds: number;
  hearBreath: (phase: 'inhale' | 'exhale' | 'hold', elapsed: number, nostril: string) => boolean;
}) {
  const profile = buildBreathFingerprintProfile(
    'earbud',
    [quietBand, quietBand, quietBand, quietBand],
    [openBreath, openBreath, openBreath, openBreath],
  )!;
  const detector = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
  detector.push(0, -80);
  detector.push(1, -80);
  detector.push(2.5, -80);

  const steps = buildNadiSteps({ countSec: 6, holdSec: 6 });
  let verdict = createPhaseVerdictState();
  let stillness = createKumbhakaStillnessState();
  let radiance = createKumbhakaRadianceState();
  let sparkles = stepSparkles({
    particles: [],
    spawnCarry: 0,
    dt: 0,
    size: 340,
    width: 800,
    height: 600,
    wanderBounds: 'viewport',
    active: false,
    plannedPhase: 'rest',
    breathSync: 'neutral',
    intensity: 0,
    persistEarned: true,
    random: () => 0.5,
  });

  let t = 3;
  const dt = 0.05;
  let breaths = 0;
  let flicker = 0;
  let holdStarSamples = 0;
  let whirlpoolDuringHold = 0;
  let phaseBreathSec = 0;
  let prevPhaseKey = '';
  let prevPhase: 'inhale' | 'exhale' | 'hold' | null = null;
  let prevDuration = 6;

  for (let round = 1; round <= opts.rounds; round++) {
    for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
      const step = steps[stepIndex]!;
      const phaseKey = `${round}-${stepIndex}`;
      const nostrilBands = step.nostril === 'right' ? rightNostril : leftNostril;
      let stepElapsed = 0;
      let prevLive: string | null = null;
      let missedBreathPhase = false;
      if (prevPhase === 'inhale' || prevPhase === 'exhale') {
        missedBreathPhase = phaseBreathSec < Math.max(1.2, prevDuration * 0.32);
      }
      if (prevPhaseKey) phaseBreathSec = 0;

      while (stepElapsed < step.durationSec - 1e-9) {
        const hearingBreath = opts.hearBreath(step.phase, stepElapsed, step.nostril);
        const bands = hearingBreath ? nostrilBands : quietBand;
        const match = matchBreathFingerprint(bands, profile, { flatness: 0.42, crestFactor: 2.1 });
        const frame = detector.push(t, hearingBreath ? -58 : -80, {
          centroidHz: step.phase === 'exhale' ? 900 : 1600,
          highLowRatioDb: step.phase === 'exhale' ? -3 : 3,
          flatness: 0.42,
          crestFactor: 2.1,
          bandEnergy: [...bands],
          fingerprintRejected: hearingBreath ? !match.matched : !matchBreathFingerprint(quietBand, profile).matched,
        });

        const breathPhase = step.phase === 'inhale' || step.phase === 'exhale';
        const breathingNow = frame.liveState === 'inhaling' || frame.liveState === 'exhaling';
        if (breathingNow) breaths += 1;
        if (breathPhase && breathingNow) phaseBreathSec += dt;
        const steadyBreath = breathPhase && hearingBreath && stepElapsed > 0.4 && stepElapsed < 4.2;
        if (steadyBreath && prevLive && !breathingNow) flicker += 1;
        if (steadyBreath && breathingNow) prevLive = frame.liveState;

        stillness = stepKumbhakaStillness(stillness, {
          micActive: true,
          inHold: step.phase === 'hold',
          dt,
          liveState: frame.liveState,
          snrDb: frame.snrDb,
        });
        if (step.phase === 'hold' && stepElapsed < KUMBHAKA_ENTRY_GRACE_SEC) {
          expect(stillness.paused).toBe(false);
        }

        radiance = stepKumbhakaRadiance(radiance, {
          active: true,
          phaseKey,
          plannedPhase: step.phase,
          stepElapsedSec: stepElapsed,
          stepDurationSec: step.durationSec,
          dt,
          liveState: frame.liveState,
          snrDb: frame.snrDb,
          requireBreathEvidence: true,
          breathEvidence: breathPhase && phaseBreathSec >= Math.max(1.2, step.durationSec * 0.32),
          missedBreathPhase: missedBreathPhase && stepElapsed < dt * 1.5,
        });

        verdict = stepPhaseVerdict(verdict, {
          active: true,
          phaseKey,
          plannedPhase: step.phase,
          stepElapsedSec: stepElapsed,
          stepDurationSec: step.durationSec,
          dt,
          liveState: frame.liveState,
          graceSec: KUMBHAKA_ENTRY_GRACE_SEC,
          snrDb: frame.snrDb,
        });

        const sync = nadiSparklesSync(step.phase, verdict.verdict, frame.liveState);
        sparkles = stepSparkles({
          ...sparkles,
          dt,
          size: 340,
          width: 800,
          height: 600,
          wanderBounds: 'viewport',
          active: true,
          plannedPhase: step.phase,
          breathSync: sync,
          intensity: breathingNow ? 0.7 : 0,
          phaseKey,
          phaseDurationSec: step.durationSec,
          persistEarned: true,
          random: () => 0.5,
        });

        if (step.phase === 'hold' && sparkles.particles.length >= 2 && stepElapsed > 1) {
          const fractal = buildKumbhakaFractal(sparkles.particles, {
            width: 800,
            height: 600,
            seed: 11,
            holdTier: radiance.stillHoldsCompleted,
          });
          expect(fractal.mode).toBe('whirlpool');
          expect(fractal.lifted.length).toBe(sparkles.particles.length);
          expect(fractal.maxDepth).toBeGreaterThanOrEqual(9);
          whirlpoolDuringHold += 1;
          holdStarSamples += 1;
        }

        stepElapsed += dt;
        t += dt;
      }

      prevPhaseKey = phaseKey;
      prevPhase = step.phase;
      prevDuration = step.durationSec;
    }
  }

  return {
    breaths,
    flicker,
    stars: sparkles.particles.length,
    radiance: radiance.radiance,
    stillHolds: radiance.stillHoldsCompleted,
    holdStarSamples,
    whirlpoolDuringHold,
    particles: sparkles.particles,
  };
}

describe('Nadi Shodhana star accumulation', () => {
  it('stays silent across four rounds of quiet-floor frames', () => {
    const result = runNadiRounds({
      rounds: 4,
      hearBreath: () => false,
    });
    expect(result.breaths).toBe(0);
    expect(result.stars).toBe(0);
    expect(result.radiance).toBe(0);
    expect(result.stillHolds).toBe(0);
    expect(result.whirlpoolDuringHold).toBe(0);
  });

  it('seats single-nostril stars, keeps them lit through Kumbhaka, and feeds the whirlpool', () => {
    const profile = buildBreathFingerprintProfile(
      'earbud',
      [quietBand, quietBand, quietBand, quietBand],
      [openBreath, openBreath, openBreath, openBreath],
    )!;
    expect(matchBreathFingerprint(leftNostril, { ...profile, cosineMin: 0.8 }).matched).toBe(true);
    expect(matchBreathFingerprint(rightNostril, { ...profile, cosineMin: 0.8 }).matched).toBe(true);

    const result = runNadiRounds({
      rounds: 4,
      hearBreath: (phase, elapsed) => {
        const breathPhase = phase === 'inhale' || phase === 'exhale';
        const dip = breathPhase && elapsed >= 2 && elapsed < 2.18;
        const taper = breathPhase && elapsed >= 4.4;
        const trailingHold = phase === 'hold' && elapsed < 0.55;
        return (breathPhase && !dip && !taper) || trailingHold;
      },
    });

    expect(BREATH_HANGOVER_SEC).toBeGreaterThanOrEqual(0.25);
    expect(BREATH_HANGOVER_SEC).toBeLessThanOrEqual(0.32);
    expect(result.flicker).toBe(0);
    expect(result.stars).toBeGreaterThanOrEqual(8);
    expect(result.holdStarSamples).toBeGreaterThan(0);
    expect(result.whirlpoolDuringHold).toBeGreaterThan(0);
    expect(result.particles.every((particle) => particle.life - particle.age > 1.8)).toBe(true);
    expect(result.stillHolds).toBeGreaterThan(0);
  });

  it('seats no star and does not coast inversion when an active phase is skipped', () => {
    const result = runNadiRounds({
      rounds: 1,
      hearBreath: (phase) => phase === 'exhale',
    });
    expect(result.stars).toBeGreaterThan(0);
    expect(result.stars).toBeLessThan(4);
    const skipped = runNadiRounds({
      rounds: 1,
      hearBreath: () => false,
    });
    expect(skipped.stars).toBe(0);
    expect(skipped.radiance).toBe(0);
  });

  it('draws the 121d976 whirlpool on Canvas2D and mounts no WebGL Newton canvas', () => {
    const css = readFileSync(join(here, 'BreathSparkles.css'), 'utf8');
    const view = readFileSync(join(here, 'BreathSparkles.tsx'), 'utf8');
    const fractal = buildKumbhakaFractal(
      [
        { x: 120, y: 140 },
        { x: 260, y: 180 },
        { x: 190, y: 300 },
        { x: 340, y: 260 },
      ],
      { width: 800, height: 600, seed: 5, holdTier: 0 },
    );
    expect(fractal.mode).toBe('whirlpool');
    expect(fractal.maxDepth).toBeGreaterThanOrEqual(9);
    expect(fractal.segments.length).toBeGreaterThan(0);
    expect(fractal.dust.length).toBeGreaterThan(0);
    expect(css).not.toMatch(/breath-sparkles--newton/);
    expect(view).toContain('buildKumbhakaFractal');
    expect(view).toContain('projectLiftedStars');
    expect(view).not.toContain('createNewtonFractalRenderer');
    expect(view).not.toContain('newtonCanvasRef');
  });
});
