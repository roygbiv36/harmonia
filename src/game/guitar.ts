/**
 * Guitar-only play (docs/game/GAME-DESIGN.md §9). Pure helpers that let every choice be made by playing:
 * - signposts: the forks of an island (a sky-bridge onward, the mist paths, the tuner offer), each carved with a string
 *   glyph (A, D, G, B) and chosen by double-plucking that string;
 * - the onward sky-bridge's far bridgehead chord (a discovery island's first chord), crossed by playing it;
 * - the current target, which the hear gesture makes sing and the help gesture explains.
 */
import { getExercise, getVoicing } from '../catalog';
import { ARCH_RUNES_ID, ISLANDS, ISLAND_IDS, type ExitDef } from './islands';
import { exitOpen } from './layout';
import { allLit, isFriend, isLit, isSolved, nextStep } from './puzzles';
import type { BassStepsSpec, EchoSpec, LanternSetSpec } from './puzzles';
import type { IslandId, WorldState } from './types';
import type { SignString } from './gestures';

/** 'keep' keeps the Loom's woven song (id = the weave puzzle); 'songbook' opens Lumen's songbook (id 'songbook'). */
export type SignKind = 'sky' | 'mist' | 'tuner' | 'keep' | 'songbook' | 'map';

export interface SignOption {
  /** The carved string: A (1), D (2), G (3) or B (4). */
  string: SignString;
  kind: SignKind;
  /** The exit id (sky, mist) or 'tuner'. */
  id: string;
  label: string;
  /** Destination island (sky, mist). */
  to?: IslandId;
  /** A sky-bridge onward: its far bridgehead chord (playing it crosses too). */
  chord?: string;
}

const SIGN_STRINGS: readonly SignString[] = [1, 2, 3, 4];

/** The way onward to a discovery island (G1 legacy islands): open sky-bridges from Lumen's stone. */
export function onwardExits(world: WorldState): ExitDef[] {
  const def = ISLANDS[world.lumen.island];
  return def.exits.filter((e) => e.kind === 'sky' && e.from === world.lumen.stone && exitOpen(world, e) && ISLANDS[e.to].kind === 'legacy');
}

/** The far bridgehead chord of a sky-bridge to a discovery island: the first chord its discovery plays. */
export function bridgeheadChord(exit: ExitDef): string | null {
  const lessonId = ISLANDS[exit.to].lessonId;
  const id = lessonId ? getExercise(lessonId)?.referenceVoicingIds[0] : undefined;
  return id && getVoicing(id) ? id : null;
}

function islandDone(world: WorldState, id: IslandId): boolean {
  return Boolean(world.flags[`done.${id}`]) || world.visited.includes(id);
}

/**
 * The signposts where Lumen stands: the sky-bridge onward first, then the mist paths (in Moss Hollow, the four next
 * islands not yet visited, in journey order), then the tuner offer when there is room. At most four (A, D, G, B).
 */
export function signposts(world: WorldState, opts: { tuner?: boolean } = {}): SignOption[] {
  const def = ISLANDS[world.lumen.island];
  const out: Omit<SignOption, 'string'>[] = [];
  // The Loom's own boards come first, so their carved strings never move (A keeps the song, D opens the songbook).
  for (const p of def.puzzles) {
    if (p.kind !== 'weave') continue;
    out.push({ kind: 'keep', id: p.id, label: 'Keep this song' });
    out.push({ kind: 'songbook', id: 'songbook', label: 'Open the songbook' });
  }
  for (const e of onwardExits(world)) out.push({ kind: 'sky', id: e.id, label: e.label, to: e.to, chord: bridgeheadChord(e) ?? undefined });
  let mist = def.exits.filter((e) => e.kind === 'mist');
  if (def.kind === 'hub') {
    const order = (e: ExitDef) => (islandDone(world, e.to) ? 100 : 0) + ISLAND_IDS.indexOf(e.to);
    mist = [...mist].sort((a, b) => order(a) - order(b));
  }
  for (const e of mist) out.push({ kind: 'mist', id: e.id, label: e.label, to: e.to });
  // G3: the hub's last board opens the archipelago map, where every island's chord travels there (guitar-only travel
  // to any island; the three next mist paths keep their boards).
  const map = def.kind === 'hub';
  const room = SIGN_STRINGS.length - (map ? 1 : 0);
  if (opts.tuner) {
    if (out.length >= room) out.length = room - 1;
    out.push({ kind: 'tuner', id: 'tuner', label: 'Tune the guitar' });
  }
  if (map) {
    if (out.length > room) out.length = room;
    out.push({ kind: 'map', id: 'map', label: 'Open the map' });
  }
  return out.slice(0, SIGN_STRINGS.length).map((o, i) => ({ ...o, string: SIGN_STRINGS[i]! }));
}

/**
 * Signposts answer double-plucks only when single plucks are not a puzzle's input: while the arch runes are dark,
 * plucking a string twice is lighting runes, not choosing a path (a strum wakes every rune, so nobody is stuck).
 */
export function signpostsListen(world: WorldState): boolean {
  return !(world.lumen.island === 'arch' && !isSolved(world, ARCH_RUNES_ID) && world.lumen.stone === null);
}

export type Target =
  | { kind: 'echo'; puzzle: string; creature: string; voicingId: string }
  | { kind: 'lantern'; lantern: string; voicingId: string }
  | { kind: 'choice'; puzzle: string; options: string[] }
  | { kind: 'rune'; lantern: string; openString: number }
  /** G2: a note lantern (the Observatory's stars): one string of a shape, plucked. */
  | { kind: 'note'; puzzle: string; lantern: string; pluck: { string: number; voicingId: string | null } }
  | { kind: 'steps'; puzzle: string; voicingId: string | null; label: string }
  | { kind: 'weave'; puzzle: string }
  | null;

/** What the world is waiting for where Lumen stands (what "hear it again" and "Lumen, help" refer to). */
export function currentTarget(world: WorldState): Target {
  const def = ISLANDS[world.lumen.island];
  for (const p of def.puzzles) {
    if (isSolved(world, p.id)) continue;
    if (p.kind === 'echo') {
      const spec = p as EchoSpec;
      if (isFriend(world, spec.creature)) continue;
      if (world.lumen.stone === null) continue; // the threshold: the runes come first
      return { kind: 'echo', puzzle: spec.id, creature: spec.creature, voicingId: spec.sings };
    }
    if (p.kind === 'lanterns') {
      const spec = p as LanternSetSpec;
      const dark = spec.lanterns.find((l) => !isLit(world, l.id));
      if (dark) {
        if (dark.voicingId) return { kind: 'lantern', lantern: dark.id, voicingId: dark.voicingId };
        if (dark.pluck) return { kind: 'note', puzzle: spec.id, lantern: dark.id, pluck: dark.pluck };
        // Runes are the threshold's puzzle: once Lumen has crossed on, they no longer ask for attention.
        if (dark.openString !== undefined && world.lumen.stone === null) return { kind: 'rune', lantern: dark.id, openString: dark.openString };
        if (dark.openString !== undefined) continue;
      }
      if (spec.choice && allLit(spec, world)) return { kind: 'choice', puzzle: spec.id, options: spec.choice.options };
    }
    if (p.kind === 'bass-steps' && !p.optional) {
      const spec = p as BassStepsSpec;
      const i = nextStep(spec, world);
      return { kind: 'steps', puzzle: spec.id, voicingId: spec.voicings?.[i] ?? null, label: spec.labels[i] ?? '' };
    }
    if (p.kind === 'weave') return { kind: 'weave', puzzle: p.id };
  }
  return null;
}

/** The id the hint counter keys on (a target changing resets the count). */
export function targetKey(t: Target): string | null {
  if (!t) return null;
  if (t.kind === 'echo') return t.puzzle;
  if (t.kind === 'choice' || t.kind === 'steps' || t.kind === 'weave') return t.puzzle;
  return t.lantern;
}

