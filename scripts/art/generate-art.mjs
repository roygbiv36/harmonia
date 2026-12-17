// Generates Harmonia's original scene art (docs/ART-BIBLE.md "Asset production").
//
//   node scripts/art/generate-art.mjs .      (from the repo root)
//
// Output:
//   art/explore-scene.svg   layered, editable master composition (named groups / Inkscape layers)
//   art/kit/*.svg           editable kit pieces (one element per file, readable coordinates), including the six
//                           per-region Explore islands (island-<region>.svg) and midgrounds (mid-<region>.svg)
//   public/art/*.svg        optimized runtime layers loaded by the app (rounded coordinates, <use> for repeats)
//
// Everything is drawn here from deterministic seeded randomness: no stock art, no external assets, no network.
// Re-running produces byte-identical files. Chord positions, labels and controls are never part of the art; the
// app renders them as SVG/HTML on top (src/ui/world).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { blossom as sharedBlossom, blossomSymbol, poly } from './journey-lib.mjs';
import { keepVisibleLeaves, spatialOrder } from './occlusion.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

const root = process.argv[2] ?? process.cwd();

// ------------------------------------------------------------------------------------------------ helpers

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const n1 = (v) => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};
const P = (x, y) => `${n1(x)} ${n1(y)}`;
const lerp = (a, b, t) => a + (b - a) * t;
const range = (r, a, b) => a + (b - a) * r();
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

function smoothNoise(rand, count) {
  const pts = Array.from({ length: count + 2 }, () => rand() * 2 - 1);
  return (t) => {
    const x = Math.max(0, Math.min(1, t)) * count;
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return pts[i] + (pts[i + 1] - pts[i]) * s;
  };
}

function fbm(rand, octaves, base) {
  const layers = Array.from({ length: octaves }, (_, o) => smoothNoise(rand, base * 2 ** o));
  const norm = layers.reduce((s, _, o) => s + 1 / 2 ** o, 0);
  return (t) => layers.reduce((sum, fn, o) => sum + fn(t) / 2 ** o, 0) / norm;
}

/** Catmull-Rom spline through points as a cubic Bézier path (open). */
function curve(points, move = true) {
  let d = move ? `M${P(...points[0])}` : `L${P(...points[0])}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${P(...c1)} ${P(...c2)} ${P(...p2)}`;
  }
  return d;
}

/** Closed smooth shape through points. */
function blob(points) {
  const n = points.length;
  let d = `M${P(...points[0])}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${P(...c1)} ${P(...c2)} ${P(...p2)}`;
  }
  return `${d}Z`;
}

/**
 * A silhouette ridge: returns { fill, edge } paths. `peaks` add sharp summits; `jag` mixes straight segments in
 * for a cut-paper edge.
 */
function ridge({ x0, x1, y, amp, rand, base = 5, octaves = 4, step = 10, bottom = 1000, peaks = [], smooth = false }) {
  const noise = fbm(rand, octaves, base);
  const pts = [];
  for (let x = x0; x <= x1 + 0.01; x += step) {
    const t = (x - x0) / (x1 - x0);
    let h = noise(t) * amp;
    for (const p of peaks) {
      const dx = Math.abs(x - p.x) / p.w;
      if (dx < 1) h -= p.h * (1 - dx) ** (p.sharp ?? 1.6);
    }
    pts.push([x, y + h + (smooth ? 0 : (rand() - 0.5) * 2.2)]);
  }
  const edge = smooth ? curve(pts) : `M${pts.map((p) => P(...p)).join('L')}`;
  const fill = `${edge}L${P(x1, bottom)}L${P(x0, bottom)}Z`;
  return { fill, edge, pts };
}

/** A pointed leaf from (x, y) along angle (radians). */
function leaf(x, y, angle, len, width) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const tip = [x + ca * len, y + sa * len];
  const mid = [x + ca * len * 0.45, y + sa * len * 0.45];
  const nx = -sa * width;
  const ny = ca * width;
  return `M${P(x, y)}Q${P(mid[0] + nx, mid[1] + ny)} ${P(...tip)}Q${P(mid[0] - nx, mid[1] - ny)} ${P(x, y)}Z`;
}

/** Tapered stroke along a polyline as a filled shape (branches, roots, fronds). */
function taper(points, w0, w1) {
  const left = [];
  const right = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const w = lerp(w0, w1, i / (points.length - 1)) / 2;
    left.push([points[i][0] - (dy / len) * w, points[i][1] + (dx / len) * w]);
    right.push([points[i][0] + (dy / len) * w, points[i][1] - (dx / len) * w]);
  }
  return `${curve(left)}${curve([...right].reverse(), false)}Z`;
}

/** Points along a quadratic curve. */
function quadPoints(a, c, b, n) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [lerp(lerp(a[0], c[0], t), lerp(c[0], b[0], t), t), lerp(lerp(a[1], c[1], t), lerp(c[1], b[1], t), t)];
  });
}

const svg = (w, h, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${extra}>${body}</svg>\n`;

const layer = (id, label, body, extra = '') =>
  `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${label}"${extra}>${body}</g>`;

// ------------------------------------------------------------------------------------------------ palette

const C = {
  night: '#0B1424',
  nightDeep: '#070D18',
  indigo: '#1B2E4B',
  teal: '#2D6C6B',
  moss: '#5B8F72',
  amber: '#E6B86B',
  // rose / pink is reserved for feedback in the UI: the art never uses it decoratively
  peach: '#F0C6A2',
  ivory: '#F4E9D6',
  copper: '#B9774A',
  brass: '#C9A15A',
};

// ------------------------------------------------------------------------------------------------ sky (1600×1000)

const BW = 1600;
const BH = 1000;

function starPath(stars) {
  return stars.map(([x, y, r]) => `M${P(x - r, y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0`).join('');
}

function sparkle(x, y, s) {
  return `M${P(x, y - s)}Q${P(x + s * 0.12, y - s * 0.12)} ${P(x + s, y)}Q${P(x + s * 0.12, y + s * 0.12)} ${P(x, y + s)}Q${P(x - s * 0.12, y + s * 0.12)} ${P(x - s, y)}Q${P(x - s * 0.12, y - s * 0.12)} ${P(x, y - s)}Z`;
}

function skyLayer() {
  const r = mulberry32(11);
  const buckets = [[], [], [], []];
  for (let i = 0; i < 340; i += 1) {
    const x = r() * BW;
    const y = r() ** 1.5 * 720;
    const size = r() < 0.08 ? range(r, 1.1, 1.6) : range(r, 0.35, 0.9);
    buckets[Math.floor(r() * 4)].push([x, y, size]);
  }
  // a dust band of stippled points (no gradient blob)
  const dust = [];
  for (let i = 0; i < 260; i += 1) {
    const t = r();
    const x = lerp(-50, BW + 50, t);
    const y = lerp(80, 380, t) + Math.sin(t * 5) * 30 + (r() - 0.5) * 70 * (1 - Math.abs(t - 0.5));
    dust.push([x, y, range(r, 0.25, 0.55)]);
  }
  const opac = [0.35, 0.55, 0.75, 0.95];
  let body = '';
  body += `<g id="sky-dust" fill="${C.ivory}" opacity=".22"><path d="${starPath(dust)}"/></g>`;
  body += `<g id="sky-stars" fill="${C.ivory}">${buckets.map((b, i) => `<path opacity="${opac[i]}" d="${starPath(b)}"/>`).join('')}</g>`;
  const sparkles = [
    [930, 96, 7],
    [660, 150, 5],
    [1040, 250, 4.5],
    [300, 120, 6],
    [1330, 300, 5],
    [520, 60, 4],
    [760, 40, 5],
    [1180, 70, 4],
  ];
  body += `<g id="sky-sparkles" fill="${C.amber}" opacity=".8">${sparkles.map(([x, y, s]) => `<path d="${sparkle(x, y, s)}"/>`).join('')}</g>`;

  // astronomical linework: an armillary of rings and ticks around the constellation, very faint
  const cx = 800;
  const cy = 330;
  let lines = '';
  lines += `<circle cx="${cx}" cy="${cy}" r="312"/><circle cx="${cx}" cy="${cy}" r="334" stroke-dasharray="1 5"/>`;
  lines += `<circle cx="${cx}" cy="${cy}" r="430" opacity=".6"/>`;
  let ticks = '';
  for (let a = 0; a < 360; a += 5) {
    const rad = (a * Math.PI) / 180;
    const long = a % 30 === 0;
    const r0 = 312;
    const r1 = long ? 300 : 306;
    ticks += `M${P(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0)}L${P(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1)}`;
  }
  lines += `<path d="${ticks}"/>`;
  lines += `<ellipse cx="${cx}" cy="${cy}" rx="470" ry="150" transform="rotate(-14 ${cx} ${cy})"/>`;
  lines += `<ellipse cx="${cx}" cy="${cy}" rx="390" ry="250" transform="rotate(22 ${cx} ${cy})" stroke-dasharray="2 7"/>`;
  // meridians
  lines += `<path d="M${P(cx, cy - 430)}L${P(cx, cy - 334)}M${P(cx - 430, cy)}L${P(cx - 334, cy)}M${P(cx + 334, cy)}L${P(cx + 430, cy)}"/>`;
  // constellation figures
  const figs = [
    [
      [210, 170],
      [262, 140],
      [318, 168],
      [352, 120],
      [410, 140],
    ],
    [
      [1240, 380],
      [1290, 330],
      [1356, 350],
      [1400, 300],
    ],
    [
      [640, 70],
      [690, 110],
      [742, 92],
    ],
  ];
  let figLines = '';
  let figDots = [];
  for (const f of figs) {
    figLines += `M${f.map((p) => P(...p)).join('L')}`;
    figDots = figDots.concat(f.map(([x, y]) => [x, y, 1.6]));
  }
  body += `<g id="sky-linework" fill="none" stroke="${C.amber}" stroke-width=".8" opacity=".16">${lines}</g>`;
  body += `<g id="sky-constellations"><path d="${figLines}" fill="none" stroke="${C.ivory}" stroke-width=".7" opacity=".22"/><path d="${starPath(figDots)}" fill="${C.ivory}" opacity=".7"/></g>`;
  // crescent moon (desktop) and a small ringed planet (visible on phones)
  body += `<g id="sky-moon"><circle cx="1210" cy="150" r="58" fill="${C.ivory}" opacity=".05"/><path d="M1186 118a40 40 0 1 0 50 58a33 33 0 1 1 -50 -58Z" fill="${C.ivory}" opacity=".85"/></g>`;
  body += `<g id="sky-planet"><circle cx="930" cy="120" r="6.5" fill="${C.amber}" opacity=".85"/><ellipse cx="930" cy="120" rx="13" ry="3.2" fill="none" stroke="${C.amber}" stroke-width=".8" opacity=".7" transform="rotate(-18 930 120)"/></g>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ far silhouettes

/** Shared depth bands: hazy far ridge → darker near ridge, each with a faint top-light rim (cut paper). */
function depthBand(d, edge, fill, opacity, rim, shadow = true) {
  let out = '';
  if (shadow) out += `<path d="${d}" fill="${C.nightDeep}" opacity="${n1(opacity * 0.5)}" transform="translate(0 4)"/>`;
  out += `<path d="${d}" fill="${fill}" opacity="${opacity}"/>`;
  if (rim) out += `<path d="${edge}" fill="none" stroke="${C.ivory}" stroke-width="1" opacity="${rim}"/>`;
  return out;
}

function mistBand(y, h, opacity, id) {
  return `<rect x="0" y="${y}" width="${BW}" height="${h}" fill="url(#${id})" opacity="${opacity}"/>`;
}

const MIST_DEFS = `<defs><linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.ivory}" stop-opacity="0"/><stop offset=".5" stop-color="${C.ivory}" stop-opacity=".9"/><stop offset="1" stop-color="${C.ivory}" stop-opacity="0"/></linearGradient></defs>`;

function archShape(x, y, w, h, t) {
  const R = w / 2;
  const ri = R - t;
  const outer = `M${P(x, y + h)}L${P(x, y + R)}A${n1(R)} ${n1(R)} 0 0 1 ${P(x + w, y + R)}L${P(x + w, y + h)}Z`;
  const inner = `M${P(x + t, y + h)}L${P(x + t, y + R)}A${n1(ri)} ${n1(ri)} 0 0 1 ${P(x + w - t, y + R)}L${P(x + w - t, y + h)}Z`;
  return outer + inner;
}

function farLayer(variant) {
  const seed = { peaks: 21, arches: 31, terraces: 41, mesas: 51, domes: 61, spires: 71 }[variant];
  const r = mulberry32(seed);
  let body = MIST_DEFS;
  const bands = [];

  if (variant === 'peaks') {
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 470, amp: 70, rand: r, base: 4, peaks: [{ x: 560, w: 160, h: 140 }, { x: 980, w: 200, h: 190 }, { x: 1320, w: 150, h: 120 }, { x: 240, w: 130, h: 90 }] }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 560, amp: 60, rand: r, base: 5, peaks: [{ x: 720, w: 150, h: 110 }, { x: 1100, w: 120, h: 80 }, { x: 380, w: 180, h: 100 }] }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 650, amp: 40, rand: r, base: 3, smooth: true }));
  } else if (variant === 'arches') {
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 500, amp: 50, rand: r, base: 3, peaks: [{ x: 300, w: 200, h: 60 }, { x: 1200, w: 260, h: 80 }] }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 590, amp: 34, rand: r, base: 4, smooth: true }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 668, amp: 30, rand: r, base: 3, smooth: true }));
  } else if (variant === 'terraces') {
    const steps = (y0, seedOff) => {
      const rr = mulberry32(seed + seedOff);
      const pts = [];
      let x = -20;
      let y = y0;
      while (x < BW + 20) {
        const w = range(rr, 60, 150);
        pts.push([x, y], [x + w, y]);
        x += w;
        y = y0 + (rr() - 0.5) * 90 - Math.max(0, 140 - Math.abs(x - 900) / 3);
      }
      const edge = `M${pts.map((p) => P(...p)).join('L')}`;
      return { edge, fill: `${edge}L${P(BW + 20, 1000)}L${P(-20, 1000)}Z`, pts };
    };
    bands.push(steps(520, 1));
    bands.push(steps(600, 2));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 668, amp: 28, rand: r, base: 3, smooth: true }));
  } else if (variant === 'mesas') {
    const mesa = (y0, seedOff, count) => {
      const rr = mulberry32(seed + seedOff);
      const pts = [[-20, y0]];
      let x = -20;
      for (let i = 0; i < count; i += 1) {
        x += range(rr, 60, 220);
        const w = range(rr, 90, 260);
        const h = range(rr, 60, 150);
        pts.push([x, y0], [x + 24, y0 - h], [x + w - 24, y0 - h - range(rr, -6, 6)], [x + w, y0]);
        x += w;
      }
      pts.push([BW + 20, y0]);
      const edge = `M${pts.map((p) => P(...p)).join('L')}`;
      return { edge, fill: `${edge}L${P(BW + 20, 1000)}L${P(-20, 1000)}Z`, pts };
    };
    bands.push(mesa(560, 1, 6));
    bands.push(mesa(630, 2, 5));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 690, amp: 14, rand: r, base: 3, smooth: true }));
  } else if (variant === 'domes') {
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 520, amp: 60, rand: r, base: 3, smooth: true, peaks: [{ x: 1000, w: 260, h: 70, sharp: 0.8 }, { x: 420, w: 220, h: 50, sharp: 0.8 }] }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 600, amp: 40, rand: r, base: 4, smooth: true }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 670, amp: 24, rand: r, base: 3, smooth: true }));
  } else {
    // spires
    const spikes = [];
    for (let i = 0; i < 22; i += 1) spikes.push({ x: range(r, 0, BW), w: range(r, 18, 40), h: range(r, 90, 260), sharp: 1 });
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 560, amp: 40, rand: r, base: 4, step: 6, peaks: spikes }));
    const spikes2 = [];
    for (let i = 0; i < 14; i += 1) spikes2.push({ x: range(r, 0, BW), w: range(r, 20, 46), h: range(r, 60, 180), sharp: 1 });
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 630, amp: 30, rand: r, base: 4, step: 6, peaks: spikes2 }));
    bands.push(ridge({ x0: -20, x1: BW + 20, y: 680, amp: 24, rand: r, base: 3, smooth: true }));
  }

  body += depthBand(bands[0].fill, bands[0].edge, '#B9CAD6', 0.09, 0.1, false);
  body += mistBand(500, 160, 0.06, 'mist');
  body += depthBand(bands[1].fill, bands[1].edge, C.night, 0.38, 0.08);
  body += mistBand(600, 120, 0.05, 'mist');

  // variant ornaments on the middle band
  let orn = '';
  if (variant === 'arches') {
    // an aqueduct of arches across the middle distance, plus two ruined towers
    let aq = '';
    for (let i = 0; i < 16; i += 1) aq += archShape(120 + i * 84, 548, 70, 70, 9);
    orn += `<path d="${aq}M${P(110, 548)}h${n1(16 * 84 + 10)}v-10h${n1(-(16 * 84 + 10))}Z" fill="${C.night}" fill-rule="evenodd" opacity=".45"/>`;
    orn += `<path d="M396 548V430l10-12 10 12v118ZM1188 560V400l14-16 14 16v160Z" fill="${C.night}" opacity=".5"/>`;
  } else if (variant === 'terraces') {
    // tiny lantern lights on the terraces
    const lights = bands[0].pts.filter((_, i) => i % 3 === 1).map(([x, y]) => [x + 20, y - 4, 1.6]);
    orn += `<path d="${starPath(lights)}" fill="${C.amber}" opacity=".55"/>`;
  } else if (variant === 'domes') {
    const dome = (x, y, s) =>
      `M${P(x - 30 * s, y)}A${n1(30 * s)} ${n1(30 * s)} 0 0 1 ${P(x + 30 * s, y)}ZM${P(x - 26 * s, y)}h${n1(52 * s)}v${n1(40 * s)}h${n1(-52 * s)}Z`;
    orn += `<path d="${dome(1000, 452, 1.3)}${dome(420, 470, 1)}${dome(1260, 520, 0.8)}" fill="${C.night}" opacity=".5"/>`;
    orn += `<path d="M996 413l4-12 4 12M1000 398l18-24" stroke="${C.amber}" stroke-width="1.2" fill="none" opacity=".35"/>`;
  } else if (variant === 'mesas') {
    let water = '';
    for (let i = 0; i < 14; i += 1) {
      const y = 700 + i * 9;
      const x = range(r, 0, 1200);
      water += `M${P(x, y)}h${n1(range(r, 80, 380))}`;
    }
    orn += `<path d="${water}" stroke="${C.ivory}" stroke-width=".8" opacity=".12"/>`;
  } else if (variant === 'peaks') {
    // snow-lit summits: short rim strokes near peaks
    orn += `<path d="M960 290l20-14 22 18M545 340l15-12 16 14" stroke="${C.ivory}" stroke-width="1.4" fill="none" opacity=".16"/>`;
  } else {
    orn += `<path d="M800 300l6 40-12 0Z" fill="${C.ivory}" opacity=".06"/>`;
  }
  body += `<g id="far-ornaments">${orn}</g>`;
  body += depthBand(bands[2].fill, bands[2].edge, C.nightDeep, 0.62, 0.07);
  return body;
}

// ------------------------------------------------------------------------------------------------ midground (1600×1000)

/**
 * Per-region midground (src/ui/world/model/regions.ts RegionId): the same cliff, waterfall, bridge, tower and islets
 * in every region, with the region's own landmark where the bridge lands and at the far left (desktop), and its own
 * tint. `moss` is the original mid.svg. Never rose / pink (reserved for feedback in the UI).
 */
export const MID_PALETTES = {
  moss: { landmark: 'arches', deep: C.nightDeep, night: C.night, accent: C.moss, canopy: C.teal, dot: C.peach },
  rose: { landmark: 'aqueduct', deep: '#110C1C', night: '#1A1328', accent: '#C9926E', canopy: '#6E7A50', dot: '#E3A27A' },
  lantern: { landmark: 'terraces', deep: '#0D0F16', night: '#171A24', accent: '#B8A86A', canopy: '#5A5C38', dot: '#E8D7A2' },
  tide: { landmark: 'mesa', deep: '#05111A', night: '#0A1C28', accent: '#5FA3A8', canopy: '#245E6A', dot: '#D2EAE5' },
  ivory: { landmark: 'domes', deep: '#0A0F18', night: '#141B28', accent: '#9FB3AA', canopy: '#425756', dot: C.ivory },
  violet: { landmark: 'spires', deep: '#0D0A1C', night: '#16122A', accent: '#8E84B4', canopy: '#40385E', dot: '#C9C1D9' },
};

/** A region landmark filling the box { x, w, top, bottom } (`deep`: the larger, darker far-left version). */
function midLandmark(pal, { x, w, top, bottom, deep: far = false }, archStones) {
  const fill = far ? pal.deep : pal.night;
  const op = far ? '.85' : '.82';
  const h = bottom - top;
  const x1 = x + w;
  const lw = far ? 1.6 : 1.2; // rim width
  const rim = (d, o = 0.5) => `<path d="${d}" stroke="${pal.accent}" stroke-width="${far ? 4 : 3}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
  const joints = (d) => `<path d="${d}" stroke="${C.ivory}" stroke-width="${lw / 2}" fill="none" opacity=".09"/>`;
  switch (pal.landmark) {
    case 'aqueduct': {
      // a run of round arches carrying a channel (Rose Dusk)
      const n = far ? 2 : 3;
      const aw = w / n;
      const t = aw * 0.18;
      let d = '';
      let st = '';
      for (let i = 0; i < n; i += 1) {
        d += archShape(x + i * aw, top + aw * 0.22, aw, h - aw * 0.22, t);
        st += archStones(x + i * aw, top + aw * 0.22, aw, h - aw * 0.22, t);
      }
      d += `M${P(x - 4, top + aw * 0.24)}v${n1(-aw * 0.24)}h${n1(w + 8)}v${n1(aw * 0.24)}Z`;
      return `<path d="${d}" fill="${fill}" fill-rule="evenodd" opacity="${op}"/>${joints(st)}${rim(`M${P(x - 4, top)}h${n1(w + 8)}`)}`;
    }
    case 'terraces': {
      // stepped stone terraces with small hanging lanterns (unlit: light is for sound)
      const steps = 4;
      const sw = w / (steps * 2 - 1);
      const sh = (h * 0.32) / steps;
      const pts = [[x, bottom]];
      for (let k = 0; k < steps; k += 1) pts.push([x + k * sw, top + (steps - k) * sh], [x + (k + 1) * sw, top + (steps - k) * sh]);
      for (let k = steps - 2; k >= 0; k -= 1) pts.push([x1 - (k + 1) * sw, top + (steps - k) * sh], [x1 - k * sw, top + (steps - k) * sh]);
      pts.push([x1, bottom]);
      let ledges = '';
      let lanterns = '';
      for (let k = 0; k < steps; k += 1) {
        const y = top + (steps - k) * sh;
        ledges += `M${P(x + k * sw, y)}h${n1(sw)}M${P(x1 - (k + 1) * sw, y)}h${n1(sw)}`;
        const lx = x + k * sw + sw * 0.5;
        lanterns += `M${P(lx, y)}v${n1(sh * 0.3)}M${P(x1 - lx + x, y)}v${n1(sh * 0.3)}`;
      }
      let windows = '';
      for (let k = 0; k < steps - 1; k += 1) windows += `M${P(x + w / 2 - 3 + (k - 1) * sw * 0.9, top + sh * (steps + 1.4))}h6v9h-6Z`;
      return `<path d="${poly(pts)}" fill="${fill}" opacity="${op}"/><path d="${windows}" fill="${pal.dot}" opacity=".18"/>${rim(ledges, 0.55)}<path d="${lanterns}" stroke="${pal.deep}" stroke-width="${far ? 5 : 4}" opacity=".9"/>`;
    }
    case 'mesa': {
      // a flat-topped sea stack with a thin spill of water (Tidewater Reach)
      const pts = [[x - 6, bottom], [x + w * 0.04, top + h * 0.3], [x + w * 0.1, top + h * 0.08], [x + w * 0.45, top + h * 0.03], [x + w * 0.9, top + h * 0.07], [x + w * 0.98, top + h * 0.28], [x1 + 8, bottom]];
      let strata = '';
      for (let k = 1; k < 5; k += 1) strata += `M${P(x + w * 0.06, top + h * (0.08 + k * 0.12))}h${n1(w * (0.7 + (k % 2) * 0.15))}`;
      const fx = x + w * 0.8;
      const spill = `M${P(fx, top + h * 0.06)}C${P(fx + 2, top + h * 0.3)} ${P(fx - 2, top + h * 0.55)} ${P(fx + 3, top + h * 0.85)}M${P(fx + 4, top + h * 0.06)}C${P(fx + 6, top + h * 0.3)} ${P(fx + 2, top + h * 0.6)} ${P(fx + 7, top + h * 0.8)}`;
      return `<path d="${poly(pts)}" fill="${fill}" opacity="${op}"/>${joints(strata)}<path d="${spill}" stroke="url(#fall2)" stroke-width="${far ? 2.2 : 1.6}" fill="none"/>${rim(`M${P(x + w * 0.1, top + h * 0.08)}L${P(x + w * 0.45, top + h * 0.03)}L${P(x + w * 0.9, top + h * 0.07)}`)}`;
    }
    case 'domes': {
      // a rotunda: plinth, drum and dome with an observing slit (Ivory Observatory)
      const cx = x + w / 2;
      const R = w * 0.36;
      const drumTop = top + R + h * 0.06;
      const plinth = drumTop + h * 0.14;
      const d = `M${P(x, bottom)}V${n1(plinth)}H${n1(x1)}V${n1(bottom)}ZM${P(cx - R, plinth)}V${n1(drumTop)}A${n1(R)} ${n1(R)} 0 0 1 ${P(cx + R, drumTop)}V${n1(plinth)}Z`;
      let cols = '';
      for (let k = 0; k < 5; k += 1) cols += `M${P(cx - R * 0.8 + (k * R * 1.6) / 4, drumTop + 4)}V${n1(plinth - 2)}`;
      const slit = `M${P(cx - 3, drumTop - R * 0.95)}h6V${n1(drumTop)}h-6Z`;
      return `<path d="${d}" fill="${fill}" opacity="${op}"/><path d="${slit}" fill="${C.nightDeep}" opacity=".9"/>${joints(cols)}${rim(`M${P(cx - R, drumTop)}A${n1(R)} ${n1(R)} 0 0 1 ${P(cx, drumTop - R)}`, 0.6)}`;
    }
    case 'spires':
    default: {
      // slender pointed spires (Violet Spires)
      const specs = far
        ? [[0.1, 0.42, 0.05], [0.38, 0.62, 0], [0.66, 0.9, 0.18]]
        : [[0, 0.28, 0.12], [0.3, 0.62, 0], [0.66, 0.94, 0.2]];
      let d = '';
      let edges = '';
      for (const [a, b, lift] of specs) {
        const l = x + w * a;
        const rr = x + w * b;
        const m = (l + rr) / 2;
        const tip = top + h * lift;
        d += poly([[l, bottom], [l + (rr - l) * 0.18, tip + h * 0.22], [m, tip], [rr - (rr - l) * 0.18, tip + h * 0.22], [rr, bottom]]);
        edges += `M${P(l + (rr - l) * 0.18, tip + h * 0.22)}L${P(m, tip)}`;
      }
      return `<path d="${d}" fill="${fill}" opacity="${op}"/>${rim(edges, 0.55)}`;
    }
  }
}

function midLayer(pal = MID_PALETTES.moss) {
  const r = mulberry32(91);
  const { deep, night, accent } = pal;
  let defs = `<defs><linearGradient id="fall" gradientUnits="userSpaceOnUse" x1="0" y1="420" x2="0" y2="700"><stop offset="0" stop-color="${C.ivory}" stop-opacity=".75"/><stop offset="1" stop-color="${C.ivory}" stop-opacity=".05"/></linearGradient>`;
  defs += `<linearGradient id="fall2" gradientUnits="userSpaceOnUse" x1="0" y1="380" x2="0" y2="640"><stop offset="0" stop-color="${C.ivory}" stop-opacity=".55"/><stop offset="1" stop-color="${C.ivory}" stop-opacity=".02"/></linearGradient></defs>`;
  let body = defs;

  // cliff behind the island, left of centre, with the waterfall
  const cliff = blob([
    [600, 1000],
    [598, 640],
    [606, 520],
    [628, 452],
    [660, 428],
    [706, 420],
    [742, 432],
    [770, 470],
    [784, 560],
    [790, 1000],
  ]);
  body += `<g id="mid-cliff"><path d="${cliff}" fill="${deep}" opacity=".88"/>`;
  let cracks = '';
  for (let i = 0; i < 9; i += 1) {
    const x = range(r, 615, 775);
    const y = range(r, 470, 760);
    cracks += `M${P(x, y)}l${n1(range(r, -8, 8))} ${n1(range(r, 14, 40))}l${n1(range(r, -6, 6))} ${n1(range(r, 10, 26))}`;
  }
  body += `<path d="${cracks}" stroke="${C.ivory}" stroke-width=".7" fill="none" opacity=".08"/>`;
  body += `<path d="M628 452Q660 420 706 420Q742 426 770 470" stroke="${accent}" stroke-width="5" fill="none" stroke-linecap="round" opacity=".55"/></g>`;

  // waterfall strands
  let strands = '';
  for (let i = 0; i < 12; i += 1) {
    const x = 690 + i * 2.6 + range(r, -1, 1);
    const pts = [];
    for (let y = 428; y <= 700; y += 34) pts.push([x + Math.sin(y / 40 + i) * 1.6 + (y - 428) * 0.05, y]);
    strands += `<path d="${curve(pts)}" stroke-width="${n1(range(r, 0.8, 2.6))}" opacity="${n1(range(r, 0.45, 1))}"/>`;
  }
  body += `<g id="mid-waterfall" fill="none" stroke="url(#fall)" stroke-linecap="round">${strands}</g>`;
  let mist = '';
  for (let i = 0; i < 9; i += 1) mist += `<ellipse cx="${n1(700 + range(r, -40, 50))}" cy="${n1(range(r, 680, 720))}" rx="${n1(range(r, 20, 46))}" ry="${n1(range(r, 5, 10))}"/>`;
  body += `<g id="mid-waterfall-mist" fill="${C.ivory}" opacity=".07">${mist}</g>`;

  // stone arches on the right, with a slender bridge back to the cliff
  const archStones = (x, y, w, h, t) => {
    let d = '';
    const R = w / 2;
    for (let a = 180; a <= 360; a += 15) {
      const rad = (a * Math.PI) / 180;
      d += `M${P(x + R + Math.cos(rad) * (R - t), y + R + Math.sin(rad) * (R - t))}L${P(x + R + Math.cos(rad) * R, y + R + Math.sin(rad) * R)}`;
    }
    for (let yy = y + R + 14; yy < y + h; yy += 14) d += `M${P(x, yy)}h${n1(t)}M${P(x + w - t, yy)}h${n1(t)}`;
    return d;
  };
  if (pal.landmark === 'arches') {
    body += `<g id="mid-arches">`;
    body += `<path d="${archShape(930, 450, 76, 170, 14)}${archShape(1010, 470, 60, 150, 12)}" fill="${night}" fill-rule="evenodd" opacity=".82"/>`;
    body += `<path d="${archStones(930, 450, 76, 170, 14)}${archStones(1010, 470, 60, 150, 12)}" stroke="${C.ivory}" stroke-width=".7" opacity=".1"/>`;
    body += `<path d="M930 488A38 38 0 0 1 1006 488" stroke="${C.ivory}" stroke-width="1" fill="none" opacity=".14"/>`;
    body += `<path d="M930 452q20-8 38-4t38 6" stroke="${accent}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".5"/>`;
    body += `</g>`;
  } else {
    // the region's own landmark where the bridge lands (x 930-1070, top ≈ 450, fading out ≈ 630)
    body += `<g id="mid-landmark">${midLandmark(pal, { x: 930, w: 140, top: 450, bottom: 630 }, archStones)}</g>`;
  }
  // bridge: deck arc + rail posts
  let posts = '';
  const bridgePts = quadPoints([770, 520], [850, 500], [930, 520], 10);
  for (const [x, y] of bridgePts) posts += `M${P(x, y)}v-9`;
  body += `<g id="mid-bridge"><path d="${curve(bridgePts)}" stroke="${night}" stroke-width="6" fill="none" opacity=".9"/><path d="${posts}${curve(bridgePts.map(([x, y]) => [x, y - 9]))}" stroke="${night}" stroke-width="1.4" fill="none" opacity=".9"/><path d="${curve(bridgePts.map(([x, y]) => [x, y - 3]))}" stroke="${C.ivory}" stroke-width=".7" fill="none" opacity=".12"/></g>`;

  // desktop extensions: a great arch with vines at the far left, a tower and second waterfall at the right,
  // and small floating islets
  let vines = '';
  for (let i = 0; i < 12; i += 1) {
    // drawn for every region so the random sequence (and everything after it) stays the same
    const x = range(r, 240, 410);
    const len = range(r, 40, 160);
    vines += `M${P(x, 380 + Math.abs(x - 325) * 0.4)}q${n1(range(r, -10, 10))} ${n1(len / 2)} ${n1(range(r, -6, 6))} ${n1(len)}`;
  }
  if (pal.landmark === 'arches') {
    body += `<g id="mid-desktop-left"><path d="${archShape(230, 360, 190, 420, 34)}" fill="${deep}" fill-rule="evenodd" opacity=".85"/><path d="${archStones(230, 360, 190, 420, 34)}" stroke="${C.ivory}" stroke-width=".8" opacity=".08"/>`;
    body += `<path d="${vines}" stroke="${accent}" stroke-width="1.4" fill="none" opacity=".45"/></g>`;
  } else {
    body += `<g id="mid-desktop-left">${midLandmark(pal, { x: 230, w: 190, top: 360, bottom: 780, deep: true }, archStones)}</g>`;
  }
  body += `<g id="mid-desktop-right"><path d="M1270 1000V430l14-20h52l14 20v570Z" fill="${deep}" opacity=".85"/><path d="M1270 430a40 40 0 0 1 80 0" fill="${deep}" opacity=".85"/><path d="M1300 470h20v30h-20Z" fill="${C.amber}" opacity=".4"/>`;
  let strands2 = '';
  for (let i = 0; i < 7; i += 1) {
    const x = 1420 + i * 2.4;
    strands2 += `M${P(x, 380)}C${P(x + 1, 460)} ${P(x - 1, 540)} ${P(x + 3, 640)}`;
  }
  body += `<path d="${strands2}" stroke="url(#fall2)" stroke-width="1.4" fill="none"/><path d="M1380 1000V392q30-18 70-4v612Z" fill="${deep}" opacity=".7"/></g>`;
  const islet = (x, y, s) =>
    `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-40 0Q0 -10 40 0L18 22Q0 40 -16 20Z" fill="${deep}" opacity=".8"/><path d="M-40 0Q0 -10 40 0" stroke="${accent}" stroke-width="3" fill="none" opacity=".6"/><path d="M0 -4V-30M0 -18l-10 -8M0 -22l9 -9" stroke="${deep}" stroke-width="2" fill="none"/><circle cx="0" cy="-34" r="9" fill="${pal.canopy}" opacity=".5"/><circle cx="-6" cy="-30" r="2" fill="${pal.dot}" opacity=".7"/></g>`;
  body += `<g id="mid-islets">${islet(120, 250, 0.9)}${islet(1490, 200, 0.7)}${islet(540, 300, 0.45)}${islet(1120, 330, 0.5)}</g>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ island + tree (stage 390×470)

const SW = 390;
const SH = 470;

/** One blossom (5 petals) as a reusable group; colours come from the <use> (shared with journey-lib.mjs). */
const BLOSSOM_SYMBOL = blossomSymbol('b5');
const blossom = (x, y, s, rot, color, opacity = 1) => sharedBlossom(x, y, s, rot, color, opacity, 'b5');

/**
 * Per-region palettes of the Explore island (src/ui/world/model/regions.ts RegionId): blossoms, canopy and moss cap.
 * The composition, the stage coordinates and the tree cradle at (195, 165) are identical in every variant. Blossoms
 * are never rose / pink (reserved for feedback in the UI).
 */
export const ISLAND_PALETTES = {
  moss: {
    bloom: ['#CFE3C8', '#F4E9D6', '#A9CDB0'], // sage-white, ivory, pale moss
    leaves: ['#123234', '#173E3E', '#1F4A48', '#285E5B'],
    mass: '#0E2628',
    rim: C.moss,
    cap: ['#78A889', C.moss, '#2C5240'],
    tuft: '#9CC7A6',
    drip: '#3F6E55',
  },
  rose: {
    bloom: ['#E8A878', '#F2C9A4', '#F4E9D6'], // apricot, peach, ivory
    leaves: ['#1F2A18', '#2A3720', '#38462A', '#4A5934'], // olive
    mass: '#161E12',
    rim: '#8A9A5B',
    cap: ['#9AA27A', '#6E7A50', '#353D26'],
    tuft: '#C6CC9E',
    drip: '#4E5A36',
  },
  lantern: {
    bloom: ['#E9D49A', '#F3E6C0', '#F4E9D6'], // pale gold, straw, ivory
    leaves: ['#1C2A22', '#25362A', '#304434', '#3E5640'],
    mass: '#121C16',
    rim: '#B8A86A',
    cap: ['#A9A577', '#7E7F52', '#3F4529'],
    tuft: '#D6CF9C',
    drip: '#5A5C38',
  },
  tide: {
    bloom: ['#BFE3DF', '#E1F1EE', '#8CC9D0'], // teal-white, mist, pale teal
    leaves: ['#0F2C36', '#143A45', '#1B4A56', '#245E6A'], // blue-green
    mass: '#0B2129',
    rim: '#5FA3A8',
    cap: ['#7FB3AE', '#4F8C88', '#24504E'],
    tuft: '#A9D6D0',
    drip: '#336A66',
  },
  ivory: {
    bloom: ['#F4E9D6', '#E9DDC4', '#FFF6E6'], // ivory, cream, white
    leaves: ['#1E2B2C', '#283838', '#344646', '#425756'], // cool grey-green
    mass: '#172122',
    rim: '#9FB3AA',
    cap: ['#AEB8AA', '#7D8D82', '#3E4B48'],
    tuft: '#D7DDD0',
    drip: '#56645E',
  },
  violet: {
    bloom: ['#C9C0DA', '#DCD5E8', '#A99FC2'], // pale lilac-grey, lilac mist, dusk lilac
    leaves: ['#1E1A30', '#28223D', '#332C4C', '#40385E'], // dusky
    mass: '#16132A',
    rim: '#8E84B4',
    cap: ['#9E92BE', '#6E6394', '#383052'],
    tuft: '#CFC5EA',
    drip: '#4E4470',
  },
};

function islandLayer(pal = ISLAND_PALETTES.moss) {
  const r = mulberry32(131);
  let defs = `<defs>${BLOSSOM_SYMBOL}`;
  defs += `<linearGradient id="moss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.cap[0]}"/><stop offset=".35" stop-color="${pal.cap[1]}"/><stop offset="1" stop-color="${pal.cap[2]}"/></linearGradient>`;
  defs += `<linearGradient id="earth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A3140"/><stop offset="1" stop-color="#121A27"/></linearGradient>`;
  defs += `<linearGradient id="bark" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2E2018"/><stop offset=".6" stop-color="#4A3426"/><stop offset="1" stop-color="#6E5038"/></linearGradient>`;
  defs += `<clipPath id="under"><path id="underside-shape" d="${blob([
    [56, 336],
    [80, 360],
    [108, 384],
    [142, 408],
    [176, 430],
    [200, 440],
    [226, 428],
    [262, 404],
    [296, 378],
    [324, 352],
    [338, 334],
    [196, 330],
  ])}"/></clipPath></defs>`;
  let body = defs;

  // roots hanging below the island (drawn first, behind the underside)
  let roots = '';
  for (let i = 0; i < 22; i += 1) {
    const x = range(r, 92, 300);
    const edgeY = 360 + (1 - Math.abs(x - 198) / 110) * 66;
    const len = range(r, 18, 58) * (1 - Math.abs(x - 198) / 220);
    const sway = range(r, -12, 12);
    const pts = [
      [x, edgeY - 6],
      [x + sway * 0.3, edgeY + len * 0.35],
      [x + sway * 0.8, edgeY + len * 0.7],
      [x + sway, edgeY + len],
    ];
    roots += `<path d="${taper(pts, range(r, 2, 3.6), 0.4)}"/>`;
  }
  body += `<g id="island-roots" fill="#3E3024" opacity=".95">${roots}</g>`;
  let rootMoss = '';
  for (let i = 0; i < 16; i += 1) {
    const x = range(r, 110, 290);
    const y = 380 + (1 - Math.abs(x - 198) / 110) * 50 + range(r, 0, 26);
    rootMoss += leaf(x, y, Math.PI / 2 + range(r, -0.4, 0.4), range(r, 5, 10), 1.6);
  }
  body += `<path id="island-root-moss" d="${rootMoss}" fill="${pal.cap[1]}" opacity=".55"/>`;

  // underside strata
  let strata = `<rect x="40" y="320" width="320" height="140" fill="url(#earth)"/>`;
  const bandColors = ['#2B3442', '#222B39', '#1A2230', '#141B27'];
  for (let b = 0; b < 4; b += 1) {
    const y0 = 350 + b * 20;
    const pts = [];
    for (let x = 40; x <= 360; x += 20) pts.push([x, y0 + Math.sin(x / 31 + b) * 4 + range(r, -2, 2)]);
    strata += `<path d="${curve(pts)}L360 470L40 470Z" fill="${bandColors[b]}"/>`;
  }
  let rockLines = '';
  for (let i = 0; i < 20; i += 1) {
    const x = range(r, 80, 320);
    const y = range(r, 346, 420);
    rockLines += `M${P(x, y)}l${n1(range(r, 6, 18))} ${n1(range(r, -2, 3))}`;
  }
  strata += `<path d="${rockLines}" stroke="${C.ivory}" stroke-width=".6" opacity=".12"/>`;
  body += `<g id="island-underside" clip-path="url(#under)">${strata}</g>`;
  body += `<path d="M66 346Q130 400 200 434Q266 400 330 346" fill="none" stroke="${C.ivory}" stroke-width=".8" opacity=".08"/>`;

  // moss cap
  const topPts = [];
  for (let i = 0; i <= 24; i += 1) {
    const a = Math.PI + (i / 24) * Math.PI;
    topPts.push([196 + Math.cos(a) * 144 + range(r, -2, 2), 334 + Math.sin(a) * 16 + range(r, -1.5, 1.5)]);
  }
  const bottomPts = [];
  for (let i = 0; i <= 24; i += 1) {
    const x = 340 - (i / 24) * 288;
    bottomPts.push([x, 338 + Math.sin(i / 3) * 2.2 + 4 * Math.sin((i / 24) * Math.PI)]);
  }
  body += `<g id="island-moss"><path d="${curve(topPts)}${curve(bottomPts, false).slice(0)}Z" fill="url(#moss)"/>`;
  let tufts = '';
  for (let i = 0; i < 70; i += 1) {
    const t = r();
    const a = Math.PI + t * Math.PI;
    const x = 196 + Math.cos(a) * 140 * range(r, 0.6, 1);
    const y = 334 + Math.sin(a) * 14 * range(r, 0.3, 1) + 1;
    tufts += `M${P(x, y)}l${n1(range(r, -2, 2))} ${n1(-range(r, 3, 7))}`;
  }
  body += `<path d="${tufts}" stroke="${pal.tuft}" stroke-width="1" stroke-linecap="round" opacity=".55"/>`;
  let drips = '';
  for (let i = 0; i < 18; i += 1) {
    const x = range(r, 64, 330);
    drips += leaf(x, 338 + range(r, 0, 4), Math.PI / 2 + range(r, -0.3, 0.3), range(r, 5, 14), 2.4);
  }
  body += `<path d="${drips}" fill="${pal.drip}"/></g>`;

  // small ruin arch and stones on the island (left) and a lantern post (right)
  body += `<g id="island-ruin"><path d="${archShape(84, 300, 34, 38, 6)}" fill="#202838" fill-rule="evenodd"/><path d="M84 302q8-6 17-4t17 5" stroke="${C.moss}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M84 318h6M112 318h6M84 328h6M112 328h6" stroke="${C.ivory}" stroke-width=".6" opacity=".18"/><ellipse cx="136" cy="335" rx="6" ry="3" fill="#2A3242"/><ellipse cx="146" cy="337" rx="4" ry="2.2" fill="#323B4C"/></g>`;
  body += `<g id="island-post"><path d="M300 338V300" stroke="#2A1E16" stroke-width="2.4"/><path d="M300 300h10" stroke="#2A1E16" stroke-width="1.6"/><path d="M308 300v5" stroke="#2A1E16" stroke-width=".8"/><path d="M304 305h8l-1 9h-6Z" fill="#7A5C34"/><path d="M303 305h10" stroke="#2A1E16" stroke-width="1.4"/></g>`;

  // tree: trunk and branches as tapered shapes, cradling the central medallion at (195, 165)
  const trunk = taper(
    [
      [196, 342],
      [192, 318],
      [198, 292],
      [193, 266],
      [196, 242],
    ],
    20,
    9,
  );
  const branches = [
    [[[196, 246], [168, 236], [142, 230], [118, 222]], 8, 2],
    [[[194, 254], [160, 226], [128, 204], [102, 186]], 6, 1.6],
    [[[196, 246], [226, 238], [252, 230], [276, 220]], 8, 2],
    [[[198, 254], [234, 226], [266, 204], [292, 184]], 6, 1.6],
    [[[192, 240], [172, 206], [162, 166], [160, 128]], 5, 1.4],
    [[[198, 240], [220, 206], [230, 166], [232, 126]], 5, 1.4],
    [[[194, 262], [168, 262], [150, 258]], 4, 1.2],
    [[[198, 262], [224, 264], [242, 258]], 4, 1.2],
  ];
  let wood = `<path d="${trunk}"/>`;
  for (const [pts, w0, w1] of branches) wood += `<path d="${taper(pts, w0, w1)}"/>`;
  body += `<g id="tree-wood" fill="url(#bark)">${wood}</g>`;
  body += `<path d="M200 338Q196 300 201 262" stroke="#8A6A4C" stroke-width="1.2" fill="none" opacity=".6"/>`;

  // canopy clusters around the medallion (dark leaves) with blossom accents lit from above
  const clusters = [
    [124, 218, 32],
    [270, 214, 32],
    [98, 182, 24],
    [294, 178, 24],
    [154, 250, 24],
    [238, 250, 24],
    [160, 124, 17],
    [232, 122, 17],
    [196, 270, 18],
    [118, 146, 15],
    [276, 144, 15],
    [142, 186, 16],
    [250, 184, 16],
  ];
  const leafColors = pal.leaves;
  const leafSpecs = [];
  const blossoms = [];
  let masses = '';
  let rims = '';
  for (const [cx, cy, rad] of clusters) {
    // a cut-paper mass behind each cluster, with a top-lit rim
    const mass = [];
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const rr = rad * range(r, 0.78, 1.02);
      mass.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.78]);
    }
    masses += blob(mass);
    rims += `M${P(cx - rad * 0.8, cy - rad * 0.35)}Q${P(cx, cy - rad * 1.05)} ${P(cx + rad * 0.8, cy - rad * 0.35)}`;
    const count = Math.round(rad * 5);
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d * 0.8;
      const depth = (y - (cy - rad)) / (2 * rad); // lower = darker
      const ci = Math.max(0, Math.min(3, Math.floor((1 - depth) * 4 + range(r, -0.6, 0.6))));
      const angle = a + range(r, -0.6, 0.6);
      const len = range(r, 7, 12);
      const width = range(r, 2.4, 3.6);
      // R4: three leaves in five, each 20% larger, keep the canopy's coverage at three fifths of the bytes (every random
      // draw is still made, so the rest of the island is unchanged)
      if (i % 5 === 0 || i % 5 === 2 || i % 5 === 4) leafSpecs.push({ x, y, angle, len: len * 1.2, width: width * 1.2, level: ci });
    }
    const bc = Math.round(rad * 1.05);
    for (let i = 0; i < bc; i += 1) {
      const a = -Math.PI / 2 + range(r, -1.6, 1.6);
      const d = range(r, 0.3, 1) * rad;
      blossoms.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, range(r, 0.55, 1.05), r() * 72, r()]);
    }
  }
  body += `<path id="tree-masses" d="${masses}" fill="${pal.mass}"/>`;
  body += `<path id="tree-rims" d="${rims}" fill="none" stroke="${pal.rim}" stroke-width="1" opacity=".45"/>`;
  // leaves completely covered by lighter leaves painted over them never show, so they are left out
  const visibleLeaves = keepVisibleLeaves(leafSpecs);
  const leafPaths = leafColors.map((_, i) =>
    spatialOrder(visibleLeaves.filter((l) => l.level === i))
      .map((l) => leaf(l.x, l.y, l.angle, l.len, l.width))
      .join(''),
  );
  body += `<g id="tree-leaves">${leafPaths.map((d, i) => `<path d="${d}" fill="${leafColors[i]}"/>`).join('')}</g>`;
  body += `<g id="tree-blossoms">${blossoms
    .map(([x, y, s, rot, t]) => blossom(x, y, s, rot, t < 0.55 ? pal.bloom[0] : t < 0.85 ? pal.bloom[1] : pal.bloom[2], t < 0.85 ? 0.92 : 0.8))
    .join('')}</g>`;

  // hanging lanterns (unlit; the app draws their glow when sound plays)
  const lantern = (x, y, cordTop) =>
    `<path d="M${x} ${cordTop}V${y - 7}" stroke="#2A1E16" stroke-width=".8"/><path d="M${x - 5} ${y - 7}h10l-2 -3h-6Z" fill="#2A1E16"/><path d="M${x - 5} ${y - 6}q-2 7 0 13h10q2 -6 0 -13Z" fill="#8C6A3A"/><path d="M${x - 2} ${y - 5}v11M${x + 2} ${y - 5}v11" stroke="#5A4026" stroke-width=".7"/><path d="M${x - 4} ${y + 7}h8l-1.5 2.5h-5Z" fill="#2A1E16"/>`;
  body += `<g id="lanterns">${lantern(122, 254, 226)}${lantern(268, 250, 222)}</g>`;
  // fallen petals on the moss
  let petals = '';
  for (let i = 0; i < 14; i += 1) petals += blossom(range(r, 90, 310), range(r, 326, 340), range(r, 0.35, 0.55), r() * 90, pal.bloom[1], 0.7);
  body += `<g id="island-petals">${petals}</g>`;
  const motes = [];
  for (let i = 0; i < 16; i += 1) motes.push([range(r, 60, 330), range(r, 120, 320), range(r, 0.7, 1.4)]);
  body += `<path id="island-motes" d="${starPath(motes)}" fill="${C.amber}" opacity=".55"/>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ foreground fronds (420×520)

const FW = 420;
const FH = 520;

function frond(r, base, angle, length, curl, leaflets) {
  const a = angle;
  const end = [base[0] + Math.cos(a) * length, base[1] + Math.sin(a) * length];
  const ctrl = [base[0] + Math.cos(a - curl) * length * 0.6, base[1] + Math.sin(a - curl) * length * 0.6];
  const pts = quadPoints(base, ctrl, end, leaflets);
  let d = taper(pts, 4, 0.8);
  for (let i = 1; i < pts.length; i += 1) {
    const [x, y] = pts[i];
    const [px, py] = pts[i - 1];
    const dir = Math.atan2(y - py, x - px);
    const t = i / pts.length;
    const len = lerp(42, 8, t) * range(r, 0.85, 1.1);
    const w = lerp(6, 2, t);
    d += leaf(x, y, dir - 1.05, len, w) + leaf(x, y, dir + 1.05, len * 0.92, w);
  }
  return d;
}

function frondsLayer(seed, mirror) {
  const r = mulberry32(seed);
  const base = (x) => (mirror ? [FW - x, FH + 6] : [x, FH + 6]);
  const sgn = mirror ? -1 : 1;
  const ang = (deg) => (mirror ? Math.PI - (deg * Math.PI) / 180 : (deg * Math.PI) / 180);
  let back = '';
  let front = '';
  let rim = '';
  const specs = [
    [10, -78, 360, -0.25, 22],
    [40, -60, 330, -0.3, 20],
    [0, -40, 300, -0.35, 18],
    [70, -82, 250, -0.2, 16],
    [20, -22, 260, -0.4, 16],
    [90, -50, 200, -0.3, 14],
  ];
  specs.forEach(([x, deg, len, curl, n], i) => {
    const d = frond(r, base(x), ang(deg), len * range(r, 0.9, 1.05), curl * sgn, n);
    if (i % 2 === 0) back += d;
    else front += d;
    if (i < 3) rim += d;
  });
  // broad leaves at the base
  let broad = '';
  for (let i = 0; i < 4; i += 1) {
    const b = base(range(r, 0, 120));
    broad += leaf(b[0], b[1], ang(range(r, -70, -20)), range(r, 120, 170), range(r, 24, 34));
  }
  // small bell flowers on thin stems
  let stems = '';
  let bells = '';
  for (let i = 0; i < 5; i += 1) {
    const b = base(range(r, 30, 160));
    const h = range(r, 120, 230);
    const tipX = b[0] + sgn * range(r, 20, 70);
    const tipY = b[1] - h;
    stems += `M${P(...b)}Q${P(b[0] + sgn * 6, b[1] - h * 0.6)} ${P(tipX, tipY)}`;
    bells += `M${P(tipX - 4, tipY)}q4 -7 8 0q-1 5 -4 6q-3 -1 -4 -6Z`;
  }
  let body = '';
  body += `<path id="fronds-back" d="${back}" fill="#11302F"/>`;
  body += `<path id="fronds-broad" d="${broad}" fill="#0A1C20"/>`;
  body += `<path id="fronds-front" d="${front}" fill="#173D3B"/>`;
  body += `<path id="fronds-rim" d="${rim}" fill="none" stroke="${C.moss}" stroke-width=".7" opacity=".55"/>`;
  body += `<g id="fronds-flowers"><path d="${stems}" stroke="#163634" stroke-width="1.2" fill="none"/><path d="${bells}" fill="${C.ivory}" opacity=".55"/></g>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ fretboard wood (200×600)

function woodLayer() {
  const r = mulberry32(171);
  let body = `<rect width="200" height="600" fill="#3B2416"/>`;
  const colors = [
    ['#24150C', 0.55],
    ['#5E3A22', 0.45],
    ['#7A4D2C', 0.25],
    ['#2E1B10', 0.4],
  ];
  const groups = colors.map(() => []);
  for (let i = 0; i < 80; i += 1) {
    const x0 = range(r, -10, 210);
    const noise = fbm(r, 3, 3);
    const amp = range(r, 2, 7);
    const pts = [];
    for (let y = -10; y <= 610; y += 40) pts.push([x0 + noise(y / 620) * amp * 3, y]);
    groups[Math.floor(r() * colors.length)].push(`<path d="${curve(pts)}" stroke-width="${n1(range(r, 0.4, 2.2))}"/>`);
  }
  body += groups.map((g, i) => `<g fill="none" stroke="${colors[i][0]}" opacity="${colors[i][1]}">${g.join('')}</g>`).join('');
  const pores = [];
  for (let i = 0; i < 260; i += 1) pores.push([range(r, 0, 200), range(r, 0, 600), range(r, 0.3, 0.8)]);
  body += `<path d="${starPath(pores)}" fill="#1C0F08" opacity=".5"/>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ paper grain (256×256)

const GRAIN = `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" seed="7" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 .96 0 0 0 0 .91 0 0 0 0 .84 0 0 0 1.4 -.55"/></filter><rect width="256" height="256" filter="url(#grain)"/>`;

// ------------------------------------------------------------------------------------------------ lantern kit (40×80)

const LANTERN_KIT = `<g id="lantern"><path d="M20 0V18" stroke="#2A1E16" stroke-width="1.2"/><path d="M11 18h18l-3 -5h-12Z" fill="#2A1E16"/><path d="M11 20q-4 14 0 28h18q4 -14 0 -28Z" fill="#8C6A3A"/><path d="M16 21v26M24 21v26" stroke="#5A4026" stroke-width="1"/><path d="M12 48h16l-2.5 5h-11Z" fill="#2A1E16"/><path d="M20 53v8" stroke="#2A1E16" stroke-width="1"/><circle cx="20" cy="63" r="2" fill="#2A1E16"/></g><g id="lantern-glow" opacity="0"><circle cx="20" cy="34" r="18" fill="${C.amber}" opacity=".25"/><path d="M13 22q-3 12 0 24h14q3 -12 0 -24Z" fill="${C.amber}"/></g>`;

// ------------------------------------------------------------------------------------------------ icon set (24×24 symbols, etched gold)

const ICONS = {
  settings:
    '<circle cx="12" cy="12" r="7.2"/><circle cx="12" cy="12" r="2.6"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3M4.8 4.8l2.1 2.1M17.1 17.1l2.1 2.1M4.8 19.2l2.1-2.1M17.1 6.9l2.1-2.1"/><path d="M12 6.2l1 3.3M12 17.8l-1-3.3" stroke-width=".8"/>',
  map: '<path d="M3 5.5l5.5-2 7 2.5 5.5-2v15l-5.5 2-7-2.5-5.5 2Z"/><path d="M8.5 3.5v15M15.5 6v15"/><path d="M5.2 14.5c1.4-1.8 2.6-2.2 4-1.4s2.6.6 3.6-1 2.4-2.3 4.4-1.6" stroke-dasharray="1.2 1.6"/><path d="M17.6 9.6l.5-1.3.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5Z" fill="currentColor" stroke="none"/>',
  back: '<path d="M10 6L4 12l6 6"/><path d="M4.5 12h9.5c3.6 0 6 2.2 6 5.6"/><path d="M6.6 9.4l-.9-.9M6.6 14.6l-.9.9" stroke-width=".8"/>',
  play: '<path d="M7 4.5v15l12-7.5Z"/><path d="M9.4 8.6v6.8l5.4-3.4" stroke-width=".8"/>',
  stop: '<rect x="5.5" y="5.5" width="13" height="13" rx="1.5"/><rect x="8.5" y="8.5" width="7" height="7" rx=".6" stroke-width=".8"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  phrase:
    '<circle cx="5" cy="15" r="2.4"/><circle cx="12" cy="9" r="2.4"/><circle cx="19" cy="14" r="2.4"/><path d="M7 13.6l3-3M14.3 10l2.6 2.6"/><path d="M3 20c3-1.6 6-1.6 9 0s6 1.6 9 0" stroke-width=".8"/>',
  legend:
    '<path d="M5 4.5h11.5a2.5 2.5 0 0 1 0 5H8"/><path d="M5 4.5v13a2 2 0 0 0 2 2h11"/><path d="M8 13h8M8 16h5" stroke-width="2.4" stroke-linecap="butt"/><path d="M8 13h8" stroke-dasharray="2 1.5" stroke="var(--icon-bg, #0b1424)" stroke-width="1"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/><path d="M4.6 7.4l2.8-2.8M16.6 19.4l2.8-2.8M16.6 4.6l2.8 2.8M4.6 16.6l2.8 2.8" stroke-width=".8"/>',
  notes:
    '<path d="M9 17.5V5.5l9-2v12"/><ellipse cx="6.8" cy="17.8" rx="2.4" ry="1.8"/><ellipse cx="15.8" cy="15.8" rx="2.4" ry="1.8"/><path d="M9 9l9-2" stroke-width=".8"/>',
  practice:
    '<path d="M4 4.5h16M4 9.5h16M4 14.5h16M4 19.5h16" stroke-width=".8"/><path d="M8 3v18M12 3v18M16 3v18" stroke-width=".8"/><circle cx="10" cy="12" r="2.6" fill="currentColor"/><circle cx="14" cy="17" r="2.6"/>',
  add: '<path d="M12 7v10M7 12h10"/><path d="M12 2.8c1.4 1.6 1.4 3.2 0 4.2-1.4-1-1.4-2.6 0-4.2ZM21.2 12c-1.6 1.4-3.2 1.4-4.2 0 1-1.4 2.6-1.4 4.2 0ZM12 21.2c-1.4-1.6-1.4-3.2 0-4.2 1.4 1 1.4 2.6 0 4.2ZM2.8 12c1.6-1.4 3.2-1.4 4.2 0-1 1.4-2.6 1.4-4.2 0Z" stroke-width=".9"/>',
  'sound-off': '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  'sound-on': '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z"/><path d="M15.5 9a4.4 4.4 0 0 1 0 6M18 6.6a8 8 0 0 1 0 10.8"/>',
  // (L2) listening: a guitar sound hole with the sound arriving as arcs; off = the same with a slash; tuner = a fork
  listen:
    '<circle cx="9" cy="12" r="4.6"/><circle cx="9" cy="12" r="1.8" stroke-width=".8"/><path d="M15.2 8.4a5.6 5.6 0 0 1 0 7.2M18.2 6a9 9 0 0 1 0 12"/>',
  'listen-off':
    '<circle cx="9" cy="12" r="4.6"/><circle cx="9" cy="12" r="1.8" stroke-width=".8"/><path d="M15.2 8.4a5.6 5.6 0 0 1 0 7.2" stroke-dasharray="1.4 1.8"/><path d="M3.5 3.5l17 17"/>',
  tuner:
    '<path d="M9 3v8.5a3 3 0 0 0 6 0V3"/><path d="M12 14.5V21"/><path d="M10 21h4"/><path d="M5 7.5c-1 1.4-1 3.6 0 5M19 7.5c1 1.4 1 3.6 0 5" stroke-width=".9"/>',
  bloom:
    '<path d="M12 12c-2.6-2-2.6-5.4 0-7.6 2.6 2.2 2.6 5.6 0 7.6Zm0 0c2-2.6 5.4-2.6 7.6 0-2.2 2.6-5.6 2.6-7.6 0Zm0 0c2.6 2 2.6 5.4 0 7.6-2.6-2.2-2.6-5.6 0-7.6Zm0 0c-2 2.6-5.4 2.6-7.6 0 2.2-2.6 5.6-2.6 7.6 0Z"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
};

function iconSprite() {
  return Object.entries(ICONS)
    .map(
      ([id, d]) =>
        `<symbol id="${id}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</symbol>`,
    )
    .join('');
}

// ------------------------------------------------------------------------------------------------ write

const FAR_VARIANTS = ['peaks', 'arches', 'terraces', 'mesas', 'domes', 'spires'];

function write(rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  return content.length;
}

const sizes = {};
const runtime = (name, w, h, body, extra, opt = {}) => {
  // runtime copies are size-optimized (svg-optimize.mjs); the editable masters in art/ keep readable path data
  sizes[`public/art/${name}`] = write(`public/art/${name}`, optimizeSvg(svg(w, h, body, extra), opt));
};
// the Explore island's blossoms are small (7-12 units), so their shared variants can snap more coarsely
const ISLAND_OPT = { rotStep: 18, scaleStep: 1.08 };

runtime('sky.svg', BW, BH, skyLayer());
for (const v of FAR_VARIANTS) runtime(`far-${v}.svg`, BW, BH, farLayer(v));
// (R4) no separate mid.svg / island.svg: the scenes load the per-region files (mid-<region>.svg, island-<region>.svg)
for (const [id, pal] of Object.entries(MID_PALETTES)) runtime(`mid-${id}.svg`, BW, BH, midLayer(pal));
for (const [id, pal] of Object.entries(ISLAND_PALETTES)) runtime(`island-${id}.svg`, SW, SH, islandLayer(pal), ' overflow="visible"', ISLAND_OPT);
runtime('fronds-left.svg', FW, FH, frondsLayer(201, false));
runtime('fronds-right.svg', FW, FH, frondsLayer(207, true));
runtime('fretboard-wood.svg', 200, 600, woodLayer(), ' preserveAspectRatio="none"');
runtime('grain.svg', 256, 256, GRAIN);
runtime('lantern.svg', 40, 80, LANTERN_KIT);
runtime('icons.svg', 24, 24, iconSprite());

// editable kit pieces (same drawings, one per file, with a readable label)
const NS = ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"';
const kit = (name, w, h, label, body) => write(`art/kit/${name}`, svg(w, h, layer(name.replace('.svg', ''), label, body), NS));
kit('lantern.svg', 40, 80, 'Lantern (unlit + glow state)', LANTERN_KIT);
kit('fretboard-wood.svg', 200, 600, 'Fretboard wood (rosewood grain)', woodLayer());
kit('paper-grain.svg', 256, 256, 'Paper grain (tileable)', GRAIN);
kit('fronds-left.svg', FW, FH, 'Foreground fronds (left)', frondsLayer(201, false));
kit('fronds-right.svg', FW, FH, 'Foreground fronds (right)', frondsLayer(207, true));
kit(
  'icons.svg',
  24 * 8,
  24 * 2,
  'Etched gold glyphs',
  `<defs>${iconSprite()}</defs>${Object.keys(ICONS)
    .map((id, i) => `<use href="#${id}" x="${(i % 8) * 24}" y="${Math.floor(i / 8) * 24}" width="24" height="24" color="${C.amber}"/>`)
    .join('')}`,
);
for (const v of FAR_VARIANTS) kit(`far-${v}.svg`, BW, BH, `Distant silhouettes: ${v}`, farLayer(v));
// per-region Explore islands (runtime public/art/island-<region>.svg): same drawing, palette from ISLAND_PALETTES
for (const [id, pal] of Object.entries(ISLAND_PALETTES)) kit(`island-${id}.svg`, SW, SH, `Explore island and tree: ${id} region palette`, islandLayer(pal));
// per-region midground (runtime public/art/mid-<region>.svg): same composition, landmark and tint from MID_PALETTES
for (const [id, pal] of Object.entries(MID_PALETTES)) kit(`mid-${id}.svg`, BW, BH, `Midground: ${id} region (${pal.landmark})`, midLayer(pal));

// master composition: every layer in one artboard, positioned as on a 390×844 phone (guide layer hidden)
const PHONE_X = 605;
const PHONE_SCALE = 1000 / 844;
const stage = `translate(${PHONE_X} ${n1(65 * PHONE_SCALE)}) scale(${n1(PHONE_SCALE * 1000) / 1000})`;
const master = svg(
  BW,
  BH,
  [
    `<defs><linearGradient id="sky-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08121F"/><stop offset=".55" stop-color="#123238"/><stop offset="1" stop-color="#2A5A52"/></linearGradient></defs>`,
    layer('sky-gradient-layer', 'Sky gradient (region colour, CSS at runtime)', `<rect width="${BW}" height="${BH}" fill="url(#sky-gradient)"/>`),
    layer('sky', 'Sky: stars, dust, astronomical linework', skyLayer()),
    layer('distant', 'Distant silhouettes (region variant: peaks)', farLayer('peaks')),
    layer('midground', 'Midground architecture: cliff, waterfall, arches, bridge, islets', midLayer()),
    layer('island', 'Island and flowering tree (stage coordinates)', islandLayer(), ` transform="${stage}"`),
    layer(
      'foreground',
      'Foreground fronds (framing the instrument)',
      `<g transform="translate(${PHONE_X} ${n1(BH - FH * 0.45 * PHONE_SCALE)}) scale(${n1(0.45 * PHONE_SCALE * 100) / 100})">${frondsLayer(201, false)}</g><g transform="translate(${n1(PHONE_X + 390 * PHONE_SCALE - FW * 0.45 * PHONE_SCALE)} ${n1(BH - FH * 0.45 * PHONE_SCALE)}) scale(${n1(0.45 * PHONE_SCALE * 100) / 100})">${frondsLayer(207, true)}</g>`,
    ),
    layer(
      'guide-phone',
      'Guide: 390×844 phone crop and zones (hidden)',
      `<rect x="${PHONE_X}" y="0" width="${n1(390 * PHONE_SCALE)}" height="${BH}" fill="none" stroke="#f0f" stroke-width="2"/><path d="M${PHONE_X} ${n1(65 * PHONE_SCALE)}h${n1(390 * PHONE_SCALE)}M${PHONE_X} ${n1(470 * PHONE_SCALE)}h${n1(390 * PHONE_SCALE)}M${PHONE_X} ${n1(760 * PHONE_SCALE)}h${n1(390 * PHONE_SCALE)}" stroke="#f0f" stroke-dasharray="6 6"/>`,
      ' style="display:none"',
    ),
  ].join(''),
  `${NS} xmlns:xlink="http://www.w3.org/1999/xlink"`,
);
sizes['art/explore-scene.svg'] = write('art/explore-scene.svg', master);

for (const [k, v] of Object.entries(sizes)) console.log(`${k.padEnd(32)} ${(v / 1024).toFixed(1)} KiB`);
