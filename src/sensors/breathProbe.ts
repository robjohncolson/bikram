export type BreathProbeMode = 'standard' | 'pulse';
export type BreathProbeConfidence = 'clear' | 'faint' | 'noisy';

export interface BreathProbeEvent {
  tSec: number;
  kind: 'cycle' | 'pulse';
  snrDb: number;
  confidence: BreathProbeConfidence;
}

export interface BreathDetectorFrame {
  levelDb: number;
  floorDb: number;
  snrDb: number;
  calibrating: boolean;
  armed: boolean;
  confidence: BreathProbeConfidence;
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
  push(tSec: number, levelDb: number): BreathDetectorFrame;
  setMode(mode: BreathProbeMode): void;
  recalibrate(): void;
  getEvents(): BreathProbeEvent[];
}

export interface MicBreathProbeCallbacks {
  onFrame?: (frame: BreathDetectorFrame) => void;
  onError?: (message: string) => void;
}

export interface MicBreathProbe {
  start(opts: { deviceId?: string; mode: BreathProbeMode }): Promise<ActiveTrackInfo>;
  setMode(mode: BreathProbeMode): void;
  recalibrate(): void;
  stop(): void;
}

const BLUETOOTH_MIC_RE = /bluetooth|hands-free|headset|beats|powerbeats|airpods|hfp|sco|earbud/i;

export function isLikelyBluetoothMic(label: string): boolean {
  return BLUETOOTH_MIC_RE.test(label);
}

interface ModeThreshold {
  enterDb: number;
  exitDb: number;
  refractorySec: number;
}

const MODE_CONFIG: Record<BreathProbeMode, ModeThreshold> = {
  standard: { enterDb: 6, exitDb: 2.5, refractorySec: 2.2 },
  pulse: { enterDb: 7, exitDb: 2.5, refractorySec: 0.45 },
};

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

/**
 * Pure threshold + hysteresis + refractory breath event detector driven by
 * bandpass RMS energy expressed in dBFS.
 */
export function createBreathDetector(
  opts: { mode?: BreathProbeMode; calibrationSec?: number } = {},
): BreathDetector {
  let mode: BreathProbeMode = opts.mode ?? 'standard';
  const calibrationSec = opts.calibrationSec ?? 2.5;

  let calStartSec: number | null = null;
  let calSamples: number[] = [];
  let calibrating = true;
  let floorDb = -60;
  let armed = true;
  let lastTriggerSec = -Infinity;
  let peakSnrDb = 0;
  let events: BreathProbeEvent[] = [];

  return {
    push(tSec: number, rawLevelDb: number): BreathDetectorFrame {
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
          calibrating,
          armed,
          confidence: confidenceFor(0, floorDb),
          count: events.length,
          triggered: null,
        };
      }

      const cfg = MODE_CONFIG[mode];
      const snrDb = levelDb - floorDb;
      let triggered: BreathProbeEvent | null = null;

      if (!armed) {
        if (snrDb <= cfg.exitDb) {
          armed = true;
        }
      } else if (snrDb >= cfg.enterDb && tSec - lastTriggerSec >= cfg.refractorySec) {
        armed = false;
        lastTriggerSec = tSec;
        peakSnrDb = Math.max(peakSnrDb, snrDb);
        const event: BreathProbeEvent = {
          tSec: Math.round(tSec * 100) / 100,
          kind: mode === 'pulse' ? 'pulse' : 'cycle',
          snrDb: Math.round(snrDb * 10) / 10,
          confidence: confidenceFor(snrDb, floorDb),
        };
        events.push(event);
        triggered = event;
      }

      // Slowly adapt noise floor only while signal sits below exit threshold
      if (snrDb < cfg.exitDb) {
        floorDb += 0.02 * (levelDb - floorDb);
      }

      const displaySnr = Math.max(0, levelDb - floorDb);
      const confidence = confidenceFor(Math.max(displaySnr, peakSnrDb * 0.8), floorDb);

      return {
        levelDb,
        floorDb,
        snrDb: displaySnr,
        calibrating: false,
        armed,
        confidence,
        count: events.length,
        triggered,
      };
    },

    setMode(nextMode: BreathProbeMode) {
      mode = nextMode;
      armed = true;
    },

    recalibrate() {
      calStartSec = null;
      calSamples = [];
      calibrating = true;
      armed = true;
      lastTriggerSec = -Infinity;
      peakSnrDb = 0;
      events = [];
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

export function createMicBreathProbe(callbacks: MicBreathProbeCallbacks = {}): MicBreathProbe {
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId: number | null = null;
  let startedAtMs = 0;
  let detector = createBreathDetector();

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
    async start(opts: { deviceId?: string; mode: BreathProbeMode }): Promise<ActiveTrackInfo> {
      stop();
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
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1100;
        filter.Q.value = 0.6;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.2;

        source.connect(filter);
        filter.connect(analyser);

        const samples = new Float32Array(analyser.fftSize);
        detector = createBreathDetector({ mode: opts.mode, calibrationSec: 2.5 });
        startedAtMs = performance.now();

        const tick = () => {
          if (!audioCtx || !stream) return;
          analyser.getFloatTimeDomainData(samples);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i++) {
            sumSq += samples[i] * samples[i];
          }
          const rms = Math.sqrt(sumSq / samples.length);
          const levelDb = rms > 0 ? 20 * Math.log10(rms) : -100;
          const tSec = (performance.now() - startedAtMs) / 1000;
          callbacks.onFrame?.(detector.push(tSec, levelDb));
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

    recalibrate() {
      detector.recalibrate();
      startedAtMs = performance.now();
    },

    stop,
  };
}
