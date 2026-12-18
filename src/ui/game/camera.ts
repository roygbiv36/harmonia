/**
 * Camera math for the world view (pure, tested). World units ≈ CSS px at zoom 1. The camera is the world point shown at
 * the viewport's focus point; the rAF loop eases it toward Lumen (or cuts under reduced motion).
 */
import type { Point } from '../../game';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** The whole archipelago (islands, hub stones and their bridges), world units. */
export const WORLD_BOUNDS = { x0: -1560, y0: -1520, x1: 1500, y1: 1340 } as const;

/**
 * Gameplay zoom for a viewport: close, about 396 × 600 world units on screen, so Lumen stands at least 64 px tall on a
 * 390 px phone and about 96 px on a desktop, and a stone's engraved fingering reads from arm's length.
 */
export function playZoom(vw: number, vh: number): number {
  const z = Math.min(vw / 396, vh / 600);
  return Math.max(0.5, Math.min(1.45, z));
}

/**
 * Framing zooms out below the gameplay zoom only when the stones Lumen can reach do not fit side by side, and then to
 * at most this fraction of it. G4: stones that still do not fit are pinned to the screen edge (WorldView edge pins), so
 * Lumen keeps its size (at least 60 px on a 390 px phone, also at Lantern Bridge and Twin Hearths).
 */
export const MIN_FRAME_FRACTION = 0.92;

/** Archipelago overview zoom: everything fits with a margin. */
export function mapZoom(vw: number, vh: number): number {
  const w = WORLD_BOUNDS.x1 - WORLD_BOUNDS.x0 + 160;
  const h = WORLD_BOUNDS.y1 - WORLD_BOUNDS.y0 + 160;
  return Math.max(0.08, Math.min(vw / w, vh / h));
}

/** Pinching out below this fraction of the gameplay zoom opens the archipelago map. */
export const MAP_PINCH_FRACTION = 0.62;

export const MAP_CENTER: Point = {
  x: (WORLD_BOUNDS.x0 + WORLD_BOUNDS.x1) / 2,
  y: (WORLD_BOUNDS.y0 + WORLD_BOUNDS.y1) / 2,
};

/** Keeps the camera over the archipelago (it may not wander off into empty sky). */
export function clampCamera(c: Camera): Camera {
  const x = Math.max(WORLD_BOUNDS.x0, Math.min(WORLD_BOUNDS.x1, c.x));
  const y = Math.max(WORLD_BOUNDS.y0, Math.min(WORLD_BOUNDS.y1, c.y));
  return x === c.x && y === c.y ? c : { ...c, x, y };
}

/**
 * Where the camera looks to frame Lumen: slightly above it, so the stones and the sky ahead get more room than the
 * mist below. `lift` is in screen px.
 */
export function frameLumen(pos: Point, zoom: number, lift = 40): Point {
  return { x: pos.x, y: pos.y - lift / zoom };
}

/** On-screen size of a stone control (its engraved fingering plus its name), for keeping controls apart when zooming out. */
export const TARGET_SIZE = { w: 72, h: 100 };

/** How far below Lumen's feet its stone and name label reach, and how far above them its head (world units). */
const LUMEN_FOOT = 48;
const LUMEN_HEAD = 92;
/** A stone control's reach above and below its stone (world units, at the gameplay zoom). */
const STONE_UP = 60;
const STONE_DOWN = 44;

/** Side margin kept clear when framing: narrower on a phone, where every pixel of width counts. */
function padX(vw: number): number {
  return Math.min(FRAME_PAD.x, Math.max(16, vw * 0.06));
}

/** Screen margins kept clear for the HUD when framing (title and invitation above, aim card and mist paths below). */
export const FRAME_PAD = { x: 64, top: 112, bottom: 150 };

/** A point the camera tries to keep in frame; `far` ones (a sky-bridge's other end) are dropped first. */
export interface Interest extends Point {
  far?: boolean;
  /** Kept in frame, but not spaced apart by the zoom floor (a small cluster laid out with room of its own: the runes). */
  loose?: boolean;
}

/**
 * While Lumen walks a sky-bridge the camera pulls back toward the map (GAME-DESIGN §9): both bridgeheads in view,
 * never closer than the gameplay zoom nor further than the archipelago overview.
 */
export function skyFrame(a: Point, b: Point, base: number, vw: number, vh: number, pad: { top: number; bottom: number } = FRAME_PAD): Camera {
  const dx = Math.abs(a.x - b.x) + 2 * padX(vw);
  const dy = Math.abs(a.y - b.y) + TARGET_SIZE.h * 2;
  const fit = Math.min(vw / dx, Math.max(60, vh - pad.top - pad.bottom) / dy);
  const zoom = Math.max(mapZoom(vw, vh), Math.min(base, fit));
  const midY = (pad.top - pad.bottom) / 2 / zoom; // centre the pair between the HUD's top and bottom
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - midY, zoom };
}

/**
 * Gameplay framing: Lumen and what it can reach fit between the HUD margins, zooming out to at most 60 % of the
 * gameplay zoom. When everything cannot fit, the near points are framed and the camera then leans toward each `far`
 * point (a sky-bridge's other end) until it is on screen, as far as Lumen can stay in view.
 */
export function frameScene(
  lumen: Point,
  interest: readonly Interest[] | undefined,
  base: number,
  vw: number,
  vh: number,
  pad: { top: number; bottom: number } = FRAME_PAD,
): Camera {
  const all = (interest ?? []).filter((p) => Math.hypot(p.x - lumen.x, p.y - lumen.y) < 1400);
  // Never zoom out so far that two controls (counter-scaled, so a fixed size on screen) would overlap: a pair is
  // apart when either its horizontal or its vertical screen gap clears the control size. This may zoom in a little
  // past the gameplay zoom on a small phone (up to 60 %).
  let need = 0;
  const pts = [lumen, ...all.filter((p) => !p.loose)];
  for (let i = 0; i < pts.length; i += 1) {
    for (let j = i + 1; j < pts.length; j += 1) {
      const dx = Math.abs(pts[i]!.x - pts[j]!.x);
      const dy = Math.abs(pts[i]!.y - pts[j]!.y);
      need = Math.max(need, Math.min(dx > 0 ? TARGET_SIZE.w / dx : Infinity, dy > 0 ? TARGET_SIZE.h / dy : Infinity));
    }
  }
  const spacing = Number.isFinite(need) ? need : 0;
  // Everything in view at (about) the gameplay zoom; failing that the near points, zoomed out as far as the stretch
  // floor when they do not fit side by side; then a lean toward each far point.
  const strict = Math.min(base * 1.6, Math.max(base * 0.98, spacing));
  const stretch = Math.min(base * 1.6, Math.max(base * MIN_FRAME_FRACTION, spacing));
  base = Math.max(base, strict);
  const first = fitBox(lumen, all, base, vw, vh, undefined, strict, pad);
  if (first.fits) return first.cam;
  const far = all.filter((p) => p.far);
  const fitted = fitBox(lumen, all.filter((p) => !p.far), base, vw, vh, undefined, stretch, pad).cam;
  if (far.length === 0) return fitted;
  const { zoom } = fitted;
  const cam = fitted;
  const m = 20;
  // The near points (the stones Lumen can reach) come first: lean toward the far ones only while every near one stays
  // in the frame, and never when the near ones do not fit side by side (then they are framed as well as they can be).
  const near = all.filter((p) => !p.far);
  const half = (vw / 2 - m) / zoom - 34;
  const lo = Math.max(lumen.x, ...near.map((p) => p.x)) - half;
  const hi = Math.min(lumen.x, ...near.map((p) => p.x)) + half;
  if (lo <= hi) {
    for (const p of far) {
      const sx = vw / 2 + (p.x - cam.x) * zoom;
      const top = vh / 2 + (p.y - STONE_UP - cam.y) * zoom;
      const bottom = vh / 2 + (p.y + STONE_DOWN - cam.y) * zoom;
      if (sx < m + 46 * zoom) cam.x -= (m + 46 * zoom - sx) / zoom;
      if (sx > vw - m - 46 * zoom) cam.x += (sx - (vw - m - 46 * zoom)) / zoom;
      // ... clear of the HUD above and below, as far as it can be.
      const mt = Math.min(pad.top, vh * 0.3);
      const mb = Math.min(pad.bottom, vh * 0.3);
      if (top < mt) cam.y -= (mt - top) / zoom;
      if (bottom > vh - mb) cam.y += (bottom - (vh - mb)) / zoom;
    }
    cam.x = Math.max(lo, Math.min(hi, cam.x));
    // ... and up or down, never past the HUD.
    const loY = Math.max(lumen.y + LUMEN_FOOT, ...near.map((p) => p.y + STONE_DOWN)) - (vh / 2 - pad.bottom) / zoom;
    const hiY = Math.min(lumen.y - LUMEN_HEAD, ...near.map((p) => p.y - STONE_UP)) + (vh / 2 - pad.top) / zoom;
    if (loY <= hiY) cam.y = Math.max(loY, Math.min(hiY, cam.y));
  }
  // Lumen stays in view: head below the top edge, feet above the bottom controls.
  const yMin = lumen.y + 10 - (vh / 2 - 64) / zoom; // feet 64 px above the bottom
  const yMax = lumen.y - LUMEN_HEAD + (vh / 2 - 24) / zoom; // head 24 px below the top
  // Leaning never pushes Lumen out of the middle 60 % of the width (on a phone that is still most of it).
  const hx = (vw / 2 - Math.max(28, vw * 0.2)) / zoom;
  cam.x = Math.max(lumen.x - hx, Math.min(lumen.x + hx, cam.x));
  cam.y = Math.max(Math.min(yMin, yMax), Math.min(Math.max(yMin, yMax), cam.y));
  // Better still, Lumen's stone label clears the bottom HUD, as long as no far stone is pushed off the top for it.
  const clear = lumen.y + 10 - (vh / 2 - Math.max(64, pad.bottom + 30)) / zoom;
  const cap = Math.min(yMax, ...far.map((p) => p.y - STONE_UP - (m - vh / 2) / zoom));
  if (clear > cam.y) cam.y = Math.max(cam.y, Math.min(clear, cap));
  return cam;
}

function fitBox(
  lumen: Point,
  near: readonly Point[],
  base: number,
  vw: number,
  vh: number,
  forceZoom?: number,
  floor = base * MIN_FRAME_FRACTION,
  pad: { top: number; bottom: number } = FRAME_PAD,
): { cam: Camera; fits: boolean } {
  const xs = [lumen.x - 30, lumen.x + 30, ...near.flatMap((p) => [p.x - 46, p.x + 46])];
  // Lumen's box reaches down past its stone's name label.
  const ys = [lumen.y - LUMEN_HEAD, lumen.y + LUMEN_FOOT, ...near.flatMap((p) => [p.y - STONE_UP, p.y + STONE_DOWN])];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const availW = Math.max(120, vw - 2 * padX(vw));
  // The HUD's measured height (or the defaults); when it leaves too little room, frame within the middle 60 %.
  const tight = vh - pad.top - pad.bottom < 140;
  const top = tight ? vh * 0.18 : pad.top;
  const bottom = tight ? vh * 0.22 : pad.bottom;
  const availH = Math.max(100, vh - top - bottom);
  const want = Math.min(base, availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY));
  const zoom = forceZoom ?? Math.max(floor, want);
  let x = (minX + maxX) / 2;
  let y = (minY + maxY) / 2 - (top - bottom) / 2 / zoom;
  // Keep Lumen in view whatever happens.
  // Leaning never pushes Lumen out of the middle 60 % of the width (on a phone that is still most of it).
  const hx = (vw / 2 - Math.max(28, vw * 0.2)) / zoom;
  const yTop = lumen.y - LUMEN_HEAD - (top - vh / 2) / zoom; // camera y that puts Lumen's head at the top margin
  const yBottom = lumen.y + LUMEN_FOOT - (vh / 2 - bottom) / zoom; // ... its stone's label at the bottom margin
  x = Math.max(lumen.x - hx, Math.min(lumen.x + hx, x));
  y = Math.max(Math.min(yTop, yBottom), Math.min(Math.max(yTop, yBottom), y));
  return { cam: { x, y, zoom }, fits: want >= floor };
}

/** Exponential ease toward a target (frame-rate independent). Reduced motion cuts. */
export function easeCamera(c: Camera, target: Camera, dtMs: number, reduced: boolean, halfLifeMs = 140): Camera {
  if (reduced) return target;
  const k = 1 - Math.pow(0.5, Math.max(0, dtMs) / halfLifeMs);
  const next = {
    x: c.x + (target.x - c.x) * k,
    y: c.y + (target.y - c.y) * k,
    zoom: c.zoom + (target.zoom - c.zoom) * k,
  };
  // Settle exactly (no endless sub-pixel drift that keeps the compositor busy).
  if (Math.abs(next.x - target.x) < 0.05 && Math.abs(next.y - target.y) < 0.05 && Math.abs(next.zoom - target.zoom) < 0.0005) return target;
  return next;
}

/** CSS transform of the world layer for a camera in a viewport (the camera point lands on the viewport centre). */
export function layerTransform(c: Camera, vw: number, vh: number): string {
  const tx = vw / 2 - c.x * c.zoom;
  const ty = vh / 2 - c.y * c.zoom;
  return `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${c.zoom.toFixed(4)})`;
}

export function screenToWorld(p: Point, c: Camera, vw: number, vh: number): Point {
  return { x: c.x + (p.x - vw / 2) / c.zoom, y: c.y + (p.y - vh / 2) / c.zoom };
}

export function worldToScreen(p: Point, c: Camera, vw: number, vh: number): Point {
  return { x: vw / 2 + (p.x - c.x) * c.zoom, y: vh / 2 + (p.y - c.y) * c.zoom };
}

/** Zoom about a screen point (pinch / ctrl-wheel): the world point under it stays put. */
export function zoomAbout(c: Camera, screen: Point, zoom: number, vw: number, vh: number): Camera {
  const before = screenToWorld(screen, c, vw, vh);
  const next = { ...c, zoom };
  const after = screenToWorld(screen, next, vw, vh);
  return { x: c.x + (before.x - after.x), y: c.y + (before.y - after.y), zoom };
}

/** Smooth step used for walks: ease in and out (cubic). */
export function easeInOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
