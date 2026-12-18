/**
 * Listening engine event contracts (for the UI, L2).
 *
 * All `time` values are seconds on the listener's AudioContext clock (the capture context). Use
 * `Listener.toPerformanceTime()` to map them to performance.now() milliseconds when the UI's own
 * audio runs on a different context.
 */
import type { Identification, OverallVerdict, StringVerdict } from './chord';
import type { TunerReading } from './tuner';
import type { PersonalOpinion } from './personal/fusion';

export type OnsetKind = 'strum' | 'pluck';

export interface OnsetEvent {
  type: 'onset';
  /** Estimated time the first string was struck. */
  time: number;
  kind: OnsetKind;
  /** Number of string attacks detected in this strum (1 for a pluck). */
  attacks: number;
}

export interface ChordEvent {
  type: 'chord';
  /** Onset time of the strum this verdict is about (same as the matching OnsetEvent.time). */
  time: number;
  /** Kind of the onset that triggered this analysis. A 'pluck' verdict judges a single note
   *  against a whole chord and is usually not what the UI wants to show. */
  kind: OnsetKind;
  /** Overall verdict against the expectation, or null when no expectation is set. */
  verdict: OverallVerdict | null;
  /** Per-string verdicts (empty when no expectation is set). */
  perString: StringVerdict[];
  /** Closed-set identification over the candidate set (absent when identification is disabled). */
  identified?: Identification;
  /** Tuning offset used for this analysis, cents. */
  tuningCents: number;
  /** End of the analysed audio window (listener clock). */
  analysisEnd: number;
  /** Main-thread compute time for this analysis, ms. */
  computeMs: number;
  /** Id of the voicing the verdict refers to, or null. */
  expectedId: string | null;
  /**
   * Strum feature vector for the personal model (personal/features.ts), only when the core runs with
   * `emitFeatures` (calibration). Numbers only: never audio.
   */
  features?: number[];
  /**
   * Present when a personal model is active (ADR 0019): its opinion and what the fusion did. `verdict` and
   * `identified` above are then the FUSED results; `personal.dspVerdict` / `personal.dspBest` are the DSP's alone.
   */
  personal?: PersonalOpinion;
}

export interface NoteEvent {
  type: 'note';
  /** Onset time of the pluck. */
  time: number;
  /** Nearest equal-tempered MIDI note (A440, not tuning-corrected). */
  midi: number;
  /** Deviation from that note, cents (positive = sharp). */
  cents: number;
  /** Estimated frequency, Hz. */
  frequency: number;
  /** YIN confidence 0…1. */
  confidence: number;
  /** Tuner mode only: nearest string, its cents and the stable flag. */
  tuner?: TunerReading;
}

export interface TuningEvent {
  type: 'tuning';
  /** Session estimate of the guitar's global offset from A440, cents. */
  offsetCents: number;
}

export interface LevelEvent {
  type: 'level';
  time: number;
  /** Peak frame RMS over the last interval (linear, 0…1). */
  rms: number;
}

export interface SilenceEvent {
  type: 'silence';
  /** Time the sound fell back to the noise floor. */
  time: number;
}

/** Why listening could not start or stopped unexpectedly. The UI should offer the manual path. */
export type ListenErrorReason =
  | 'denied'
  | 'unavailable'
  | 'insecure-context'
  | 'track-ended'
  | 'interrupted'
  | 'hidden';

export interface ErrorEvent {
  type: 'error';
  reason: ListenErrorReason;
}

export type ListenEvent = OnsetEvent | ChordEvent | NoteEvent | TuningEvent | LevelEvent | SilenceEvent | ErrorEvent;
