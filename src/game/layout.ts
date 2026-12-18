/**
 * World layout: where every stone stands and which stones Lumen can reach from where it stands.
 *
 * - Authored islands (the Listening Arch, Lantern Bridge) place their stones by hand (islands.ts). Two stones of one
 *   island are joined when one is among the other's ranked neighbors under the learner's filters.
 * - Moss Hollow, the hub, holds the whole neighbor graph. Its reachable stones are exactly rankNeighbors() of the
 *   current chord with the existing filters (the same list the old Explore scene showed). A stone gets its position
 *   the first time it comes into reach, deterministically, on a ring around the stone Lumen stands on (costlier changes
 *   a little further out), avoiding the hub's tree and the other stones. Positions are then kept (persisted), so the
 *   world never shuffles under the learner's feet.
 */
import { VOICINGS, getVoicing } from '../catalog';
import { rankNeighbors } from '../domain';
import type { NeighborFilters, Voicing } from '../domain';
import { ISLANDS, toWorld, type ExitDef, type StoneDef } from './islands';
import type { IslandId, LumenPlace, Point, WorldState } from './types';

export interface StoneView {
  id: string;
  island: IslandId;
  /** World position of the islet top (where the stone and Lumen stand). */
  pos: Point;
  islet: StoneDef['islet'];
  stone: StoneDef['stone'];
}

export type ReachKind = 'bridge' | 'sky';

export interface Reachable {
  /** Destination stone (a voicing id). */
  stone: string;
  island: IslandId;
  pos: Point;
  kind: ReachKind;
  /** Sky-bridges: the exit crossed. */
  exitId?: string;
}

export interface LayoutSettings {
  filters: Partial<NeighborFilters>;
  tonalCenterPc?: number | null;
}

/** Hub area stones may use (an ellipse around the tree island). */
export const HUB_BOUNDS = { cx: 0, cy: 60, rx: 660, ry: 600 } as const;
/** Keep-out around the hub's tree and land (stones never stand on it). */
export const HUB_KEEPOUT = { cx: 0, cy: -150, rx: 400, ry: 250 } as const;
/** Minimum distance between two stones on the hub. */
export const MIN_STONE_GAP = 136;
/** Ring radius for a newly placed neighbor: base + per unit of transition cost. */
export const RING_BASE = 150;
export const RING_PER_COST = 9;
/** Vertical squash of the placement ring (the world is seen from a three-quarter view). */
export const RING_SQUASH = 0.8;

const SLOTS = 12;

function insideEllipse(p: Point, e: { cx: number; cy: number; rx: number; ry: number }): boolean {
  const dx = (p.x - e.cx) / e.rx;
  const dy = (p.y - e.cy) / e.ry;
  return dx * dx + dy * dy <= 1;
}

/** FNV-1a: a small stable hash of a string (placement preference only; carries no meaning). */
export function stableHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function freeAt(p: Point, taken: readonly Point[]): boolean {
  return (
    insideEllipse(p, HUB_BOUNDS) &&
    !insideEllipse(p, HUB_KEEPOUT) &&
    taken.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= MIN_STONE_GAP)
  );
}

const round = (v: number): number => Math.round(v);

/**
 * Positions for `ids` (in rank order) that are not yet placed, around `center`. Pure and deterministic: the same
 * inputs always give the same positions. `costs` are the transition costs from the centre stone.
 */
export function placeAround(
  placed: Readonly<Record<string, Point>>,
  center: Point,
  ids: readonly string[],
  costs: Readonly<Record<string, number>> = {},
): Record<string, Point> {
  const out: Record<string, Point> = {};
  const taken: Point[] = Object.values(placed);
  for (const id of ids) {
    if (placed[id] || out[id]) continue;
    const pref = stableHash(id) % SLOTS;
    let spot: Point | null = null;
    for (let ring = 0; ring < 6 && !spot; ring += 1) {
      const d = RING_BASE + RING_PER_COST * (costs[id] ?? 4) + ring * 36;
      for (let k = 0; k < SLOTS && !spot; k += 1) {
        // preference first, then alternating neighbours of it: pref, pref+1, pref-1, pref+2 …
        const step = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2);
        const slot = (((pref + step) % SLOTS) + SLOTS) % SLOTS;
        const angle = ((slot + (ring % 2) * 0.5) / SLOTS) * Math.PI * 2;
        const p = { x: round(center.x + Math.cos(angle) * d), y: round(center.y + Math.sin(angle) * d * RING_SQUASH) };
        if (freeAt(p, taken)) spot = p;
      }
    }
    if (!spot) {
      // Spiral search outwards from the centre for any free spot inside the hub (rare: a crowded hub).
      for (let r = 40; r < 1400 && !spot; r += 40) {
        for (let k = 0; k < 24 && !spot; k += 1) {
          const angle = (k / 24) * Math.PI * 2;
          const p = { x: round(center.x + Math.cos(angle) * r), y: round(center.y + Math.sin(angle) * r) };
          if (freeAt(p, taken)) spot = p;
        }
      }
    }
    const final = spot ?? { x: round(center.x + MIN_STONE_GAP), y: round(center.y) };
    out[id] = final;
    taken.push(final);
  }
  return out;
}

/** Ranked neighbors of a voicing under the learner's settings (the hub's bridges). */
export function hubNeighbors(v: Voicing, settings: LayoutSettings): { id: string; cost: number }[] {
  return rankNeighbors(v, VOICINGS, { filters: settings.filters, tonalCenterPc: settings.tonalCenterPc ?? null }).map((s) => ({
    id: s.voicing.id,
    cost: s.transition.cost.total,
  }));
}

/** Places (in `world.discovered`) every hub neighbor of `stoneId` that has no position yet. Returns the same world when nothing changes. */
export function discoverAround(world: WorldState, stoneId: string, settings: LayoutSettings): WorldState {
  const v = getVoicing(stoneId);
  if (!v) return world;
  let discovered = world.discovered;
  if (!discovered[stoneId]) {
    const pos = placeAround(discovered, toWorld('moss', ISLANDS.moss.landing), [stoneId]);
    discovered = { ...discovered, ...pos };
  }
  const center = discovered[stoneId]!;
  const near = hubNeighbors(v, settings);
  const costs = Object.fromEntries(near.map((n) => [n.id, n.cost]));
  const added = placeAround(
    discovered,
    center,
    near.map((n) => n.id),
    costs,
  );
  if (Object.keys(added).length === 0) return discovered === world.discovered ? world : { ...world, discovered };
  return { ...world, discovered: { ...discovered, ...added } };
}

/** Every stone standing on an island (hub: the discovered ones, by id). */
export function stonesOn(world: WorldState, islandId: IslandId): StoneView[] {
  const def = ISLANDS[islandId];
  if (def.kind === 'hub') {
    return Object.keys(world.discovered)
      .filter((id) => getVoicing(id))
      .sort()
      .map((id) => {
        const h = stableHash(id);
        return {
          id,
          island: 'moss' as const,
          pos: world.discovered[id]!,
          islet: (['a', 'b', 'c', 'd'] as const)[h % 4]!,
          stone: (['a', 'b', 'c'] as const)[(h >>> 3) % 3]!,
        };
      });
  }
  return def.stones.map((s) => ({ id: s.id, island: islandId, pos: toWorld(islandId, s), islet: s.islet, stone: s.stone }));
}

/** World position of a place (a stone, or the island's landing). */
export function placePos(world: WorldState, place: LumenPlace): Point {
  const def = ISLANDS[place.island];
  if (place.stone === null) return toWorld(place.island, def.landing);
  if (def.kind === 'hub') return world.discovered[place.stone] ?? toWorld('moss', def.landing);
  const s = def.stones.find((x) => x.id === place.stone);
  return s ? toWorld(place.island, s) : toWorld(place.island, def.landing);
}

/** True when a sky-bridge exit is raised in this world. Mist paths are always open. */
export function exitOpen(world: WorldState, exit: ExitDef): boolean {
  if (exit.kind === 'mist' || !exit.raisedBy) return true;
  const v = world.flags[exit.raisedBy.flag];
  return exit.raisedBy.equals === undefined ? Boolean(v) : v === exit.raisedBy.equals;
}

/** Stones on authored island `islandId` joined to `stone` (island-local neighbor relation under the filters). */
function islandLinks(islandId: IslandId, stone: string, settings: LayoutSettings): string[] {
  const def = ISLANDS[islandId];
  const v = getVoicing(stone);
  if (!v) return [];
  const local = def.stones.map((s) => getVoicing(s.id)).filter((x): x is Voicing => x !== undefined);
  const forward = new Set(rankNeighbors(v, local, { filters: settings.filters }).map((s) => s.voicing.id));
  // Symmetric: a bridge exists when either end ranks the other (so a crossing can always be walked back).
  for (const other of local) {
    if (other.id === v.id || forward.has(other.id)) continue;
    if (rankNeighbors(other, [v], { filters: settings.filters }).some((s) => s.voicing.id === v.id)) forward.add(other.id);
  }
  return def.stones.map((s) => s.id).filter((id) => forward.has(id));
}

/**
 * The stones Lumen can cross to from where it stands: bridges on its island and raised sky-bridges from its stone.
 * Hub positions must already be discovered (discoverAround); missing ones are skipped.
 */
export function reachable(world: WorldState, settings: LayoutSettings): Reachable[] {
  const { island: islandId, stone } = world.lumen;
  const def = ISLANDS[islandId];
  const out: Reachable[] = [];
  if (def.kind === 'hub') {
    const v = stone ? getVoicing(stone) : undefined;
    if (v) {
      for (const n of hubNeighbors(v, settings)) {
        const pos = world.discovered[n.id];
        if (pos) out.push({ stone: n.id, island: 'moss', pos, kind: 'bridge' });
      }
    }
  } else if (def.kind === 'authored') {
    const ids = stone === null ? def.landingLinks : islandLinks(islandId, stone, settings);
    for (const id of ids) {
      const s = def.stones.find((x) => x.id === id);
      if (s) out.push({ stone: id, island: islandId, pos: toWorld(islandId, s), kind: 'bridge' });
    }
  }
  for (const exit of def.exits) {
    if (exit.kind !== 'sky' || exit.from !== stone || !exitOpen(world, exit)) continue;
    const dest = ISLANDS[exit.to];
    // A sky-bridge without its own landing arrives on the destination's landing stone (G2: islands authored later).
    const landing = exit.landing ?? dest.landing.stone;
    if (dest.kind !== 'authored' || landing === null) continue;
    const s = dest.stones.find((x) => x.id === landing);
    if (s) out.push({ stone: s.id, island: dest.id, pos: toWorld(dest.id, s), kind: 'sky', exitId: exit.id });
  }
  return out;
}
