/**
 * Pure helpers for the Journey screen and the lesson player (no React, no I/O).
 * Nothing here ever locks a discovery: prerequisites are shown as suggestions only.
 */
import { EXERCISES, getExercise, getVoicing } from '../../catalog';
import type { Exercise, LessonStep, StepKind } from '../../catalog';
import type { SequenceEntry, Voicing } from '../../domain';
import type { ExerciseProgress } from '../../persistence/types';
import type { PracticeSuggestion } from '../../practice/progress';

export type ExerciseStatus = 'not-started' | 'seen' | 'completed';

/** Status of one discovery from stored progress (completion of any version counts). */
export function exerciseStatus(progress: readonly ExerciseProgress[], exerciseId: string): ExerciseStatus {
  const records = progress.filter((p) => p.exerciseId === exerciseId);
  if (records.some((p) => p.completedAt !== null)) return 'completed';
  if (records.some((p) => p.seenAt !== null || p.attempts > 0)) return 'seen';
  return 'not-started';
}

/** First completion timestamp for a discovery, or null. */
export function completedAt(progress: readonly ExerciseProgress[], exerciseId: string): string | null {
  return progress.find((p) => p.exerciseId === exerciseId && p.completedAt !== null)?.completedAt ?? null;
}

/** Visible status wording (always paired with an icon in the UI, never colour alone). */
export const STATUS_TEXT: Readonly<Record<ExerciseStatus, string>> = {
  'not-started': 'Not started',
  seen: 'Seen',
  completed: 'Completed',
};

/** "30–60 seconds", "1–2 minutes" (whole minutes only when both ends are whole minutes ≥ 1). */
export function formatDuration([min, max]: readonly [number, number]): string {
  if (min >= 60 && min % 60 === 0 && max % 60 === 0) {
    const a = min / 60;
    const b = max / 60;
    return a === b ? `${a} minute${a === 1 ? '' : 's'}` : `${a}–${b} minutes`;
  }
  return min === max ? `${min} seconds` : `${min}–${max} seconds`;
}

/** Titles of the discoveries suggested before this one (unknown ids are skipped). */
export function prerequisiteTitles(exercise: Exercise): string[] {
  return exercise.prerequisiteSuggestions
    .map((id) => getExercise(id)?.title)
    .filter((t): t is string => typeof t === 'string');
}

/** Exercises sorted by journey order. */
export function orderedExercises(exercises: readonly Exercise[] = EXERCISES): Exercise[] {
  return [...exercises].sort((a, b) => a.order - b.order);
}

/**
 * Applies the learner's "Skip" choices to practice suggestions. A skipped discovery suggestion is
 * replaced by the next uncompleted, unskipped discovery (by order), so skipping never dead-ends.
 */
export function visibleSuggestions(
  suggestions: readonly PracticeSuggestion[],
  skipped: ReadonlySet<string>,
  progress: readonly ExerciseProgress[],
  exercises: readonly Exercise[] = EXERCISES,
): PracticeSuggestion[] {
  const key = (s: Pick<PracticeSuggestion, 'kind' | 'id'>): string => `${s.kind}:${s.id}`;
  const out = suggestions.filter((s) => s.kind !== 'exercise' && !skipped.has(key(s)));
  const hadExercise = suggestions.some((s) => s.kind === 'exercise');
  if (!hadExercise) return out;
  const kept = suggestions.find((s) => s.kind === 'exercise' && !skipped.has(key(s)));
  if (kept) return [...out, kept];
  const next = orderedExercises(exercises).find(
    (e) => exerciseStatus(progress, e.id) !== 'completed' && !skipped.has(key({ kind: 'exercise', id: e.id })),
  );
  if (next) out.push({ kind: 'exercise', id: next.id, reason: `Next discovery when you feel like it: ${next.title}.` });
  return out;
}

/** Stable key used to remember a skipped suggestion. */
export function suggestionKey(s: Pick<PracticeSuggestion, 'kind' | 'id'>): string {
  return `${s.kind}:${s.id}`;
}

/** Catalog voicings for ids (unknown ids are dropped). */
export function voicingsFor(ids: readonly string[]): Voicing[] {
  return ids.map((id) => getVoicing(id)).filter((v): v is Voicing => v !== undefined);
}

/** Consecutive pairs [a, b], [b, c], … (pairs of identical ids are skipped). */
export function adjacentPairs<T extends { id: string }>(items: readonly T[]): [T, T][] {
  const out: [T, T][] = [];
  for (let i = 1; i < items.length; i += 1) {
    const a = items[i - 1]!;
    const b = items[i]!;
    if (a.id !== b.id) out.push([a, b]);
  }
  return out;
}

/** Short visible label for a step kind. */
export const STEP_KIND_LABEL: Readonly<Record<StepKind, string>> = {
  listen: 'Listen',
  compare: 'Compare',
  imitate: 'Play it',
  choose: 'Your choice',
  apply: 'Make it yours',
};

/** True for steps whose diagrams form a path, so each diagram highlights what changed from the one before. */
export function highlightsTransitions(step: LessonStep): boolean {
  return step.kind !== 'choose' && step.voicingIds.length > 1;
}

/** True when this is lesson 1's open-strings step (an imitate step with no voicings, outside a phrase lesson). */
export function isOpenStringsStep(exercise: Exercise, step: LessonStep): boolean {
  return exercise.successMode !== 'phrase-saved' && step.voicingIds.length === 0;
}

export type PhraseStepRole = 'pick' | 'save' | 'vary' | 'play-from-diagrams' | null;

/**
 * Role of a step inside a phrase-building discovery (successMode 'phrase-saved'): the choose step picks
 * shapes, the first apply step saves and plays back, later apply steps vary the ending and an imitate step
 * without voicings plays the phrase from diagrams. Null for other lessons and other steps.
 */
export function phraseStepRole(exercise: Exercise, stepIndex: number): PhraseStepRole {
  if (exercise.successMode !== 'phrase-saved') return null;
  const step = exercise.steps[stepIndex];
  if (!step) return null;
  if (step.kind === 'choose') return 'pick';
  if (step.kind === 'apply') {
    const ordinal = exercise.steps.slice(0, stepIndex).filter((s) => s.kind === 'apply').length;
    return ordinal === 0 ? 'save' : 'vary';
  }
  if (step.kind === 'imitate' && step.voicingIds.length === 0) return 'play-from-diagrams';
  return null;
}

/** Index of the first step of a kind / role, for "go to that step" shortcuts (or -1). */
export function firstStepIndex(exercise: Exercise, predicate: (step: LessonStep, index: number) => boolean): number {
  return exercise.steps.findIndex(predicate);
}

/** Shapes offered when building a phrase: the step's palette plus the discovery's easier shapes, deduplicated. */
export function phrasePalette(exercise: Exercise): Voicing[] {
  const pick = exercise.steps.find((s) => s.kind === 'choose');
  const ids = [...(pick?.voicingIds ?? exercise.referenceVoicingIds), ...exercise.easierAlternatives];
  return voicingsFor([...new Set(ids)]);
}

/** Same voicings and beats in the same order (used to tell whether the draft matches a saved phrase). */
export function sameEntries(a: readonly SequenceEntry[], b: readonly SequenceEntry[]): boolean {
  return a.length === b.length && a.every((e, i) => e.voicingId === b[i]?.voicingId && e.beats === b[i]?.beats);
}
