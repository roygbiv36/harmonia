/**
 * Training-time data augmentation for the personal chord model, in feature space (features.ts). Each augmented copy
 * of a strum gets, at random:
 *   - a gain change (±6 dB on the level feature; the salience is already gain-normalised);
 *   - a tuning shift of up to ±20 cents, by linear interpolation between neighbouring salience bins;
 *   - additive noise on the salience (and a raised floor), as from a noisier room;
 *   - sometimes a string drop: one sounding string's note is attenuated, as when a string is missed or a phone mic
 *     loses the bass, so the model does not depend on every string.
 * The derived features are then rebuilt from the changed salience (deriveFeatures), so they stay consistent.
 * Pure and deterministic given the random source.
 */
import { deriveFeatures, FEATURE_SIZE, LEVEL_INDEX, normaliseSalience, SALIENCE_BINS, SALIENCE_LO } from './features';
import { gaussian } from './mlp';

export interface AugmentOptions {
  /** Max gain change, dB (uniform ±). */
  gainDb: number;
  /** Max tuning shift, cents (uniform ±). */
  tuningCents: number;
  /** Std-dev of additive salience noise (salience is 0…1). */
  noise: number;
  /** Probability of dropping one sounding string. */
  stringDrop: number;
  /** Max spectral tilt across the salience range, dB (uniform ±), plus a random bass cut: another mic or room. */
  tiltDb: number;
}

export const DEFAULT_AUGMENT: Readonly<AugmentOptions> = Object.freeze({ gainDb: 6, tuningCents: 20, noise: 0.03, stringDrop: 0.3, tiltDb: 6 });

/** Shift a salience vector by `cents` (positive = sharper input → energy moves up) by bin interpolation. */
export function shiftSalience(x: Float32Array | Float64Array, cents: number): void {
  const d = cents / 100; // in bins
  if (d === 0) return;
  const src = Float64Array.from(x.subarray(0, SALIENCE_BINS));
  for (let i = 0; i < SALIENCE_BINS; i++) {
    const p = i - d;
    const k = Math.floor(p);
    const f = p - k;
    const a = k >= 0 && k < SALIENCE_BINS ? src[k]! : 0;
    const b = k + 1 >= 0 && k + 1 < SALIENCE_BINS ? src[k + 1]! : 0;
    x[i] = a * (1 - f) + b * f;
  }
}

/** Attenuate one note (and, more gently, its octave and twelfth, which carry its upper partials). */
export function dropNote(x: Float32Array | Float64Array, midi: number, keep: number): void {
  const at = (m: number, g: number): void => {
    const i = m - SALIENCE_LO;
    if (i >= 0 && i < SALIENCE_BINS) x[i] = x[i]! * g;
  };
  at(midi, keep);
  at(midi + 12, (1 + keep) / 2);
  at(midi + 19, (1 + keep) / 2);
}

/** Sounding notes whose pitch class is also played on another string. */
export function doubledNotes(stringMidis: readonly (number | null)[]): number[] {
  const sounding = stringMidis.filter((m): m is number => m !== null);
  return sounding.filter((m) => sounding.some((o) => o !== m && o % 12 === m % 12));
}

/**
 * A synthetic negative ('other') from a chord strum: one note whose pitch class no other string plays is strongly
 * attenuated (a missed or muted string that changes the chord). Null when every note is doubled.
 */
export function dropUniqueNote(features: ArrayLike<number>, rand: () => number, stringMidis: readonly (number | null)[]): Float32Array | null {
  const sounding = stringMidis.filter((m): m is number => m !== null);
  const unique = sounding.filter((m) => !sounding.some((o) => o !== m && o % 12 === m % 12));
  if (!unique.length || sounding.length < 3) return null;
  const x = Float32Array.from(features as ArrayLike<number>);
  dropNote(x, unique[Math.floor(rand() * unique.length)]!, 0.05 * rand());
  normaliseSalience(x);
  deriveFeatures(x);
  return x;
}

/**
 * A synthetic negative ('other') from a chord strum: one note added that is NOT one of the chord's pitch classes (the
 * sound of a wrong fret, an unwanted open string, or a neighbouring chord's note), with its octave and twelfth
 * partials, at 30–100% of the strongest salience. `stringMidis` are the chord's notes. Returns null when no such note
 * exists in range.
 */
export function addWrongNote(features: ArrayLike<number>, rand: () => number, stringMidis: readonly (number | null)[]): Float32Array | null {
  const pcs = new Set(stringMidis.filter((m): m is number => m !== null).map((m) => m % 12));
  if (pcs.size === 0) return null;
  // Candidates: notes a guitarist might hit by mistake, frets 0–5 on any string.
  const open = [40, 45, 50, 55, 59, 64];
  const cands: number[] = [];
  for (const o of open) for (let f = 0; f <= 5; f++) if (!pcs.has((o + f) % 12)) cands.push(o + f);
  if (!cands.length) return null;
  const m = cands[Math.floor(rand() * cands.length)]!;
  const x = Float32Array.from(features as ArrayLike<number>);
  const amp = 0.3 + 0.7 * rand();
  const put = (midi: number, a: number): void => {
    const i = midi - SALIENCE_LO;
    if (i >= 0 && i < SALIENCE_BINS) x[i] = Math.max(x[i]!, a);
  };
  put(m, amp);
  put(m + 12, amp * 0.5);
  put(m + 19, amp * 0.35);
  normaliseSalience(x);
  deriveFeatures(x);
  return x;
}

/**
 * One augmented copy of `features`. `stringMidis` are the sounding notes of the label's voicing (null for 'other'),
 * used for the string drop.
 */
export function augment(
  features: ArrayLike<number>,
  rand: () => number,
  stringMidis: readonly (number | null)[] | null,
  opts: AugmentOptions = DEFAULT_AUGMENT,
): Float32Array {
  if (features.length !== FEATURE_SIZE) throw new Error(`expected ${FEATURE_SIZE} features, got ${features.length}`);
  const x = Float32Array.from(features as ArrayLike<number>);
  // Tuning shift.
  if (opts.tuningCents > 0) shiftSalience(x, (rand() * 2 - 1) * opts.tuningCents);
  // String drop: only a note whose pitch class another string also plays (a lost octave doubling keeps the chord,
  // ADR 0015 addendum). Dropping a unique note changes the chord; that is a negative (dropUniqueNote).
  if (stringMidis && opts.stringDrop > 0 && rand() < opts.stringDrop) {
    const doubled = doubledNotes(stringMidis);
    if (doubled.length) dropNote(x, doubled[Math.floor(rand() * doubled.length)]!, 0.15 + 0.35 * rand());
  }
  // Tilt and bass cut (a different microphone or room).
  if (opts.tiltDb > 0) {
    const tilt = (rand() * 2 - 1) * opts.tiltDb;
    const cutBins = Math.floor(rand() * 8); // up to ~E2–B2 attenuated
    const cutDb = rand() * 12;
    for (let i = 0; i < SALIENCE_BINS; i++) {
      let db = tilt * (i / (SALIENCE_BINS - 1) - 0.5);
      if (i < cutBins) db -= cutDb * (1 - i / cutBins);
      x[i] = x[i]! * Math.pow(10, db / 20);
    }
  }
  // Noise and floor.
  if (opts.noise > 0) {
    const floor = rand() * opts.noise;
    for (let i = 0; i < SALIENCE_BINS; i++) x[i] = Math.max(0, x[i]! + floor + gaussian(rand) * opts.noise);
  }
  normaliseSalience(x);
  // Gain.
  if (opts.gainDb > 0) {
    const db = (rand() * 2 - 1) * opts.gainDb;
    x[LEVEL_INDEX] = Math.max(0, x[LEVEL_INDEX]! + db / 80); // level feature: 4 decades = 80 dB per unit
  }
  deriveFeatures(x);
  return x;
}
