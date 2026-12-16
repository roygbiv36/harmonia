/**
 * Core domain contracts for Harmonia.
 *
 * Conventions (see docs/HARMONY.md):
 * - String index 0 = low E (6th string) … 5 = high E (1st string). Always low-to-high.
 * - A fret value of `null` means the string is muted (never sounds).
 * - Fingers are 1 (index) … 4 (little). Fret numbers are never used as finger IDs.
 * - Pitch classes are integers 0–11 with C = 0.
 *
 * Everything in src/domain is pure and deterministic: no UI, audio, storage, time or randomness.
 */

export type PitchClass = number; // 0..11, C = 0
export type Midi = number;

/** Six values ordered low E → high E. */
export type SixTuple<T> = readonly [T, T, T, T, T, T];

export type Fret = number | null; // null = muted
export type Finger = 1 | 2 | 3 | 4;
export type FingerAssignment = Finger | null; // null = open or muted string

export type ChordQuality = 'major' | 'minor' | 'sus2' | 'sus4' | 'dominant7' | 'maj7' | 'min7';

export interface Tuning {
  id: string;
  name: string;
  /** Open-string MIDI numbers, low → high. Standard: 40,45,50,55,59,64. */
  openMidi: SixTuple<Midi>;
  /** Labels shown on the diagram, low → high, e.g. E A D G B E. */
  stringLabels: SixTuple<string>;
}

/** Explicit barre: one finger stopping several strings at one fret (inclusive string indices). */
export interface Barre {
  finger: Finger;
  fret: number;
  fromString: number;
  toString: number;
}

export type Inversion = 'root' | 'first' | 'second' | 'third';

/**
 * A curated, physically specific chord shape. Voicing identity (not chord symbol) is what
 * sequences store and play back.
 */
export interface Voicing {
  id: string;
  tuningId: string;
  frets: SixTuple<Fret>;
  fingers: SixTuple<FingerAssignment>;
  /** Intended (curated) harmony, stored separately from inferred candidates. */
  rootPc: PitchClass;
  /** Intended root spelling, e.g. 'F#' or 'Bb'. Must agree with rootPc. */
  rootName: string;
  quality: ChordQuality;
  /** Intended chord-tone spelling from the root, e.g. ['D','F#','A']. */
  spelling: readonly string[];
  /** Present when the lowest sounding note is not the root; e.g. 'first' for G/B. */
  inversion?: Inversion;
  /** Short symbol shown on tiles, e.g. 'Em', 'Dsus2', 'G/B'. */
  displayName: string;
  /** Optional plain-language description, phrased as a suggestion, not a fact. */
  description?: string;
  /** 1 = easiest. */
  difficulty: 1 | 2 | 3;
  /**
   * Free tags. Recognised tags with behaviour:
   *  - 'stretch'     wide hand position; excluded by default neighbor filters
   *  - 'four-finger' uses four fingers; excluded by default (max three fingers)
   *  - 'partial'     deliberately omits strings for ease; must still be a complete chord
   *  - 'easy'        simplified alternative of another shape
   */
  tags: readonly string[];
  barre?: Barre;
  /** IDs of easier shapes for the same harmony, offered by the "Easier shape" control. */
  easierAlternativeIds?: readonly string[];
  /** Whether the shape has been checked on a real guitar by a player (pitches are always computed). */
  physicallyVerified: boolean;
}

export interface SoundingNote {
  string: number; // 0..5
  fret: number;
  midi: Midi;
  pc: PitchClass;
}

export interface FingerPlacement {
  finger: Finger;
  string: number;
  fret: number;
}

/** Interval names used to report omitted template tones. */
export type ToneRole = 'root' | '2' | '3' | '4' | '5' | '7';

export interface ChordCandidate {
  rootPc: PitchClass;
  rootName: string;
  quality: ChordQuality;
  /** e.g. 'Asus2/E', 'Em', 'C(no5)'. */
  symbol: string;
  bassPc: PitchClass;
  /** Bass is a chord tone other than the root → slash chord. */
  isSlash: boolean;
  inversion: Inversion;
  /** Template tones not present in the voicing (only the fifth may ever be omitted). */
  omitted: ToneRole[];
  /** 'exact' = every template tone present and no extra tones. 'incomplete' = fifth omitted. */
  match: 'exact' | 'incomplete';
  /** Spelled chord tones from the root, e.g. ['A','B','E']. */
  spelling: string[];
}

export interface ChordIdentification {
  /** Ranked: exact before incomplete, then root-in-bass, then deterministic tie-breaks. */
  candidates: ChordCandidate[];
  /**
   * 'exact'      – exactly one exact candidate
   * 'ambiguous'  – more than one candidate of the best match level (e.g. Dsus2 = Asus4/D)
   * 'incomplete' – best candidate omits the fifth (always labelled as such)
   * 'unknown'    – no template matches (e.g. a power chord: no third is ever inferred)
   */
  status: 'exact' | 'ambiguous' | 'incomplete' | 'unknown';
  pitchClasses: PitchClass[]; // unique, ascending
  bassPc: PitchClass | null; // null when every string is muted
}

export interface ValidationIssue {
  path: string; // e.g. 'em-open.fingers[2]'
  message: string;
}

export interface TransitionCostBreakdown {
  fingerChanges: number; // moved + lifted + added fingers
  fretTravel: number; // frets travelled by fingers present in both shapes
  muteChanges: number; // strings whose muted/sounding state differs
  spanExcess: number; // frets of span beyond two in the target shape
  total: number;
}

export interface FingerMove {
  finger: Finger;
  from: FingerPlacement;
  to: FingerPlacement;
}

export interface TransitionAnalysis {
  fromId: string;
  toId: string;
  /** Same finger, same string, same fret. */
  retained: FingerPlacement[];
  /** Same finger present in both shapes but at a different string or fret. */
  moved: FingerMove[];
  lifted: FingerPlacement[];
  added: FingerPlacement[];
  /** Strings whose fret or mute state differs. */
  changedStrings: number[];
  /** Count of moved + lifted + added fingers (the "movement count" shown on tiles). */
  movementCount: number;
  cost: TransitionCostBreakdown;
  targetRequiresBarre: boolean;
  targetFingerCount: number;
}

export interface VoiceLeadingMove {
  from: PitchClass | null; // null = note appears
  to: PitchClass | null; // null = note disappears
  semitones: number; // signed shortest circular motion, 0 for common tones; 0 for unmatched
}

export interface VoiceLeading {
  /** Sum of |semitones| over matched pairs + UNMATCHED_PENALTY per unmatched pitch class. */
  distance: number;
  moves: VoiceLeadingMove[];
  commonTones: PitchClass[];
}

export type NeighborCategory = 'common-tone' | 'one-finger' | 'tension-release' | 'contrasting';

export interface NeighborFilters {
  allowBarre: boolean; // default false
  maxFingers: number; // default 3
  minFret: number; // default 0
  maxFret: number; // default 4
  allowStretch: boolean; // default false — shapes tagged 'stretch'
}

export interface NeighborSuggestion {
  voicing: Voicing;
  transition: TransitionAnalysis;
  sharedPitchClasses: PitchClass[];
  voiceLeading: VoiceLeading;
  categories: NeighborCategory[];
  /** Optional, hedged descriptive phrase ("may sound brighter"); never presented as fact. */
  descriptor?: string;
}

export interface NeighborOptions {
  filters?: Partial<NeighborFilters>;
  /** Optional user-selected tonal centre; only a light tie-break, never forces function. */
  tonalCenterPc?: PitchClass | null;
  /** How many tiles to return (UX: 3–5). Default 5. */
  limit?: number;
}

/** A progression entry references voicing identity, not chord symbol. */
export interface SequenceEntry {
  /** Stable per-entry key so duplicates can be reordered/removed unambiguously. */
  key: string;
  voicingId: string;
  beats: number;
}

export interface Sequence {
  id: string;
  name: string;
  entries: SequenceEntry[];
  tempo: number; // BPM, 40–160
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  catalogVersion: number;
}
