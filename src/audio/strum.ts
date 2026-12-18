/**
 * Strum planning (docs/AUDIO.md "Audition").
 *
 * Pure functions that turn a voicing into ScheduledNotes in audio-clock seconds.
 * - Actual voicing pitches (from src/domain/pitch.ts), never a generic chord.
 * - Low → high string order for a down-strum, high → low for an up-strum.
 * - Stagger clamped to 20–35 ms.
 * - Muted strings are never scheduled.
 * - Per-note gain = base / √(sounding strings), so every strum carries the same total energy
 *   (Σ gain² = base²) regardless of how many strings sound. A/B comparisons are equal loudness.
 * - Strums carry an energy-normalised per-string `velocity` (first string struck slightly
 *   stronger; see voice/articulation.ts and docs/adr/0018-realistic-guitar-voice.md).
 *
 * See docs/adr/0005-audio-synthesis-and-scheduling.md.
 */
import { soundingNotes } from '../domain/pitch';
import type { Voicing } from '../domain/types';
import type { ScheduledNote, StrumOptions } from './types';
import { strumSeed, strumVelocities } from './voice/articulation';

/** Minimum stagger between successive strings, seconds. */
export const STAGGER_MIN = 0.02;
/** Maximum stagger between successive strings, seconds. */
export const STAGGER_MAX = 0.035;
/** Default stagger, seconds. */
export const DEFAULT_STAGGER = 0.028;
/** Default note duration, seconds. */
export const DEFAULT_NOTE_DURATION = 1.6;
/** Shortest note duration accepted, seconds (anything shorter is raised to this). */
export const MIN_NOTE_DURATION = 0.05;
/**
 * Conservative per-strum amplitude before master volume. A single note gets this gain; a
 * strum of n strings gets STRUM_BASE_GAIN / √n per note.
 */
export const STRUM_BASE_GAIN = 0.5;
/** Fixed silence between the two chords of an A/B comparison, seconds. */
export const COMPARE_GAP = 0.4;
/** Number of strings on the instrument (standard six-string guitar). */
export const STRING_COUNT = 6;

/** Strum options plus a relative level (used for light re-strums in progression playback). */
export interface StrumPlanOptions extends StrumOptions {
  /** Relative level 0..1 multiplied into the equal-energy gain. Default 1. */
  level?: number;
}

/** A/B comparison options. */
export interface CompareOptions extends StrumOptions {
  /** Silence between A and B, seconds. Default COMPARE_GAP. */
  gap?: number;
}

/** Result of planCompare: both chords occupy slots of identical length. */
export interface ComparePlan {
  notes: ScheduledNote[];
  aStart: number;
  bStart: number;
  end: number;
}

type PlayableVoicing = Pick<Voicing, 'frets' | 'tuningId'>;

/** Clamp a stagger to [STAGGER_MIN, STAGGER_MAX]; non-finite or missing → DEFAULT_STAGGER. */
export function clampStagger(stagger?: number): number {
  if (stagger === undefined || !Number.isFinite(stagger)) return DEFAULT_STAGGER;
  return Math.min(STAGGER_MAX, Math.max(STAGGER_MIN, stagger));
}

/** Sanitise a note duration; non-finite or missing → DEFAULT_NOTE_DURATION. */
export function normaliseDuration(duration?: number): number {
  if (duration === undefined || !Number.isFinite(duration)) return DEFAULT_NOTE_DURATION;
  return Math.max(MIN_NOTE_DURATION, duration);
}

function clampLevel(level?: number): number {
  if (level === undefined || !Number.isFinite(level)) return 1;
  return Math.min(1, Math.max(0, level));
}

/**
 * Equal-energy per-note gain for a strum of `count` sounding strings: base / √count.
 * Returns 0 when nothing sounds.
 */
export function equalEnergyGain(count: number, base: number = STRUM_BASE_GAIN): number {
  if (count <= 0) return 0;
  return base / Math.sqrt(count);
}

/**
 * Plan a strum of the voicing's actual sounding pitches starting at `startTime` (audio seconds).
 * 'down' (default) = low E → high E; 'up' = high → low. Muted strings never appear.
 */
export function planStrum(
  voicing: PlayableVoicing,
  startTime: number,
  opts: StrumPlanOptions = {},
): ScheduledNote[] {
  const stagger = clampStagger(opts.stagger);
  const duration = normaliseDuration(opts.duration);
  const notes = soundingNotes(voicing); // low → high by string, muted strings excluded
  const ordered = opts.direction === 'up' ? [...notes].reverse() : notes;
  const gain = equalEnergyGain(notes.length) * clampLevel(opts.level);
  // Strike strength per string in strum order (energy-normalised, so Σ (gain·velocity)² is unchanged).
  const velocities = strumVelocities(ordered.length, strumSeed(ordered.map((n) => n.midi), startTime));
  return ordered.map((n, i) => ({
    string: n.string,
    midi: n.midi,
    startTime: startTime + i * stagger,
    duration,
    gain,
    ...(ordered.length > 1 ? { velocity: velocities[i]! } : {}),
  }));
}

/**
 * Plan a single-string audition. Empty when the string is muted or out of range.
 * The single note gets the full base gain (same energy as a whole strum).
 */
export function planString(
  voicing: PlayableVoicing,
  string: number,
  startTime: number,
  opts: StrumPlanOptions = {},
): ScheduledNote[] {
  const note = soundingNotes(voicing).find((n) => n.string === string);
  if (!note) return [];
  return [
    {
      string: note.string,
      midi: note.midi,
      startTime,
      duration: normaliseDuration(opts.duration),
      gain: equalEnergyGain(1) * clampLevel(opts.level),
    },
  ];
}

/**
 * Plan a free-standing note (not tied to a voicing). `string` is -1 by default to mark
 * "no particular string".
 */
export function planNote(
  midi: number,
  startTime: number,
  duration?: number,
  string = -1,
): ScheduledNote[] {
  return [{ string, midi, startTime, duration: normaliseDuration(duration), gain: equalEnergyGain(1) }];
}

/**
 * Length of one comparison slot: note duration plus the longest possible strum spread
 * (five staggers for six strings), independent of how many strings actually sound, so A and B
 * always occupy identical time.
 */
export function compareSlotLength(opts: StrumOptions = {}): number {
  return normaliseDuration(opts.duration) + (STRING_COUNT - 1) * clampStagger(opts.stagger);
}

/**
 * Plan an A/B comparison: A strums at `startTime`, B after A's slot plus a fixed gap.
 * Both use the same stagger, note duration and equal-energy normalisation → equal duration
 * and loudness.
 */
export function planCompare(
  a: PlayableVoicing,
  b: PlayableVoicing,
  startTime: number,
  opts: CompareOptions = {},
): ComparePlan {
  const slot = compareSlotLength(opts);
  const gap = opts.gap !== undefined && Number.isFinite(opts.gap) ? Math.max(0, opts.gap) : COMPARE_GAP;
  const strumOpts: StrumOptions = { stagger: opts.stagger, duration: opts.duration, direction: opts.direction };
  const aStart = startTime;
  const bStart = aStart + slot + gap;
  return {
    notes: [...planStrum(a, aStart, strumOpts), ...planStrum(b, bStart, strumOpts)],
    aStart,
    bStart,
    end: bStart + slot,
  };
}
