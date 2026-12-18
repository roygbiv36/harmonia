/**
 * Island 7, the Loom (lesson d7-make-a-phrase, docs/game/GAME-DESIGN.md §5). Seven stones stand in a ring before a great
 * loom. The route Lumen walks over them, by playing their chords, is woven into a tapestry: the song. A signpost carved
 * with a string glyph keeps it (double-pluck that string, or tap): the song is saved in Lumen's songbook as a real saved
 * sequence with the same voicing ids. A song of three or more stones completes the lesson. Stepping back and walking a
 * different last stone changes the ending.
 *
 * Imports from '../islands' and '../puzzles/types' are type-only (see registry.ts).
 */
import { getVoicing } from '../../catalog';
import { createSequence } from '../../domain';
import type { Sequence } from '../../domain';
import type { IslandDef } from '../islands';
import type { WeaveSpec } from '../puzzles/types';
import type { WorldState } from '../types';
import { LOOM_BRIDGEHEAD } from './stones';

export const LOOM_WEAVE_ID = 'loom-weave';
export const LOOM_DONE_FLAG = 'done.loom';
/** Signpost options of the Loom (guitar.ts): keep the woven song, open the songbook. */
export const LOOM_KEEP_SIGN = 'loom-keep';
export const SONGBOOK_SIGN = 'songbook';

/** The Loom's stones: shapes met on the journey (CURRICULUM lesson 7's choice step). */
export const LOOM_STONES = ['em-open', 'am7-open', LOOM_BRIDGEHEAD, 'cmaj7-open', 'g-open', 'd-open', 'dsus2-open'] as const;

/** Where the tapestry hangs in the loom's frame (island-local units; the art leaves the warp empty there). */
export const TAPESTRY = { x: -120, y: -225, w: 240, h: 170 } as const;

export const WEAVE: WeaveSpec = {
  kind: 'weave',
  id: LOOM_WEAVE_ID,
  island: 'loom',
  name: 'The loom',
  completesLesson: true,
  stones: [...LOOM_STONES],
  min: 3,
  max: 4,
  hints: [
    'Walk three or four stones by playing their chords. Each one you cross becomes a thread in the loom.',
    'Any order is fine, and a stone can come back. Play the chord engraved on a stone to walk to it; play the one you came from to step back.',
    'When three or four threads are woven, pluck the A string twice to keep the song in Lumen’s songbook. To change the ending, step back and walk a different last stone.',
  ],
  bypass: { exit: 'loom-mist-moss', label: 'Mist path to Moss Hollow' },
  onSolve: [{ kind: 'setFlag', flag: LOOM_DONE_FLAG, value: true }],
  solvedText: 'The loom rolls your song into a scroll, and Lumen tucks it into the songbook.',
};

const list = (v: unknown): string[] => (typeof v === 'string' && v ? v.split(',') : []);

/** The world's invitation line on the Loom. */
export function loomInvitation(w: WorldState, live: boolean): string | null {
  const route = list(w.flags[`${LOOM_WEAVE_ID}.route`]);
  const kept = list(w.flags[`${LOOM_WEAVE_ID}.kept`]);
  if (route.length === 0) {
    return live
      ? 'Walk three or four stones by playing their chords. The loom weaves the way you walk into a song.'
      : 'Walk three or four stones (tap a stone twice). The loom weaves the way you walk into a song.';
  }
  if (route.length < WEAVE.min) {
    const more = WEAVE.min - route.length;
    return `${route.length} thread${route.length === 1 ? '' : 's'} woven. Walk ${more} more stone${more === 1 ? '' : 's'}.`;
  }
  if (kept.join(',') === route.join(',')) {
    return live ? 'Kept in the songbook. Pluck the D string twice to open it, or walk on to weave another song.' : 'Kept in the songbook. Open it from the signpost, or walk on to weave another song.';
  }
  return live
    ? 'Pluck the A string twice to keep this song, or step back and walk a different last stone to change its ending.'
    : 'Keep this song at the signpost, or step back and walk a different last stone to change its ending.';
}

export const LOOM: IslandDef = {
  id: 'loom',
  name: 'The Loom',
  order: 7,
  kind: 'authored',
  center: { x: 700, y: 980 },
  region: 'tide',
  lessonId: 'd7-make-a-phrase',
  land: { rx: 120, ry: 28 },
  stones: [
    { id: 'em-open', x: -130, y: 55, islet: null, stone: 'a' },
    { id: 'am7-open', x: -130, y: 178, islet: null, stone: 'b' },
    { id: LOOM_BRIDGEHEAD, x: -44, y: 208, islet: null, stone: 'c' },
    { id: 'cmaj7-open', x: 44, y: 208, islet: null, stone: 'a' },
    { id: 'g-open', x: 130, y: 178, islet: null, stone: 'b' },
    { id: 'd-open', x: 130, y: 55, islet: null, stone: 'c' },
    { id: 'dsus2-open', x: 0, y: 85, islet: null, stone: 'a' },
  ],
  landing: { stone: null, x: 0, y: 300 },
  landingLinks: [...LOOM_STONES],
  port: { x: -330, y: 235 },
  exits: [
    { id: 'loom-mist-moss', kind: 'mist', to: 'moss', from: null, landing: null, label: 'Mist path to Moss Hollow' },
    { id: 'loom-mist-stones', kind: 'mist', to: 'stones', from: null, landing: null, label: 'Mist path back to the Falling Stones' },
  ],
  puzzles: [WEAVE],
  invitation: loomInvitation,
  interest: () => [
    { x: TAPESTRY.x, y: TAPESTRY.y - 10 },
    { x: TAPESTRY.x + TAPESTRY.w, y: TAPESTRY.y - 10 },
  ],
};

/** A stable id for the song a route makes: the same route is the same song (keeping it twice changes nothing). */
export function songId(route: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of route.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `loom-${h.toString(36)}-${route.length}`;
}

/** Default song name: the chord symbols in order ("Em – C – G"). */
export function songName(route: readonly string[]): string {
  return route.map((id) => getVoicing(id)?.displayName ?? '?').join(' – ');
}

/**
 * The saved sequence for a woven route: the same voicing ids in the same order (not just the symbols: the D/F# shapes
 * or G/D would otherwise collapse), four beats each, at the learner's tempo. Deterministic, so saving is idempotent.
 */
export function songFromRoute(route: readonly string[], opts: { now: string; tempo: number; catalogVersion: number; name?: string }): Sequence {
  const id = songId(route);
  return createSequence({
    id,
    name: opts.name ?? songName(route),
    now: opts.now,
    tempo: opts.tempo,
    catalogVersion: opts.catalogVersion,
    entries: route.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
  });
}
