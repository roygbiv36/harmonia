/** Optional single-note microphone pipeline (M4). Monophonic only — no chord recognition. */
export { detectPitch, frameRms, YIN_DEFAULTS, type DetectPitchOptions } from './yin';
export {
  centsBetween,
  NoteStabilityGate,
  PROVISIONAL_THRESHOLDS,
  DEFAULT_MIN_CONFIDENCE,
  DEFAULT_JUMP_CENTS,
  DEFAULT_MAX_FRAME_GAP_MS,
  type NoteStabilityGateOptions,
} from './stability';
export {
  MicAdapter,
  MIC_CONSTRAINTS,
  MIC_FFT_SIZE,
  classifyMicError,
  type MicAdapterDeps,
  type MicStartOptions,
  type MicStartResult,
  type MicStopReason,
} from './micAdapter';
