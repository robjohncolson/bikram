import { describe, expect, it } from 'vitest';
import { poses } from '../index';
import { alignmentByPose, breathCadenceByPose } from './index';
import type { BreathCadence } from '../types';

const VALID_CADENCES = new Set<BreathCadence>([
  'pranayama',
  'lengthen-deepen',
  '80-20',
  'natural',
  'kapalbhati',
]);

describe('proprioceptive alignment data', () => {
  it('references only real pose ids', () => {
    const ids = new Set(poses.map((p) => p.id));
    for (const id of Object.keys(alignmentByPose)) {
      expect(ids.has(id), `unknown alignment pose id ${id}`).toBe(true);
    }
    for (const id of Object.keys(breathCadenceByPose)) {
      expect(ids.has(id), `unknown breathCadence pose id ${id}`).toBe(true);
    }
  });

  it('covers all 26 postures with non-empty proprioceptive alignment cues and valid breath cadence', () => {
    expect(poses).toHaveLength(26);
    for (const pose of poses) {
      expect(pose.alignment, `${pose.id} missing alignment`).toBeDefined();
      const a = pose.alignment!;
      expect(a.groundingAnchor.trim().length, `${pose.id} groundingAnchor`).toBeGreaterThan(10);
      expect(a.axialExtension.trim().length, `${pose.id} axialExtension`).toBeGreaterThan(10);
      expect(a.antagonistEngagement.trim().length, `${pose.id} antagonistEngagement`).toBeGreaterThan(10);
      expect(a.jointGuardrail.trim().length, `${pose.id} jointGuardrail`).toBeGreaterThan(10);
      expect(pose.breathCadence, `${pose.id} missing breathCadence`).toBeDefined();
      expect(VALID_CADENCES.has(pose.breathCadence!)).toBe(true);
    }
  });
});
