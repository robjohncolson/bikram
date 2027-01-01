import { describe, expect, it } from 'vitest';
import { createBreathDetector } from './breathProbe';
import { detectExhaleHum, humCompatibleWithBreath } from './humDetect';

describe('exhale hum detection', () => {
  it('recognizes a gentle voiced hum on the exhale and ignores silence', () => {
    const hum = detectExhaleHum({
      phase: 'exhale',
      centroidHz: 180,
      harmonicity: 0.62,
      snrDb: 10,
      flatness: 0.04,
    });
    expect(hum.humming).toBe(true);
    expect(hum.amplitude).toBeGreaterThan(0.2);

    expect(
      detectExhaleHum({
        phase: 'exhale',
        centroidHz: 180,
        harmonicity: 0.62,
        snrDb: 1,
      }).humming,
    ).toBe(false);

    expect(
      detectExhaleHum({
        phase: 'inhale',
        centroidHz: 180,
        harmonicity: 0.62,
        snrDb: 10,
      }).humming,
    ).toBe(false);
  });

  it('still counts a deep baritone hum as a valid exhale', () => {
    const deep = detectExhaleHum({
      phase: 'exhale',
      centroidHz: 92,
      harmonicity: 0.62,
      snrDb: 10,
      flatness: 0.04,
    });
    expect(deep.humming).toBe(true);
  });

  it('does not treat speech as a Bhramari hum', () => {
    expect(
      humCompatibleWithBreath({
        phase: 'exhale',
        centroidHz: 220,
        harmonicity: 0.7,
        snrDb: 12,
        neuralTopLabel: 'Speech',
      }),
    ).toBe(false);
  });

  it('lets a gentle exhale hum count as breath without opening the gate to chimes', () => {
    const guarded = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    guarded.push(0, -60);
    guarded.push(1, -60);
    expect(
      guarded.push(1.5, -42, {
        centroidHz: 180,
        highLowRatioDb: -8,
        flatness: 0.03,
        harmonicity: 0.66,
      }).liveState,
    ).toBe('quiet');

    const humAware = createBreathDetector({
      mode: 'standard',
      calibrationSec: 1,
      acceptExhaleHum: true,
    });
    humAware.push(0, -60);
    humAware.push(1, -60);
    const heard = humAware.push(1.5, -42, {
      centroidHz: 180,
      highLowRatioDb: -8,
      flatness: 0.03,
      harmonicity: 0.66,
    });
    expect(heard.nonBreathRejected).toBe(false);
    expect(heard.liveState === 'inhaling' || heard.liveState === 'exhaling').toBe(true);

    const chimeGuard = createBreathDetector({
      mode: 'standard',
      calibrationSec: 1,
      acceptExhaleHum: true,
    });
    chimeGuard.push(0, -60);
    chimeGuard.push(1, -60);
    const chime = chimeGuard.push(1.5, -42, {
      centroidHz: 432,
      highLowRatioDb: -6,
      flatness: 0.02,
      harmonicity: 0.8,
    });
    expect(chime.liveState).toBe('quiet');
  });
});
