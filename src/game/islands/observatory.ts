/**
 * Island 5, the Quiet Observatory (lesson d5-open-question, docs/game/GAME-DESIGN.md §4–5, CURRICULUM.md "Open
 * question"). A telescope rests on a closed dome between two stones, Cmaj7 (x32000) and C (x32010). The only string
 * that changes between them is the B string: open B3 in Cmaj7, fret 1 = C4 in C (computed from the voicings, see the
 * tests).
 *
 * 1. The telescope's two rings light for Cmaj7 and then C: playing Cmaj7, then C, swings it up toward the dome.
 * 2. Then the B string itself, note by note: pluck the open B string (B3) and the B star lights; press fret 1 and
 *    pluck again (C4) and the C star lights, a step higher. B → C opens the sky dome, revealing a constellation that
 *    points the way to the Falling Stones, and raises the sky-bridge there from C. The mist path walks around.
 *
 * Imports from '../islands' and '../puzzles/types' are type-only (see registry.ts).
 */
import { STANDARD_TUNING } from '../../domain/pitch';
import type { IslandDef } from '../islands';
import { isLit, isSolved } from '../puzzles/engine';
import type { LanternSetSpec } from '../puzzles/types';
import type { WorldState } from '../types';

export const OBS_TELESCOPE_ID = 'observatory-telescope';
export const OBS_DOME_ID = 'observatory-dome';
export const OBS_ALIGNED_FLAG = 'observatory.aligned';
export const OBS_OPEN_FLAG = 'observatory.open';
export const RING_CMAJ7 = 'ring-cmaj7';
export const RING_C = 'ring-c';
export const STAR_B = 'star-b';
export const STAR_C = 'star-c';

/** The B string (index 4, low to high). */
export const B_STRING = 4;
/** B3: the open B string, as Cmaj7 rings it. */
export const B3 = STANDARD_TUNING.openMidi[B_STRING]!;
/** C4: the B string at fret 1, as C rings it. */
export const C4 = B3 + 1;

const telescope: LanternSetSpec = {
  kind: 'lanterns',
  id: OBS_TELESCOPE_ID,
  island: 'observatory',
  name: 'The telescope',
  trigger: 'chord',
  words: { lit: 'glowing', dark: 'dim', lights: 'glows', ask: 'Wake the telescope: play' },
  lanterns: [
    { id: RING_CMAJ7, label: "telescope's Cmaj7 ring", match: { kind: 'voicing', id: 'cmaj7-open' }, voicingId: 'cmaj7-open', hint: 'play Cmaj7' },
    {
      id: RING_C,
      label: "telescope's C ring",
      // Cmaj7, then C: the second ring listens once the first glows.
      match: { kind: 'all', of: [{ kind: 'voicing', id: 'c-open' }, { kind: 'lit', lantern: RING_CMAJ7 }] },
      voicingId: 'c-open',
      hint: 'play C after Cmaj7',
    },
  ],
  bypass: { exit: 'observatory-mist-stones', label: 'Walk around by the mist path to the Falling Stones' },
  onSolve: [{ kind: 'setFlag', flag: OBS_ALIGNED_FLAG, value: true }],
  solvedText: 'Cmaj7, then C: the telescope swings up toward the dome. Only the B string changed. Now listen to it alone: pluck the open B string.',
};

const dome: LanternSetSpec = {
  kind: 'lanterns',
  id: OBS_DOME_ID,
  island: 'observatory',
  name: 'The sky dome',
  trigger: 'note',
  words: { lit: 'shining', dark: 'dark', lights: 'shines' },
  lanterns: [
    {
      id: STAR_B,
      label: 'B star',
      match: { kind: 'all', of: [{ kind: 'flag', flag: OBS_ALIGNED_FLAG }, { kind: 'openString', string: B_STRING }] },
      pluck: { string: B_STRING, voicingId: null },
      hint: 'Pluck the open B string, the second thinnest: B, as Cmaj7 rings it.',
    },
    {
      id: STAR_C,
      label: 'C star',
      match: { kind: 'all', of: [{ kind: 'lit', lantern: STAR_B }, { kind: 'noteMidi', midi: C4 }] },
      pluck: { string: B_STRING, voicingId: 'c-open' },
      hint: 'Press the B string at fret 1 with your index finger and pluck it: C, one small step above B, as C rings it.',
    },
  ],
  bypass: { exit: 'observatory-mist-stones', label: 'Walk around by the mist path to the Falling Stones' },
  onSolve: [{ kind: 'setFlag', flag: OBS_OPEN_FLAG, value: true }],
  solvedText: 'B, then C: the dome opens to the night. A constellation points the way to the Falling Stones, and a sky-bridge rises from C.',
  completesLesson: true,
};

function invitation(world: WorldState, live: boolean): string | null {
  if (!isSolved(world, OBS_TELESCOPE_ID)) {
    if (!isLit(world, RING_CMAJ7)) return live ? 'The telescope rests. Play Cmaj7, then C, to swing it.' : 'The telescope rests. Play Cmaj7, then C.';
    return live ? 'Cmaj7 glows in the telescope. Now play C: only your index finger is added, on the B string.' : 'Cmaj7 glows. Now play C.';
  }
  if (!isSolved(world, OBS_DOME_ID)) {
    if (!isLit(world, STAR_B)) return live ? 'Listen to the B string alone: pluck it open. That is B.' : 'Touch the B star to hear the open B string.';
    return live ? 'Now press the B string at fret 1 and pluck it: C, one step higher.' : 'Touch the C star: the B string at fret 1.';
  }
  if (world.lumen.stone === 'c-open') return live ? 'The constellation points to the Falling Stones. A sky-bridge rises from C: play the chord carved at its far end to cross.' : 'The constellation points to the Falling Stones. A sky-bridge rises from C.';
  return 'The dome is open. The sky-bridge to the Falling Stones rises from C.';
}

export const OBSERVATORY: IslandDef = {
  id: 'observatory',
  name: 'The Quiet Observatory',
  order: 5,
  kind: 'authored',
  center: { x: 880, y: -820 },
  region: 'ivory',
  lessonId: 'd5-open-question',
  land: { rx: 260, ry: 54 },
  stones: [
    { id: 'cmaj7-open', x: -175, y: 26, islet: null, stone: 'b' },
    { id: 'c-open', x: 165, y: 30, islet: null, stone: 'a' },
  ],
  landing: { stone: 'cmaj7-open', x: -175, y: 26 },
  landingLinks: [],
  port: { x: 0, y: 170 },
  exits: [
    {
      id: 'observatory-sky',
      kind: 'sky',
      to: 'stones',
      from: 'c-open',
      landing: null,
      raisedBy: { flag: OBS_OPEN_FLAG },
      label: 'Sky-bridge to the Falling Stones',
    },
    { id: 'observatory-mist-stones', kind: 'mist', to: 'stones', from: null, landing: null, label: 'Walk around by the mist path to the Falling Stones' },
    { id: 'observatory-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
    { id: 'observatory-mist-hearths', kind: 'mist', to: 'hearths', from: null, landing: null, label: 'Mist path back to Twin Hearths' },
  ],
  puzzles: [telescope, dome],
  singsOnArrival: true,
  invitation,
};
