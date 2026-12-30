import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { createHeartPaceTracker } from '../pacer';
import type { HeartPhaseEstimate } from '../pacer';
import {
  createHeartRateClient,
  isWebBluetoothSupported,
} from './heartRate';
import type {
  HeartRateClient,
  HrSensorStatus,
  ParsedHeartRatePacket,
} from './heartRate';
import {
  BREATH_BAND_COUNT,
  createMicBreathProbe,
  isLikelyBluetoothMic,
  listAudioInputs,
} from './breathProbe';
import type {
  ActiveTrackInfo,
  AudioInputDevice,
  BreathDetectorFrame,
  BreathLiveState,
  BreathProbeMode,
  MicBreathProbe,
  PersonalBreathProfile,
} from './breathProbe';
import { createPhysicalEntropySource } from './entropy';
import type { EntropySourceKind, PhysicalEntropySource } from './entropy';

const STORAGE_KEY = 'bikram-sensors-v1';
const PROFILE_STORAGE_KEY = 'bikram-breath-profile-v1';

export type MicSourceKind = 'earbud' | 'built-in' | 'default' | 'unknown';

export interface SensorsContextValue {
  btSupported: boolean;
  hrStatus: HrSensorStatus;
  hrDeviceName: string;
  hrError: string;
  liveBpm: number | null;
  hadHrConnection: boolean;
  connectHr(opts?: { acceptAllDevices?: boolean }): Promise<void>;
  disconnectHr(): void;

  micActive: boolean;
  micLabel: string;
  micSource: MicSourceKind;
  micError: string;
  availableMics: AudioInputDevice[];
  preferredMicId: string;
  activeTrack: ActiveTrackInfo | null;
  breathLiveState: BreathLiveState | null;
  breathDraft: number;
  refreshMics(): Promise<AudioInputDevice[]>;
  startMic(opts?: { deviceId?: string; mode?: BreathProbeMode }): Promise<void>;
  stopMic(): void;
  toggleMic(mode?: BreathProbeMode): Promise<void>;
  selectMic(deviceId: string): Promise<void>;
  setMicMode(mode: BreathProbeMode): void;
  recalibrateMic(): void;
  flipBreathPolarity(): void;
  breathProfile: PersonalBreathProfile | null;
  saveBreathProfile(profile: PersonalBreathProfile): void;
  clearBreathProfile(): void;

  entropy: PhysicalEntropySource;
  activeEntropySources: EntropySourceKind[];

  subscribeHrPackets(listener: (pkt: ParsedHeartRatePacket) => void): () => void;
  subscribeBreathFrames(listener: (frame: BreathDetectorFrame) => void): () => void;
  getHeartPhaseSec(beatsPerPhase: number, fallbackSec: number): HeartPhaseEstimate;
}

const FALLBACK_ENTROPY = createPhysicalEntropySource();
const NOOP_UNSUB = () => {};

const DEFAULT_VALUE: SensorsContextValue = {
  btSupported: false,
  hrStatus: 'unsupported',
  hrDeviceName: '',
  hrError: '',
  liveBpm: null,
  hadHrConnection: false,
  connectHr: async () => {},
  disconnectHr: () => {},
  micActive: false,
  micLabel: '',
  micSource: 'unknown',
  micError: '',
  availableMics: [],
  preferredMicId: '',
  activeTrack: null,
  breathLiveState: null,
  breathDraft: 0,
  refreshMics: async () => [],
  startMic: async () => {},
  stopMic: () => {},
  toggleMic: async () => {},
  selectMic: async () => {},
  setMicMode: () => {},
  recalibrateMic: () => {},
  flipBreathPolarity: () => {},
  breathProfile: null,
  saveBreathProfile: () => {},
  clearBreathProfile: () => {},
  entropy: FALLBACK_ENTROPY,
  activeEntropySources: ['crypto'],
  subscribeHrPackets: () => NOOP_UNSUB,
  subscribeBreathFrames: () => NOOP_UNSUB,
  getHeartPhaseSec: (_beatsPerPhase, fallbackSec) => ({
    phaseSec: fallbackSec,
    live: false,
    avgBpm: null,
    beatCount: 0,
  }),
};

const SensorsContext = createContext<SensorsContextValue>(DEFAULT_VALUE);

function loadPreferredMicId(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { preferredMicId?: unknown };
    return typeof parsed.preferredMicId === 'string' ? parsed.preferredMicId : '';
  } catch {
    return '';
  }
}

function loadBreathProfile(): PersonalBreathProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PersonalBreathProfile>;
    if (
      typeof p.inhaleCentroidHz === 'number' &&
      typeof p.exhaleCentroidHz === 'number' &&
      typeof p.inhaleHighLowDb === 'number' &&
      typeof p.exhaleHighLowDb === 'number' &&
      typeof p.inhaleSnrDb === 'number' &&
      typeof p.exhaleSnrDb === 'number' &&
      typeof p.inhaleDurationSec === 'number' &&
      typeof p.exhaleDurationSec === 'number' &&
      typeof p.calibratedAt === 'number'
    ) {
      const validVec = (v: unknown): v is number[] =>
        Array.isArray(v) &&
        v.length === BREATH_BAND_COUNT &&
        v.every((n) => typeof n === 'number' && Number.isFinite(n));
      return {
        inhaleCentroidHz: p.inhaleCentroidHz,
        exhaleCentroidHz: p.exhaleCentroidHz,
        inhaleHighLowDb: p.inhaleHighLowDb,
        exhaleHighLowDb: p.exhaleHighLowDb,
        ...(validVec(p.inhaleBands) && validVec(p.exhaleBands)
          ? {
              inhaleBands: p.inhaleBands,
              exhaleBands: p.exhaleBands,
              ...(typeof p.bandSeparationDb === 'number' && Number.isFinite(p.bandSeparationDb)
                ? { bandSeparationDb: p.bandSeparationDb }
                : {}),
            }
          : {}),
        ...(p.source === 'manual' || p.source === 'passive' ? { source: p.source } : {}),
        inhaleSnrDb: p.inhaleSnrDb,
        exhaleSnrDb: p.exhaleSnrDb,
        inhaleDurationSec: p.inhaleDurationSec,
        exhaleDurationSec: p.exhaleDurationSec,
        calibratedAt: p.calibratedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function SensorsProvider({ children }: { children: ReactNode }) {
  const [btSupported, setBtSupported] = useState(false);
  const [hrStatus, setHrStatus] = useState<HrSensorStatus>('idle');
  const [hrDeviceName, setHrDeviceName] = useState('');
  const [hrError, setHrError] = useState('');
  const [liveBpm, setLiveBpm] = useState<number | null>(null);
  const [hadHrConnection, setHadHrConnection] = useState(false);

  const [micActive, setMicActive] = useState(false);
  const [micLabel, setMicLabel] = useState('');
  const [micSource, setMicSource] = useState<MicSourceKind>('unknown');
  const [micError, setMicError] = useState('');
  const [availableMics, setAvailableMics] = useState<AudioInputDevice[]>([]);
  const [preferredMicId, setPreferredMicId] = useState<string>(loadPreferredMicId);
  const [activeTrack, setActiveTrack] = useState<ActiveTrackInfo | null>(null);
  const [breathLiveState, setBreathLiveState] = useState<BreathLiveState | null>(null);
  const [breathDraft, setBreathDraft] = useState(0);
  const [activeEntropySources, setActiveEntropySources] = useState<EntropySourceKind[]>(['crypto']);
  const [breathProfile, setBreathProfile] = useState<PersonalBreathProfile | null>(loadBreathProfile);
  const breathProfileRef = useRef(breathProfile);
  breathProfileRef.current = breathProfile;

  const entropyRef = useRef<PhysicalEntropySource | null>(null);
  if (!entropyRef.current) {
    entropyRef.current = createPhysicalEntropySource();
  }
  const entropy = entropyRef.current;

  const hrClientRef = useRef<HeartRateClient | null>(null);
  const heartPaceRef = useRef(createHeartPaceTracker());
  const micProbeRef = useRef<MicBreathProbe | null>(null);
  const micActiveRef = useRef(false);
  micActiveRef.current = micActive;
  const preferredMicRef = useRef(preferredMicId);
  preferredMicRef.current = preferredMicId;
  const micModeRef = useRef<BreathProbeMode>('standard');

  const hrListenersRef = useRef(new Set<(pkt: ParsedHeartRatePacket) => void>());
  const breathListenersRef = useRef(new Set<(frame: BreathDetectorFrame) => void>());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ preferredMicId }));
    } catch {
      // storage optional
    }
  }, [preferredMicId]);

  useEffect(() => {
    const detachMotion = entropy.attachMotionListener();
    const supported = isWebBluetoothSupported();
    setBtSupported(supported);
    if (!supported) setHrStatus('unsupported');

    const hrClient = createHeartRateClient({
      onStatus: (status, detail) => {
        setHrStatus(status);
        if (status === 'connected') {
          setHadHrConnection(true);
          setHrError('');
        } else if (status === 'error' && detail) {
          setHrError(detail);
        } else if (status === 'idle') {
          setHrError('');
        }
        if (status === 'idle' || status === 'disconnected') {
          heartPaceRef.current.reset();
          setLiveBpm(null);
        }
      },
      onPacket: (pkt) => {
        heartPaceRef.current.pushPacket(pkt);
        setLiveBpm(pkt.bpm);
        entropy.pushTimingEntropy(pkt.receivedAt, pkt.bpm);
        for (const fn of hrListenersRef.current) fn(pkt);
      },
    });
    hrClientRef.current = hrClient;

    const micProbe = createMicBreathProbe({
      onFrame: (frame) => {
        setBreathLiveState(frame.liveState);
        entropy.pushAudioEntropy(frame.levelDb, frame.centroidHz);
        const draft =
          frame.liveState === 'exhaling' || frame.liveState === 'inhaling'
            ? Math.min(1, frame.snrDb / 18)
            : 0;
        setBreathDraft(draft);
        for (const fn of breathListenersRef.current) fn(frame);
      },
      onError: (msg) => {
        setMicError(msg);
        setMicActive(false);
        setActiveTrack(null);
        setBreathLiveState(null);
        setBreathDraft(0);
      },
    });
    micProbeRef.current = micProbe;

    const poll = setInterval(() => {
      setActiveEntropySources(entropy.getActiveSources());
    }, 1500);

    return () => {
      clearInterval(poll);
      detachMotion();
      hrClient.disconnect();
      micProbe.stop();
    };
  }, [entropy]);

  const connectHr = useCallback(async (opts?: { acceptAllDevices?: boolean }) => {
    setHrError('');
    try {
      const info = await hrClientRef.current?.connect(opts);
      if (info) setHrDeviceName(info.deviceName);
    } catch {
      // status reported via callback
    }
  }, []);

  const disconnectHr = useCallback(() => {
    setHadHrConnection(false);
    heartPaceRef.current.reset();
    hrClientRef.current?.disconnect();
    setHrDeviceName('');
    setLiveBpm(null);
  }, []);

  const refreshMics = useCallback(async () => {
    try {
      const inputs = await listAudioInputs();
      setAvailableMics(inputs);
      return inputs;
    } catch {
      return [] as AudioInputDevice[];
    }
  }, []);

  const startMic = useCallback(
    async (opts?: { deviceId?: string; mode?: BreathProbeMode }) => {
      const probe = micProbeRef.current;
      if (!probe) return;
      if (opts?.mode) micModeRef.current = opts.mode;
      setMicError('');
      try {
        const inputs = await refreshMics();
        const preferred = opts?.deviceId ?? preferredMicRef.current;
        const candidate =
          (preferred ? inputs.find((d) => d.deviceId === preferred) : undefined) ??
          inputs.find((d) => isLikelyBluetoothMic(d.label) && d.deviceId !== 'communications') ??
          inputs.find((d) => !d.likelyBluetooth && d.deviceId && d.deviceId !== 'default');

        const info = await probe.start({
          deviceId: candidate?.deviceId,
          mode: micModeRef.current,
          profile: breathProfileRef.current,
        });
        const unlocked = await refreshMics();

        const matched = unlocked.find(
          (d) =>
            d.label === info.label &&
            d.deviceId !== 'default' &&
            d.deviceId !== 'communications',
        );
        if (opts?.deviceId !== undefined) {
          setPreferredMicId(opts.deviceId);
        } else if (!preferredMicRef.current && matched?.deviceId) {
          setPreferredMicId(matched.deviceId);
        }

        setActiveTrack(info);
        setMicLabel(info.label);
        setMicSource(isLikelyBluetoothMic(info.label) ? 'earbud' : 'built-in');
        setMicActive(true);
      } catch {
        setMicActive(false);
        setActiveTrack(null);
        setBreathLiveState(null);
        setBreathDraft(0);
      }
    },
    [refreshMics],
  );

  const stopMic = useCallback(() => {
    micProbeRef.current?.stop();
    setMicActive(false);
    setActiveTrack(null);
    setMicLabel('');
    setBreathLiveState(null);
    setBreathDraft(0);
  }, []);

  const toggleMic = useCallback(
    async (mode?: BreathProbeMode) => {
      if (micActiveRef.current) {
        stopMic();
      } else {
        await startMic({ mode });
      }
    },
    [startMic, stopMic],
  );

  const selectMic = useCallback(
    async (deviceId: string) => {
      setPreferredMicId(deviceId);
      if (micActiveRef.current) {
        await startMic({ deviceId });
      }
    },
    [startMic],
  );

  const setMicMode = useCallback((mode: BreathProbeMode) => {
    micModeRef.current = mode;
    micProbeRef.current?.setMode(mode);
  }, []);

  const recalibrateMic = useCallback(() => {
    micProbeRef.current?.recalibrate();
  }, []);

  const flipBreathPolarity = useCallback(() => {
    micProbeRef.current?.flipPolarity();
  }, []);

  const saveBreathProfile = useCallback((profile: PersonalBreathProfile) => {
    setBreathProfile(profile);
    micProbeRef.current?.setProfile(profile);
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // storage optional
    }
  }, []);

  const clearBreathProfile = useCallback(() => {
    setBreathProfile(null);
    micProbeRef.current?.setProfile(null);
    try {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    } catch {
      // storage optional
    }
  }, []);

  const subscribeHrPackets = useCallback((listener: (pkt: ParsedHeartRatePacket) => void) => {
    hrListenersRef.current.add(listener);
    return () => {
      hrListenersRef.current.delete(listener);
    };
  }, []);

  const getHeartPhaseSec = useCallback(
    (beatsPerPhase: number, fallbackSec: number): HeartPhaseEstimate =>
      heartPaceRef.current.phaseSec(beatsPerPhase, fallbackSec, Date.now()),
    [],
  );

  const subscribeBreathFrames = useCallback((listener: (frame: BreathDetectorFrame) => void) => {
    breathListenersRef.current.add(listener);
    return () => {
      breathListenersRef.current.delete(listener);
    };
  }, []);

  const value = useMemo<SensorsContextValue>(
    () => ({
      btSupported,
      hrStatus,
      hrDeviceName,
      hrError,
      liveBpm,
      hadHrConnection,
      connectHr,
      disconnectHr,
      micActive,
      micLabel,
      micSource,
      micError,
      availableMics,
      preferredMicId,
      activeTrack,
      breathLiveState,
      breathDraft,
      refreshMics,
      startMic,
      stopMic,
      toggleMic,
      selectMic,
      setMicMode,
      recalibrateMic,
      flipBreathPolarity,
      breathProfile,
      saveBreathProfile,
      clearBreathProfile,
      entropy,
      activeEntropySources,
      subscribeHrPackets,
      subscribeBreathFrames,
      getHeartPhaseSec,
    }),
    [
      btSupported,
      hrStatus,
      hrDeviceName,
      hrError,
      liveBpm,
      hadHrConnection,
      connectHr,
      disconnectHr,
      micActive,
      micLabel,
      micSource,
      micError,
      availableMics,
      preferredMicId,
      activeTrack,
      breathLiveState,
      breathDraft,
      refreshMics,
      startMic,
      stopMic,
      toggleMic,
      selectMic,
      setMicMode,
      recalibrateMic,
      flipBreathPolarity,
      breathProfile,
      saveBreathProfile,
      clearBreathProfile,
      entropy,
      activeEntropySources,
      subscribeHrPackets,
      subscribeBreathFrames,
      getHeartPhaseSec,
    ],
  );

  return <SensorsContext.Provider value={value}>{children}</SensorsContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components
export function useSensors(): SensorsContextValue {
  return useContext(SensorsContext);
}
