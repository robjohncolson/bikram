import { describe, expect, it } from 'vitest';
import { buildNadiSteps } from '../pacer/nadiShodhana';
import {
  createKumbhakaRadianceState,
  stepKumbhakaRadiance,
  stepSparkles,
} from '../components/sparklesEngine';
import {
  buildBreathFingerprintProfile,
  matchBreathFingerprint,
  matchUncalibratedBreath,
} from './breathFingerprint';
import { createBreathDetector, finalBreathDetected } from './breathProbe';
import type { NeuralAudioVerdict } from './neuralBreathClassifier';

const quiet = [0.02, 0.02, 0.03, 0.03, 0.02, 0.02, 0.01];
const openBreath = [0.04, 0.05, 0.12, 0.22, 0.28, 0.18, 0.08];
const hiss = [0.024, 0.023, 0.034, 0.033, 0.024, 0.023, 0.014];
const thump = [0.4, 0.08, 0.03, 0.02, 0.02, 0.02, 0.02];

const btQuiet = [0.001, 0.018, 0.028, 0.03, 0.022, 0.0012, 0.0004];
const btBreath = [0.0011, 0.02, 0.11, 0.2, 0.23, 0.0014, 0.0005];

function verdict(
  label: NeuralAudioVerdict['label'],
  confidence: number,
): NeuralAudioVerdict {
  return {
    label,
    breathScore: label === 'breath' ? confidence : 0.04,
    nonBreathScore: label === 'non-breath' ? confidence : 0.05,
    topLabel: label === 'non-breath' ? 'Speech' : label === 'breath' ? 'Breathing' : 'Silence',
    confidence,
    atMs: 1,
  };
}

function calibratedProfile() {
  return buildBreathFingerprintProfile(
    'earbud',
    [quiet, quiet, quiet, quiet],
    [openBreath, openBreath, openBreath, openBreath],
  )!;
}

function bluetoothProfile() {
  return buildBreathFingerprintProfile(
    'earbud',
    [btQuiet, btQuiet, btQuiet, btQuiet],
    [btBreath, btBreath, btBreath, btBreath],
  )!;
}

describe('YAMNet monotonicity and Bluetooth breath routing', () => {
  it('never lets YAMNet on detect a breath that YAMNet off rejects', () => {
    const profile = calibratedProfile();
    const frames = [
      { name: 'silence', energy: quiet, levelDb: -80 },
      { name: 'hiss', energy: hiss, levelDb: -74 },
      { name: 'off-breath', energy: thump, levelDb: -40 },
    ];
    const neuralCases: Array<NeuralAudioVerdict | undefined> = [
      undefined,
      verdict('breath', 0.92),
      verdict('uncertain', 0.2),
      verdict('non-breath', 0.8),
    ];

    for (const frame of frames) {
      const acoustic = matchBreathFingerprint(frame.energy, profile, {
        flatness: 0.4,
        crestFactor: 2.1,
      }).matched;
      expect(acoustic, frame.name).toBe(false);

      for (const neural of neuralCases) {
        const off = finalBreathDetected(acoustic, false, neural);
        const on = finalBreathDetected(acoustic, true, neural);
        expect(off, `${frame.name} yamnet off`).toBe(false);
        expect(on, `${frame.name} yamnet on`).toBe(false);
        if (on) expect(off).toBe(true);
      }
    }
  });

  it('keeps silence and room floor at zero breaths, stars, and Kumbhaka with YAMNet off and on', () => {
    const profile = calibratedProfile();
    for (const yamnetEnabled of [false, true]) {
      const detector = createBreathDetector({ mode: 'standard', calibrationSec: 0.4 });
      detector.push(0, -80);
      detector.push(0.5, -80);
      let breaths = 0;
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
      const steps = buildNadiSteps({ countSec: 6, holdSec: 6 });
      let t = 1;
      let phaseBreathSec = 0;
      for (const step of steps) {
        let elapsed = 0;
        while (elapsed < step.durationSec) {
          const energy = elapsed < 0.2 ? quiet : hiss;
          const acoustic = matchBreathFingerprint(energy, profile).matched;
          const neural = yamnetEnabled ? verdict('breath', 0.9) : undefined;
          const detected = finalBreathDetected(acoustic, yamnetEnabled, neural);
          const frame = detector.push(t, -78, {
            flatness: 0.4,
            crestFactor: 2,
            bandEnergy: [...energy],
            fingerprintRejected: !acoustic,
            neuralVerdict: neural,
          });
          const breathing = frame.liveState === 'inhaling' || frame.liveState === 'exhaling';
          if (breathing || detected) breaths += 1;
          if ((step.phase === 'inhale' || step.phase === 'exhale') && breathing) {
            phaseBreathSec += 0.05;
          }
          radiance = stepKumbhakaRadiance(radiance, {
            active: true,
            phaseKey: `${step.phase}-${elapsed}`,
            plannedPhase: step.phase,
            stepElapsedSec: elapsed,
            stepDurationSec: step.durationSec,
            dt: 0.05,
            liveState: frame.liveState,
            snrDb: frame.snrDb,
            requireBreathEvidence: true,
            breathEvidence:
              (step.phase === 'inhale' || step.phase === 'exhale') && phaseBreathSec >= 1.2,
          });
          sparkles = stepSparkles({
            ...sparkles,
            dt: 0.05,
            size: 340,
            width: 800,
            height: 600,
            wanderBounds: 'viewport',
            active: true,
            plannedPhase: step.phase,
            breathSync: breathing ? 'aligned' : 'neutral',
            intensity: 0,
            phaseKey: `${step.phase}`,
            phaseDurationSec: step.durationSec,
            persistEarned: true,
            random: () => 0.5,
          });
          elapsed += 0.05;
          t += 0.05;
        }
        phaseBreathSec = 0;
      }
      expect(breaths, `yamnet ${yamnetEnabled}`).toBe(0);
      expect(sparkles.particles.length, `stars yamnet ${yamnetEnabled}`).toBe(0);
      expect(radiance.stillHoldsCompleted, `holds yamnet ${yamnetEnabled}`).toBe(0);
      expect(radiance.radiance, `radiance yamnet ${yamnetEnabled}`).toBe(0);
    }
  });

  it('detects Bluetooth HFP single-nostril breath with YAMNet off, calibrated and uncalibrated', () => {
    const profile = bluetoothProfile();
    expect(matchBreathFingerprint(btBreath, profile, { flatness: 0.42, crestFactor: 2.1 }).matched).toBe(
      true,
    );
    expect(matchBreathFingerprint(btQuiet, profile).matched).toBe(false);
    expect(matchUncalibratedBreath(btBreath, btQuiet).matched).toBe(true);
    expect(matchUncalibratedBreath(btQuiet, btQuiet).matched).toBe(false);

    for (const calibrated of [true, false]) {
      const detector = createBreathDetector({ mode: 'standard', calibrationSec: 0.4 });
      detector.push(0, -80);
      detector.push(0.5, -80);
      const steps = buildNadiSteps({ countSec: 6, holdSec: 6 });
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
      let t = 1;
      let breaths = 0;
      let starsAcrossRounds = 0;

      for (let round = 1; round <= 2; round++) {
        let phaseBreathSec = 0;
        let previousBreathPhase = false;
        let previousEarn = 1.2;
        for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
          const step = steps[stepIndex]!;
          const breathPhase = step.phase === 'inhale' || step.phase === 'exhale';
          const missedBreathPhase = previousBreathPhase && phaseBreathSec < previousEarn;
          phaseBreathSec = 0;
          let elapsed = 0;
          while (elapsed < step.durationSec) {
            const hearing = breathPhase && elapsed < 4.2;
            const energy = hearing ? btBreath : btQuiet;
            const acoustic = calibrated
              ? matchBreathFingerprint(energy, profile, { flatness: 0.42, crestFactor: 2.1 }).matched
              : matchUncalibratedBreath(energy, btQuiet).matched;
            const frame = detector.push(t, hearing ? -56 : -80, {
              centroidHz: step.phase === 'exhale' ? 900 : 1600,
              highLowRatioDb: step.phase === 'exhale' ? -3 : 3,
              flatness: 0.42,
              crestFactor: 2.1,
              bandEnergy: [...energy],
              fingerprintRejected: !acoustic,
            });
            const breathing = frame.liveState === 'inhaling' || frame.liveState === 'exhaling';
            if (breathing) breaths += 1;
            if (breathPhase && breathing) phaseBreathSec += 0.05;
            radiance = stepKumbhakaRadiance(radiance, {
              active: true,
              phaseKey: `${round}-${stepIndex}`,
              plannedPhase: step.phase,
              stepElapsedSec: elapsed,
              stepDurationSec: step.durationSec,
              dt: 0.05,
              liveState: frame.liveState,
              snrDb: frame.snrDb,
              requireBreathEvidence: true,
              breathEvidence: breathPhase && phaseBreathSec >= Math.max(1.2, step.durationSec * 0.32),
              missedBreathPhase: missedBreathPhase && elapsed < 0.06,
            });
            sparkles = stepSparkles({
              ...sparkles,
              dt: 0.05,
              size: 340,
              width: 800,
              height: 600,
              wanderBounds: 'viewport',
              active: true,
              plannedPhase: step.phase,
              breathSync: breathing && breathPhase ? 'aligned' : 'neutral',
              intensity: breathing ? 0.7 : 0,
              phaseKey: `${round}-${stepIndex}`,
              phaseDurationSec: step.durationSec,
              persistEarned: true,
              random: () => 0.5,
            });
            elapsed += 0.05;
            t += 0.05;
          }
          previousBreathPhase = breathPhase;
          previousEarn = Math.max(1.2, step.durationSec * 0.32);
        }
        starsAcrossRounds = sparkles.particles.length;
      }

      expect(breaths, calibrated ? 'calibrated breaths' : 'uncalibrated breaths').toBeGreaterThan(0);
      expect(starsAcrossRounds, calibrated ? 'calibrated stars' : 'uncalibrated stars').toBeGreaterThanOrEqual(
        4,
      );
      expect(radiance.stillHoldsCompleted, calibrated ? 'calibrated holds' : 'uncalibrated holds').toBeGreaterThan(
        0,
      );
    }
  });
});
