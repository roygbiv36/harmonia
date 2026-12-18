/**
 * The puzzle and mechanism kit (docs/game/GAME-DESIGN.md §4): every puzzle is declarative data. A puzzle reacts to
 * {@link GameEvent}s; its conditions are musical properties computed by src/domain from the real voicings; its effects
 * change persistent world flags. Nothing here locks the world: every puzzle names the always-visible mist path that
 * walks around it.
 */
import type { FlagValue, IslandId, PitchClassLike } from './conditionTypes';

export type { FlagValue, IslandId };

/** Conditions over the event and the musical properties of the chord or note (see conditions.ts). */
export type Condition =
  /** The played chord is exactly this voicing. */
  | { kind: 'voicing'; id: string }
  /** The played chord rings string N open (and so did the chord Lumen came from, when there was one). */
  | { kind: 'retainsOpen'; string: number }
  /** The played chord's lowest sounding note has this pitch class. */
  | { kind: 'bass'; pc: PitchClassLike }
  /** Fingers that move, lift or land from the chord Lumen stands on (analyzeTransition().movementCount). */
  | { kind: 'movedFingers'; min?: number; max?: number }
  /** The played chord contains this pitch class. */
  | { kind: 'containsPc'; pc: PitchClassLike }
  /** A note event at exactly this open string's pitch (or that string touched on screen while open). */
  | { kind: 'openString'; string: number }
  /** A note event with this pitch class. */
  | { kind: 'notePc'; pc: PitchClassLike }
  /** A world flag has a value (truthy when `equals` is omitted). */
  | { kind: 'flag'; flag: string; equals?: FlagValue }
  /** Lumen stands on one of these stones (null = the island's landing). */
  | { kind: 'atStone'; stones: (string | null)[] }
  /** The played chord lifts exactly this many fingers from the chord Lumen stands on, and moves or adds none (G2). */
  | { kind: 'lifts'; fingers: number }
  /** A note event at exactly this MIDI pitch (G2: the Observatory's C4 on the B string). */
  | { kind: 'noteMidi'; midi: number }
  /** A lantern (or star, flower, hearth) of any set is already lit (G2: ordered sets such as B then C). */
  | { kind: 'lit'; lantern: string }
  | { kind: 'all'; of: Condition[] }
  | { kind: 'any'; of: Condition[] }
  | { kind: 'not'; of: Condition };

/** Effects on persistent world state. */
export type Effect =
  | { kind: 'setFlag'; flag: string; value: FlagValue }
  | { kind: 'befriend'; creature: string }
  | { kind: 'lightLantern'; lantern: string };

interface PuzzleBase {
  id: string;
  island: IslandId;
  /** Short name used in the Where-am-I panel and announcements ("the Hummer", "the moss gate"). */
  name: string;
  /** The mist path that walks around this puzzle (always visible, always open). */
  bypass: { exit: string; label: string };
  /** Applied once, when the puzzle is solved. */
  onSolve: Effect[];
  /** Announced when solved. */
  solvedText: string;
  /**
   * An optional side path (the Falling Stones' F# walk): never required to finish the island, so a migrated lesson
   * completion does not mark it solved and the map does not wait for it.
   */
  optional?: boolean;
  /**
   * G2: solving this puzzle completes its island's curriculum discovery. The app records the completion with detected
   * evidence when the solving chord or note was heard on the guitar, self-reported when it was touched or keyed.
   */
  completesLesson?: boolean;
}

/**
 * Echo creature (a Hummer): sings its chord when asked; answering with that chord (any source) while Lumen is within
 * earshot befriends it, and it follows Lumen as a companion. Hints build up on request: hear it again, then the string
 * changes, then the whole shape.
 */
export interface EchoSpec extends PuzzleBase {
  kind: 'echo';
  creature: string;
  /** The chord it sings (a catalog voicing id). */
  sings: string;
  /** Stone it perches on. */
  perch: string;
  /** Stones from which an answer reaches it (null = the island landing). */
  earshot: (string | null)[];
  /** Hint texts by level (1 = sing again, 2 = the string changes, 3 = the shape). */
  hints: [string, string, string];
}

/** Resonance lock: opens for any chord with a stated property; several chords solve it. */
export interface LockSpec extends PuzzleBase {
  kind: 'lock';
  condition: Condition;
  /** The property in words ("keeps the high E string ringing open"). */
  property: string;
  /** Stones from which a played chord reaches the lock. */
  earshot: (string | null)[];
  /** Announced when it opens, with `{chord}` for the chord's name (default: "{chord} {property}: {name} opens."). */
  openText?: string;
}

/** One lantern (or rune) of a set, tuned to a chord or a note. */
export interface LanternSpec {
  id: string;
  /** "Dsus2 lantern", "rune of the low E string". */
  label: string;
  match: Condition;
  /** Chord the lantern sings when asked (chord lanterns). */
  voicingId?: string;
  /** Open string it rings when asked (rune lanterns). */
  openString?: number;
  /** G2: one string of a shape it rings when asked (a note lantern, e.g. the B string of C for C4; null = open). */
  pluck?: { string: number; voicingId: string | null };
  /** G2: how to light it, in words, for "Lumen, help" and Where am I ("Pluck the open B string"). */
  hint?: string;
}

/**
 * Lantern set: each lantern lights when its chord (or note) is heard or played anywhere on its island. An optional
 * choice follows once every lantern is lit (Lantern Bridge: which ending the bridge keeps); any option is fine.
 */
export interface LanternSetSpec extends PuzzleBase {
  kind: 'lanterns';
  trigger: 'chord' | 'note';
  lanterns: LanternSpec[];
  choice?: LanternChoice;
  /** G2: what its lanterns are called when lit and dark, and the verb for lighting ("open" / "closed" / "opens"). */
  /** G2: the set's own words ("open"/"closed" flowers…); `ask` captions the controller ("Open a flower: play"). */
  words?: { lit: string; dark: string; lights: string; ask?: string };
}

/** A choice made by playing, once every lantern of a set is lit. Any option is fine; it can be changed. */
export interface LanternChoice {
  flag: string;
  options: string[];
  prompt: string;
  /** G2: announced when the last lantern lights (default "Every lantern is lit. {prompt}"). */
  readyText?: string;
  /** G2: announced when an option is chosen, with `{chord}` (default "The bridge keeps {chord} as its ending."). */
  chosenText?: string;
  /** G2: the choice's name in Where am I (default "The bridge ending") and its state once chosen, with `{chord}`. */
  name?: string;
  chosenState?: string;
  /** G2: the chosen chord also becomes the world's home (WorldState.home, Twin Hearths). */
  setsHome?: boolean;
}

/** Stepping stones that rise in the order of the bass notes played (G → B → E). Height maps to pitch. */
export interface BassStepsSpec extends PuzzleBase {
  kind: 'bass-steps';
  /** Bass pitch classes in order. */
  order: PitchClassLike[];
  /** Labels of the steps ("G", "B", "E"). */
  labels: string[];
  earshot: (string | null)[];
  /** The chord each step's stone sings when asked (hear it again, a hint, or Lumen arriving beside it). */
  voicings?: string[];
  /** Hint texts by level (1 = the next stone sings, 2 = where its bass note is, 3 = its whole shape). */
  hints?: [string, string, string];
  /** Basses that belong to another path over the same stones: neither progress nor a "not yet" here. */
  quietFor?: PitchClassLike[];
  /** Never says "not yet" (a side path that should not talk over the main one). */
  quiet?: boolean;
}

/**
 * The Loom (lesson 7): the route Lumen walks over the island's stones, by playing, is woven into a song (the last
 * `max` stones, at least `min` to keep). Stepping back and walking a different last stone varies the ending. Keeping
 * the song (a signpost, or a tap) saves it in the songbook; that is done by the app, which then marks this solved.
 */
export interface WeaveSpec extends PuzzleBase {
  kind: 'weave';
  /** Stones of the island that can be woven (voicing ids). */
  stones: string[];
  min: number;
  max: number;
  /** Hint texts by level. */
  hints: [string, string, string];
}

export type PuzzleSpec = EchoSpec | LockSpec | LanternSetSpec | BassStepsSpec | WeaveSpec;
