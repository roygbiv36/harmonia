/**
 * Guitar-only gestures (docs/game/GAME-DESIGN.md §9): the same open string plucked twice within about 1.5 s.
 *   low E  → "hear it again" (the creature, mechanism or target chord sings);
 *   high E → "Lumen, help" (the next hint, and the target sings);
 *   A, D, G, B → choose that string's option on a signpost.
 * Single plucks stay free for puzzles. A gesture never fires in the middle of a chord: notes within a short quiet
 * window after a strum are ignored, a strum cancels a half-made gesture, and any other note breaks it. Pure and
 * clock-driven (listener time, seconds), so it is unit-tested with exact timings.
 */
import { STANDARD_TUNING } from '../domain/pitch';

/** A carved signpost choice: strings A, D, G, B (index 1–4, low to high). */
export type SignString = 1 | 2 | 3 | 4;

export type Gesture = { kind: 'hear' } | { kind: 'help' } | { kind: 'choose'; string: SignString };

/** The two plucks must land within this window (seconds). */
export const DOUBLE_PLUCK_WINDOW_SEC = 1.5;
/** ... and at least this far apart (one ringing note reported twice is not two plucks). */
export const DOUBLE_PLUCK_MIN_GAP_SEC = 0.12;
/** Notes this soon after a strum belong to the chord (its strings ringing on), never to a gesture. */
export const QUIET_AFTER_STRUM_SEC = 0.6;

/** The open string a MIDI note is (standard tuning), or null. */
export function openStringOf(midi: number): number | null {
  const i = STANDARD_TUNING.openMidi.indexOf(midi);
  return i >= 0 ? i : null;
}

/** String glyphs for signposts, by string index. */
export const STRING_GLYPH: Readonly<Record<SignString, string>> = { 1: 'A', 2: 'D', 3: 'G', 4: 'B' };

export interface GestureDetector {
  /** A plucked note heard at listener time `time` (s). Returns the gesture it completes, if any. */
  note(midi: number, time: number): Gesture | null;
  /** A strum heard at `time` (s): cancels a half-made gesture and opens the quiet window. */
  strum(time: number): void;
  reset(): void;
}

export function createGestureDetector(): GestureDetector {
  let pending: { string: number; time: number } | null = null;
  let lastStrum = -Infinity;
  return {
    note(midi, time) {
      if (time - lastStrum < QUIET_AFTER_STRUM_SEC) {
        pending = null;
        return null;
      }
      const string = openStringOf(midi);
      if (string === null) {
        pending = null; // a fretted note breaks a gesture
        return null;
      }
      if (pending && pending.string === string) {
        const gap = time - pending.time;
        if (gap < DOUBLE_PLUCK_MIN_GAP_SEC) return null; // the same pluck reported again: keep waiting
        if (gap <= DOUBLE_PLUCK_WINDOW_SEC) {
          pending = null;
          if (string === 0) return { kind: 'hear' };
          if (string === 5) return { kind: 'help' };
          return { kind: 'choose', string: string as SignString };
        }
      }
      pending = { string, time };
      return null;
    },
    strum(time) {
      lastStrum = time;
      pending = null;
    },
    reset() {
      pending = null;
      lastStrum = -Infinity;
    },
  };
}
