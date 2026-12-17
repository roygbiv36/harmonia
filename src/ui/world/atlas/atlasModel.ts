/**
 * Atlas scene model (R3a): the seven discoveries as places in one illustrated world. Pure data and functions, no
 * React. Each place has its own island art (public/art/atlas-island-N.svg, drawn by scripts/art/journey-art.mjs),
 * a marker object that lives in the scenery, an atmosphere for its discovery scene and a position in the two
 * atlas layouts (a wide panorama and a vertical trail for phones). Positions carry no musical meaning.
 */
import type { SilhouetteId } from '../model';

/** The object that marks a discovery in the scenery (never a badge). It wakes up when the discovery is completed. */
export type MarkerKind = 'seed' | 'lantern' | 'bud' | 'hearth' | 'star' | 'stone' | 'chime';

/** Sky and accent of a discovery scene (the same slots as the Explore regions, so the CSS reads them alike). */
export interface Atmosphere {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  /** Accent for rims and highlights (never the only cue). */
  accent: string;
  mist: string;
}

/** Island artboard size (art/atlas-islands.svg, public/art/atlas-island-N.svg). */
export const ISLAND_W = 600;
export const ISLAND_H = 560;
/** Panorama artboard (public/art/atlas-panorama.svg). */
export const PANORAMA_W = 1600;
export const PANORAMA_H = 1000;

export interface IslandSpec {
  exerciseId: string;
  order: number;
  /** Name of the place (display serif). Original, decorative; the discovery title stays the main label. */
  place: string;
  /** Runtime art file in public/art/. */
  art: string;
  /** Marker object and where it stands on the island (artboard coordinates). */
  marker: { kind: MarkerKind; at: [number, number] };
  /** Visible part of the island artboard in the discovery scene (y range), so the stage is not mostly sky. */
  crop: [number, number];
  /** Centre of the island's cap in the wide panorama (panorama coordinates). */
  wide: [number, number];
  /** Far silhouettes behind the discovery (public/art/far-<id>.svg from R2). */
  silhouette: SilhouetteId;
  atmosphere: Atmosphere;
}

/** Island cap height in the artboard (the point the trail meets). */
export const ISLAND_CAP_Y = 362;

export const ISLANDS: readonly IslandSpec[] = [
  {
    exerciseId: 'd1-first-sound',
    order: 1,
    place: 'The Listening Arch',
    art: 'atlas-island-1.svg',
    marker: { kind: 'seed', at: [300, 362] },
    crop: [140, 470],
    wide: [190, 610],
    silhouette: 'peaks',
    atmosphere: {
      skyTop: '#07111e',
      skyMid: '#113036',
      skyLow: '#2a5a52',
      accent: '#8fc4a2',
      mist: '#9ec9b4',
    },
  },
  {
    exerciseId: 'd2-one-finger',
    order: 2,
    place: 'Lantern Bridge',
    art: 'atlas-island-2.svg',
    marker: { kind: 'lantern', at: [300, 263] },
    crop: [150, 470],
    wide: [405, 390],
    silhouette: 'arches',
    atmosphere: {
      skyTop: '#0c0f22',
      skyMid: '#2a2340',
      skyLow: '#6b3f55',
      accent: '#e9a3af',
      mist: '#e3b5be',
    },
  },
  {
    exerciseId: 'd3-new-color',
    order: 3,
    place: 'The Color Garden',
    art: 'atlas-island-3.svg',
    marker: { kind: 'bud', at: [300, 352] },
    crop: [150, 470],
    wide: [625, 625],
    silhouette: 'mesas',
    atmosphere: {
      skyTop: '#06131f',
      skyMid: '#123a4a',
      skyLow: '#2d6c6b',
      accent: '#8cc9d0',
      mist: '#a8d4d8',
    },
  },
  {
    exerciseId: 'd4-home-departure',
    order: 4,
    place: 'Twin Hearths',
    art: 'atlas-island-4.svg',
    marker: { kind: 'hearth', at: [312, 326] },
    crop: [150, 470],
    wide: [835, 370],
    silhouette: 'terraces',
    atmosphere: {
      skyTop: '#0a1222',
      skyMid: '#1b2e4b',
      skyLow: '#5a4a3a',
      accent: '#e8cfa0',
      mist: '#e8cfa0',
    },
  },
  {
    exerciseId: 'd5-open-question',
    order: 5,
    place: 'The Quiet Observatory',
    art: 'atlas-island-5.svg',
    marker: { kind: 'star', at: [300, 158] },
    crop: [40, 480],
    wide: [1050, 615],
    silhouette: 'domes',
    atmosphere: {
      skyTop: '#0b1424',
      skyMid: '#24324a',
      skyLow: '#5c6670',
      accent: '#f4e9d6',
      mist: '#dcd3c2',
    },
  },
  {
    exerciseId: 'd6-bass-motion',
    order: 6,
    place: 'The Falling Stones',
    art: 'atlas-island-6.svg',
    marker: { kind: 'stone', at: [292, 300] },
    crop: [150, 480],
    wide: [1262, 360],
    silhouette: 'spires',
    atmosphere: {
      skyTop: '#0b0f24',
      skyMid: '#272448',
      skyLow: '#4e4470',
      accent: '#c3b4e6',
      mist: '#c8bee0',
    },
  },
  {
    exerciseId: 'd7-make-a-phrase',
    order: 7,
    place: 'The Phrase Loom',
    art: 'atlas-island-7.svg',
    marker: { kind: 'chime', at: [300, 232] },
    crop: [170, 480],
    wide: [1452, 600],
    silhouette: 'arches',
    atmosphere: {
      skyTop: '#080f1e',
      skyMid: '#1a2540',
      skyLow: '#3c3550',
      accent: '#d9b98a',
      mist: '#c9b9a0',
    },
  },
];

const BY_ID: ReadonlyMap<string, IslandSpec> = new Map(ISLANDS.map((i) => [i.exerciseId, i]));

/** The place of a discovery (falls back to the first island for an unknown id, so a scene always renders). */
export function islandFor(exerciseId: string): IslandSpec {
  return BY_ID.get(exerciseId) ?? ISLANDS[0]!;
}

/** CSS custom properties for a scene root (same slots the Explore regions use). */
export function atmosphereStyle(a: Atmosphere): Record<string, string> {
  return {
    '--color-region-sky-top': a.skyTop,
    '--color-region-sky-mid': a.skyMid,
    '--color-region-sky-low': a.skyLow,
    '--color-region-accent': a.accent,
    '--color-region-mist': a.mist,
  };
}

// ---------------------------------------------------------------------------------------------- layouts

/** Where one island sits on screen: its box (CSS px, inside the atlas stage) and the point the trail meets. */
export interface IslandPlacement {
  exerciseId: string;
  /** Top-left of the island art box. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Where the trail touches the island (cap centre). */
  anchor: { x: number; y: number };
  /** Caption side relative to the art (narrow layout alternates). */
  caption: 'below' | 'beside-left' | 'beside-right';
}

export interface AtlasLayout {
  mode: 'wide' | 'narrow';
  width: number;
  height: number;
  islands: IslandPlacement[];
}

/** Narrow (phone / portrait tablet) row height for one island and its caption, px. */
export function narrowRowHeight(width: number): number {
  // Portrait tablets: islands alternate sides, so rows can overlap and the trail stays compact (not tall and sparse).
  if (width >= 600) return Math.round(Math.min(300, width * 0.33));
  return Math.round(Math.min(330, Math.max(232, width * 0.62)));
}

/**
 * Vertical trail of islands for phones and portrait tablets: one island per row, alternating left and right, the
 * caption on the open side. Everything fits the given width (no horizontal overflow, even at 320 px).
 */
export function narrowLayout(width: number, islands: readonly IslandSpec[] = ISLANDS): AtlasLayout {
  const row = narrowRowHeight(width);
  const artW = Math.round(width >= 600 ? Math.min(340, width * 0.42) : Math.min(330, width * 0.56));
  const artH = Math.round((artW * ISLAND_H) / ISLAND_W);
  const capY = (ISLAND_CAP_Y / ISLAND_H) * artH;
  const pad = 12;
  const placements = islands.map((spec, i): IslandPlacement => {
    const leftSide = i % 2 === 0;
    const left = leftSide ? Math.max(-artW * 0.08, pad - artW * 0.08) : width - artW + artW * 0.08 - pad;
    const top = i * row - artH * 0.2;
    return {
      exerciseId: spec.exerciseId,
      left: Math.round(left),
      top: Math.round(top),
      width: artW,
      height: artH,
      anchor: { x: Math.round(left + artW / 2), y: Math.round(top + capY) },
      caption: leftSide ? 'beside-right' : 'beside-left',
    };
  });
  return {
    mode: 'narrow',
    width,
    height: islands.length * row + Math.round(artH * 0.15),
    islands: placements,
  };
}

/**
 * Wide panorama for desktops and landscape tablets: the panorama artboard is fitted inside the stage (contain) so
 * every island stays visible, and the islands sit on it at their panorama positions.
 */
export function wideLayout(width: number, height: number, islands: readonly IslandSpec[] = ISLANDS): AtlasLayout {
  const scale = Math.min(width / PANORAMA_W, height / PANORAMA_H);
  const offX = (width - PANORAMA_W * scale) / 2;
  const offY = (height - PANORAMA_H * scale) / 2;
  const artW = Math.round(ISLAND_W * 0.42 * scale);
  const artH = Math.round((artW * ISLAND_H) / ISLAND_W);
  const capY = (ISLAND_CAP_Y / ISLAND_H) * artH;
  const placements = islands.map((spec): IslandPlacement => {
    const ax = offX + spec.wide[0] * scale;
    const ay = offY + spec.wide[1] * scale;
    const left = ax - artW / 2;
    const top = ay - capY;
    return {
      exerciseId: spec.exerciseId,
      left: Math.round(left),
      top: Math.round(top),
      width: artW,
      height: artH,
      anchor: { x: Math.round(ax), y: Math.round(ay) },
      caption: 'below',
    };
  });
  return { mode: 'wide', width, height, islands: placements };
}

/** One bridge of the trail between consecutive islands (SVG path in stage px). */
export interface TrailSegment {
  fromId: string;
  toId: string;
  d: string;
  /** Points along the bridge for small posts. */
  posts: { x: number; y: number }[];
}

/**
 * The luminous trail: a sagging bridge between each pair of consecutive islands. The sag is proportional to the
 * span so bridges look hung, not ruled. Deterministic.
 */
export function trailSegments(layout: AtlasLayout): TrailSegment[] {
  const out: TrailSegment[] = [];
  for (let i = 1; i < layout.islands.length; i += 1) {
    const a = layout.islands[i - 1]!.anchor;
    const b = layout.islands[i]!.anchor;
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    const sag = Math.min(60, span * 0.16);
    // Narrow trail: drop down from one island, then walk across at the next island's cap level, so the bridge passes
    // under the captions that sit beside each island instead of through them.
    const c =
      layout.mode === 'narrow'
        ? { x: a.x + (b.x - a.x) * 0.08, y: b.y + sag * 0.5 }
        : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag };
    const posts: { x: number; y: number }[] = [];
    const n = Math.max(4, Math.round(span / 34));
    for (let k = 1; k < n; k += 1) {
      const t = k / n;
      posts.push({
        x: Math.round((1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x),
        y: Math.round((1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y),
      });
    }
    out.push({
      fromId: layout.islands[i - 1]!.exerciseId,
      toId: layout.islands[i]!.exerciseId,
      d: `M${a.x} ${a.y}Q${Math.round(c.x)} ${Math.round(c.y)} ${b.x} ${b.y}`,
      posts,
    });
  }
  return out;
}
