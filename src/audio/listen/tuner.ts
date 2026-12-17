/**
 * Tuner: single-note pitch (YIN from ../mic) → nearest open string, cents and a stable flag.
 *
 * Pure: feed frames (≥ 2048 samples at 44.1/48 kHz so E2 fits the YIN lag range) with a monotonic
 * time in ms. `stable` turns on once the pitch has stayed within ±stableCents of its own running
 * median for stableMs, so the needle can be trusted ("hold the note").
 */
import type { PitchEstimate } from '../../practice/types';
import { STANDARD_TUNING, midiToFrequency } from '../../domain/pitch';
import { detectPitch } from '../mic/yin';

export interface TunerReading {
  /** Detected frequency, Hz. */
  frequency: number;
  /** Nearest equal-tempered note. */
  midi: number;
  /** Deviation from `midi`, cents. */
  noteCents: number;
  /** Nearest open string (0 = low E … 5 = high E). */
  string: number;
  /** That string's open MIDI note. */
  stringMidi: number;
  /** Deviation from the open string, cents (can be large when far from any string). */
  stringCents: number;
  confidence: number;
  /** Pitch has held steady for `stableMs`. */
  stable: boolean;
}

export interface TunerOptions {
  /** Open-string MIDI notes, low to high. Default standard tuning. */
  openMidi?: readonly number[];
  /** Reference A4, Hz. Default 440. */
  a4?: number;
  minConfidence?: number;
  stableCents?: number;
  stableMs?: number;
  /** Max time between frames that still counts as continuous, ms. */
  maxGapMs?: number;
}

/** Nearest open string to a frequency (by cents), with its deviation. */
export function nearestString(
  frequency: number,
  openMidi: readonly number[] = STANDARD_TUNING.openMidi,
  a4 = 440,
): { string: number; stringMidi: number; cents: number } {
  let best = { string: 0, stringMidi: openMidi[0] ?? 40, cents: Infinity };
  openMidi.forEach((m, i) => {
    const cents = 1200 * Math.log2(frequency / (midiToFrequency(m) * (a4 / 440)));
    if (Math.abs(cents) < Math.abs(best.cents)) best = { string: i, stringMidi: m, cents };
  });
  return best;
}

export class Tuner {
  private readonly opts: Required<TunerOptions>;
  private history: Array<{ t: number; cents: number }> = [];
  private lastT: number | null = null;
  private stableSince: number | null = null;

  constructor(opts: TunerOptions = {}) {
    this.opts = {
      openMidi: opts.openMidi ?? STANDARD_TUNING.openMidi,
      a4: opts.a4 ?? 440,
      minConfidence: opts.minConfidence ?? 0.85,
      stableCents: opts.stableCents ?? 4,
      stableMs: opts.stableMs ?? 300,
      maxGapMs: opts.maxGapMs ?? 150,
    };
  }

  reset(): void {
    this.history = [];
    this.lastT = null;
    this.stableSince = null;
  }

  /** Analyse one frame. Returns null for silence / unpitched / low confidence (stability resets). */
  pushFrame(frame: Float32Array, sampleRate: number, timeMs: number): TunerReading | null {
    return this.pushEstimate(detectPitch(frame, sampleRate), timeMs);
  }

  /** Feed an existing pitch estimate (e.g. from MicAdapter). */
  pushEstimate(est: PitchEstimate, timeMs: number): TunerReading | null {
    const gap = this.lastT === null ? 0 : timeMs - this.lastT;
    this.lastT = timeMs;
    if (est.kind !== 'pitched' || est.frequency === null || est.confidence < this.opts.minConfidence) {
      this.reset();
      return null;
    }
    if (gap < 0 || gap > this.opts.maxGapMs) {
      this.history = [];
      this.stableSince = null;
    }
    const f = est.frequency;
    const exact = 69 + 12 * Math.log2(f / this.opts.a4);
    const midi = Math.round(exact);
    const near = nearestString(f, this.opts.openMidi, this.opts.a4);
    // Stability on absolute pitch (cents re A4), robust to a note change.
    const abs = exact * 100;
    this.history.push({ t: timeMs, cents: abs });
    while (this.history.length && this.history[0]!.t < timeMs - this.opts.stableMs * 2) this.history.shift();
    const sorted = this.history.map((h) => h.cents).sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1]!;
    if (Math.abs(abs - median) > this.opts.stableCents) {
      this.stableSince = null;
      this.history = [{ t: timeMs, cents: abs }];
    } else if (this.stableSince === null) {
      this.stableSince = this.history[0]!.t;
    }
    const stable = this.stableSince !== null && timeMs - this.stableSince >= this.opts.stableMs;
    return {
      frequency: f,
      midi,
      noteCents: (exact - midi) * 100,
      string: near.string,
      stringMidi: near.stringMidi,
      stringCents: near.cents,
      confidence: est.confidence,
      stable,
    };
  }
}
