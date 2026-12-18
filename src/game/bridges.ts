/**
 * Bridge encoding (docs/game/GAME-DESIGN.md §2 "Bridges encode the transition"). Everything is computed by src/domain
 * from the two real voicings:
 * - one carved plank per finger that moves, lifts or lands (analyzeTransition: moved + lifted + added), numbered with
 *   that finger;
 * - one lit bead on the rails per pitch class the two chords share (common tones);
 * - the sag grows with the transition cost (a harder change hangs lower), and placement puts costlier stones further.
 * Shape and count carry the meaning (never colour alone).
 */
import { analyzeTransition, preferredRootName, soundingNotes, uniquePitchClasses } from '../domain';
import type { Finger, Voicing } from '../domain';
import { ISLANDS } from './islands';
import type { IslandId, Point } from './types';

/** The six open strings as a shape (the Listening Arch's threshold, before any finger is placed). Not in the catalog. */
export const OPEN_STRINGS: Voicing = Object.freeze({
  id: 'open-strings',
  tuningId: 'standard',
  frets: [0, 0, 0, 0, 0, 0] as const,
  fingers: [null, null, null, null, null, null] as const,
  rootPc: 4,
  rootName: 'E',
  quality: 'minor',
  spelling: ['E', 'G', 'B'],
  displayName: 'Open strings',
  description: 'All six strings, nothing pressed.',
  difficulty: 1,
  tags: [],
  physicallyVerified: true,
}) as Voicing;

const FINGER_WORDS: Readonly<Record<Finger, string>> = { 1: 'index', 2: 'middle', 3: 'ring', 4: 'little' };
const STRING_WORDS = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;

export interface Plank {
  finger: Finger;
  /** lift = the finger comes off; land = it is placed; move = it goes to another string or fret. */
  kind: 'lift' | 'land' | 'move';
  /** String of the finger's destination (or of its old place when it lifts). */
  string: number;
  fret: number;
}

export interface BridgeEncoding {
  fromId: string;
  toId: string;
  planks: Plank[];
  /** Fingers that stay exactly where they are. */
  anchored: number;
  /** Shared pitch classes, spelled ("E", "G", "B"). */
  commonTones: string[];
  /** Transition cost (src/domain/transitions.ts COST_WEIGHTS). */
  cost: number;
  /** Rope sag in world units (a costlier change hangs lower). */
  sag: number;
  /** Plain-language description for screen readers and the Where-am-I panel. */
  description: string;
}

/** "1 finger moves" / "2 fingers move" / "no finger moves". */
export function fingerCountWords(n: number): string {
  if (n === 0) return 'no finger moves';
  return n === 1 ? '1 finger moves' : `${n} fingers move`;
}

/** What one plank means, in words: "ring finger lifts from the D string". */
export function plankWords(p: Plank): string {
  const f = `${FINGER_WORDS[p.finger]} finger`;
  const s = `the ${STRING_WORDS[p.string] ?? ''} string`;
  if (p.kind === 'lift') return `${f} lifts from ${s}`;
  if (p.kind === 'land') return `${f} lands on ${s}, fret ${p.fret}`;
  return `${f} moves to ${s}, fret ${p.fret}`;
}

/** Encodes the bridge from `from` (null = the open strings) to `to`. */
export function encodeBridge(from: Voicing | null, to: Voicing): BridgeEncoding {
  const a = from ?? OPEN_STRINGS;
  const t = analyzeTransition(a, to);
  const planks: Plank[] = [
    ...t.lifted.map((p): Plank => ({ finger: p.finger, kind: 'lift', string: p.string, fret: p.fret })),
    ...t.moved.map((m): Plank => ({ finger: m.finger, kind: 'move', string: m.to.string, fret: m.to.fret })),
    ...t.added.map((p): Plank => ({ finger: p.finger, kind: 'land', string: p.string, fret: p.fret })),
  ].sort((x, y) => x.finger - y.finger);
  const toPcs = new Set(uniquePitchClasses(soundingNotes(to)));
  const shared = uniquePitchClasses(soundingNotes(a)).filter((pc) => toPcs.has(pc));
  const commonTones = shared.map((pc) => preferredRootName(pc));
  const cost = t.cost.total;
  const words = [
    fingerCountWords(planks.length),
    ...(planks.length > 0 ? [`(${planks.map(plankWords).join('; ')})`] : []),
  ].join(' ');
  const keeps = commonTones.length > 0 ? `keeps ${commonTones.join(', ')}` : 'no shared notes';
  return {
    fromId: a.id,
    toId: to.id,
    planks,
    anchored: t.retained.length,
    commonTones,
    cost,
    sag: Math.round(Math.min(46, 10 + cost * 3.5)),
    description: `${words}, ${keeps}`,
  };
}

/** Stable key of the bridge between two stones on an island (order-free). `null` is the island landing. */
export function bridgeKey(islandId: IslandId, a: string | null, b: string | null): string {
  const [x, y] = [a ?? '@landing', b ?? '@landing'].sort();
  return `${islandId}:${x}~${y}`;
}

/** Key of a sky-bridge (crossing between islands). */
export function skyBridgeKey(exitId: string): string {
  return `sky:${exitId}`;
}

/** Point on a quadratic rope from p0 to p1 sagging by `sag` at the middle, t ∈ [0, 1]. */
export function ropePoint(p0: Point, p1: Point, sag: number, t: number): Point {
  const mx = (p0.x + p1.x) / 2;
  const my = (p0.y + p1.y) / 2 + sag * 2; // control point: twice the sag gives `sag` at t = 0.5
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * mx + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * my + t * t * p1.y,
  };
}

/** Where a bridge leaves a stone: on the rim of its islet (or the land edge for a chordless landing). */
export function rimPoint(center: Point, toward: Point, rim: { rx: number; ry: number }): Point {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const len = Math.hypot(dx / rim.rx, dy / rim.ry);
  if (len === 0) return center;
  return { x: center.x + dx / len, y: center.y + dy / len };
}

/** Walkable rim of an islet top (local units, see the art kit) and of an island's land. */
export const ISLET_RIM = { rx: 50, ry: 12 } as const;

export function landRim(islandId: IslandId): { rx: number; ry: number } {
  return ISLANDS[islandId].land;
}

/** Walking time across a bridge, ms: 500–900, longer for costlier changes and for sky-bridges. */
export function walkDurationMs(cost: number, kind: 'bridge' | 'sky' | 'mist' | 'back' = 'bridge'): number {
  if (kind === 'sky' || kind === 'mist') return 900;
  return Math.round(Math.min(900, Math.max(500, 500 + cost * 45)));
}
