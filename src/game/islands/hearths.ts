/**
 * Island 4, Twin Hearths (lesson d4-home-departure, docs/game/GAME-DESIGN.md §4–5, CURRICULUM.md "Home and
 * departure"). Two islets face each other: Em (022000) and G (320003), each with a cold hearth. Playing a chord lights
 * its hearth. Once both burn, the learner chooses home by playing that chord again at its hearth (a strum there, or
 * walking back to it): the camp, a tent with a lantern, is pitched beside it. The choice persists (WorldState.home and
 * the `hearths.home` flag), can be changed the same way at any time, and is never judged: nothing has to resolve, and
 * either hearth is a fine home. The sky-bridge onward to the Observatory leaves from the camp; the mist walks around.
 *
 * Imports from '../islands' and '../puzzles/types' are type-only (see registry.ts).
 */
import type { IslandDef } from '../islands';
import { allLit, isLit } from '../puzzles/engine';
import type { LanternSetSpec } from '../puzzles/types';
import type { WorldState } from '../types';

export const HEARTHS_ID = 'hearths-fires';
/** The chosen home chord (a voicing id), also mirrored in WorldState.home. */
export const HEARTHS_HOME_FLAG = 'hearths.home';
export const HEARTH_EM = 'hearth-em';
export const HEARTH_G = 'hearth-g';
export const HEARTHS_CHORDS = ['em-open', 'g-open'] as const;
export const HEARTH_OF: Readonly<Record<(typeof HEARTHS_CHORDS)[number], string>> = { 'em-open': HEARTH_EM, 'g-open': HEARTH_G };

const PROMPT = 'Which one feels like home, the place you would want to stop? Play that chord again by its hearth. Either is fine, and you can change it.';

const fires: LanternSetSpec = {
  kind: 'lanterns',
  id: HEARTHS_ID,
  island: 'hearths',
  name: 'The twin hearths',
  trigger: 'chord',
  words: { lit: 'burning', dark: 'cold', lights: 'catches and burns', ask: 'Light its hearth: play' },
  lanterns: [
    { id: HEARTH_EM, label: 'Em hearth', match: { kind: 'voicing', id: 'em-open' }, voicingId: 'em-open', hint: 'play Em' },
    { id: HEARTH_G, label: 'G hearth', match: { kind: 'voicing', id: 'g-open' }, voicingId: 'g-open', hint: 'play G' },
  ],
  choice: {
    flag: HEARTHS_HOME_FLAG,
    options: ['em-open', 'g-open'],
    prompt: PROMPT,
    readyText: `Both hearths burn. ${PROMPT}`,
    chosenText: 'Lumen pitches camp by the {chord} hearth. {chord} is home, for now.',
    name: 'Home',
    chosenState: '{chord}: the camp stands by its hearth (play the other chord by its hearth to move it)',
    setsHome: true,
  },
  bypass: { exit: 'hearths-mist-observatory', label: 'Walk around by the mist path to the Quiet Observatory' },
  onSolve: [{ kind: 'setFlag', flag: 'hearths.camp', value: true }],
  solvedText: 'From the camp a sky-bridge rises toward the Quiet Observatory.',
  completesLesson: true,
};

function invitation(world: WorldState, live: boolean): string | null {
  if (!isLit(world, HEARTH_EM) || !isLit(world, HEARTH_G)) {
    const cold = !isLit(world, HEARTH_EM) ? 'Em' : 'G';
    return live ? `Two cold hearths. Light them by playing their chords: the ${cold} hearth is still cold.` : `Two cold hearths. Light the ${cold} hearth by playing ${cold}.`;
  }
  if (allLit(fires, world) && typeof world.flags[HEARTHS_HOME_FLAG] !== 'string') {
    return live ? 'Both hearths burn. Which feels like home? Play that chord again by its hearth.' : 'Both hearths burn. Which feels like home? Play it again by its hearth.';
  }
  const home = world.flags[HEARTHS_HOME_FLAG];
  if (typeof home === 'string') {
    const name = home === 'g-open' ? 'G' : 'Em';
    if (world.lumen.stone === home) return live ? 'From the camp a sky-bridge rises to the Quiet Observatory. Play Cmaj7, the chord on its far end, to cross.' : 'From the camp a sky-bridge rises to the Quiet Observatory.';
    return `The camp stands by the ${name} hearth; the sky-bridge onward leaves from there. Play ${name} to go back to it, or strum here to move home.`;
  }
  return null;
}

export const HEARTHS: IslandDef = {
  id: 'hearths',
  name: 'Twin Hearths',
  order: 4,
  kind: 'authored',
  center: { x: 60, y: -1180 },
  region: 'lantern',
  lessonId: 'd4-home-departure',
  land: { rx: 120, ry: 28 },
  stones: [
    { id: 'em-open', x: -190, y: 4, islet: null, stone: 'a' },
    { id: 'g-open', x: 190, y: -4, islet: null, stone: 'b' },
  ],
  landing: { stone: 'em-open', x: -190, y: 4 },
  landingLinks: [],
  port: { x: 0, y: 200 },
  exits: [
    // The way onward leaves from home: whichever hearth the camp stands by.
    {
      id: 'hearths-sky-em',
      kind: 'sky',
      to: 'observatory',
      from: 'em-open',
      landing: 'cmaj7-open',
      raisedBy: { flag: HEARTHS_HOME_FLAG, equals: 'em-open' },
      label: 'Sky-bridge to the Quiet Observatory',
    },
    {
      id: 'hearths-sky-g',
      kind: 'sky',
      to: 'observatory',
      from: 'g-open',
      landing: 'cmaj7-open',
      raisedBy: { flag: HEARTHS_HOME_FLAG, equals: 'g-open' },
      label: 'Sky-bridge to the Quiet Observatory',
    },
    { id: 'hearths-mist-observatory', kind: 'mist', to: 'observatory', from: null, landing: null, label: 'Walk around by the mist path to the Quiet Observatory' },
    { id: 'hearths-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
    { id: 'hearths-mist-garden', kind: 'mist', to: 'garden', from: null, landing: null, label: 'Mist path back to the Color Garden' },
  ],
  puzzles: [fires],
  singsOnArrival: true,
  invitation,
};
