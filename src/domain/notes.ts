import { mod12 } from './pitch';
import { getChordTemplate } from './templates';
import type { ChordQuality, PitchClass } from './types';

/**
 * Letter-based note spelling. Pitch classes alone cannot say whether a note is G# or Ab;
 * spelling is derived from the root letter plus letter steps (docs/HARMONY.md: "Spell by
 * key/root convention, not a fixed sharp-only table").
 */

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const NATURAL_PC: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const ACCIDENTALS: Readonly<Record<string, number>> = {
  '': 0,
  '#': 1,
  '##': 2,
  x: 2,
  b: -1,
  bb: -2,
  '\u266F': 1, // ♯
  '\u266F\u266F': 2,
  '\u266D': -1, // ♭
  '\u266D\u266D': -2,
  '\u{1D12A}': 2, // 𝄪
  '\u{1D12B}': -2, // 𝄫
};

export interface ParsedNoteName {
  /** Upper-case letter A–G. */
  letter: string;
  /** Signed accidental: +1 sharp, −1 flat, ±2 double. */
  accidental: number;
  pc: PitchClass;
}

/**
 * Parses a note name such as 'C', 'F#', 'Bb', 'Ebb', 'Fx', 'C♯'. The letter is case-insensitive.
 * Throws on anything else (including octave numbers).
 */
export function parseNoteName(name: string): ParsedNoteName {
  if (typeof name !== 'string') throw new TypeError(`Invalid note name: ${String(name)}`);
  const match = /^([A-Ga-g])(.*)$/u.exec(name.trim());
  if (!match) throw new Error(`Invalid note name: "${name}"`);
  const letter = match[1]!.toUpperCase();
  const accText = match[2]!;
  if (!Object.prototype.hasOwnProperty.call(ACCIDENTALS, accText)) {
    throw new Error(`Invalid accidental in note name: "${name}"`);
  }
  const accidental = ACCIDENTALS[accText]!;
  return { letter, accidental, pc: mod12(NATURAL_PC[letter]! + accidental) };
}

/** Pitch class of a note name (throws on invalid names). */
export function noteNameToPc(name: string): PitchClass {
  return parseNoteName(name).pc;
}

/** True when two spellings sound the same pitch class (C# = Db, E# = F, Cb = B). */
export function areEnharmonic(a: string, b: string): boolean {
  return noteNameToPc(a) === noteNameToPc(b);
}

/** Returns true when `name` parses as a note name. */
export function isNoteName(name: string): boolean {
  try {
    parseNoteName(name);
    return true;
  } catch {
    return false;
  }
}

function accidentalText(n: number): string {
  return n > 0 ? '#'.repeat(n) : 'b'.repeat(-n);
}

function letterAccidental(letter: string, pc: PitchClass): number {
  const natural = NATURAL_PC[letter.toUpperCase()];
  if (natural === undefined) throw new Error(`Invalid letter: ${letter}`);
  const diff = mod12(pc - natural);
  return diff > 6 ? diff - 12 : diff;
}

/** Spells `pc` using a given letter, e.g. ('G', 8) → 'G#', ('A', 8) → 'Ab'. */
export function spellWithLetter(letter: string, pc: PitchClass): string {
  return letter.toUpperCase() + accidentalText(letterAccidental(letter, pc));
}

const DEFAULT_ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const FLAT_ROOT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/**
 * Conventional root spelling for a pitch class when no curated spelling is available.
 * Defaults: C C# D Eb E F F# G Ab A Bb B. `preferFlats` uses Db and Gb instead.
 */
export function preferredRootName(pc: PitchClass, opts: { preferFlats?: boolean } = {}): string {
  const table = opts.preferFlats ? FLAT_ROOT_NAMES : DEFAULT_ROOT_NAMES;
  return table[mod12(pc)]!;
}

/**
 * Spells chord tones from a root by letter steps (3rd = +2 letters, 5th = +4, sus2 = +1,
 * sus4 = +3, 7th = +6). Examples: E7 → E G# B D; Bb → Bb D F; F#m7 → F# A C# E.
 * The root is returned normalised to ASCII accidentals.
 */
export function spellChord(rootName: string, quality: ChordQuality): string[] {
  const root = parseNoteName(rootName);
  const template = getChordTemplate(quality);
  const rootIndex = LETTERS.indexOf(root.letter as (typeof LETTERS)[number]);
  return template.intervals.map((interval, i) => {
    const letter = LETTERS[(rootIndex + template.letterSteps[i]!) % 7]!;
    return spellWithLetter(letter, root.pc + interval);
  });
}

/** Letter step used to spell a non-chord tone, indexed by semitones above the root. */
const FALLBACK_LETTER_STEPS = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6] as const;

/**
 * Spells a pitch class relative to a chord. Chord tones use the chord spelling (G# in E major,
 * not Ab). Other pitch classes are spelled as an interval above the root (b2, 2, b3, 3, 4, #4,
 * 5, b6, 6, b7, 7), moving one letter either way when that avoids a double accidental or gives
 * a simpler accidental.
 */
export function spellInChord(pc: PitchClass, rootName: string, quality: ChordQuality): string {
  const target = mod12(pc);
  const root = parseNoteName(rootName);
  const template = getChordTemplate(quality);
  const spelled = spellChord(rootName, quality);
  const toneIndex = template.intervals.findIndex((interval) => mod12(root.pc + interval) === target);
  if (toneIndex >= 0) return spelled[toneIndex]!;

  const rootIndex = LETTERS.indexOf(root.letter as (typeof LETTERS)[number]);
  const primary = FALLBACK_LETTER_STEPS[mod12(target - root.pc)]!;
  let best: string | null = null;
  let bestAcc = Infinity;
  for (const step of [primary, primary - 1, primary + 1]) {
    const letter = LETTERS[(((rootIndex + step) % 7) + 7) % 7]!;
    const acc = Math.abs(letterAccidental(letter, target));
    if (acc < bestAcc) {
      best = spellWithLetter(letter, target);
      bestAcc = acc;
    }
  }
  return best!;
}
