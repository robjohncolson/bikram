/**
 * Offline sunrise for one civil day.
 *
 * This is the NOAA solar calculator's sunrise path
 * (https://gml.noaa.gov/grad/solcalc/main.js): Julian centuries from
 * J2000, the equation of time, the sun's declination, and the official
 * sunrise hour angle at zenith 90.833° (geometric horizon plus mean
 * refraction). One refinement pass recomputes those terms at the
 * approximate sunrise, matching `calcSunriseSet`.
 *
 * Longitude is degrees east, so the Americas are negative — the same
 * sign `GeoCoords` stores. The calendar day is the Date's *local*
 * civil day, because "today's sunrise" is the morning the practitioner
 * is standing in. The returned Date is the UTC instant of that sunrise.
 * Polar day and night, where the hour-angle cosine leaves [-1, 1], are
 * clamped to the horizon so the function still returns a finite Date.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
/** Official sunrise zenith: 90° plus 50′ refraction. */
const SUNRISE_ZENITH = 90.833;

function julianDay(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

function julianCenturies(jd: number): number {
  return (jd - 2451545) / 36525;
}

function wrap360(degrees: number): number {
  let wrapped = degrees % 360;
  if (wrapped < 0) wrapped += 360;
  return wrapped;
}

function geomMeanLongSun(t: number): number {
  return wrap360(280.46646 + t * (36000.76983 + t * 0.0003032));
}

function geomMeanAnomalySun(t: number): number {
  return 357.52911 + t * (35999.05029 - 0.0001537 * t);
}

function eccentricityEarthOrbit(t: number): number {
  return 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
}

function sunEqOfCenter(t: number): number {
  const m = geomMeanAnomalySun(t) * RAD;
  return (
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289
  );
}

function sunApparentLong(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return geomMeanLongSun(t) + sunEqOfCenter(t) - 0.00569 - 0.00478 * Math.sin(omega * RAD);
}

function meanObliquity(t: number): number {
  const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
  return 23 + (26 + seconds / 60) / 60;
}

function obliquityCorrection(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return meanObliquity(t) + 0.00256 * Math.cos(omega * RAD);
}

function sunDeclination(t: number): number {
  const epsilon = obliquityCorrection(t) * RAD;
  const lambda = sunApparentLong(t) * RAD;
  return Math.asin(Math.sin(epsilon) * Math.sin(lambda)) * DEG;
}

/** Equation of time in minutes. */
function equationOfTime(t: number): number {
  const epsilon = obliquityCorrection(t) * RAD;
  const l0 = geomMeanLongSun(t) * RAD;
  const eccentricity = eccentricityEarthOrbit(t);
  const anomaly = geomMeanAnomalySun(t) * RAD;
  const y = Math.tan(epsilon / 2);
  const y2 = y * y;
  const eTime =
    y2 * Math.sin(2 * l0) -
    2 * eccentricity * Math.sin(anomaly) +
    4 * eccentricity * y2 * Math.sin(anomaly) * Math.cos(2 * l0) -
    0.5 * y2 * y2 * Math.sin(4 * l0) -
    1.25 * eccentricity * eccentricity * Math.sin(2 * anomaly);
  return DEG * eTime * 4;
}

/** Positive sunrise hour angle in degrees. Clamped at the poles. */
function hourAngleSunrise(lat: number, declination: number): number {
  const latRad = lat * RAD;
  const declRad = declination * RAD;
  const cosHour =
    Math.cos(SUNRISE_ZENITH * RAD) / (Math.cos(latRad) * Math.cos(declRad)) -
    Math.tan(latRad) * Math.tan(declRad);
  const clamped = Math.min(1, Math.max(-1, cosHour));
  return Math.acos(clamped) * DEG;
}

/**
 * Minutes from 00:00 UTC on the Julian day's calendar date until sunrise.
 * `longitude` is degrees east.
 */
function sunriseUtcMinutes(jd: number, lat: number, longitude: number): number {
  const t = julianCenturies(jd);
  const hourAngle = hourAngleSunrise(lat, sunDeclination(t));
  return 720 - 4 * (longitude + hourAngle) - equationOfTime(t);
}

/**
 * Sunrise on `date`'s local civil day at `lat`/`lon`.
 * Returns an invalid Date when the inputs are not finite.
 */
export function getSunriseTime(date: Date, lat: number, lon: number): Date {
  const at = date.getTime();
  if (!Number.isFinite(at) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return new Date(Number.NaN);
  }
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const jd = julianDay(year, month, day);
  let minutes = sunriseUtcMinutes(jd, lat, lon);
  if (!Number.isFinite(minutes)) return new Date(Number.NaN);
  const refined = sunriseUtcMinutes(jd + minutes / 1440, lat, lon);
  if (Number.isFinite(refined)) minutes = refined;
  return new Date(Date.UTC(year, month - 1, day) + minutes * 60_000);
}

/**
 * A clock time in the host's local zone, e.g. `"7:05 AM"`.
 * An invalid Date yields an empty string.
 */
export function formatLocalTime(date: Date): string {
  const at = date.getTime();
  if (!Number.isFinite(at)) return '';
  const rawHour = date.getHours();
  const minutes = date.getMinutes();
  const suffix = rawHour >= 12 ? 'PM' : 'AM';
  const hour = rawHour % 12 === 0 ? 12 : rawHour % 12;
  return `${hour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
