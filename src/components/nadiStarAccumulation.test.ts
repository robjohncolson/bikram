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
import { starsToComplex } from './newtonFractal';
import {
  createPhaseVerdictState,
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

describe('Nadi Shodhana star accumulation', () => {
  it('keeps single-nostril detection steady and accumulates earned stars through four rounds', () => {
    const profile = buildBreathFingerprintProfile(
      'earbud',
      [quietBand, quietBand, quietBand, quietBand],
      [openBreath, openBreath, openBreath, openBreath],
    )!;
    expect(profile.cosineMin).toBeLessThanOrEqual(0.6);

    const leftMatch = matchBreathFingerprint(leftNostril, { ...profile, cosineMin: 0.8 });
    const rightMatch = matchBreathFingerprint(rightNostril, { ...profile, cosineMin: 0.8 });
    expect(leftMatch.cosineSim).toBeLessThan(0.8);
    expect(rightMatch.cosineSim).toBeLessThan(0.8);
    expect(leftMatch.matched).toBe(true);
    expect(rightMatch.matched).toBe(true);

    const detector = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    detector.push(0, -80);
    detector.push(1, -80);
    detector.push(2.5, -80);

    const steps = buildNadiSteps({ countSec: 6, holdSec: 6 });
    let verdict = createPhaseVerdictState();
    let stillness = createKumbhakaStillnessState();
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
    let starCount = 0;
    let flicker = 0;
    let holdStarSamples = 0;
    const newtonDuringHold: number[] = [];

    for (let round = 1; round <= 4; round++) {
      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        const step = steps[stepIndex]!;
        const phaseKey = `${round}-${stepIndex}`;
        const nostrilBands = step.nostril === 'right' ? rightNostril : leftNostril;
        let stepElapsed = 0;
        let prevLive: string | null = null;

        while (stepElapsed < step.durationSec - 1e-9) {
          const breathPhase = step.phase === 'inhale' || step.phase === 'exhale';
          const dip = breathPhase && stepElapsed >= 2 && stepElapsed < 2 + 0.35;
          const taper = breathPhase && stepElapsed >= 4.4;
          const trailingHold = step.phase === 'hold' && stepElapsed < 0.55;
          const hearingBreath = (breathPhase && !dip && !taper) || trailingHold;
          const bands = hearingBreath ? nostrilBands : quietBand;
          const match = matchBreathFingerprint(bands, profile);
          const frame = detector.push(t, hearingBreath ? -58 : -80, {
            centroidHz: step.phase === 'exhale' ? 900 : 1600,
            highLowRatioDb: step.phase === 'exhale' ? -3 : 3,
            flatness: 0.42,
            bandEnergy: [...bands],
            fingerprintRejected: hearingBreath ? !match.matched : false,
          });

          const steadyBreath = breathPhase && !dip && !taper;
          const breathingNow = frame.liveState === 'inhaling' || frame.liveState === 'exhaling';
          if (steadyBreath && prevLive && !breathingNow) flicker += 1;
          if (steadyBreath && breathingNow) prevLive = frame.liveState;
          if (dip) {
            expect(frame.liveState === 'inhaling' || frame.liveState === 'exhaling').toBe(true);
          }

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
            intensity: hearingBreath ? 0.7 : 0.05,
            phaseKey,
            persistEarned: true,
            random: () => 0.5,
          });

          expect(sparkles.particles.length).toBeGreaterThanOrEqual(starCount);
          starCount = sparkles.particles.length;

          if (step.phase === 'hold' && starCount >= 2 && stepElapsed > 1) {
            const stars = sparkles.particles.map((particle) => ({ x: particle.x, y: particle.y }));
            const roots = starsToComplex(stars, 800, 600);
            expect(roots.length).toBe(stars.length);
            expect(roots.length).toBeGreaterThanOrEqual(2);
            newtonDuringHold.push(roots.length);
            holdStarSamples += 1;
          }

          stepElapsed += dt;
          t += dt;
        }
      }
    }

    expect(BREATH_HANGOVER_SEC).toBeGreaterThanOrEqual(0.4);
    expect(BREATH_HANGOVER_SEC).toBeLessThanOrEqual(0.5);
    expect(flicker).toBe(0);
    expect(starCount).toBeGreaterThanOrEqual(8);
    expect(holdStarSamples).toBeGreaterThan(0);
    expect(Math.min(...newtonDuringHold)).toBeGreaterThanOrEqual(2);
    expect(sparkles.particles.every((particle) => particle.life - particle.age > 1.8)).toBe(true);
  });

  it('draws the Newton canvas behind transparent star canvases', () => {
    const css = readFileSync(join(here, 'BreathSparkles.css'), 'utf8');
    const renderer = readFileSync(join(here, 'newtonFractalRenderer.ts'), 'utf8');
    expect(css).toMatch(/\.breath-sparkles--fullscreen\s*\{[^}]*z-index:\s*2/s);
    expect(css).toMatch(/\.breath-sparkles--newton\s*\{[^}]*z-index:\s*1/s);
    expect(css).toMatch(/\.breath-sparkles--newton\s*\{[^}]*background:\s*transparent/s);
    expect(renderer).toContain('gl.clearColor(0, 0, 0, 0)');
    expect(renderer).toContain('alpha: true');
  });
});
