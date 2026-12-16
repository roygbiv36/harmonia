/**
 * Single-note pitch estimation with the YIN algorithm (de Cheveigné & Kawahara, 2002).
 *
 * Steps: (1) silence gate on RMS, (2) difference function, (3) cumulative mean normalised
 * difference (CMND), (4) absolute threshold — first dip under the threshold, then descend to
 * its local minimum, (5) parabolic interpolation around that minimum.
 *
 * Pure and deterministic. Monophonic only: this is NOT a chord recogniser.
 */
import type { PitchEstimate } from '../../practice/types';

export interface DetectPitchOptions {
  /** Lowest detectable frequency, Hz. Default 70 (below low E2 ≈ 82.4 Hz). */
  minFrequency?: number;
  /** Highest detectable frequency, Hz. Default 1000. */
  maxFrequency?: number;
  /** YIN absolute threshold on the CMND. Default 0.12. */
  threshold?: number;
  /** Frames with RMS below this level are reported as silence. Default 0.01. */
  silenceRms?: number;
}

export const YIN_DEFAULTS = {
  minFrequency: 70,
  maxFrequency: 1000,
  threshold: 0.12,
  silenceRms: 0.01,
} as const;

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Root-mean-square level of a frame. */
export function frameRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i]!;
    sum += v * v;
  }
  return Math.sqrt(sum / frame.length);
}

/**
 * Estimate the fundamental frequency of one analysis frame.
 *
 * - RMS below `silenceRms` → `{ kind: 'silence', frequency: null, confidence: 0 }`.
 * - No CMND dip under `threshold` in the lag range → `{ kind: 'unpitched', frequency: null }`
 *   with confidence = 1 − (lowest CMND seen), which is necessarily < 1 − threshold.
 * - Otherwise `{ kind: 'pitched' }` with confidence = 1 − CMND at the chosen lag, clamped to 0..1.
 *
 * The integration window is `frame.length − maxLag` so every lag compares the same number of
 * samples. A 2048-sample frame at 44.1/48 kHz covers lags down to 70 Hz.
 */
export function detectPitch(
  frame: Float32Array,
  sampleRate: number,
  opts: DetectPitchOptions = {},
): PitchEstimate {
  const minFrequency = opts.minFrequency ?? YIN_DEFAULTS.minFrequency;
  const maxFrequency = opts.maxFrequency ?? YIN_DEFAULTS.maxFrequency;
  const threshold = opts.threshold ?? YIN_DEFAULTS.threshold;
  const silenceRms = opts.silenceRms ?? YIN_DEFAULTS.silenceRms;

  const rms = frameRms(frame);
  if (!(rms >= silenceRms)) {
    return { frequency: null, confidence: 0, rms, kind: 'silence' };
  }
  if (!(sampleRate > 0)) {
    return { frequency: null, confidence: 0, rms, kind: 'unpitched' };
  }

  const n = frame.length;
  // Lag range. Keep at least half the frame as integration window.
  const maxLag = Math.min(Math.ceil(sampleRate / minFrequency), Math.floor(n / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / maxFrequency));
  if (maxLag <= minLag + 1) {
    return { frequency: null, confidence: 0, rms, kind: 'unpitched' };
  }
  const window = n - maxLag;

  // (2) Difference function d(τ) for τ = 1..maxLag (index 0 unused).
  const diff = new Float64Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let j = 0; j < window; j++) {
      const delta = frame[j]! - frame[j + tau]!;
      sum += delta * delta;
    }
    diff[tau] = sum;
  }

  // (3) Cumulative mean normalised difference d'(τ) = d(τ) · τ / Σ_{k=1..τ} d(k).
  const cmnd = new Float64Array(maxLag + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    running += diff[tau]!;
    cmnd[tau] = running > 0 ? (diff[tau]! * tau) / running : 1;
  }

  // (4) Absolute threshold: first lag under threshold, then follow it down to the local minimum.
  let chosen = -1;
  let lowest = Infinity;
  for (let tau = minLag; tau <= maxLag; tau++) {
    const v = cmnd[tau]!;
    if (v < lowest) lowest = v;
    if (v < threshold) {
      while (tau + 1 <= maxLag && cmnd[tau + 1]! < cmnd[tau]!) tau++;
      chosen = tau;
      break;
    }
  }

  if (chosen < 0) {
    return { frequency: null, confidence: clamp01(1 - lowest), rms, kind: 'unpitched' };
  }

  // (5) Parabolic interpolation around the chosen lag, on the raw difference function (as in
  // the original paper) to avoid the small bias the CMND normalisation introduces.
  let refinedLag = chosen;
  if (chosen > 1 && chosen < maxLag) {
    const a = diff[chosen - 1]!;
    const b = diff[chosen]!;
    const c = diff[chosen + 1]!;
    const denom = a - 2 * b + c;
    if (denom > 0) {
      const shift = (0.5 * (a - c)) / denom;
      if (Math.abs(shift) < 1) refinedLag = chosen + shift;
    }
  }

  const frequency = sampleRate / refinedLag;
  const confidence = clamp01(1 - cmnd[chosen]!);
  if (frequency < minFrequency * 0.97 || frequency > maxFrequency * 1.03) {
    return { frequency: null, confidence, rms, kind: 'unpitched' };
  }
  return { frequency, confidence, rms, kind: 'pitched' };
}
