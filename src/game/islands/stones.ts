/**
 * Island 6, the Falling Stones (lesson d6-bass-motion, docs/game/GAME-DESIGN.md §5). Stepping stones stand sunk in the
 * mist of a chasm. They rise in the order of the bass notes played: G (320003), then G/B (x20003), then Em, so the
 * lowest notes walk G2 → B2 → E2. A risen stone's height is its real bass pitch, computed from the voicing (B2 = 47
 * stands highest, then G2 = 43, F#2 = 42 and E2 = 40). The optional low path walks G → D/F# → Em (G2 → F#2 → E2) with
 * the four-finger D/F# or its easier three-finger shape; neither shape has been checked on a real guitar yet, and the
 * copy says so. Solving raises the sky-bridge to the Loom; the mist path walks around.
 *
 * Imports from '../islands' and '../puzzles/types' are type-only (see registry.ts).
 */
import { getVoicing } from '../../catalog';
import { bassNote, soundingNotes } from '../../domain';
import type { IslandDef, StoneDef } from '../islands';
import type { BassStepsSpec } from '../puzzles/types';
import type { WorldState } from '../types';

export const STONES_STEPS_ID = 'stones-steps';
export const STONES_LOW_PATH_ID = 'stones-low-path';
/** Set when the G → B → E stones have all risen (also raises the sky-bridge). */
export const STONES_DONE_FLAG = 'done.stones';
/** The far bridgehead of the sky-bridge on the Loom: a chord that does not stand on this island (playing it crosses). */
export const LOOM_BRIDGEHEAD = 'c-open';

/** The main path, in bass order. */
export const STONES_PATH = ['g-open', 'gb-open', 'em-open'] as const;
/** The optional low path's F# stones: the four-finger shape and its easier three-finger shape. */
export const STONES_FS = ['dfs-full', 'dfs-partial'] as const;

/** The chasm floor's pitch: a stone's height above its row is (bass MIDI − this) × HEIGHT_PER_SEMITONE. */
export const CHASM_FLOOR_MIDI = 38;
export const HEIGHT_PER_SEMITONE = 14;
/** Rows of stones across the chasm (local y of the mist surface under each row). */
export const STONE_ROWS = { main: 70, low: 175 } as const;
/** Where the chasm's depths are (local y), for the pillars under the stones. */
export const CHASM_DEPTH_Y = 300;

/** The sounding bass of a voicing (MIDI), from its frets. */
export function bassMidi(voicingId: string): number {
  const v = getVoicing(voicingId);
  const b = v ? bassNote(soundingNotes(v)) : null;
  if (!b) throw new Error(`No bass for ${voicingId}`);
  return b.midi;
}

/** How far a risen stone stands above the mist of its row: higher bass, higher stone. */
export function stoneHeight(voicingId: string): number {
  return (bassMidi(voicingId) - CHASM_FLOOR_MIDI) * HEIGHT_PER_SEMITONE;
}

function stone(id: string, x: number, row: keyof typeof STONE_ROWS, look: StoneDef['stone']): StoneDef {
  return { id, x, y: STONE_ROWS[row] - stoneHeight(id), islet: null, stone: look };
}

/** Which row a stone stands in (its pillar's foot). */
export function stoneRow(id: string): keyof typeof STONE_ROWS {
  return (STONES_FS as readonly string[]).includes(id) ? 'low' : 'main';
}

const G = 7;
const B = 11;
const E = 4;
const FS = 6;

const MAIN: BassStepsSpec = {
  kind: 'bass-steps',
  id: STONES_STEPS_ID,
  island: 'stones',
  name: 'The falling stones',
  completesLesson: true,
  order: [G, B, E],
  labels: ['G', 'B', 'E'],
  voicings: [...STONES_PATH],
  earshot: [null, ...STONES_PATH, ...STONES_FS],
  quietFor: [FS],
  hints: [
    'The {bass} stone sings {chord}. Listen only to its lowest note: {bass}.',
    'The lowest note of {chord}, {bass}, is {bassWhere}',
    'The whole {chord} shape: {shape}.',
  ],
  bypass: { exit: 'stones-mist-loom', label: 'Walk around by the mist path to the Loom' },
  onSolve: [
    { kind: 'setFlag', flag: 'stones.skybridge', value: true },
    { kind: 'setFlag', flag: STONES_DONE_FLAG, value: true },
  ],
  solvedText: 'The bass walked G, B, E and every stone has risen. A sky-bridge to the Loom rises from Em.',
};

const LOW_PATH: BassStepsSpec = {
  kind: 'bass-steps',
  id: STONES_LOW_PATH_ID,
  island: 'stones',
  name: 'The low path',
  optional: true,
  quiet: true,
  order: [G, FS, E],
  labels: ['G', 'F#', 'E'],
  voicings: ['g-open', 'dfs-partial', 'em-open'],
  earshot: [null, ...STONES_PATH, ...STONES_FS],
  hints: [
    'The low path sings {chord}. Its lowest note is {bass}.',
    'The lowest note of {chord}, {bass}, is {bassWhere}',
    'The whole {chord} shape: {shape}.',
  ],
  bypass: { exit: 'stones-mist-loom', label: 'Walk around by the mist path to the Loom' },
  onSolve: [{ kind: 'setFlag', flag: 'stones.lowpath', value: true }],
  solvedText:
    'The low path rises too: the bass walked down G, F#, E on the thickest string. Neither D/F# shape has been checked on a real guitar yet; if one felt awkward, the other path is just as good.',
};

/** The honest note shown beside the F# stones (GAME-DESIGN §5, CURRICULUM lesson 6). */
export const FS_NOTE =
  'Optional low path: G, D/F#, Em. This D/F# uses four fingers with the A string silent; the three-finger shape beside it leaves out the thinnest string. Neither shape has been checked on a real guitar yet, so skip it if it feels awkward.';

const solved = (w: WorldState, id: string): boolean => w.flags[`${id}.solved`] === true;
const risen = (w: WorldState): number => (typeof w.flags[`${STONES_STEPS_ID}.step`] === 'number' ? Number(w.flags[`${STONES_STEPS_ID}.step`]) : 0);

/** The world's invitation line on the Falling Stones. */
export function stonesInvitation(w: WorldState, live: boolean): string | null {
  if (solved(w, STONES_STEPS_ID)) {
    if (w.lumen.stone === 'em-open') return live ? 'Every stone has risen. Play C, the chord at the far end of the sky-bridge, to cross to the Loom.' : 'Every stone has risen. The sky-bridge to the Loom leaves from Em.';
    return 'Every stone has risen. The sky-bridge to the Loom leaves from the Em stone.';
  }
  const step = Math.min(risen(w), 2);
  if (step === 0) {
    return live
      ? 'The stones rise for the bass notes G, B, E, in order. Play G: its shape is on the stone.'
      : 'The stones rise for the bass notes G, B, E, in order. Tap the G stone twice to play it.';
  }
  if (step === 1) return 'The G stone rose. Now G/B: lift the finger off the thickest string, so B sounds lowest.';
  return 'Now Em: the lowest note falls to the open low E string.';
}

export const STONES: IslandDef = {
  id: 'stones',
  name: 'The Falling Stones',
  order: 6,
  kind: 'authored',
  center: { x: 1180, y: 60 },
  region: 'violet',
  lessonId: 'd6-bass-motion',
  land: { rx: 95, ry: 26 },
  stones: [
    stone('g-open', -150, 'main', 'a'),
    stone('gb-open', -20, 'main', 'b'),
    stone('em-open', 120, 'main', 'c'),
    stone('dfs-full', -95, 'low', 'b'),
    stone('dfs-partial', 15, 'low', 'a'),
  ],
  landing: { stone: null, x: -244, y: 24 },
  landingLinks: ['g-open'],
  port: { x: -345, y: 118 },
  exits: [
    {
      id: 'stones-sky',
      kind: 'sky',
      to: 'loom',
      from: 'em-open',
      landing: LOOM_BRIDGEHEAD,
      raisedBy: { flag: 'stones.skybridge' },
      label: 'Sky-bridge to the Loom',
    },
    { id: 'stones-mist-loom', kind: 'mist', to: 'loom', from: null, landing: null, label: 'Walk around by the mist path to the Loom' },
    { id: 'stones-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
  ],
  puzzles: [MAIN, LOW_PATH],
  singsOnArrival: true,
  invitation: stonesInvitation,
  interest: () => [{ x: -70, y: -210 }],
};
