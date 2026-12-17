/**
 * Pure helpers for the Journey atlas and the discovery scenes (no React, no I/O). Moved here from the legacy
 * src/ui/journey/journeyModel.ts (R3a) and extended. Nothing here ever locks a discovery: prerequisites are only
 * gentle suggestions.
 */
import { EXERCISES, getExercise, getVoicing } from '../../../catalog';
import type { Exercise, LessonStep, StepKind } from '../../../catalog';
import type { SequenceEntry, Voicing } from '../../../domain';
import { analyzeTransition, bassNote, soundingNotes } from '../../../domain';
import type { ExerciseProgress } from '../../../persistence/types';
import { MIN_PHRASE_LENGTH } from '../../../practice/progress';
import type { PracticeSuggestion } from '../../../practice/progress';
import { sharedPitchClasses } from '../../../app/selectors';
import type { AppState } from '../../../app/types';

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

/** Status in words (always shown with a shape cue in the scene, never colour alone). */
export const STATUS_TEXT: Readonly<Record<ExerciseStatus, string>> = {
  'not-started': 'Not visited yet',
  seen: 'Visited',
  completed: 'Completed',
};

/** The verb that starts each open button's accessible name ("Open: First sound"). */
export const OPEN_VERB: Readonly<Record<ExerciseStatus, string>> = {
  'not-started': 'Open',
  seen: 'Continue',
  completed: 'Open again',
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

/** Stable key used to remember a skipped suggestion. */
export function suggestionKey(s: Pick<PracticeSuggestion, 'kind' | 'id'>): string {
  return `${s.kind}:${s.id}`;
}

/**
 * Applies the learner's "Skip" choices to practice suggestions. A skipped discovery suggestion is replaced by the
 * next uncompleted, unskipped discovery (by order), so skipping never dead-ends.
 */
export function visibleSuggestions(
  suggestions: readonly PracticeSuggestion[],
  skipped: ReadonlySet<string>,
  progress: readonly ExerciseProgress[],
  exercises: readonly Exercise[] = EXERCISES,
): PracticeSuggestion[] {
  const out = suggestions.filter((s) => s.kind !== 'exercise' && !skipped.has(suggestionKey(s)));
  const hadExercise = suggestions.some((s) => s.kind === 'exercise');
  if (!hadExercise) return out;
  const kept = suggestions.find((s) => s.kind === 'exercise' && !skipped.has(suggestionKey(s)));
  if (kept) return [...out, kept];
  const next = orderedExercises(exercises).find(
    (e) =>
      exerciseStatus(progress, e.id) !== 'completed' && !skipped.has(suggestionKey({ kind: 'exercise', id: e.id })),
  );
  if (next)
    out.push({
      kind: 'exercise',
      id: next.id,
      reason: `Next discovery when you feel like it: ${next.title}.`,
    });
  return out;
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

/** Short visible label for a step kind (the hear → imitate → choose → apply arc). */
export const STEP_KIND_LABEL: Readonly<Record<StepKind, string>> = {
  listen: 'Listen',
  compare: 'Compare',
  imitate: 'Play it',
  choose: 'Your choice',
  apply: 'Make it yours',
};

/** True when this is discovery 1's open-strings step (an imitate step with no voicings, outside a phrase lesson). */
export function isOpenStringsStep(exercise: Exercise, step: LessonStep): boolean {
  return exercise.successMode !== 'phrase-saved' && step.voicingIds.length === 0;
}

export type PhraseStepRole = 'pick' | 'save' | 'vary' | 'play-from-diagrams' | null;

/**
 * Role of a step inside a phrase-building discovery (successMode 'phrase-saved'): the choose step picks shapes, the
 * first apply step saves and plays back, later apply steps vary the ending and an imitate step without voicings
 * plays the phrase from diagrams. Null for other lessons and other steps.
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

/** Index of the first step matching a predicate (or -1). */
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

/**
 * Easier shapes that apply to a step: the discovery's easier alternatives that some voicing of the step lists in its
 * `easierAlternativeIds` (so a step without D/F# never offers an easier D/F#).
 */
export function stepEasierShapes(exercise: Exercise, stepVoicings: readonly Voicing[]): Voicing[] {
  return voicingsFor(
    exercise.easierAlternatives.filter((id) => stepVoicings.some((v) => v.easierAlternativeIds?.includes(id))),
  );
}

/** What still has to happen before the discovery can complete (null when it can). */
export function unmetRequirement(
  exercise: Exercise,
  state: Pick<AppState, 'lesson' | 'savedSequences'>,
): { message: string; stepIndex: number } | null {
  if (exercise.successMode === 'choice' && (state.lesson?.choice ?? null) === null) {
    return {
      message: 'Make your choice first. Any answer is fine.',
      stepIndex: firstStepIndex(exercise, (s) => s.kind === 'choose'),
    };
  }
  if (
    exercise.successMode === 'phrase-saved' &&
    !state.savedSequences.some((s) => s.entries.length >= MIN_PHRASE_LENGTH)
  ) {
    return {
      message: `Save a phrase of at least ${MIN_PHRASE_LENGTH} shapes to finish this discovery.`,
      stepIndex: firstStepIndex(exercise, (s, i) => s.kind === 'apply' && phraseStepRole(exercise, i) === 'save'),
    };
  }
  return null;
}

/** Guidance on phrase length; never blocks (the phrase is the learner's). */
export function phraseLengthHint(n: number): string {
  if (n === 0) return `Add ${MIN_PHRASE_LENGTH} or 4 shapes to make a phrase.`;
  if (n < MIN_PHRASE_LENGTH) {
    const more = MIN_PHRASE_LENGTH - n;
    return `Add ${more} more ${more === 1 ? 'shape' : 'shapes'} to make a phrase of ${MIN_PHRASE_LENGTH}.`;
  }
  if (n <= 4) return 'That is a phrase. Save it when you are ready.';
  return 'Three or four shapes is plenty for this discovery, but the phrase is yours.';
}

// ---------------------------------------------------------------------------------------------- musical facts

/** "1 finger moves" / "2 fingers move" / "no fingers move", from the domain's transition analysis. */
export function fingerMoveText(from: Voicing, to: Voicing): string {
  const m = analyzeTransition(from, to).movementCount;
  return m === 0 ? 'no fingers move' : m === 1 ? '1 finger moves' : `${m} fingers move`;
}

/** "keeps 2 notes" from the shared pitch classes of two shapes. */
export function sharedNotesText(a: Voicing, b: Voicing): string {
  const n = sharedPitchClasses(a, b).length;
  return n === 0 ? 'no shared notes' : `keeps ${n} note${n === 1 ? '' : 's'}`;
}

/** The fret (or "open" / "silent") of one string of a shape, for engraving on scene objects. */
export function fretWord(v: Voicing, stringIndex: number): string {
  const f = v.frets[stringIndex];
  if (f === null || f === undefined) return 'silent';
  return f === 0 ? 'open' : `fret ${f}`;
}

/** The lowest sounding string of a shape and its MIDI note (the bass path), or null if nothing sounds. */
export function lowestString(v: Voicing): { string: number; midi: number } | null {
  const low = bassNote(soundingNotes(v));
  return low ? { string: low.string, midi: low.midi } : null;
}
