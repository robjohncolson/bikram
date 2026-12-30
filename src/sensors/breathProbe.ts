export type BreathProbeMode = 'standard' | 'pulse';
export type BreathProbeConfidence = 'clear' | 'faint' | 'noisy';
export type BreathPhaseKind = 'inhale' | 'exhale' | 'pulse';
export type BreathLiveState = 'calibrating' | 'quiet' | 'inhaling' | 'exhaling' | 'pulse';

export interface BreathSpectralFeatures {
  centroidHz?: number;
  highLowRatioDb?: number;
}

export interface CalibrationSample {
  phase: 'inhale' | 'exhale';
  centroidHz?: number;
  highLowRatioDb?: number;
  snrDb: number;
  durationSec: number;
}

export interface PersonalBreathProfile {
  inhaleCentroidHz: number;
  exhaleCentroidHz: number;
  inhaleHighLowDb: number;
  exhaleHighLowDb: number;
  inhaleSnrDb: number;
  exhaleSnrDb: number;
  inhaleDurationSec: number;
  exhaleDurationSec: number;
  calibratedAt: number;
}

export interface BreathProbeEvent {
  tSec: number;
  endSec: number;
  durationSec: number;
  phase: BreathPhaseKind;
  snrDb: number;
  centroidHz?: number;
  highLowRatioDb?: number;
  confidence: BreathProbeConfidence;
}

export interface BreathDetectorFrame {
  levelDb: number;
  floorDb: number;
  snrDb: number;
  centroidHz?: number;
  highLowRatioDb?: number;
  calibrating: boolean;
  liveState: BreathLiveState;
  confidence: BreathProbeConfidence;
  breathCount: number;
  inhaleCount: number;
  exhaleCount: number;
  /** Alias for breathCount (full paired cycles in standard mode, total bursts in pulse mode). */
  count: number;
  triggered: BreathProbeEvent | null;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  likelyBluetooth: boolean;
}

export interface ActiveTrackInfo {
  label: string;
  sampleRate?: number;
  channelCount?: number;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
}

export interface BreathDetector {
  push(tSec: number, levelDb: number, spectral?: BreathSpectralFeatures): BreathDetectorFrame;
  setMode(mode: BreathProbeMode): void;
  setProfile(profile: PersonalBreathProfile | null): void;
  recalibrate(): void;
  flipPolarity(): void;
  getEvents(): BreathProbeEvent[];
}

export interface MicBreathProbeCallbacks {
  onFrame?: (frame: BreathDetectorFrame) => void;
  onError?: (message: string) => void;
}

export interface MicBreathProbe {
  start(opts: {
    deviceId?: string;
    mode: BreathProbeMode;
    profile?: PersonalBreathProfile | null;
  }): Promise<ActiveTrackInfo>;
  setMode(mode: BreathProbeMode): void;
  setProfile(profile: PersonalBreathProfile | null): void;
  recalibrate(): void;
  flipPolarity(): void;
  stop(): void;
}

const BLUETOOTH_MIC_RE = /bluetooth|hands-free|headset|beats|powerbeats|airpods|hfp|sco|earbud/i;

export function isLikelyBluetoothMic(label: string): boolean {
  return BLUETOOTH_MIC_RE.test(label);
}

const ENTER_DB = 5.5;
const EXIT_DB = 2.2;
const HANGOVER_SEC = 0.28;
const MIN_PHASE_DURATION_SEC = 0.35;
const MAX_PAIR_GAP_SEC = 6.0;
const PULSE_REFRACTORY_SEC = 0.42;
const DEFAULT_CENTROID_SPLIT_HZ = 1350;
const CONTRAST_OVERRIDE_SCORE = 2.2;

function confidenceFor(snrDb: number, floorDb: number): BreathProbeConfidence {
  if (floorDb >= -28) return 'noisy';
  if (snrDb >= 10 && floorDb < -35) return 'clear';
  return 'faint';
}

function median(values: number[]): number {
  if (values.length === 0) return -60;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

interface ActivePhaseAccumulator {
  startSec: number;
  lastAboveExitSec: number;
  peakSnrDb: number;
  centroidWeightedSum: number;
  centroidWeight: number;
  highLowWeightedSum: number;
  highLowWeight: number;
}

function avg(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Build a personal inhale/exhale acoustic fingerprint from guided calibration samples. */
export function buildPersonalBreathProfile(
  samples: readonly CalibrationSample[],
  now: number = Date.now(),
): PersonalBreathProfile | null {
  const ins = samples.filter((s) => s.phase === 'inhale');
  const outs = samples.filter((s) => s.phase === 'exhale');
  if (ins.length === 0 || outs.length === 0) return null;

  const numOf = (list: readonly CalibrationSample[], fn: (s: CalibrationSample) => number | undefined) =>
    list.map(fn).filter((v): v is number => v !== undefined && Number.isFinite(v));

  return {
    inhaleCentroidHz: Math.round(avg(numOf(ins, (s) => s.centroidHz), 1650)),
    exhaleCentroidHz: Math.round(avg(numOf(outs, (s) => s.centroidHz), 1100)),
    inhaleHighLowDb: Math.round(avg(numOf(ins, (s) => s.highLowRatioDb), 2.5) * 10) / 10,
    exhaleHighLowDb: Math.round(avg(numOf(outs, (s) => s.highLowRatioDb), -1.0) * 10) / 10,
    inhaleSnrDb: Math.round(avg(numOf(ins, (s) => s.snrDb), 18) * 10) / 10,
    exhaleSnrDb: Math.round(avg(numOf(outs, (s) => s.snrDb), 24) * 10) / 10,
    inhaleDurationSec: Math.round(avg(numOf(ins, (s) => s.durationSec), 3.0) * 10) / 10,
    exhaleDurationSec: Math.round(avg(numOf(outs, (s) => s.durationSec), 3.0) * 10) / 10,
    calibratedAt: now,
  };
}

/** Build a profile from passively collected labeled samples (e.g., Nadi Shodhana), requiring ≥2 inhale & ≥2 exhale. */
export function buildProfileFromLabeledSamples(
  samples: readonly CalibrationSample[],
  now: number = Date.now(),
): PersonalBreathProfile | null {
  const qualifying = samples.filter((s) => s.durationSec >= 0.35 && s.snrDb >= 5.5);
  const ins = qualifying.filter((s) => s.phase === 'inhale');
  const outs = qualifying.filter((s) => s.phase === 'exhale');
  if (ins.length < 2 || outs.length < 2) return null;
  return buildPersonalBreathProfile(qualifying, now);
}

/** Classify a breath phase against the user's calibrated inhale vs. exhale prototypes. */
export function classifyWithProfile(
  features: { centroidHz?: number; highLowRatioDb?: number; snrDb: number },
  profile: PersonalBreathProfile,
): 'inhale' | 'exhale' {
  const c = features.centroidHz ?? (profile.inhaleCentroidHz + profile.exhaleCentroidHz) / 2;
  const h = features.highLowRatioDb ?? (profile.inhaleHighLowDb + profile.exhaleHighLowDb) / 2;
  const s = features.snrDb;

  const dIn = Math.hypot(
    (h - profile.inhaleHighLowDb) / 2.5,
    (c - profile.inhaleCentroidHz) / 400,
    (s - profile.inhaleSnrDb) / 6,
  );
  const dOut = Math.hypot(
    (h - profile.exhaleHighLowDb) / 2.5,
    (c - profile.exhaleCentroidHz) / 400,
    (s - profile.exhaleSnrDb) / 6,
  );
  return dIn <= dOut ? 'inhale' : 'exhale';
}

function classifyByBrightness(
  centroidHz: number | undefined,
  highLowRatioDb: number | undefined,
): 'inhale' | 'exhale' {
  if (highLowRatioDb !== undefined) return highLowRatioDb >= 0 ? 'inhale' : 'exhale';
  if (centroidHz !== undefined) return centroidHz >= DEFAULT_CENTROID_SPLIT_HZ ? 'inhale' : 'exhale';
  return 'inhale';
}

/**
 * Pure breath phase segmenter and Inhale/Exhale classifier driven by
 * wideband breath-band RMS energy (dBFS) and optional spectral features.
 */
export function createBreathDetector(
  opts: { mode?: BreathProbeMode; calibrationSec?: number; profile?: PersonalBreathProfile | null } = {},
): BreathDetector {
  let mode: BreathProbeMode = opts.mode ?? 'standard';
  let profile: PersonalBreathProfile | null = opts.profile ?? null;
  const calibrationSec = opts.calibrationSec ?? 2.5;

  let calStartSec: number | null = null;
  let calSamples: number[] = [];
  let calibrating = true;
  let floorDb = -60;

  // Standard mode state
  let active: ActivePhaseAccumulator | null = null;
  let lastPhase: 'inhale' | 'exhale' | null = null;
  let lastCompletedEndSec: number | null = null;
  let lastCentroidHz: number | undefined;
  let lastHighLowDb: number | undefined;
  let lastSnrDb: number | undefined;
  let firstEventIdx: number | null = null;
  let phaseLockCount = 0;
  let userFlipped = false;
  let openInhale = false;

  // Pulse mode state
  let pulseArmed = true;
  let lastPulseSec = -Infinity;

  // Counts & event history
  let breathCount = 0;
  let inhaleCount = 0;
  let exhaleCount = 0;
  let peakSessionSnrDb = 0;
  let events: BreathProbeEvent[] = [];

  function predictLivePhase(
    tSec: number,
    acc: ActivePhaseAccumulator,
    spectral?: BreathSpectralFeatures,
  ): 'inhaling' | 'exhaling' {
    if (
      lastPhase !== null &&
      lastCompletedEndSec !== null &&
      tSec - lastCompletedEndSec <= MAX_PAIR_GAP_SEC
    ) {
      return lastPhase === 'inhale' ? 'exhaling' : 'inhaling';
    }
    const c =
      acc.centroidWeight > 0 ? acc.centroidWeightedSum / acc.centroidWeight : spectral?.centroidHz;
    const h =
      acc.highLowWeight > 0 ? acc.highLowWeightedSum / acc.highLowWeight : spectral?.highLowRatioDb;
    const guessed = profile
      ? classifyWithProfile({ centroidHz: c, highLowRatioDb: h, snrDb: acc.peakSnrDb }, profile)
      : classifyByBrightness(c, h);
    return guessed === 'inhale' ? 'inhaling' : 'exhaling';
  }

  function accumulate(acc: ActivePhaseAccumulator, snrDb: number, spectral?: BreathSpectralFeatures) {
    const w = Math.max(1, snrDb);
    if (spectral?.centroidHz !== undefined && Number.isFinite(spectral.centroidHz)) {
      acc.centroidWeightedSum += spectral.centroidHz * w;
      acc.centroidWeight += w;
    }
    if (spectral?.highLowRatioDb !== undefined && Number.isFinite(spectral.highLowRatioDb)) {
      acc.highLowWeightedSum += spectral.highLowRatioDb * w;
      acc.highLowWeight += w;
    }
  }

  function finalizePhase(acc: ActivePhaseAccumulator): BreathProbeEvent | null {
    const durationSec = acc.lastAboveExitSec - acc.startSec;
    if (durationSec < MIN_PHASE_DURATION_SEC) return null;

    const meanCentroidHz =
      acc.centroidWeight > 0
        ? Math.round(acc.centroidWeightedSum / acc.centroidWeight)
        : undefined;
    const meanHighLowDb =
      acc.highLowWeight > 0
        ? Math.round((acc.highLowWeightedSum / acc.highLowWeight) * 10) / 10
        : undefined;

    const afterLongGap =
      lastCompletedEndSec === null || acc.startSec - lastCompletedEndSec > MAX_PAIR_GAP_SEC;

    let phase: 'inhale' | 'exhale';
    if (lastPhase === null || afterLongGap) {
      phase = profile
        ? classifyWithProfile(
            { centroidHz: meanCentroidHz, highLowRatioDb: meanHighLowDb, snrDb: acc.peakSnrDb },
            profile,
          )
        : classifyByBrightness(meanCentroidHz, meanHighLowDb);
      phaseLockCount = profile ? 2 : 1;
      firstEventIdx = events.length;
      userFlipped = false;
      openInhale = false;
    } else if (phaseLockCount === 1 && !userFlipped) {
      let brightDelta = 0;
      if (meanHighLowDb !== undefined && lastHighLowDb !== undefined) {
        brightDelta = meanHighLowDb - lastHighLowDb;
      } else if (meanCentroidHz !== undefined && lastCentroidHz !== undefined) {
        brightDelta = (meanCentroidHz - lastCentroidHz) / 300;
      }
      const loudDelta = lastSnrDb !== undefined ? acc.peakSnrDb - lastSnrDb : 0;
      // Positive score => brighter & quieter (inhale); negative => warmer & louder (exhale)
      const score = brightDelta - 0.35 * loudDelta;

      if (Math.abs(score) >= CONTRAST_OVERRIDE_SCORE) {
        phase = score > 0 ? 'inhale' : 'exhale';
        // Retroactively flip Event #1 if contrast proves the opening tag was inverted
        if (phase === lastPhase && firstEventIdx !== null && events[firstEventIdx]) {
          const flippedFirst: 'inhale' | 'exhale' = phase === 'inhale' ? 'exhale' : 'inhale';
          events[firstEventIdx] = { ...events[firstEventIdx], phase: flippedFirst };
          if (flippedFirst === 'inhale') {
            inhaleCount += 1;
            exhaleCount = Math.max(0, exhaleCount - 1);
            openInhale = true;
          } else {
            exhaleCount += 1;
            inhaleCount = Math.max(0, inhaleCount - 1);
            openInhale = false;
          }
        }
      } else {
        phase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
      }
      phaseLockCount = 2;
    } else {
      phase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
      phaseLockCount += 1;
    }

    lastPhase = phase;
    lastCompletedEndSec = acc.lastAboveExitSec;
    lastCentroidHz = meanCentroidHz;
    lastHighLowDb = meanHighLowDb;
    lastSnrDb = acc.peakSnrDb;

    if (phase === 'inhale') {
      inhaleCount += 1;
      openInhale = true;
    } else {
      exhaleCount += 1;
      if (openInhale) {
        breathCount += 1;
        openInhale = false;
      }
    }

    peakSessionSnrDb = Math.max(peakSessionSnrDb, acc.peakSnrDb);
    const ev: BreathProbeEvent = {
      tSec: Math.round(acc.startSec * 100) / 100,
      endSec: Math.round(acc.lastAboveExitSec * 100) / 100,
      durationSec: Math.round(durationSec * 100) / 100,
      phase,
      snrDb: Math.round(acc.peakSnrDb * 10) / 10,
      centroidHz: meanCentroidHz,
      highLowRatioDb: meanHighLowDb,
      confidence: confidenceFor(acc.peakSnrDb, floorDb),
    };
    events.push(ev);
    return ev;
  }

  return {
    push(
      tSec: number,
      rawLevelDb: number,
      spectral?: BreathSpectralFeatures,
    ): BreathDetectorFrame {
      const levelDb = Number.isFinite(rawLevelDb) ? Math.max(-100, Math.min(0, rawLevelDb)) : -100;

      if (calibrating) {
        if (calStartSec === null) calStartSec = tSec;
        calSamples.push(levelDb);
        floorDb = median(calSamples);
        if (tSec - calStartSec >= calibrationSec && calSamples.length >= 2) {
          calibrating = false;
        }
        return {
          levelDb,
          floorDb,
          snrDb: Math.max(0, levelDb - floorDb),
          centroidHz: spectral?.centroidHz,
          highLowRatioDb: spectral?.highLowRatioDb,
          calibrating,
          liveState: 'calibrating',
          confidence: confidenceFor(0, floorDb),
          breathCount,
          inhaleCount,
          exhaleCount,
          count: breathCount,
          triggered: null,
        };
      }

      const snrDb = levelDb - floorDb;
      let triggered: BreathProbeEvent | null = null;
      let liveState: BreathLiveState = 'quiet';

      if (mode === 'pulse') {
        if (!pulseArmed) {
          if (snrDb <= EXIT_DB) pulseArmed = true;
          else liveState = 'pulse';
        } else if (snrDb >= ENTER_DB && tSec - lastPulseSec >= PULSE_REFRACTORY_SEC) {
          pulseArmed = false;
          lastPulseSec = tSec;
          breathCount += 1;
          exhaleCount += 1;
          peakSessionSnrDb = Math.max(peakSessionSnrDb, snrDb);
          liveState = 'pulse';
          const ev: BreathProbeEvent = {
            tSec: Math.round(tSec * 100) / 100,
            endSec: Math.round(tSec * 100) / 100,
            durationSec: 0,
            phase: 'pulse',
            snrDb: Math.round(snrDb * 10) / 10,
            centroidHz:
              spectral?.centroidHz !== undefined ? Math.round(spectral.centroidHz) : undefined,
            highLowRatioDb:
              spectral?.highLowRatioDb !== undefined
                ? Math.round(spectral.highLowRatioDb * 10) / 10
                : undefined,
            confidence: confidenceFor(snrDb, floorDb),
          };
          events.push(ev);
          triggered = ev;
        }
        if (snrDb < EXIT_DB) {
          floorDb += 0.02 * (levelDb - floorDb);
        }
      } else {
        if (active === null) {
          if (snrDb >= ENTER_DB) {
            active = {
              startSec: tSec,
              lastAboveExitSec: tSec,
              peakSnrDb: snrDb,
              centroidWeightedSum: 0,
              centroidWeight: 0,
              highLowWeightedSum: 0,
              highLowWeight: 0,
            };
            accumulate(active, snrDb, spectral);
            liveState = predictLivePhase(tSec, active, spectral);
          } else if (snrDb < EXIT_DB) {
            floorDb += 0.02 * (levelDb - floorDb);
          }
        } else {
          if (snrDb >= EXIT_DB) {
            active.lastAboveExitSec = tSec;
            if (snrDb > active.peakSnrDb) active.peakSnrDb = snrDb;
            accumulate(active, snrDb, spectral);
            liveState = predictLivePhase(tSec, active, spectral);
          } else if (tSec - active.lastAboveExitSec >= HANGOVER_SEC) {
            const finished = active;
            active = null;
            triggered = finalizePhase(finished);
            liveState = 'quiet';
          } else {
            // Brief mid-breath dip inside hangover window — stay on current live guess
            liveState = predictLivePhase(tSec, active, spectral);
          }
        }
      }

      const displaySnr = Math.max(0, levelDb - floorDb);
      const confidence = confidenceFor(Math.max(displaySnr, peakSessionSnrDb * 0.8), floorDb);

      return {
        levelDb,
        floorDb,
        snrDb: displaySnr,
        centroidHz: spectral?.centroidHz,
        highLowRatioDb: spectral?.highLowRatioDb,
        calibrating: false,
        liveState,
        confidence,
        breathCount,
        inhaleCount,
        exhaleCount,
        count: breathCount,
        triggered,
      };
    },

    setMode(nextMode: BreathProbeMode) {
      mode = nextMode;
      active = null;
      pulseArmed = true;
    },

    setProfile(nextProfile: PersonalBreathProfile | null) {
      profile = nextProfile;
    },

    recalibrate() {
      calStartSec = null;
      calSamples = [];
      calibrating = true;
      active = null;
      lastPhase = null;
      lastCompletedEndSec = null;
      lastCentroidHz = undefined;
      lastHighLowDb = undefined;
      lastSnrDb = undefined;
      firstEventIdx = null;
      phaseLockCount = 0;
      userFlipped = false;
      openInhale = false;
      pulseArmed = true;
      lastPulseSec = -Infinity;
      breathCount = 0;
      inhaleCount = 0;
      exhaleCount = 0;
      peakSessionSnrDb = 0;
      events = [];
    },

    flipPolarity() {
      if (lastPhase === null) {
        lastPhase = 'exhale';
        openInhale = false;
      } else {
        lastPhase = lastPhase === 'inhale' ? 'exhale' : 'inhale';
        openInhale = lastPhase === 'inhale';
      }
      userFlipped = true;
    },

    getEvents(): BreathProbeEvent[] {
      return [...events];
    },
  };
}

export async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, idx) => {
      const label = d.label?.trim() || `Microphone ${idx + 1}`;
      return {
        deviceId: d.deviceId,
        label,
        likelyBluetooth: isLikelyBluetoothMic(label),
      };
    });
}

function computeSpectralFeatures(
  freqDb: Float32Array,
  sampleRate: number,
  fftSize: number,
): BreathSpectralFeatures {
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(220 / binHz));
  const maxBin = Math.min(freqDb.length - 1, Math.ceil(3800 / binHz));

  let weightedFreq = 0;
  let totalPower = 0;
  let lowPower = 0;
  let highPower = 0;

  for (let i = minBin; i <= maxBin; i++) {
    const db = freqDb[i];
    if (!Number.isFinite(db) || db < -120) continue;
    const p = 10 ** (db / 10);
    const f = i * binHz;
    totalPower += p;
    weightedFreq += f * p;
    if (f >= 250 && f <= 900) lowPower += p;
    if (f >= 1200 && f <= 3500) highPower += p;
  }

  if (totalPower <= 0) return {};
  const centroidHz = Math.round(weightedFreq / totalPower);
  const highLowRatioDb =
    lowPower > 0 && highPower > 0
      ? Math.round(10 * Math.log10(highPower / lowPower) * 10) / 10
      : undefined;

  return { centroidHz, highLowRatioDb };
}

export function createMicBreathProbe(callbacks: MicBreathProbeCallbacks = {}): MicBreathProbe {
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId: number | null = null;
  let startedAtMs = 0;
  let detector = createBreathDetector();
  let activeProfile: PersonalBreathProfile | null = null;

  function stop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  return {
    async start(opts: {
      deviceId?: string;
      mode: BreathProbeMode;
      profile?: PersonalBreathProfile | null;
    }): Promise<ActiveTrackInfo> {
      stop();
      if (opts.profile !== undefined) activeProfile = opts.profile;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const msg = 'Microphone access is not available in this browser.';
        callbacks.onError?.(msg);
        throw new Error(msg);
      }

      const constraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(opts.deviceId ? { deviceId: { exact: opts.deviceId } } : {}),
      };

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
        const track = stream.getAudioTracks()[0];
        const settings = track?.getSettings?.() ?? {};

        const Ctor =
          window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) {
          throw new Error('Web Audio API is not supported in this browser.');
        }

        audioCtx = new Ctor();
        const source = audioCtx.createMediaStreamSource(stream);

        // Wideband breath filter preserving both warm exhales (250–900 Hz) and bright inhales (1200–3500 Hz)
        const highpass = audioCtx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 220;

        const lowpass = audioCtx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 3800;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.25;

        source.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(analyser);

        const timeSamples = new Float32Array(analyser.fftSize);
        const freqDb = new Float32Array(analyser.frequencyBinCount);
        detector = createBreathDetector({
          mode: opts.mode,
          calibrationSec: 2.5,
          profile: activeProfile,
        });
        startedAtMs = performance.now();

        const tick = () => {
          if (!audioCtx || !stream) return;
          analyser.getFloatTimeDomainData(timeSamples);
          analyser.getFloatFrequencyData(freqDb);

          let sumSq = 0;
          for (let i = 0; i < timeSamples.length; i++) {
            sumSq += timeSamples[i] * timeSamples[i];
          }
          const rms = Math.sqrt(sumSq / timeSamples.length);
          const levelDb = rms > 0 ? 20 * Math.log10(rms) : -100;
          const spectral = computeSpectralFeatures(freqDb, audioCtx.sampleRate, analyser.fftSize);
          const tSec = (performance.now() - startedAtMs) / 1000;
          callbacks.onFrame?.(detector.push(tSec, levelDb, spectral));
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);

        const rawSettings = settings as MediaTrackSettings & {
          echoCancellation?: boolean;
          noiseSuppression?: boolean;
          autoGainControl?: boolean;
        };

        return {
          label: track?.label?.trim() || 'Active microphone',
          sampleRate: rawSettings.sampleRate,
          channelCount: rawSettings.channelCount,
          echoCancellation: rawSettings.echoCancellation,
          noiseSuppression: rawSettings.noiseSuppression,
          autoGainControl: rawSettings.autoGainControl,
        };
      } catch (err) {
        stop();
        const msg = err instanceof Error ? err.message : 'Failed to start microphone probe.';
        callbacks.onError?.(msg);
        throw err;
      }
    },

    setMode(mode: BreathProbeMode) {
      detector.setMode(mode);
    },

    setProfile(profile: PersonalBreathProfile | null) {
      activeProfile = profile;
      detector.setProfile(profile);
    },

    recalibrate() {
      detector.recalibrate();
      startedAtMs = performance.now();
    },

    flipPolarity() {
      detector.flipPolarity();
    },

    stop,
  };
}
