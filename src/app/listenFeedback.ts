/**
 * Words for what the listener heard (ADR 0016). Pure: verdicts in, short sentences out. Rules from ADR 0015:
 * `uncertain` is never an error ("Didn't quite catch that — strum again"), a match is phrased as "sounds like",
 * never "correct" or "every string rang", and a lone missing lowest string is phrased softly (phone mics cut bass).
 */
import type { OverallVerdict, StringVerdict } from '../audio/listen';
import { getVoicing } from '../catalog';
import { preferredRootName } from '../domain/notes';
import { STANDARD_TUNING, pitchClassOf } from '../domain/pitch';
import type { Voicing } from '../domain/types';

/** Shown for an `uncertain` verdict. Never a mistake. */
export const UNCERTAIN_TEXT = 'Didn’t quite catch that — strum again.';

/** Required on every listening surface (ADR 0015 rule 1); re-exported here for the UI. */
export { LISTENING_LABEL } from '../audio/listen';

/** The one-time self-playback tip (Harmonia's own sound must not be mistaken for the guitar). */
export const HEADPHONES_TIP =
  'Tip: headphones help. Harmonia stops listening while it plays, so its own sound is never taken for your guitar.';

const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;
const FINGER_WORDS: Readonly<Record<number, string>> = { 1: 'index', 2: 'middle', 3: 'ring', 4: 'little' };

/** "low E", "A", … "high E". */
export function stringWord(s: number): string {
  return STRING_NAMES[s] ?? `string ${6 - s}`;
}

/** Pitch-class name of a MIDI note ("E", "F♯"). */
export function noteWord(midi: number): string {
  return preferredRootName(pitchClassOf(midi));
}

function fingerOn(v: Voicing | null, s: number): string | null {
  const f = v?.fingers[s];
  return typeof f === 'number' && FINGER_WORDS[f] ? FINGER_WORDS[f]! : null;
}

/** The lowest string the voicing plays. */
function lowestPlayed(v: Voicing): number {
  return v.frets.findIndex((f) => f !== null);
}

/**
 * One string's problem in words, or null when there is nothing to say (present, muted as intended, uncertain).
 * `from` is the chord the learner is coming from (transition practice, Explore after a preview), for the
 * "lift your ring finger" kind of hint.
 */
export function stringProblemText(v: StringVerdict, to: Voicing, from: Voicing | null = null): string | null {
  const s = v.string;
  const name = stringWord(s);
  const fret = to.frets[s];
  if (v.status === 'missing') {
    const onlyLow = s === lowestPlayed(to);
    return onlyLow
      ? `The ${name} string was hard to hear — phone mics often miss low notes, so let it ring if you can.`
      : `${name} string: not heard — let it ring (check nothing is touching it).`;
  }
  if (v.status !== 'wrong-note' || v.heardMidi === undefined) return null;
  const heard = noteWord(v.heardMidi);
  if (v.expectedMidi === null || fret === null || fret === undefined) {
    return `${name} string: heard ${heard}, ${to.displayName} leaves it silent — skip it, or rest a finger on it to mute it.`;
  }
  const wants = `${name} string: heard ${heard}, ${to.displayName} wants ${noteWord(v.expectedMidi)}`;
  const open = STANDARD_TUNING.openMidi[s]!;
  if (fret === 0 && v.heardMidi > v.expectedMidi) {
    const finger = fingerOn(from, s);
    return `${wants} — ${finger ? `lift your ${finger} finger` : 'lift your finger off it'}.`;
  }
  const finger = fingerOn(to, s);
  if (v.heardMidi === open) return `${wants} — press fret ${fret}${finger ? ` with your ${finger} finger` : ''}.`;
  return `${wants} — ${to.displayName} uses fret ${fret}${finger ? ` (${finger} finger)` : ''}.`;
}

/** Every problem string in words, low E first. */
export function problemTexts(perString: readonly StringVerdict[], to: Voicing, from: Voicing | null = null): string[] {
  return perString.map((v) => stringProblemText(v, to, from)).filter((t): t is string => t !== null);
}

/** Short status word for one string on the neck ("let it ring", "heard D"), or null. */
export function stringMarkWord(v: StringVerdict): string | null {
  if (v.status === 'missing') return 'let it ring';
  if (v.status === 'wrong-note' && v.heardMidi !== undefined) return `heard ${noteWord(v.heardMidi)}`;
  return null;
}

/**
 * The sentence for a whole strum against the expected chord: "Sounds like Em7.", the first problems, or the
 * uncertain line. `max` caps the number of problem sentences.
 */
export function verdictText(
  verdict: OverallVerdict | null,
  perString: readonly StringVerdict[],
  expectedId: string | null,
  from: Voicing | null = null,
  max = 2,
): string {
  const to = expectedId ? getVoicing(expectedId) : undefined;
  if (!verdict || !to || verdict === 'uncertain') return UNCERTAIN_TEXT;
  if (verdict === 'match') return `Sounds like ${to.displayName}.`;
  const problems = problemTexts(perString, to, from);
  if (problems.length === 0) return UNCERTAIN_TEXT;
  const shown = problems.slice(0, max).join(' ');
  return verdict === 'close' ? `Nearly ${to.displayName}. ${shown}` : `Not quite ${to.displayName} yet. ${shown}`;
}

/** "Heard Em7 — moved here". */
export function heardMoveText(toId: string): string {
  return `Heard ${getVoicing(toId)?.displayName ?? 'a new chord'} — moved here`;
}

/**
 * True when a string looks out of tune rather than misplayed: heard a semitone away from the expected note on a
 * string the chord plays open (no finger could cause it).
 */
export function looksOutOfTune(v: StringVerdict, to: Voicing): boolean {
  return (
    v.status === 'wrong-note' &&
    v.heardMidi !== undefined &&
    v.expectedMidi !== null &&
    to.frets[v.string] === 0 &&
    Math.abs(v.heardMidi - v.expectedMidi) === 1
  );
}
