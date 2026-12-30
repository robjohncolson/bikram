import { BREATH_BAND_COUNT } from '../sensors';
import type { BreathDetectorFrame, CalibrationSample } from '../sensors';

export interface CalibrationStepAccum {
  phase: 'inhale' | 'exhale';
  startedAtMs: number;
  lastFrameMs: number | null;
  activeSec: number;
  peakSnrDb: number;
  centroidWeightedSum: number;
  centroidWeight: number;
  highLowWeightedSum: number;
  highLowWeight: number;
  bandSums: number[];
  bandWeight: number;
  fallbackCentroidSum: number;
  fallbackCentroidCount: number;
  fallbackHighLowSum: number;
  fallbackHighLowCount: number;
  fallbackBandSums: number[];
  fallbackBandCount: number;
}

const ACTIVE_SNR_DB = 2.2;
const HEARD_PEAK_SNR_DB = 3.0;
const HEARD_ACTIVE_SEC = 0.15;
const MIN_DURATION_SEC = 0.35;

export function createCalibrationStepAccum(
  phase: 'inhale' | 'exhale',
  nowMs: number,
): CalibrationStepAccum {
  return {
    phase,
    startedAtMs: nowMs,
    lastFrameMs: null,
    activeSec: 0,
    peakSnrDb: 0,
    centroidWeightedSum: 0,
    centroidWeight: 0,
    highLowWeightedSum: 0,
    highLowWeight: 0,
    bandSums: new Array<number>(BREATH_BAND_COUNT).fill(0),
    bandWeight: 0,
    fallbackCentroidSum: 0,
    fallbackCentroidCount: 0,
    fallbackHighLowSum: 0,
    fallbackHighLowCount: 0,
    fallbackBandSums: new Array<number>(BREATH_BAND_COUNT).fill(0),
    fallbackBandCount: 0,
  };
}

/**
 * Accumulate one detector frame into the current calibration step.
 * Returns true once audible breath signal has been detected in this step.
 */
export function pushCalibrationFrame(
  acc: CalibrationStepAccum,
  frame: Pick<
    BreathDetectorFrame,
    'calibrating' | 'snrDb' | 'centroidHz' | 'highLowRatioDb' | 'bandProfileDb'
  >,
  nowMs: number,
): boolean {
  if (frame.calibrating) return false;

  const dt =
    acc.lastFrameMs !== null ? Math.max(0, Math.min(0.25, (nowMs - acc.lastFrameMs) / 1000)) : 0;
  acc.lastFrameMs = nowMs;

  const snrDb = Number.isFinite(frame.snrDb) ? frame.snrDb : 0;
  if (snrDb > acc.peakSnrDb) acc.peakSnrDb = snrDb;

  const hasCentroid = frame.centroidHz !== undefined && Number.isFinite(frame.centroidHz);
  const hasHighLow = frame.highLowRatioDb !== undefined && Number.isFinite(frame.highLowRatioDb);
  const hasBands =
    Array.isArray(frame.bandProfileDb) &&
    frame.bandProfileDb.length === BREATH_BAND_COUNT &&
    frame.bandProfileDb.every((n) => typeof n === 'number' && Number.isFinite(n));

  if (hasCentroid) {
    acc.fallbackCentroidSum += frame.centroidHz!;
    acc.fallbackCentroidCount += 1;
  }
  if (hasHighLow) {
    acc.fallbackHighLowSum += frame.highLowRatioDb!;
    acc.fallbackHighLowCount += 1;
  }
  if (hasBands) {
    for (let i = 0; i < BREATH_BAND_COUNT; i++) {
      acc.fallbackBandSums[i] += frame.bandProfileDb![i];
    }
    acc.fallbackBandCount += 1;
  }

  if (snrDb >= ACTIVE_SNR_DB) {
    acc.activeSec += dt;
    const weight = Math.max(0.5, snrDb);
    if (hasCentroid) {
      acc.centroidWeightedSum += frame.centroidHz! * weight;
      acc.centroidWeight += weight;
    }
    if (hasHighLow) {
      acc.highLowWeightedSum += frame.highLowRatioDb! * weight;
      acc.highLowWeight += weight;
    }
    if (hasBands) {
      for (let i = 0; i < BREATH_BAND_COUNT; i++) {
        acc.bandSums[i] += frame.bandProfileDb![i] * weight;
      }
      acc.bandWeight += weight;
    }
  }

  return acc.peakSnrDb >= HEARD_PEAK_SNR_DB || acc.activeSec >= HEARD_ACTIVE_SEC;
}

export function finalizeCalibrationStep(
  acc: CalibrationStepAccum,
  nowMs: number,
): CalibrationSample {
  const elapsedSec = Math.max(MIN_DURATION_SEC, (nowMs - acc.startedAtMs) / 1000);
  const durationSec =
    acc.activeSec >= MIN_DURATION_SEC
      ? Math.round(acc.activeSec * 100) / 100
      : Math.round(elapsedSec * 100) / 100;

  const centroidHz =
    acc.centroidWeight > 0
      ? Math.round(acc.centroidWeightedSum / acc.centroidWeight)
      : acc.fallbackCentroidCount > 0
        ? Math.round(acc.fallbackCentroidSum / acc.fallbackCentroidCount)
        : undefined;

  const highLowRatioDb =
    acc.highLowWeight > 0
      ? Math.round((acc.highLowWeightedSum / acc.highLowWeight) * 10) / 10
      : acc.fallbackHighLowCount > 0
        ? Math.round((acc.fallbackHighLowSum / acc.fallbackHighLowCount) * 10) / 10
        : undefined;

  const bandProfileDb =
    acc.bandWeight > 0
      ? acc.bandSums.map((s) => Math.round((s / acc.bandWeight) * 10) / 10)
      : acc.fallbackBandCount > 0
        ? acc.fallbackBandSums.map((s) => Math.round((s / acc.fallbackBandCount) * 10) / 10)
        : undefined;

  return {
    phase: acc.phase,
    durationSec,
    snrDb: Math.round(Math.max(1, acc.peakSnrDb) * 10) / 10,
    ...(centroidHz !== undefined ? { centroidHz } : {}),
    ...(highLowRatioDb !== undefined ? { highLowRatioDb } : {}),
    ...(bandProfileDb !== undefined ? { bandProfileDb } : {}),
  };
}
