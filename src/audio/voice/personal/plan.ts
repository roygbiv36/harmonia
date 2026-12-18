/**
 * Which notes the learner records for their own-guitar voice (docs/adr/0019-personal-model-and-voice.md): the six
 * open strings plus fretted notes about every three semitones up to E5 (MIDI 76), like the Martin map (ADR 0018).
 * No gap is wider than 4 semitones, so every note 40–76 has a personal root within ±2 semitones once all are
 * recorded; a missing root falls back (map.ts).
 */
import { midiToFrequency } from '../../../domain/pitch';

export interface VoicePlanNote {
  midi: number;
  /** 0 = low E … 5 = high E. */
  string: number;
  fret: number;
  /** "Low E string, open" / "A string, 3rd fret". */
  instruction: string;
  /** Note name with octave, e.g. "G2". */
  name: string;
}

const STRING_NAMES = ['Low E', 'A', 'D', 'G', 'B', 'High E'] as const;
const OPEN = [40, 45, 50, 55, 59, 64] as const;
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const;

export function noteName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

function ordinal(n: number): string {
  const s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
  return `${n}${s}`;
}

function note(string: number, fret: number): VoicePlanNote {
  const midi = OPEN[string]! + fret;
  return {
    midi,
    string,
    fret,
    name: noteName(midi),
    instruction: `${STRING_NAMES[string]} string, ${fret === 0 ? 'open' : `${ordinal(fret)} fret`}`,
  };
}

/** 14 notes, low to high. */
export const PERSONAL_VOICE_PLAN: readonly VoicePlanNote[] = [
  note(0, 0), // E2 40
  note(0, 3), // G2 43
  note(1, 0), // A2 45
  note(1, 3), // C3 48
  note(2, 0), // D3 50
  note(2, 3), // F3 53
  note(3, 0), // G3 55
  note(4, 0), // B3 59
  note(4, 3), // D4 62
  note(5, 0), // E4 64
  note(5, 3), // G4 67
  note(5, 6), // B♭4 70
  note(5, 9), // C♯5 73
  note(5, 12), // E5 76
];

/** Playable range of the personal voice (as the Martin set). */
export const PERSONAL_RANGE: readonly [number, number] = [40, 76];
/** A personal root plays notes up to this many semitones away; beyond that the Martin sample plays. */
export const PERSONAL_MAX_SHIFT = 3;

export { midiToFrequency };
