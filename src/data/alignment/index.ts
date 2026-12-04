import type { BreathCadence, ProprioceptiveAlignment } from '../types';
import { alignment0113 } from './poses-01-13';
import { alignment1426 } from './poses-14-26';

const combined = {
  ...alignment0113,
  ...alignment1426,
};

export const alignmentByPose: Record<string, ProprioceptiveAlignment> = Object.fromEntries(
  Object.entries(combined).map(([id, entry]) => [id, entry.alignment]),
);

export const breathCadenceByPose: Record<string, BreathCadence> = Object.fromEntries(
  Object.entries(combined).map(([id, entry]) => [id, entry.breathCadence]),
);
