// Shared helpers for the G2 island sprites (scripts/art/island-garden.mjs, island-hearths.mjs, island-observatory.mjs).
//
// The drawing helpers (skyIsland, fern, bloomTree, blossomsGrouped, contact, ...) are adapted from
// scripts/art/game-art.mjs, which cannot be imported because it writes its files at import time. Same art language as
// the G1 game kit: palette `C` from journey-lib.mjs, cut-paper layers, top-lit rims, etched linework, blossoms, all from
// seeded randomness so re-running produces byte-identical files.
//
// Runtime constraint (same as public/art/game-kit.svg): Safari/WebKit does not resolve gradients, clip paths, masks or
// CSS classes inside a <symbol> referenced from an external file. Everything here is flat fills + opacity; buildSprite()
// writes the optimizer's <use> classes back as attributes and refuses to write a sheet that contains any of them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, NS, P, blob, blossom, blossomSymbol, curve, fbm, leaf, lerp, n1, poly, quadPoints, range, starPath, taper } from './journey-lib.mjs';
import { keepVisibleLeaves, spatialOrder } from './occlusion.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

export { C, P, blob, curve, leaf, lerp, n1, poly, quadPoints, range, starPath, taper };
export { archShape, archStones, mulberry32, sparkle } from './journey-lib.mjs';

export const BARK = '#45311F';
export const BARK_LIT = '#6E5038';

// ------------------------------------------------------------------------------------------------ the shared blossom

let SYM = 'b5';
/** Sets the id of the shared blossom motif used by blossoms drawn from here on (one per sprite file). */
export function useBlossom(id) {
  SYM = id;
}
export const bloom = (x, y, s, rot, color, opacity = 1) => blossom(x, y, s, rot, color, opacity, SYM);

// ------------------------------------------------------------------------------------------------ small helpers

export const rad = (d) => (d * Math.PI) / 180;
/** Rotates point p by `deg` (clockwise on screen, like SVG rotate) about o. */
export function rot([x, y], deg, [ox, oy] = [0, 0]) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  const dx = x - ox;
  const dy = y - oy;
  return [ox + dx * c - dy * s, oy + dx * s + dy * c];
}
export const op = (v) => ` opacity="${n1(v).replace(/^0\./, '.')}"`;
export const pathEl = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
export const strokeEl = (d, stroke, w, extra = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}"${extra}/>`;
export const ell = (cx, cy, rx, ry, fill, extra = '') =>
  `<ellipse cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="${fill}"${extra}/>`;
export const circ = (cx, cy, r, fill, extra = '') => `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${fill}"${extra}/>`;
export const g = (body, attrs = '') => `<g${attrs}>${body}</g>`;
export const tr = (x, y, deg = 0) => ` transform="translate(${P(x, y)})${deg ? `rotate(${n1(deg)})` : ''}"`;
export const ROUND = ' stroke-linecap="round"';
/** Mixes two #RRGGBB colours (t = 0 gives a, 1 gives b): flat pre-shaded fills instead of stacked opacity layers. */
export function mix(a, b, t) {
  const ch = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(lerp(ch(a, i), ch(b, i), t)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
/** A soft contact shadow on a surface. */
export const contact = (x, y, rx, ry, o = 0.35) => ell(x, y, rx, ry, C.nightDeep, op(o));

/** An ellipse as a closed smooth path with a little hand-cut irregularity. */
export function wobblyEllipse(r, cx, cy, rx, ry, n = 28, j = 0.012) {
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + range(r, -j, j);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return blob(pts);
}

/** Blossoms [x, y, s, rot, color, opacity] sorted by colour so the optimizer can group them (they rarely overlap). */
export const blossomsGrouped = (list) =>
  [...list]
    .sort((a, b) => (a[4] === b[4] ? a[5] - b[5] || a[1] - b[1] : a[4] < b[4] ? -1 : 1))
    .map((b) => bloom(b[0], b[1], b[2], b[3], b[4], b[5]))
    .join('');

/** Grass tufts: `n` short strokes scattered in an ellipse. */
export function tufts(r, cx, cy, rx, ry, n, color, w = 0.8, o = 0.55, h = [2, 5]) {
  let d = '';
  for (let i = 0; i < n; i += 1) {
    const a = r() * Math.PI * 2;
    const k = Math.sqrt(r());
    d += `M${P(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k)}l${n1(range(r, -1.4, 1.4))} ${n1(-range(r, h[0], h[1]))}`;
  }
  return strokeEl(d, color, w, `${ROUND}${op(o)}`);
}

/** A few rounded pebbles with lit tops. */
export function pebbles(r, x, y, count, spread = 16, fill = '#2A3242', size = [3, 6]) {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const sx = x + range(r, -spread, spread);
    const sy = y + range(r, -1.2, 1.2);
    const rx = range(r, size[0], size[1]);
    out += ell(sx, sy, rx, rx * 0.55, fill) + strokeEl(`M${P(sx - rx * 0.6, sy - rx * 0.25)}q${n1(rx * 0.6)} ${n1(-rx * 0.35)} ${n1(rx * 1.2)} 0`, C.ivory, 0.5, op(0.2));
  }
  return out;
}

/** A boulder: a faceted cut-paper rock with a lit left plane, a shadowed right plane and a moss cap. */
export function boulder(r, x, y, w, h, o = {}) {
  const fill = o.fill ?? '#2E3850';
  const lit = o.lit ?? '#3B4762';
  const shade = o.shade ?? '#222A3C';
  const pts = [
    [x - w / 2, y],
    [x - w * 0.48, y - h * range(r, 0.45, 0.6)],
    [x - w * 0.3, y - h * range(r, 0.88, 1)],
    [x + w * 0.05, y - h],
    [x + w * 0.32, y - h * range(r, 0.8, 0.95)],
    [x + w * 0.5, y - h * range(r, 0.35, 0.5)],
    [x + w / 2, y],
  ];
  let out = contact(x, y + 0.5, w * 0.62, Math.max(1.6, h * 0.12), 0.35);
  out += pathEl(poly(pts), fill);
  out += pathEl(poly([pts[0], pts[1], pts[2], pts[3], [x - w * 0.05, y - h * 0.5], [x - w * 0.2, y]]), lit, op(0.9));
  out += pathEl(poly([pts[4], pts[5], pts[6], [x + w * 0.2, y], [x + w * 0.22, y - h * 0.55]]), shade, op(0.9));
  out += strokeEl(`M${P(...pts[1])}L${P(...pts[2])}L${P(...pts[3])}L${P(...pts[4])}`, C.ivory, 0.6, op(0.25));
  if (o.moss) out += strokeEl(`M${P(pts[2][0] + 1, pts[2][1] + 1.6)}L${P(pts[3][0], pts[3][1] + 1.4)}`, o.moss, Math.max(1.6, h * 0.16), `${ROUND}${op(0.75)}`);
  return out;
}

// ------------------------------------------------------------------------------------------------ sky island (3/4 view)

/**
 * A floating island seen slightly from above (from game-art.mjs): an elliptical moss top you can stand on (centre cx,
 * cy; radii rx, ry), the moss layer's front lip, a faceted rock underside tapering to a point `depth` below the front
 * edge, strata and hanging roots. No gradients or clip paths: strata are clipped by construction.
 * Returns { back, top, front, frontY, bottom } so props can be layered between the surface and the front tufts.
 */
export function skyIsland(r, o) {
  const { cx, cy, rx, ry, depth } = o;
  // cap: [top light, top mid, top base, lip, drips]
  const cap = o.cap ?? ['#6E9E80', '#528469', '#45745C', '#36604B', '#284A3B'];
  const earth = o.earth ?? ['#2B3442', '#232C3A', '#1B2331', '#151C28'];
  const tuft = o.tuft ?? '#A9D3B2';
  const rootFill = o.rootFill ?? '#3A2E26';
  const lipH = o.lip ?? Math.max(4, ry * 0.32);
  const tipT = o.tipT ?? 0.5;
  const power = o.power ?? 1.45;
  const blooms = o.blooms ?? [C.ivory, C.sage, C.apricot];
  const lite = o.lite ?? false;
  const N = o.samples ?? Math.max(14, Math.min(40, Math.round(rx / 8)));
  const frontY = (x) => {
    const u = Math.max(-1, Math.min(1, (x - cx) / rx));
    return cy + ry * Math.sqrt(1 - u * u);
  };
  const xs = Array.from({ length: N + 1 }, (_, i) => cx - rx + (2 * rx * i) / N);
  const lipAt = (x) => {
    const u = Math.abs((x - cx) / rx);
    return lipH * (1 - u ** 4 * 0.75);
  };
  const noise = fbm(r, 3, 4);
  const bottom = xs.map((x, i) => {
    const t = i / N;
    const k = t < tipT ? 1 - ((tipT - t) / tipT) ** power : 1 - ((t - tipT) / (1 - tipT)) ** power;
    const jag = i % 2 ? range(r, -0.035, 0.035) * depth : 0;
    const top = frontY(x) + lipAt(x);
    return [x, top + Math.max(0, depth * k * (0.8 + noise(t) * 0.32) + jag)];
  });
  const topOf = (x) => frontY(x) + lipAt(x) - 2.4;
  const underTop = xs.map((x) => [x, topOf(x)]);
  const underD = `M${underTop.map((p) => P(...p)).join('L')}L${[...bottom].reverse().map((p) => P(...p)).join('L')}Z`;

  let back = '';
  let roots = '';
  let rootMoss = '';
  const rootCount = o.roots ?? Math.round(rx / 7);
  for (let i = 0; i < rootCount; i += 1) {
    const t = range(r, 0.12, 0.88);
    const idx = Math.round(t * N);
    const [x, by] = bottom[idx];
    const edgeY = lerp(topOf(x), by, range(r, 0.6, 0.95));
    const len = range(r, 0.18, 0.5) * depth * (o.rootLen ?? 1);
    const sway = range(r, -0.12, 0.12) * depth;
    roots += taper(
      [
        [x, edgeY - 4],
        [x + sway * 0.3, edgeY + len * 0.35],
        [x + sway * 0.8, edgeY + len * 0.7],
        [x + sway, edgeY + len],
      ],
      range(r, 1.6, 3.2) * (o.rootW ?? 1),
      0.35,
    );
    if (i % 2 === 0) rootMoss += leaf(x + sway * 0.4, edgeY + len * range(r, 0.3, 0.6), Math.PI / 2 + range(r, -0.4, 0.4), range(r, 3, 7), 1.4);
  }
  back += pathEl(roots, rootFill, op(0.95));
  if (rootMoss) back += pathEl(rootMoss, cap[3], op(0.6));

  let under = pathEl(underD, earth[0]);
  const bands = o.bands ?? 3;
  for (let b = 1; b <= bands; b += 1) {
    const off = (b / (bands + 1.2)) * depth * 0.7 + 2;
    const band = xs.map((x, i) => {
      const y = topOf(x) + off + Math.sin(x / 23 + b * 1.7) * Math.min(4, depth * 0.04) + range(r, -1.2, 1.2);
      return [x, Math.max(topOf(x), Math.min(y, bottom[i][1]))];
    });
    under += pathEl(`M${band.map((p) => P(...p)).join('L')}L${[...bottom].reverse().map((p) => P(...p)).join('L')}Z`, earth[Math.min(3, Math.round((b * 3) / bands))]);
  }
  const sx0 = Math.round(N * 0.6);
  const tipI = Math.round(N * tipT);
  const flank = [...xs.slice(sx0).map((x) => [x, topOf(x) + 1]), ...bottom.slice(Math.min(tipI, sx0)).reverse()];
  under += pathEl(poly(flank), C.nightDeep, op(0.3));
  let facets = '';
  for (let i = 0; i < (lite ? 0 : Math.round(rx / 12) + 1); i += 1) {
    const t = range(r, 0.12, 0.55);
    const x = cx - rx + 2 * rx * t;
    const idx = Math.round(t * N);
    const y0 = topOf(x) + 3;
    const y1 = bottom[idx][1] - 6;
    if (y1 - y0 < 8) continue;
    const y = range(r, y0, y0 + (y1 - y0) * 0.55);
    const w = Math.min(range(r, 6, 20) * Math.min(1, depth / 120), (y1 - y) * 1.2);
    facets += `M${P(x, y)}l${n1(w)} ${n1(-w * 0.12)}l${n1(-w * 0.75)} ${n1(w * 0.55)}Z`;
  }
  if (facets) under += pathEl(facets, C.ivory, op(0.07));
  let cracks = '';
  for (let i = 0; i < (lite ? 0 : Math.round(rx / 12) + 1); i += 1) {
    const t = range(r, 0.15, 0.85);
    const x = cx - rx + 2 * rx * t;
    const idx = Math.round(t * N);
    const y0 = topOf(x) + 4;
    const y1 = bottom[idx][1] - 4;
    if (y1 - y0 < 6) continue;
    cracks += `M${P(x, range(r, y0, lerp(y0, y1, 0.7)))}l${n1(range(r, 4, 14) * Math.min(1, depth / 100))} ${n1(range(r, -2, 3))}`;
  }
  if (cracks) under += strokeEl(cracks, C.ivory, 0.6, op(0.13));
  under += strokeEl(`M${bottom.slice(1, -1).map((p) => P(...p)).join('L')}`, C.ivory, 0.8, op(0.07));
  back += under;

  const LN = Math.min(N, 22);
  const lxs = Array.from({ length: LN + 1 }, (_, i) => cx - rx + (2 * rx * i) / LN);
  const lipTop = lxs.map((x) => [x, frontY(x) - 0.5]);
  const lipBot = [...lxs].reverse().map((x, i) => [x, frontY(x) + lipAt(x) + Math.sin(i * 1.3) * 0.5]);
  back += pathEl(`${curve(lipTop)}${curve(lipBot, false)}Z`, cap[3]);
  const lipBand = [...lxs].reverse().map((x) => [x, frontY(x) + lipAt(x) * 0.4]);
  back += pathEl(`${curve(lipTop)}${curve(lipBand, false)}Z`, cap[2], op(0.85));
  let drips = '';
  for (let i = 0; i < Math.round(rx / 12) + 2; i += 1) {
    const x = range(r, cx - rx * 0.92, cx + rx * 0.92);
    drips += leaf(x, frontY(x) + lipAt(x) - 1, Math.PI / 2 + range(r, -0.3, 0.3), range(r, 3, 9) * Math.min(1.4, ry / 14), 1.8);
  }
  back += pathEl(drips, cap[4]);

  let top = ell(cx, cy, rx, ry, cap[2]);
  top += ell(cx - rx * 0.03, cy - ry * 0.1, rx * 0.94, ry * 0.84, cap[1], op(0.85));
  top += ell(cx - rx * 0.1, cy - ry * 0.26, rx * 0.74, ry * 0.58, cap[0], op(0.3));
  const fall = [];
  for (let i = 0; i <= 16; i += 1) fall.push([cx - rx + (2 * rx * i) / 16, 0]);
  const fallD = `M${P(cx - rx, cy)}${fall.map(([x]) => `L${P(x, frontY(x))}`).join('')}${[...fall].reverse().map(([x]) => `L${P(x, cy + (frontY(x) - cy) * 0.72)}`).join('')}Z`;
  top += pathEl(fallD, cap[3], op(0.35));
  let mottles = '';
  let clumpRims = '';
  const dots = [];
  for (let i = 0; i < (lite ? 0 : Math.round(rx / (o.mottleDiv ?? 13)) + 2); i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.82;
    const mx = cx + Math.cos(a) * rx * d;
    const my = cy + Math.sin(a) * ry * d;
    const mr = range(r, 0.05, 0.12) * rx;
    mottles += wobblyEllipse(r, mx, my, mr, mr * (ry / rx) * 1.3, 6, 0.15);
    clumpRims += `M${P(mx - mr * 0.8, my - mr * (ry / rx) * 0.5)}Q${P(mx, my - mr * (ry / rx) * 1.6)} ${P(mx + mr * 0.8, my - mr * (ry / rx) * 0.5)}`;
    for (let k = 0; k < 2; k += 1) dots.push([mx + range(r, -mr, mr) * 0.7, my + range(r, -1, 1) * mr * (ry / rx) * 0.6, range(r, 0.5, 0.9)]);
  }
  if (mottles) top += pathEl(mottles, cap[3], op(0.5)) + strokeEl(clumpRims, tuft, 0.8, ` stroke-linecap="round"${op(0.35)}`);
  if (!lite) top += `<ellipse cx="${n1(cx)}" cy="${n1(cy + ry * 0.04)}" rx="${n1(rx * 0.9)}" ry="${n1(ry * 0.82)}" fill="none" stroke="${tuft}" stroke-width="${rx > 100 ? 1.2 : 0.7}"${op(0.14)}/>`;
  for (let i = 0; i < (lite ? 0 : Math.round(rx / 14)); i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.9;
    dots.push([cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, range(r, 0.4, 0.8)]);
  }
  if (dots.length) {
    top += pathEl(starPath(dots.filter((_, i) => i % 3 !== 0)), o.dot ?? C.sage, op(0.7));
    top += pathEl(starPath(dots.filter((_, i) => i % 3 === 0)), C.ivory, op(0.75));
  }
  let grass = '';
  for (let i = 0; i < (lite ? 0 : Math.round(rx / (o.grassDiv ?? 2.6))); i += 1) {
    const a = r() * Math.PI * 2;
    const d = 1 - r() ** 2.2 * 0.85;
    const gx = cx + Math.cos(a) * rx * d * 0.97;
    const gy = cy + Math.sin(a) * ry * d * 0.95;
    grass += `M${P(gx, gy)}l${n1(range(r, -1.4, 1.4))} ${n1(-range(r, 1.8, 4.2))}`;
  }
  if (grass) top += strokeEl(grass, tuft, 0.8, ` stroke-linecap="round"${op(0.5)}`);
  const rimPts = [];
  for (let i = 0; i <= 20; i += 1) {
    const a = Math.PI * 1.06 + (i / 20) * Math.PI * 0.88;
    rimPts.push([cx + Math.cos(a) * rx * 0.995, cy + Math.sin(a) * ry * 0.99]);
  }
  top += strokeEl(curve(rimPts), C.ivory, 1, op(0.28));

  let fr = '';
  for (let i = 0; i < Math.round(rx / (o.tuftDiv ?? 3.4)); i += 1) {
    const x = range(r, cx - rx * 0.97, cx + rx * 0.97);
    const y = frontY(x) - range(r, 0, 2);
    fr += `M${P(x, y + 1.5)}l${n1(range(r, -1.6, 1.6))} ${n1(-range(r, 2.5, 5.5))}`;
  }
  let front = strokeEl(fr, tuft, 0.9, ` stroke-linecap="round"${op(0.6)}`);
  const bloomCount = o.bloomCount ?? Math.round(rx / 18) + 1;
  const rimBlooms = [];
  for (let i = 0; i < bloomCount; i += 1) {
    const a = Math.PI * range(r, -0.05, 1.05);
    const bx = cx + Math.cos(a) * rx * range(r, 0.82, 0.97);
    const by = cy + Math.sin(a) * ry * range(r, 0.82, 0.97) - 1.5;
    rimBlooms.push([bx, by, range(r, 0.3, 0.44), r() * 72, blooms[i % blooms.length], 0.92]);
  }
  front += blossomsGrouped(rimBlooms);
  return { back, top, front, frontY, bottom, lipAt };
}

// ------------------------------------------------------------------------------------------------ plants

/** A compact fern (from game-art.mjs): a fan of fronds rooted at (x, y), `s` long. */
export function fern(r, x, y, s, color = '#173D3B', rimColor = C.moss, count = 5) {
  let d = '';
  let rim = '';
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI / 2 + (i - (count - 1) / 2) * 0.44 + range(r, -0.1, 0.1);
    const len = s * range(r, 0.7, 1);
    const end = [x + Math.cos(a) * len, y + Math.sin(a) * len];
    const ctrl = [x + Math.cos(a - 0.3) * len * 0.6, y + Math.sin(a - 0.3) * len * 0.6];
    const pts = quadPoints([x, y], ctrl, end, 5);
    let f = taper(pts, 1.8, 0.5);
    for (let k = 1; k < pts.length; k += 1) {
      const [px, py] = pts[k];
      const [qx, qy] = pts[k - 1];
      const dir = Math.atan2(py - qy, px - qx);
      const ll = lerp(s * 0.26, s * 0.08, k / pts.length);
      f += leaf(px, py, dir - 1.05, ll, ll * 0.24) + leaf(px, py, dir + 1.05, ll * 0.9, ll * 0.24);
    }
    d += f;
    if (i === 1) rim = curve(pts);
  }
  return pathEl(d, color) + strokeEl(rim, rimColor, 0.8, op(0.55));
}

/** A low rounded shrub (cut-paper dome with a lit rim), with a few blossoms in `accent` colours. */
export function shrub(r, x, y, w, h, color, accent, n = Math.round(w / 5), size = [0.45, 0.8]) {
  const pts = [];
  for (let i = 0; i <= 10; i += 1) {
    const a = Math.PI + (i / 10) * Math.PI;
    pts.push([x + Math.cos(a) * w * range(r, 0.9, 1.05), y + Math.sin(a) * h * range(r, 0.8, 1.05)]);
  }
  let out = contact(x, y, w * 1.02, Math.max(1.5, h * 0.18), 0.3);
  out += pathEl(`${curve(pts)}Z`, color);
  // a second, lighter layer on the upper left (top light)
  const inner = pts.slice(0, 7).map(([px, py]) => [lerp(x - w * 0.15, px, 0.78), lerp(y - h * 0.1, py, 0.82)]);
  out += pathEl(`${curve(inner)}Z`, C.ivory, op(0.05));
  out += strokeEl(curve(pts.slice(1, 6)), C.ivory, 0.6, op(0.16));
  if (accent) {
    const cols = Array.isArray(accent) ? accent : [accent];
    const list = [];
    for (let i = 0; i < n; i += 1) {
      list.push([x + range(r, -w * 0.8, w * 0.8), y - range(r, h * 0.2, h * 0.9), range(r, size[0], size[1]), r() * 72, cols[i % cols.length], 0.92]);
    }
    out += blossomsGrouped(list);
  }
  return out;
}

/**
 * A flowering tree (game-art.mjs bloomTree): tapered trunk, cut-paper canopy masses, culled leaves, blossoms grouped
 * by colour. o: spread, bloom[3], leaves[4], mass, rim, lean, leafScale, leafDensity, bloomDensity, clusters, bark.
 */
export function bloomTree(r, x, baseY, h, o = {}) {
  const spread = o.spread ?? h * 0.55;
  const bloomCols = o.bloom ?? [C.apricot, C.peach, C.ivory];
  const leaves = o.leaves ?? ['#123234', '#173E3E', '#1F4A48', '#285E5B'];
  const lean = o.lean ?? 0;
  const ls = o.leafScale ?? 1;
  const bark = o.bark ?? BARK;
  const top = [x + lean, baseY - h * 0.62];
  let wood = pathEl(taper([[x, baseY + 2], [x - 2 + lean * 0.2, baseY - h * 0.2], [x + 2 + lean * 0.5, baseY - h * 0.42], top], h * 0.085, h * 0.035), bark);
  for (let i = 0; i < 4; i += 1) {
    const side = i % 2 ? 1 : -1;
    const sy = baseY - h * range(r, 0.4, 0.6);
    const ex = x + lean + side * spread * range(r, 0.45, 0.85);
    const ey = sy - h * range(r, 0.15, 0.32);
    wood += pathEl(taper([[x + lean * 0.5, sy], [lerp(x, ex, 0.5), lerp(sy, ey, 0.6) - 4], [ex, ey]], h * 0.04, h * 0.012), bark);
  }
  wood += strokeEl(`M${P(x + h * 0.02, baseY)}Q${P(x - 1 + lean * 0.3, baseY - h * 0.25)} ${P(x + 2 + lean * 0.5, baseY - h * 0.42)}`, BARK_LIT, 1.2, op(0.6));
  const clusters = [];
  for (let i = 0; i < (o.clusters ?? 7); i += 1) {
    const a = -Math.PI / 2 + range(r, -1.35, 1.35);
    const d = range(r, 0.2, 1) * spread * 0.8;
    clusters.push([top[0] + Math.cos(a) * d, top[1] + Math.sin(a) * d * 0.55 - h * 0.05, range(r, 0.16, 0.26) * h]);
  }
  let masses = '';
  let rims = '';
  const leafSpecs = [];
  const blossoms = [];
  for (const [cx, cy, rr0] of clusters) {
    const m = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const rr = rr0 * range(r, 0.78, 1.02);
      m.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.78]);
    }
    masses += blob(m);
    rims += `M${P(cx - rr0 * 0.8, cy - rr0 * 0.35)}Q${P(cx, cy - rr0 * 1.05)} ${P(cx + rr0 * 0.8, cy - rr0 * 0.35)}`;
    const count = Math.round((rr0 * (o.leafDensity ?? 3.2)) / (ls * ls));
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rr0;
      const lx = cx + Math.cos(a) * d;
      const ly = cy + Math.sin(a) * d * 0.8;
      const depth = (ly - (cy - rr0)) / (2 * rr0);
      const ci = Math.max(0, Math.min(3, Math.floor((1 - depth) * 4 + range(r, -0.6, 0.6))));
      leafSpecs.push({ x: lx, y: ly, angle: a + range(r, -0.6, 0.6), len: range(r, 0.22, 0.36) * rr0 * 1.2 * ls, width: range(r, 0.07, 0.11) * rr0 * 1.2 * ls, level: ci });
    }
    for (let i = 0; i < Math.round(rr0 * (o.bloomDensity ?? 0.5)); i += 1) {
      const a = -Math.PI / 2 + range(r, -1.6, 1.6);
      const d = range(r, 0.3, 1) * rr0;
      const t = r();
      blossoms.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, range(r, 0.045, 0.072) * rr0 * (o.bloomScale ?? 1), r() * 72, t < 0.55 ? bloomCols[0] : t < 0.85 ? bloomCols[1] : bloomCols[2], t < 0.85 ? 0.92 : 0.8]);
    }
  }
  let out = wood + pathEl(masses, o.mass ?? '#0E2628') + strokeEl(rims, o.rim ?? C.moss, 1, op(0.45));
  const visible = keepVisibleLeaves(leafSpecs);
  out += leaves
    .map((fill, i) => {
      const d = spatialOrder(visible.filter((l) => l.level === i))
        .map((l) => leaf(l.x, l.y, l.angle, l.len, l.width))
        .join('');
      return d ? pathEl(d, fill) : '';
    })
    .join('');
  return out + blossomsGrouped(blossoms);
}

/**
 * A hanging vine along `pts` (Catmull-Rom): a thin stem, alternating leaves and a few blossoms. Returns
 * { stem, leaves, blooms } strings so callers can batch them.
 */
export function vine(r, pts, o = {}) {
  const stemCol = o.stem ?? '#2F5A48';
  const leafCol = o.leaf ?? C.moss;
  const n = o.leaves ?? 10;
  const len = o.leafLen ?? [3, 5];
  const samples = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    for (let k = 0; k < 6; k += 1) samples.push([lerp(pts[i][0], pts[i + 1][0], k / 6), lerp(pts[i][1], pts[i + 1][1], k / 6)]);
  }
  samples.push(pts[pts.length - 1]);
  let lv = '';
  for (let k = 1; k <= n; k += 1) {
    const idx = Math.min(samples.length - 2, Math.round((k / (n + 1)) * (samples.length - 1)));
    const [x, y] = samples[idx];
    const [x2, y2] = samples[idx + 1];
    const dir = Math.atan2(y2 - y, x2 - x);
    lv += leaf(x, y, dir + (k % 2 ? -1 : 1) * range(r, 0.7, 1.2), range(r, len[0], len[1]), (len[0] + len[1]) * 0.17);
  }
  const blooms = [];
  for (let i = 0; i < (o.blooms ?? 0); i += 1) {
    const [x, y] = samples[Math.round(range(r, 0.25, 1) * (samples.length - 1))];
    blooms.push([x + range(r, -1.5, 1.5), y, range(r, ...(o.bloomSize ?? [0.35, 0.55])), r() * 72, (o.bloomCols ?? [C.ivory])[i % (o.bloomCols ?? [C.ivory]).length], 0.92]);
  }
  return { stem: strokeEl(curve(pts), stemCol, o.width ?? 1, `${ROUND}${op(0.95)}`), leaves: pathEl(lv, leafCol, op(0.9)), blooms };
}

// ------------------------------------------------------------------------------------------------ sprite assembly

/** optimizeSvg may move repeated <use> paint into a <style>; WebKit ignores that inside external <use>, so inline it back. */
function inlineUseClasses(s) {
  const m = /<style>([^<]*)<\/style>/.exec(s);
  if (!m) return s;
  const rules = new Map([...m[1].matchAll(/\.(u[0-9a-z]+)\{fill:([^;]+);opacity:([^}]+)\}/g)].map((x) => [x[1], [x[2], x[3]]]));
  return s.replace(m[0], '').replace(/ class="(u[0-9a-z]+)"/g, (_, c) => {
    const [fill, o] = rules.get(c);
    return ` fill="${fill}" opacity="${o}"`;
  });
}

const FORBIDDEN = /<(?:linearGradient|radialGradient|clipPath|mask|filter|pattern|style|text)\b|\sclass=|url\(#/;

function write(root, rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  console.log(`${rel.padEnd(34)} ${(Buffer.byteLength(content) / 1024).toFixed(1)} KiB`);
}

/**
 * Optimizes and writes one island sprite.
 *   name     file name (public/art/<name>.svg and the editable master art/<name>.svg)
 *   title    master sheet title
 *   sym      id of the shared blossom motif
 *   symbols  [[id, viewBox, body, label, grid]] in sheet order
 *   shared   [[id, body, grid]] groups several symbols draw with <use href="#id"/> (kept once in <defs>)
 *   color    a sample `color` for currentColor pieces on the master sheet
 * Each symbol is optimized on its own (grid per symbol); the blossom variants each one needs are renamed and collected
 * into the shared <defs>, exactly like game-art.mjs.
 */
export function buildSprite(root, { name, title, sym, symbols, shared = [], color = C.lilacGrey }) {
  const sharedDefs = blossomSymbol(sym);
  const stubs = shared.map(([id]) => `<g id="${id}"/>`).join('');
  const variants = new Map();
  const optimizeOne = (id, vb, body, grid) => {
    const mini = `<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedDefs}${stubs}</defs><symbol id="${id}" viewBox="${vb}" overflow="visible">${body}</symbol></svg>`;
    const o = inlineUseClasses(optimizeSvg(mini, { grid, smooth: grid >= 0.5 ? 0.4 : 0.15, rotStep: 36, scaleStep: 1.14 }));
    const local = new Map();
    for (const v of /<defs>([\s\S]*?)<\/defs>/.exec(o)[1].matchAll(/<use id="([^"]+)" href="#[^"]+" transform="([^"]+)"\/>/g)) {
      if (!variants.has(v[2])) variants.set(v[2], `${sym}-${variants.size.toString(36)}`);
      local.set(v[1], variants.get(v[2]));
    }
    return /<symbol[\s\S]*<\/symbol>/.exec(o)[0].replace(/href="#([^"]+)"/g, (m, ref) => (local.has(ref) ? `href="#${local.get(ref)}"` : m));
  };
  const sharedGroups = shared.map(([id, body, grid = 0.1]) =>
    optimizeOne(id, '0 0 1 1', body, grid)
      .replace(/^<symbol id="([^"]+)"[^>]*>/, '<g id="$1">')
      .replace(/<\/symbol>$/, '</g>'),
  );
  const runtimeSymbols = symbols.map(([id, vb, body, , grid = 0.1]) => optimizeOne(id, vb, body, grid));
  const variantDefs = [...variants].map(([t, vid]) => `<use id="${vid}" href="#${sym}" transform="${t}"/>`);
  const sharedOpt = /<defs>([\s\S]*?)<\/defs>/.exec(optimizeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedDefs}</defs></svg>`))[1];
  const runtime = `<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedOpt}${variantDefs.join('')}${sharedGroups.join('')}</defs>${runtimeSymbols.join('')}</svg>\n`;
  if (FORBIDDEN.test(runtime)) throw new Error(`${name}: runtime sprite contains a construct WebKit cannot resolve in an external <use>: ${FORBIDDEN.exec(runtime)[0]}`);

  // editable master: a labelled sheet, one Inkscape layer per piece with its viewBox drawn as a dashed guide
  const cells = [];
  let x = 40;
  let y = 60;
  let rowH = 0;
  const W = 1600;
  for (const [id, vb, body, label] of symbols) {
    const [vx, vy, vw, vh] = vb.split(' ').map(Number);
    const scale = vw < 150 ? 3 : 1;
    const cw = Math.max(vw * scale + 40, 250);
    const ch = vh * scale + 76;
    if (x + cw > W) {
      x = 40;
      y += rowH;
      rowH = 0;
    }
    const ox = x + 20 - vx * scale;
    const oy = y + 52 - vy * scale;
    const guide = `<rect x="${n1(vx)}" y="${n1(vy)}" width="${vw}" height="${vh}" fill="none" stroke="#5E6E80" stroke-width="${n1(0.6 / scale)}" stroke-dasharray="${n1(4 / scale)} ${n1(3 / scale)}"/><path d="M-4 0H4M0 -4V4" stroke="#C9A15A" stroke-width="${n1(0.8 / scale)}"/>`;
    const text = `<text x="${x + 20}" y="${y + 22}" fill="${C.ivory}" font-family="Inter, sans-serif" font-size="13">${label}</text><text x="${x + 20}" y="${y + 38}" fill="${C.ivoryDim}" font-family="Inter, sans-serif" font-size="10.5">#${id} · viewBox ${vb}${scale > 1 ? ` · shown ×${scale}` : ''}</text>`;
    const art = `<g transform="translate(${n1(ox)} ${n1(oy)}) scale(${scale})" color="${color}">${guide}${body}</g>`;
    cells.push(`<g id="sheet-${id}" inkscape:groupmode="layer" inkscape:label="${label}">${text}${art}</g>`);
    x += cw;
    rowH = Math.max(rowH, ch);
  }
  const H = y + rowH + 40;
  const master = `<svg xmlns="http://www.w3.org/2000/svg"${NS} viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${sharedDefs}${shared.map(([id, body]) => `<g id="${id}">${body}</g>`).join('')}</defs><rect width="${W}" height="${H}" fill="${C.night}"/><text x="40" y="36" fill="${C.ivory}" font-family="Cormorant Garamond, serif" font-size="24">${title}</text>${cells.join('')}</svg>\n`;

  write(root, `public/art/${name}.svg`, runtime);
  write(root, `art/${name}.svg`, master);
}

// ------------------------------------------------------------------------------------------------ small props

/**
 * A small hand lantern centred on its glass at (0, 0) (game-art.mjs handLantern): ring, cap, pale-gold glass with an
 * amber flame, frame bars, base. `s` scales it.
 */
export function handLantern(s = 1, lit = true) {
  const k = (v) => n1(v * s);
  let out = '';
  out += `<circle cx="0" cy="${k(-6.6)}" r="${k(1.2)}" fill="none" stroke="#2A1E16" stroke-width="${k(0.8)}"/>`;
  out += pathEl(`M${k(-1.8)} ${k(-5.6)}h${k(3.6)}l${k(1.9)} ${k(1.9)}h${k(-7.4)}Z`, '#3A2A1C');
  out += strokeEl(`M${k(-2.4)} ${k(-5.1)}h${k(4.8)}`, C.brass, k(0.5), op(0.8));
  if (lit) {
    out += pathEl(`M${k(-3)} ${k(-3.7)}h${k(6)}v${k(6.8)}q0 ${k(0.8)} ${k(-0.8)} ${k(0.8)}h${k(-4.4)}q${k(-0.8)} 0 ${k(-0.8)} ${k(-0.8)}Z`, C.paleGold);
    out += pathEl(`M${k(-1.9)} ${k(-3)}h${k(3.8)}v${k(5.8)}h${k(-3.8)}Z`, '#F4E4B8', op(0.9));
    out += pathEl(`M0 ${k(-2.4)}q${k(1.4)} ${k(1.8)} ${k(1)} ${k(2.9)}q${k(-0.3)} ${k(0.9)} ${k(-1)} ${k(0.9)}q${k(-0.7)} 0 ${k(-1)} ${k(-0.9)}q${k(-0.4)} ${k(-1.1)} ${k(1)} ${k(-2.9)}Z`, C.amber);
    out += ell(0, 0.7 * s, 0.4 * s, 0.6 * s, C.ivory, op(0.9));
  } else {
    out += pathEl(`M${k(-3)} ${k(-3.7)}h${k(6)}v${k(7.6)}h${k(-6)}Z`, '#1E2A3A');
  }
  out += strokeEl(`M${k(-1)} ${k(-3.7)}v${k(7.6)}M${k(1)} ${k(-3.7)}v${k(7.6)}`, '#6B4E2E', k(0.45), op(0.8));
  out += strokeEl(`M${k(-3)} ${k(-3.7)}h${k(6)}`, '#2A1E16', k(0.6));
  out += pathEl(`M${k(-3.4)} ${k(3.9)}h${k(6.8)}l${k(-1.2)} ${k(1.6)}h${k(-4.4)}Z`, '#3A2A1C');
  return out;
}

/** A soft flat glow: `n` stacked ellipses from (rx, ry) down to a third of it, each at opacity `o`. */
export function glow(cx, cy, rx, ry, color, o = 0.08, n = 4) {
  let out = '';
  for (let i = 0; i < n; i += 1) {
    const k = 1 - (i / n) * 0.7;
    out += ell(cx, cy, rx * k, ry * k, color, op(o));
  }
  return out;
}
