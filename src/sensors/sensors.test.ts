import { describe, expect, it } from 'vitest';
import {
  createBreathDetector,
  isLikelyBluetoothMic,
  parseHeartRateMeasurement,
  summarizeRrIntervals,
} from './index';

function dvOf(bytes: number[]): DataView {
  return new DataView(new Uint8Array(bytes).buffer);
}

describe('parseHeartRateMeasurement (BLE 0x2A37)', () => {
  it('parses 8-bit BPM with no contact or RR intervals', () => {
    const pkt = parseHeartRateMeasurement(dvOf([0x00, 78]), 1000);
    expect(pkt.bpm).toBe(78);
    expect(pkt.is16Bit).toBe(false);
    expect(pkt.contactSupported).toBe(false);
    expect(pkt.contactDetected).toBeUndefined();
    expect(pkt.rrMs).toEqual([]);
    expect(pkt.rawHex).toBe('00 4e');
    expect(pkt.receivedAt).toBe(1000);
  });

  it('parses 16-bit BPM with contact supported and detected', () => {
    // flags: 0x01 (16-bit) | 0x04 (contact supported) | 0x02 (contact detected) = 0x07
    // BPM 0x0118 = 280 little-endian -> [0x18, 0x01]
    const pkt = parseHeartRateMeasurement(dvOf([0x07, 0x18, 0x01]));
    expect(pkt.bpm).toBe(280);
    expect(pkt.is16Bit).toBe(true);
    expect(pkt.contactSupported).toBe(true);
    expect(pkt.contactDetected).toBe(true);
    expect(pkt.rrMs).toEqual([]);
  });

  it('skips energy expended field and decodes multiple RR intervals', () => {
    // flags: 0x08 (energy expended) | 0x10 (RR present) = 0x18
    // BPM: 60 (0x3c), Energy: 100 kJ (0x64, 0x00), RR1: 1024 (1000ms), RR2: 512 (500ms)
    const pkt = parseHeartRateMeasurement(
      dvOf([0x18, 60, 0x64, 0x00, 0x00, 0x04, 0x00, 0x02]),
    );
    expect(pkt.bpm).toBe(60);
    expect(pkt.energyExpendedKj).toBe(100);
    expect(pkt.rrMs).toEqual([1000, 500]);
  });

  it('handles truncated buffers without throwing', () => {
    const empty = parseHeartRateMeasurement(dvOf([]));
    expect(empty.bpm).toBe(0);
    expect(empty.rrMs).toEqual([]);

    const short16 = parseHeartRateMeasurement(dvOf([0x01, 0x40]));
    expect(short16.bpm).toBe(0);
    expect(short16.is16Bit).toBe(true);
  });
});

describe('summarizeRrIntervals', () => {
  it('computes mean, RMSSD, and instant BPM', () => {
    const stats = summarizeRrIntervals([1000, 900, 1000]);
    expect(stats.count).toBe(3);
    expect(stats.meanMs).toBe(966.7);
    expect(stats.rmssdMs).toBe(100);
    expect(stats.instantBpm).toBe(60);

    expect(summarizeRrIntervals([])).toEqual({ count: 0, meanMs: 0 });
  });
});

describe('createBreathDetector', () => {
  it('calibrates noise floor before triggering and prevents jitter double-counts', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    expect(d.push(0, -50).calibrating).toBe(true);
    expect(d.push(1, -50).calibrating).toBe(true);
    expect(d.push(2, -50).calibrating).toBe(false);

    // First breath crosses enter threshold (+6 dB over -50 => -44)
    const f1 = d.push(3, -38);
    expect(f1.triggered?.kind).toBe('cycle');
    expect(f1.confidence).toBe('clear');
    expect(f1.count).toBe(1);

    // Staying loud or jittering slightly above exit does NOT double-count
    expect(d.push(3.5, -39).triggered).toBeNull();
    expect(d.push(4.0, -45).triggered).toBeNull();

    // Drops below exit (-47.5) and re-arms, but blocked by refractory (2.2s)
    expect(d.push(4.2, -50).armed).toBe(true);
    expect(d.push(4.5, -38).triggered).toBeNull();

    // After refractory window, triggers cycle 2
    const f2 = d.push(5.6, -38);
    expect(f2.triggered?.kind).toBe('cycle');
    expect(f2.count).toBe(2);
  });

  it('uses shorter refractory spacing in pulse (Kapalbhati) mode', () => {
    const d = createBreathDetector({ mode: 'pulse', calibrationSec: 1 });
    d.push(0, -50);
    d.push(1, -50);

    expect(d.push(1.2, -38).triggered?.kind).toBe('pulse');
    d.push(1.4, -50);
    expect(d.push(1.8, -38).triggered?.kind).toBe('pulse');
    expect(d.getEvents()).toHaveLength(2);
  });

  it('labels loud ambient environments as noisy', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -24);
    d.push(1, -24);
    const ev = d.push(2, -16);
    expect(ev.triggered?.confidence).toBe('noisy');
  });
});

describe('isLikelyBluetoothMic', () => {
  it('flags Bluetooth / headset / Powerbeats labels and ignores built-in arrays', () => {
    expect(isLikelyBluetoothMic('Hands-Free AG Audio (Powerbeats Pro 2)')).toBe(true);
    expect(isLikelyBluetoothMic('Bluetooth Headset')).toBe(true);
    expect(isLikelyBluetoothMic('Microphone Array (Realtek(R) Audio)')).toBe(false);
    expect(isLikelyBluetoothMic('Built-in Microphone')).toBe(false);
  });
});
