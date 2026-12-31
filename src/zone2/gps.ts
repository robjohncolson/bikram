import type { Zone2PaceUnit, Zone2RoutePoint } from './types';

export const GPS_MAX_ACCURACY_M = 25;
export const GPS_MIN_DISPLACEMENT_M = 4;
export const GPS_OFF_PATH_M = 45;
export const GPS_RETURN_NEAR_M = 35;
export const GPS_OFF_PATH_COOLDOWN_MS = 45000;
export const GPS_ROUTE_CAP = 800;

const EARTH_M = 6371000;

export interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number;
  ts: number;
  heading?: number | null;
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

export function acceptGpsFix(previous: GpsFix | null, fix: GpsFix): boolean {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return false;
  if (!Number.isFinite(fix.accuracy) || fix.accuracy > GPS_MAX_ACCURACY_M) return false;
  if (!previous) return true;
  return haversineMeters(previous, fix) >= GPS_MIN_DISPLACEMENT_M;
}

export function cumulativeDistanceMeters(points: readonly { lat: number; lng: number }[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineMeters(points[i - 1], points[i]);
  return total;
}

export function paceMinutes(
  distanceMeters: number,
  elapsedSec: number,
  unit: Zone2PaceUnit,
): number | null {
  if (distanceMeters < 20 || elapsedSec <= 0) return null;
  const units = unit === 'km' ? distanceMeters / 1000 : distanceMeters / 1609.344;
  if (units <= 0) return null;
  return elapsedSec / 60 / units;
}

export function formatPace(minutes: number | null, unit: Zone2PaceUnit): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0 || minutes > 40) return '—';
  const whole = Math.floor(minutes);
  const seconds = Math.round((minutes - whole) * 60);
  const mm = seconds === 60 ? whole + 1 : whole;
  const ss = seconds === 60 ? 0 : seconds;
  return `${mm}:${String(ss).padStart(2, '0')} /${unit}`;
}

export function shouldFireTurnaround(
  elapsedSec: number,
  targetDurationSec: number,
  ratio: number,
  alreadyFired: boolean,
): boolean {
  if (alreadyFired || targetDurationSec <= 0) return false;
  const clamped = Math.min(0.5, Math.max(0.48, ratio));
  return elapsedSec >= targetDurationSec * clamped;
}

export function nearestTrackIndex(
  track: readonly { lat: number; lng: number }[],
  point: { lat: number; lng: number },
): number {
  if (track.length === 0) return -1;
  let best = 0;
  let bestDist = haversineMeters(track[0], point);
  for (let i = 1; i < track.length; i++) {
    const dist = haversineMeters(track[i], point);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  return best;
}

export function distanceToTrackMeters(
  track: readonly { lat: number; lng: number }[],
  point: { lat: number; lng: number },
): number | null {
  const index = nearestTrackIndex(track, point);
  if (index < 0) return null;
  return haversineMeters(track[index], point);
}

/** Remaining meters back to start: snap to the outbound path, then walk breadcrumbs home. */
export function returnDistanceMeters(
  outbound: readonly { lat: number; lng: number }[],
  current: { lat: number; lng: number },
  start: { lat: number; lng: number },
): number {
  if (outbound.length === 0) return haversineMeters(current, start);
  const index = nearestTrackIndex(outbound, current);
  let total = haversineMeters(current, outbound[index]);
  for (let i = index; i > 0; i--) total += haversineMeters(outbound[i], outbound[i - 1]);
  return total;
}

export function nextReturnWaypoint(
  outbound: readonly { lat: number; lng: number }[],
  current: { lat: number; lng: number },
  start: { lat: number; lng: number },
): { lat: number; lng: number } {
  if (outbound.length === 0) return start;
  const index = nearestTrackIndex(outbound, current);
  return index <= 0 ? start : outbound[index - 1];
}

export function downsampleRoute(points: readonly Zone2RoutePoint[], cap = GPS_ROUTE_CAP): Zone2RoutePoint[] {
  if (points.length <= cap) return [...points];
  const stride = Math.ceil(points.length / cap);
  const kept: Zone2RoutePoint[] = [];
  for (let i = 0; i < points.length; i += stride) kept.push(points[i]);
  const last = points[points.length - 1];
  if (kept[kept.length - 1] !== last) kept.push(last);
  return kept;
}

export function mapsDirUrl(start: { lat: number; lng: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${start.lat},${start.lng}&travelmode=walking`;
}
