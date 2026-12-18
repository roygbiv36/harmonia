/**
 * Drawing geometry of the world (pure, tested): where bridges start and end, where their planks and lit beads sit,
 * and the path Lumen walks. The encoding (docs/game/GAME-DESIGN.md §2): one plank per moving finger, one lit bead per
 * kept common tone, and a sag that grows with the transition cost.
 */
import { ISLANDS, ISLET_RIM, rimPoint, ropePoint, type BridgeEncoding, type IslandId, type LumenPlace, type Point, type WorldState } from '../../game';
import { placePos } from '../../game';

/** Lumen stands beside the stone (not on it), at this offset from the stone's foot. */
export const STAND_OFFSET: Point = { x: 26, y: 6 };

/** Rim of the ground under a place: an islet, the island land (a chordless landing or a stone on land). */
export function groundRim(place: LumenPlace): { rx: number; ry: number } {
  const def = ISLANDS[place.island];
  if (place.stone === null) return { rx: 40, ry: 10 };
  if (def.kind === 'hub') return ISLET_RIM;
  const s = def.stones.find((x) => x.id === place.stone);
  return s && s.islet ? ISLET_RIM : { rx: 44, ry: 12 };
}

export interface BridgeGeometry {
  a: Point;
  b: Point;
  sag: number;
  /** SVG path of the walking rope (a quadratic curve between the rims). */
  path: string;
  /** Upper hand-rail path (lit beads hang on it). */
  rail: string;
  /** Plank centres and their angle (degrees), one per moving finger. */
  planks: { x: number; y: number; angle: number }[];
  /** Lit beads, one per common tone. */
  beads: Point[];
}

function quad(a: Point, b: Point, sag: number, lift = 0): string {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag * 2 - lift };
  return `M${a.x.toFixed(1)} ${(a.y - lift).toFixed(1)} Q${mid.x.toFixed(1)} ${mid.y.toFixed(1)} ${b.x.toFixed(1)} ${(b.y - lift).toFixed(1)}`;
}

function angleAt(a: Point, b: Point, sag: number, t: number): number {
  const p0 = ropePoint(a, b, sag, Math.max(0, t - 0.02));
  const p1 = ropePoint(a, b, sag, Math.min(1, t + 0.02));
  return (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;
}

/** Bridge geometry between two ground centres (rims from {@link groundRim}). */
export function bridgeGeometry(
  fromPos: Point,
  fromRim: { rx: number; ry: number },
  toPos: Point,
  toRim: { rx: number; ry: number },
  bridge: Pick<BridgeEncoding, 'planks' | 'commonTones' | 'sag'>,
): BridgeGeometry {
  const a = rimPoint(fromPos, toPos, fromRim);
  const b = rimPoint(toPos, fromPos, toRim);
  const sag = bridge.sag;
  const n = Math.max(1, bridge.planks.length);
  const planks = Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / (n + 1);
    const p = ropePoint(a, b, sag, t);
    return { x: p.x, y: p.y, angle: angleAt(a, b, sag, t) };
  });
  const k = bridge.commonTones.length;
  const RAIL = 12;
  const beads = Array.from({ length: k }, (_, i) => {
    const t = (i + 1) / (k + 1);
    const p = ropePoint(a, b, sag, t);
    return { x: p.x, y: p.y - RAIL };
  });
  return { a, b, sag, path: quad(a, b, sag), rail: quad(a, b, sag, RAIL), planks, beads };
}

/** A sky-bridge arches upward between two far points. */
export function skyArc(a: Point, b: Point): string {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - Math.min(380, d * 0.32) };
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${mid.x.toFixed(1)} ${mid.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function quadPoint(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

/** Points along a sky-bridge arc (Lumen walks it). */
export function skyArcPoint(a: Point, b: Point, t: number): Point {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - Math.min(380, d * 0.32) };
  return quadPoint(a, c, b, t);
}

/** Where Lumen stands at a place (beside the stone, or on the landing). */
export function standPos(world: WorldState, place: LumenPlace): Point {
  const p = placePos(world, place);
  return place.stone === null ? p : { x: p.x + STAND_OFFSET.x, y: p.y + STAND_OFFSET.y };
}

/**
 * The polyline Lumen walks across a bridge: from beside the stone to the rim, along the sagging rope, to the far rim
 * and beside the far stone. Sky-bridges follow their arc.
 */
export function walkPolyline(world: WorldState, from: LumenPlace, to: LumenPlace, sag: number, via: 'bridge' | 'sky' | 'back'): Point[] {
  const a = placePos(world, from);
  const b = placePos(world, to);
  const s0 = standPos(world, from);
  const s1 = standPos(world, to);
  if (via === 'sky') return Array.from({ length: 25 }, (_, i) => skyArcPoint(s0, s1, i / 24));
  const ra = rimPoint(a, b, groundRim(from));
  const rb = rimPoint(b, a, groundRim(to));
  const rope = Array.from({ length: 17 }, (_, i) => ropePoint(ra, rb, sag, i / 16));
  return [s0, ...rope, s1];
}

/** A point at fraction t (0…1) of a polyline's length. */
export function pointAlong(points: readonly Point[], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || t <= 0) return points[0]!;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    lengths.push(d);
    total += d;
  }
  if (t >= 1 || total === 0) return points[points.length - 1]!;
  let goal = t * total;
  for (let i = 0; i < lengths.length; i += 1) {
    const d = lengths[i]!;
    if (goal <= d) {
      const f = d === 0 ? 0 : goal / d;
      const p = points[i]!;
      const q = points[i + 1]!;
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
    }
    goal -= d;
  }
  return points[points.length - 1]!;
}

/** Island art placement (top-surface centre → the sprite's origin). */
export function islandCenter(id: IslandId): Point {
  return ISLANDS[id].center;
}
