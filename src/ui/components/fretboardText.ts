import { STANDARD_TUNING, analyzeTransition, getTuning, voicingSummary } from '../../domain';
import type {
  Finger,
  FingerAssignment,
  FingerPlacement,
  Fret,
  TransitionAnalysis,
  Tuning,
  Voicing,
} from '../../domain';

/**
 * Plain-language text for fretboard diagrams and string buttons (docs/UX.md: screen reader labels
 * describe string, fret, finger and pitch). Pure functions, no React.
 */

export type Handedness = 'right' | 'left';
export type Orientation = 'portrait' | 'landscape';

export const FINGER_NAMES: Readonly<Record<Finger, string>> = {
  1: 'index',
  2: 'middle',
  3: 'ring',
  4: 'little',
};

/** Guitar string number (6 = low E … 1 = high E) for a string index (0 = low E … 5 = high E). */
export function stringNumber(index: number): number {
  return 6 - index;
}

function safeTuning(tuningId: string | undefined): Tuning {
  if (!tuningId) return STANDARD_TUNING;
  try {
    return getTuning(tuningId);
  } catch {
    return STANDARD_TUNING;
  }
}

/**
 * Spoken string name: the tuning label, prefixed with "low"/"high" when the label occurs more than
 * once (standard tuning: "low E", "A", "D", "G", "B", "high E").
 */
export function stringName(index: number, tuning: Tuning = STANDARD_TUNING): string {
  const label = tuning.stringLabels[index] ?? '';
  const first = tuning.stringLabels.indexOf(label);
  const last = tuning.stringLabels.lastIndexOf(label);
  if (first === last) return label;
  if (index === first) return `low ${label}`;
  if (index === last) return `high ${label}`;
  return label;
}

const SPOKEN_ACCIDENTALS: readonly [string, string][] = [
  ['##', ' double sharp'],
  ['x', ' double sharp'],
  ['bb', ' double flat'],
  ['#', ' sharp'],
  ['b', ' flat'],
];

/** "G#" → "G sharp", "Bb" → "B flat" (screen readers often read "#" as "number"). */
export function spokenNoteName(name: string): string {
  const letter = name.slice(0, 1);
  const rest = name.slice(1);
  if (rest === '') return letter;
  const match = SPOKEN_ACCIDENTALS.find(([text]) => text === rest);
  return match ? `${letter}${match[1]}` : name;
}

/** "G#" → "G♯", "Bb" → "B♭" for visible labels. */
export function displayNoteName(name: string): string {
  if (name.length < 2) return name;
  const letter = name.slice(0, 1);
  const rest = name
    .slice(1)
    .replace(/##|x/g, '\u{1D12A}')
    .replace(/#/g, '\u266F')
    .replace(/bb/g, '\u{1D12B}')
    .replace(/b/g, '\u266D');
  return letter + rest;
}

/** "middle finger (2)". */
export function fingerPhrase(finger: Finger): string {
  return `${FINGER_NAMES[finger]} finger (${finger})`;
}

/** "1 finger moves" / "No fingers move" / "3 fingers move" (tile movement count). */
export function movementText(count: number): string {
  if (count === 0) return 'No fingers move';
  return count === 1 ? '1 finger moves' : `${count} fingers move`;
}

/** Visible change cue for a string when a previous shape is given. */
export type StringCue = 'new' | 'moved' | 'lifted' | 'changed';

export interface StringState {
  /** 0 = low E … 5 = high E. */
  index: number;
  /** 6 = low E … 1 = high E. */
  number: number;
  /** Spoken name: "low E", "A", … */
  name: string;
  /** Tuning label shown on the diagram: "E", "A", … */
  label: string;
  fret: Fret;
  finger: FingerAssignment;
  /** True when this string is stopped by the voicing's barre. */
  barre: boolean;
  /** Spelled pitch name relative to the intended chord (e.g. "G#"), null when muted. */
  note: string | null;
  /** How the finger on this string relates to the previous shape (null without previous / no finger). */
  fingerChange: 'retained' | 'added' | 'moved' | null;
  /** Where a moved finger came from. */
  movedFrom: FingerPlacement | null;
  /** Fingers of the previous shape that were lifted from this string. */
  lifted: FingerPlacement[];
  /** Previous fret on this string (undefined without previous). */
  previousFret: Fret | undefined;
  /** Fret/open/muted state changed and no finger change on this string explains it. */
  stateChanged: boolean;
  /** Primary visible cue (null when nothing changed or no previous). */
  cue: StringCue | null;
  /** Full screen reader sentence, e.g. "String 5, A: fret 2, middle finger (2), sounds B — moved from string 4". */
  description: string;
}

function fretState(fret: Fret | undefined): string {
  if (fret === null || fret === undefined) return 'muted';
  return fret === 0 ? 'open' : `fret ${fret}`;
}

function onBarre(v: Voicing, s: number): boolean {
  const b = v.barre;
  return !!b && s >= b.fromString && s <= b.toString && v.frets[s] === b.fret && v.fingers[s] === b.finger;
}

/**
 * Per-string state and screen reader description of a voicing, low E first. With `previous`,
 * fingers are compared with analyzeTransition: added → "new", moved → "moved from …", lifted →
 * "… lifted from fret N", and open/muted/fret changes not explained by a finger → "changed (was …)".
 */
export function describeStrings(voicing: Voicing, previous?: Voicing | null): StringState[] {
  const tuning = safeTuning(voicing.tuningId);
  const names = voicingSummary(voicing).noteNames;
  const transition: TransitionAnalysis | null = previous ? analyzeTransition(previous, voicing) : null;

  const fingerState = new Map<Finger, { change: 'retained' | 'added' | 'moved'; from: FingerPlacement | null }>();
  if (transition) {
    for (const p of transition.retained) fingerState.set(p.finger, { change: 'retained', from: null });
    for (const p of transition.added) fingerState.set(p.finger, { change: 'added', from: null });
    for (const m of transition.moved) fingerState.set(m.finger, { change: 'moved', from: m.from });
  }

  return voicing.frets.map((fret, s) => {
    const finger = fret !== null && fret > 0 ? (voicing.fingers[s] ?? null) : null;
    const note = names[s] ?? null;
    const barre = onBarre(voicing, s);
    const state = finger !== null ? fingerState.get(finger) : undefined;
    const fingerChange = transition && state ? state.change : null;
    const movedFrom = fingerChange === 'moved' ? (state?.from ?? null) : null;
    const lifted = transition ? transition.lifted.filter((p) => p.string === s) : [];
    const previousFret = previous ? (previous.frets[s] ?? null) : undefined;
    const fretChanged = transition ? transition.changedStrings.includes(s) : false;
    const explainedByLift = lifted.some((p) => p.fret === previousFret);
    const stateChanged =
      fretChanged && fingerChange !== 'added' && fingerChange !== 'moved' && !explainedByLift;

    let cue: StringCue | null = null;
    if (fingerChange === 'added') cue = 'new';
    else if (fingerChange === 'moved') cue = 'moved';
    else if (lifted.length > 0) cue = 'lifted';
    else if (stateChanged) cue = 'changed';

    const head = `String ${stringNumber(s)}, ${stringName(s, tuning)}: `;
    let body: string;
    if (fret === null) body = 'muted, not played';
    else if (fret === 0) body = `open, sounds ${spokenNoteName(note ?? '')}`;
    else {
      const fingerText = finger !== null ? `${fingerPhrase(finger)}${barre ? ' barre' : ''}, ` : '';
      body = `fret ${fret}, ${fingerText}sounds ${spokenNoteName(note ?? '')}`;
    }

    const extras: string[] = [];
    if (fingerChange === 'added') extras.push('new');
    if (fingerChange === 'moved' && movedFrom) {
      if (movedFrom.string === s) extras.push(`moved from fret ${movedFrom.fret}`);
      else {
        const fretPart = movedFrom.fret !== fret ? `, fret ${movedFrom.fret}` : '';
        extras.push(`moved from string ${stringNumber(movedFrom.string)}${fretPart}`);
      }
    }
    if (stateChanged) extras.push(`changed (was ${fretState(previousFret)})`);
    for (const p of lifted) extras.push(`${fingerPhrase(p.finger)} lifted from fret ${p.fret}`);

    const description = head + body + (extras.length > 0 ? ` — ${extras.join('; ')}` : '');

    return {
      index: s,
      number: stringNumber(s),
      name: stringName(s, tuning),
      label: tuning.stringLabels[s] ?? '',
      fret,
      finger,
      barre,
      note,
      fingerChange,
      movedFrom,
      lifted,
      previousFret,
      stateChanged,
      cue,
      description,
    };
  });
}

/**
 * Accessible label for a single-string audition button: "Play string 5, A, fret 2 (B)",
 * "Play string 6, low E, open (E)"; muted strings: "String 6 muted".
 */
export function stringButtonLabel(voicing: Voicing, index: number): string {
  const tuning = safeTuning(voicing.tuningId);
  const fret = voicing.frets[index] ?? null;
  if (fret === null) return `String ${stringNumber(index)} muted`;
  const note = voicingSummary(voicing).noteNames[index] ?? '';
  const where = fret === 0 ? 'open' : `fret ${fret}`;
  return `Play string ${stringNumber(index)}, ${stringName(index, tuning)}, ${where} (${spokenNoteName(note)})`;
}
