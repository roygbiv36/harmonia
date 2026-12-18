// Shared drawing helpers for the songbook art generator (songbook.mjs; once also the R3 Phrase and Library scenes).
// Deterministic (seeded) and dependency-free, like generate-art.mjs: re-running produces byte-identical files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { optimizeSvg } from './svg-optimize.mjs';

export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const n1 = (v) => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};
export const n2 = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
export const P = (x, y) => `${n1(x)} ${n1(y)}`;
export const lerp = (a, b, t) => a + (b - a) * t;
export const range = (r, a, b) => a + (b - a) * r();
export const rad = (deg) => (deg * Math.PI) / 180;

/** Point at angle (degrees, 0 = right, clockwise with y down) and radius around (cx, cy). */
export const polar = (cx, cy, r, deg) => [cx + Math.cos(rad(deg)) * r, cy + Math.sin(rad(deg)) * r];

/** Circle as a path (so many circles can share one <path>). */
export const circlePath = (cx, cy, r) =>
  `M${P(cx - r, cy)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0`;

/** Annulus (ring) as one even-odd path. */
export const ringPath = (cx, cy, r0, r1) => `${circlePath(cx, cy, r1)}${circlePath(cx, cy, r0)}`;

/** Arc from a0 to a1 (degrees) on radius r. */
export function arcPath(cx, cy, r, a0, a1, move = true) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  return `${move ? 'M' : 'L'}${P(x0, y0)}A${n1(r)} ${n1(r)} 0 ${large} ${sweep} ${P(x1, y1)}`;
}

/** Radial ticks between r0 and r1 every `step` degrees (optionally skipping some). */
export function ticks(cx, cy, r0, r1, step, from = 0, to = 360, skip = () => false) {
  let d = '';
  for (let a = from; a < to - 1e-6; a += step) {
    if (skip(a)) continue;
    d += `M${P(...polar(cx, cy, r0, a))}L${P(...polar(cx, cy, r1, a))}`;
  }
  return d;
}

/** Catmull-Rom spline through points as a cubic Bézier path (open). */
export function curve(points, move = true) {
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

/** A four-pointed sparkle star. */
export function sparkle(x, y, s) {
  return `M${P(x, y - s)}Q${P(x + s * 0.12, y - s * 0.12)} ${P(x + s, y)}Q${P(x + s * 0.12, y + s * 0.12)} ${P(x, y + s)}Q${P(x - s * 0.12, y + s * 0.12)} ${P(x - s, y)}Q${P(x - s * 0.12, y - s * 0.12)} ${P(x, y - s)}Z`;
}

/** A flame-shaped star pointer (astrolabe rete) from base (x, y) pointing along angle. */
export function flame(x, y, angle, len, w) {
  const tip = [x + Math.cos(rad(angle)) * len, y + Math.sin(rad(angle)) * len];
  const nx = -Math.sin(rad(angle)) * w;
  const ny = Math.cos(rad(angle)) * w;
  const m = [x + Math.cos(rad(angle)) * len * 0.35, y + Math.sin(rad(angle)) * len * 0.35];
  return `M${P(x + nx * 0.4, y + ny * 0.4)}Q${P(m[0] + nx, m[1] + ny)} ${P(...tip)}Q${P(m[0] - nx, m[1] - ny)} ${P(x - nx * 0.4, y - ny * 0.4)}Z`;
}

/**
 * Small original celestial sigils (not any real zodiac or alphabet), engraved around scales: each is a path drawn
 * within a 10×10 box centred on (0, 0).
 */
export const SIGILS = [
  'M-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0', // ringed point
  'M3 -4a4.5 4.5 0 1 0 0 8a3.4 3.4 0 1 1 0 -8Z', // crescent
  'M0 -4.5L4 3.5H-4Z M0 -1.2L1.6 2H-1.6Z', // nested triangle
  'M-4 -4L4 4M4 -4L-4 4M0 -5V5', // asterisk
  'M-4.5 0H4.5M0 -4.5V4.5M-3 -3a4.2 4.2 0 0 1 6 0', // crossed arc
  'M-4 3Q0 -6 4 3M-2.5 0.5h5', // arch
  'M0 -4.5L4.5 0L0 4.5L-4.5 0Z M0 -1.6L1.6 0L0 1.6L-1.6 0Z', // lozenge
  'M-4 -2Q0 -6 4 -2M-4 2Q0 -2 4 2M-4 6Q0 2 4 6', // waves
];

export const svg = (w, h, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${extra}>${body}</svg>\n`;

export const layer = (id, label, body, extra = '') =>
  `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${label}"${extra}>${body}</g>`;

export const INKSCAPE_NS = ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"';

/** Palette (docs/ART-BIBLE.md) plus the brass, wood and enamel shades of the instruments. */
export const C = {
  night: '#0B1424',
  nightDeep: '#070D18',
  indigo: '#1B2E4B',
  enamel: '#14233D',
  teal: '#2D6C6B',
  moss: '#5B8F72',
  amber: '#E6B86B',
  amberBright: '#F1CD8E',
  // rose / pink is reserved for feedback in the UI: the art never uses it decoratively
  apricot: '#E3A27A',
  ivory: '#F4E9D6',
  ivoryDim: '#C8BCA6',
  copper: '#B9774A',
  brass: '#C9A15A',
  brassLight: '#F3D595',
  brassDeep: '#8A6A3A',
  brassShadow: '#4A3520',
  stone: '#24324A',
  stoneDeep: '#141F33',
};

/** Writes a file under `root`, creating directories; returns its size. */
export function writeAt(root, rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  // runtime copies are size-optimized (svg-optimize.mjs) on a 0.01 grid, exact for the n2()-rounded engraving; the
  // editable masters in art/ keep readable path data
  const out = rel.startsWith('public/') ? optimizeSvg(content, { grid: 0.01, smooth: 0.015 }) : content;
  writeFileSync(path, out);
  return out.length;
}
