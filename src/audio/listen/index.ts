/**
 * Listening engine (L1): hears the learner's guitar — strums, single notes, chords — on device.
 * See docs/adr/0015-listening-engine.md. Accuracy is measured on SYNTHETIC audio only
 * (docs/testing/LISTENING_SYNTHETIC_RESULTS.md); real-guitar accuracy is NOT YET MEASURED.
 * Required UI label: LISTENING_LABEL. The manual practice path must stay available.
 */
export const LISTENING_LABEL = 'Listening — tested on synthetic audio; real-guitar accuracy not yet measured';

export { createListener, type Listener, type ListenerOptions } from './listener';
export type {
  ListenEvent,
  OnsetEvent,
  ChordEvent,
  NoteEvent,
  TuningEvent,
  LevelEvent,
  SilenceEvent,
  ErrorEvent,
  ListenErrorReason,
  OnsetKind,
} from './types';
export {
  verifyFrame,
  verifySpectrum,
  identifyFrame,
  identifySpectrum,
  nearNeighbors,
  stringMidis,
  DEFAULT_THRESHOLDS,
  type ChordVerification,
  type StringVerdict,
  type StringStatus,
  type OverallVerdict,
  type UncertainReason,
  type Identification,
  type IdentifyCandidate,
  type VerifyThresholds,
} from './chord';
export { ListenerCore, DEFAULT_CORE_CONFIG, type CoreConfig } from './core';
export { AudioCapture, type CaptureStartResult, type CaptureStopReason, type CaptureDeps } from './capture';
export { Tuner, nearestString, type TunerReading, type TunerOptions } from './tuner';
export { estimateTuning, TuningTracker } from './tuning';
export {
  personalModelLabel,
  getActivePersonalModel,
  setActivePersonalModel,
  onActivePersonalModel,
  type PersonalModel,
  type PersonalMetrics,
  type PersonalOpinion,
} from './personal';
