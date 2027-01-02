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
import {
  createNeuralBreathClassifier,
} from './neuralBreathClassifier';
import type {
  NeuralBreathClassifier,
  NeuralClassifierStatus,
} from './neuralBreathClassifier';
import { createPhysicalEntropySource } from './entropy';
import type { EntropySourceKind, PhysicalEntropySource } from './entropy';
import {
  clearFingerprintProfile,
  loadFingerprintMap,
  saveFingerprintProfile,
} from './breathFingerprint';
import type { BreathFingerprintProfile } from './breathFingerprint';
import { applySaneDefaultsMigration, micCategoryFromLabel } from '../prefs/saneDefaults';
import type { MicCategory } from '../prefs/saneDefaults';

const STORAGE_KEY = 'bikram-sensors-v1';
const BREATH_METER_KEY = 'bikram-breath-meter-v1';

function loadBreathMeterEnabled(): boolean {
  try {
    return localStorage.getItem(BREATH_METER_KEY) === '1';
  } catch {
    return false;
  }
}
const PROFILE_STORAGE_KEY = 'bikram-breath-profile-v1';
const PROFILES_STORAGE_KEY = 'bikram-breath-profiles-v2';

export type MicSourceKind = 'earbud' | 'built-in' | 'default' | 'unknown';

export function micProfileKey(deviceId: string, label: string): string {
  const id = deviceId.trim();
  if (id && id !== 'default' && id !== 'communications') {
    return `id:${id}`;
  }
  const cleanLabel = label.trim().toLowerCase();
  if (cleanLabel && cleanLabel !== 'default' && cleanLabel !== 'communications') {
    return `label:${cleanLabel}`;
  }
  return 'default';
}

export interface SensorsContextValue {
  btSupported: boolean;
  hrStatus: HrSensorStatus;
  hrDeviceName: string;
  lastHrDeviceName: string;
  hrError: string;
  liveBpm: number | null;
  hadHrConnection: boolean;
  connectHr(opts?: { acceptAllDevices?: boolean }): Promise<void>;
  reconnectLastHr(): Promise<boolean>;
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
  setAcceptExhaleHum(on: boolean): void;
  recalibrateMic(): void;
  flipBreathPolarity(): void;
  breathProfile: PersonalBreathProfile | null;
  saveBreathProfile(profile: PersonalBreathProfile): void;
  clearBreathProfile(): void;
  breathFingerprint: BreathFingerprintProfile | null;
  saveBreathFingerprint(profile: BreathFingerprintProfile): void;
  clearBreathFingerprint(): void;

  neuralEnabled: boolean;
  neuralStatus: NeuralClassifierStatus;
  neuralError: string;
  neuralTopLabel: string;
  setNeuralEnabled(on: boolean): Promise<void>;
  breathMeterEnabled: boolean;
  setBreathMeterEnabled(on: boolean): void;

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
  lastHrDeviceName: '',
  hrError: '',
  liveBpm: null,
  hadHrConnection: false,
  connectHr: async () => {},
  reconnectLastHr: async () => false,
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
  setAcceptExhaleHum: () => {},
  recalibrateMic: () => {},
  flipBreathPolarity: () => {},
  breathProfile: null,
  saveBreathProfile: () => {},
  clearBreathProfile: () => {},
  breathFingerprint: null,
  saveBreathFingerprint: () => {},
  clearBreathFingerprint: () => {},
  neuralEnabled: false,
  neuralStatus: 'off',
  neuralError: '',
  neuralTopLabel: '',
  setNeuralEnabled: async () => {},
  breathMeterEnabled: false,
  setBreathMeterEnabled: () => {},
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

interface PersistedSensorPrefs {
  preferredMicId: string;
  lastHrDeviceId: string;
  lastHrDeviceName: string;
  neuralEnabled: boolean;
}

function loadSensorPrefs(): PersistedSensorPrefs {
  applySaneDefaultsMigration();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { preferredMicId: '', lastHrDeviceId: '', lastHrDeviceName: '', neuralEnabled: false };
    const parsed = JSON.parse(raw) as Partial<PersistedSensorPrefs>;
    return {
      preferredMicId: typeof parsed.preferredMicId === 'string' ? parsed.preferredMicId : '',
      lastHrDeviceId: typeof parsed.lastHrDeviceId === 'string' ? parsed.lastHrDeviceId : '',
      lastHrDeviceName: typeof parsed.lastHrDeviceName === 'string' ? parsed.lastHrDeviceName : '',
      neuralEnabled: Boolean(parsed.neuralEnabled),
    };
  } catch {
    return { preferredMicId: '', lastHrDeviceId: '', lastHrDeviceName: '', neuralEnabled: false };
  }
}

function parseProfileObject(raw: unknown): PersonalBreathProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<PersonalBreathProfile>;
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
}

function loadBreathProfiles(): Record<string, PersonalBreathProfile> {
  const map: Record<string, PersonalBreathProfile> = {};
  try {
    const legacyRaw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = parseProfileObject(JSON.parse(legacyRaw));
      if (legacy) map.default = legacy;
    }
  } catch {
    // ignore malformed legacy profile
  }
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [key, value] of Object.entries(parsed)) {
          const valid = parseProfileObject(value);
          if (valid) map[key] = valid;
        }
      }
    }
  } catch {
    // ignore malformed profiles map
  }
  return map;
}

function persistBreathProfiles(map: Record<string, PersonalBreathProfile>): void {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(map));
    if (map.default) {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(map.default));
    } else {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    }
  } catch {
    // storage optional
  }
}

export function SensorsProvider({ children }: { children: ReactNode }) {
  const initialPrefs = useMemo(() => loadSensorPrefs(), []);
  const [btSupported, setBtSupported] = useState(false);
  const [hrStatus, setHrStatus] = useState<HrSensorStatus>('idle');
  const [hrDeviceName, setHrDeviceName] = useState('');
  const [lastHrDeviceId, setLastHrDeviceId] = useState(initialPrefs.lastHrDeviceId);
  const [lastHrDeviceName, setLastHrDeviceName] = useState(initialPrefs.lastHrDeviceName);
  const [hrError, setHrError] = useState('');
  const [liveBpm, setLiveBpm] = useState<number | null>(null);
  const [hadHrConnection, setHadHrConnection] = useState(false);

  const [micActive, setMicActive] = useState(false);
  const [micLabel, setMicLabel] = useState('');
  const [micSource, setMicSource] = useState<MicSourceKind>('unknown');
  const [micError, setMicError] = useState('');
  const [availableMics, setAvailableMics] = useState<AudioInputDevice[]>([]);
  const [preferredMicId, setPreferredMicId] = useState<string>(initialPrefs.preferredMicId);
  const [activeTrack, setActiveTrack] = useState<ActiveTrackInfo | null>(null);
  const [breathLiveState, setBreathLiveState] = useState<BreathLiveState | null>(null);
  const [breathDraft, setBreathDraft] = useState(0);
  const [neuralEnabled, setNeuralEnabledState] = useState(initialPrefs.neuralEnabled);
  const [neuralStatus, setNeuralStatus] = useState<NeuralClassifierStatus>('off');
  const [neuralError, setNeuralError] = useState('');
  const [neuralTopLabel, setNeuralTopLabel] = useState('');
  const [breathMeterEnabled, setBreathMeterEnabledState] = useState(loadBreathMeterEnabled);
  const neuralEnabledRef = useRef(neuralEnabled);
  neuralEnabledRef.current = neuralEnabled;
  const neuralClassifierRef = useRef<NeuralBreathClassifier | null>(null);
  const [activeEntropySources, setActiveEntropySources] = useState<EntropySourceKind[]>(['crypto']);
  const profilesMapRef = useRef<Record<string, PersonalBreathProfile> | null>(null);
  if (!profilesMapRef.current) {
    profilesMapRef.current = loadBreathProfiles();
  }
  const activeMicProfileKeyRef = useRef<string>(
    initialPrefs.preferredMicId ? micProfileKey(initialPrefs.preferredMicId, '') : 'default',
  );
  const [breathProfile, setBreathProfile] = useState<PersonalBreathProfile | null>(() => {
    const map = profilesMapRef.current!;
    return map[activeMicProfileKeyRef.current] ?? map.default ?? null;
  });
  const fingerprintMapRef = useRef<Partial<Record<MicCategory, BreathFingerprintProfile>> | null>(null);
  if (!fingerprintMapRef.current) {
    fingerprintMapRef.current = loadFingerprintMap();
  }
  const [breathFingerprint, setBreathFingerprint] = useState<BreathFingerprintProfile | null>(
    () => fingerprintMapRef.current?.['built-in'] ?? fingerprintMapRef.current?.earbud ?? null,
  );
  const breathFingerprintRef = useRef(breathFingerprint);
  breathFingerprintRef.current = breathFingerprint;
  const breathProfileRef = useRef(breathProfile);
  breathProfileRef.current = breathProfile;
  const lastHrDeviceIdRef = useRef(lastHrDeviceId);
  lastHrDeviceIdRef.current = lastHrDeviceId;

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
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ preferredMicId, lastHrDeviceId, lastHrDeviceName, neuralEnabled }),
      );
    } catch {
      // storage optional
    }
  }, [preferredMicId, lastHrDeviceId, lastHrDeviceName, neuralEnabled]);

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

    if (supported && lastHrDeviceIdRef.current) {
      void hrClient
        .reconnectLast(lastHrDeviceIdRef.current)
        .then((info) => {
          if (!info) return;
          setHrDeviceName(info.deviceName);
          setLastHrDeviceId(info.deviceId);
          setLastHrDeviceName(info.deviceName);
        })
        .catch(() => {});
    }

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
      micProbe.setNeuralClassifier(null);
      neuralClassifierRef.current?.dispose();
      neuralClassifierRef.current = null;
      micProbe.stop();
    };
  }, [entropy]);

  const ensureNeuralStarted = useCallback(async () => {
    let clf = neuralClassifierRef.current;
    if (!clf) {
      clf = createNeuralBreathClassifier({
        onStatus: (status, detail) => {
          setNeuralStatus(status);
          if (status === 'error' && detail) {
            setNeuralError(detail);
          } else if (status === 'ready' || status === 'off' || status === 'loading') {
            setNeuralError('');
          }
          if (status === 'off' || status === 'error') {
            setNeuralTopLabel('');
          }
        },
        onVerdict: (verdict) => {
          setNeuralTopLabel((prev) => (prev === verdict.topLabel ? prev : verdict.topLabel));
        },
      });
      neuralClassifierRef.current = clf;
    }
    micProbeRef.current?.setNeuralClassifier(clf);
    await clf.start();
  }, []);

  const setBreathMeterEnabled = useCallback((on: boolean) => {
    setBreathMeterEnabledState(on);
    try {
      localStorage.setItem(BREATH_METER_KEY, on ? '1' : '0');
    } catch {
      // storage optional
    }
  }, []);

  const setNeuralEnabled = useCallback(
    async (on: boolean) => {
      setNeuralEnabledState(on);
      neuralEnabledRef.current = on;
      if (on) {
        micProbeRef.current?.setFingerprint(breathFingerprintRef.current);
        await ensureNeuralStarted();
      } else {
        micProbeRef.current?.setFingerprint(breathFingerprintRef.current);
        micProbeRef.current?.setNeuralClassifier(null);
        neuralClassifierRef.current?.dispose();
        neuralClassifierRef.current = null;
        setNeuralStatus('off');
        setNeuralError('');
        setNeuralTopLabel('');
      }
    },
    [ensureNeuralStarted],
  );

  const connectHr = useCallback(async (opts?: { acceptAllDevices?: boolean }) => {
    setHrError('');
    try {
      const info = await hrClientRef.current?.connect(opts);
      if (info) {
        setHrDeviceName(info.deviceName);
        setLastHrDeviceId(info.deviceId);
        setLastHrDeviceName(info.deviceName);
      }
    } catch {
      // status reported via callback
    }
  }, []);

  const reconnectLastHr = useCallback(async () => {
    setHrError('');
    try {
      const info = await hrClientRef.current?.reconnectLast(lastHrDeviceIdRef.current || undefined);
      if (info) {
        setHrDeviceName(info.deviceName);
        setLastHrDeviceId(info.deviceId);
        setLastHrDeviceName(info.deviceName);
        return true;
      }
    } catch {
      // stay quiet on reconnect failure
    }
    return false;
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
      setAvailableMics((prev) =>
        prev.length === inputs.length &&
        prev.every((d, i) => d.deviceId === inputs[i].deviceId && d.label === inputs[i].label)
          ? prev
          : inputs,
      );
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
        const headset = inputs.find(
          (d) => isLikelyBluetoothMic(d.label) && d.deviceId !== 'communications',
        );
        const builtIn = inputs.find(
          (d) => !d.likelyBluetooth && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications',
        );
        const preferredDevice = preferred ? inputs.find((d) => d.deviceId === preferred) : undefined;
        const candidate = opts?.deviceId
          ? (preferredDevice ?? headset ?? builtIn)
          : preferredDevice
            ? preferredDevice
            : (headset ?? builtIn);

        const map = profilesMapRef.current ?? {};
        const preKey = micProfileKey(candidate?.deviceId ?? '', candidate?.label ?? '');
        const preProfile = map[preKey] ?? map.default ?? null;

        const info = await probe.start({
          deviceId: candidate?.deviceId,
          mode: micModeRef.current,
          profile: preProfile,
          neuralClassifier: neuralEnabledRef.current ? neuralClassifierRef.current : null,
        });
        if (neuralEnabledRef.current) {
          void ensureNeuralStarted();
        }
        const unlocked = await refreshMics();

        const matched = unlocked.find(
          (d) =>
            d.label === info.label &&
            d.deviceId !== 'default' &&
            d.deviceId !== 'communications',
        );
        const resolvedId = opts?.deviceId ?? matched?.deviceId ?? candidate?.deviceId ?? '';
        const resolvedKey = micProfileKey(resolvedId, info.label);
        activeMicProfileKeyRef.current = resolvedKey;
        const resolvedProfile = map[resolvedKey] ?? map.default ?? null;
        if (resolvedProfile !== preProfile) {
          probe.setProfile(resolvedProfile);
        }
        setBreathProfile(resolvedProfile);

        if (opts?.deviceId !== undefined) {
          setPreferredMicId(opts.deviceId);
        }

        setActiveTrack(info);
        setMicLabel(info.label);
        const category = micCategoryFromLabel(info.label, isLikelyBluetoothMic(info.label));
        setMicSource(category);
        const nextFingerprint = fingerprintMapRef.current?.[category] ?? null;
        setBreathFingerprint(nextFingerprint);
        probe.setFingerprint(nextFingerprint);
        setMicActive(true);
      } catch {
        setMicActive(false);
        setActiveTrack(null);
        setBreathLiveState(null);
        setBreathDraft(0);
      }
    },
    [refreshMics, ensureNeuralStarted],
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

  const setAcceptExhaleHum = useCallback((on: boolean) => {
    micProbeRef.current?.setAcceptExhaleHum(on);
  }, []);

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
    const key = activeMicProfileKeyRef.current || 'default';
    const nextMap = { ...(profilesMapRef.current ?? {}), [key]: profile };
    if (!nextMap.default) nextMap.default = profile;
    profilesMapRef.current = nextMap;
    setBreathProfile(profile);
    micProbeRef.current?.setProfile(profile);
    persistBreathProfiles(nextMap);
  }, []);

  const clearBreathProfile = useCallback(() => {
    const key = activeMicProfileKeyRef.current || 'default';
    const nextMap = { ...(profilesMapRef.current ?? {}) };
    delete nextMap[key];
    profilesMapRef.current = nextMap;
    const fallback = key !== 'default' ? (nextMap.default ?? null) : null;
    setBreathProfile(fallback);
    micProbeRef.current?.setProfile(fallback);
    persistBreathProfiles(nextMap);
  }, []);

  const saveBreathFingerprint = useCallback((profile: BreathFingerprintProfile) => {
    saveFingerprintProfile(profile);
    fingerprintMapRef.current = { ...(fingerprintMapRef.current ?? {}), [profile.micCategory]: profile };
    setBreathFingerprint(profile);
    micProbeRef.current?.setFingerprint(profile);
  }, []);

  const clearBreathFingerprint = useCallback(() => {
    const category: MicCategory = micSource === 'earbud' ? 'earbud' : 'built-in';
    clearFingerprintProfile(category);
    const nextMap = { ...(fingerprintMapRef.current ?? {}) };
    delete nextMap[category];
    fingerprintMapRef.current = nextMap;
    setBreathFingerprint(null);
    micProbeRef.current?.setFingerprint(null);
  }, [micSource]);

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
      lastHrDeviceName,
      hrError,
      liveBpm,
      hadHrConnection,
      connectHr,
      reconnectLastHr,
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
      setAcceptExhaleHum,
      recalibrateMic,
      flipBreathPolarity,
      breathProfile,
      saveBreathProfile,
      clearBreathProfile,
      breathFingerprint,
      saveBreathFingerprint,
      clearBreathFingerprint,
      neuralEnabled,
      neuralStatus,
      neuralError,
      neuralTopLabel,
      setNeuralEnabled,
      breathMeterEnabled,
      setBreathMeterEnabled,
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
      lastHrDeviceName,
      hrError,
      liveBpm,
      hadHrConnection,
      connectHr,
      reconnectLastHr,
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
      setAcceptExhaleHum,
      recalibrateMic,
      flipBreathPolarity,
      breathProfile,
      saveBreathProfile,
      clearBreathProfile,
      breathFingerprint,
      saveBreathFingerprint,
      clearBreathFingerprint,
      neuralEnabled,
      neuralStatus,
      neuralError,
      neuralTopLabel,
      setNeuralEnabled,
      breathMeterEnabled,
      setBreathMeterEnabled,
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
