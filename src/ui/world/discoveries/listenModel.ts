/**
 * Pure helpers for discoveries driven by listening (ADR 0016): what each step listens for, which shapes count as
 * heard, and when a step is done by ear. No React, no I/O.
 */
import { HEARD_MOVE_MIN_MARGIN, UNCERTAIN_TEXT, verdictText } from '../../../app';
import type { ChordEvent, NoteEvent } from '../../../audio/listen';
import type { Exercise, LessonStep } from '../../../catalog';
import { STANDARD_TUNING } from '../../../domain';
import { lowestString, phrasePalette, phraseStepRole } from './journeyModel';
import { voicing } from './stage';

/** Id of a plucked open string in the heard set ("open-0" = low E). */
export const openId = (s: number): string => `open-${s}`;
/** Id of a plucked bass note of a stone in the heard set ("bass:g-open"). */
export const bassId = (voicingId: string): string => `bass:${voicingId}`;

/** The easier D/F# replaces the full one in "Bass motion" when the switch is on. */
export function stepShapes(step: LessonStep, easierBass = false): string[] {
  return step.voicingIds.map((id) => (easierBass && id === 'dfs-full' ? 'dfs-partial' : id));
}

/** What the listener should expect in this step: the single target, or identify among the step's shapes. */
export function discoveryFocus(
  exercise: Exercise,
  stepIndex: number,
  easierBass = false,
): { expectation: string | null; candidates: string[] } {
  const step = exercise.steps[stepIndex];
  if (!step) return { expectation: null, candidates: [] };
  // The phrase loom: any shape of the palette can be heard (and, while picking or varying, hung on the loom).
  if (exercise.successMode === 'phrase-saved') return { expectation: null, candidates: phrasePalette(exercise).map((v) => v.id) };
  const ids = [...new Set(stepShapes(step, easierBass))];
  // Either D/F# counts in "Bass motion" (the easier shape is a valid way to play the step).
  if (ids.some(isDfs)) for (const d of DFS) if (!ids.includes(d)) ids.push(d);
  if (ids.length === 0) return { expectation: null, candidates: ['em-open'] };
  if (ids.length === 1) return { expectation: ids[0]!, candidates: ids };
  return { expectation: null, candidates: ids };
}

const DFS = ['dfs-full', 'dfs-partial'] as const;
const isDfs = (id: string): boolean => (DFS as readonly string[]).includes(id);

/** Ids a heard shape counts as (either D/F# satisfies a D/F# target). */
export function heardAliases(id: string): string[] {
  return isDfs(id) ? [...DFS] : [id];
}

/**
 * The shape a strum is heard as, among the candidates, or null (a pluck, unknown, weak evidence, or outside the set).
 * Only a verified match of the expected shape, or an identification with a clear margin, counts: never weak evidence.
 */
export function heardShape(e: ChordEvent, candidates: readonly string[]): string | null {
  if (e.kind !== 'strum') return null;
  if (e.verdict === 'match' && e.expectedId && candidates.includes(e.expectedId)) return e.expectedId;
  const id = e.identified;
  if (id && id.best !== 'unknown' && id.margin >= HEARD_MOVE_MIN_MARGIN && candidates.includes(id.best)) return id.best;
  return null;
}

/**
 * What to say when a strum was not heard as one of the step's shapes: the calm "strum again" for uncertain evidence,
 * per-string help when one shape was expected, else the shapes the place is listening for. Never an error.
 */
export function missLine(e: ChordEvent, candidates: readonly string[]): string {
  if (e.verdict === 'uncertain') return UNCERTAIN_TEXT;
  if (e.expectedId && (e.verdict === 'close' || e.verdict === 'not-yet')) {
    return verdictText(e.verdict, e.perString, e.expectedId, null, 1);
  }
  const names = candidates.filter((c) => c !== 'dfs-partial').map((c) => voicing(c).displayName);
  if (names.length === 0) return UNCERTAIN_TEXT;
  return `Didn’t hear ${orList(names)} in that — strum again.`;
}

function orList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/** The open string a plucked note is (exact MIDI of an open string), or null. */
export function heardOpenString(e: NoteEvent): number | null {
  const s = STANDARD_TUNING.openMidi.indexOf(e.midi);
  return s >= 0 ? s : null;
}

/** Stones whose lowest note is this plucked MIDI note. */
export function stonesForBass(midi: number, stoneIds: readonly string[]): string[] {
  return stoneIds.filter((id) => lowestString(voicing(id))?.midi === midi);
}

/**
 * Everything a step needs to hear before it counts as done by ear, or [] when the step does not listen for completion
 * (choose steps are a choice; the phrase loom completes by saving).
 */
export function stepTargets(exercise: Exercise, stepIndex: number, easierBass = false): string[] {
  const step = exercise.steps[stepIndex];
  if (!step || step.kind === 'choose' || exercise.successMode === 'phrase-saved') return [];
  const ids = stepShapes(step, easierBass);
  if (ids.length === 0) return OPEN_TARGETS;
  return [...new Set(ids)];
}

const OPEN_TARGETS = [0, 1, 2, 3, 4, 5].map(openId);

/** True when every target has been heard (false for no targets). */
export function allHeard(targets: readonly string[], heard: ReadonlySet<string>): boolean {
  return targets.length > 0 && targets.every((t) => heard.has(t));
}

/** "Heard Dsus2." / "Heard the low E string." */
export function heardLine(id: string): string {
  if (id.startsWith('open-')) {
    const s = Number(id.slice(5));
    return `Heard the ${['low E', 'A', 'D', 'G', 'B', 'high E'][s] ?? 'open'} string.`;
  }
  return `Heard ${voicing(id).displayName}.`;
}

/** What a step listens for, in words (shown while listening is live). */
export function listeningForText(exercise: Exercise, stepIndex: number, easierBass = false): string {
  const step = exercise.steps[stepIndex];
  if (!step) return '';
  if (exercise.successMode === 'phrase-saved') {
    const role = phraseStepRole(exercise, stepIndex);
    if (role === 'pick') return 'Strum a shape to hang it on the loom.';
    if (role === 'vary') return 'Strum a new last shape for your phrase.';
    return 'Play your phrase on your guitar; each shape lights as it is heard.';
  }
  const ids = [...new Set(stepShapes(step, easierBass))];
  if (ids.length === 0) return 'Brush across the six open strings, or pluck them one by one.';
  const names = ids.map((id) => voicing(id).displayName);
  if (step.kind === 'choose') return `Strum the one you choose: ${orList(names)}.`;
  const bass = exercise.id === 'd6-bass-motion' ? ' Plucking a lowest note lights its stone.' : '';
  return `${names.length === 1 ? `Strum ${names[0]}.` : `Strum ${names.join(', then ')}.`}${bass}`;
}
