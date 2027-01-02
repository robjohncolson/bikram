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
  BREATH_BAND_COUNT,
  BREATH_BAND_EDGES_HZ,
  VOICED_HARMONICITY_REJECT,
  IMPULSE_CREST_REJECT,
  TIMBRE_NONBREATH_THRESHOLD,
  RUMBLE_FLOOR_DB,
  RUMBLE_MAX_CENTROID_HZ,
  RUMBLE_MAX_HIGHLOW_DB,
  isLikelyBluetoothMic,
  computeBandSpectralFeatures,
  computePitchHarmonicity,
  computeImpulseCrest,
  breathTimbreSimilarity,
  buildPersonalBreathProfile,
  buildProfileFromLabeledSamples,
  classifyWithProfile,
  classifyWithProfileConfidence,
  createBreathDetector,
  finalBreathDetected,
  yamnetVetoesBreath,
  listAudioInputs,
  createMicBreathProbe,
} from './breathProbe';

export type { BreathFingerprintProfile } from './breathFingerprint';
export {
  CALIBRATION_QUIET_SEC,
  CALIBRATION_TOTAL_SEC,
  CALIBRATION_WARMUP_SEC,
  FINGERPRINT_COSINE_MIN,
  buildBreathFingerprintProfile,
  matchBreathFingerprint,
  matchUncalibratedBreath,
  loadFingerprintMap,
  saveFingerprintProfile,
  clearFingerprintProfile,
  fingerprintStatusLabel,
} from './breathFingerprint';

export type {
  NeuralClassifierStatus,
  NeuralAudioCategory,
  NeuralAudioVerdict,
  NeuralBreathClassifier,
} from './neuralBreathClassifier';

export {
  NEURAL_NONBREATH_CONFIDENCE,
  mapYamnetCategoriesToVerdict,
  createNeuralBreathClassifier,
} from './neuralBreathClassifier';
export { detectExhaleHum, humCompatibleWithBreath } from './humDetect';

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
  micProfileKey,
} from './SensorsContext';

export type {
  OneSampleTTestResult,
  WelchTTestResult,
  SessionHrDrift,
  SessionLevelTTest,
  BreathHarmonicFit,
  BreathWaveFitPoint,
  BreathWaveFit,
  PhaseFoldBin,
  PhaseFoldBands,
  PhaseFoldedBreathWave,
  LinearRegressionResult,
  MetricKey,
  PersonalBaselineEstimate,
  PriorRangeSummary,
  MetricDistribution,
  StatsMode,
  ScatterPoint,
  ScatterDataset,
  SetComparisonPoint,
  SetComparisonPair,
} from './statistics';

export {
  erf,
  normalCdf,
  normalPdf,
  studentTPdf,
  studentTCdf,
  studentTTwoSidedP,
  studentTCritical95,
  formatPValue,
  sampleStats,
  oneSampleTTest,
  welchTTest,
  describeSessionHrDrift,
  analyzeSettlingAcrossSessions,
  fitBreathHarmonic,
  computeBreathWaveFit,
  computePhaseFoldedBreathWave,
  computeLinearRegression,
  PERSONAL_NORMAL_MIN_OTHER_SESSIONS,
  computeMetricDistributions,
  buildScatterPair,
  compareRecentVsEarlier,
  extractSetComparisonPairs,
} from './statistics';
