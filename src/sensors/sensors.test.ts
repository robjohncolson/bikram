import { describe, expect, it, vi } from 'vitest';
import {
  breathTimbreSimilarity,
  buildPersonalBreathProfile,
  buildProfileFromLabeledSamples,
  classifyWithProfile,
  classifyWithProfileConfidence,
  computeBandSpectralFeatures,
  computeImpulseCrest,
  computePitchHarmonicity,
  createBreathDetector,
  createHeartRateClient,
  createPhysicalEntropySource,
  isCueWindowAt,
  isLikelyBluetoothMic,
  mapYamnetCategoriesToVerdict,
  micProfileKey,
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

    // A 0.16s acoustic dip stays inside the 0.28s hangover; silence past it closes the phase
    expect(d.push(8.10, -80).triggered).toBeNull();
    const dip = d.push(8.16, -80);
    expect(dip.liveState).toBe('inhaling');
    expect(dip.triggered).toBeNull();
    const done = d.push(8.40, -80);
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
    const inEv = d.push(5.5, -80);
    expect(inEv.triggered?.phase).toBe('inhale');
    expect(inEv.breathCount).toBe(0);

    // Warm exhale (6.0 -> 8.0)
    const warm = { centroidHz: 750, highLowRatioDb: -4 };
    d.push(6.0, -60, warm);
    d.push(8.0, -60, warm);
    const exEv = d.push(8.55, -80);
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
    expect(d.push(6.05, -80).triggered?.phase).toBe('inhale');

    // Real diagnostic log Event #2: quieter & brighter (22 dB, 1698 Hz, +4.9)
    d.push(7.5, -58, { centroidHz: 1698, highLowRatioDb: 4.9 });
    d.push(9.6, -58, { centroidHz: 1698, highLowRatioDb: 4.9 });
    const ev2 = d.push(10.15, -80);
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
    expect(d.push(6.05, -80).triggered?.phase).toBe('exhale');

    // Quieter nasal inhale with similar pitch (-2.4 dB Hi/Lo, 17.6 dB SNR)
    d.push(7.0, -62.4, { centroidHz: 1086, highLowRatioDb: -2.4 });
    d.push(9.5, -62.4, { centroidHz: 1086, highLowRatioDb: -2.4 });
    const ev2 = d.push(10.05, -80);
    expect(ev2.triggered?.phase).toBe('inhale');
    expect(ev2.inhaleCount).toBe(1);
    expect(ev2.exhaleCount).toBe(1);
  });

  it('supports manual flipPolarity for swapping alternation', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 2 });
    calibrate(d);

    d.push(3.0, -60, { centroidHz: 1800, highLowRatioDb: 3 });
    d.push(4.5, -60, { centroidHz: 1800, highLowRatioDb: 3 });
    expect(d.push(5.05, -80).triggered?.phase).toBe('inhale');

    d.flipPolarity(); // pretends last phase was exhale, so next is inhale
    d.push(5.5, -60);
    d.push(7.0, -60);
    expect(d.push(7.55, -80).triggered?.phase).toBe('inhale');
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
    expect(d.push(6.35, -80).triggered?.phase).toBe('exhale');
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
    const ev = d.push(3.55, -24);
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
    const done = d.push(3.75, -60);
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
    expect(d.push(4.55, -80).triggered?.phase).toBe('exhale');

    // Breath #2: inhale
    d.push(5.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    d.push(7.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    expect(d.push(7.55, -80).triggered?.phase).toBe('inhale');

    // Missed soft exhale -> next heard breath is unmistakably another inhale!
    d.push(8.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    d.push(10.0, -66, { centroidHz: 1850, highLowRatioDb: 4.5, flatness: 0.45 });
    expect(d.push(10.55, -80).triggered?.phase).toBe('inhale');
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
    expect(d.push(4.55, -80).triggered?.phase).toBe('inhale');

    // Ambiguous mid-spectrum single-nostril exhale (closer to neither prototype decisively)
    // should alternate cleanly to exhale rather than getting stuck on inhale
    d.push(5.0, -62, { centroidHz: 1480, highLowRatioDb: 1.0, flatness: 0.4 });
    d.push(7.0, -62, { centroidHz: 1480, highLowRatioDb: 1.0, flatness: 0.4 });
    expect(d.push(7.55, -80).triggered?.phase).toBe('exhale');
  });

  it('subtracts steady low-frequency room noise in computeBandSpectralFeatures and rejects pure sine tones', () => {
    const sampleRate = 48000;
    const fftSize = 2048;
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2;

    // Room fan spectrum: loud below 400 Hz, quiet above
    const fanDb = new Float32Array(bins).fill(-90);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 180 && f < 400) fanDb[i] = -40;
    }
    const floor = computeBandSpectralFeatures(fanDb, sampleRate, fftSize).rawBandPower;

    // Bright inhale on top of the same fan (broadband turbulent air tilted toward highs)
    const breathOnFan = new Float32Array(fanDb);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 250 && f < 1200) breathOnFan[i] = -60;
      else if (f >= 1200 && f <= 4500) breathOnFan[i] = -52;
    }
    const cleaned = computeBandSpectralFeatures(breathOnFan, sampleRate, fftSize, floor);
    expect(cleaned.spectral.bandProfileDb).toHaveLength(7);
    expect(cleaned.spectral.highLowRatioDb).toBeGreaterThan(2);
    expect(cleaned.spectral.flatness).toBeGreaterThan(0.06);

    // Pure 440 Hz sine chime produces very low Wiener flatness
    const sineDb = new Float32Array(bins).fill(-100);
    sineDb[Math.round(440 / binHz)] = -20;
    const tonal = computeBandSpectralFeatures(sineDb, sampleRate, fftSize);
    expect(tonal.spectral.flatness).toBeLessThan(0.06);
  });

  it('keeps dead Bluetooth high bands smooth near 0 dB instead of jumping to a subtraction cliff', () => {
    const sampleRate = 48000;
    const fftSize = 2048;
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2;

    const makeSpec = (highDb: number) => {
      const arr = new Float32Array(bins).fill(-85);
      for (let i = 0; i < bins; i++) {
        const f = i * binHz;
        if (f >= 4000 && f <= 6500) arr[i] = highDb;
      }
      return arr;
    };

    const floor = computeBandSpectralFeatures(makeSpec(-85), sampleRate, fftSize).rawBandPower;
    const below = computeBandSpectralFeatures(makeSpec(-85.7), sampleRate, fftSize, floor);
    const above = computeBandSpectralFeatures(makeSpec(-84.8), sampleRate, fftSize, floor);
    expect(Math.abs(above.spectral.bandProfileDb![6] - below.spectral.bandProfileDb![6])).toBeLessThan(0.5);
  });

  it('uses gain-invariant 7-band Fisher classification to catch intentional double-inhales', () => {
    const inhaleBands = [-2, -4, -3, -1, 2, 4, 2];
    const exhaleBands = [4, 3, 4, 1, -2, -3, -3];
    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', bandProfileDb: inhaleBands, centroidHz: 2200, highLowRatioDb: 4, snrDb: 16, durationSec: 3 },
      { phase: 'exhale', bandProfileDb: exhaleBands, centroidHz: 900, highLowRatioDb: -3, snrDb: 22, durationSec: 3 },
    ])!;
    expect(profile.bandSeparationDb).toBeGreaterThan(10);
    expect(profile.source).toBe('manual');

    // Orthogonal nostril-width shift stays solidly classified
    const shiftedInhale = [-2, -4, -3, 1, 2, 4, 0];
    const res = classifyWithProfileConfidence(
      { bandProfileDb: shiftedInhale, snrDb: 12 },
      profile,
    );
    expect(res.phase).toBe('inhale');
    expect(res.strongMatch).toBe(true);

    // In continuous detector, a real double-inhale is caught as 'inhale' rather than blindly alternating
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile });
    d.push(0, -80);
    d.push(1, -80);

    d.push(2.0, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    d.push(4.0, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    expect(d.push(4.55, -80).triggered?.phase).toBe('inhale');

    // Second inhale (no exhale!) has unmistakable inhale timbre -> caught as 'inhale'
    d.push(5.0, -64, { bandProfileDb: shiftedInhale, flatness: 0.4 });
    d.push(7.0, -64, { bandProfileDb: shiftedInhale, flatness: 0.4 });
    expect(d.push(7.55, -80).triggered?.phase).toBe('inhale');
  });

  it('clears prior flipPolarity override when setProfile installs a fresh calibrated profile', () => {
    const inhaleBands = [-2, -4, -3, -1, 2, 4, 2];
    const exhaleBands = [4, 3, 4, 1, -2, -3, -3];
    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', bandProfileDb: inhaleBands, centroidHz: 2200, highLowRatioDb: 4, snrDb: 16, durationSec: 3 },
      { phase: 'exhale', bandProfileDb: exhaleBands, centroidHz: 900, highLowRatioDb: -3, snrDb: 22, durationSec: 3 },
    ])!;
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -80);
    d.push(1, -80);
    d.flipPolarity();

    // Installing a new profile clears userFlipped so live Fisher classification works immediately
    d.setProfile(profile);
    d.push(2.0, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    d.push(3.0, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    d.push(3.5, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    expect(d.push(4.05, -80).triggered?.phase).toBe('inhale');
    d.push(4.2, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    d.push(5.5, -64, { bandProfileDb: inhaleBands, flatness: 0.4 });
    expect(d.push(6.05, -80).triggered?.phase).toBe('inhale');
  });

  it('splits continuous breathing at energy valleys (>= 0.22s dip then swell)', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -80);
    d.push(1, -80);

    // Breath 1: strong inhale (2.0 -> 3.6)
    const bright = { centroidHz: 2100, highLowRatioDb: 4, flatness: 0.4 };
    const warm = { centroidHz: 800, highLowRatioDb: -4, flatness: 0.4 };
    d.push(2.0, -56, bright);
    d.push(3.0, -56, bright);
    d.push(3.6, -56, bright);

    // Smooth turnaround dip staying above exitDb (-78.2) for 0.26s
    d.push(3.8, -74, bright);
    d.push(4.06, -74, warm);

    // Swell back up >= 5 dB above trough without hitting silence -> splits cleanly!
    const split = d.push(4.12, -58, warm);
    expect(split.triggered?.phase).toBe('inhale');
    expect(split.liveState).toBe('exhaling');

    d.push(5.5, -58, warm);
    const done = d.push(6.05, -80);
    expect(done.triggered?.phase).toBe('exhale');
    expect(done.breathCount).toBe(1);
  });

  it('replays Powerbeats Pro gated silence without false 8 dB blips or snrHint-flipped soft exhales', () => {
    const profile = {
      inhaleCentroidHz: 3700,
      exhaleCentroidHz: 1971,
      inhaleHighLowDb: 13.6,
      exhaleHighLowDb: 7.9,
      inhaleBands: [-5.8, -5.4, -2.6, 3.5, 1.8, 4.5, 4.1],
      exhaleBands: [-4.2, -0.6, 2.1, 5.1, 7.4, -3.4, -6.2],
      bandSeparationDb: 15.8,
      source: 'manual' as const,
      inhaleSnrDb: 19,
      exhaleSnrDb: 29.9,
      inhaleDurationSec: 3.1,
      exhaleDurationSec: 2.9,
      calibratedAt: 1798600707132,
    };

    // Soft exhale (snrDb = 11.6, well below midSnr = 24.45) must still classify as exhale
    const softExhale = classifyWithProfileConfidence(
      {
        bandProfileDb: [-4.0, -1.0, 2.5, 4.8, 6.2, -3.0, -5.5],
        snrDb: 11.6,
      },
      profile,
    );
    expect(softExhale.phase).toBe('exhale');
    expect(softExhale.strongMatch).toBe(true);
    expect(softExhale.score).toBeLessThan(0);

    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile });
    d.push(0, -99.9);
    d.push(1, -99.9);

    // 8.3 dB gate-chatter blip is ignored because real breaths are 19–30 dB SNR
    expect(
      d.push(2.0, -91.6, { centroidHz: 2544, highLowRatioDb: 7.3, flatness: 0.4 }).liveState,
    ).toBe('quiet');
    expect(
      d.push(2.7, -91.6, { centroidHz: 2544, highLowRatioDb: 7.3, flatness: 0.4 }).liveState,
    ).toBe('quiet');
    expect(d.push(3.1, -99.9).triggered).toBeNull();

    // Real inhale (20.4 dB) -> real exhale (24 dB)
    d.push(4.0, -79.5, { bandProfileDb: profile.inhaleBands, flatness: 0.4 });
    d.push(6.0, -79.5, { bandProfileDb: profile.inhaleBands, flatness: 0.4 });
    d.push(7.5, -79.5, { bandProfileDb: profile.inhaleBands, flatness: 0.4 });
    expect(d.push(8.05, -99.9).triggered?.phase).toBe('inhale');

    d.push(8.5, -75.9, { bandProfileDb: profile.exhaleBands, flatness: 0.4 });
    d.push(10.5, -75.9, { bandProfileDb: profile.exhaleBands, flatness: 0.4 });
    d.push(11.4, -75.9, { bandProfileDb: profile.exhaleBands, flatness: 0.4 });
    const ex = d.push(11.95, -99.9);
    expect(ex.triggered?.phase).toBe('exhale');
    expect(ex.triggered?.classifierScore).toBeLessThan(0);
    expect(ex.breathCount).toBe(1);
  });

  it('catches soft exhales under loud manual profiles while rejecting Powerbeats 8.3 dB gate chatter', () => {
    const loudProfile = buildPersonalBreathProfile([
      { phase: 'inhale', centroidHz: 2400, highLowRatioDb: 5, snrDb: 26, durationSec: 3.0 },
      { phase: 'exhale', centroidHz: 1100, highLowRatioDb: -2, snrDb: 30, durationSec: 3.0 },
    ])!;

    // Powerbeats gated silence (-99.9 dB floor): 8.3 dB chatter stays quiet, 10 dB soft exhale triggers
    const gated = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile: loudProfile });
    gated.push(0, -99.9);
    gated.push(1, -99.9);
    expect(gated.push(2.0, -91.6, { centroidHz: 1800, flatness: 0.4 }).liveState).toBe('quiet');
    expect(gated.push(3.0, -89.9, { centroidHz: 1100, highLowRatioDb: -2, flatness: 0.4 }).liveState).not.toBe('quiet');

    // Normal mic (-65 dB floor): 8 dB soft exhale triggers cleanly
    const normal = createBreathDetector({ mode: 'standard', calibrationSec: 1, profile: loudProfile });
    normal.push(0, -65);
    normal.push(1, -65);
    expect(normal.push(2.0, -57, { centroidHz: 1100, highLowRatioDb: -2, flatness: 0.4 }).liveState).not.toBe('quiet');
  });

  it('adds 60-180 Hz exhale air-jet excess above room floor to bandLevelDb without triggering on steady hum', () => {
    const sampleRate = 48000;
    const fftSize = 2048;
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2;

    const humDb = new Float32Array(bins).fill(-85);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 60 && f < 180) humDb[i] = -55;
    }
    const floor = computeBandSpectralFeatures(humDb, sampleRate, fftSize).rawBandPower;
    const steady = computeBandSpectralFeatures(humDb, sampleRate, fftSize, floor);

    const jetDb = new Float32Array(humDb);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 60 && f < 180) jetDb[i] = -40;
    }
    const withJet = computeBandSpectralFeatures(jetDb, sampleRate, fftSize, floor);
    expect(withJet.bandLevelDb!).toBeGreaterThan(steady.bandLevelDb! + 6);
  });

  it('suppresses steady 60-400 Hz vibration-plate hum while preserving breath turbulence above it', () => {
    const sampleRate = 48000;
    const fftSize = 2048;
    const binHz = sampleRate / fftSize;
    const bins = fftSize / 2;

    const plateDb = new Float32Array(bins).fill(-82);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 60 && f < 400) plateDb[i] = -38;
    }
    const floor = computeBandSpectralFeatures(plateDb, sampleRate, fftSize).rawBandPower;
    const plateOnly = computeBandSpectralFeatures(plateDb, sampleRate, fftSize, floor);

    // Slight plate surge (+2 dB in 180-400 Hz) shouldn't spike heavily; broadband breath (500-4500 Hz) does
    const breathOnPlate = new Float32Array(plateDb);
    for (let i = 0; i < bins; i++) {
      const f = i * binHz;
      if (f >= 500 && f <= 4500) breathOnPlate[i] = -46;
    }
    const withBreath = computeBandSpectralFeatures(breathOnPlate, sampleRate, fftSize, floor);
    expect(withBreath.bandLevelDb!).toBeGreaterThan(plateOnly.bandLevelDb! + 6);
  });

  it('absorbs sustained background hum (>9.5s) back into floorDb without firing a false breath', () => {
    const d = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d.push(0, -65);
    d.push(1, -65);

    // Machine turns on steadily at -57 dB (+8 dB above old floor)
    let last = d.push(2.0, -57, { centroidHz: 350, flatness: 0.35 });
    for (let t = 2.5; t <= 12.0; t += 0.5) {
      last = d.push(t, -57, { centroidHz: 350, flatness: 0.35 });
    }
    expect(last.liveState).toBe('quiet');
    expect(last.inhaleCount).toBe(0);
    expect(last.exhaleCount).toBe(0);
    expect(last.floorDb).toBeGreaterThanOrEqual(-58);

    // Sub-enter ambient rumble slowly adapts floor upward too
    const d2 = createBreathDetector({ mode: 'standard', calibrationSec: 1 });
    d2.push(0, -65);
    d2.push(1, -65);
    let r = d2.push(2, -61.5, { centroidHz: 300, flatness: 0.4 });
    for (let t = 2.2; t <= 12; t += 0.2) {
      r = d2.push(t, -61.5, { centroidHz: 300, flatness: 0.4 });
    }
    expect(r.floorDb).toBeGreaterThan(-64.5);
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
      recoveryRateBpmPerMin: 88,
      sampleCount: 5,
      hasRrIntervals: false,
      contactQuality: 'good',
    });
  });

  it('computes settling delta, HRV RMSSD early/late shift, and RSA coherence', () => {
    const nadiSegs: SegmentSnapshot[] = [
      { index: 0, label: 'Nadi Shodhana · 4 rounds', kind: 'set', startSec: 0, endSec: 48, recommendedBreaths: 8, breathSec: 12, isPulse: false },
    ];
    const samples = Array.from({ length: 48 }, (_, t) => {
      // Gentle settling from 76 -> 68 bpm + 8 bpm peak-to-trough RSA wave locked to 12s breath period
      const drift = 76 - (8 * t) / 47;
      const rsa = 4 * Math.sin((2 * Math.PI * t) / 12);
      const rrMs = t < 24 ? [800, 810] : [860, 910];
      return { tSec: t, bpm: drift + rsa, rrMs };
    });
    const hr = summarizeHeartRate(samples, nadiSegs)!;
    expect(hr.settlingDeltaBpm).toBeGreaterThanOrEqual(4);
    expect(hr.rmssdMs).toBeGreaterThan(0);
    expect(hr.rmssdEarlyMs).toBeLessThan(hr.rmssdLateMs!);
    expect(hr.rsaAmplitudeBpm).toBe(8.0);
    expect(hr.coherence).toBe(1);

    const variableHr = summarizeHeartRate(samples, [{ ...nadiSegs[0], variablePace: true }])!;
    expect(variableHr.rsaAmplitudeBpm).toBeUndefined();
    expect(variableHr.coherence).toBeUndefined();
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
      breathsPerMin: 6,
    });

    const pulses: BreathEvent[] = [
      { tSec: 1, segmentIndex: 0, kind: 'pulse', phase: 'pulse', confidence: 'noisy' },
      { tSec: 2, segmentIndex: 0, kind: 'pulse', phase: 'pulse', confidence: 'noisy' },
    ];
    const pulseSegs: SegmentSnapshot[] = [
      { index: 0, label: 'Kapalbhati', kind: 'set', startSec: 0, endSec: 20, recommendedBreaths: 6, breathSec: 1, isPulse: true },
    ];
    expect(summarizeBreaths(pulses, pulseSegs, { micSource: 'built-in', cueGated: true })).toEqual({
      heardCount: 2,
      recommendedCount: 6,
      confidence: 'noisy',
      micSource: 'built-in',
      cueGated: true,
    });
  });

  it('detects unconscious breath pauses on 26 & 2 postures, ignores Nadi Kumbhaka holds, and reports nostril balance', () => {
    const poseSegs: SegmentSnapshot[] = [
      { index: 0, label: 'First set', kind: 'set', startSec: 0, endSec: 40, recommendedBreaths: 4, breathSec: 10, isPulse: false },
    ];
    const gapped = summarizeBreaths(
      [
        { tSec: 2, segmentIndex: 0, kind: 'cycle', phase: 'inhale', durationSec: 3, confidence: 'clear' },
        { tSec: 19, segmentIndex: 0, kind: 'cycle', phase: 'exhale', durationSec: 3, confidence: 'clear' },
        { tSec: 36, segmentIndex: 0, kind: 'cycle', phase: 'inhale', durationSec: 3, confidence: 'clear' },
      ],
      poseSegs,
      { micSource: 'earbud', cueGated: false },
    );
    expect(gapped.holdGapCount).toBe(2);
    expect(gapped.longestGapSec).toBe(14);

    const nadiSegs: SegmentSnapshot[] = [
      { index: 0, label: 'Nadi Shodhana · 2 rounds', kind: 'set', startSec: 0, endSec: 40, recommendedBreaths: 4, breathSec: 10, isPulse: false },
    ];
    const nadiBal = summarizeBreaths(
      [
        { tSec: 2, segmentIndex: 0, kind: 'cycle', phase: 'inhale', durationSec: 3, confidence: 'clear' },
        { tSec: 22, segmentIndex: 0, kind: 'cycle', phase: 'exhale', durationSec: 3, confidence: 'clear' },
      ],
      nadiSegs,
      {
        micSource: 'earbud',
        cueGated: false,
        nostrilStats: { leftSnrSum: 110, leftCount: 5, rightSnrSum: 90, rightCount: 5 },
      },
    );
    expect(nadiBal.holdGapCount).toBeUndefined();
    expect(nadiBal.leftNostrilSnrDb).toBe(22);
    expect(nadiBal.rightNostrilSnrDb).toBe(18);
    expect(nadiBal.nostrilBalance).toBe('left-open');

    expect(
      summarizeBreaths([], nadiSegs, {
        micSource: 'earbud',
        cueGated: false,
        nostrilStats: { leftSnrSum: 95, leftCount: 5, rightSnrSum: 100, rightCount: 5 },
      }).nostrilBalance,
    ).toBe('balanced');

    expect(
      summarizeBreaths([], nadiSegs, {
        micSource: 'earbud',
        cueGated: false,
        nostrilStats: { leftSnrSum: 70, leftCount: 5, rightSnrSum: 105, rightCount: 5 },
      }).nostrilBalance,
    ).toBe('right-open');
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

describe('per-mic profile keys and BLE reconnectLast', () => {
  it('normalizes device IDs and labels cleanly into stable profile keys', () => {
    expect(micProfileKey('abc-123', 'Powerbeats Pro')).toBe('id:abc-123');
    expect(micProfileKey('default', 'Built-in Mic')).toBe('label:built-in mic');
    expect(micProfileKey('communications', 'Default')).toBe('default');
    expect(micProfileKey('', '')).toBe('default');
  });

  it('reconnects silently to a previously paired BLE HR device when getDevices exposes it', async () => {
    const startNotifications = vi.fn(async () => char);
    const char = Object.assign(new EventTarget(), {
      value: null as DataView | null,
      startNotifications,
      stopNotifications: vi.fn(async () => char),
    });
    const fakeDevice = Object.assign(new EventTarget(), {
      id: 'polar-h10',
      name: 'Polar H10',
      gatt: {
        connected: true,
        connect: vi.fn(async () => ({
          connected: true,
          disconnect: vi.fn(),
          getPrimaryService: vi.fn(async () => ({
            getCharacteristic: vi.fn(async () => char),
          })),
        })),
        disconnect: vi.fn(),
      },
    });
    const origNav = globalThis.navigator;
    vi.stubGlobal('navigator', {
      bluetooth: {
        requestDevice: vi.fn(),
        getDevices: vi.fn(async () => [fakeDevice]),
      },
    });
    try {
      const client = createHeartRateClient();
      const connected = await client.reconnectLast('polar-h10');
      expect(connected).toEqual({ deviceId: 'polar-h10', deviceName: 'Polar H10' });
      expect(startNotifications).toHaveBeenCalledTimes(1);
      client.disconnect();
    } finally {
      vi.stubGlobal('navigator', origNav);
    }
  });
});

describe('noisy-room DSP filters and YAMNet verdict mapping', () => {
  it('separates voiced pitch harmonicity from broadband breath turbulence', () => {
    const sr = 16000;
    const sine = new Float32Array(512);
    for (let i = 0; i < sine.length; i++) {
      sine[i] = Math.sin((2 * Math.PI * 200 * i) / sr);
    }
    expect(computePitchHarmonicity(sine, sr)).toBeGreaterThan(0.7);

    let seed = 1234567;
    const noise = new Float32Array(512);
    for (let i = 0; i < noise.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise[i] = (seed / 0xffffffff) * 2 - 1;
    }
    expect(computePitchHarmonicity(noise, sr)).toBeLessThan(0.35);
  });

  it('flags impulsive cup clinks via crest factor and scores 7-band timbre similarity', () => {
    const smooth = new Float32Array(256);
    for (let i = 0; i < smooth.length; i++) {
      smooth[i] = i % 2 === 0 ? 0.5 : -0.5;
    }
    expect(computeImpulseCrest(smooth)).toBeLessThan(5);

    const clink = new Float32Array(256);
    clink[100] = 1.0;
    expect(computeImpulseCrest(clink)).toBeGreaterThan(8);

    const profile = buildPersonalBreathProfile([
      { phase: 'inhale', bandProfileDb: [-2, 0, 2, 4, 3, -1, -6], snrDb: 16, durationSec: 3.5 },
      { phase: 'exhale', bandProfileDb: [4, 3, 1, 0, -2, -3, -3], snrDb: 18, durationSec: 3.8 },
    ])!;
    expect(breathTimbreSimilarity([-2, 0, 2, 4, 3, -1, -6], profile)).toBeGreaterThan(0.95);
    expect(breathTimbreSimilarity([6, -5, -4, -3, 1, 2, 3], profile)!).toBeLessThan(0.2);
  });

  it('rejects voiced, impulsive, and neural non-breath frames in createBreathDetector', () => {
    const det = createBreathDetector({ calibrationSec: 0.5 });
    det.push(0, -50);
    det.push(0.6, -50);

    // Voiced speech frame above enterDb is rejected
    const voiced = det.push(1.0, -30, { flatness: 0.35, harmonicity: 0.78 });
    expect(voiced.liveState).toBe('quiet');
    expect(voiced.nonBreathRejected).toBe(true);

    // Impulsive clink frame above enterDb is rejected
    const impulse = det.push(1.2, -25, { flatness: 0.35, crestFactor: 9.5 });
    expect(impulse.liveState).toBe('quiet');
    expect(impulse.nonBreathRejected).toBe(true);

    // Neural non-breath verdict rejects café sound
    const neural = det.push(1.4, -28, {
      flatness: 0.35,
      neuralVerdict: {
        label: 'non-breath',
        breathScore: 0.05,
        nonBreathScore: 0.82,
        topLabel: 'Speech',
        confidence: 0.82,
        atMs: 1400,
      },
    });
    expect(neural.liveState).toBe('quiet');
    expect(neural.nonBreathRejected).toBe(true);
    expect(det.getEvents().length).toBe(0);
  });

  it('maps YAMNet categories into breath, non-breath, and uncertain verdicts', () => {
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Speech', score: 0.72 }, { categoryName: 'Breathing', score: 0.05 }], 100).label,
    ).toBe('non-breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Music', score: 0.61 }], 100).label,
    ).toBe('non-breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Dishes, pots, and pans', score: 0.54 }], 100).label,
    ).toBe('non-breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Breathing', score: 0.48 }, { categoryName: 'Sigh', score: 0.3 }], 100).label,
    ).toBe('breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Silence', score: 0.2 }, { categoryName: 'Speech', score: 0.12 }], 100).label,
    ).toBe('uncertain');
  });

  it('rejects highway car, wind, and HVAC noise while combining split road-noise probabilities and adapting floor upward', () => {
    // Wind noise (microphone) must NOT classify as breath
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Wind noise (microphone)', score: 0.55 }], 200).label,
    ).toBe('non-breath');

    // Split highway probability mass combines cleanly above 0.35 threshold
    const splitHighway = mapYamnetCategoriesToVerdict(
      [
        { categoryName: 'Vehicle', score: 0.28 },
        { categoryName: 'Car', score: 0.22 },
        { categoryName: 'Engine', score: 0.16 },
        { categoryName: 'Road', score: 0.14 },
      ],
      220,
    );
    expect(splitHighway.label).toBe('non-breath');
    expect(splitHighway.confidence).toBeGreaterThanOrEqual(0.35);

    // Cabin HVAC / fan noise rejects cleanly; genuine breathing stays breath
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Air conditioning', score: 0.45 }], 240).label,
    ).toBe('non-breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Mechanical fan', score: 0.42 }], 260).label,
    ).toBe('non-breath');
    expect(
      mapYamnetCategoriesToVerdict([{ categoryName: 'Breathing', score: 0.48 }], 280).label,
    ).toBe('breath');

    // Low-frequency highway road rumble rejected in noisy cabin even without neural verdict
    const det = createBreathDetector({ mode: 'standard', calibrationSec: 0.5 });
    det.push(0, -30);
    det.push(0.3, -30);
    det.push(0.6, -30);
    const rumble = det.push(0.9, -20, {
      centroidHz: 320,
      highLowRatioDb: -11,
      flatness: 0.35,
      harmonicity: 0.2,
      crestFactor: 3.1,
    });
    expect(rumble.liveState).toBe('quiet');
    expect(rumble.nonBreathRejected).toBe(true);

    // Floor adapts upward during sustained rising highway noise rejected by neural net
    // so a single subsequent 'uncertain' frame at the same cabin loudness stays quiet
    const beforeFloor = rumble.floorDb;
    let t = 1.0;
    let lastFloor = beforeFloor;
    for (let i = 0; i < 60; i++) {
      const f = det.push(t, -20, {
        flatness: 0.35,
        harmonicity: 0.2,
        crestFactor: 3.1,
        neuralVerdict: {
          label: 'non-breath',
          breathScore: 0.04,
          nonBreathScore: 0.58,
          topLabel: 'Vehicle',
          confidence: 0.58,
          atMs: t * 1000,
        },
      });
      lastFloor = f.floorDb;
      t += 0.05;
    }
    expect(lastFloor).toBeGreaterThan(beforeFloor + 5);
    const uncertainFrame = det.push(t, -20, {
      flatness: 0.35,
      harmonicity: 0.2,
      crestFactor: 3.1,
      neuralVerdict: {
        label: 'uncertain',
        breathScore: 0.12,
        nonBreathScore: 0.22,
        topLabel: 'Noise',
        confidence: 0.22,
        atMs: t * 1000,
      },
    });
    expect(uncertainFrame.liveState).toBe('quiet');
  });
});
