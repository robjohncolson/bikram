export const HEART_PACE_WINDOW = 3;
export const HEART_PACE_MIN_PHASE_SEC = 3.0;
export const HEART_PACE_MAX_PHASE_SEC = 8.0;
export const HEART_PACE_STALE_MS = 12_000;

export type HeartBeatsPerPhase = 4 | 6 | 8;
export type PaceMode = '6' | '4' | 'heart';

export interface HeartPhaseEstimate {
  phaseSec: number;
  live: boolean;
  avgBpm: number | null;
  beatCount: number;
}

export interface HeartPacePacket {
  bpm: number;
  rrMs?: number[];
  receivedAt: number;
}

export interface HeartPaceTracker {
  pushPacket(pkt: HeartPacePacket): void;
  avgBeatSec(nowMs?: number): number | null;
  phaseSec(beatsPerPhase: number, fallbackSec: number, nowMs?: number): HeartPhaseEstimate;
  reset(): void;
}

export function createHeartPaceTracker(windowSize = HEART_PACE_WINDOW): HeartPaceTracker {
  const maxBeats = Math.max(1, Math.round(windowSize));
  let periods: number[] = [];
  let lastPacketAt: number | null = null;

  function appendPeriod(sec: number) {
    periods.push(sec);
    if (periods.length > maxBeats) {
      periods = periods.slice(periods.length - maxBeats);
    }
  }

  return {
    pushPacket(pkt) {
      let accepted = false;
      if (pkt.rrMs && pkt.rrMs.length > 0) {
        for (const rr of pkt.rrMs) {
          if (Number.isFinite(rr) && rr >= 300 && rr <= 2000) {
            appendPeriod(rr / 1000);
            accepted = true;
          }
        }
      } else if (Number.isFinite(pkt.bpm) && pkt.bpm >= 35 && pkt.bpm <= 220) {
        appendPeriod(60 / pkt.bpm);
        accepted = true;
      }
      if (accepted) {
        lastPacketAt = pkt.receivedAt;
      }
    },

    avgBeatSec(nowMs) {
      if (periods.length === 0 || lastPacketAt === null) return null;
      if (nowMs !== undefined && nowMs - lastPacketAt > HEART_PACE_STALE_MS) return null;
      const sum = periods.reduce((acc, v) => acc + v, 0);
      return sum / periods.length;
    },

    phaseSec(beatsPerPhase, fallbackSec, nowMs) {
      const beatSec = this.avgBeatSec(nowMs);
      if (beatSec === null) {
        return {
          phaseSec: fallbackSec,
          live: false,
          avgBpm: null,
          beatCount: 0,
        };
      }
      const raw = beatSec * beatsPerPhase;
      const clamped = Math.max(
        HEART_PACE_MIN_PHASE_SEC,
        Math.min(HEART_PACE_MAX_PHASE_SEC, raw),
      );
      return {
        phaseSec: Math.round(clamped * 100) / 100,
        live: true,
        avgBpm: Math.round(60 / beatSec),
        beatCount: periods.length,
      };
    },

    reset() {
      periods = [];
      lastPacketAt = null;
    },
  };
}
