export interface ZoneBounds {
  low: number;
  high: number;
}

/** Rough age-predicted max HR. A starting point only, not a clinical measurement. */
export function estimateMaxHrFromAge(age: number): number {
  return Math.round(220 - age);
}

export function resolveMaxHr(age: number | null, maxHr: number | null): number | null {
  if (maxHr !== null && Number.isFinite(maxHr) && maxHr > 0) return Math.round(maxHr);
  if (age !== null && Number.isFinite(age) && age > 0 && age < 120) return estimateMaxHrFromAge(age);
  return null;
}

/** Karvonen / heart-rate reserve, 60–70% HRR. */
export function karvonenZoneBounds(restingHr: number, maxHr: number): ZoneBounds | null {
  if (!Number.isFinite(restingHr) || !Number.isFinite(maxHr) || maxHr <= restingHr) return null;
  const reserve = maxHr - restingHr;
  return {
    low: Math.round(restingHr + 0.6 * reserve),
    high: Math.round(restingHr + 0.7 * reserve),
  };
}

/** Percent of HRmax, 65–75%. */
export function hrMaxZoneBounds(maxHr: number): ZoneBounds | null {
  if (!Number.isFinite(maxHr) || maxHr <= 0) return null;
  return {
    low: Math.round(maxHr * 0.65),
    high: Math.round(maxHr * 0.75),
  };
}

export function suggestZoneBounds(opts: {
  estimator: 'karvonen' | 'hrmax';
  age: number | null;
  restingHr: number | null;
  maxHr: number | null;
}): ZoneBounds | null {
  const maxHr = resolveMaxHr(opts.age, opts.maxHr);
  if (maxHr === null) return null;
  if (opts.estimator === 'hrmax') return hrMaxZoneBounds(maxHr);
  if (opts.restingHr === null) return null;
  return karvonenZoneBounds(opts.restingHr, maxHr);
}
