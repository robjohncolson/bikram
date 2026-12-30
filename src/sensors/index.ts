export type {
  HrSensorStatus,
  ParsedHeartRatePacket,
  RrStats,
  HeartRateClientCallbacks,
  HeartRateClient,
} from './heartRate';

export {
  isWebBluetoothSupported,
  parseHeartRateMeasurement,
  summarizeRrIntervals,
  createHeartRateClient,
} from './heartRate';

export type {
  BreathProbeMode,
  BreathProbeConfidence,
  BreathPhaseKind,
  BreathLiveState,
  BreathSpectralFeatures,
  CalibrationSample,
  PersonalBreathProfile,
  BreathProbeEvent,
  BreathDetectorFrame,
  AudioInputDevice,
  ActiveTrackInfo,
  BreathDetector,
  MicBreathProbeCallbacks,
  MicBreathProbe,
} from './breathProbe';

export {
  isLikelyBluetoothMic,
  buildPersonalBreathProfile,
  buildProfileFromLabeledSamples,
  classifyWithProfile,
  createBreathDetector,
  listAudioInputs,
  createMicBreathProbe,
} from './breathProbe';

export {
  summarizeHeartRate,
  summarizeBreaths,
  isCueWindowAt,
} from './telemetry';

export type {
  EntropySourceKind,
  FlameForces,
  PhysicalEntropySource,
} from './entropy';

export {
  mixEntropyPool,
  readNormalizedEntropy,
  createPhysicalEntropySource,
} from './entropy';

export type {
  MicSourceKind,
  SensorsContextValue,
} from './SensorsContext';

export {
  SensorsProvider,
  useSensors,
} from './SensorsContext';
