/** Breath pacer engine — the only import surface for views. */
export {
  BPM_MIN,
  BPM_MAX,
  BEATS_MIN,
  BEATS_MAX,
  PACER_DEFAULTS,
  PACER_PRESETS,
  clampSettings,
  beatSeconds,
  phaseSeconds,
  breathsPerMinute,
  beatsForSeconds,
  breathPhaseFromBeat,
} from './timing';
export type { PacerSettings, PacerPreset, BreathCue } from './timing';
export { CLOSING_LINE, CLOSING_SECONDS, announceText, buildPoseTrack, buildClassTrack, coachingMaterial, cueLayer, walkInSteps, segmentAtBeat, phaseAtBeat, nextSpokenCue, cueWhen, classMinutes } from './cues';
export { DEFAULT_BAR_BEATS, poseBarBeats, breathBeats, quantizeBeats, poseGridSeconds } from './grid';
export type { CueKind, CueEvent, CueLayer, CueOptions, PoseTrack, SegmentPosition, SegSpan } from './cues';
export { figurePlan, figureFrameAt, figurePoseAt, frameForPose, poseAt, planEndMotion, planEnd, segmentTimeline } from './figure';
export { tempoOf } from './tempo';
export type { Tempo, TempoKind } from './tempo';
export type {
  FigurePlan,
  FigurePlanOptions,
  FigureMove,
  FigureSegment,
  FigureClock,
  FigureFrame,
  FrameStep,
  FigurePose,
  StepBlend,
} from './figure';
export { speechSupported, watchVoices, speak, stopSpeaking, unlockSpeech } from './voice';
export type { VoiceChoice, SpeakOptions } from './voice';
export { createWakeLock, wakeLockSupported } from './wakelock';
export type { WakeLock } from './wakelock';
export { collectCueTexts } from './cue-script';
export { clipsAvailable, clipFor, clipUrls, clipSeconds, unlockClips, playClip, stopClips, silenceVoice } from './clips';
export {
  FULL_CLASS,
  SHORT_CLASS,
  PROGRAMS,
  sequenceFromProgram,
  ladderProgram,
  programById,
  firstSetOnly,
  programPoses,
  programSeconds,
  programMinutes,
} from './programs';
export type { ClassProgram, ProgramItem } from './programs';
export { compileClassTimeline, snapshotAt, segmentAtGlobalSec, breathStartAt } from './timeline';
export type {
  ClassTimeline,
  TimelinePose,
  TimelineSegment,
  TimelineEvent,
  TimelineEventKind,
  CompileTimelineOptions,
  ClassSnapshot,
} from './timeline';
export { createClassAudioEngine, DEFAULT_AUDIO_PREFS } from './audioEngine';
export type {
  AudioEngineState,
  AudioPrefs,
  BreathAudioStyle,
  ClassAudioEngine,
  ClassAudioEngineOptions,
  CueToneKind,
} from './audioEngine';
export { validateOverrides, detectTimelineOverlaps } from './overrides';
export type {
  SegmentOverride,
  CueOverride,
  AddedCue,
  PoseTimelineOverride,
  TimelineOverrides,
  TimelineOverlap,
} from './overrides';
export {
  HEART_PACE_WINDOW,
  HEART_PACE_MIN_PHASE_SEC,
  HEART_PACE_MAX_PHASE_SEC,
  HEART_PACE_STALE_MS,
  createHeartPaceTracker,
} from './heartPace';
export type {
  HeartBeatsPerPhase,
  PaceMode,
  HeartPhaseEstimate,
  HeartPacePacket,
  HeartPaceTracker,
} from './heartPace';
export {
  PRANAYAMA_STYLES,
  pranayamaMeta,
  buildNadiSteps,
  buildPranayamaSteps,
  nadiSnapshotAt,
  pranayamaSnapshotAt,
} from './nadiShodhana';
export type {
  PranayamaKind,
  PranayamaStyleMeta,
  NadiPhase,
  NadiNostril,
  NadiStep,
  NadiCycleConfig,
  NadiSnapshot,
} from './nadiShodhana';
export {
  NADI_DEFAULT_TARGET_ROUNDS,
  NADI_MIN_TARGET_ROUNDS,
  NADI_SOFT_CAP_ROUNDS,
  createNadiProgressionState,
  completionsNeededToGrow,
  completedNadiRoundsAt,
  recordNadiOutcome,
} from './nadiProgression';
export type {
  NadiProgressionState,
  NadiOutcomeResult,
} from './nadiProgression';
export {
  NADI_CLOSING_HAPTIC,
  hapticsSupported,
  nadiHapticPattern,
  vibratePattern,
  syncMediaSession,
} from './haptics';
export type { MediaSessionOptions } from './haptics';
export {
  DUB_ROOT_HZ,
  DUB_432_SCALE_HZ,
  DUB_HOLD_HARMONIC_RATIOS,
  dubStepEvents,
  createDubSynth,
} from './dubSynth';
export type {
  DubPhase,
  DubNostril,
  DubStepEvent,
  DubSynthState,
  DubSynth,
} from './dubSynth';
export {
  STAR_VOICE_TYPES,
  PERCUSSION_VOICES,
  STAR_LINK_DIST_PX,
  MAX_VOICES_PER_STEP,
  clampCycleBeats,
  assignStarVoices,
  starStepTriggers,
} from './starOrchestra';
export type {
  StarVoiceType,
  StarVoiceInput,
  AssignedStarVoice,
  StarStepTrigger,
} from './starOrchestra';
export {
  WALK_BEATS_PER_BREATH,
  WALK_DEFAULT_BEATS,
  isWalkBeatsPerBreath,
  walkBeatRatioLabel,
  walkPhaseSec,
} from './walkPace';
export type { WalkBeatsPerBreath } from './walkPace';
export { createUjjayiEngine } from './ujjayiEngine';
export type { UjjayiEngine, UjjayiEngineState, UjjayiMixer } from './ujjayiEngine';
export {
  applySongArcEvent,
  createSongArcState,
  songStageLabel,
} from './songArc';
export type { SongArcState, SongStage } from './songArc';
export {
  SOUNDSCAPE_IDS,
  isSoundscapeId,
  isSoundscapePref,
  migrateSoundscapeId,
  migrateSoundscapePref,
  nextSwapSoundscape,
  resolveSessionSoundscape,
  soundscapeLabel,
  soundscapeUsesHum,
} from './soundscape';
export type { SoundscapeId, SoundscapePref } from './soundscape';
export {
  BARITONE_HARMONY_MAX_HZ,
  BARITONE_HARMONY_MIN_HZ,
  baritoneCloseHarmony,
  foldHzIntoBaritone,
  lowVocalChopHz,
} from './harmony';
export type { BaritoneHarmony } from './harmony';
