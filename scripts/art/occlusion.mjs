// Leaf occlusion culling for the generators (R4 performance polish). Dependency-free and deterministic.
//
// A canopy is drawn as a few opaque fills of pointed leaves (see leaf() in journey-lib.mjs / generate-art.mjs),
// painted dark to light. Many dark leaves end up completely covered by lighter leaves painted over them, so they cost
// bytes without contributing a single pixel. keepVisibleLeaves() drops exactly those: a leaf is removed only when
// every sample point on its outline (pushed outwards by a safety margin) and along its axis lies inside a leaf that
// is painted at the same level or later and is itself kept. Leaves in one fill share a winding direction, so a fill
// is the union of its leaves and paint order inside it does not matter.

/** Is point (px, py) inside the leaf { x, y, angle, len, width } (lens of two quadratics, half-width width/2)? */
function inside(l, px, py) {
  const dx = px - l.x;
  const dy = py - l.y;
  const u = dx * l.ca + dy * l.sa;
  if (u <= 0 || u >= l.len) return false;
  const v = -dx * l.sa + dy * l.ca;
  // the outline is u(t) = 0.9·L·t + 0.1·L·t², v(t) = 2t(1 - t)·width (control points at 0.45·L, ±width)
  const t = (-0.9 + Math.sqrt(0.81 + (0.4 * u) / l.len)) / 0.2;
  return Math.abs(v) < 2 * t * (1 - t) * l.width;
}

function samples(l, margin) {
  const pts = [];
  const n = 10;
  for (let k = 0; k <= n; k += 1) {
    const t = k / n;
    const u = 0.9 * l.len * t + 0.1 * l.len * t * t;
    const hw = 2 * t * (1 - t) * l.width;
    for (const side of [-1, 1]) {
      // outline point pushed outwards (along the leaf normal, and past base and tip)
      const uu = k === 0 ? -margin : k === n ? l.len + margin : u;
      const vv = side * (hw + margin);
      pts.push([l.x + uu * l.ca - vv * l.sa, l.y + uu * l.sa + vv * l.ca]);
    }
    if (k > 0 && k < n) pts.push([l.x + u * l.ca, l.y + u * l.sa]);
  }
  return pts;
}

/**
 * leaves: [{ x, y, angle, len, width, level }] where a higher level is painted later (equal levels share one fill).
 * Returns the leaves that can show at least partly, in their original order.
 */
export function keepVisibleLeaves(leaves, margin = 0.35) {
  const ls = leaves.map((l, i) => {
    const ca = Math.cos(l.angle);
    const sa = Math.sin(l.angle);
    const r = l.len + margin;
    return { ...l, i, ca, sa, bx0: l.x - r, bx1: l.x + r, by0: l.y - r, by1: l.y + r };
  });
  // visit from the top of the paint order down; a leaf can only be hidden by leaves already kept
  const order = [...ls].sort((a, b) => b.level - a.level || b.i - a.i);
  const kept = [];
  const keep = new Set();
  for (const l of order) {
    const cover = kept.filter((k) => k.bx0 < l.bx1 && k.bx1 > l.bx0 && k.by0 < l.by1 && k.by1 > l.by0);
    const hidden = cover.length > 0 && samples(l, margin).every(([px, py]) => cover.some((k) => inside(k, px, py)));
    if (!hidden) {
      kept.push(l);
      keep.add(l.i);
    }
  }
  return leaves.filter((_, i) => keep.has(i));
}

/** Orders leaves of one fill along a serpentine of horizontal bands so relative moves between them stay short. */
export function spatialOrder(leaves, band = 24) {
  return [...leaves].sort((a, b) => {
    const ra = Math.floor(a.y / band);
    const rb = Math.floor(b.y / band);
    if (ra !== rb) return ra - rb;
    return ra % 2 ? b.x - a.x : a.x - b.x;
  });
}
