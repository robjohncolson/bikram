import { describe, expect, it } from 'vitest';
import {
  acceptGpsFix,
  haversineMeters,
  returnDistanceMeters,
  shouldFireTurnaround,
} from './gps';

const start = { lat: 42.36, lng: -71.06 };
const north = { lat: 42.361, lng: -71.06 };

describe('Walking Ujjayi GPS geometry', () => {
  it('measures a short northbound hop with Haversine', () => {
    const meters = haversineMeters(start, north);
    expect(meters).toBeGreaterThan(100);
    expect(meters).toBeLessThan(130);
  });

  it('rejects noisy or tiny GPS fixes', () => {
    expect(acceptGpsFix(null, { ...start, accuracy: 40, ts: 1 })).toBe(false);
    expect(acceptGpsFix(null, { ...start, accuracy: 8, ts: 1 })).toBe(true);
    expect(
      acceptGpsFix(
        { ...start, accuracy: 8, ts: 1 },
        { lat: start.lat + 0.00001, lng: start.lng, accuracy: 8, ts: 2 },
      ),
    ).toBe(false);
  });

  it('fires the halfway turnaround once, including the 48% return buffer', () => {
    expect(shouldFireTurnaround(899, 1800, 0.5, false)).toBe(false);
    expect(shouldFireTurnaround(900, 1800, 0.5, false)).toBe(true);
    expect(shouldFireTurnaround(900, 1800, 0.5, true)).toBe(false);
    expect(shouldFireTurnaround(864, 1800, 0.48, false)).toBe(true);
  });

  it('sums the return path along outbound breadcrumbs back to start', () => {
    const mid = { lat: 42.3605, lng: -71.06 };
    const outbound = [start, mid, north];
    const remaining = returnDistanceMeters(outbound, north, start);
    const direct = haversineMeters(north, start);
    expect(remaining).toBeGreaterThan(direct - 1);
    expect(remaining).toBeLessThan(direct + 5);
  });
});
