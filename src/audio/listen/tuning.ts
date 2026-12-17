/**
 * Global tuning offset (cents) from stable spectral peaks, and a running session estimate.
 *
 * Each strong peak between ~70 and 700 Hz (mostly fundamentals, octaves and twelfths, which sit
 * within 2 cents of equal temperament) gives a deviation from the nearest equal-tempered pitch,
 * folded to (−50, 50]. A circular kernel histogram (σ = 5 cents) picks the dominant deviation;
 * the estimate is the weighted mean of deviations within ±12 cents of the mode. A guitar tuned
 * uniformly 20 cents flat therefore reads −20 and every note template is shifted to match.
 *
 * Limits: offsets beyond ±50 cents alias to the neighbouring semitone (inherent: a guitar a
 * quarter-tone off is ambiguous). The 5th and 7th harmonics (−14 / −31 cents) add small side
 * bumps; restricting to ≤ 700 Hz and amplitude weighting keeps them minor.
 */
import type { Spectrum } from './analysis';

export interface TuningEstimate {
  /** Offset from A440 equal temperament, cents (positive = sharp). */
  cents: number;
  /** Share of peak weight within ±12 cents of the estimate, 0..1. */
  confidence: number;
  /** Number of peaks used. */
  peaks: number;
}

export interface SpectralPeak {
  freq: number;
  amp: number;
}

/** Local maxima of the amplitude spectrum within [fLo, fHi] above `relFloor` × local median. */
export function findPeaks(s: Spectrum, fLo: number, fHi: number, relFloor = 4): SpectralPeak[] {
  const { amp, binHz } = s;
  const a = Math.max(2, Math.floor(fLo / binHz));
  const z = Math.min(amp.length - 3, Math.ceil(fHi / binHz));
  const peaks: SpectralPeak[] = [];
  let globalMax = 0;
  for (let b = a; b <= z; b++) globalMax = Math.max(globalMax, amp[b]!);
  if (globalMax <= 0) return peaks;
  // Local floor: mean of a ±25-bin neighbourhood (cheap stand-in for a median).
  for (let b = a; b <= z; b++) {
    const v = amp[b]!;
    if (!(v > amp[b - 1]! && v >= amp[b + 1]! && v > amp[b - 2]! && v >= amp[b + 2]!)) continue;
    if (v < globalMax * 1e-3) continue;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(1, b - 25); j <= Math.min(amp.length - 1, b + 25); j++) {
      sum += amp[j]!;
      count++;
    }
    const floor = sum / count;
    if (v < relFloor * floor) continue;
    // Parabolic interpolation on log amplitude.
    const l = Math.log(amp[b - 1]! + 1e-20);
    const c = Math.log(v + 1e-20);
    const r = Math.log(amp[b + 1]! + 1e-20);
    const denom = l - 2 * c + r;
    const shift = denom < 0 ? (0.5 * (l - r)) / denom : 0;
    peaks.push({ freq: (b + Math.max(-0.5, Math.min(0.5, shift))) * binHz, amp: v });
  }
  return peaks;
}

/** Deviation of a frequency from the nearest equal-tempered pitch, cents in (−50, 50]. */
export function etDeviationCents(freq: number): number {
  const midi = 69 + 12 * Math.log2(freq / 440);
  let d = (midi - Math.round(midi)) * 100;
  if (d <= -50) d += 100;
  return d;
}

/** Estimate the global tuning offset of the spectrum. */
export function estimateTuning(s: Spectrum): TuningEstimate {
  const peaks = findPeaks(s, 70, 700).sort((p, q) => q.amp - p.amp).slice(0, 24);
  if (peaks.length < 2) return { cents: 0, confidence: 0, peaks: peaks.length };
  const devs = peaks.map((p) => etDeviationCents(p.freq));
  const ws = peaks.map((p) => Math.sqrt(p.amp));
  let bestC = 0;
  let bestScore = -1;
  for (let c = -50; c < 50; c += 1) {
    let score = 0;
    for (let i = 0; i < devs.length; i++) {
      let d = devs[i]! - c;
      if (d > 50) d -= 100;
      if (d <= -50) d += 100;
      score += ws[i]! * Math.exp(-(d * d) / (2 * 25));
    }
    if (score > bestScore) {
      bestScore = score;
      bestC = c;
    }
  }
  let sw = 0;
  let sd = 0;
  let total = 0;
  for (let i = 0; i < devs.length; i++) {
    let d = devs[i]! - bestC;
    if (d > 50) d -= 100;
    if (d <= -50) d += 100;
    total += ws[i]!;
    if (Math.abs(d) <= 12) {
      sw += ws[i]!;
      sd += ws[i]! * d;
    }
  }
  let cents = sw > 0 ? bestC + sd / sw : bestC;
  if (cents > 50) cents -= 100;
  if (cents <= -50) cents += 100;
  return { cents, confidence: total > 0 ? sw / total : 0, peaks: peaks.length };
}

/**
 * Running session tuning estimate: median of recent confident per-analysis estimates. The guitar's
 * global tuning is stable over a session, so the median of several strums is far more reliable
 * than one strum.
 */
export class TuningTracker {
  private readonly values: number[] = [];
  constructor(
    private readonly capacity = 9,
    private readonly minConfidence = 0.5,
  ) {}

  /** Add an estimate; returns true when it was accepted. */
  push(e: TuningEstimate): boolean {
    if (!(e.confidence >= this.minConfidence) || !Number.isFinite(e.cents)) return false;
    this.values.push(e.cents);
    if (this.values.length > this.capacity) this.values.shift();
    return true;
  }

  get count(): number {
    return this.values.length;
  }

  /** Median of accepted estimates, or null with fewer than `min` of them. */
  current(min = 3): number | null {
    if (this.values.length < min) return null;
    const s = [...this.values].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }

  reset(): void {
    this.values.length = 0;
  }
}
