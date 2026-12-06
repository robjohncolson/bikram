import { describe, expect, it } from 'vitest';
import { formatLocalTime, getSunriseTime } from '../sunrise';

/** Wakefield, MA — the default offline location. */
const LAT = 42.5039;
const LON = -71.0723;

function utcHours(date: Date): number {
  return date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
}

describe('NOAA sunrise', () => {
  it('places a June sunrise in the early morning at Wakefield', () => {
    // 21 June 2026 is EDT (UTC−4). A local sunrise near 5:07 AM is about 09:07 UTC.
    const sunrise = getSunriseTime(new Date(2026, 5, 21, 15, 0, 0), LAT, LON);
    expect(Number.isFinite(sunrise.getTime())).toBe(true);
    expect(sunrise.getUTCFullYear()).toBe(2026);
    expect(sunrise.getUTCMonth()).toBe(5);
    expect(sunrise.getUTCDate()).toBe(21);
    expect(utcHours(sunrise)).toBeGreaterThan(8.75);
    expect(utcHours(sunrise)).toBeLessThan(9.5);
  });

  it('places a December sunrise later in the morning at Wakefield', () => {
    // 21 December 2026 is EST (UTC−5). A local sunrise near 7:13 AM is about 12:13 UTC.
    const sunrise = getSunriseTime(new Date(2026, 11, 21, 8, 0, 0), LAT, LON);
    expect(Number.isFinite(sunrise.getTime())).toBe(true);
    expect(sunrise.getUTCMonth()).toBe(11);
    expect(sunrise.getUTCDate()).toBe(21);
    expect(utcHours(sunrise)).toBeGreaterThan(11.75);
    expect(utcHours(sunrise)).toBeLessThan(12.6);
  });

  it('has June sunrise earlier in the UTC day than December', () => {
    const june = getSunriseTime(new Date(2026, 5, 21, 12, 0, 0), LAT, LON);
    const december = getSunriseTime(new Date(2026, 11, 21, 12, 0, 0), LAT, LON);
    expect(utcHours(june)).toBeLessThan(utcHours(december));
  });

  it('uses the local civil day, not the time of day', () => {
    const morning = getSunriseTime(new Date(2026, 5, 21, 1, 0, 0), LAT, LON);
    const evening = getSunriseTime(new Date(2026, 5, 21, 23, 30, 0), LAT, LON);
    expect(morning.getTime()).toBe(evening.getTime());
  });

  it('returns an invalid Date for non-finite inputs', () => {
    expect(Number.isFinite(getSunriseTime(new Date(Number.NaN), LAT, LON).getTime())).toBe(false);
    expect(Number.isFinite(getSunriseTime(new Date(2026, 5, 21), Number.NaN, LON).getTime())).toBe(
      false,
    );
    expect(Number.isFinite(getSunriseTime(new Date(2026, 5, 21), LAT, Number.NaN).getTime())).toBe(
      false,
    );
  });
});

describe('formatLocalTime', () => {
  it('formats hours without a leading zero and with an AM/PM suffix', () => {
    expect(formatLocalTime(new Date(2026, 5, 21, 7, 5, 0))).toBe('7:05 AM');
    expect(formatLocalTime(new Date(2026, 5, 21, 0, 0, 0))).toBe('12:00 AM');
    expect(formatLocalTime(new Date(2026, 5, 21, 12, 0, 0))).toBe('12:00 PM');
    expect(formatLocalTime(new Date(2026, 5, 21, 15, 9, 0))).toBe('3:09 PM');
  });

  it('returns an empty string for an invalid Date', () => {
    expect(formatLocalTime(new Date(Number.NaN))).toBe('');
  });
});
