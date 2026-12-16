/**
 * Note stability gate: turns a stream of per-frame pitch estimates into learner-facing
 * microphone feedback (docs/UX.md "Feedback": listening / uncertain / matched / retry).
 *
 * Rules:
 * - silence → 'listening'
 * - unpitched, low confidence, or a pitch that jumps around → 'uncertain'
 * - 'matched' only after ≥ stableMs of CONTINUOUS confident frames within ±toleranceCents of the
 *   target; any off frame (or a gap in the frame stream) restarts the timer
 * - a confident pitch held steady ≥ stableMs but outside tolerance → 'retry'
 * - a pitch an exact octave (or multiple) away within tolerance → 'uncertain': it may be an
 *   octave error of the estimator, so it is never guessed to be a match, nor called wrong
 *
 * There is no failure state: ambiguous input is never reported as wrong.
 * Deterministic: time is supplied by the caller.
 */
import { midiToFrequency } from '../../domain/pitch';
import type { MicFeedback, PitchEstimate } from '../../practice/types';

/**
 * PROVISIONAL thresholds from docs/AUDIO.md ("±25 cents for stable 200 ms").
 * They are NOT measured on real devices yet; see docs/testing/MIC_MEASUREMENT_PROTOCOL.md.
 * Do not enable microphone feedback by default until that protocol has been run.
 */
export const PROVISIONAL_THRESHOLDS = Object.freeze({ toleranceCents: 25, stableMs: 200 });

/** Default minimum estimator confidence for a frame to count as a confident pitch. */
export const DEFAULT_MIN_CONFIDENCE = 0.85;

/** A frame further than this from the start of the current steady run counts as a jump. */
export const DEFAULT_JUMP_CENTS = 50;

/** A gap between frames longer than this breaks continuity (e.g. a throttled background tab). */
export const DEFAULT_MAX_FRAME_GAP_MS = 100;

/**
 * Signed distance in cents from `freq` to the equal-tempered pitch of `targetMidi`
 * (positive = sharp). Non-positive or non-finite frequencies yield NaN.
 */
export function centsBetween(freq: number, targetMidi: number): number {
  if (!(freq > 0) || !Number.isFinite(freq)) return Number.NaN;
  return 1200 * Math.log2(freq / midiToFrequency(targetMidi));
}

export interface NoteStabilityGateOptions {
  targetMidi: number;
  /** In-tune window, ± cents. Default 25 (provisional). */
  toleranceCents?: number;
  /** Continuous time required to report matched / retry, ms. Default 200 (provisional). */
  stableMs?: number;
  /** Minimum estimator confidence. Default 0.85. */
  minConfidence?: number;
  /** Max drift within a steady off-target run before it counts as a jump, cents. Default 50. */
  jumpCents?: number;
  /** Max gap between frames that still counts as continuous, ms. Default 100. */
  maxFrameGapMs?: number;
}

type RunKind = 'in' | 'out';

/** Stateful gate over a stream of PitchEstimates for one target note. */
export class NoteStabilityGate {
  readonly targetMidi: number;
  readonly toleranceCents: number;
  readonly stableMs: number;
  readonly minConfidence: number;
  readonly jumpCents: number;
  readonly maxFrameGapMs: number;

  private runKind: RunKind | null = null;
  private runStartMs = 0;
  private runRefFreq = 0;
  private lastTimeMs: number | null = null;

  constructor(opts: NoteStabilityGateOptions) {
    this.targetMidi = opts.targetMidi;
    this.toleranceCents = opts.toleranceCents ?? PROVISIONAL_THRESHOLDS.toleranceCents;
    this.stableMs = opts.stableMs ?? PROVISIONAL_THRESHOLDS.stableMs;
    this.minConfidence = opts.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
    this.jumpCents = opts.jumpCents ?? DEFAULT_JUMP_CENTS;
    this.maxFrameGapMs = opts.maxFrameGapMs ?? DEFAULT_MAX_FRAME_GAP_MS;
  }

  /** Forget any partial run (call when the target or attempt changes). */
  reset(): void {
    this.runKind = null;
    this.runStartMs = 0;
    this.runRefFreq = 0;
    this.lastTimeMs = null;
  }

  /** Feed one frame estimate taken at `timeMs` (monotonic ms) and get the feedback to show. */
  push(est: PitchEstimate, timeMs: number): MicFeedback {
    if (!Number.isFinite(timeMs)) {
      // An invalid timestamp cannot prove continuity: drop the run so it cannot poison later frames.
      this.reset();
      return est.kind === 'silence' ? 'listening' : 'uncertain';
    }
    const previousTime = this.lastTimeMs;
    this.lastTimeMs = timeMs;
    if (previousTime !== null && (timeMs < previousTime || timeMs - previousTime > this.maxFrameGapMs)) {
      this.runKind = null; // continuity broken
    }

    if (est.kind === 'silence') {
      this.runKind = null;
      return 'listening';
    }
    const freq = est.frequency;
    if (est.kind !== 'pitched' || freq === null || !(est.confidence >= this.minConfidence)) {
      this.runKind = null;
      return 'uncertain';
    }
    const cents = centsBetween(freq, this.targetMidi);
    if (!Number.isFinite(cents)) {
      this.runKind = null;
      return 'uncertain';
    }

    if (Math.abs(cents) <= this.toleranceCents) {
      if (this.runKind !== 'in') this.startRun('in', timeMs, freq);
      return timeMs - this.runStartMs >= this.stableMs ? 'matched' : 'listening';
    }

    if (this.isOctaveAway(cents)) {
      this.runKind = null;
      return 'uncertain';
    }

    // Confident but off target: only call it 'retry' once it is held steadily.
    if (this.runKind !== 'out' || Math.abs(1200 * Math.log2(freq / this.runRefFreq)) > this.jumpCents) {
      this.startRun('out', timeMs, freq);
    }
    return timeMs - this.runStartMs >= this.stableMs ? 'retry' : 'uncertain';
  }

  private startRun(kind: RunKind, timeMs: number, freq: number): void {
    this.runKind = kind;
    this.runStartMs = timeMs;
    this.runRefFreq = freq;
  }

  /** Within tolerance of a non-zero whole number of octaves from the target. */
  private isOctaveAway(cents: number): boolean {
    const octaves = Math.round(cents / 1200);
    return octaves !== 0 && Math.abs(cents - octaves * 1200) <= this.toleranceCents;
  }
}
