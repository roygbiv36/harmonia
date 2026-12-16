import type { ChordQuality, ToneRole } from './types';

/**
 * Interval template for one chord quality (docs/HARMONY.md "Chord identification").
 *
 * `intervals`, `roles` and `letterSteps` are parallel arrays in stacked chord-tone order
 * (root first). `letterSteps` is the number of letter names above the root used to spell each
 * tone (3rd = +2 letters, 5th = +4, sus2 = +1, sus4 = +3, 7th = +6), which is what makes
 * spelling key/root aware instead of a fixed sharp-only table.
 */
export interface ChordTemplate {
  quality: ChordQuality;
  /** Plain-language name, e.g. 'major', 'suspended 2nd'. */
  label: string;
  /** Symbol suffix: major '', minor 'm', sus2 'sus2', sus4 'sus4', dominant7 '7', maj7 'maj7', min7 'm7'. */
  suffix: string;
  /** Semitones above the root. */
  intervals: readonly number[];
  roles: readonly ToneRole[];
  letterSteps: readonly number[];
}

/** Qualities in declared order; this order is the final deterministic tie-break in identification. */
export const CHORD_QUALITIES: readonly ChordQuality[] = [
  'major',
  'minor',
  'sus2',
  'sus4',
  'dominant7',
  'maj7',
  'min7',
];

export const CHORD_TEMPLATES: Readonly<Record<ChordQuality, ChordTemplate>> = {
  major: {
    quality: 'major',
    label: 'major',
    suffix: '',
    intervals: [0, 4, 7],
    roles: ['root', '3', '5'],
    letterSteps: [0, 2, 4],
  },
  minor: {
    quality: 'minor',
    label: 'minor',
    suffix: 'm',
    intervals: [0, 3, 7],
    roles: ['root', '3', '5'],
    letterSteps: [0, 2, 4],
  },
  sus2: {
    quality: 'sus2',
    label: 'suspended 2nd',
    suffix: 'sus2',
    intervals: [0, 2, 7],
    roles: ['root', '2', '5'],
    letterSteps: [0, 1, 4],
  },
  sus4: {
    quality: 'sus4',
    label: 'suspended 4th',
    suffix: 'sus4',
    intervals: [0, 5, 7],
    roles: ['root', '4', '5'],
    letterSteps: [0, 3, 4],
  },
  dominant7: {
    quality: 'dominant7',
    label: 'dominant seventh',
    suffix: '7',
    intervals: [0, 4, 7, 10],
    roles: ['root', '3', '5', '7'],
    letterSteps: [0, 2, 4, 6],
  },
  maj7: {
    quality: 'maj7',
    label: 'major seventh',
    suffix: 'maj7',
    intervals: [0, 4, 7, 11],
    roles: ['root', '3', '5', '7'],
    letterSteps: [0, 2, 4, 6],
  },
  min7: {
    quality: 'min7',
    label: 'minor seventh',
    suffix: 'm7',
    intervals: [0, 3, 7, 10],
    roles: ['root', '3', '5', '7'],
    letterSteps: [0, 2, 4, 6],
  },
};

/** Type guard for values loaded from untrusted data. */
export function isChordQuality(value: unknown): value is ChordQuality {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CHORD_TEMPLATES, value);
}

/** Template for a quality; throws on an unknown quality. */
export function getChordTemplate(quality: ChordQuality): ChordTemplate {
  if (!isChordQuality(quality)) throw new Error(`Unknown chord quality: ${String(quality)}`);
  return CHORD_TEMPLATES[quality];
}
