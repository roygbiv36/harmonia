/**
 * Strum articulation (docs/adr/0018-realistic-guitar-voice.md): how hard the pick strikes each
 * string within one strum. Pure and deterministic.
 *
 * A pick loses a little energy at every string it crosses, so the first string struck sounds a
 * little stronger and the last a little weaker; real players are never perfectly even either.
 * Velocities are energy-normalised (Σ v² = number of strings), so the equal-loudness rule of
 * ADR 0005 (Σ gain² is the same for every chord) still holds exactly after applying them.
 */
import { mulberry32 } from '../synth';

/** Accent of the first string over the last, before normalisation (±12% ≈ ±1 dB). */
export const STRUM_ACCENT = 0.12;
/** Deterministic per-string variation, before normalisation (±6% ≈ ±0.5 dB). */
export const STRUM_JITTER = 0.06;

/** Seed for a strum from its pitches and start time, so repeated strums vary but are repeatable. */
export function strumSeed(midis: readonly number[], startTime: number): number {
  let h = Math.round((Number.isFinite(startTime) ? startTime : 0) * 1000) | 0;
  for (const m of midis) h = Math.imul(h ^ Math.round(m), 2654435761) + 0x9e3779b9;
  return h >>> 0;
}

/**
 * Per-string strike velocities, in strum order, for `count` strings: Σ v² = count, all > 0.
 * A single note (or none) is never varied.
 */
export function strumVelocities(count: number, seed: number): number[] {
  if (count <= 1) return count === 1 ? [1] : [];
  const rand = mulberry32(seed);
  const raw: number[] = [];
  for (let k = 0; k < count; k++) {
    const slope = STRUM_ACCENT * (1 - (2 * k) / (count - 1));
    raw.push(1 + slope + STRUM_JITTER * (rand() * 2 - 1));
  }
  const norm = Math.sqrt(count / raw.reduce((s, v) => s + v * v, 0));
  return raw.map((v) => v * norm);
}
