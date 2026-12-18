// Generates the game kit (G1): the player character Lumen, the Hummer echo creature, islets, chord stones, a lantern
// post, string runes, four landmasses, mist, clouds and a sky gate, all as <symbol>s in one sprite.
//
//   node scripts/art/game-art.mjs .      (from the repo root)
//
// Output:
//   public/art/game-kit.svg               optimized runtime sprite: one <symbol> per kit piece, each with a fixed
//                                         viewBox, so the UI places it by its origin with
//                                         <use href="art/game-kit.svg#ID" x y width height>
//   art/game-kit.svg                      editable master: every piece laid out on a labelled sheet, one Inkscape
//                                         layer per piece, with its viewBox drawn as a guide
//   src/ui/game/kitAnchors.generated.ts   anchor coordinates the UI needs (lantern centres, rune sockets, cliff tops,
//                                         the stone's text face, the viewBoxes)
//
// Same art language as journey-art.mjs and generate-art.mjs (palette, cut-paper layers, top-lit rims, etched
// linework, blossoms), drawn from seeded randomness: re-running produces byte-identical files.
//
// Runtime constraint: Safari/WebKit does not resolve gradients, clip paths, masks or CSS classes inside a symbol
// referenced from an external file (Chromium does). So the kit uses flat fills and opacity only, shading is built from
// stacked cut-paper layers, rock strata are clipped by construction, and the optimizer's <style> classes are written
// back as attributes. Nested <use> (the shared blossom) works everywhere.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  C,
  NS,
  P,
  archShape,
  archStones,
  blob,
  blossom,
  blossomSymbol,
  curve,
  fbm,
  leaf,
  lerp,
  mulberry32,
  n1,
  poly,
  quadPoints,
  range,
  shrub,
  starPath,
  taper,
} from './journey-lib.mjs';
import { keepVisibleLeaves, spatialOrder } from './occlusion.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

const root = process.argv[2] ?? process.cwd();

const B5 = 'gk-b5'; // the shared blossom motif of this sprite
const BARK = '#45311F';
const BARK_LIT = '#6E5038';

// ------------------------------------------------------------------------------------------------ small helpers

const rad = (d) => (d * Math.PI) / 180;
/** Rotates point p by `deg` (clockwise on screen, like SVG rotate) about o. */
function rot([x, y], deg, [ox, oy] = [0, 0]) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  const dx = x - ox;
  const dy = y - oy;
  return [ox + dx * c - dy * s, oy + dx * s + dy * c];
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const pathEl = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
const strokeEl = (d, stroke, w, extra = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}"${extra}/>`;
const op = (v) => ` opacity="${n1(v).replace(/^0\./, '.')}"`;
const ell = (cx, cy, rx, ry, fill, extra = '') =>
  `<ellipse cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="${fill}"${extra}/>`;
const circ = (cx, cy, r, fill, extra = '') => `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${fill}"${extra}/>`;
const g = (body, attrs = '') => `<g${attrs}>${body}</g>`;
const tr = (x, y, deg = 0, about = null) =>
  ` transform="translate(${P(x, y)})${deg ? `rotate(${n1(deg)}${about ? ` ${P(...about)}` : ''})` : ''}"`;

/** An ellipse as a closed smooth path with a little hand-cut irregularity. */
function wobblyEllipse(r, cx, cy, rx, ry, n = 28, j = 0.012) {
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + range(r, -j, j);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return blob(pts);
}

// ------------------------------------------------------------------------------------------------ sky island (3/4 view)

/**
 * A floating island seen slightly from above: an elliptical moss top you can stand on (centre cx, cy; radii rx, ry),
 * the moss layer's front lip, a faceted rock underside tapering to a point `depth` below the front edge, strata and
 * hanging roots. No gradients or clip paths: strata are clipped by construction (the underside is x-monotone).
 * Returns { back, top, front, frontY } so props can be layered between the surface and the front tufts.
 */
function skyIsland(r, o) {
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
  const lite = o.lite ?? false; // distant silhouettes: no surface texture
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
  // underside bottom contour (faceted, straight segments like the atlas islands)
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
  // roots hanging from the underside (behind it)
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

  // underside body + strata (bands follow the front edge; each is clipped to the underside by construction)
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
  // a shadowed right flank (form): a diagonal facet from the top edge down to the tip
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

  // the moss layer's front lip, with drips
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

  // the walkable top: stacked cut-paper ellipses, lighter towards the back left (top light), falling off at the front
  let top = ell(cx, cy, rx, ry, cap[2]);
  top += ell(cx - rx * 0.03, cy - ry * 0.1, rx * 0.94, ry * 0.84, cap[1], op(0.85));
  top += ell(cx - rx * 0.1, cy - ry * 0.26, rx * 0.74, ry * 0.58, cap[0], op(0.3));
  const fall = [];
  for (let i = 0; i <= 16; i += 1) fall.push([cx - rx + (2 * rx * i) / 16, 0]);
  const fallD = `M${P(cx - rx, cy)}${fall.map(([x]) => `L${P(x, frontY(x))}`).join('')}${[...fall].reverse().map(([x]) => `L${P(x, cy + (frontY(x) - cy) * 0.72)}`).join('')}Z`;
  top += pathEl(fallD, cap[3], op(0.35));
  // darker moss clumps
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
    // a lit upper edge on each clump (cut paper) and a few tiny flowers in it
    clumpRims += `M${P(mx - mr * 0.8, my - mr * (ry / rx) * 0.5)}Q${P(mx, my - mr * (ry / rx) * 1.6)} ${P(mx + mr * 0.8, my - mr * (ry / rx) * 0.5)}`;
    for (let k = 0; k < 2; k += 1) dots.push([mx + range(r, -mr, mr) * 0.7, my + range(r, -1, 1) * mr * (ry / rx) * 0.6, range(r, 0.5, 0.9)]);
  }
  if (mottles) top += pathEl(mottles, cap[3], op(0.5)) + strokeEl(clumpRims, tuft, 0.8, ` stroke-linecap="round"${op(0.35)}`);
  // an inner rim line where the surface turns down (a second paper layer)
  if (!lite) top += `<ellipse cx="${n1(cx)}" cy="${n1(cy + ry * 0.04)}" rx="${n1(rx * 0.9)}" ry="${n1(ry * 0.82)}" fill="none" stroke="${tuft}" stroke-width="${rx > 100 ? 1.2 : 0.7}"${op(0.14)}/>`;
  for (let i = 0; i < (lite ? 0 : Math.round(rx / 14)); i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.9;
    dots.push([cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, range(r, 0.4, 0.8)]);
  }
  if (dots.length) {
    top += pathEl(starPath(dots.filter((_, i) => i % 3 !== 0)), C.sage, op(0.7));
    top += pathEl(starPath(dots.filter((_, i) => i % 3 === 0)), C.ivory, op(0.75));
  }
  // grass strokes: denser at the rim
  let grass = '';
  for (let i = 0; i < (lite ? 0 : Math.round(rx / (o.grassDiv ?? 2.6))); i += 1) {
    const a = r() * Math.PI * 2;
    const d = 1 - r() ** 2.2 * 0.85;
    const gx = cx + Math.cos(a) * rx * d * 0.97;
    const gy = cy + Math.sin(a) * ry * d * 0.95;
    grass += `M${P(gx, gy)}l${n1(range(r, -1.4, 1.4))} ${n1(-range(r, 1.8, 4.2))}`;
  }
  if (grass) top += strokeEl(grass, tuft, 0.8, ` stroke-linecap="round"${op(0.5)}`);
  // top-lit back rim (cut paper)
  const rimPts = [];
  for (let i = 0; i <= 20; i += 1) {
    const a = Math.PI * 1.06 + (i / 20) * Math.PI * 0.88;
    rimPts.push([cx + Math.cos(a) * rx * 0.995, cy + Math.sin(a) * ry * 0.99]);
  }
  top += strokeEl(curve(rimPts), C.ivory, 1, op(0.28));

  // front tufts overhanging the lip, and tiny blossoms on the rim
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
  return { back, top, front, frontY, bottom };
}


/** Blossoms [x, y, s, rot, color, opacity] sorted by colour so the optimizer can group them (they rarely overlap). */
const blossomsGrouped = (list) =>
  [...list]
    .sort((a, b) => (a[4] === b[4] ? a[5] - b[5] || a[1] - b[1] : a[4] < b[4] ? -1 : 1))
    .map((b) => blossom(b[0], b[1], b[2], b[3], b[4], b[5], B5))
    .join('');

/**
 * A compact fern (journey-lib ferns, lighter): a fan of fronds with fewer, larger pinnae and a top-lit rim on one
 * frond. Rooted at (x, y), `s` long.
 */
function fern(r, x, y, s, color = '#173D3B', rimColor = C.moss, count = 5) {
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

/**
 * journey-lib floweringTree, adapted for the sprite: flat bark (no gradient), `leafScale` for fewer, larger leaves,
 * and blossoms grouped by colour. Same structure and look.
 */
function bloomTree(r, x, baseY, h, o = {}) {
  const spread = o.spread ?? h * 0.55;
  const bloom = o.bloom ?? [C.apricot, C.peach, C.ivory];
  const leaves = o.leaves ?? ['#123234', '#173E3E', '#1F4A48', '#285E5B'];
  const lean = o.lean ?? 0;
  const ls = o.leafScale ?? 1;
  const top = [x + lean, baseY - h * 0.62];
  let wood = pathEl(taper([[x, baseY + 2], [x - 2 + lean * 0.2, baseY - h * 0.2], [x + 2 + lean * 0.5, baseY - h * 0.42], top], h * 0.085, h * 0.035), BARK);
  for (let i = 0; i < 4; i += 1) {
    const side = i % 2 ? 1 : -1;
    const sy = baseY - h * range(r, 0.4, 0.6);
    const ex = x + lean + side * spread * range(r, 0.45, 0.85);
    const ey = sy - h * range(r, 0.15, 0.32);
    wood += pathEl(taper([[x + lean * 0.5, sy], [lerp(x, ex, 0.5), lerp(sy, ey, 0.6) - 4], [ex, ey]], h * 0.04, h * 0.012), BARK);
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
  for (const [cx, cy, rad] of clusters) {
    const m = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const rr = rad * range(r, 0.78, 1.02);
      m.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.78]);
    }
    masses += blob(m);
    rims += `M${P(cx - rad * 0.8, cy - rad * 0.35)}Q${P(cx, cy - rad * 1.05)} ${P(cx + rad * 0.8, cy - rad * 0.35)}`;
    const count = Math.round((rad * (o.leafDensity ?? 3.2)) / (ls * ls));
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      const lx = cx + Math.cos(a) * d;
      const ly = cy + Math.sin(a) * d * 0.8;
      const depth = (ly - (cy - rad)) / (2 * rad);
      const ci = Math.max(0, Math.min(3, Math.floor((1 - depth) * 4 + range(r, -0.6, 0.6))));
      leafSpecs.push({ x: lx, y: ly, angle: a + range(r, -0.6, 0.6), len: range(r, 0.22, 0.36) * rad * 1.2 * ls, width: range(r, 0.07, 0.11) * rad * 1.2 * ls, level: ci });
    }
    for (let i = 0; i < Math.round(rad * (o.bloomDensity ?? 0.5)); i += 1) {
      const a = -Math.PI / 2 + range(r, -1.6, 1.6);
      const d = range(r, 0.3, 1) * rad;
      const t = r();
      blossoms.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, range(r, 0.045, 0.072) * rad, r() * 72, t < 0.55 ? bloom[0] : t < 0.85 ? bloom[1] : bloom[2], t < 0.85 ? 0.92 : 0.8]);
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

/** A soft contact shadow on a surface. */
const contact = (x, y, rx, ry, o = 0.35) => ell(x, y, rx, ry, C.nightDeep, op(o));

// ------------------------------------------------------------------------------------------------ lantern (small)

/**
 * A small hand lantern centred on its glass at (0, 0): ring, cap, pale-gold glass with a small amber flame, frame
 * bars, base. `s` scales it. The UI adds the glow.
 */
function handLantern(s = 1, lit = true) {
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

// ------------------------------------------------------------------------------------------------ Lumen

const LUMEN = {
  cloak: '#1E3A50',
  cloakDeep: '#152B3E',
  fold: '#11233A',
  capelet: '#2D6C6B',
  capeletDeep: '#22575A',
  lining: '#4E8F86',
  rim: C.sage,
  warm: C.paleGold,
  scarf: C.copper,
  scarfDeep: '#8E5636',
  face: C.ivory,
  faceShade: '#D9CBB2',
  eye: '#0E1726',
  boot: '#2A1E16',
  leg: '#141D2E',
  glove: '#3E2C20',
  rod: '#5A4026',
};

const LUMEN_POSES = {
  idle: {
    lean: 0,
    bob: 0,
    head: 0,
    feet: [[-4.6, 0, 0], [4.4, 0, 0]],
    hemShift: 0,
    hemFlare: 0,
    hemPhase: 0,
    shoulder: [6.6, -24.5],
    hand: [12.4, -18.6],
    rod: [[11.2, -16.6], [16.4, -24.2], [19.6, -25.4], [20.4, -23.4]],
    hang: [20.4, -23.4],
    swing: 0,
    scarf: 0,
  },
  'walk-a': {
    lean: 7,
    bob: 0,
    head: -2,
    feet: [[-7.2, 1.4, -16], [6.8, 0, 6]],
    hemShift: -2.2,
    hemFlare: 1,
    hemPhase: 1,
    shoulder: [6.6, -24.5],
    hand: [12, -18.8],
    rod: [[10.8, -16.8], [15.8, -24.6], [19, -25.8], [19.8, -23.8]],
    hang: [19.8, -23.8],
    swing: 16,
    scarf: 1,
  },
  'walk-b': {
    lean: 5,
    bob: -1,
    head: 1,
    feet: [[-1.4, 0, 0], [2.6, 2.4, -12]],
    hemShift: -1,
    hemFlare: 0.4,
    hemPhase: 2,
    shoulder: [6.6, -24.5],
    hand: [12.6, -18.2],
    rod: [[11.4, -16.2], [16.8, -23.6], [20, -24.6], [20.8, -22.6]],
    hang: [20.8, -22.6],
    swing: -10,
    scarf: 0.6,
  },
  flare: {
    lean: -4,
    bob: -1.6,
    head: -6,
    feet: [[-5, 0.6, -8], [4.8, 0.8, 10]],
    hemShift: 0.6,
    hemFlare: 3.2,
    hemPhase: 1,
    shoulder: [6, -25.5],
    hand: [10.4, -40.5],
    torch: [[10.2, -37.4], [12.4, -46.6]],
    lanternAt: [12.7, -52.6],
    swing: 0,
    scarf: 2,
    happy: true,
    backArm: [[-5.4, -24.6], [-10.8, -26.6], [-15.4, -29.4]],
  },
  tilt: {
    lean: -2,
    bob: 0,
    head: -17,
    faceCentre: true,
    feet: [[-4.4, 0, 0], [4.6, 0, 0]],
    hemShift: 0,
    hemFlare: 0,
    hemPhase: 0,
    shoulder: [6.6, -24.5],
    hand: [11.2, -16],
    rod: [[10.4, -14.6], [15.4, -17.6], [17.8, -17.4], [18.2, -15.6]],
    hang: [18.2, -15.6],
    swing: 0,
    scarf: 0,
    curl: true,
  },
};

/** Lumen's leg and boot (shared by every pose through <use href="#gk-boot">). */
const LUMEN_BOOT = `<path d="M-1.4 -4.2V-11.5h2.8V-4.2Z" fill="#141D2E"/><path d="M-2.7 0V-3.3Q-2.7 -4.8 -1.2 -4.8H0.9Q2.1 -4.8 2.5 -3.4L3.9 -1.6Q4.5 0 3.1 0Z" fill="#2A1E16"/><path d="M-2.2 -3.9Q-1.6 -4.4 -0.6 -4.4H1" fill="none" stroke="${C.ivoryDim}" stroke-width=".5" opacity=".5"/><path d="M-2.7 -1.1H3.8" stroke="${C.copper}" stroke-width=".55" opacity=".55"/>`;

function lumenBoot([x, lift, angle], bob) {
  return `<use href="#gk-boot"${tr(x, -lift + bob * 0.3, angle, [0, 0])}/>`;
}

/** Cloak outline for a pose (local body coordinates, neck at (0, -29), hem near y = -7). */
function cloakPath(p) {
  const s = p.hemShift;
  const f = p.hemFlare;
  const at = (x, y) => {
    const k = Math.max(0, Math.min(1, (y + 27) / 20)); // lower points follow the hem
    return [x + s * k, y];
  };
  const backSide = [at(-3, -30), at(-7.6, -26.5), at(-10.6, -19), at(-12.6 - f * 0.6, -12), at(-14 - f, -7.2 + f * 0.25)];
  const frontSide = [at(12.4 + f, -7.4 + f * 0.25), at(11.4 + f * 0.6, -13), at(9.2, -21), at(4.4, -29.4)];
  // cut-paper hem: points alternate between tips and notches; the phase moves the folds for the walk frames
  const hx0 = backSide[4][0];
  const hx1 = frontSide[0][0];
  const hem = [];
  const n = 7;
  for (let i = 1; i < n; i += 1) {
    const t = i / n;
    const tip = (i + p.hemPhase) % 2 === 0;
    hem.push([lerp(hx0, hx1, t) + (tip ? 0.4 : 0), (tip ? -5.6 : -7.9) + f * 0.3 * Math.sin(t * Math.PI * 2 + p.hemPhase)]);
  }
  const d = `${curve(backSide)}L${hem.map((q) => P(...q)).join('L')}L${P(...frontSide[0])}${curve(frontSide, false).slice(0)}Z`;
  return { d, hem, backSide, frontSide };
}

function lumen(name) {
  const p = LUMEN_POSES[name];
  const L = LUMEN;
  const neck = [0, -29];
  const bodyTf = (pt) => add(rot(pt, p.lean, [0, -3]), [0, p.bob]);

  // -------- body parts in local coordinates (rotated by lean as one group)
  const cloak = cloakPath(p);
  const capelet = (() => {
    const s = p.hemShift * 0.3;
    const f = p.hemFlare * 0.5;
    const pts = [
      [-3.6, -31.2],
      [-8.6, -27.4],
      [-11 - f, -21.6],
    ];
    const hemPts = [
      [-11.4 - f + s, -19.2],
      [-7.6 + s, -20.6],
      [-4.4 + s, -18.4],
      [-0.6 + s, -20],
      [3.2 + s, -18.2],
      [6.8 + s, -19.8],
      [10 + f + s, -18.8],
    ];
    const up = [
      [10.6 + f, -21.4],
      [8.6, -27.6],
      [4.2, -31.2],
    ];
    return `${curve(pts)}L${hemPts.map((q) => P(...q)).join('L')}L${P(...up[0])}${curve(up, false)}Z`;
  })();
  // front arm (sleeve + glove)
  const sh = p.shoulder;
  const hd = p.hand;
  const elbow = [lerp(sh[0], hd[0], 0.5) + 1.2, lerp(sh[1], hd[1], 0.5) + 0.8];
  const sleeve = taper([sh, elbow, hd], 5.2, 3.4);
  // scarf: band around the neck and a tail streaming back
  const sc = p.scarf;
  const scarfBand = `M-5.6 -27.4Q0 -30 5.8 -27.6L5.4 -24.4Q0 -26.6 -5.2 -24.2Z`;
  const tailEnd = [-12 - sc * 1.6, -21.4 - sc * 1.8];
  const tail = taper([[-4, -25.8], [-7.4, -24.8 - sc * 0.6], [tailEnd[0] + 2, tailEnd[1] + 0.6], tailEnd], 3.2, 1.6);
  const tail2 = taper([[-3.8, -25.2], [-6.4, -22.6], [-9 - sc * 0.8, -19.4 - sc]], 2.4, 1.2);

  // -------- head (rotated by p.head about the neck)
  const hc = [1, -38.4];
  const hood = blob([
    [hc[0] - 11.6, hc[1] + 1],
    [hc[0] - 9.6, hc[1] - 7.6],
    [hc[0] - 3, hc[1] - 11.4],
    [hc[0] + 4.6, hc[1] - 10.8],
    [hc[0] + 10.4, hc[1] - 6],
    [hc[0] + 12, hc[1] + 1.6],
    [hc[0] + 9.6, hc[1] + 8.2],
    [hc[0] + 3, hc[1] + 10.8],
    [hc[0] - 5, hc[1] + 10.2],
    [hc[0] - 10.2, hc[1] + 6.6],
  ]);
  // the floppy hood point, falling back with a small brass bead
  const tipEnd = [-15.6 - p.scarf * 0.4, -38.6 + p.scarf * 0.3];
  const hoodTip = `M${P(-7.2, -48.2)}C${P(-11.4, -48.6)} ${P(-15.2, -45.6)} ${P(...tipEnd)}C${P(-13.4, -40.4)} ${P(-11.6, -41.2)} ${P(-9.6, -42.4)}Z`;
  const fc = p.faceCentre ? [3.2, -37.2] : [4.8, -37];
  const opening = ell(fc[0] - 0.3, fc[1] + 0.1, 7.6, 8.2, L.lining);
  const shade = ell(fc[0] - 0.2, fc[1] + 0.2, 6.7, 7.4, '#0B1424');
  const face = ell(fc[0] + 0.2, fc[1] + 0.4, 5.5, 6.1, L.face);
  let head = '';
  const sid = `lumen-${name}`;
  head += `<use href="#${sid}-tip" fill="${L.capeletDeep}"/>`;
  head += circ(tipEnd[0] + 0.2, tipEnd[1] + 0.5, 1.15, C.brass);
  head += `<use href="#${sid}-hood" fill="${L.capelet}"/>`;
  // hood folds and a top-lit rim
  head += strokeEl(`M${P(hc[0] - 9.5, hc[1] - 4)}Q${P(hc[0] - 4, hc[1] - 11)} ${P(hc[0] + 5, hc[1] - 10.2)}`, L.rim, 0.9, op(0.55));
  head += strokeEl(`M${P(hc[0] - 6, hc[1] + 7)}Q${P(hc[0] - 8, hc[1])} ${P(hc[0] - 5.5, hc[1] - 6)}`, L.capeletDeep, 1, op(0.8));
  head += opening + shade + face;
  // face shading on the side turned into the hood
  head += pathEl(
    `M${P(fc[0] - 5, fc[1] - 2.4)}Q${P(fc[0] - 6, fc[1] + 2.6)} ${P(fc[0] - 2.6, fc[1] + 5.8)}Q${P(fc[0] - 4.2, fc[1] + 1.6)} ${P(fc[0] - 3.2, fc[1] - 3.8)}Z`,
    L.faceShade,
  );
  // eyes
  if (p.happy) {
    head += strokeEl(
      `M${P(fc[0] - 2.7, fc[1] + 0.4)}q1.2 -1.9 2.4 0M${P(fc[0] + 1.3, fc[1] + 0.4)}q1.1 -1.8 2.2 0`,
      L.eye,
      0.95,
      ' stroke-linecap="round"',
    );
  } else if (p.faceCentre) {
    head += ell(fc[0] - 1.9, fc[1] + 0.2, 1.05, 1.65, L.eye) + ell(fc[0] + 2.1, fc[1] - 0.1, 1.15, 1.8, L.eye);
    head += circ(fc[0] - 1.6, fc[1] - 0.5, 0.35, C.ivory) + circ(fc[0] + 2.4, fc[1] - 0.8, 0.38, C.ivory);
  } else {
    head += ell(fc[0] - 1.4, fc[1] + 0.3, 0.95, 1.5, L.eye) + ell(fc[0] + 2.3, fc[1] + 0.3, 0.88, 1.42, L.eye);
    head += circ(fc[0] - 1.15, fc[1] - 0.35, 0.33, C.ivory) + circ(fc[0] + 2.5, fc[1] - 0.35, 0.3, C.ivory);
  }
  // a small etched mark on the brow of the mask
  head += strokeEl(`M${P(fc[0] + 0.5, fc[1] - 4.6)}v1.5`, C.teal, 0.7, ' stroke-linecap="round"');

  // -------- lantern
  let lanternC;
  let carry = '';
  if (p.torch) {
    carry += strokeEl(`M${P(...p.torch[0])}L${P(...p.torch[1])}`, L.rod, 1.4, ' stroke-linecap="round"');
    lanternC = p.lanternAt;
  } else {
    carry += strokeEl(curve(p.rod), L.rod, 1.3, ' stroke-linecap="round"');
    lanternC = add(p.hang, rot([0, 8.2], p.swing));
    carry += strokeEl(`M${P(...p.hang)}L${P(...add(p.hang, rot([0, 1.6], p.swing)))}`, '#2A1E16', 0.6);
  }
  const lanternG = `<use href="#gk-lantern"${tr(lanternC[0], lanternC[1], p.swing)}/>`;

  // -------- compose: rim layers (cut paper lit from the upper left, warm from the lantern), then the figure
  // each silhouette path is defined once and reused (rim copies and the figure itself) with nested <use>
  let body = `<defs><path id="${sid}-cloak" d="${cloak.d}"/><path id="${sid}-cape" d="${capelet}"/><path id="${sid}-arm" d="${sleeve}"/><path id="${sid}-hood" d="${hood}"/><path id="${sid}-tip" d="${hoodTip}"/>`;
  body += `<g id="${sid}-sil"><use href="#${sid}-cloak"/><use href="#${sid}-cape"/><use href="#${sid}-arm"/><g${tr(0, 0, p.head, neck)}><use href="#${sid}-hood"/><use href="#${sid}-tip"/></g></g></defs>`;
  body += `<use href="#${sid}-sil" fill="${L.rim}"${op(0.7)}${tr(-0.85, -0.75)}/>`;
  body += `<use href="#${sid}-sil" fill="${L.warm}"${op(0.4)}${tr(0.75, -0.2)}/>`;
  if (p.backArm) {
    const arm = taper(p.backArm, 4.4, 3.2);
    const hnd = p.backArm[2];
    body += g(pathEl(arm, L.rim) + circ(hnd[0], hnd[1], 1.9, L.rim), `${tr(-0.8, -0.7)}${op(0.7)}`);
    body += pathEl(arm, L.cloakDeep);
    body += circ(hnd[0], hnd[1], 1.9, L.glove);
  }
  body += pathEl(tail2, L.scarfDeep) + pathEl(tail, L.scarf);
  body += `<use href="#${sid}-cloak" fill="${L.cloak}"/>`;
  // folds
  const fold = (x0, y0, x1, y1, w) => taper([[x0, y0], [lerp(x0, x1, 0.5) + 0.6, lerp(y0, y1, 0.5)], [x1, y1]], 0.3, w);
  body += pathEl(fold(-3, -19, -5.6 + p.hemShift, -7.4, 2.6) + fold(3.4, -19, 4.2 + p.hemShift, -7.2, 2.2), L.fold, op(0.75));
  // back shadow side of the cloak
  body += pathEl(
    `M${P(-4, -29)}C${P(-9, -24)} ${P(-11.5, -15)} ${P(cloak.backSide[4][0] + 0.6, -7.4)}L${P(cloak.backSide[4][0] + 4.2, -7.4)}C${P(-8, -14)} ${P(-6.4, -22)} ${P(-2.6, -28)}Z`,
    L.cloakDeep,
    op(0.85),
  );
  // embroidered hem band
  const hemBand = cloak.hem.map(([x, y]) => [x, y - 2]);
  body += strokeEl(`M${P(cloak.backSide[4][0] + 0.8, cloak.backSide[4][1] - 2)}L${hemBand.map((q) => P(...q)).join('L')}L${P(cloak.frontSide[0][0] - 0.8, cloak.frontSide[0][1] - 2)}`, L.lining, 1.4, op(0.9));
  body += pathEl(starPath(hemBand.filter((_, i) => i % 2 === 0).map(([x, y]) => [x, y, 0.42])), C.ivory, op(0.75));
  body += `<use href="#${sid}-cape" fill="${L.capelet}"/>`;
  body += strokeEl(`M${P(-8.4, -27)}Q${P(-3, -31.6)} ${P(5, -30.6)}`, L.rim, 0.8, op(0.5));
  body += pathEl(`M${P(-9.6, -22)}Q${P(-6, -21)} ${P(-4.2, -18.8)}L${P(-7.4, -20.4)}Z`, L.capeletDeep, op(0.9));
  // a brass clasp
  body += pathEl(scarfBand, L.scarf) + strokeEl('M-4.8 -26.9Q0 -29.2 5 -27.1', '#D99A6C', 0.5, op(0.7));
  body += circ(3.2, -22.6, 1.05, C.brass) + circ(2.9, -22.9, 0.38, C.ivory, op(0.7));
  // lantern carry (behind the glove), sleeve, glove
  body += carry;
  body += `<use href="#${sid}-arm" fill="${L.cloakDeep}"/>`;
  body += strokeEl(`M${P(...sh)}Q${P(...add(elbow, [0, -1.4]))} ${P(...add(hd, [0, -1.6]))}`, L.rim, 0.6, op(0.45));
  body += circ(hd[0] + 0.3, hd[1] + 0.1, 1.9, L.glove) + strokeEl(`M${P(hd[0] - 1, hd[1] - 1.2)}q1 -0.8 2.2 0`, C.ivoryDim, 0.45, op(0.6));
  body += lanternG;
  body += g(head, tr(0, 0, p.head, neck));
  if (p.curl) {
    // a small floating curl of light by the tilted head (wondering)
    body += strokeEl('M13.6 -50.6q2.2 -2.8 4.6 -1.2q1.8 1.6 -0.4 3.4', C.paleGold, 0.8, ` stroke-linecap="round"${op(0.85)}`);
    body += circ(17.6, -45.2, 0.7, C.paleGold, op(0.85)) + circ(20.4, -54, 0.5, C.paleGold, op(0.6));
  }

  let out = contact(0, 0, 11.5, 2.4, 0.4);
  out += p.feet.map((f) => lumenBoot(f, p.bob)).join('');
  out += g(body, ` transform="translate(0 ${n1(p.bob)})rotate(${n1(p.lean)} 0 -3)"`);
  // anchor: lantern centre in symbol coordinates
  const anchor = bodyTf(lanternC);
  return { body: out, lantern: anchor };
}

// ------------------------------------------------------------------------------------------------ Hummer

const HUMMER_POSES = {
  sleep: { cy: -13, rx: 13.6, ry: 11, wing: 'fold', antenna: 'droop', eyes: 'closed', mouth: 'none', dim: true },
  awake: { cy: -16, rx: 13, ry: 12.4, wing: 'open', antenna: 'up', eyes: 'open', mouth: 'smile', dim: false },
  sing: { cy: -16.6, rx: 12.8, ry: 12.8, wing: 'up', antenna: 'up', eyes: 'sing', mouth: 'open', dim: false, curls: true },
};

function hummer(name) {
  const p = HUMMER_POSES[name];
  const dim = p.dim;
  const col = dim
    ? { body: '#34424F', bodyDeep: '#28333F', belly: '#5D6C72', wing: '#5E6E76', wingDeep: '#465260', mark: C.ivoryDim, mark2: '#8D9A98', rim: '#7E8E92', eye: '#121A26' }
    : { body: '#30586A', bodyDeep: '#22424F', belly: '#A6CBC0', wing: '#B3D1CA', wingDeep: '#6F9A96', mark: C.paleGold, mark2: C.tealWhite, rim: C.tealWhite, eye: '#0E1726' };
  const cy = p.cy;
  let out = contact(0, 0, 10, 2, dim ? 0.3 : 0.38);

  // moth wings: an upper and a lower wing on each side (behind the body; folded over it while asleep)
  const wingSet = (side) => {
    const angle = { fold: 34, open: -8, up: -38 }[p.wing];
    const sc = p.wing === 'fold' ? 0.66 : 1;
    const base = p.wing === 'fold' ? [side * 7.4, cy - 1] : [side * 7, cy - 4];
    const up = [[0, 0], [4, -5.6], [10.4, -9.2], [14.6, -7.4], [13.4, -2.2], [7, 1.4]];
    const lo = [[0, 1.6], [6.4, 2.2], [10, 6.2], [6.4, 8.6], [1.4, 5.4]];
    const T = (q) => {
      const r2 = rot([q[0] * sc, q[1] * sc], angle);
      return [base[0] + side * r2[0], base[1] + r2[1]];
    };
    let w = p.wing === 'fold' ? '' : pathEl(blob(lo.map(T)), col.wingDeep);
    w += pathEl(blob(up.map(T)), col.wing, op(dim ? 0.85 : 0.95));
    w += strokeEl(`M${P(...T([1, 0]))}L${P(...T([11.6, -6.6]))}M${P(...T([2, 0.4]))}L${P(...T([12, -2.6]))}`, col.wingDeep, 0.5, op(0.8));
    const eye = T([9.4, -4.4]);
    if (p.wing === 'fold') return w;
    w += `<circle cx="${n1(eye[0])}" cy="${n1(eye[1])}" r="${n1(1.7 * sc)}" fill="none" stroke="${col.mark}" stroke-width=".7"${op(dim ? 0.4 : 0.9)}/>`;
    w += circ(eye[0], eye[1], 0.55, col.mark2, op(dim ? 0.4 : 0.9));
    return w;
  };
  out += wingSet(-1) + wingSet(1);

  // feathery antennae: a lens-shaped plume on a thin stem
  const ant = (side) => {
    const a0 = [side * 2.4, cy - p.ry + 1.6];
    const dir = p.antenna === 'up' ? rad(-90 + side * 34) : rad(side > 0 ? 18 : 162);
    const stemEnd = [a0[0] + Math.cos(dir) * 3, a0[1] + Math.sin(dir) * 3];
    let a = strokeEl(`M${P(...a0)}L${P(...stemEnd)}`, col.bodyDeep, 0.9, ' stroke-linecap="round"');
    const bend = p.antenna === 'up' ? side * 0.35 : side * 0.5;
    a += pathEl(leaf(stemEnd[0], stemEnd[1], dir + bend, 8.4, 3.4), col.wing, op(dim ? 0.75 : 0.95));
    const tip = [stemEnd[0] + Math.cos(dir + bend) * 8.4, stemEnd[1] + Math.sin(dir + bend) * 8.4];
    let barbs = `M${P(...stemEnd)}L${P(...tip)}`;
    for (let k = 1; k < 5; k += 1) {
      const t = k / 5;
      const q = [lerp(stemEnd[0], tip[0], t), lerp(stemEnd[1], tip[1], t)];
      const nrm = dir + bend + Math.PI / 2;
      const l = 1.5 * Math.sin(t * Math.PI);
      barbs += `M${P(q[0] + Math.cos(nrm) * l, q[1] + Math.sin(nrm) * l)}L${P(q[0] - Math.cos(nrm) * l, q[1] - Math.sin(nrm) * l)}`;
    }
    a += strokeEl(barbs, col.wingDeep, 0.45, op(0.9));
    a += circ(tip[0], tip[1], 0.8, col.mark, op(dim ? 0.4 : 1));
    return a;
  };
  out += ant(-1) + ant(1);

  // fluffy body: scalloped outline with a lit rim copy offset to the upper left, a form shadow lower right
  const fluff = (rx, ry, n, cyy, phase = 0, depth = 0.93) => {
    const pts = [];
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + phase;
      const k = i % 2 ? depth : 1;
      pts.push([Math.cos(a) * rx * k, cyy + Math.sin(a) * ry * k]);
    }
    return blob(pts);
  };
  const bodyD = fluff(p.rx, p.ry, 26, cy);
  out += g(pathEl(bodyD, col.rim), `${tr(-0.8, -0.8)}${op(dim ? 0.35 : 0.6)}`);
  out += pathEl(bodyD, col.body);
  out += pathEl(
    `M${P(p.rx * 0.98, cy - 2)}Q${P(p.rx * 0.9, cy + p.ry * 0.9)} ${P(-p.rx * 0.2, cy + p.ry * 0.98)}Q${P(p.rx * 0.5, cy + p.ry * 0.5)} ${P(p.rx * 0.98, cy - 2)}Z`,
    col.bodyDeep,
    op(0.8),
  );
  // a top tuft
  out += pathEl(`M${P(-3.2, cy - p.ry + 1.4)}Q${P(-1.6, cy - p.ry - 3)} ${P(0.2, cy - p.ry - 2.6)}Q${P(-0.4, cy - p.ry - 1)} ${P(0.6, cy - p.ry)}Q${P(1.6, cy - p.ry - 2.4)} ${P(3.4, cy - p.ry - 1.6)}Q${P(2.4, cy - p.ry)} ${P(3, cy - p.ry + 1.4)}Z`, col.body);
  // a soft, unmarked belly patch (kept low and faint so it never reads as a muzzle)
  out += ell(0, cy + p.ry * 0.56, p.rx * 0.5, p.ry * 0.36, col.belly, op(dim ? 0.2 : 0.3));
  let rimFur = '';
  for (let i = 0; i < 9; i += 1) {
    const a = Math.PI * (1.08 + (i / 8) * 0.6);
    const x = Math.cos(a) * p.rx * 0.8;
    const y = cy + Math.sin(a) * p.ry * 0.8;
    rimFur += `M${P(x, y)}l${n1(Math.cos(a) * 1.8)} ${n1(Math.sin(a) * 1.8)}`;
  }
  out += strokeEl(rimFur, col.rim, 0.5, ` stroke-linecap="round"${op(dim ? 0.2 : 0.4)}`);
  // luminous mineral markings: a brow arc of dots, cheek crescents, a small constellation on the belly
  const mk = dim ? 0.35 : 1;
  out += pathEl(starPath([[-2.7, cy - 7.4, 0.7], [0, cy - 8.4, 0.9], [2.7, cy - 7.4, 0.7]]), col.mark, op(mk));
  out += strokeEl(`M${P(-9.4, cy + 0.4)}q1.2 1.6 3 1.4M${P(9.4, cy + 0.4)}q-1.2 1.6 -3 1.4`, col.mark2, 0.8, ` stroke-linecap="round"${op(mk * 0.9)}`);

  // eyes
  const ey = cy - 2.4;
  if (p.eyes === 'closed') {
    out += strokeEl(`M${P(-6.6, ey)}q1.8 1.7 3.6 0M${P(3, ey)}q1.8 1.7 3.6 0`, col.eye, 0.9, ' stroke-linecap="round"');
  } else {
    const ry = p.eyes === 'sing' ? 2.2 : 2.5;
    out += ell(-4.6, ey, 2.1, ry, col.eye) + ell(4.6, ey, 2.1, ry, col.eye);
    out += circ(-4, ey - 0.9, 0.8, C.ivory) + circ(5.2, ey - 0.9, 0.8, C.ivory);
    out += circ(-5.2, ey + 0.9, 0.35, C.ivory, op(0.6)) + circ(4, ey + 0.9, 0.35, C.ivory, op(0.6));
  }
  // mouth
  if (p.mouth === 'smile') out += strokeEl(`M${P(-1.1, cy + 1.4)}q1.1 1 2.2 0`, col.eye, 0.7, ' stroke-linecap="round"');
  if (p.mouth === 'open') out += ell(0, cy + 1.9, 1.3, 1.6, col.eye) + ell(0, cy + 2.6, 0.75, 0.6, '#3E6E6A');
  // feet
  out += ell(-4.2, -1.1, 2.2, 1.25, col.bodyDeep) + ell(4.2, -1.1, 2.2, 1.25, col.bodyDeep);
  if (p.curls) {
    out += strokeEl('M14.6 -26.4q2.6 -3.2 5.4 -1.4q2 1.8 -0.4 3.6q-1.6 0.8 -2 -0.8', C.tealWhite, 0.85, ` stroke-linecap="round"${op(0.9)}`);
    out += strokeEl('M-15.4 -29q-2.2 -2.6 -4.6 -1q-1.6 1.6 0.4 3', C.paleGold, 0.8, ` stroke-linecap="round"${op(0.85)}`);
    out += strokeEl('M17 -34.4q1.4 -1.6 3 -0.6', C.paleGold, 0.7, ` stroke-linecap="round"${op(0.7)}`);
    out += pathEl(starPath([[19.8, -20.4, 0.75], [-19.4, -23.6, 0.6], [12.6, -36.4, 0.55], [-13, -36, 0.5]]), C.tealWhite, op(0.85));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ islets

const ISLET_SEEDS = { 'islet-a': 701, 'islet-b': 702, 'islet-c': 703, 'islet-d': 704 };

function islet(id) {
  const r = mulberry32(ISLET_SEEDS[id]);
  const shape = {
    'islet-a': { depth: 92, tipT: 0.46, power: 1.35 },
    'islet-b': { depth: 98, tipT: 0.56, power: 1.55 },
    'islet-c': { depth: 80, tipT: 0.5, power: 1.25 },
    'islet-d': { depth: 100, tipT: 0.42, power: 1.6 },
  }[id];
  const isl = skyIsland(r, { cx: 0, cy: 0, rx: 58, ry: 13, lip: 5, roots: 7, rootLen: 0.7, bands: 2, mottleDiv: 22, grassDiv: 3.2, ...shape });
  let props = '';
  if (id === 'islet-a') props += fern(r, 42, -5, 18);
  if (id === 'islet-b') {
    props += contact(-43, -4, 8, 2, 0.3) + pathEl('M-50 -3.4Q-51 -9 -46 -11.4Q-40 -12.4 -37 -8.6Q-35.6 -5 -37.6 -3Z', '#2E3850');
    props += pathEl('M-49.4 -6Q-48 -10.4 -43.6 -11.2Q-46.8 -9 -47 -5.4Z', C.ivory, op(0.12));
    props += strokeEl('M-48.8 -4.6Q-44 -3.2 -38.4 -4.6', C.moss, 1.4, ` stroke-linecap="round"${op(0.8)}`);
  }
  let extra = '';
  if (id === 'islet-c') {
    // a hanging vine from the front lip
    const vx = 24;
    const pts = [[vx, isl.frontY(vx) + 3], [vx + 2, isl.frontY(vx) + 15], [vx - 1.5, isl.frontY(vx) + 27], [vx + 1, isl.frontY(vx) + 38]];
    extra += strokeEl(curve(pts), '#2F5A48', 1, op(0.95));
    let lv = '';
    for (let k = 1; k < 9; k += 1) {
      const t = k / 9;
      const y = lerp(pts[0][1], pts[3][1], t);
      lv += leaf(vx + Math.sin(t * 7) * 1.5, y, Math.PI / 2 + (k % 2 ? -0.9 : 0.9), range(r, 3, 4.6), 1.4);
    }
    extra += pathEl(lv, C.moss, op(0.9));
    extra += blossom(vx + 1, pts[3][1] + 1.6, 0.4, 20, C.sage, 0.9, B5);
    props += shrub(r, -44, -4, 9, 5, '#1F4A48', C.sage, B5);
  }
  if (id === 'islet-d') {
    props += blossom(-30, -8, 0.42, 10, C.apricot, 0.9, B5) + blossom(-26, -10, 0.34, 40, C.peach, 0.9, B5);
    props += strokeEl('M36 -6l-1 -6M38 -6l1.2 -5.4M40 -5.6l2.4 -4', '#A9D3B2', 0.9, ` stroke-linecap="round"${op(0.75)}`);
  }
  return isl.back + extra + isl.top + props + isl.front;
}

// ------------------------------------------------------------------------------------------------ chord stones

const STONE_FACE = { x: 0, y: -30, w: 24, h: 22 };

const STONE = { body: '#34405A', lit: '#43506C', shade: '#262F44', panel: '#4C5975', panelShade: '#1E2536' };

function chordStone(id) {
  const r = mulberry32({ 'stone-a': 801, 'stone-b': 802, 'stone-c': 803 }[id]);
  // weathered menhirs: broad feet, chipped cut-paper edges, each with its own crown
  const outline = {
    'stone-a': [[-16, 0], [-15.4, -20], [-15.2, -38], [-12.6, -47.4], [-6.8, -53.6], [0.6, -55.4], [8.4, -52], [13.6, -44], [14.8, -30], [15.2, -16], [16.6, 0]],
    'stone-b': [[-16.4, 0], [-15.6, -22], [-15.2, -44], [-12.4, -55.8], [-4, -54.6], [6, -51.2], [12.6, -47.4], [15, -38], [15.4, -16], [16.2, 0]],
    'stone-c': [[-16, 0], [-16.2, -24], [-15, -43], [-10.6, -51.8], [-4.4, -55.6], [-1, -50.4], [2.6, -50], [5.2, -55], [11, -51.4], [14.6, -42], [15.4, -20], [16.2, 0]],
  }[id];
  let out = contact(0, 0, 18.5, 3.6, 0.42);
  out += pathEl(poly(outline.map(([x, y]) => [x - 0.9, y - 0.8])), C.ivoryDim, op(0.4));
  out += pathEl(poly(outline), STONE.body);
  // lit left plane and shadowed right plane (cut facets)
  const left = outline.filter(([x, y]) => x < 0 && y > -50);
  out += pathEl(poly([...left, [-11.6, -46], [-12.4, -30], [-11.4, -14], [-12, 0]]), STONE.lit, op(0.9));
  const right = outline.filter(([x, y]) => x > 0 && y > -48);
  out += pathEl(poly([...right, [12.2, -2], [12.8, -14], [12, -26], [12.6, -38]]), STONE.shade, op(0.9));
  // chips: small dark notches on the edges
  let chips = '';
  for (let i = 0; i < 5; i += 1) {
    const side = i % 2 ? 1 : -1;
    const y = range(r, -46, -6);
    const x = side * 14.6;
    chips += `M${P(x + side * 1.2, y)}l${n1(-side * range(r, 1.6, 3))} ${n1(range(r, 0.8, 1.8))}l${n1(side * range(r, 1.6, 3))} ${n1(range(r, 0.6, 1.6))}Z`;
  }
  out += pathEl(chips, C.nightDeep, op(0.55));
  // top-lit crown edge
  const crownPts = outline.filter(([, y]) => y < -44);
  out += strokeEl(`M${crownPts.map((q) => P(q[0] + 0.2, q[1] + 0.8)).join('L')}`, C.ivory, 0.9, op(0.32));
  // a luminous mineral inset in the crown (sage / teal-white facets in a brass setting)
  const gy = id === 'stone-b' ? -47.6 : -46.6;
  out += `<path d="M0 ${n1(gy - 5)}L3.6 ${n1(gy)}L0 ${n1(gy + 4.6)}L-3.6 ${n1(gy)}Z" fill="${C.brass}"${op(0.75)}/>`;
  out += pathEl(`M0 ${n1(gy - 4)}L2.7 ${n1(gy)}L0 ${n1(gy + 3.6)}L-2.7 ${n1(gy)}Z`, '#5E8F8C');
  out += pathEl(`M0 ${n1(gy - 4)}L-2.7 ${n1(gy)}L0 ${n1(gy + 0.6)}Z`, C.tealWhite, op(0.9));
  out += pathEl(`M0 ${n1(gy + 0.6)}L2.7 ${n1(gy)}L0 ${n1(gy + 3.6)}Z`, C.teal, op(0.9));
  out += circ(-1, gy - 1.6, 0.45, C.ivory, op(0.9));
  // the smooth face panel (no marks inside: the UI writes the chord name here)
  const { x: fx, y: fy, w: fw, h: fh } = STONE_FACE;
  const panel = blob([
    [fx - fw / 2, fy - fh / 2 + 2.2],
    [fx - fw / 4, fy - fh / 2 - 0.3],
    [fx + fw / 4, fy - fh / 2 - 0.1],
    [fx + fw / 2, fy - fh / 2 + 2.4],
    [fx + fw / 2 + 0.3, fy + fh / 2 - 2.2],
    [fx + fw / 4, fy + fh / 2 + 0.3],
    [fx - fw / 4, fy + fh / 2 + 0.2],
    [fx - fw / 2 - 0.2, fy + fh / 2 - 2.2],
  ]);
  out += g(pathEl(panel, STONE.panelShade), tr(0.7, 0.9));
  out += pathEl(panel, STONE.panel);
  out += strokeEl(`M${P(fx - fw / 2 + 1, fy - fh / 2 + 1.6)}Q${P(fx, fy - fh / 2 - 1.4)} ${P(fx + fw / 2 - 1, fy - fh / 2 + 1.6)}`, C.ivory, 0.5, op(0.3));
  // etched frame and astronomical linework around the panel (fine ivory strokes)
  let etch = '';
  etch += `M${P(-9, fy - fh / 2 - 2)}Q${P(-5, fy - fh / 2 - 6.4)} ${P(-4.4, fy - fh / 2 - 9.6)}M${P(9, fy - fh / 2 - 2)}Q${P(5, fy - fh / 2 - 6.4)} ${P(4.4, fy - fh / 2 - 9.6)}`;
  etch += `M${P(-10, fy + fh / 2 + 2.6)}H10`;
  for (let x = -8; x <= 8; x += 4) etch += `M${P(x, fy + fh / 2 + 2.6)}v1.2`;
  // each crown carries its own carved emblem: a ringed sun, a crescent, a star
  const ey = -10.6;
  if (id === 'stone-a') etch += `M${P(-3.2, ey)}a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M${P(-5.6, ey + 1.6)}Q${P(0, ey - 1.2)} ${P(5.6, ey - 1.8)}`;
  if (id === 'stone-b') etch += `M${P(-3.6, ey - 1.6)}a3.6 3.6 0 1 0 4.6 -3.4a2.8 2.8 0 1 1 -4.6 3.4M${P(4.6, ey + 2.4)}h3M${P(6.1, ey + 0.9)}v3`;
  if (id === 'stone-c') etch += `M${P(0, ey - 4.2)}L${P(1, ey - 1)}L${P(4.2, ey)}L${P(1, ey + 1)}L${P(0, ey + 4.2)}L${P(-1, ey + 1)}L${P(-4.2, ey)}L${P(-1, ey - 1)}Z`;
  out += strokeEl(etch, C.ivory, 0.5, op(0.38));
  out += strokeEl(`M${P(-12.6, -24)}A13 13 0 0 0 ${P(-11, -6)}M${P(12.6, -36)}A13 13 0 0 1 ${P(12, -22)}`, C.ivory, 0.4, ` stroke-dasharray="1 1.6"${op(0.3)}`);
  out += pathEl(starPath([[-4.4, fy - fh / 2 - 9.8, 0.5], [4.4, fy - fh / 2 - 9.8, 0.5]]), C.paleGold, op(0.6));
  // lichen
  let lichen = '';
  for (let i = 0; i < 7; i += 1) {
    const x = range(r, -13, 13);
    const y = range(r, -52, -6);
    if (Math.abs(x) < 13.5 && y > fy - fh / 2 - 2 && y < fy + fh / 2 + 2) continue;
    lichen += `M${P(x - 0.8, y)}a0.8 0.6 0 1 0 1.6 0a0.8 0.6 0 1 0 -1.6 0`;
  }
  if (lichen) out += pathEl(lichen, C.sage, op(0.35));
  // weathering cracks
  let cracks = '';
  for (let i = 0; i < 3; i += 1) {
    const side = i % 2 ? 1 : -1;
    const x = side * range(r, 13, 14.5);
    const y = range(r, -44, -8);
    cracks += `M${P(x, y)}l${n1(-side * range(r, 2, 3.4))} ${n1(range(r, 1, 3))}l${n1(-side * range(r, 0.6, 1.4))} ${n1(range(r, 1, 2.4))}`;
  }
  out += strokeEl(cracks, C.nightDeep, 0.6, op(0.7));
  // moss at the base and on the crown
  // moss climbing the left foot, pebbles at the right
  const mossBase = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const x = lerp(-17.5, 9, t);
    const h = (1 - t) ** 1.4 * range(r, 7, 12) + 1.6 + (i % 3 === 0 ? range(r, 0.6, 2.4) : 0);
    mossBase.push([x, -h]);
  }
  out += pathEl(`${curve(mossBase)}L9 1.2Q-4 2.6 -17.5 1.4Z`, '#3F6E55');
  out += strokeEl(curve(mossBase.slice(0, 8).map(([x, y]) => [x, y + 0.4])), '#8DBB9A', 0.7, op(0.55));
  out += ell(12.6, -0.4, 3.4, 1.9, '#2A3242') + ell(16.4, 0.4, 2.2, 1.3, '#323B4C');
  out += strokeEl('M10.4 -1.4Q12.6 -2.6 14.8 -1.6', C.ivory, 0.5, op(0.25));
  let tufts = '';
  for (let i = 0; i < 9; i += 1) tufts += `M${P(range(r, -17, 8), 0.8)}l${n1(range(r, -1.2, 1.2))} ${n1(-range(r, 3, 6))}`;
  out += strokeEl(tufts, '#A9D3B2', 0.7, ` stroke-linecap="round"${op(0.6)}`);
  out += strokeEl(curve(crownPts.slice(0, 4).map(([x, y]) => [x + 0.8, y + 1.3])), C.moss, 2.4, ` stroke-linecap="round"${op(0.8)}`);
  let drip = '';
  for (let i = 0; i < 3; i += 1) drip += leaf(crownPts[1][0] + 1 + i * 2.2, crownPts[1][1] + 2, Math.PI / 2 + range(r, -0.3, 0.3), range(r, 2.4, 4.4), 1.2);
  out += pathEl(drip, C.moss, op(0.7));
  out += blossom(-13, -4.4, 0.38, 15, C.sage, 0.9, B5) + blossom(-8.6, -2.2, 0.3, 50, C.ivory, 0.85, B5);
  return out;
}

// ------------------------------------------------------------------------------------------------ lantern post

const LANTERN_POST_GLASS = { x: 0, y: -60 };

function lanternPost() {
  const iron = '#231C1A';
  let out = contact(0, 0, 8, 1.8, 0.4);
  // stone footing
  out += pathEl('M-5.4 0L-4.4 -4.4H4.4L5.4 0Z', '#2E3850') + strokeEl('M-4.4 -4.2H4.4', C.ivory, 0.5, op(0.25));
  // post with a brass collar and a lyre-shaped crown (the lantern hangs inside the lyre)
  out += pathEl('M-1.3 -4.4V-45H1.3V-4.4Z', iron);
  out += strokeEl('M-0.7 -6V-44', C.ivoryDim, 0.4, op(0.35));
  out += pathEl('M-2.2 -21.4H2.2V-19.2H-2.2Z', C.brass, op(0.85));
  out += pathEl('M-1.9 -46.6H1.9L1.3 -44.6H-1.3Z', C.brass, op(0.8));
  const lyre = 'M0 -46C-11 -48 -11.4 -60 -7.6 -68C-5.2 -73 -2.4 -75.6 0 -76C2.4 -75.6 5.2 -73 7.6 -68C11.4 -60 11 -48 0 -46';
  out += strokeEl(lyre, iron, 1.7, ' stroke-linecap="round"');
  out += strokeEl('M-8.8 -52C-10.4 -58 -9.4 -64 -7 -68.6', C.brass, 0.5, op(0.6));
  out += circ(0, -76.4, 1.3, C.brass) + circ(-9.7, -56, 0.8, C.brass, op(0.8)) + circ(9.7, -56, 0.8, C.brass, op(0.8));
  // hook and lantern (unlit: dark glass, faint brass rim)
  out += strokeEl('M0 -75.4V-71.2', iron, 0.8);
  const ly = LANTERN_POST_GLASS.y;
  out += pathEl(`M-2.6 ${ly - 10.6}H2.6L5 ${ly - 7.2}H-5Z`, '#3A2A1C') + strokeEl(`M-4.4 ${ly - 7.4}H4.4`, C.brass, 0.6, op(0.7));
  out += pathEl(`M-4.4 ${ly - 7.2}H4.4L4 ${ly + 6.6}Q4 ${ly + 7.4} 3.2 ${ly + 7.4}H-3.2Q-4 ${ly + 7.4} -4 ${ly + 6.6}Z`, '#1A2433');
  out += pathEl(`M-3.2 ${ly - 6}H-1.4V${ly + 6.2}H-3.2Z`, C.paleGold, op(0.1));
  out += strokeEl(`M-1.4 ${ly - 7.2}V${ly + 7.4}M1.4 ${ly - 7.2}V${ly + 7.4}`, '#6B4E2E', 0.6, op(0.85));
  out += strokeEl(`M-4.4 ${ly - 7.2}H4.4M-4 ${ly + 7.2}H4`, C.brass, 0.5, op(0.45));
  out += pathEl(`M-4.6 ${ly + 7.4}H4.6L3 ${ly + 9.6}H-3Z`, '#3A2A1C');
  out += circ(0, ly + 11, 0.9, '#3A2A1C');
  return out;
}

// ------------------------------------------------------------------------------------------------ runes

/** Six original string runes, drawn in currentColor so the UI can light them. Low E first. */
const RUNES = [
  // 0 "keel": a broad bowl resting on a line, with a dot above
  'M-7.5 4.5H7.5M-6 4.5Q-6 -3 0 -3Q6 -3 6 4.5M0 -7.6V-7.4',
  // 1 "ford": two parallel slanted waves crossed by a short bar
  'M-7 -2Q-3.5 -6 0 -2T7 -2M-7 4Q-3.5 0 0 4T7 4M0 -8V8',
  // 2 "seed": a pointed oval with a stem through it and a foot tick
  'M0 -8Q6 -2 0 5Q-6 -2 0 -8ZM0 -10V9M-3 9H3',
  // 3 "span": a downward triangle under a low arc
  'M-6 -1H6L0 8ZM-8 -4Q0 -11 8 -4',
  // 4 "turn": a hook arc with two ticks
  'M-6 6V-1A6 6 0 0 1 6 -1V2M-3 -9L-1 -6M3 -9L1 -6',
  // 5 "spark": a four-point spark inside two broken arcs
  'M0 -6L1.4 -1.4L6 0L1.4 1.4L0 6L-1.4 1.4L-6 0L-1.4 -1.4ZM-8.5 -3A9 9 0 0 1 -3 -8.5M8.5 3A9 9 0 0 1 3 8.5',
];

function rune(i) {
  const d = RUNES[i];
  const dot = i === 0 ? '<circle cx="0" cy="-7.6" r="1.4" fill="currentColor"/>' : '';
  return `<path d="${d.replace('M0 -7.6V-7.4', '')}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>${dot}`;
}

// ------------------------------------------------------------------------------------------------ landmasses

const ARCH = { cx: 0, foot: 105, apexY: -235, t: 34 };

/** Six rune sockets along the arch's face, evenly spaced from the left foot over the apex to the right foot. */
function archSockets() {
  const R = ARCH.foot; // centreline radius (feet at ±105)
  const outerR = R + ARCH.t / 2;
  const cY = ARCH.apexY + outerR; // circle centre y
  const startY = -44; // lowest socket height on the legs (clear of the grass)
  const leg = startY - cY; // negative length? (startY is below cY)
  const legLen = Math.abs(leg);
  const arcLen = Math.PI * R;
  const total = 2 * legLen + arcLen;
  const pts = [];
  for (let i = 0; i < 6; i += 1) {
    const s = (i / 5) * total;
    if (s <= legLen) pts.push([-R, startY - s]);
    else if (s >= legLen + arcLen) pts.push([R, cY + (s - legLen - arcLen)]);
    else {
      const a = Math.PI + (s - legLen) / R;
      pts.push([Math.cos(a) * R, cY + Math.sin(a) * R]);
    }
  }
  return pts.map(([x, y]) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }));
}

function landArch() {
  const r = mulberry32(901);
  const isl = skyIsland(r, { cx: 0, cy: 0, rx: 240, ry: 46, depth: 150, lip: 9, tipT: 0.47, roots: 17, rootW: 1.2, rootLen: 0.8, grassDiv: 7, tuftDiv: 6, mottleDiv: 19, bands: 2, });
  let back = '';
  // left: a flowering tree and a ruined pillar behind it
  back += pathEl('M-232 -6V-58l6-6h16l5 6V-6Z', '#202838') + strokeEl('M-232 -58H-205', C.moss, 3, ` stroke-linecap="round"${op(0.7)}`);
  back += strokeEl('M-228 -42h20M-228 -24h20', C.ivory, 0.6, op(0.14));
  back += bloomTree(r, -160, -4, 176, { spread: 76, clusters: 7, bloom: [C.sage, C.ivory, C.peach], leafDensity: 2.5, leafScale: 1.75, bloomDensity: 0.3 });
  // the arch
  const R = ARCH.foot + ARCH.t / 2;
  const ax = -R;
  const ay = ARCH.apexY;
  const aw = 2 * R;
  const ah = -ay + 2;
  let arch = contact(-ARCH.foot, 4, 30, 7, 0.4) + contact(ARCH.foot, 4, 30, 7, 0.4);
  arch += pathEl(archShape(ax - 1.4, ay - 1.2, aw, ah, ARCH.t), C.ivoryDim, ` fill-rule="evenodd"${op(0.22)}`);
  arch += pathEl(archShape(ax, ay, aw, ah, ARCH.t), '#1E2636', ' fill-rule="evenodd"');
  arch += pathEl(archShape(ax + 4, ay + 4, aw - 8, ah - 4, 7), '#2A3346', ` fill-rule="evenodd"${op(0.75)}`);
  arch += strokeEl(archStones(ax, ay, aw, ah, ARCH.t, 10, 18), C.ivory, 0.8, op(0.16));
  // etched dial along the inner face
  const cY = ay + R;
  arch += strokeEl(`M${P(-R + ARCH.t + 3, cY)}A${n1(R - ARCH.t - 3)} ${n1(R - ARCH.t - 3)} 0 0 1 ${P(R - ARCH.t - 3, cY)}`, C.ivory, 1, op(0.2));
  let ticks = '';
  for (let a = 186; a <= 354; a += 6) {
    const p0 = [Math.cos(rad(a)) * (R - ARCH.t - 3), cY + Math.sin(rad(a)) * (R - ARCH.t - 3)];
    const p1 = [Math.cos(rad(a)) * (R - ARCH.t - (a % 18 === 0 ? 9 : 6)), cY + Math.sin(rad(a)) * (R - ARCH.t - (a % 18 === 0 ? 9 : 6))];
    ticks += `M${P(...p0)}L${P(...p1)}`;
  }
  arch += strokeEl(ticks, C.ivory, 0.7, op(0.18));
  // keystone
  arch += pathEl(`M-11 ${ay - 2}H11L7 ${ay + 30}H-7Z`, '#2E3850') + strokeEl(`M-11 ${ay - 2}H11L7 ${ay + 30}H-7Z`, C.ivory, 0.6, op(0.22));
  arch += strokeEl(`M-4 ${ay + 8}L0 ${ay + 4}L4 ${ay + 8}L0 ${ay + 12}Z`, C.paleGold, 0.6, op(0.4));
  // moss on the crown and the shoulders
  arch += strokeEl(`M${P(-R + 6, cY + 10)}A${n1(R - 6)} ${n1(R - 6)} 0 0 1 ${P(-R * 0.3, ay + 6)}`, C.moss, 7, ` stroke-linecap="round"${op(0.75)}`);
  arch += strokeEl(`M${P(R * 0.25, ay + 6)}A${n1(R - 6)} ${n1(R - 6)} 0 0 1 ${P(R * 0.75, cY - R * 0.62)}`, C.moss, 6, ` stroke-linecap="round"${op(0.7)}`);
  // rune sockets: recessed rings on the face
  const sockets = archSockets();
  for (const { x, y } of sockets) {
    arch += circ(x, y, 12.6, '#2E3850') + circ(x, y, 11, '#121A28') + circ(x + 0.8, y + 0.9, 9.6, '#0B1220');
    arch += `<circle cx="${n1(x)}" cy="${n1(y)}" r="12.6" fill="none" stroke="${C.brass}" stroke-width=".8"${op(0.45)}/>`;
    arch += strokeEl(`M${P(x - 9.4, y - 5.2)}A11 11 0 0 1 ${P(x + 5.2, y - 9.4)}`, C.ivory, 0.6, op(0.25));
  }
  // vines inside the opening (kept clear of the sockets)
  let vines = '';
  let vl = '';
  for (let i = 0; i < 7; i += 1) {
    const x = range(r, -60, 60);
    const y0 = cY - Math.sqrt(Math.max(0, (R - ARCH.t) ** 2 - x * x)) + 2;
    const len = range(r, 30, 100);
    vines += `M${P(x, y0)}q${n1(range(r, -8, 8))} ${n1(len / 2)} ${n1(range(r, -5, 5))} ${n1(len)}`;
    for (let k = 0; k < 4; k += 1) vl += leaf(x + range(r, -3, 3), y0 + (len * (k + 1)) / 5, Math.PI / 2 + range(r, -1, 1), range(r, 4, 7), 1.8);
  }
  arch += strokeEl(vines, '#2F5A48', 1.2) + pathEl(vl, C.moss, op(0.85));
  arch += blossomsGrouped(Array.from({ length: 8 }, (_, i) => [range(r, -70, 70), cY - R + ARCH.t + range(r, 6, 26), range(r, 0.6, 0.95), r() * 72, i % 3 ? C.sage : C.ivory, 0.9]));
  // grass and stones at the feet
  let ft = '';
  for (const fx of [-ARCH.foot, ARCH.foot]) for (let i = 0; i < 16; i += 1) ft += `M${P(fx + range(r, -22, 22), range(r, 0, 3))}l${n1(range(r, -2, 2))} ${n1(-range(r, 4, 9))}`;
  arch += strokeEl(ft, '#A9D3B2', 1, ` stroke-linecap="round"${op(0.6)}`);
  // right side: ferns, stones, a shrub
  let right = fern(r, 176, 6, 46) + shrub(r, 150, 26, 24, 13, '#1F4A48', C.sage, B5) + shrub(r, 214, 4, 18, 10, '#173D3B', C.ivory, B5);
  right += contact(-150, 30, 12, 3, 0.3) + pathEl('M-160 30Q-161 22 -154 19Q-146 18 -142 23Q-140 28 -143 31Z', '#2A3242') + strokeEl('M-158 24Q-153 20 -147 21', C.ivory, 0.6, op(0.2));
  const petals = blossomsGrouped(Array.from({ length: 12 }, (_, i) => [range(r, -200, 200), range(r, -8, 30), range(r, 0.32, 0.5), r() * 90, i % 2 ? C.sage : C.ivory, 0.7]));
  return { body: isl.back + isl.top + back + arch + right + petals + isl.front, sockets };
}

/** The great tree of Moss Hollow: a sculpted cradle of branches like island-moss.svg's tree, larger. */
function greatTree(r, x, baseY, s) {
  const X = (v) => x + (v - 196) * s;
  const Y = (v) => baseY + (v - 342) * s;
  const pt = ([a, b]) => [X(a), Y(b)];
  const trunk = taper([[196, 346], [190, 318], [199, 292], [192, 266], [196, 242]].map(pt), 24 * s, 10 * s);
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
  // roots flaring into the moss
  let wood = pathEl(trunk, BARK);
  for (const [pts, w0, w1] of branches) wood += pathEl(taper(pts.map(pt), w0 * s, w1 * s), BARK);
  let roots = '';
  for (const [dx, len] of [[-1, 30], [1, 34], [-0.4, 18], [0.6, 20]]) {
    roots += taper([[x + dx * 4, baseY - 6], [x + dx * len * 0.6, baseY - 1], [x + dx * len, baseY + 4 + Math.abs(dx) * 2]], 7 * s, 1);
  }
  wood += pathEl(roots, BARK);
  wood += strokeEl(`M${P(X(201), Y(338))}Q${P(X(197), Y(300))} ${P(X(202), Y(262))}`, BARK_LIT, 1.6, op(0.7));
  wood += strokeEl(`M${P(X(204), Y(340))}Q${P(X(206), Y(300))} ${P(X(203), Y(250))}`, '#8A6A4C', 0.8, op(0.45));
  const clusters = [
    [124, 218, 32], [270, 214, 32], [98, 182, 24], [294, 178, 24], [154, 250, 24], [238, 250, 24], [160, 124, 17],
    [232, 122, 17], [196, 270, 18], [118, 146, 15], [276, 144, 15], [142, 186, 16], [250, 184, 16], [196, 150, 14],
  ];
  const leafColors = ['#123234', '#173E3E', '#1F4A48', '#285E5B'];
  const leafSpecs = [];
  const blossoms = [];
  let masses = '';
  let rims = '';
  for (const [ccx, ccy, crad] of clusters) {
    const cx = X(ccx);
    const cy = Y(ccy);
    const rr = crad * s;
    const mass = [];
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const k = rr * range(r, 0.78, 1.02);
      mass.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k * 0.78]);
    }
    masses += blob(mass);
    rims += `M${P(cx - rr * 0.8, cy - rr * 0.35)}Q${P(cx, cy - rr * 1.05)} ${P(cx + rr * 0.8, cy - rr * 0.35)}`;
    const count = Math.round(crad * 1.05);
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rr;
      const lx = cx + Math.cos(a) * d;
      const ly = cy + Math.sin(a) * d * 0.8;
      const depth = (ly - (cy - rr)) / (2 * rr);
      const ci = Math.max(0, Math.min(3, Math.floor((1 - depth) * 4 + range(r, -0.6, 0.6))));
      leafSpecs.push({ x: lx, y: ly, angle: a + range(r, -0.6, 0.6), len: range(r, 13, 22) * s, width: range(r, 4.4, 6.4) * s, level: ci });
    }
    const bc = Math.round(crad * 0.32);
    for (let i = 0; i < bc; i += 1) {
      const a = -Math.PI / 2 + range(r, -1.6, 1.6);
      const d = range(r, 0.3, 1) * rr;
      blossoms.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, range(r, 0.7, 1.25) * s * 0.85, r() * 72, r()]);
    }
  }
  let out = wood + pathEl(masses, '#0E2628') + strokeEl(rims, C.moss, 1.2, op(0.45));
  const visible = keepVisibleLeaves(leafSpecs);
  out += leafColors
    .map((fill, i) => {
      const d = spatialOrder(visible.filter((l) => l.level === i))
        .map((l) => leaf(l.x, l.y, l.angle, l.len, l.width))
        .join('');
      return d ? pathEl(d, fill) : '';
    })
    .join('');
  const bloom = [C.sage, C.ivory, C.tealWhite];
  out += blossomsGrouped(blossoms.map(([bx, by, bs, rr, t]) => [bx, by, bs, rr, t < 0.55 ? bloom[0] : t < 0.85 ? bloom[1] : bloom[2], t < 0.85 ? 0.92 : 0.8]));
  return out;
}

const HUB_TREE_BASE = { x: 0, y: -20 };

function landHub() {
  const r = mulberry32(902);
  const isl = skyIsland(r, { cx: 0, cy: 0, rx: 340, ry: 70, depth: 170, lip: 11, tipT: 0.52, roots: 18, rootW: 1.4, rootLen: 0.8, grassDiv: 7, tuftDiv: 6, mottleDiv: 19, bands: 2, });
  let body = isl.back + isl.top;
  // a worn ring path around the tree
  body += `<ellipse cx="0" cy="-12" rx="150" ry="30" fill="none" stroke="#8DBB9A" stroke-width="7"${op(0.16)}/>`;
  body += `<ellipse cx="0" cy="-12" rx="150" ry="30" fill="none" stroke="${C.ivory}" stroke-width=".6" stroke-dasharray="2 7"${op(0.2)}/>`;
  // back left: a small ruin arch and stones; back right: shrubs
  const rx0 = -250;
  body += contact(rx0 + 22, -26, 34, 6, 0.35);
  body += pathEl(archShape(rx0, -84, 46, 58, 9), '#202838', ' fill-rule="evenodd"');
  body += strokeEl(archStones(rx0, -84, 46, 58, 9, 20, 12), C.ivory, 0.6, op(0.16));
  body += strokeEl(`M${rx0} -80q11 -8 23 -6t23 7`, C.moss, 4, ` stroke-linecap="round"${op(0.8)}`);
  body += shrub(r, 236, -36, 34, 18, '#1F4A48', C.sage, B5) + shrub(r, 280, -18, 24, 12, '#173D3B', C.ivory, B5);
  // the great tree
  body += contact(0, -18, 64, 12, 0.4);
  body += greatTree(r, HUB_TREE_BASE.x, HUB_TREE_BASE.y, 1.22);
  // ferns and stones in front
  body += fern(r, -180, 32, 52) + shrub(r, 200, 38, 26, 13, '#1F4A48', C.sage, B5) + shrub(r, -140, 44, 20, 10, '#173D3B', C.ivory, B5);
  body += contact(-96, 46, 12, 3, 0.3) + pathEl('M-106 46Q-107 38 -100 35Q-92 34 -88 39Q-86 44 -89 47Z', '#2A3242') + strokeEl('M-104 40Q-99 36 -93 37', C.ivory, 0.6, op(0.2));
  body += contact(118, 52, 9, 2.4, 0.3) + pathEl('M110 52Q110 46 115 44Q121 44 124 48Q125 51 123 53Z', '#2E3850');
  const petals = [];
  for (let i = 0; i < 20; i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.85;
    petals.push([Math.cos(a) * 300 * d, Math.sin(a) * 58 * d, range(r, 0.32, 0.5), r() * 90, i % 3 ? C.sage : C.ivory, 0.7]);
  }
  return body + blossomsGrouped(petals) + isl.front;
}

const LAND_LANTERN_CLIFFS = { left: { x: -200, y: 0 }, right: { x: 200, y: 0 } };

function landLantern() {
  const r = mulberry32(903);
  const lilac = {
    cap: ['#B4AEC0', '#9F98A8', '#857E92', '#5E5770', '#463F58'],
    earth: ['#2E2A3C', '#262236', '#1D1A2C', '#151322'],
    tuft: '#D2CCDC',
    rootFill: '#352A2A',
    blooms: [C.peach, C.ivory, C.apricot],
  };
  const L = skyIsland(r, { cx: -200, cy: 0, rx: 95, ry: 22, depth: 175, lip: 8, tipT: 0.58, power: 1.3, roots: 8, grassDiv: 4.4, tuftDiv: 4.6, bands: 2, ...lilac });
  const R = skyIsland(r, { cx: 200, cy: 0, rx: 95, ry: 22, depth: 170, lip: 8, tipT: 0.42, power: 1.3, roots: 8, grassDiv: 4.4, tuftDiv: 4.6, bands: 2, ...lilac });
  let body = L.back + R.back + L.top + R.top;
  // a ruined arch fragment behind the right tree, a stair of stones on the left
  body += pathEl(archShape(222, -112, 70, 110, 13), '#241F30', ' fill-rule="evenodd"') + strokeEl(archStones(222, -112, 70, 110, 13, 18, 14), C.ivory, 0.6, op(0.12));
  body += strokeEl('M222 -70q16 -10 35 -8t35 9', '#857E92', 3, ` stroke-linecap="round"${op(0.7)}`);
  body += bloomTree(r, -250, -4, 150, { spread: 70, clusters: 6, bloomDensity: 0.3, leafDensity: 2.5, leafScale: 1.95 });
  body += bloomTree(r, 250, -2, 138, { spread: 62, clusters: 6, bloomDensity: 0.3, leafDensity: 2.5, leafScale: 1.95 });
  // bridge abutments at the inner edges (the bridge itself is React)
  for (const side of [-1, 1]) {
    const x = side * 116;
    body += contact(x, 4, 14, 3.4, 0.35);
    body += pathEl(poly([[x - 11, 6], [x - 9, -4], [x - 3, -8], [x + 5, -7], [x + 10, -2], [x + 11, 6]]), '#2A2436');
    body += strokeEl(`M${P(x - 8, -3)}L${P(x - 2.4, -6.6)}L${P(x + 4.6, -6)}`, C.ivory, 0.6, op(0.22));
    body += strokeEl(`M${P(x - 6, 2)}H${n1(x + 7)}`, C.brass, 0.6, op(0.35));
  }
  body += stones(r, -170, 10, 2) + stones(r, 176, 12, 2);
  const petals = Array.from({ length: 12 }, (_, i) => [(i % 2 ? 1 : -1) * 200 + range(r, -80, 80), range(r, -14, 16), range(r, 0.32, 0.5), r() * 90, C.peach, 0.75]);
  return body + blossomsGrouped(petals) + L.front + R.front;
}

function stones(r, x, y, count) {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const sx = x + range(r, -16, 16);
    const rx = range(r, 3, 6);
    out += ell(sx, y + range(r, -1, 1), rx, rx * 0.5, '#2A3242') + strokeEl(`M${P(sx - rx * 0.6, y - rx * 0.25)}q${n1(rx * 0.6)} ${n1(-rx * 0.35)} ${n1(rx * 1.2)} 0`, C.ivory, 0.5, op(0.2));
  }
  return out;
}

function landFar() {
  const r = mulberry32(904);
  const isl = skyIsland(r, {
    cx: 0,
    cy: 0,
    rx: 170,
    ry: 18,
    depth: 108,
    lip: 5,
    tipT: 0.55,
    roots: 8,
    rootLen: 0.8,
    lite: true,
    samples: 16,
    bands: 2,
    tuftDiv: 9,
    cap: ['#4E5C6E', '#46546A', '#3C4A5E', '#2E3A4C', '#27324A'],
    earth: ['#1A2336', '#172032', '#141C2D', '#111827'],
    tuft: '#5E6E80',
    rootFill: '#1A2131',
    bloomCount: 0,
  });
  let body = isl.back + isl.top;
  // silhouettes: a tree, a spire and a small arch, flat and desaturated
  const sil = '#202A3E';
  body += pathEl(`M60 -2V-34l4-4h10l3 4V-2Z${archShape(-120, -56, 36, 56, 7)}`, sil, ' fill-rule="evenodd"');
  body += pathEl('M66 -38L69 -62L72 -38Z', sil);
  // a flowering tree as a silhouette: several canopy masses on a leaning trunk
  const canopy = [[-22, -64, 16], [-6, -80, 18], [14, -84, 17], [30, -70, 15], [6, -62, 16], [-30, -52, 10], [36, -54, 10]]
    .map(([x, y, rr]) => wobblyEllipse(r, x, y, rr, rr * 0.8, 12, 0.06))
    .join('');
  body += pathEl(`${canopy}${taper([[0, -1], [-2, -24], [3, -46], [6, -62]], 8, 3.4)}`, sil);
  body += strokeEl('M-34 -66Q-28 -80 -16 -82M-18 -92Q-4 -100 10 -100Q24 -100 32 -90M34 -80Q42 -76 44 -66', '#5E6E80', 1.2, ` stroke-linecap="round"${op(0.5)}`);
  body += strokeEl('M-120 -38A18 18 0 0 1 -84 -38', '#5E6E80', 1, op(0.4));
  return body + isl.front;
}

// ------------------------------------------------------------------------------------------------ mist, clouds, sky gate

function mistWisp() {
  const r = mulberry32(905);
  // long, thin translucent paper strands, overlapping, tapering at both ends
  const strand = (x0, x1, y, w, fill, o) => {
    const mid = (x0 + x1) / 2;
    const sag = range(r, -1.6, 1.6);
    return pathEl(`M${P(x0, y)}Q${P(mid - (x1 - x0) * 0.15, y - w + sag)} ${P(x1, y + sag * 0.5)}Q${P(mid + (x1 - x0) * 0.1, y + w * 0.7 + sag)} ${P(x0, y)}Z`, fill, op(o));
  };
  let out = '';
  out += strand(-56, 50, 3, 9, C.tealWhite, 0.07);
  out += strand(-44, 30, -1, 7, C.ivory, 0.09);
  out += strand(-20, 56, 4, 6, C.ivory, 0.08);
  out += strand(-50, 6, 6, 4.4, C.tealWhite, 0.1);
  out += strand(-8, 44, -4, 4.6, C.tealWhite, 0.1);
  out += strand(-30, 22, 1, 3.4, C.ivory, 0.12);
  out += strokeEl('M-46 1.6Q-16 -3.6 14 -0.6T52 0.4', C.ivory, 0.6, ` stroke-linecap="round"${op(0.22)}`);
  out += strokeEl('M-30 6.4Q-4 3.6 26 6', C.tealWhite, 0.5, ` stroke-linecap="round"${op(0.18)}`);
  return out;
}

function cloud(seed) {
  const r = mulberry32(seed);
  // a paper-cut cloud bank: three stacked layers of rounded billows of varied size under a dome, flat-bottomed, with a
  // top-lit rim on each billow; lighter at the back
  const layerD = (x0, x1, base, h, fill, o, ro) => {
    const span = x1 - x0;
    const widths = [];
    let total = 0;
    while (total < span) {
      const w = range(r, 0.13, 0.3) * span;
      widths.push(w);
      total += w;
    }
    const k = span / total;
    let x = x0;
    const envelope = (t) => base - h * Math.sin(Math.PI * t) ** 0.8;
    let y = base;
    let d = `M${P(x0, base + h * 0.25)}L${P(x0, base)}`;
    let rims = '';
    widths.forEach((w0, i) => {
      const w = w0 * k;
      const nx = x + w;
      const ny = i === widths.length - 1 ? base : envelope((nx - x0) / span) + range(r, -0.15, 0.15) * h;
      const ry = w * range(r, 0.3, 0.44);
      d += `A${n1(w / 2)} ${n1(ry)} 0 0 1 ${P(nx, ny)}`;
      const cxm = (x + nx) / 2;
      const top = (y + ny) / 2 - ry;
      rims += `M${P(cxm - w * 0.3, top + ry * 0.32)}Q${P(cxm - w * 0.12, top + ry * 0.02)} ${P(cxm + w * 0.14, top + ry * 0.06)}`;
      x = nx;
      y = ny;
    });
    d += `L${P(x1, base + h * 0.25)}Q${P(lerp(x0, x1, 0.5), base + h * 0.5)} ${P(x0, base + h * 0.25)}Z`;
    return pathEl(d, fill, op(o)) + strokeEl(rims, C.ivory, 1.1, ` stroke-linecap="round"${op(ro)}`);
  };
  let out = '';
  out += layerD(-130, 104, 8, 22, '#2E3B57', 0.6, 0.16);
  out += layerD(-96, 150, 18, 14, '#222E48', 0.85, 0.12);
  out += layerD(-156, 66, 26, 11, '#18223A', 0.95, 0.1);
  return out;
}

function skyGate() {
  const r = mulberry32(906);
  let out = '';
  for (const side of [-1, 1]) {
    const x = side * 19;
    out += contact(x, 0, 9, 2.2, 0.4);
    const pyl = [[x - 5.6, 0], [x - 4.2, -66], [x - 3, -70], [x + 3, -70], [x + 4.2, -66], [x + 5.6, 0]];
    out += pathEl(poly(pyl.map(([a, b]) => [a - 0.7, b - 0.6])), C.ivoryDim, op(0.3));
    out += pathEl(poly(pyl), '#2A3346');
    out += pathEl(poly([[x - 5.6, 0], [x - 4.2, -66], [x - 1.4, -68], [x - 1.8, 0]]), '#36415A', op(0.9));
    out += pathEl(poly([[x + 5.6, 0], [x + 4.2, -66], [x + 2.6, -67], [x + 3, 0]]), '#1E2536', op(0.9));
    // brass cap: a collar, a small dome and an orb finial
    out += pathEl(`M${P(x - 4.6, -70)}H${n1(x + 4.6)}L${P(x + 3.8, -72.6)}H${n1(x - 3.8)}Z`, C.brass);
    out += pathEl(`M${P(x - 3.4, -72.6)}Q${P(x, -80.4)} ${P(x + 3.4, -72.6)}Z`, '#A88343');
    out += circ(x, -82.2, 2, C.brass) + circ(x - 0.6, -82.8, 0.7, C.ivory, op(0.8));
    out += strokeEl(`M${P(x - 3, -73.4)}Q${P(x - 1.4, -77.6)} ${P(x + 0.4, -78.6)}`, C.ivory, 0.5, op(0.5));
    // etched bands and a column of small marks
    let et = `M${P(x - 4.4, -58)}H${n1(x + 4.4)}M${P(x - 4.6, -55.6)}H${n1(x + 4.6)}M${P(x - 5.2, -12)}H${n1(x + 5.2)}`;
    for (let k = 0; k < 4; k += 1) {
      const y = -48 + k * 9;
      const m = k % 2;
      et += m ? `M${P(x - 1.6, y)}L${P(x, y - 2.4)}L${P(x + 1.6, y)}` : `M${P(x, y - 2.6)}V${n1(y + 0.4)}M${P(x - 1.6, y - 1)}H${n1(x + 1.6)}`;
    }
    out += strokeEl(et, C.ivory, 0.5, op(0.3));
    out += circ(x, -64.4, 1.2, C.paleGold, op(0.55));
    // moss at the foot
    out += pathEl(`M${P(x - 7, 0.6)}Q${P(x - 6.4, -4.6)} ${P(x - 3, -3.2)}Q${P(x, -6)} ${P(x + 3.2, -3)}Q${P(x + 6.6, -4.2)} ${P(x + 7, 0.6)}Z`, '#3F6E55');
    let tf = '';
    for (let i = 0; i < 5; i += 1) tf += `M${P(x + range(r, -6, 6), 0.4)}l${n1(range(r, -1, 1))} ${n1(-range(r, 2.6, 5))}`;
    out += strokeEl(tf, '#A9D3B2', 0.7, ` stroke-linecap="round"${op(0.6)}`);
  }
  // a faint etched threshold between the posts
  out += strokeEl('M-13 -1.2Q0 1.4 13 -1.2', C.brass, 0.6, ` stroke-dasharray="1.6 2.4"${op(0.45)}`);
  return out;
}

// ------------------------------------------------------------------------------------------------ assemble

const VB = {
  lumen: '-32 -64 64 72',
  hummer: '-24 -40 48 48',
  islet: '-70 -24 140 140',
  stone: '-22 -60 44 64',
  lanternPost: '-14 -78 28 82',
  rune: '-12 -12 24 24',
  landArch: '-280 -300 560 520',
  landHub: '-380 -330 760 600',
  landLantern: '-320 -200 640 460',
  landFar: '-200 -120 400 260',
  mist: '-60 -16 120 32',
  cloud: '-160 -40 320 80',
  skyGate: '-30 -90 60 96',
};

const lumens = Object.fromEntries(Object.keys(LUMEN_POSES).map((k) => [k, lumen(k)]));
const arch = landArch();

/** [id, viewBox key, body, sheet label] in sheet order. */
const SYMBOLS = [
  ...Object.keys(LUMEN_POSES).map((k) => [`lumen-${k}`, 'lumen', lumens[k].body, `Lumen: ${k}`]),
  ...Object.keys(HUMMER_POSES).map((k) => [`hummer-${k}`, 'hummer', hummer(k), `Hummer: ${k}`]),
  ...Object.keys(ISLET_SEEDS).map((k) => [k, 'islet', islet(k), `Islet ${k.slice(-1).toUpperCase()}`]),
  ...['stone-a', 'stone-b', 'stone-c'].map((k) => [k, 'stone', chordStone(k), `Chord stone ${k.slice(-1).toUpperCase()}`]),
  ['lantern-post', 'lanternPost', lanternPost(), 'Lantern post (unlit)'],
  ...RUNES.map((_, i) => [`rune-${i}`, 'rune', rune(i), `Rune ${i} (string ${['low E', 'A', 'D', 'G', 'B', 'high E'][i]})`]),
  ['land-arch', 'landArch', arch.body, 'The Listening Arch'],
  ['land-hub', 'landHub', landHub(), 'Moss Hollow (hub)'],
  ['land-lantern', 'landLantern', landLantern(), 'Lantern Bridge (two cliffs)'],
  ['land-far', 'landFar', landFar(), 'Distant island'],
  ['mist-wisp', 'mist', mistWisp(), 'Mist wisp'],
  ['cloud-a', 'cloud', cloud(907), 'Cloud bank A'],
  ['cloud-b', 'cloud', cloud(908), 'Cloud bank B'],
  ['sky-gate', 'skyGate', skyGate(), 'Sky gate'],
];

// shared motifs: the blossom, and Lumen's boot and hand lantern (identical in every pose)
const sharedDefs = `${blossomSymbol(B5)}<g id="gk-boot">${LUMEN_BOOT}</g><g id="gk-lantern">${handLantern(1, true)}</g>`;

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

/**
 * Runtime sprite. Each symbol is optimized on its own so the large landmasses (seen at about 1 px per unit) can use a
 * coarser coordinate grid than the characters; the blossom variants each one needs are renamed per symbol and
 * collected into the shared <defs>.
 */
const GRID = { lumen: 0.1, hummer: 0.1, rune: 0.1, stone: 0.1, lanternPost: 0.1, skyGate: 0.1, mist: 0.2, islet: 0.2, cloud: 0.5, landFar: 0.5, landArch: 0.5, landHub: 0.5, landLantern: 0.5 };
const variants = new Map(); // shared transform -> global variant id
const runtimeSymbols = SYMBOLS.map(([id, vb, body]) => {
  const mini = `<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedDefs}</defs><symbol id="${id}" viewBox="${VB[vb]}" overflow="visible">${body}</symbol></svg>`;
  const o = inlineUseClasses(optimizeSvg(mini, { grid: GRID[vb], smooth: GRID[vb] >= 0.5 ? 0.4 : 0.15, rotStep: 36, scaleStep: 1.14 }));
  const local = new Map();
  for (const v of /<defs>([\s\S]*?)<\/defs>/.exec(o)[1].matchAll(/<use id="([^"]+)" href="#[^"]+" transform="([^"]+)"\/>/g)) {
    if (!variants.has(v[2])) variants.set(v[2], `${B5}-${variants.size.toString(36)}`);
    local.set(v[1], variants.get(v[2]));
  }
  return /<symbol[\s\S]*<\/symbol>/.exec(o)[0].replace(/href="#([^"]+)"/g, (m, ref) => (local.has(ref) ? `href="#${local.get(ref)}"` : m));
});
const variantDefs = [...variants].map(([t, vid]) => `<use id="${vid}" href="#${B5}" transform="${t}"/>`);
const sharedOpt = /<defs>([\s\S]*?)<\/defs>/.exec(optimizeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedDefs}</defs></svg>`))[1];
const runtime = `<svg xmlns="http://www.w3.org/2000/svg"><defs>${sharedOpt}${variantDefs.join('')}</defs>${runtimeSymbols.join('')}</svg>\n`;

// editable master: a labelled sheet, one Inkscape layer per piece with its viewBox as a dashed guide
function sheet() {
  const cells = [];
  let x = 40;
  let y = 60;
  let rowH = 0;
  const W = 2000;
  for (const [id, vb, body, label] of SYMBOLS) {
    const [vx, vy, vw, vh] = VB[vb].split(' ').map(Number);
    const scale = vw < 100 ? 3 : 1;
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
    const text = `<text x="${x + 20}" y="${y + 22}" fill="${C.ivory}" font-family="Inter, sans-serif" font-size="13">${label}</text><text x="${x + 20}" y="${y + 38}" fill="${C.ivoryDim}" font-family="Inter, sans-serif" font-size="10.5">#${id} · viewBox ${VB[vb]}${scale > 1 ? ` · shown ×${scale}` : ''}</text>`;
    const art = `<g transform="translate(${n1(ox)} ${n1(oy)}) scale(${scale})"${vb === 'rune' ? ` color="${C.ivory}"` : ''}>${guide}${body}</g>`;
    cells.push(`<g id="sheet-${id}" inkscape:groupmode="layer" inkscape:label="${label}">${text}${art}</g>`);
    x += cw;
    rowH = Math.max(rowH, ch);
  }
  const H = y + rowH + 40;
  return `<svg xmlns="http://www.w3.org/2000/svg"${NS} viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${sharedDefs}</defs><rect width="${W}" height="${H}" fill="${C.night}"/><text x="40" y="36" fill="${C.ivory}" font-family="Cormorant Garamond, serif" font-size="24">Harmonia game kit (G1): symbols of public/art/game-kit.svg. Origins are marked in brass; dashed frames are the symbol viewBoxes.</text>${cells.join('')}</svg>\n`;
}

// anchors
const r1 = (v) => Math.round(v * 10) / 10;
const pt = ([x, y]) => `{ x: ${r1(x)}, y: ${r1(y)} }`;
const anchorsTs = `// GENERATED by scripts/art/game-art.mjs — do not edit. Coordinates are in each symbol's own units (origin as documented
// in the sprite contract; y grows downward). Re-run \`node scripts/art/game-art.mjs .\` after changing the art.

export type KitPoint = { readonly x: number; readonly y: number };

export type LumenPose = 'idle' | 'walk-a' | 'walk-b' | 'flare' | 'tilt';

/** Centre of the lantern glass in each Lumen pose (symbol viewBox ${VB.lumen}); the UI draws the glow here. */
export const LUMEN_LANTERN: Readonly<Record<LumenPose, KitPoint>> = {
${Object.keys(LUMEN_POSES)
  .map((k) => `  ${k.includes('-') ? `'${k}'` : k}: ${pt(lumens[k].lantern)},`)
  .join('\n')}
};

/** Glass centre of the unlit lantern on \`lantern-post\` (viewBox ${VB.lanternPost}). */
export const LANTERN_POST_GLASS = ${pt([LANTERN_POST_GLASS.x, LANTERN_POST_GLASS.y])} as const;

/** Centres of the six empty rune sockets on \`land-arch\`'s arch (radius ${11}), low E (left, lowest) to high E (right). */
export const ARCH_RUNE_SOCKETS: readonly KitPoint[] = [
${arch.sockets.map((s) => `  ${pt([s.x, s.y])},`).join('\n')}
];
export const ARCH_RUNE_SOCKET_RADIUS = 11;

/** Top-surface centres of the two cliffs of \`land-lantern\`; the bridge spans the gap between them. */
export const LAND_LANTERN_CLIFFS = { left: ${pt([LAND_LANTERN_CLIFFS.left.x, LAND_LANTERN_CLIFFS.left.y])}, right: ${pt([LAND_LANTERN_CLIFFS.right.x, LAND_LANTERN_CLIFFS.right.y])} } as const;

/** The smooth face panel on every chord stone (centre x, y; width, height), kept free of marks for the chord name. */
export const STONE_FACE = { x: ${STONE_FACE.x}, y: ${STONE_FACE.y}, w: ${STONE_FACE.w}, h: ${STONE_FACE.h} } as const;

/** Body centre of the Hummer (awake / sing; the sleeping Hummer sits 3 units lower). */
export const HUMMER_GLOW = { x: 0, y: ${HUMMER_POSES.awake.cy} } as const;

/** Walkable top ellipses (centre and radii, symbol units). */
export const ISLET_TOP = { x: 0, y: 0, rx: 58, ry: 13 } as const;
export const LAND_ARCH_TOP = { x: 0, y: 0, rx: 240, ry: 46 } as const;
export const LAND_HUB_TOP = { x: 0, y: 0, rx: 340, ry: 70 } as const;
export const LAND_LANTERN_TOPS = { left: { x: -200, y: 0, rx: 95, ry: 22 }, right: { x: 200, y: 0, rx: 95, ry: 22 } } as const;
/** Base of the great tree's trunk on \`land-hub\`. */
export const HUB_TREE_BASE = ${pt([HUB_TREE_BASE.x, HUB_TREE_BASE.y])} as const;

export const KIT_VIEWBOX = { ${Object.entries(VB)
  .map(([k, v]) => `${k}: '${v}'`)
  .join(', ')} } as const;

/** Every symbol id in public/art/game-kit.svg. */
export const KIT_SYMBOLS = [
${SYMBOLS.map(([id]) => `  '${id}',`).join('\n')}
] as const;
export type KitSymbol = (typeof KIT_SYMBOLS)[number];
`;

function write(rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  console.log(`${rel.padEnd(40)} ${(Buffer.byteLength(content) / 1024).toFixed(1)} KiB`);
}

write('public/art/game-kit.svg', runtime);
write('art/game-kit.svg', sheet());
write('src/ui/game/kitAnchors.generated.ts', anchorsTs);
