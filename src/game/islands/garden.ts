/**
 * Island 3, the Color Garden (lesson d3-new-color, docs/game/GAME-DESIGN.md §5, CURRICULUM.md "A new color").
 *
 * Three stones: Am (x02210), Am7 (x02010) and A (x02220). Each flower opens when its chord is played or heard anywhere
 * in the garden. The garden gate is a resonance lock that opens for "a chord that lifts just one finger from Am": with
 * the curated fingerings that is Am7 (the ring finger leaves the G string), computed by analyzeTransition, never typed.
 * The truth is shown, not hidden: Am → A changes one note (the B string, fret 1 → 2) but moves all three fingers, and
 * Am → Asus2 is not a one-finger move either (it is not offered here at all; CURRICULUM.md §3).
 *
 * The Bloomwing, a garden creature, sings A, the bright contrast to Am; answering it befriends it. Opening the gate
 * raises the sky-bridge to Twin Hearths from Am7, and completes the discovery. The mist signpost walks around.
 *
 * Imports from '../islands' and '../puzzles/types' are type-only (see registry.ts).
 */
import type { IslandDef } from '../islands';
import { allLit, isFriend, isSolved } from '../puzzles/engine';
import type { EchoSpec, LanternSetSpec, LockSpec } from '../puzzles/types';
import type { WorldState } from '../types';

export const GARDEN_ECHO_ID = 'garden-bloomwing';
export const GARDEN_CREATURE = 'bloomwing';
export const GARDEN_FLOWERS_ID = 'garden-flowers';
export const GARDEN_GATE_ID = 'garden-gate';
/** Raised (with the sky-bridge to Twin Hearths) when the gate opens. */
export const GARDEN_SKY_FLAG = 'garden.skybridge';

/** The three chords of the garden, in lesson order. */
export const GARDEN_CHORDS = ['am-open', 'am7-open', 'a-open'] as const;
/** Flower ids by chord. */
export const GARDEN_FLOWER: Readonly<Record<(typeof GARDEN_CHORDS)[number], string>> = {
  'am-open': 'flower-am',
  'am7-open': 'flower-am7',
  'a-open': 'flower-a',
};

const bloomwing: EchoSpec = {
  kind: 'echo',
  id: GARDEN_ECHO_ID,
  island: 'garden',
  name: 'The Bloomwing',
  creature: GARDEN_CREATURE,
  sings: 'a-open',
  perch: 'a-open',
  earshot: ['am-open', 'am7-open', 'a-open'],
  hints: [
    'The Bloomwing sings A again: the bright color beside Am.',
    'From Am only one note changes: the B string, the second thinnest, moves from fret 1 to fret 2. Your hand still rearranges: all three fingers move.',
    'Its whole shape: index, middle and ring fingers side by side at fret 2, on the D, G and B strings. Strum from the A string.',
  ],
  bypass: { exit: 'garden-mist-hearths', label: 'Walk around by the mist path to Twin Hearths' },
  onSolve: [{ kind: 'setFlag', flag: 'garden.bloomwing', value: true }],
  // Befriending is its own reward, never required: a discovery completed before the game does not invent it.
  optional: true,
  solvedText: 'Its wings open wide: a new color, A.',
};

const flowers: LanternSetSpec = {
  kind: 'lanterns',
  id: GARDEN_FLOWERS_ID,
  island: 'garden',
  name: 'The three flowers',
  trigger: 'chord',
  words: { lit: 'open', dark: 'closed', lights: 'opens', ask: 'Open its flower: play' },
  lanterns: [
    { id: GARDEN_FLOWER['am-open'], label: 'Am flower', match: { kind: 'voicing', id: 'am-open' }, voicingId: 'am-open', hint: 'play Am' },
    { id: GARDEN_FLOWER['am7-open'], label: 'Am7 flower', match: { kind: 'voicing', id: 'am7-open' }, voicingId: 'am7-open', hint: 'play Am7' },
    { id: GARDEN_FLOWER['a-open'], label: 'A flower', match: { kind: 'voicing', id: 'a-open' }, voicingId: 'a-open', hint: 'play A' },
  ],
  bypass: { exit: 'garden-mist-hearths', label: 'Walk around by the mist path to Twin Hearths' },
  onSolve: [{ kind: 'setFlag', flag: 'garden.bloom', value: true }],
  // The flowers open as they are played; only the gate is required (a migrated completion leaves them to be opened).
  optional: true,
  solvedText: 'All three flowers are open: Am, Am7 and A, three colors from one place.',
};

const gate: LockSpec = {
  kind: 'lock',
  id: GARDEN_GATE_ID,
  island: 'garden',
  name: 'The garden gate',
  condition: { kind: 'lifts', fingers: 1 },
  property: 'lifts just one finger from Am',
  earshot: ['am-open'],
  openText: '{chord} lifts just one finger from Am: the garden gate swings open.',
  bypass: { exit: 'garden-mist-hearths', label: 'Walk around by the mist path to Twin Hearths' },
  onSolve: [{ kind: 'setFlag', flag: GARDEN_SKY_FLAG, value: true }],
  solvedText: 'Beyond the gate, the sky-bridge to Twin Hearths rises from Am7.',
  completesLesson: true,
};

function invitation(world: WorldState, live: boolean): string | null {
  const stone = world.lumen.stone;
  if (!isSolved(world, GARDEN_GATE_ID)) {
    if (stone !== 'am-open') return live ? 'The gate opens for a chord that lifts one finger from Am. Play Am to go back to its stone.' : 'The gate opens for a chord that lifts one finger from Am. Go back to Am.';
    return live
      ? 'The garden gate listens from Am: play a chord that lifts just one finger. Each shape is on its stone.'
      : 'The garden gate listens from Am: find the stone one lifted finger away.';
  }
  if (stone === 'am7-open') return live ? 'Beyond the open gate, the sky-bridge to Twin Hearths has risen. Play Em, the chord on its far end, to cross.' : 'Beyond the open gate, the sky-bridge to Twin Hearths has risen.';
  if (!isFriend(world, GARDEN_CREATURE)) return live ? 'The Bloomwing sings A, a brighter color. Answer it. Low E twice: hear it again.' : 'The Bloomwing sings A, a brighter color. Answer it by finding its stone.';
  if (!allLit(flowers, world)) return live ? 'Open every flower: play Am, Am7 and A.' : 'Open every flower: Am, Am7 and A.';
  return 'The sky-bridge to Twin Hearths rises from Am7, beyond the gate.';
}

export const GARDEN: IslandDef = {
  id: 'garden',
  name: 'The Color Garden',
  order: 3,
  kind: 'authored',
  center: { x: -760, y: -900 },
  region: 'rose',
  lessonId: 'd3-new-color',
  land: { rx: 270, ry: 56 },
  stones: [
    { id: 'am-open', x: -170, y: 22, islet: null, stone: 'a' },
    { id: 'am7-open', x: 30, y: -30, islet: null, stone: 'b' },
    { id: 'a-open', x: 310, y: 70, islet: 'c', stone: 'c' },
  ],
  landing: { stone: 'am-open', x: -170, y: 22 },
  landingLinks: [],
  port: { x: 150, y: 125 },
  exits: [
    {
      id: 'garden-sky',
      kind: 'sky',
      to: 'hearths',
      from: 'am7-open',
      landing: 'em-open',
      raisedBy: { flag: GARDEN_SKY_FLAG },
      label: 'Sky-bridge to Twin Hearths',
    },
    { id: 'garden-mist-hearths', kind: 'mist', to: 'hearths', from: null, landing: null, label: 'Walk around by the mist path to Twin Hearths' },
    { id: 'garden-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
    { id: 'garden-mist-lantern', kind: 'mist', to: 'lantern', from: null, landing: null, label: 'Mist path back to Lantern Bridge' },
  ],
  // The Bloomwing first: it is what sings as Lumen arrives (and what "hear it again" and "Lumen, help" refer to).
  puzzles: [bloomwing, flowers, gate],
  invitation,
};
