import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildPersonalBreathProfile } from '../sensors';
import { BreathCalibration } from './BreathCalibration';
import {
  createCalibrationStepAccum,
  finalizeCalibrationStep,
  pushCalibrationFrame,
} from './breathCalibrationHelper';

describe('BreathCalibration', () => {
  it('renders Calibrate My Breath (10s) cleanly when uncalibrated', () => {
    const html = renderToStaticMarkup(<BreathCalibration />);
    expect(html).toContain('Calibrate My Breath (10s)');
    expect(html).toContain('Using default detector');
  });
});

describe('breathCalibrationHelper', () => {
  it('ignores calibrating frames and accumulates SNR-weighted features across mid-breath dips', () => {
    const acc = createCalibrationStepAccum('inhale', 1000);

    // Calibrating frame is ignored
    expect(
      pushCalibrationFrame(
        acc,
        { calibrating: true, snrDb: 20, centroidHz: 900, highLowRatioDb: -4 },
        1100,
      ),
    ).toBe(false);
    expect(acc.peakSnrDb).toBe(0);

    // Active breath frames accumulate duration and weighted spectral features
    expect(
      pushCalibrationFrame(
        acc,
        { calibrating: false, snrDb: 10, centroidHz: 1800, highLowRatioDb: 4 },
        1200,
      ),
    ).toBe(true);
    pushCalibrationFrame(
      acc,
      { calibrating: false, snrDb: 14, centroidHz: 1900, highLowRatioDb: 5 },
      1400,
    );
    // Mid-breath dip does not close or discard the step
    pushCalibrationFrame(
      acc,
      { calibrating: false, snrDb: 0.8, centroidHz: 1200, highLowRatioDb: 0 },
      1600,
    );
    pushCalibrationFrame(
      acc,
      { calibrating: false, snrDb: 12, centroidHz: 1850, highLowRatioDb: 4.5 },
      1800,
    );

    const sample = finalizeCalibrationStep(acc, 2000);
    expect(sample.phase).toBe('inhale');
    expect(sample.durationSec).toBeCloseTo(0.4, 2);
    expect(sample.snrDb).toBe(14);
    expect(sample.centroidHz).toBeGreaterThan(1800);
    expect(sample.highLowRatioDb).toBeGreaterThan(4);
  });

  it('uses fallback elapsed duration and spectral averages for ultra-soft breaths so manual tap always saves a valid sample', () => {
    const inAcc = createCalibrationStepAccum('inhale', 0);
    expect(
      pushCalibrationFrame(
        inAcc,
        { calibrating: false, snrDb: 1.5, centroidHz: 1700, highLowRatioDb: 2.2 },
        1500,
      ),
    ).toBe(false);
    const inSample = finalizeCalibrationStep(inAcc, 3000);
    expect(inSample).toEqual({
      phase: 'inhale',
      durationSec: 3,
      snrDb: 1.5,
      centroidHz: 1700,
      highLowRatioDb: 2.2,
    });

    const outAcc = createCalibrationStepAccum('exhale', 3000);
    pushCalibrationFrame(
      outAcc,
      { calibrating: false, snrDb: 1.8, centroidHz: 1050, highLowRatioDb: -1.5 },
      4500,
    );
    const outSample = finalizeCalibrationStep(outAcc, 6200);
    const profile = buildPersonalBreathProfile([inSample, outSample]);
    expect(profile).not.toBeNull();
    expect(profile!.inhaleCentroidHz).toBe(1700);
    expect(profile!.exhaleCentroidHz).toBe(1050);
  });

  it('accumulates 7-band timbre vectors and computes bandSeparationDb', () => {
    const inAcc = createCalibrationStepAccum('inhale', 0);
    const outAcc = createCalibrationStepAccum('exhale', 3000);
    pushCalibrationFrame(
      inAcc,
      {
        calibrating: false,
        snrDb: 14,
        centroidHz: 2100,
        highLowRatioDb: 3.5,
        bandProfileDb: [-2, -4, -3, -1, 2, 4, 2],
      },
      1000,
    );
    pushCalibrationFrame(
      outAcc,
      {
        calibrating: false,
        snrDb: 18,
        centroidHz: 950,
        highLowRatioDb: -2.8,
        bandProfileDb: [4, 3, 4, 1, -2, -3, -3],
      },
      4000,
    );
    const inSample = finalizeCalibrationStep(inAcc, 2500);
    const outSample = finalizeCalibrationStep(outAcc, 5500);
    const profile = buildPersonalBreathProfile([inSample, outSample])!;
    expect(profile.inhaleBands).toEqual([-2, -4, -3, -1, 2, 4, 2]);
    expect(profile.exhaleBands).toEqual([4, 3, 4, 1, -2, -3, -3]);
    expect(profile.bandSeparationDb).toBeGreaterThan(10);
    expect(profile.source).toBe('manual');
  });
});
