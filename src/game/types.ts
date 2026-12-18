/**
 * Game-world contracts (docs/game/GAME-DESIGN.md, ADR 0017). Pure data: no React, no audio, no storage, no clocks.
 *
 * The world is an archipelago of islands. Every chord is a *stone* Lumen can stand on; every change of chord is a
 * *bridge*. Lumen's stone is always the app's current chord (AppState.currentId), so the instrument, practice and the
 * phrase all follow the world. The island Lumen is on, the world flags, companions, lit lanterns, discovered stones
 * and built bridges live in {@link WorldState} and persist in IndexedDB.
 */

/** Islands: the hub (Moss Hollow) and the seven curriculum places, in journey order. */
export type IslandId = 'moss' | 'arch' | 'lantern' | 'garden' | 'hearths' | 'observatory' | 'stones' | 'loom';

export interface Point {
  x: number;
  y: number;
}

/** A persistent world flag value. */
export type FlagValue = boolean | number | string;

/** Where Lumen stands: an island, and a stone on it (a voicing id) or null for the island's landing (no chord yet). */
export interface LumenPlace {
  island: IslandId;
  stone: string | null;
}

/** Persisted world (IndexedDB `world` store, ADR 0017). Version 1. */
export interface WorldState {
  version: 1;
  lumen: LumenPlace;
  /** The last stone Lumen stood on in Moss Hollow (where a mist path to the hub arrives). */
  hubStone: string;
  flags: Record<string, FlagValue>;
  /** Creature ids that follow Lumen (befriended echo creatures). */
  companions: string[];
  /** Lit lantern ids (lantern sets and runes). */
  lanterns: string[];
  /** Home chord chosen at Twin Hearths (G2), or null. */
  home: string | null;
  /**
   * Moss Hollow stones discovered so far, with their world positions (placed once, deterministically, around the stone
   * Lumen stood on when they were first in reach). Keyed by voicing id.
   */
  discovered: Record<string, Point>;
  /** Stones Lumen has stood on, as `${island}:${voicingId}`. */
  visitedStones: string[];
  /** Bridges made solid by playing them (bridge keys, see bridgeKey). */
  built: string[];
  /** Islands Lumen has set foot on. */
  visited: IslandId[];
  /** The first-run introduction (the Listening Arch) was finished or skipped. */
  introDone: boolean;
}

/** How a chord or note reached the world. Detected and self-played are kept apart (ADR 0016 evidence rules). */
export type PlaySource = 'heard' | 'touch' | 'key';

/** Events the puzzle kit reacts to. */
export type GameEvent =
  /** A chord sounded: heard on the learner's guitar (a verified match or a clear identification) or played on screen. */
  | { type: 'chord'; voicingId: string; fromId: string | null; source: PlaySource }
  /** A single note: a heard pluck, or a string touched on screen (`string` when known). */
  | { type: 'note'; midi: number; string: number | null; source: PlaySource }
  /** The learner asked something to sing (tapped a creature or a lantern, or pressed H). */
  | { type: 'request'; target: string }
  /** The learner asked a creature for the next hint. */
  | { type: 'hint'; target: string }
  /** Lumen arrived somewhere. */
  | { type: 'arrive'; place: LumenPlace; via: TravelKind };

export type TravelKind = 'bridge' | 'sky' | 'mist' | 'back' | 'select' | 'intro';

/** A world reaction: drives announcements, visuals and (for 'sing') a sound the learner asked for. */
export type Reaction =
  | { kind: 'rune-lit'; target: string; text: string }
  | { kind: 'lantern-lit'; target: string; text: string }
  | { kind: 'befriended'; target: string; text: string }
  /** Something sings for the learner (only ever after a request): a chord, or one open string. */
  | { kind: 'sing'; target: string; voicingId?: string; openString?: number; pluck?: { string: number; voicingId: string | null }; text: string }
  | { kind: 'hint'; target: string; level: number; text: string }
  | { kind: 'lock-open'; target: string; text: string }
  | { kind: 'step-rise'; target: string; index: number; text: string }
  | { kind: 'steps-reset'; target: string; text: string }
  | { kind: 'choice'; target: string; value: string; text: string }
  | { kind: 'solved'; target: string; text: string }
  | { kind: 'bridge-built'; target: string; text: string }
  | { kind: 'not-yet'; target: string; text: string }
  /** The Loom took a new thread (the route walked changed). */
  | { kind: 'woven'; target: string; route: string[]; text: string };
