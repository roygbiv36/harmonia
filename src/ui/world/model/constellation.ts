/**
 * Constellation scene model: where the current chord and its reachable neighbors sit in the harmonic landscape and
 * how the paths between them are drawn. Pure and deterministic (no React, no randomness, no clock).
 *
 * Placement rules (docs/CREATIVE-DIRECTION.md "Primary scene"):
 * - Every neighbor sits on the same orbit ring around the central body, in one of a fixed set of slots, so the
 *   distance on screen never encodes a tonal distance or a cost. Rank only decides who gets a preferred slot first.
 * - A chord prefers the same slot every time (a hash of its voicing id), so it tends to reappear in the same place
 *   while the learner moves around: positions are stable within a session and across sessions.
 * - Slots are far enough apart that bodies and their 44 px touch areas never overlap.
 *
 * Path encoding (from the domain, never from placement):
 * - thickness: physical movement (src/domain analyzeTransition movementCount). A broad path is an easy step:
 *   one finger moves → widest; three or more → a fine thread.
 * - dash pattern: shared pitch classes (src/domain rankNeighbors sharedPitchClasses): 3+ → solid, 2 → long dashes,
 *   1 → dots, 0 → sparse dash-dot. Patterns differ in shape, not only colour.
 */
import type { NeighborSuggestion } from '../../../domain';

/** Stage coordinate system shared with public/art/island-<region>.svg (the tree cradles the central body). */
export const STAGE = { width: 390, height: 420 } as const;

/** The current chord's body. */
export const CENTER = { x: 195, y: 165, r: 34 } as const;

/** Orbit ring (ellipse) the neighbor slots sit on. */
export const RING = { rx: 150, ry: 112 } as const;

/** Slot angles in degrees (0 = right, clockwise, y down). Seven slots for at most five neighbors. */
export const SLOT_ANGLES: readonly number[] = [-90, -38, 8, 52, 128, 172, -142];

/** Visual radius of a neighbor body and the radius of its touch area (stage units). */
export const BODY_RADIUS = 24;
export const HIT_RADIUS = 28;

/** Radius of the ring of six string voices around the central body. */
export const VOICE_RING = 47;

export interface Point {
  x: number;
  y: number;
}

export interface BodyLayout extends Point {
  id: string;
  slot: number;
  angle: number;
  r: number;
}

export type DashKind = 'solid' | 'long' | 'dotted' | 'sparse';

export interface PathLayout {
  id: string;
  d: string;
  width: number;
  dash: DashKind;
  dasharray: string | undefined;
  movementCount: number;
  shared: number;
  /** Point near the body end of the path, for small count marks. */
  label: Point;
}

export interface ConstellationLayout {
  center: typeof CENTER;
  bodies: (BodyLayout & { suggestion: NeighborSuggestion })[];
  paths: PathLayout[];
}

const round = (v: number): number => Math.round(v * 10) / 10;

/** FNV-1a 32-bit hash of a string (deterministic slot preference). */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Position of a slot on the ring. */
export function slotPosition(slot: number): Point & { angle: number } {
  const angle = SLOT_ANGLES[((slot % SLOT_ANGLES.length) + SLOT_ANGLES.length) % SLOT_ANGLES.length]!;
  const rad = (angle * Math.PI) / 180;
  return { x: round(CENTER.x + Math.cos(rad) * RING.rx), y: round(CENTER.y + Math.sin(rad) * RING.ry), angle };
}

/**
 * Assigns slots to voicing ids in the given (rank) order: each id takes its hash-preferred slot (or a pinned slot,
 * used only by the first-run storyboard), or the next free one clockwise. Deterministic; at most SLOT_ANGLES.length
 * ids are placed.
 */
export function placeBodies(ids: readonly string[], pinned: Readonly<Record<string, number>> = {}): BodyLayout[] {
  const taken = new Set<number>();
  const out: BodyLayout[] = [];
  for (const id of ids.slice(0, SLOT_ANGLES.length)) {
    const pin = pinned[id];
    let slot = pin !== undefined ? ((pin % SLOT_ANGLES.length) + SLOT_ANGLES.length) % SLOT_ANGLES.length : hashId(id) % SLOT_ANGLES.length;
    while (taken.has(slot)) slot = (slot + 1) % SLOT_ANGLES.length;
    taken.add(slot);
    const p = slotPosition(slot);
    out.push({ id, slot, angle: p.angle, x: p.x, y: p.y, r: BODY_RADIUS });
  }
  return out;
}

/** Stroke width for a movement count (wider = easier). */
export function pathWidth(movementCount: number): number {
  if (movementCount <= 1) return 5;
  if (movementCount === 2) return 3;
  if (movementCount === 3) return 1.8;
  return 1.2;
}

/** Dash pattern for a shared-note count. Distinct shapes so the encoding never depends on colour. */
export function commonToneDash(shared: number): { kind: DashKind; dasharray: string | undefined } {
  if (shared >= 3) return { kind: 'solid', dasharray: undefined };
  if (shared === 2) return { kind: 'long', dasharray: '10 6' };
  if (shared === 1) return { kind: 'dotted', dasharray: '0.1 7' };
  return { kind: 'sparse', dasharray: '1 9 7 9' };
}

/**
 * A gently curved path from the central body's rim to a neighbor's rim. The bow always turns the same way around
 * the ring, so paths read as orbits rather than straight measurements.
 */
export function pathBetween(from: Point & { r: number }, to: Point & { r: number }): { d: string; label: Point } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const start = { x: from.x + ux * (from.r + 6), y: from.y + uy * (from.r + 6) };
  const end = { x: to.x - ux * (to.r + 5), y: to.y - uy * (to.r + 5) };
  const bow = len * 0.18;
  const mid = { x: (start.x + end.x) / 2 - uy * bow, y: (start.y + end.y) / 2 + ux * bow };
  const t = 0.78;
  const label = {
    x: round((1 - t) ** 2 * start.x + 2 * (1 - t) * t * mid.x + t ** 2 * end.x),
    y: round((1 - t) ** 2 * start.y + 2 * (1 - t) * t * mid.y + t ** 2 * end.y),
  };
  return {
    d: `M${round(start.x)} ${round(start.y)}Q${round(mid.x)} ${round(mid.y)} ${round(end.x)} ${round(end.y)}`,
    label,
  };
}

/** Full layout for the visible neighbor suggestions (already filtered and ranked by the domain). */
export function layoutConstellation(
  suggestions: readonly NeighborSuggestion[],
  pinned: Readonly<Record<string, number>> = {},
): ConstellationLayout {
  const placed = placeBodies(suggestions.map((s) => s.voicing.id), pinned);
  const bodies = placed.map((b) => ({ ...b, suggestion: suggestions.find((s) => s.voicing.id === b.id)! }));
  const paths = bodies.map((b): PathLayout => {
    const movementCount = b.suggestion.transition.movementCount;
    const shared = b.suggestion.sharedPitchClasses.length;
    const dash = commonToneDash(shared);
    const { d, label } = pathBetween(CENTER, b);
    return { id: b.id, d, width: pathWidth(movementCount), dash: dash.kind, dasharray: dash.dasharray, movementCount, shared, label };
  });
  return { center: CENTER, bodies, paths };
}

/** Bodies in reading order around the ring (clockwise from the top), used for arrow-key navigation. */
export function keyboardOrder<T extends { angle: number }>(bodies: readonly T[]): T[] {
  const norm = (a: number): number => (((a + 90) % 360) + 360) % 360;
  return [...bodies].sort((a, b) => norm(a.angle) - norm(b.angle));
}

/** Position of string voice `slotIndex` (0–5 in reading order) around the central body: an arc under it. */
export function voicePosition(slotIndex: number): Point {
  const angle = 155 - slotIndex * 26; // degrees: from lower left (155°) to lower right (25°)
  const rad = (angle * Math.PI) / 180;
  return { x: round(CENTER.x + Math.cos(rad) * VOICE_RING), y: round(CENTER.y + Math.sin(rad) * VOICE_RING) };
}

/** Stage rows that must stay visible: from just above the top body to just below the lowest bodies (names sit
 * inside the medallions, so nothing hangs below them). */
export const FIT_TOP = 22;
export const FIT_BOTTOM = 285;
/** Neighbor bodies never draw smaller than this radius on screen, px (≥ 56 px across, a comfortable target). */
export const MIN_BODY_PX = 28;

export interface StageFit {
  /** px per stage unit. */
  scale: number;
  /** px offset of stage x = 0. */
  ox: number;
  /** px offset of stage y = 0 (negative when the empty sky above FIT_TOP is cropped). */
  oy: number;
}

/**
 * Fits the stage into a box of `width` × `height` px, keeping a `dock` band (px) free at the bottom for the
 * storyboard line, the transition caption or the preview strip. Only rows FIT_TOP–FIT_BOTTOM must fit; the island's
 * roots below may run under the dock. Centred horizontally, and vertically within the free area.
 */
export function fitStage(width: number, height: number, dock: number): StageFit {
  const rows = FIT_BOTTOM - FIT_TOP;
  const avail = Math.max(1, height - dock);
  const scale = Math.max(0.1, Math.min(width / STAGE.width, avail / rows));
  return {
    scale,
    ox: (width - STAGE.width * scale) / 2,
    oy: -FIT_TOP * scale + Math.max(0, (avail - rows * scale) / 2),
  };
}

/** On-screen radius of a neighbor body at a given scale, px. */
export function bodyPixelRadius(scale: number): number {
  return Math.max(MIN_BODY_PX, BODY_RADIUS * scale);
}
