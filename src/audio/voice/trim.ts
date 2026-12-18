/**
 * Onset alignment for decoded samples. AAC decoders differ in whether they remove the encoder's
 * priming delay (about 2112 samples, i.e. ~45 ms), so the loader never trusts the decoded start:
 * it finds the pick attack and trims everything before it (keeping a 2 ms pre-roll), which makes
 * every browser start the note at the same point. Pure and deterministic.
 */

/** Pre-roll kept before the detected attack, seconds. */
export const ONSET_PREROLL_SEC = 0.002;
/** The attack is the first sample reaching this fraction of the opening peak. */
export const ONSET_THRESHOLD = 0.1;
/** Window searched for the opening peak, seconds. */
const ONSET_SEARCH_SEC = 0.5;

/** Index of the first sample to keep (attack minus pre-roll), or 0 for silence. */
export function findOnset(samples: Float32Array, sampleRate: number): number {
  const n = Math.min(samples.length, Math.max(1, Math.round(ONSET_SEARCH_SEC * sampleRate)));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(samples[i]!);
    if (a > peak) peak = a;
  }
  if (!(peak > 0)) return 0;
  const level = peak * ONSET_THRESHOLD;
  let first = 0;
  while (first < n && Math.abs(samples[first]!) < level) first++;
  return Math.max(0, first - Math.round(ONSET_PREROLL_SEC * sampleRate));
}

/** Copy of `samples` starting at the onset, with a short fade-in so the cut never clicks. */
export function trimToOnset(samples: Float32Array, sampleRate: number): Float32Array {
  const start = findOnset(samples, sampleRate);
  const out = samples.slice(start);
  const fade = Math.min(out.length, Math.max(1, Math.round(0.0005 * sampleRate)));
  for (let i = 0; i < fade; i++) out[i] = out[i]! * (i / fade);
  return out;
}
