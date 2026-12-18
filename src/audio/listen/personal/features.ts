/**
 * Feature vector for the personal chord model (docs/adr/0019-personal-model-and-voice.md).
 *
 * One vector per strum, computed from the same analysis spectrum the DSP verifier uses (the 170 ms window after
 * the strum settles), so it costs almost nothing extra. Layout (FEATURE_SIZE = 77):
 *
 *   [0, 49)   salience, one bin per semitone, MIDI 40–88, at the tuning-corrected pitch; harmonic sum of the
 *             whitened spectrum (analysis.ts harmonicSum), normalised to max 1 (so it does not depend on gain)
 *   [49, 61)  chroma: salience summed per pitch class, normalised to max 1
 *   [61, 67)  per-string evidence: for each string (low E … high E), the strongest salience over frets 0–4
 *   [67, 73)  per-string position: the salience-weighted fret (0–4) on that string, / 4
 *   [73, 77)  spectral summary: log level, log centroid, flatness, salience sparsity
 *
 * Everything after the salience is DERIVED from the salience and the summary (deriveFeatures), so augmentation can
 * work on the salience (tuning shift, string drop, noise) and re-derive the rest consistently. Pure, deterministic.
 */
import { harmonicSum, noteFrequency, type Spectrum } from '../analysis';

/** Bump when the layout or the computation changes: models trained on another version are not used. */
export const FEATURE_VERSION = 1;

export const SALIENCE_LO = 40;
export const SALIENCE_HI = 88;
export const SALIENCE_BINS = SALIENCE_HI - SALIENCE_LO + 1; // 49
export const CHROMA_OFFSET = SALIENCE_BINS; // 49
export const STRING_MAX_OFFSET = CHROMA_OFFSET + 12; // 61
export const STRING_POS_OFFSET = STRING_MAX_OFFSET + 6; // 67
export const SUMMARY_OFFSET = STRING_POS_OFFSET + 6; // 73
export const SUMMARY_SIZE = 4;
export const FEATURE_SIZE = SUMMARY_OFFSET + SUMMARY_SIZE; // 77

/** Open strings, standard tuning (low E first). */
const OPEN = [40, 45, 50, 55, 59, 64] as const;
const STRING_FRETS = 4;
const PARTIALS = 6;

/** Index of the level feature inside the vector (gain augmentation shifts it). */
export const LEVEL_INDEX = SUMMARY_OFFSET;
/** Level feature = (log10(rms) + 4) / 4, i.e. 0 at −80 dBFS, 1 at 0 dBFS. */
export function levelFeature(rms: number): number {
  const v = (Math.log10(Math.max(rms, 1e-6)) + 4) / 4;
  return Math.max(0, Math.min(1.25, v));
}

/** Raw salience (unnormalised) per semitone bin. */
function rawSalience(s: Spectrum, tuningCents: number): Float64Array {
  const out = new Float64Array(SALIENCE_BINS);
  for (let i = 0; i < SALIENCE_BINS; i++) out[i] = harmonicSum(s, noteFrequency(SALIENCE_LO + i, tuningCents), PARTIALS);
  return out;
}

/** Centroid and flatness of the amplitude spectrum over 60 Hz–5 kHz. */
function spectralShape(s: Spectrum): { centroid: number; flatness: number } {
  const lo = Math.max(1, Math.floor(60 / s.binHz));
  const hi = Math.min(s.amp.length - 1, Math.ceil(5000 / s.binHz));
  let sum = 0;
  let wsum = 0;
  let logSum = 0;
  let n = 0;
  for (let k = lo; k <= hi; k++) {
    const a = s.amp[k]!;
    sum += a;
    wsum += a * k * s.binHz;
    logSum += Math.log(a + 1e-12);
    n++;
  }
  if (!(sum > 0) || n === 0) return { centroid: 0, flatness: 1 };
  const centroid = wsum / sum;
  const flatness = Math.exp(logSum / n) / (sum / n);
  return { centroid, flatness: Math.max(0, Math.min(1, flatness)) };
}

/**
 * Build the derived parts (chroma, per-string evidence and position, sparsity) into `out` from the salience in
 * out[0, SALIENCE_BINS). The level, centroid and flatness summary entries must already be set.
 */
export function deriveFeatures(out: Float32Array | Float64Array | number[]): void {
  // Chroma.
  const chroma = new Float64Array(12);
  let total = 0;
  for (let i = 0; i < SALIENCE_BINS; i++) {
    const v = out[i]!;
    chroma[(SALIENCE_LO + i) % 12]! += v;
    total += v;
  }
  let cmax = 0;
  for (let p = 0; p < 12; p++) cmax = Math.max(cmax, chroma[p]!);
  for (let p = 0; p < 12; p++) out[CHROMA_OFFSET + p] = cmax > 0 ? chroma[p]! / cmax : 0;
  // Per-string evidence and position.
  for (let s = 0; s < 6; s++) {
    let best = 0;
    let wsum = 0;
    let fsum = 0;
    for (let f = 0; f <= STRING_FRETS; f++) {
      const v = out[OPEN[s]! - SALIENCE_LO + f]!;
      if (v > best) best = v;
      const w = v * v * v * v + 1e-9;
      wsum += w;
      fsum += w * f;
    }
    out[STRING_MAX_OFFSET + s] = best;
    out[STRING_POS_OFFSET + s] = fsum / wsum / STRING_FRETS;
  }
  // Sparsity: 1 / (sum of max-normalised salience), in (0, 1].
  out[SUMMARY_OFFSET + 3] = total > 0 ? Math.min(1, 1 / total) : 0;
}

/** Normalise a salience vector in place to max 1 (all-zero stays zero). */
export function normaliseSalience(out: Float32Array | Float64Array | number[]): void {
  let max = 0;
  for (let i = 0; i < SALIENCE_BINS; i++) max = Math.max(max, out[i]!);
  for (let i = 0; i < SALIENCE_BINS; i++) out[i] = max > 0 ? Math.max(0, out[i]!) / max : 0;
}

/** The feature vector of one analysis spectrum. `tuningCents` = the tuning the verifier used. */
export function extractFeatures(s: Spectrum, tuningCents: number): Float32Array {
  const out = new Float32Array(FEATURE_SIZE);
  const sal = rawSalience(s, Number.isFinite(tuningCents) ? tuningCents : 0);
  for (let i = 0; i < SALIENCE_BINS; i++) out[i] = sal[i]!;
  normaliseSalience(out);
  const shape = spectralShape(s);
  out[LEVEL_INDEX] = levelFeature(s.rms);
  out[SUMMARY_OFFSET + 1] = shape.centroid > 0 ? Math.max(0, Math.min(1.5, Math.log2(shape.centroid / 60) / 7)) : 0;
  out[SUMMARY_OFFSET + 2] = shape.flatness;
  deriveFeatures(out);
  return out;
}

/** True when `v` is a usable feature vector of the current version's size (finite numbers). */
export function isFeatureVector(v: unknown): v is ArrayLike<number> {
  if (!v || typeof (v as ArrayLike<number>).length !== 'number' || (v as ArrayLike<number>).length !== FEATURE_SIZE) return false;
  for (let i = 0; i < FEATURE_SIZE; i++) if (!Number.isFinite((v as ArrayLike<number>)[i])) return false;
  return true;
}
