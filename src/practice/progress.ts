/**
 * Pure progress rules (docs/CURRICULUM.md "Progress").
 *
 * - One-time discovery markers for meaningful actions; never re-awarded, no points.
 * - No streaks, time pressure, leaderboards or locks.
 * - Practice suggestions come from recent difficulty and are always skippable.
 * - Exercise revisions preserve old progress (explicit migration).
 *
 * No I/O, no clock, no randomness: timestamps are passed in.
 */
import type { DiscoveryMarkerId, Exercise } from '../catalog/lessonTypes';
import { EXERCISES, getExercise } from '../catalog/lessons';
import { VOICINGS } from '../catalog/voicings';
import type { ExerciseProgress, ShapeProgress } from '../persistence/types';

export type ProgressEvent =
  | { type: 'audition'; voicingId: string }
  | { type: 'compare'; aId: string; bId: string }
  | { type: 'transition'; fromId: string; toId: string; sharedPitchClasses: number; movementCount: number }
  | { type: 'phrase-saved'; length: number }
  | { type: 'exercise-complete'; exerciseId: string };

/** Shared pitch classes needed for a transition to count as a common-tone transition. */
export const COMMON_TONE_THRESHOLD = 2;
/** Minimum phrase length (shapes) that counts as a phrase. */
export const MIN_PHRASE_LENGTH = 3;
/** Recent struggles ("try again" / "easier shape") before a shape is suggested for practice. */
export const STRUGGLE_THRESHOLD = 2;
/** Maximum number of shape suggestions returned at once (keeps the list short and skippable). */
export const MAX_SHAPE_SUGGESTIONS = 3;

/** Warm, non-gamified wording for each discovery marker. */
export const MARKER_LABELS: Record<DiscoveryMarkerId, { title: string; description: string }> = {
  'first-sound': {
    title: 'First sound',
    description: 'You made your first sound here. Everything else grows from that.',
  },
  'first-contrast': {
    title: 'First contrast',
    description: 'You listened to two different shapes side by side and heard what changed.',
  },
  'first-common-tone-transition': {
    title: 'Shared notes',
    description: 'You moved between two chords that keep some notes in common, and heard what stayed.',
  },
  'first-phrase': {
    title: 'First phrase',
    description: 'You put shapes together into a phrase of your own and saved it.',
  },
};

/**
 * Discovery markers newly earned by one event. Markers in `alreadyAwarded` are never
 * returned again, so repeated taps earn nothing (idempotent). Result order is stable and
 * contains no duplicates.
 *
 * @param lookup resolves exercise IDs for 'exercise-complete' (defaults to the journey catalog).
 */
export function markersForEvent(
  event: ProgressEvent,
  alreadyAwarded: ReadonlySet<DiscoveryMarkerId>,
  lookup: (id: string) => Exercise | undefined = getExercise,
): DiscoveryMarkerId[] {
  const earned: DiscoveryMarkerId[] = [];
  switch (event.type) {
    case 'audition':
      if (event.voicingId.length > 0) earned.push('first-sound');
      break;
    case 'compare':
      if (event.aId !== event.bId) earned.push('first-contrast');
      break;
    case 'transition':
      if (event.fromId !== event.toId && event.sharedPitchClasses >= COMMON_TONE_THRESHOLD) {
        earned.push('first-common-tone-transition');
      }
      break;
    case 'phrase-saved':
      if (event.length >= MIN_PHRASE_LENGTH) earned.push('first-phrase');
      break;
    case 'exercise-complete': {
      const marker = lookup(event.exerciseId)?.awardsMarker;
      if (marker !== undefined) earned.push(marker);
      break;
    }
  }
  return earned.filter((m) => !alreadyAwarded.has(m));
}

export interface PracticeSuggestion {
  kind: 'shape' | 'exercise';
  id: string;
  reason: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseTime(iso: string | null): number | null {
  if (iso === null) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function lastPractisedPhrase(lastIso: string | null, nowIso: string): string {
  const last = parseTime(lastIso);
  const now = parseTime(nowIso);
  if (last === null || now === null) return '';
  const days = Math.floor((now - last) / DAY_MS);
  if (days <= 0) return ' You last tried it today.';
  if (days === 1) return ' You last tried it yesterday.';
  return ` You last tried it ${days} days ago.`;
}

/** Ascending by time; unknown/null timestamps sort first (treated as least recent). */
function compareLastPractised(a: string | null, b: string | null): number {
  const ta = parseTime(a);
  const tb = parseTime(b);
  if (ta === tb) return 0;
  if (ta === null) return -1;
  if (tb === null) return 1;
  return ta - tb;
}

function voicingName(id: string): string {
  return VOICINGS.find((v) => v.id === id)?.displayName ?? id;
}

/**
 * Gentle practice suggestions, deterministic for equal input. Every suggestion is optional;
 * the UI always offers a skip.
 *
 * Shapes with `recentStruggles ≥ 2` come first (most struggles, then least recently practised,
 * then voicing ID), at most three, limited to voicings that exist in the catalog. Then the
 * next journey exercise (lowest order) without a completion, if any.
 *
 * @param input.now ISO timestamp used only to phrase "last tried" in the reason.
 * @param input.journey exercises to draw from (defaults to the journey catalog).
 */
export function suggestPractice(input: {
  shapes: ShapeProgress[];
  exercises: ExerciseProgress[];
  now: string;
  journey?: readonly Exercise[];
}): PracticeSuggestion[] {
  const knownVoicings = new Set(VOICINGS.map((v) => v.id));
  const struggling = input.shapes
    .filter((s) => s.recentStruggles >= STRUGGLE_THRESHOLD && knownVoicings.has(s.voicingId))
    .sort(
      (a, b) =>
        b.recentStruggles - a.recentStruggles ||
        compareLastPractised(a.lastPracticedAt, b.lastPracticedAt) ||
        (a.voicingId < b.voicingId ? -1 : a.voicingId > b.voicingId ? 1 : 0),
    );

  const seen = new Set<string>();
  const out: PracticeSuggestion[] = [];
  for (const s of struggling) {
    if (seen.has(s.voicingId)) continue;
    seen.add(s.voicingId);
    out.push({
      kind: 'shape',
      id: s.voicingId,
      reason: `${voicingName(s.voicingId)} has felt tricky recently. An easier shape or a slower try may help.${lastPractisedPhrase(
        s.lastPracticedAt,
        input.now,
      )}`,
    });
    if (out.length >= MAX_SHAPE_SUGGESTIONS) break;
  }

  const journey = input.journey ?? EXERCISES;
  const nextId = nextIncomplete(journey, input.exercises);
  if (nextId !== null) {
    const ex = journey.find((e) => e.id === nextId);
    out.push({
      kind: 'exercise',
      id: nextId,
      reason: `Next discovery when you feel like it: ${ex?.title ?? nextId}.`,
    });
  }
  return out;
}

function completedIds(progress: readonly ExerciseProgress[]): Set<string> {
  return new Set(progress.filter((p) => p.completedAt !== null).map((p) => p.exerciseId));
}

function nextIncomplete(exercises: readonly Exercise[], progress: readonly ExerciseProgress[]): string | null {
  const done = completedIds(progress);
  const next = [...exercises].sort((a, b) => a.order - b.order).find((e) => !done.has(e.id));
  return next?.id ?? null;
}

/**
 * Explicit migration of stored exercise progress to the current exercise versions.
 *
 * - Known exercise with an older stored version: `exerciseVersion` is raised to the current
 *   version; completion, evidence, attempts and seenAt are preserved (completed stays completed).
 * - Stored version equal to or newer than the catalog (e.g. data from a newer build): untouched.
 * - Unknown exercise IDs: kept untouched, never deleted.
 *
 * Returns new objects for migrated records; input is not mutated. Order is preserved.
 */
export function migrateExerciseProgress(
  progress: ExerciseProgress[],
  exercises: readonly Exercise[],
): ExerciseProgress[] {
  const versions = new Map(exercises.map((e) => [e.id, e.version]));
  return progress.map((p) => {
    const current = versions.get(p.exerciseId);
    if (current === undefined || p.exerciseVersion >= current) return p;
    return { ...p, exerciseVersion: current };
  });
}

/**
 * Journey overview: how many discoveries exist, how many have a completion (any version),
 * and the next uncompleted one by order (null when all are complete).
 */
export function journeySummary(
  exercises: readonly Exercise[],
  progress: readonly ExerciseProgress[],
): { total: number; completed: number; nextId: string | null } {
  const done = completedIds(progress);
  return {
    total: exercises.length,
    completed: exercises.filter((e) => done.has(e.id)).length,
    nextId: nextIncomplete(exercises, progress),
  };
}
