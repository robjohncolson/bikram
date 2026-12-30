import { describe, expect, it } from 'vitest';
import {
  buildPersonalBreathProfile,
  buildProfileFromLabeledSamples,
  classifyWithProfile,
  createBreathDetector,
  createPhysicalEntropySource,
  isCueWindowAt,
  isLikelyBluetoothMic,
  mixEntropyPool,
  parseHeartRateMeasurement,
  readNormalizedEntropy,
  summarizeBreaths,
  summarizeHeartRate,
  summarizeRrIntervals,
} from './index';
import type { TimelineEvent } from '../pacer';
import type { BreathEvent, SegmentSnapshot } from '../storage';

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
    const pkt = parseHeartRateMeasurement(dvOf([0x07, 0x18, 0x01]));
    expect(pkt.bpm).toBe(280);
    expect(pkt.is16Bit).toBe(true);
    expect(pkt.contactSupported).toBe(true);
    expect(pkt.contactDetected).toBe(true);
    expect(pkt.rrMs).toEqual([]);
  });

  it('skips energy expended field and decodes multiple RR intervals', () => {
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

describe('createBreathDetector (phase segmentation + inhale/exhale)', () => {
  function calibrate(d: ReturnType<typeof createBreathDetector>, floor = -80) {
    d.push(0, floor);
    d.push(1, floor);
    d.push(2.5, floor);
  }

  it('holds a 5-second inhale with a brief 0.1s dip as one single phase', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    const bright = { centroidHz: 1850, highLowRatioDb: 4 };
    expect(d.push(3.0, -64, bright).liveState).toBe('inhaling');
    expect(d.push(4.5, -60, bright).triggered).toBeNull();
    expect(d.push(4.9, -60, bright).triggered).toBeNull();
    // Brief 0.1s dip below exit stays inside the same breath phase
    expect(d.push(5.0, -79, bright).triggered).toBeNull();
    expect(d.push(5.1, -62, bright).triggered).toBeNull();
    expect(d.push(8.0, -62, bright).triggered).toBeNull();

    // Silence longer than hangover (0.28s) closes the single phase
    expect(d.push(8.15, -80).triggered).toBeNull();
    const done = d.push(8.35, -80);
    expect(done.triggered?.phase).toBe('inhale');
    expect(done.triggered?.durationSec).toBe(5);
    expect(done.inhaleCount).toBe(1);
    expect(done.exhaleCount).toBe(0);
    expect(done.breathCount).toBe(0);
  });

  it('ignores short transient clicks under minDurationSec', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    d.push(3.0, -60, { centroidHz: 2000, highLowRatioDb: 5 });
    d.push(3.15, -60, { centroidHz: 2000, highLowRatioDb: 5 });
    const done = d.push(3.5, -80);
    expect(done.triggered).toBeNull();
    expect(d.getEvents()).toHaveLength(0);
  });

  it('pairs bright inhale and warm exhale into 1 full breath cycle', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    // Bright inhale (3.0 -> 5.0)
    const bright = { centroidHz: 1850, highLowRatioDb: 4 };
    d.push(3.0, -60, bright);
    d.push(5.0, -60, bright);
    const inEv = d.push(5.4, -80);
    expect(inEv.triggered?.phase).toBe('inhale');
    expect(inEv.breathCount).toBe(0);

    // Warm exhale (6.0 -> 8.0)
    const warm = { centroidHz: 750, highLowRatioDb: -4 };
    d.push(6.0, -60, warm);
    d.push(8.0, -60, warm);
    const exEv = d.push(8.4, -80);
    expect(exEv.triggered?.phase).toBe('exhale');
    expect(exEv.inhaleCount).toBe(1);
    expect(exEv.exhaleCount).toBe(1);
    expect(exEv.breathCount).toBe(1);
    expect(exEv.confidence).toBe('clear');
  });

  it('retroactively flips Event #1 when spectral + loudness contrast corrects polarity', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    // Real diagnostic log Event #1: louder, slightly warm/ambiguous (30.5 dB, 1292 Hz, +1.1)
    d.push(3.0, -49.5, { centroidHz: 1292, highLowRatioDb: 1.1 });
    d.push(5.5, -49.5, { centroidHz: 1292, highLowRatioDb: 1.1 });
    expect(d.push(5.9, -80).triggered?.phase).toBe('inhale');

    // Real diagnostic log Event #2: quieter & brighter (22 dB, 1698 Hz, +4.9)
    d.push(7.5, -58, { centroidHz: 1698, highLowRatioDb: 4.9 });
    d.push(9.6, -58, { centroidHz: 1698, highLowRatioDb: 4.9 });
    const ev2 = d.push(10.0, -80);
    expect(ev2.triggered?.phase).toBe('inhale');
    expect(ev2.inhaleCount).toBe(1);
    expect(ev2.exhaleCount).toBe(1);
    expect(d.getEvents()[0].phase).toBe('exhale');
  });

  it('uses loudness contrast when pitch is nearly identical (nasal-only breathing)', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    // Loud nasal exhale (-2.0 dB Hi/Lo, 28.2 dB SNR)
    d.push(3.0, -51.8, { centroidHz: 1070, highLowRatioDb: -2.0 });
    d.push(5.5, -51.8, { centroidHz: 1070, highLowRatioDb: -2.0 });
    expect(d.push(5.9, -80).triggered?.phase).toBe('exhale');

    // Quieter nasal inhale with similar pitch (-2.4 dB Hi/Lo, 17.6 dB SNR)
    d.push(7.0, -62.4, { centroidHz: 1086, highLowRatioDb: -2.4 });
    d.push(9.5, -62.4, { centroidHz: 1086, highLowRatioDb: -2.4 });
    const ev2 = d.push(9.9, -80);
    expect(ev2.triggered?.phase).toBe('inhale');
    expect(ev2.inhaleCount).toBe(1);
    expect(ev2.exhaleCount).toBe(1);
  });

  it('supports manual flipPolarity for swapping alternation', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    d.push(3.0, -60, { centroidHz: 1800, highLowRatioDb: 3 });
    d.push(4.5, -60, { centroidHz: 1800, highLowRatioDb: 3 });
    expect(d.push(4.9, -80).triggered?.phase).toBe('inhale');

    d.flipPolarity(); // pretends last phase was exhale, so next is inhale
    d.push(5.5, -60);
    d.push(7.0, -60);
    expect(d.push(7.4, -80).triggered?.phase).toBe('inhale');
  });

  it('uses personal breath profile to classify Breath #1 accurately', () => {
    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', centroidHz: 1850, highLowRatioDb: 4.2, snrDb: 17.5, durationSec: 2.8 },
      { phase: 'exhale', centroidHz: 1120, highLowRatioDb: -1.8, snrDb: 28.0, durationSec: 3.0 },
    ]);
    expect(profile).not.toBeNull();
    expect(profile!.inhaleDurationSec).toBe(2.8);
    expect(profile!.exhaleDurationSec).toBe(3.0);

    expect(
      classifyWithProfile({ centroidHz: 1150, highLowRatioDb: -1.5, snrDb: 27.5 }, profile!),
    ).toBe('exhale');
    expect(
      classifyWithProfile({ centroidHz: 1820, highLowRatioDb: 4.0, snrDb: 18.0 }, profile!),
    ).toBe('inhale');

    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2, profile });
    calibrate(d);
    // Warm, louder breath arrives first -> immediately labeled 'exhale' on Breath #1
    d.push(3.0, -52, { centroidHz: 1120, highLowRatioDb: -1.8 });
    d.push(5.8, -52, { centroidHz: 1120, highLowRatioDb: -1.8 });
    expect(d.push(6.2, -80).triggered?.phase).toBe('exhale');
  });

  it('builds a profile from passively labeled samples only with >=2 qualifying inhales and exhales', () => {
    expect(
      buildProfileFromLabeledSamples([
        { phase: 'inhale', centroidHz: 1800, highLowRatioDb: 3, snrDb: 14, durationSec: 3.0 },
        { phase: 'exhale', centroidHz: 1100, highLowRatioDb: -1, snrDb: 20, durationSec: 3.0 },
      ]),
    ).toBeNull();

    const ok = buildProfileFromLabeledSamples([
      { phase: 'inhale', centroidHz: 1800, highLowRatioDb: 3, snrDb: 14, durationSec: 3.0 },
      { phase: 'inhale', centroidHz: 1700, highLowRatioDb: 2, snrDb: 16, durationSec: 3.2 },
      { phase: 'inhale', centroidHz: 900, highLowRatioDb: -5, snrDb: 2.0, durationSec: 3.0 }, // filtered (low SNR)
      { phase: 'exhale', centroidHz: 1100, highLowRatioDb: -1, snrDb: 20, durationSec: 3.0 },
      { phase: 'exhale', centroidHz: 1050, highLowRatioDb: -2, snrDb: 22, durationSec: 2.8 },
    ]);
    expect(ok).not.toBeNull();
    expect(ok!.inhaleCentroidHz).toBe(1750);
    expect(ok!.exhaleCentroidHz).toBe(1075);
  });

  it('counts rapid bursts in pulse (Kapalbhati) mode', () => {
    const d = createBreathDetector({ mode: 'pulse', calibrationSec: 1 });
    d.push(0, -50);
    d.push(1, -50);

    const p1 = d.push(1.2, -38);
    expect(p1.triggered?.phase).toBe('pulse');
    d.push(1.4, -50);
    const p2 = d.push(1.8, -38);
    expect(p2.triggered?.phase).toBe('pulse');
    expect(p2.breathCount).toBe(2);
    expect(d.getEvents()).toHaveLength(2);
  });

  it('labels loud ambient environments as noisy', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -24);
    d.push(1, -24);
    d.push(2.0, -14);
    d.push(3.0, -14);
    const ev = d.push(3.4, -24);
    expect(ev.triggered?.confidence).toBe('noisy');
  });

  it('uses 35th-percentile calibration so a single warmup breath does not raise the noise floor', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    d.push(0.0, -64);
    d.push(0.5, -63);
    d.push(1.0, -40); // single breath / rustle during warmup
    d.push(1.5, -42);
    const last = d.push(2.0, -63);
    expect(last.calibrating).toBe(false);
    expect(last.floorDb).toBeLessThanOrEqual(-62);
  });

  it('rejects pure tonal chimes via spectral flatness while catching soft quiet-room nasal breaths', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -60);
    d.push(1, -60);

    // Pure sine chime (flatness 0.02) stays quiet
    expect(
      d.push(1.5, -42, { centroidHz: 432, highLowRatioDb: -6, flatness: 0.02 }).liveState,
    ).toBe('quiet');
    expect(
      d.push(2.0, -42, { centroidHz: 432, highLowRatioDb: -6, flatness: 0.02 }).liveState,
    ).toBe('quiet');

    // Soft +4.6 dB turbulent nasal breath (flatness 0.4) is detected in quiet room (-60 dB floor)
    const soft = d.push(2.5, -55.4, { centroidHz: 1700, highLowRatioDb: 2.5, flatness: 0.4 });
    expect(soft.liveState).toBe('inhaling');
    d.push(3.2, -55.4, { centroidHz: 1700, highLowRatioDb: 2.5, flatness: 0.4 });
    const done = d.push(3.6, -60);
    expect(done.triggered?.phase).toBe('inhale');
  });

  it('self-heals polarity with a calibrated profile when a soft breath is missed', () => {
    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', centroidHz: 1850, highLowRatioDb: 4.5, snrDb: 14.0, durationSec: 3.0 },
      { phase: 'exhale', centroidHz: 950, highLowRatioDb: -3.5, snrDb: 28.0, durationSec: 3.0 },
    ])!;
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile });
    d.push(0, -80);
    d.push(1, -80);

    // Breath #1: exhale
    d.push(2.0, -52, { centroidHz: 950, highLowRatioDb: -3.5, flatness: 0.35 });
    d.push(4.0, -52, { centroidHz: 950, highLowRatioDb: -3.5, flatness: 0.35 });
    expect(d.push(4.4, -80).triggered?.phase).toBe('exhale');

    // Breath #2: inhale
    d.push(5.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    d.push(7.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    expect(d.push(7.4, -80).triggered?.phase).toBe('inhale');

    // Missed soft exhale -> next heard breath is unmistakably another inhale!
    d.push(8.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    d.push(10.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    expect(d.push(10.4, -80).triggered?.phase).toBe('inhale');
  });

  it('respects normal inhale/exhale alternation when a single-nostril breath is slightly ambiguous', () => {
    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', centroidHz: 1850, highLowRatioDb: 4.5, snrDb: 14.0, durationSec: 3.0 },
      { phase: 'exhale', centroidHz: 950, highLowRatioDb: -3.5, snrDb: 28.0, durationSec: 3.0 },
    ])!;
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile });
    d.push(0, -80);
    d.push(1, -80);

    // Clear inhale
    d.push(2.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.4 });
    d.push(4.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.4 });
    expect(d.push(4.4, -80).triggered?.phase).toBe('inhale');

    // Ambiguous mid-spectrum single-nostril exhale (closer to neither prototype decisively)
    // should alternate cleanly to exhale rather than getting stuck on inhale
    d.push(5.0, -62, { centroidHz: 1480, highLowRatioDb: 1.0, flatness: 0.4 });
    d.push(7.0, -62, { centroidHz: 1480, highLowRatioDb: 1.0, flatness: 0.4 });
    expect(d.push(7.4, -80).triggered?.phase).toBe('exhale');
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

describe('telemetry summarizers', () => {
  const segments: SegmentSnapshot[] = [
    { index: 0, label: 'First set', kind: 'set', startSec: 0, endSec: 20, recommendedBreaths: 4, breathSec: 5, isPulse: false },
    { index: 1, label: 'Rest', kind: 'rest', startSec: 20, endSec: 40, recommendedBreaths: 2, breathSec: 10, isPulse: false },
  ];

  it('summarizes heart rate and computes rest recovery drop', () => {
    expect(summarizeHeartRate([], segments)).toBeUndefined();

    const summary = summarizeHeartRate(
      [
        { tSec: 0, bpm: 80, contact: true },
        { tSec: 10, bpm: 112, contact: true },
        { tSec: 20, bpm: 108, contact: true },
        { tSec: 35, bpm: 90, contact: true },
        { tSec: 40, bpm: 92, contact: true },
      ],
      segments,
    );
    expect(summary).toEqual({
      startBpm: 80,
      peakBpm: 112,
      minBpm: 80,
      endBpm: 92,
      recoveryDropBpm: 22,
      sampleCount: 5,
      hasRrIntervals: false,
      contactQuality: 'good',
    });
  });

  it('summarizes paired standard breaths and pulse bursts with confidence', () => {
    const events: BreathEvent[] = [
      { tSec: 2, segmentIndex: 0, kind: 'cycle', phase: 'inhale', confidence: 'clear' },
      { tSec: 5, segmentIndex: 0, kind: 'cycle', phase: 'exhale', confidence: 'clear' },
      { tSec: 8, segmentIndex: 0, kind: 'cycle', phase: 'inhale', confidence: 'faint' },
      { tSec: 11, segmentIndex: 0, kind: 'cycle', phase: 'exhale', confidence: 'clear' },
      { tSec: 14, segmentIndex: 0, kind: 'cycle', phase: 'inhale', confidence: 'faint' },
    ];
    expect(summarizeBreaths(events, segments, { micSource: 'built-in', cueGated: false })).toEqual({
      heardCount: 2,
      recommendedCount: 6,
      confidence: 'clear',
      micSource: 'built-in',
      cueGated: false,
    });

    const pulses: BreathEvent[] = [
      { tSec: 1, segmentIndex: 0, kind: 'pulse', phase: 'pulse', confidence: 'noisy' },
      { tSec: 2, segmentIndex: 0, kind: 'pulse', phase: 'pulse', confidence: 'noisy' },
    ];
    expect(summarizeBreaths(pulses, segments, { micSource: 'built-in', cueGated: true })).toEqual({
      heardCount: 2,
      recommendedCount: 6,
      confidence: 'noisy',
      micSource: 'built-in',
      cueGated: true,
    });
  });

  it('detects spoken cue windows with padding', () => {
    const events: TimelineEvent[] = [
      { id: 'c1', atSec: 10, endSec: 13, kind: 'guide', text: 'Hold steady', poseIdx: 0, segIdx: 0 },
      { id: 'ch', atSec: 20, endSec: 20, kind: 'chime', chime: 'change', poseIdx: 0, segIdx: 0 },
    ];
    expect(isCueWindowAt(events, 9.9)).toBe(true);
    expect(isCueWindowAt(events, 11.5)).toBe(true);
    expect(isCueWindowAt(events, 13.1)).toBe(true);
    expect(isCueWindowAt(events, 14.0)).toBe(false);
    expect(isCueWindowAt(events, 20.0)).toBe(false);
  });
});

describe('physical entropy engine', () => {
  it('mixes entropy words and returns normalized [0, 1) samples', () => {
    const pool = new Uint32Array([1, 2, 3, 4]);
    const before = readNormalizedEntropy(pool, () => 0x12345678);
    mixEntropyPool(pool, -58.42);
    mixEntropyPool(pool, 1420.5);
    const after = readNormalizedEntropy(pool, () => 0x12345678);
    expect(before).toBeGreaterThanOrEqual(0);
    expect(before).toBeLessThan(1);
    expect(after).toBeGreaterThanOrEqual(0);
    expect(after).toBeLessThan(1);
    expect(after).not.toBe(before);
  });

  it('tracks active physical sources and outputs bounded smooth FlameForces', () => {
    let tick = 1000;
    const src = createPhysicalEntropySource(() => {
      tick = (tick * 1664525 + 1013904223) >>> 0;
      return tick;
    });
    src.pushAudioEntropy(-45, 1320);
    src.pushTimingEntropy(Date.now(), 82);

    const sources = src.getActiveSources();
    expect(sources).toContain('crypto');
    expect(sources).toContain('mic');
    expect(sources).toContain('hr-timing');

    for (let i = 0; i < 30; i++) {
      const f = src.step(0.016, i % 2 === 0 ? 0.4 : 0);
      expect(f.draftX).toBeGreaterThanOrEqual(-1);
      expect(f.draftX).toBeLessThanOrEqual(1);
      expect(f.tipCurl).toBeGreaterThanOrEqual(-1);
      expect(f.tipCurl).toBeLessThanOrEqual(1);
      expect(f.flicker).toBeGreaterThanOrEqual(0);
      expect(f.flicker).toBeLessThanOrEqual(1);
      expect(f.shimmer).toBeGreaterThanOrEqual(0);
      expect(f.shimmer).toBeLessThanOrEqual(1);
    }
  });
});
