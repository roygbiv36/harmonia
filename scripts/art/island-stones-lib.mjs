// Shared helpers for the G3 island art (island-stones.mjs, island-loom.mjs). The sky island, fern and small helpers
// are copied from scripts/art/game-art.mjs (G1 kit) so both islands share the kit's art language exactly; that script
// writes files when run, so it cannot be imported.
import { C, P, blob, blossom, blossomSymbol, curve, fbm, leaf, lerp, n1, poly, quadPoints, range, starPath, taper } from './journey-lib.mjs';

export const B5 = 'isl-b5';
export const BLOSSOM_DEF = blossomSymbol(B5);

export const rad = (d) => (d * Math.PI) / 180;
export const pathEl = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
export const strokeEl = (d, stroke, w, extra = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}"${extra}/>`;
export const op = (v) => ` opacity="${n1(v).replace(/^0\./, '.')}"`;
export const ell = (cx, cy, rx, ry, fill, extra = '') =>
  `<ellipse cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="${fill}"${extra}/>`;
export const circ = (cx, cy, r, fill, extra = '') => `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${fill}"${extra}/>`;
export const g = (body, attrs = '') => `<g${attrs}>${body}</g>`;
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

// ------------------------------------------------------------------------------------------------ sky island (3/4 view)

/**
 * A floating island seen slightly from above: an elliptical moss top you can stand on (centre cx, cy; radii rx, ry),
 * the moss layer's front lip, a faceted rock underside tapering to a point `depth` below the front edge, strata and
 * hanging roots. No gradients or clip paths: strata are clipped by construction (the underside is x-monotone).
 * Returns { back, top, front, frontY } so props can be layered between the surface and the front tufts.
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
export const blossomsGrouped = (list) =>
  [...list]
    .sort((a, b) => (a[4] === b[4] ? a[5] - b[5] || a[1] - b[1] : a[4] < b[4] ? -1 : 1))
    .map((b) => blossom(b[0], b[1], b[2], b[3], b[4], b[5], B5))
    .join('');

/**
 * A compact fern (journey-lib ferns, lighter): a fan of fronds with fewer, larger pinnae and a top-lit rim on one
 * frond. Rooted at (x, y), `s` long.
 */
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

