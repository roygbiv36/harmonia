/**
 * The world reducer: pure steps that move Lumen, build bridges and feed events to the puzzle kit. The app layer
 * (src/app/world.ts) turns the results into sound, announcements and persistence.
 */
import { getVoicing } from '../catalog';
import { bridgeKey, encodeBridge, skyBridgeKey } from './bridges';
import { ARCH_BRIDGE_FLAG, ISLANDS, type ExitDef } from './islands';
import { discoverAround, exitOpen, reachable, type LayoutSettings, type Reachable } from './layout';
import { reducePuzzles } from './puzzles/engine';
import type { PuzzleSpec } from './puzzles/types';
import type { GameEvent, IslandId, LumenPlace, PlaySource, Reaction, TravelKind, WorldState } from './types';

export interface MoveInfo {
  from: LumenPlace;
  to: LumenPlace;
  via: TravelKind;
  /** Bridge crossed (bridge key), or null for a mist path. */
  bridge: string | null;
  /** Transition cost of the crossing (walk duration), 0 for mist. */
  cost: number;
}

export interface StepResult {
  world: WorldState;
  reactions: Reaction[];
  moved: MoveInfo | null;
}

const START_STONE = 'em-open';

/** A fresh world. First run: Lumen at the Listening Arch's threshold. Returning learners: Moss Hollow, on Em. */
export function createWorld(opts: { introDone?: boolean } = {}): WorldState {
  const introDone = opts.introDone ?? false;
  const hubLanding = ISLANDS.moss.landing;
  const lumen: LumenPlace = introDone ? { island: 'moss', stone: START_STONE } : { island: 'arch', stone: null };
  return {
    version: 1,
    lumen,
    hubStone: START_STONE,
    flags: {},
    companions: [],
    lanterns: [],
    home: null,
    discovered: { [START_STONE]: { x: hubLanding.x, y: hubLanding.y } },
    visitedStones: introDone ? [`moss:${START_STONE}`] : [],
    built: [],
    visited: [lumen.island],
    introDone,
  };
}

function unique<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? (list as T[]) : [...list, item];
}

/** Puts Lumen somewhere: records the visit, the hub stone, and discovers the hub's neighbors around it. */
export function placeLumen(world: WorldState, place: LumenPlace, settings: LayoutSettings): WorldState {
  let w: WorldState = {
    ...world,
    lumen: place,
    visited: unique(world.visited, place.island),
    visitedStones: place.stone ? unique(world.visitedStones, `${place.island}:${place.stone}`) : world.visitedStones,
  };
  if (place.island === 'moss' && place.stone) {
    w = { ...w, hubStone: place.stone };
    w = discoverAround(w, place.stone, settings);
  }
  return w;
}

/** Discovers the hub stones around Lumen (after loading, or when the neighbor filters change). */
export function ensureWorld(world: WorldState, settings: LayoutSettings): WorldState {
  if (world.lumen.island !== 'moss' || !world.lumen.stone) return world;
  return discoverAround(world, world.lumen.stone, settings);
}

/** Puzzles listening on an island. */
export function puzzlesOn(islandId: IslandId): readonly PuzzleSpec[] {
  return ISLANDS[islandId].puzzles;
}

function feed(world: WorldState, islandId: IslandId, event: GameEvent, stone: string | null): { world: WorldState; reactions: Reaction[] } {
  return reducePuzzles(puzzlesOn(islandId), world, event, { world, stone });
}

/** The reachable target for a stone id (optionally on a given island), or null when it is not in reach. */
export function findReachable(world: WorldState, stone: string, settings: LayoutSettings, islandId?: IslandId): Reachable | null {
  return reachable(world, settings).find((r) => r.stone === stone && (islandId === undefined || r.island === islandId)) ?? null;
}

/**
 * Lumen crosses to a reachable stone because its chord was played (heard, touched or keyed): the bridge becomes solid,
 * Lumen moves, and the chord reaches the puzzles of the island it was played on (and of the island it lands on).
 * Unreachable targets change nothing.
 */
export function cross(world: WorldState, stone: string, source: PlaySource, settings: LayoutSettings, via: TravelKind = 'bridge'): StepResult {
  const target = findReachable(world, stone, settings);
  if (!target) return { world, reactions: [], moved: null };
  const from = world.lumen;
  const fromVoicing = from.stone ? (getVoicing(from.stone) ?? null) : null;
  const toVoicing = getVoicing(target.stone);
  if (!toVoicing) return { world, reactions: [], moved: null };
  const key = target.kind === 'sky' && target.exitId ? skyBridgeKey(target.exitId) : bridgeKey(from.island, from.stone, target.stone);
  const reactions: Reaction[] = [];
  let w: WorldState = world;
  if (!w.built.includes(key)) {
    w = { ...w, built: [...w.built, key] };
    reactions.push({
      kind: 'bridge-built',
      target: key,
      text: target.kind === 'sky' ? `You cross the sky-bridge to ${ISLANDS[target.island].name}.` : `A bridge of ${toVoicing.displayName} forms.`,
    });
  }
  if (from.island === 'arch' && from.stone === null) w = { ...w, flags: { ...w.flags, [ARCH_BRIDGE_FLAG]: true } };
  const cost = encodeBridge(fromVoicing, toVoicing).cost;
  const to: LumenPlace = { island: target.island, stone: target.stone };
  const event: GameEvent = { type: 'chord', voicingId: toVoicing.id, fromId: fromVoicing?.id ?? null, source };
  // The chord was played where Lumen stood: that island's creatures and lanterns hear it first.
  const r1 = feed(w, from.island, event, from.stone);
  w = r1.world;
  reactions.push(...r1.reactions);
  w = placeLumen(w, to, settings);
  if (to.island !== from.island) {
    const r2 = feed(w, to.island, event, to.stone);
    w = r2.world;
    reactions.push(...r2.reactions);
  }
  return {
    world: w,
    reactions,
    moved: { from, to, via: target.kind === 'sky' ? 'sky' : via, bridge: key, cost },
  };
}

/** The chord Lumen stands on was played (Space, a swipe, or heard on the guitar): its lanterns and creatures hear it. */
export function playHere(world: WorldState, voicingId: string, source: PlaySource): StepResult {
  const { island: islandId, stone } = world.lumen;
  if (stone !== voicingId || !getVoicing(voicingId)) return { world, reactions: [], moved: null };
  const r = feed(world, islandId, { type: 'chord', voicingId, fromId: stone, source }, stone);
  return { world: r.world, reactions: r.reactions, moved: null };
}

/** A single note (a heard pluck, or a string touched on screen) reaches the island's runes. */
export function playNote(world: WorldState, midi: number, string: number | null, source: PlaySource): StepResult {
  const { island: islandId, stone } = world.lumen;
  const r = feed(world, islandId, { type: 'note', midi, string, source }, stone);
  return { world: r.world, reactions: r.reactions, moved: null };
}

/** Asks a creature or a lantern (by id) to sing, or a creature for its next hint. */
export function ask(world: WorldState, kind: 'request' | 'hint', target: string): StepResult {
  const event: GameEvent = kind === 'request' ? { type: 'request', target } : { type: 'hint', target };
  let w = world;
  const reactions: Reaction[] = [];
  for (const id of Object.keys(ISLANDS) as IslandId[]) {
    const r = reducePuzzles(puzzlesOn(id), w, event, { world: w, stone: w.lumen.island === id ? w.lumen.stone : '@away' });
    w = r.world;
    reactions.push(...r.reactions);
  }
  return { world: w, reactions, moved: null };
}

/** Exits available from where Lumen stands: every mist path of the island, and the sky-bridges from its stone. */
export function exitsHere(world: WorldState): { exit: ExitDef; open: boolean }[] {
  const def = ISLANDS[world.lumen.island];
  return def.exits
    .filter((e) => e.kind === 'mist' || e.from === world.lumen.stone)
    .map((exit) => ({ exit, open: exitOpen(world, exit) }));
}

/** Where a mist path (or a legacy sky-bridge) lands: the destination's arrival place. */
export function arrivalFor(world: WorldState, exit: ExitDef): LumenPlace {
  const dest = ISLANDS[exit.to];
  if (dest.kind === 'hub') return { island: 'moss', stone: world.hubStone };
  if (dest.kind === 'authored') {
    // The Listening Arch keeps its first bridge: once it is built, Lumen arrives on Em instead of the threshold.
    if (exit.landing === null && dest.id === 'arch' && world.flags[ARCH_BRIDGE_FLAG]) return { island: 'arch', stone: 'em-open' };
    return { island: dest.id, stone: exit.landing ?? dest.landing.stone };
  }
  return { island: dest.id, stone: null };
}

/**
 * Lumen walks a mist path (always open) to another island. Legacy islands (3–7 in G1) are not walkable places yet:
 * the move is refused here and the app opens their discovery scene instead.
 */
export function walkMist(world: WorldState, exitId: string, settings: LayoutSettings): StepResult {
  const def = ISLANDS[world.lumen.island];
  const exit = def.exits.find((e) => e.id === exitId && e.kind === 'mist');
  if (!exit || ISLANDS[exit.to].kind === 'legacy') return { world, reactions: [], moved: null };
  const to = arrivalFor(world, exit);
  const from = world.lumen;
  const w = placeLumen(world, to, settings);
  return { world: w, reactions: [], moved: { from, to, via: 'mist', bridge: null, cost: 0 } };
}

/** Travel straight to an island from the archipelago map (the same mist walk, from anywhere). */
export function travelTo(world: WorldState, islandId: IslandId, settings: LayoutSettings): StepResult {
  if (islandId === world.lumen.island || ISLANDS[islandId].kind === 'legacy') return { world, reactions: [], moved: null };
  const exit: ExitDef = { id: `map-${islandId}`, kind: 'mist', to: islandId, from: null, landing: ISLANDS[islandId].kind === 'authored' ? ISLANDS[islandId].landing.stone : null, label: '' };
  const to = arrivalFor(world, exit);
  const from = world.lumen;
  return { world: placeLumen(world, to, settings), reactions: [], moved: { from, to, via: 'mist', bridge: null, cost: 0 } };
}

/**
 * The current chord changed outside the world (a phrase entry, an easier shape, Library): Lumen follows. On the same
 * island it steps to that stone when it stands there; otherwise it goes to Moss Hollow, where every chord has a stone.
 */
export function followChord(world: WorldState, voicingId: string, settings: LayoutSettings): StepResult {
  if (world.lumen.stone === voicingId || !getVoicing(voicingId)) return { world, reactions: [], moved: null };
  const here = ISLANDS[world.lumen.island];
  const from = world.lumen;
  const to: LumenPlace = here.kind === 'authored' && here.stones.some((s) => s.id === voicingId)
    ? { island: here.id, stone: voicingId }
    : { island: 'moss', stone: voicingId };
  const w = placeLumen(world, to, settings);
  return { world: w, reactions: [], moved: { from, to, via: 'select', bridge: null, cost: 0 } };
}

/** "Skip intro": Lumen walks the mist to Moss Hollow, on Em, for free exploration (introDone persists). */
export function skipIntro(world: WorldState, settings: LayoutSettings): StepResult {
  const from = world.lumen;
  const to: LumenPlace = { island: 'moss', stone: world.hubStone || START_STONE };
  const w = placeLumen({ ...world, introDone: true }, to, settings);
  return { world: w, reactions: [], moved: from.island === to.island && from.stone === to.stone ? null : { from, to, via: 'intro', bridge: null, cost: 0 } };
}

/** "Replay the introduction": the Listening Arch starts over (its runes, bridge and Hummer); the rest of the world stays. */
export function replayIntro(world: WorldState): WorldState {
  const flags = Object.fromEntries(Object.entries(world.flags).filter(([k]) => !k.startsWith('arch') && !k.startsWith('hummer-em7')));
  return {
    ...world,
    introDone: false,
    lumen: { island: 'arch', stone: null },
    flags,
    companions: world.companions.filter((c) => c !== 'hummer-em7'),
    lanterns: world.lanterns.filter((l) => !l.startsWith('rune-')),
    built: world.built.filter((b) => !b.startsWith('arch:') && b !== skyBridgeKey('arch-sky')),
  };
}
