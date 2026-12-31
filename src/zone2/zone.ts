import type { Zone2ContactQuality, Zone2HrSample, ZoneBand } from './types';

export const ZONE2_HYSTERESIS_BPM = 2;
export const ZONE2_PERSIST_MS = 7000;
export const ZONE2_CUE_COOLDOWN_MS = 25000;
export const ZONE2_DROPOUT_MS = 5000;

export type ZoneCueKind = 'above' | 'below' | 'back' | 'done';

export interface Zone2EngineOptions {
  z2LowBpm: number;
  z2HighBpm: number;
  targetDurationSec: number;
  strictInZoneCountdown?: boolean;
}

export interface Zone2LiveSnapshot {
  elapsedSec: number;
  timeBelowZoneSec: number;
  timeInZoneSec: number;
  timeAboveZoneSec: number;
  timeDropoutSec: number;
  pctInZone: number;
  bpm: number | null;
  band: ZoneBand | null;
  cueBand: ZoneBand | null;
  contact: Zone2ContactQuality;
  dropout: boolean;
  targetReached: boolean;
  inZoneCountdownSec: number;
}

export interface Zone2EngineTotals extends Zone2LiveSnapshot {
  samples: Zone2HrSample[];
  rrAvailable: boolean;
  startBpm: number | null;
  avgBpm: number | null;
  minBpm: number | null;
  peakBpm: number | null;
  endBpm: number | null;
  firstHalfAvgBpm: number | null;
  secondHalfAvgBpm: number | null;
  hrDriftBpm: number | null;
}

export function classifyZone(bpm: number, low: number, high: number): ZoneBand {
  if (bpm < low) return 'below';
  if (bpm > high) return 'above';
  return 'in';
}

export function pctInZone(timeInZoneSec: number, timeBelowZoneSec: number, timeAboveZoneSec: number): number {
  const accounted = timeInZoneSec + timeBelowZoneSec + timeAboveZoneSec;
  if (accounted <= 0) return 0;
  return timeInZoneSec / accounted;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function createZone2Engine(opts: Zone2EngineOptions) {
  const low = opts.z2LowBpm;
  const high = opts.z2HighBpm;
  const targetDurationSec = opts.targetDurationSec;
  const strict = opts.strictInZoneCountdown === true;

  let started = false;
  let paused = false;
  let lastEventAt = 0;
  let lastHrAt: number | null = null;
  let contactPoorSince: number | null = null;
  let lastBpm: number | null = null;
  let exactBand: ZoneBand | null = null;
  let cueBand: ZoneBand | null = null;
  let pendingOutSince: number | null = null;
  let lastOutCueAt: number | null = null;
  let targetCueFired = false;
  let elapsedSec = 0;
  let timeBelowZoneSec = 0;
  let timeInZoneSec = 0;
  let timeAboveZoneSec = 0;
  let timeDropoutSec = 0;
  let rrAvailable = false;
  const samples: Zone2HrSample[] = [];

  function dropoutAt(now: number): boolean {
    if (lastHrAt === null) return true;
    if (now - lastHrAt > ZONE2_DROPOUT_MS) return true;
    if (contactPoorSince !== null && now - contactPoorSince > ZONE2_DROPOUT_MS) return true;
    return false;
  }

  function advance(now: number): void {
    if (!started || paused) {
      lastEventAt = now;
      return;
    }
    const dtSec = (now - lastEventAt) / 1000;
    if (dtSec > 0) {
      elapsedSec += dtSec;
      if (dropoutAt(now) || exactBand === null) {
        timeDropoutSec += dtSec;
      } else if (exactBand === 'below') {
        timeBelowZoneSec += dtSec;
      } else if (exactBand === 'above') {
        timeAboveZoneSec += dtSec;
      } else {
        timeInZoneSec += dtSec;
      }
    }
    lastEventAt = now;
  }

  function nextCueBand(bpm: number): ZoneBand {
    const exact = classifyZone(bpm, low, high);
    if (cueBand === null) return exact;
    if (cueBand === 'in') {
      if (bpm < low - ZONE2_HYSTERESIS_BPM) return 'below';
      if (bpm > high + ZONE2_HYSTERESIS_BPM) return 'above';
      return 'in';
    }
    if (cueBand === 'below') {
      if (bpm > high + ZONE2_HYSTERESIS_BPM) return 'above';
      if (bpm >= low) return exact === 'above' ? 'above' : 'in';
      return 'below';
    }
    if (bpm < low - ZONE2_HYSTERESIS_BPM) return 'below';
    if (bpm <= high) return exact === 'below' ? 'below' : 'in';
    return 'above';
  }

  function maybeCue(now: number): ZoneCueKind | null {
    const reached = strict ? timeInZoneSec >= targetDurationSec : elapsedSec >= targetDurationSec;
    if (reached && !targetCueFired) {
      targetCueFired = true;
      return 'done';
    }
    if (dropoutAt(now) || cueBand === null) return null;
    if (cueBand === 'in') {
      if (pendingOutSince !== null) {
        pendingOutSince = null;
        return 'back';
      }
      return null;
    }
    if (pendingOutSince === null) pendingOutSince = now;
    if (now - pendingOutSince < ZONE2_PERSIST_MS) return null;
    if (lastOutCueAt !== null && now - lastOutCueAt < ZONE2_CUE_COOLDOWN_MS) return null;
    lastOutCueAt = now;
    return cueBand;
  }

  function snapshot(): Zone2LiveSnapshot {
    const dropout = started && !paused && dropoutAt(lastEventAt);
    return {
      elapsedSec,
      timeBelowZoneSec,
      timeInZoneSec,
      timeAboveZoneSec,
      timeDropoutSec,
      pctInZone: pctInZone(timeInZoneSec, timeBelowZoneSec, timeAboveZoneSec),
      bpm: lastBpm,
      band: exactBand,
      cueBand,
      contact: lastHrAt === null ? 'unknown' : dropout ? 'degraded' : 'good',
      dropout,
      targetReached: strict ? timeInZoneSec >= targetDurationSec : elapsedSec >= targetDurationSec,
      inZoneCountdownSec: Math.max(0, targetDurationSec - timeInZoneSec),
    };
  }

  return {
    start(now: number) {
      started = true;
      paused = false;
      lastEventAt = now;
    },
    pause(now: number) {
      advance(now);
      paused = true;
    },
    resume(now: number) {
      paused = false;
      lastEventAt = now;
    },
    onHeartRate(
      now: number,
      bpm: number,
      packet: { contactDetected?: boolean; rrAvailable?: boolean } = {},
    ): ZoneCueKind | null {
      if (!started || paused) return null;
      advance(now);
      if (!Number.isFinite(bpm) || bpm <= 0) return maybeCue(now);
      lastHrAt = now;
      lastBpm = Math.round(bpm);
      if (packet.rrAvailable) rrAvailable = true;
      if (packet.contactDetected === false) {
        if (contactPoorSince === null) contactPoorSince = now;
      } else {
        contactPoorSince = null;
      }
      if (!dropoutAt(now)) {
        exactBand = classifyZone(lastBpm, low, high);
        const prevCue = cueBand;
        const nextCue = nextCueBand(lastBpm);
        if (nextCue !== 'in' && (prevCue === null || prevCue === 'in' || prevCue !== nextCue)) {
          pendingOutSince = now;
        }
        cueBand = nextCue;
        samples.push({ tSec: round1(elapsedSec), bpm: lastBpm });
      }
      return maybeCue(now);
    },
    onTick(now: number): ZoneCueKind | null {
      if (!started || paused) return null;
      advance(now);
      return maybeCue(now);
    },
    snapshot,
    totals(): Zone2EngineTotals {
      const bpms = samples.map((s) => s.bpm);
      const mid = elapsedSec / 2;
      const first = samples.filter((s) => s.tSec < mid).map((s) => s.bpm);
      const second = samples.filter((s) => s.tSec >= mid).map((s) => s.bpm);
      const firstHalfAvgBpm = mean(first);
      const secondHalfAvgBpm = mean(second);
      const live = snapshot();
      return {
        ...live,
        samples: [...samples],
        rrAvailable,
        startBpm: bpms[0] ?? null,
        avgBpm: mean(bpms),
        minBpm: bpms.length ? Math.min(...bpms) : null,
        peakBpm: bpms.length ? Math.max(...bpms) : null,
        endBpm: bpms.length ? bpms[bpms.length - 1] : null,
        firstHalfAvgBpm,
        secondHalfAvgBpm,
        hrDriftBpm:
          firstHalfAvgBpm !== null && secondHalfAvgBpm !== null
            ? secondHalfAvgBpm - firstHalfAvgBpm
            : null,
      };
    },
  };
}

export type Zone2Engine = ReturnType<typeof createZone2Engine>;
