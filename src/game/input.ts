/**
 * Input mapping: listening, touch and keyboard all become the same game commands (docs/game/GAME-DESIGN.md §3). Pure:
 * the app layer executes the commands (sound, world steps, announcements).
 */
import { getVoicing } from '../catalog';
import { STANDARD_TUNING } from '../domain';
import type { PlaySource, Point } from './types';

export type Direction = 'left' | 'right' | 'up' | 'down';

export type GameCommand =
  /** Aim at a reachable stone (the instrument previews it, a ghost bridge brightens). null clears the aim. */
  | { kind: 'aim'; stone: string | null }
  /** Play the stone's chord and cross its bridge. */
  | { kind: 'cross'; stone: string; source: PlaySource }
  /** Play the chord Lumen stands on (on screen: it sounds; heard: the lantern flares and the stone resonates). */
  | { kind: 'strum'; source: PlaySource }
  /** Heard, but the listener was unsure: Lumen tilts its head ("strum again"). Never a failure. */
  | { kind: 'tilt' }
  /** Heard a chord that moves nothing: the app describes it in words (never "wrong"). */
  | { kind: 'describe' }
  /** Hear the aimed stone (or the nearest creature) sing. */
  | { kind: 'hear' }
  | { kind: 'back' }
  | { kind: 'map' }
  | { kind: 'where' }
  | { kind: 'cancel' }
  /** A single note: a pluck heard, or a string touched on screen. */
  /**
   * A single note: a pluck heard, or a string touched on screen. On screen, `shape` names the voicing whose string
   * sounds (G2: the Observatory's C star plays the B string of C; null = the open string); by default the string of
   * the aimed stone or Lumen's chord.
   */
  | { kind: 'note'; midi: number; string: number | null; source: PlaySource; shape?: string | null }
  /** G2: ask a creature, lantern, hearth or star (by id) to sing, as tapping it does. */
  | { kind: 'ask'; target: string }
  | { kind: 'none' };

export interface InputContext {
  /** Lumen's stone (null on a chordless landing). */
  current: string | null;
  aimed: string | null;
  reachable: readonly { stone: string; pos: Point }[];
  lumenPos: Point;
  /** The stone Lumen came from (always reachable by playing it: that steps back), or null. */
  previous?: string | null;
}

/** Minimum identification margin before a heard chord moves Lumen on its own (the engine's naming rule, ADR 0016). */
export const HEARD_CROSS_MIN_MARGIN = 0.15;

const DIRS: Readonly<Record<Direction, Point>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

/**
 * Arrow-key aiming: the reachable stone that lies best in `dir` from the aimed stone (or from Lumen). When nothing lies
 * that way, arrows cycle through the reachable stones in order (right/down = next, left/up = previous), so every stone
 * is reachable by keyboard whatever the layout.
 */
export function aimInDirection(ctx: InputContext, dir: Direction): string | null {
  const list = ctx.reachable;
  if (list.length === 0) return null;
  const fromStone = ctx.aimed ? list.find((r) => r.stone === ctx.aimed) : undefined;
  const origin = fromStone?.pos ?? ctx.lumenPos;
  const d = DIRS[dir];
  let best: { stone: string; score: number } | null = null;
  for (const r of list) {
    if (r.stone === ctx.aimed) continue;
    const dx = r.pos.x - origin.x;
    const dy = r.pos.y - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) continue;
    const cos = (dx * d.x + dy * d.y) / dist;
    if (cos < 0.34) continue; // within about ±70° of the arrow
    const score = dist * (2 - cos);
    if (!best || score < best.score || (score === best.score && r.stone < best.stone)) best = { stone: r.stone, score };
  }
  if (best) return best.stone;
  const index = ctx.aimed ? list.findIndex((r) => r.stone === ctx.aimed) : -1;
  const step = dir === 'right' || dir === 'down' ? 1 : -1;
  const next = index < 0 ? (step > 0 ? 0 : list.length - 1) : (index + step + list.length) % list.length;
  return list[next]!.stone;
}

export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/**
 * Keyboard: arrows aim, Enter crosses (or aims the first stone when nothing is aimed), Space strums the chord Lumen
 * stands on, H hears, M opens the map, Backspace or B steps back, I opens "Where am I", Escape cancels. Shift+arrows
 * pan the camera (handled by the view, so they map to nothing here).
 */
export function commandForKey(e: KeyInput, ctx: InputContext): GameCommand {
  if (e.altKey || e.ctrlKey || e.metaKey) return { kind: 'none' };
  const arrow: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const dir = arrow[e.key];
  if (dir) {
    if (e.shiftKey) return { kind: 'none' };
    const stone = aimInDirection(ctx, dir);
    return stone ? { kind: 'aim', stone } : { kind: 'none' };
  }
  switch (e.key) {
    case 'Enter':
      if (ctx.aimed && ctx.reachable.some((r) => r.stone === ctx.aimed)) return { kind: 'cross', stone: ctx.aimed, source: 'key' };
      return ctx.reachable[0] ? { kind: 'aim', stone: ctx.reachable[0].stone } : { kind: 'none' };
    case ' ':
    case 'Spacebar':
      return { kind: 'strum', source: 'key' };
    case 'h':
    case 'H':
      return { kind: 'hear' };
    case 'm':
    case 'M':
      return { kind: 'map' };
    case 'b':
    case 'B':
    case 'Backspace':
      return { kind: 'back' };
    case 'i':
    case 'I':
      return { kind: 'where' };
    case 'Escape':
      return ctx.aimed ? { kind: 'cancel' } : { kind: 'none' };
    default:
      return { kind: 'none' };
  }
}

export interface HeardInput {
  verdict: 'match' | 'close' | 'not-yet' | 'uncertain' | null;
  expectedId: string | null;
  identifiedId: string | null;
  margin: number;
}

/**
 * A strum heard on the learner's guitar (ADR 0016 verdicts):
 * - a clear identification of the stone Lumen came from steps back;
 * - a verified match of the aimed stone (or of any reachable expectation), or a clear identification of any reachable
 *   stone, crosses to it;
 * - a match of the stone Lumen stands on makes the lantern flare (no sound: the guitar already sounded);
 * - `uncertain` tilts Lumen's head: "strum again" — never a failure;
 * - anything else is described in words and moves nothing.
 */
export function commandForHeard(h: HeardInput, ctx: InputContext): GameCommand {
  const inReach = (id: string | null): id is string => id !== null && ctx.reachable.some((r) => r.stone === id);
  const clear = h.identifiedId !== null && h.margin >= HEARD_CROSS_MIN_MARGIN;
  // Playing the chord Lumen came from steps back (the previous stone is always reachable, GAME-DESIGN §9).
  const prev = ctx.previous ?? null;
  if (prev !== null && prev !== ctx.current) {
    if ((clear && h.identifiedId === prev) || (h.verdict === 'match' && h.expectedId === prev && !inReach(prev))) return { kind: 'back' };
  }
  if (ctx.aimed && inReach(ctx.aimed)) {
    if ((h.verdict === 'match' && h.expectedId === ctx.aimed) || (clear && h.identifiedId === ctx.aimed)) {
      return { kind: 'cross', stone: ctx.aimed, source: 'heard' };
    }
  }
  // The world sets the listener's expectation (the aimed stone, or the one bridge from a chordless landing): a verified
  // match of a reachable expectation crosses.
  if (h.verdict === 'match' && h.expectedId !== ctx.current && inReach(h.expectedId)) return { kind: 'cross', stone: h.expectedId!, source: 'heard' };
  if (clear && h.identifiedId !== ctx.current && inReach(h.identifiedId)) return { kind: 'cross', stone: h.identifiedId!, source: 'heard' };
  if (ctx.current !== null && ((h.verdict === 'match' && h.expectedId === ctx.current) || (clear && h.identifiedId === ctx.current))) {
    return { kind: 'strum', source: 'heard' };
  }
  if (h.verdict === 'uncertain') return { kind: 'tilt' };
  if (h.verdict === null) return { kind: 'none' };
  return { kind: 'describe' };
}

/** A swipe across the on-screen strings: crosses to the aimed stone, otherwise strums the chord Lumen stands on. */
export function commandForSwipe(ctx: InputContext): GameCommand {
  if (ctx.aimed && ctx.reachable.some((r) => r.stone === ctx.aimed)) return { kind: 'cross', stone: ctx.aimed, source: 'touch' };
  return { kind: 'strum', source: 'touch' };
}

/**
 * One string touched on screen: the note of the shape the instrument shows (the open strings on a chordless landing,
 * else the aimed stone's shape while aiming, else Lumen's chord). Muted strings give nothing.
 */
export function commandForStringTap(string: number, ctx: InputContext): GameCommand {
  const open = STANDARD_TUNING.openMidi[string];
  if (open === undefined) return { kind: 'none' };
  const shapeId = ctx.current === null ? null : (ctx.aimed ?? ctx.current);
  if (shapeId === null) return { kind: 'note', midi: open, string, source: 'touch' };
  const fret = getVoicing(shapeId)?.frets[string];
  if (fret === null || fret === undefined) return { kind: 'none' };
  return { kind: 'note', midi: open + fret, string, source: 'touch' };
}

/** A stone tapped: aim it; tap the aimed stone again to cross; tap Lumen's own stone to strum it. */
export function commandForStoneTap(stone: string, ctx: InputContext): GameCommand {
  if (stone === ctx.current) return { kind: 'strum', source: 'touch' };
  if (!ctx.reachable.some((r) => r.stone === stone)) return { kind: 'none' };
  if (stone === ctx.aimed) return { kind: 'cross', stone, source: 'touch' };
  return { kind: 'aim', stone };
}
