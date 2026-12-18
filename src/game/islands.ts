/**
 * The archipelago as data: where each island floats, its authored stones, how Lumen arrives, its exits (sky-bridges
 * raised by solving the island, and mist paths that are always open) and its puzzles. World units ≈ CSS px at the
 * gameplay zoom. Moss Hollow's stones are placed at run time (layout.ts); every other position here is authored.
 *
 * Islands 3–7 are "legacy" in G1: their discovery scenes (src/ui/world/discoveries) open from the island until G2/G3
 * rebuild them as in-world places.
 */
import { STANDARD_TUNING } from '../domain';
import type { PuzzleSpec } from './puzzles/types';
import { REGISTERED_ISLANDS } from './islands/registry';
import type { IslandId, Point, WorldState } from './types';

export type IslandKind = 'hub' | 'authored' | 'legacy';

/** A stone placed by hand on an authored island (local coordinates, relative to the island centre). */
export interface StoneDef {
  id: string;
  x: number;
  y: number;
  /** Islet art under the stone, or null when it stands on the island itself. */
  islet: 'a' | 'b' | 'c' | 'd' | null;
  stone: 'a' | 'b' | 'c';
}

export type ExitKind = 'sky' | 'mist';

export interface ExitDef {
  id: string;
  kind: ExitKind;
  to: IslandId;
  /** Sky-bridges leave from a stone; mist paths leave from anywhere on the island (null). */
  from: string | null;
  /** Where Lumen arrives on the destination island (null = its landing; legacy islands open their discovery). */
  landing: string | null;
  /** Sky-bridges only: the flag that raises it (solving the island's puzzle). Mist paths are always open. */
  raisedBy?: { flag: string; equals?: string | boolean };
  label: string;
}

export interface IslandDef {
  id: IslandId;
  name: string;
  /** Journey order 1–7 (the hub has none). */
  order: number | null;
  kind: IslandKind;
  /** World position of the island's top-surface centre. */
  center: Point;
  /** Palette family (the R2 region names). Kept as island data; the UI does not read it since G4. */
  region: 'moss' | 'rose' | 'lantern' | 'tide' | 'ivory' | 'violet';
  /** Curriculum discovery this island stands for (src/catalog/lessons.ts). */
  lessonId?: string;
  /** Walkable top ellipse of the landmass (local units), for bridge ends that start on land. */
  land: { rx: number; ry: number };
  /** Authored stones (empty for the hub, whose stones are discovered as Lumen walks). */
  stones: StoneDef[];
  /** Where Lumen arrives. `stone: null` is a landing without a chord (the Listening Arch's threshold). */
  landing: { stone: string | null; x: number; y: number };
  /** Stones reachable from a chordless landing. */
  landingLinks: string[];
  /** Where mist paths leave and arrive (local). */
  port: Point;
  exits: ExitDef[];
  puzzles: PuzzleSpec[];
  /**
   * G2: when Lumen arrives by playing, the island's current mechanism (its next dark lantern, hearth or star) sings once,
   * as an unsolved echo creature does everywhere (GAME-DESIGN §9).
   */
  singsOnArrival?: boolean;
  /** G2: what the island invites the learner to do next (the world's invitation line), or null for the default. */
  invitation?: (world: WorldState, live: boolean) => string | null;
  /** G3: island-local landmarks the camera leans toward while Lumen is here (the Loom's tapestry, the stones' tablet). */
  interest?: (world: WorldState) => Point[];
}

const STRING_WORDS = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;

/** The six runes of the Listening Arch: one per open string, lit by plucking that string. */
const RUNES = STANDARD_TUNING.openMidi.map((_, i) => ({
  id: `rune-${i}`,
  label: `rune of the ${STRING_WORDS[i]} string`,
  match: { kind: 'openString' as const, string: i },
  openString: i,
}));

export const ARCH_RUNES_ID = 'arch-runes';
export const ARCH_HUMMER_ID = 'arch-hummer';
export const HUMMER_CREATURE = 'hummer-em7';
export const LANTERN_SET_ID = 'lantern-set';
export const LANTERN_ENDING_FLAG = 'lantern.ending';
/** Set when the first bridge of the Listening Arch (threshold → Em) has been played. */
export const ARCH_BRIDGE_FLAG = 'arch.bridge';

const BUILT_IN: Readonly<Record<IslandId, IslandDef>> = {
  moss: {
    id: 'moss',
    name: 'Moss Hollow',
    order: null,
    kind: 'hub',
    center: { x: 0, y: 0 },
    region: 'moss',
    land: { rx: 330, ry: 66 },
    stones: [],
    landing: { stone: 'em-open', x: -30, y: 215 },
    landingLinks: [],
    port: { x: 0, y: 40 },
    exits: [
      { id: 'moss-mist-arch', kind: 'mist', to: 'arch', from: null, landing: null, label: 'Mist path to the Listening Arch' },
      { id: 'moss-mist-lantern', kind: 'mist', to: 'lantern', from: null, landing: 'd-open', label: 'Mist path to Lantern Bridge' },
      { id: 'moss-mist-garden', kind: 'mist', to: 'garden', from: null, landing: null, label: 'Mist path to the Color Garden' },
      { id: 'moss-mist-hearths', kind: 'mist', to: 'hearths', from: null, landing: null, label: 'Mist path to Twin Hearths' },
      { id: 'moss-mist-observatory', kind: 'mist', to: 'observatory', from: null, landing: null, label: 'Mist path to the Quiet Observatory' },
      { id: 'moss-mist-stones', kind: 'mist', to: 'stones', from: null, landing: null, label: 'Mist path to the Falling Stones' },
      { id: 'moss-mist-loom', kind: 'mist', to: 'loom', from: null, landing: null, label: 'Mist path to the Phrase Loom' },
    ],
    puzzles: [],
  },
  arch: {
    id: 'arch',
    name: 'The Listening Arch',
    order: 1,
    kind: 'authored',
    center: { x: -820, y: 800 },
    region: 'tide',
    lessonId: 'd1-first-sound',
    land: { rx: 236, ry: 44 },
    stones: [
      { id: 'em-open', x: -340, y: -30, islet: 'a', stone: 'a' },
      { id: 'em7-open', x: -400, y: -250, islet: 'c', stone: 'b' },
    ],
    landing: { stone: null, x: 0, y: 8 },
    landingLinks: ['em-open'],
    port: { x: 200, y: 10 },
    exits: [
      {
        id: 'arch-sky',
        kind: 'sky',
        to: 'lantern',
        from: 'em7-open',
        landing: 'd-open',
        raisedBy: { flag: `${ARCH_HUMMER_ID}.solved` },
        label: 'Sky-bridge to Lantern Bridge',
      },
      { id: 'arch-mist-lantern', kind: 'mist', to: 'lantern', from: null, landing: 'd-open', label: 'Walk around by the mist path to Lantern Bridge' },
      { id: 'arch-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
    ],
    puzzles: [
      {
        kind: 'lanterns',
        id: ARCH_RUNES_ID,
        island: 'arch',
        name: 'The arch runes',
        trigger: 'note',
        lanterns: RUNES,
        bypass: { exit: 'arch-mist-moss', label: 'Mist path to Moss Hollow' },
        onSolve: [{ kind: 'setFlag', flag: 'arch.awake', value: true }],
        solvedText: 'All six runes glow. The arch is awake. Now play Em to raise the first bridge.',
      },
      {
        kind: 'echo',
        id: ARCH_HUMMER_ID,
        island: 'arch',
        name: 'The Hummer',
        creature: HUMMER_CREATURE,
        sings: 'em7-open',
        perch: 'em7-open',
        earshot: ['em-open'],
        hints: [
          'The Hummer sings Em7 again.',
          'One string changes: the D string. From Em, lift your ring finger and let the D string ring open.',
          'Its whole shape: just your middle finger, on the A string at fret 2. The other five strings ring open.',
        ],
        bypass: { exit: 'arch-mist-lantern', label: 'Walk around by the mist path to Lantern Bridge' },
        onSolve: [{ kind: 'setFlag', flag: 'arch.skybridge', value: true }],
        solvedText: 'Far above, the sky-bridge to Lantern Bridge rises.',
      },
    ],
  },
  lantern: {
    id: 'lantern',
    name: 'Lantern Bridge',
    order: 2,
    kind: 'authored',
    center: { x: -1150, y: -40 },
    region: 'lantern',
    lessonId: 'd2-one-finger',
    land: { rx: 95, ry: 22 },
    stones: [
      { id: 'dsus2-open', x: -205, y: -2, islet: null, stone: 'c' },
      { id: 'd-open', x: 0, y: 64, islet: 'b', stone: 'a' },
      { id: 'dsus4-open', x: 205, y: -2, islet: null, stone: 'b' },
    ],
    landing: { stone: 'd-open', x: 0, y: 64 },
    landingLinks: [],
    port: { x: 0, y: 150 },
    exits: [
      {
        id: 'lantern-sky-dsus2',
        kind: 'sky',
        to: 'garden',
        from: 'dsus2-open',
        landing: null,
        raisedBy: { flag: LANTERN_ENDING_FLAG, equals: 'dsus2-open' },
        label: 'Sky-bridge to the Color Garden',
      },
      {
        id: 'lantern-sky-dsus4',
        kind: 'sky',
        to: 'garden',
        from: 'dsus4-open',
        landing: null,
        raisedBy: { flag: LANTERN_ENDING_FLAG, equals: 'dsus4-open' },
        label: 'Sky-bridge to the Color Garden',
      },
      { id: 'lantern-mist-garden', kind: 'mist', to: 'garden', from: null, landing: null, label: 'Walk around by the mist path to the Color Garden' },
      { id: 'lantern-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
      { id: 'lantern-mist-arch', kind: 'mist', to: 'arch', from: null, landing: null, label: 'Mist path back to the Listening Arch' },
    ],
    puzzles: [
      {
        kind: 'lanterns',
        id: LANTERN_SET_ID,
        island: 'lantern',
        name: 'The three lanterns',
        trigger: 'chord',
        lanterns: [
          { id: 'lantern-dsus2', label: 'Dsus2 lantern', match: { kind: 'voicing', id: 'dsus2-open' }, voicingId: 'dsus2-open' },
          { id: 'lantern-d', label: 'D lantern', match: { kind: 'voicing', id: 'd-open' }, voicingId: 'd-open' },
          { id: 'lantern-dsus4', label: 'Dsus4 lantern', match: { kind: 'voicing', id: 'dsus4-open' }, voicingId: 'dsus4-open' },
        ],
        choice: {
          flag: LANTERN_ENDING_FLAG,
          options: ['dsus2-open', 'dsus4-open'],
          prompt: 'Which ending does the bridge keep? Play Dsus2 or Dsus4 to choose. Either is fine, and you can change it.',
        },
        bypass: { exit: 'lantern-mist-garden', label: 'Walk around by the mist path to the Color Garden' },
        onSolve: [{ kind: 'setFlag', flag: 'lantern.skybridge', value: true }],
        solvedText: 'The sky-bridge onward to the Color Garden rises from your ending.',
      },
    ],
  },
  garden: legacy('garden', 'The Color Garden', 3, { x: -760, y: -900 }, 'rose', 'd3-new-color'),
  hearths: legacy('hearths', 'Twin Hearths', 4, { x: 60, y: -1180 }, 'lantern', 'd4-home-departure'),
  observatory: legacy('observatory', 'The Quiet Observatory', 5, { x: 880, y: -820 }, 'ivory', 'd5-open-question'),
  stones: legacy('stones', 'The Falling Stones', 6, { x: 1180, y: 60 }, 'violet', 'd6-bass-motion'),
  loom: legacy('loom', 'The Phrase Loom', 7, { x: 700, y: 980 }, 'tide', 'd7-make-a-phrase'),
};

/** Every island: the built-in ones, with islands authored in src/game/islands/ (registry.ts) over the legacy entries. */
export const ISLANDS: Readonly<Record<IslandId, IslandDef>> = { ...BUILT_IN, ...REGISTERED_ISLANDS } as Record<IslandId, IslandDef>;

function legacy(
  id: IslandId,
  name: string,
  order: number,
  center: Point,
  region: IslandDef['region'],
  lessonId: string,
): IslandDef {
  return {
    id,
    name,
    order,
    kind: 'legacy',
    center,
    region,
    lessonId,
    land: { rx: 190, ry: 30 },
    stones: [],
    landing: { stone: null, x: 0, y: 0 },
    landingLinks: [],
    port: { x: 0, y: 30 },
    exits: [{ id: `${id}-mist-moss`, kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' }],
    puzzles: [],
  };
}

export const ISLAND_IDS: readonly IslandId[] = ['moss', 'arch', 'lantern', 'garden', 'hearths', 'observatory', 'stones', 'loom'];

export function island(id: IslandId): IslandDef {
  return ISLANDS[id];
}

/** Every puzzle in the world (unique ids). */
export const ALL_PUZZLES: readonly PuzzleSpec[] = ISLAND_IDS.flatMap((id) => ISLANDS[id].puzzles);

export function puzzleById(id: string): PuzzleSpec | undefined {
  return ALL_PUZZLES.find((p) => p.id === id);
}

/** World position of an island-local point. */
export function toWorld(islandId: IslandId, p: Point): Point {
  const c = ISLANDS[islandId].center;
  return { x: c.x + p.x, y: c.y + p.y };
}

/** Lesson id → island (legacy and authored islands that stand for a discovery). */
export function islandForLesson(lessonId: string): IslandId | null {
  return ISLAND_IDS.find((id) => ISLANDS[id].lessonId === lessonId) ?? null;
}
