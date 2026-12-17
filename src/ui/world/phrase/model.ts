/**
 * Pure scene model of the phrase instrument (no React, no clock): where each kept chord sits on the brass orbit, the
 * arcs that join them in order, the movement between neighbours (from the domain) and where the pointer arm points
 * in musical time. Coordinates are those of public/art/phrase-orrery.svg (scripts/art/phrase-art.mjs, ORRERY).
 */
import { analyzeTransition } from '../../../domain';
import type { Voicing } from '../../../domain';

/** Artboard of the orrery art and its orbit geometry (must match scripts/art/phrase-art.mjs). */
export const ORRERY = { width: 600, height: 720, cx: 300, cy: 340, orbit: 205, hub: 45 } as const;

/** Visual radius of a chord medallion on the orbit at full size (art units). */
export const MEDALLION_R = 40;

export interface OrbitSlot {
  index: number;
  /** Degrees, 0 = right, clockwise (y down); the first chord sits at the top (-90). */
  angle: number;
  x: number;
  y: number;
}

/** Angle (degrees) of entry `index` of `count` on the orbit: evenly spaced, clockwise from the top. */
export function slotAngle(index: number, count: number): number {
  if (count <= 0) return -90;
  return -90 + (360 / count) * index;
}

function point(angle: number, r: number = ORRERY.orbit): { x: number; y: number } {
  const a = (angle * Math.PI) / 180;
  return { x: Math.round((ORRERY.cx + Math.cos(a) * r) * 10) / 10, y: Math.round((ORRERY.cy + Math.sin(a) * r) * 10) / 10 };
}

/** Evenly spaced slots for `count` chords. Stable: the same count always gives the same places. */
export function orbitSlots(count: number): OrbitSlot[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => {
    const angle = slotAngle(index, count);
    return { index, angle, ...point(angle) };
  });
}

/**
 * Medallion radius (art units) for `count` chords, so neighbours never overlap: at most MEDALLION_R, otherwise the
 * room the orbit leaves each chord (a few units of gap).
 */
export function medallionRadius(count: number): number {
  if (count <= 1) return MEDALLION_R;
  const chord = 2 * ORRERY.orbit * Math.sin(Math.PI / count);
  return Math.max(14, Math.min(MEDALLION_R, chord / 2 - 3));
}

/** SVG arc on the orbit from slot `a` to slot `b` (clockwise), trimmed by `trim` degrees at each end. */
export function orbitArc(fromAngle: number, toAngle: number, trim = 0, r: number = ORRERY.orbit): string {
  let end = toAngle;
  while (end <= fromAngle) end += 360;
  const a0 = fromAngle + trim;
  const a1 = end - trim;
  if (a1 <= a0) return '';
  const p0 = point(a0, r);
  const p1 = point(a1, r);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${p0.x} ${p0.y}A${r} ${r} 0 ${large} 1 ${p1.x} ${p1.y}`;
}

/** Degrees a medallion of radius `r` covers on the orbit (for trimming arcs so they meet the rim). */
export function medallionSpan(r: number): number {
  return (Math.asin(Math.min(1, r / ORRERY.orbit)) * 180) / Math.PI;
}

/**
 * Where the pointer arm points (degrees) in musical time: at the playing entry's slot, advanced by the fraction of
 * its beats already sounded, toward the next slot. Driven by the engine's beat events (state.playing), never a timer.
 */
export function pointerAngle(count: number, entryIndex: number, beat: number, beats: number): number {
  if (count <= 0) return -90;
  const step = 360 / count;
  const within = beats > 0 ? Math.min(Math.max(beat, 0), beats) / beats : 0;
  return slotAngle(entryIndex, count) + step * within;
}

/** Fingers moving between consecutive chords (domain analyzeTransition), one value per gap. */
export function movesBetween(voicings: readonly Voicing[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < voicings.length; i += 1) out.push(analyzeTransition(voicings[i - 1]!, voicings[i]!).movementCount);
  return out;
}

/** "1 finger moves" / "no fingers move" / "3 fingers move". */
export function movesText(moves: number): string {
  return moves === 0 ? 'no fingers move' : moves === 1 ? '1 finger moves' : `${moves} fingers move`;
}

/** Positions of `beats` small beat lights just outside a medallion, centred on its outward direction. */
export function beatLights(slot: { angle: number }, r: number, beats: number): { x: number; y: number }[] {
  const ring = ORRERY.orbit + r + 9;
  const spread = Math.min(7, 44 / Math.max(1, beats)); // degrees between lights
  return Array.from({ length: beats }, (_, i) => point(slot.angle + (i - (beats - 1) / 2) * spread, ring));
}
