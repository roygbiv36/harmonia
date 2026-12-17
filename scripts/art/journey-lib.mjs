// Shared drawing helpers for the Journey art (atlas and discoveries). Same seeded, deterministic approach and the
// same palette as scripts/art/generate-art.mjs (R1/R2), so every scene reads as one world. No external assets.
import { keepVisibleLeaves, spatialOrder } from './occlusion.mjs';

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
export const P = (x, y) => `${n1(x)} ${n1(y)}`;
export const lerp = (a, b, t) => a + (b - a) * t;
export const range = (r, a, b) => a + (b - a) * r();

export function smoothNoise(rand, count) {
  const pts = Array.from({ length: count + 2 }, () => rand() * 2 - 1);
  return (t) => {
    const x = Math.max(0, Math.min(1, t)) * count;
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return pts[i] + (pts[i + 1] - pts[i]) * s;
  };
}

export function fbm(rand, octaves, base) {
  const layers = Array.from({ length: octaves }, (_, o) => smoothNoise(rand, base * 2 ** o));
  const norm = layers.reduce((s, _, o) => s + 1 / 2 ** o, 0);
  return (t) => layers.reduce((sum, fn, o) => sum + fn(t) / 2 ** o, 0) / norm;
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

/** Closed smooth shape through points. */
export function blob(points) {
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

/** Straight-edged polygon (cut paper). */
export const poly = (pts) => `M${pts.map((p) => P(...p)).join('L')}Z`;

/** A silhouette ridge: { fill, edge, pts }. */
export function ridge({ x0, x1, y, amp, rand, base = 5, octaves = 4, step = 10, bottom = 1000, peaks = [], smooth = false }) {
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
export function leaf(x, y, angle, len, width) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const tip = [x + ca * len, y + sa * len];
  const mid = [x + ca * len * 0.45, y + sa * len * 0.45];
  const nx = -sa * width;
  const ny = ca * width;
  return `M${P(x, y)}Q${P(mid[0] + nx, mid[1] + ny)} ${P(...tip)}Q${P(mid[0] - nx, mid[1] - ny)} ${P(x, y)}Z`;
}

/** Tapered stroke along a polyline as a filled shape (branches, roots, fronds). */
export function taper(points, w0, w1) {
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
export function quadPoints(a, c, b, n) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [lerp(lerp(a[0], c[0], t), lerp(c[0], b[0], t), t), lerp(lerp(a[1], c[1], t), lerp(c[1], b[1], t), t)];
  });
}

export function starPath(stars) {
  return stars
    .map(([x, y, r]) => `M${P(x - r, y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0`)
    .join('');
}

export function sparkle(x, y, s) {
  return `M${P(x, y - s)}Q${P(x + s * 0.12, y - s * 0.12)} ${P(x + s, y)}Q${P(x + s * 0.12, y + s * 0.12)} ${P(x, y + s)}Q${P(x - s * 0.12, y + s * 0.12)} ${P(x - s, y)}Q${P(x - s * 0.12, y - s * 0.12)} ${P(x, y - s)}Z`;
}

/** A round-topped arch (outer minus inner, evenodd). */
export function archShape(x, y, w, h, t) {
  const R = w / 2;
  const ri = R - t;
  const outer = `M${P(x, y + h)}L${P(x, y + R)}A${n1(R)} ${n1(R)} 0 0 1 ${P(x + w, y + R)}L${P(x + w, y + h)}Z`;
  const inner = `M${P(x + t, y + h)}L${P(x + t, y + R)}A${n1(ri)} ${n1(ri)} 0 0 1 ${P(x + w - t, y + R)}L${P(x + w - t, y + h)}Z`;
  return outer + inner;
}

/** Stone joints of an arch (voussoirs and coursing). */
export function archStones(x, y, w, h, t, step = 15, course = 14) {
  let d = '';
  const R = w / 2;
  for (let a = 180; a <= 360; a += step) {
    const rad = (a * Math.PI) / 180;
    d += `M${P(x + R + Math.cos(rad) * (R - t), y + R + Math.sin(rad) * (R - t))}L${P(x + R + Math.cos(rad) * R, y + R + Math.sin(rad) * R)}`;
  }
  for (let yy = y + R + course; yy < y + h; yy += course) d += `M${P(x, yy)}h${n1(t)}M${P(x + w - t, yy)}h${n1(t)}`;
  return d;
}

export const svg = (w, h, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${extra}>${body}</svg>\n`;

export const layer = (id, label, body, extra = '') =>
  `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${label}"${extra}>${body}</g>`;

export const NS = ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"';

// ------------------------------------------------------------------------------------------------ palette (art bible)

export const C = {
  night: '#0B1424',
  nightDeep: '#070D18',
  indigo: '#1B2E4B',
  teal: '#2D6C6B',
  moss: '#5B8F72',
  amber: '#E6B86B',
  // blossoms and petals: rose / pink is reserved for feedback in the UI, so the art never uses it decoratively
  apricot: '#E3A27A',
  peach: '#F0C6A2',
  sage: '#CBDDC3',
  paleGold: '#E8D7A2',
  tealWhite: '#D2EAE5',
  lilacGrey: '#C9C1D9',
  ivory: '#F4E9D6',
  ivoryDim: '#C8BCA6',
  copper: '#B9774A',
  brass: '#C9A15A',
  bark: '#3E2C20',
  barkDark: '#2A1E16',
};

/**
 * One blossom (5 petals, 12 units across, centred on the origin) as a reusable group; colours come from the <use>.
 * `id` lets several sheets share one file.
 */
export const blossomSymbol = (id = 'b5') =>
  `<g id="${id}">${[0, 72, 144, 216, 288]
    .map((a) => `<ellipse cx="0" cy="-3" rx="2.1" ry="3.1" transform="rotate(${a})"/>`)
    .join('')}<circle r="1.1" fill="${C.amber}"/></g>`;

const n2 = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r).replace(/^(-?)0\./, '$1.');
};
const op = (v) => n1(v).replace(/^0\./, '.');

/** A blossom at (x, y), `s` times the 12-unit symbol, rotated `rot` degrees. */
export function blossom(x, y, s, rot, color, opacity = 1, id = 'b5') {
  const r = Math.round(rot) % 72; // five-fold symmetric: rotations repeat every 72°
  return `<use href="#${id}" fill="${color}" opacity="${op(opacity)}" transform="translate(${P(x, y)})${r ? `rotate(${r})` : ''}scale(${n2(s)})"/>`;
}

/** Blossoms [x, y, s, rot, color, opacity] in paint order (they overlap, so the order is kept as drawn). */
export function blossomRun(list, id = 'b5') {
  return list.map((b) => blossom(b[0], b[1], b[2], b[3], b[4], b[5], id)).join('');
}

// ------------------------------------------------------------------------------------------------ scene pieces

/**
 * A floating island: hanging roots, layered rock strata underneath, a moss cap with tufts and drips. Coordinates are
 * in the island's own artboard. `pre` prefixes ids so several islands can share one master file.
 */
export function floatingIsland(r, o) {
  const { pre, cx, top, half, depth } = o;
  const cap = o.cap ?? ['#78A889', C.moss, '#2C5240'];
  const earth = o.earth ?? ['#2B3442', '#222B39', '#1A2230', '#141B27'];
  const tuft = o.tuft ?? '#9CC7A6';
  const drip = o.drip ?? '#3F6E55';
  const capH = o.capH ?? 16;
  const tilt = o.tilt ?? 0; // right side higher (negative) or lower (positive)
  const yAt = (x) => top + ((x - cx) / half) * tilt;

  let defs = `<linearGradient id="${pre}-cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cap[0]}"/><stop offset=".4" stop-color="${cap[1]}"/><stop offset="1" stop-color="${cap[2]}"/></linearGradient>`;
  defs += `<linearGradient id="${pre}-earth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${earth[0]}"/><stop offset="1" stop-color="${earth[3]}"/></linearGradient>`;

  // underside: a jagged, tapering rock body
  const under = [];
  const noise = fbm(r, 3, 4);
  const N = 22;
  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const x = cx - half + 2 * half * t;
    const k = 1 - Math.abs(2 * t - 1) ** 1.5;
    const y = yAt(x) + 4 + depth * k * (0.82 + noise(t) * 0.3) + (i % 2 ? range(r, -4, 4) : 0);
    under.push([x, y]);
  }
  const underD = `M${P(cx - half, yAt(cx - half))}${under.map((p) => `L${P(...p)}`).join('')}L${P(cx + half, yAt(cx + half))}Z`;
  defs += `<clipPath id="${pre}-under"><path d="${underD}"/></clipPath>`;

  let back = '';
  // roots behind the underside
  let roots = '';
  const rootCount = Math.round(half / 9);
  for (let i = 0; i < rootCount; i += 1) {
    const x = range(r, cx - half * 0.8, cx + half * 0.8);
    const t = (x - (cx - half)) / (2 * half);
    const k = 1 - Math.abs(2 * t - 1) ** 1.5;
    const edgeY = yAt(x) + depth * k * 0.85;
    const len = range(r, 14, 52) * (0.4 + k * 0.6) * (depth / 160);
    const sway = range(r, -12, 12);
    roots += `<path d="${taper(
      [
        [x, edgeY - 8],
        [x + sway * 0.3, edgeY + len * 0.35],
        [x + sway * 0.8, edgeY + len * 0.7],
        [x + sway, edgeY + len],
      ],
      range(r, 2, 3.6),
      0.4,
    )}"/>`;
  }
  back += `<g id="${pre}-roots" fill="#3A2E26" opacity=".95">${roots}</g>`;

  // strata clipped to the underside
  let strata = `<rect x="${n1(cx - half - 4)}" y="${n1(top - 40)}" width="${n1(half * 2 + 8)}" height="${n1(depth + 80)}" fill="url(#${pre}-earth)"/>`;
  for (let b = 0; b < 4; b += 1) {
    const y0 = top + 18 + b * (depth / 5.2);
    const pts = [];
    for (let x = cx - half; x <= cx + half + 0.1; x += half / 8) pts.push([x, y0 + Math.sin(x / 31 + b) * 4 + range(r, -2, 2) + ((x - cx) / half) * tilt]);
    strata += `<path d="${curve(pts)}L${P(cx + half, top + depth + 40)}L${P(cx - half, top + depth + 40)}Z" fill="${earth[b]}"/>`;
  }
  // facets: thin lit slivers on the left planes (mineral light from the upper left)
  let facets = '';
  for (let i = 0; i < 9; i += 1) {
    const x = range(r, cx - half * 0.75, cx + half * 0.2);
    const y = range(r, top + 16, top + depth * 0.5);
    const w = range(r, 10, 26);
    facets += `M${P(x, y)}l${n1(w)} ${n1(-w * 0.12)}l${n1(-w * 0.75)} ${n1(w * 0.55)}Z`;
  }
  strata += `<path d="${facets}" fill="${C.ivory}" opacity=".06"/>`;
  let cracks = '';
  for (let i = 0; i < Math.round(half / 10); i += 1) {
    const x = range(r, cx - half * 0.8, cx + half * 0.8);
    const y = range(r, top + 14, top + depth * 0.6);
    cracks += `M${P(x, y)}l${n1(range(r, 6, 18))} ${n1(range(r, -2, 3))}`;
  }
  strata += `<path d="${cracks}" stroke="${C.ivory}" stroke-width=".6" opacity=".12"/>`;
  back += `<g id="${pre}-underside" clip-path="url(#${pre}-under)">${strata}</g>`;
  back += `<path d="${curve(under.slice(2, -2))}" fill="none" stroke="${C.ivory}" stroke-width=".8" opacity=".07"/>`;

  // moss cap
  const topPts = [];
  for (let i = 0; i <= 24; i += 1) {
    const a = Math.PI + (i / 24) * Math.PI;
    const x = cx + Math.cos(a) * half;
    topPts.push([x + range(r, -1.5, 1.5), yAt(x) - 2 + Math.sin(a) * capH + range(r, -1.2, 1.2)]);
  }
  const lip = [];
  for (let i = 0; i <= 24; i += 1) {
    const x = cx + half - (i / 24) * 2 * half;
    lip.push([x, yAt(x) + 4 + Math.sin(i / 3) * 2 + 5 * Math.sin((i / 24) * Math.PI)]);
  }
  let capBody = `<path d="${curve(topPts)}${curve(lip, false)}Z" fill="url(#${pre}-cap)"/>`;
  let tufts = '';
  for (let i = 0; i < Math.round(half / 2.2); i += 1) {
    const a = Math.PI + r() * Math.PI;
    const x = cx + Math.cos(a) * half * range(r, 0.55, 0.98);
    const y = yAt(x) - 2 + Math.sin(a) * capH * range(r, 0.3, 1) + 1;
    tufts += `M${P(x, y)}l${n1(range(r, -2, 2))} ${n1(-range(r, 3, 7))}`;
  }
  capBody += `<path d="${tufts}" stroke="${tuft}" stroke-width="1" stroke-linecap="round" opacity=".55"/>`;
  let drips = '';
  for (let i = 0; i < Math.round(half / 12); i += 1) {
    const x = range(r, cx - half * 0.9, cx + half * 0.9);
    drips += leaf(x, yAt(x) + 5 + range(r, 0, 4), Math.PI / 2 + range(r, -0.3, 0.3), range(r, 5, 14), 2.4);
  }
  capBody += `<path d="${drips}" fill="${drip}"/>`;
  // top-lit rim on the cap edge (cut paper)
  capBody += `<path d="${curve(topPts.slice(1, 12))}" fill="none" stroke="${C.ivory}" stroke-width=".9" opacity=".22"/>`;
  back += `<g id="${pre}-cap">${capBody}</g>`;
  return { defs, back, yAt };
}

/** A small flowering tree (tapered trunk, cut-paper canopy masses, leaves, blossoms). */
export function floweringTree(r, x, baseY, h, o = {}) {
  const spread = o.spread ?? h * 0.55;
  const bloom = o.bloom ?? [C.apricot, C.peach, C.ivory];
  const leaves = o.leaves ?? ['#123234', '#173E3E', '#1F4A48', '#285E5B'];
  const mass = o.mass ?? '#0E2628';
  const rim = o.rim ?? C.moss;
  const sym = o.sym ?? 'b5';
  const lean = o.lean ?? 0;
  const top = [x + lean, baseY - h * 0.62];
  const trunk = taper(
    [
      [x, baseY + 2],
      [x - 2 + lean * 0.2, baseY - h * 0.2],
      [x + 2 + lean * 0.5, baseY - h * 0.42],
      top,
    ],
    h * 0.085,
    h * 0.035,
  );
  let wood = `<path d="${trunk}"/>`;
  const branchCount = 4;
  for (let i = 0; i < branchCount; i += 1) {
    const side = i % 2 ? 1 : -1;
    const sy = baseY - h * range(r, 0.4, 0.6);
    const ex = x + lean + side * spread * range(r, 0.45, 0.85);
    const ey = sy - h * range(r, 0.15, 0.32);
    wood += `<path d="${taper([[x + lean * 0.5, sy], [lerp(x, ex, 0.5), lerp(sy, ey, 0.6) - 4], [ex, ey]], h * 0.04, h * 0.012)}"/>`;
  }
  let out = `<g fill="url(#bark)">${wood}</g>`;
  const clusters = [];
  const n = o.clusters ?? 7;
  for (let i = 0; i < n; i += 1) {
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
    const count = Math.round(rad * (o.leafDensity ?? 3.2));
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      const lx = cx + Math.cos(a) * d;
      const ly = cy + Math.sin(a) * d * 0.8;
      const depth = (ly - (cy - rad)) / (2 * rad);
      const ci = Math.max(0, Math.min(3, Math.floor((1 - depth) * 4 + range(r, -0.6, 0.6))));
      const angle = a + range(r, -0.6, 0.6);
      const len = range(r, 0.22, 0.36) * rad;
      const width = range(r, 0.07, 0.11) * rad;
      // R4: two leaves in three, each 20% larger, keep the canopy's coverage at two thirds of the bytes (every random
      // draw is still made, so everything drawn after the leaves is unchanged)
      if (i % 3 !== 2) leafSpecs.push({ x: lx, y: ly, angle, len: len * 1.2, width: width * 1.2, level: ci });
    }
    const bc = Math.round(rad * (o.bloomDensity ?? 0.5));
    for (let i = 0; i < bc; i += 1) {
      const a = -Math.PI / 2 + range(r, -1.6, 1.6);
      const d = range(r, 0.3, 1) * rad;
      blossoms.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, range(r, 0.04, 0.07) * rad, r() * 72, r()]);
    }
  }
  out += `<path d="${masses}" fill="${mass}"/>`;
  out += `<path d="${rims}" fill="none" stroke="${rim}" stroke-width="1" opacity=".45"/>`;
  // leaves completely covered by lighter leaves painted over them are dropped (they never show)
  const visible = keepVisibleLeaves(leafSpecs);
  out += leaves
    .map((fill, i) => {
      const d = spatialOrder(visible.filter((l) => l.level === i))
        .map((l) => leaf(l.x, l.y, l.angle, l.len, l.width))
        .join('');
      return d ? `<path d="${d}" fill="${fill}"/>` : '';
    })
    .join('');
  out += blossomRun(
    blossoms.map(([bx, by, s, rot, t]) => [bx, by, s, rot, t < 0.55 ? bloom[0] : t < 0.85 ? bloom[1] : bloom[2], t < 0.85 ? 0.92 : 0.8]),
    sym,
  );
  return out;
}

export const BARK_DEF = `<linearGradient id="bark" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2E2018"/><stop offset=".6" stop-color="#4A3426"/><stop offset="1" stop-color="#6E5038"/></linearGradient>`;

/** Ferns (a fan of small fronds) rooted at (x, y). */
export function ferns(r, x, y, s, color = '#173D3B', rimColor = C.moss) {
  let d = '';
  let rim = '';
  const count = 5;
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI / 2 + (i - (count - 1) / 2) * 0.42 + range(r, -0.1, 0.1);
    const len = s * range(r, 0.7, 1);
    const end = [x + Math.cos(a) * len, y + Math.sin(a) * len];
    const ctrl = [x + Math.cos(a - 0.3) * len * 0.6, y + Math.sin(a - 0.3) * len * 0.6];
    const pts = quadPoints([x, y], ctrl, end, 7);
    let f = taper(pts, 2, 0.5);
    for (let k = 1; k < pts.length; k += 1) {
      const [px, py] = pts[k];
      const [qx, qy] = pts[k - 1];
      const dir = Math.atan2(py - qy, px - qx);
      const ll = lerp(s * 0.22, s * 0.06, k / pts.length);
      f += leaf(px, py, dir - 1.1, ll, ll * 0.22) + leaf(px, py, dir + 1.1, ll * 0.9, ll * 0.22);
    }
    d += f;
    if (i < 2) rim += f;
  }
  return `<path d="${d}" fill="${color}"/><path d="${rim}" fill="none" stroke="${rimColor}" stroke-width=".5" opacity=".5"/>`;
}

/** A low rounded shrub with a few blossoms. */
export function shrub(r, x, y, w, h, color, accent, sym = 'b5') {
  const pts = [];
  for (let i = 0; i <= 10; i += 1) {
    const a = Math.PI + (i / 10) * Math.PI;
    pts.push([x + Math.cos(a) * w * range(r, 0.9, 1.05), y + Math.sin(a) * h * range(r, 0.8, 1.05)]);
  }
  let out = `<path d="${curve(pts)}Z" fill="${color}"/>`;
  out += `<path d="${curve(pts.slice(1, 6))}" fill="none" stroke="${C.ivory}" stroke-width=".6" opacity=".14"/>`;
  if (accent) {
    for (let i = 0; i < Math.round(w / 5); i += 1) {
      out += blossom(x + range(r, -w * 0.8, w * 0.8), y - range(r, h * 0.2, h * 0.9), range(r, 0.45, 0.8), r() * 72, accent, 0.9, sym);
    }
  }
  return out;
}

/** A few rounded stones. */
export function stones(r, x, y, count, s = 1, fill = '#2A3242') {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const sx = x + range(r, -18, 18) * s;
    const rx = range(r, 3, 7) * s;
    out += `<ellipse cx="${n1(sx)}" cy="${n1(y + range(r, -1, 1))}" rx="${n1(rx)}" ry="${n1(rx * 0.5)}" fill="${fill}"/><path d="M${P(sx - rx * 0.6, y - rx * 0.25)}q${n1(rx * 0.6)} ${n1(-rx * 0.35)} ${n1(rx * 1.2)} 0" stroke="${C.ivory}" stroke-width=".5" fill="none" opacity=".2"/>`;
  }
  return out;
}

/** Waterfall strands from (x, y0) to y1 with a gradient id, plus mist ellipses at the foot. */
export function waterfall(r, x, y0, y1, width, gradId, strands = 10) {
  let s = '';
  for (let i = 0; i < strands; i += 1) {
    const sx = x + (i / (strands - 1) - 0.5) * width + range(r, -0.8, 0.8);
    const pts = [];
    for (let y = y0; y <= y1; y += (y1 - y0) / 7) pts.push([sx + Math.sin(y / 30 + i) * 1.2 + (y - y0) * 0.03, y]);
    s += `<path d="${curve(pts)}" stroke-width="${n1(range(r, 0.8, 2.4))}" opacity="${n1(range(r, 0.45, 1))}"/>`;
  }
  let mist = '';
  for (let i = 0; i < 6; i += 1) mist += `<ellipse cx="${n1(x + range(r, -width, width))}" cy="${n1(y1 + range(r, -4, 4))}" rx="${n1(range(r, width * 0.6, width * 1.4))}" ry="${n1(range(r, 3, 6))}"/>`;
  return `<g fill="none" stroke="url(#${gradId})" stroke-linecap="round">${s}</g><g fill="${C.ivory}" opacity=".08">${mist}</g>`;
}

export const fallGradient = (id, y0, y1, a0 = 0.75) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y1}"><stop offset="0" stop-color="${C.ivory}" stop-opacity="${a0}"/><stop offset="1" stop-color="${C.ivory}" stop-opacity=".04"/></linearGradient>`;

/** A wooden footbridge along a quadratic deck from a to b (apex control c): deck, posts, rails. */
export function footbridge(a, c, b, o = {}) {
  const posts = o.posts ?? 10;
  const rail = o.rail ?? 14;
  const deck = quadPoints(a, c, b, posts);
  const wood = o.wood ?? '#3B2A1E';
  let planks = '';
  for (let i = 0; i < deck.length - 1; i += 1) {
    const [x0, y0] = deck[i];
    const [x1, y1] = deck[i + 1];
    planks += `M${P(x0, y0 - 1)}L${P(x1, y1 - 1)}L${P(x1, y1 + 5)}L${P(x0, y0 + 5)}Z`;
  }
  let postD = '';
  for (const [x, y] of deck) postD += `M${P(x, y)}v${-rail}`;
  const railPts = deck.map(([x, y]) => [x, y - rail]);
  let out = `<path d="${planks}" fill="${wood}" stroke="${C.nightDeep}" stroke-width=".6"/>`;
  out += `<path d="${curve(deck.map(([x, y]) => [x, y + 6]))}" stroke="${C.nightDeep}" stroke-width="3" fill="none" opacity=".7"/>`;
  out += `<path d="${postD}" stroke="${wood}" stroke-width="2.2" fill="none"/>`;
  out += `<path d="${curve(railPts)}" stroke="${wood}" stroke-width="2.4" fill="none"/>`;
  out += `<path d="${curve(railPts.map(([x, y]) => [x, y - 1]))}" stroke="${C.ivory}" stroke-width=".6" fill="none" opacity=".22"/>`;
  out += `<path d="${curve(deck.map(([x, y]) => [x, y - 1.5]))}" stroke="${C.ivory}" stroke-width=".6" fill="none" opacity=".18"/>`;
  return out;
}

/** A rope bridge (sagging deck of planks and two rope lines). */
export function ropeBridge(a, b, sag, o = {}) {
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag];
  const deck = quadPoints(a, c, b, o.planks ?? 12);
  let planks = '';
  for (const [x, y] of deck) planks += `M${P(x - 2.4, y - 1)}h4.8v3h-4.8Z`;
  const rope = quadPoints([a[0], a[1] - 12], [c[0], c[1] - 6], [b[0], b[1] - 12], 12);
  let ties = '';
  deck.forEach(([x, y], i) => {
    const [rx, ry] = rope[i] ?? rope[rope.length - 1];
    ties += `M${P(x, y)}L${P(rx, ry)}`;
  });
  return `<path d="${planks}" fill="#4A3426"/><path d="${curve(deck)}" stroke="${C.barkDark}" stroke-width="1" fill="none"/><path d="${curve(rope)}" stroke="#8C6A3A" stroke-width="1" fill="none"/><path d="${ties}" stroke="#8C6A3A" stroke-width=".5" opacity=".7"/>`;
}

/** Clouds as a cut-paper band of round billows between x0 and x1, with top-lit rims on each billow. */
export function cloudBand(r, x0, x1, y, h, fill, opacity, rimOpacity = 0.12) {
  let d = `M${P(x0, y + h * 4)}L${P(x0, y)}`;
  let rims = '';
  let x = x0;
  while (x < x1) {
    const rad = range(r, h * 0.9, h * 2.2);
    const lift = range(r, -h * 0.25, h * 0.35);
    const nx = x + rad * 2;
    d += `A${n1(rad)} ${n1(rad * 0.72)} 0 0 1 ${P(nx, y + lift)}`;
    rims += `M${P(x + rad * 0.35, y + lift - rad * 0.38)}A${n1(rad * 0.8)} ${n1(rad * 0.55)} 0 0 1 ${P(x + rad * 1.25, y + lift - rad * 0.5)}`;
    x = nx;
  }
  d += `L${P(x, y + h * 4)}Z`;
  return `<path d="${d}" fill="${fill}" opacity="${opacity}"/><path d="${rims}" fill="none" stroke="${C.ivory}" stroke-width="1.2" stroke-linecap="round" opacity="${rimOpacity}"/>`;
}

/** Distant islet silhouette (for skies). */
export function distantIslet(x, y, s, fill = C.nightDeep, rim = C.moss) {
  return `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(s * 100) / 100})"><path d="M-40 0Q0 -10 40 0L18 22Q0 40 -16 20Z" fill="${fill}" opacity=".8"/><path d="M-40 0Q0 -10 40 0" stroke="${rim}" stroke-width="3" fill="none" opacity=".55"/><path d="M0 -4V-30M0 -18l-10 -8M0 -22l9 -9" stroke="${fill}" stroke-width="2" fill="none"/><circle cx="0" cy="-34" r="9" fill="${C.teal}" opacity=".45"/></g>`;
}
