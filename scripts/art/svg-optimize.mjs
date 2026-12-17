// Size optimizer for the runtime art copies in public/art/ (R4 performance polish). Dependency-free and deterministic.
//
// The generators draw in absolute coordinates rounded to 0.1 units (readable editable masters in art/). For the
// runtime copies, optimizeSvg() rewrites every path's `d` into the shortest equivalent form:
//   - each segment is written absolute or relative, whichever is shorter; L with a zero delta becomes H/V
//   - repeated command letters are dropped, numbers lose leading zeros and redundant separators
//   - a C (or Q) whose first control point is the reflection of the previous one (within `smooth` units) becomes
//     S (or T); Catmull-Rom curves and tapered shapes are continuous, so most of their segments qualify
//   - coordinates are snapped to a grid (default 0.1 units) and all arithmetic is done in integer grid units, so
//     relative coordinates never drift: with the default grid every point is kept exactly for n1()-rounded input,
//     and S/T reflections move a control point by at most one grid step
//   - plain filled paths may be written in integer grid units under transform="scale(grid)" (no decimal points)
// It also drops <use> elements whose target is not defined (they render nothing), gives repeated motifs shared
// pre-transformed variants (see shareVariants), groups runs of sibling <use> elements that share fill and opacity and
// gives the remaining ones a short CSS class. Nothing here changes artboards, viewBoxes, ids or paint order.

const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
const ARGC = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function tokenize(d) {
  const out = [];
  let i = 0;
  while (i < d.length) {
    const ch = d[i];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(ch)) {
      out.push(ch);
      i += 1;
    } else if (/[\s,]/.test(ch)) {
      i += 1;
    } else {
      NUM.lastIndex = i;
      const m = NUM.exec(d);
      if (!m) throw new Error(`svg-optimize: cannot parse path data near "${d.slice(i, i + 20)}"`);
      out.push(Number(m[0]));
      i = NUM.lastIndex;
    }
  }
  return out;
}

/** Parses path data into absolute segments in integer grid units: [{ c: 'M'|'L'|'C'|'Q'|'A'|'Z', a: number[] }]. */
function parse(d, scale) {
  const q = (v) => Math.round(v * scale);
  const toks = tokenize(d);
  const segs = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let prev = null; // previous segment (for S/T reflection)
  let i = 0;
  let cmd = null;
  while (i < toks.length) {
    if (typeof toks[i] === 'string') {
      cmd = toks[i];
      i += 1;
    } else if (cmd === null) {
      throw new Error('svg-optimize: path data must start with a command');
    }
    const C = cmd.toUpperCase();
    const rel = cmd !== C;
    const n = ARGC[C];
    if (C === 'Z') {
      segs.push({ c: 'Z', a: [] });
      x = sx;
      y = sy;
      prev = null;
      continue;
    }
    const a = toks.slice(i, i + n);
    if (a.length < n || a.some((v) => typeof v !== 'number')) throw new Error(`svg-optimize: bad arguments for ${cmd}`);
    i += n;
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    let seg;
    switch (C) {
      case 'M':
        seg = { c: 'M', a: [q(a[0]) + ox, q(a[1]) + oy] };
        sx = seg.a[0];
        sy = seg.a[1];
        cmd = rel ? 'l' : 'L'; // implicit lineto after moveto
        break;
      case 'L':
        seg = { c: 'L', a: [q(a[0]) + ox, q(a[1]) + oy] };
        break;
      case 'H':
        seg = { c: 'L', a: [q(a[0]) + ox, y] };
        break;
      case 'V':
        seg = { c: 'L', a: [x, q(a[0]) + oy] };
        break;
      case 'C':
        seg = { c: 'C', a: [q(a[0]) + ox, q(a[1]) + oy, q(a[2]) + ox, q(a[3]) + oy, q(a[4]) + ox, q(a[5]) + oy] };
        break;
      case 'S': {
        const [rx, ry] = prev && prev.c === 'C' ? [2 * x - prev.a[2], 2 * y - prev.a[3]] : [x, y];
        seg = { c: 'C', a: [rx, ry, q(a[0]) + ox, q(a[1]) + oy, q(a[2]) + ox, q(a[3]) + oy] };
        break;
      }
      case 'Q':
        seg = { c: 'Q', a: [q(a[0]) + ox, q(a[1]) + oy, q(a[2]) + ox, q(a[3]) + oy] };
        break;
      case 'T': {
        const [rx, ry] = prev && prev.c === 'Q' ? [2 * x - prev.a[0], 2 * y - prev.a[1]] : [x, y];
        seg = { c: 'Q', a: [rx, ry, q(a[0]) + ox, q(a[1]) + oy] };
        break;
      }
      case 'A':
        // radii and rotation are not coordinates; the flags stay as they are
        seg = { c: 'A', a: [q(a[0]), q(a[1]), a[2], a[3] ? 1 : 0, a[4] ? 1 : 0, q(a[5]) + ox, q(a[6]) + oy] };
        break;
      default:
        throw new Error(`svg-optimize: unsupported command ${cmd}`);
    }
    segs.push(seg);
    const e = seg.a.length;
    x = seg.a[e - 2];
    y = seg.a[e - 1];
    prev = seg;
  }
  return segs;
}

/** Formats a grid value (integer units) with leading zeros stripped; scale 1 writes the grid units themselves. */
function fmt(v, scale) {
  if (v === 0) return '0';
  if (scale === 1) return String(v);
  let s = String(Math.round((v / scale) * 1e6) / 1e6);
  if (s.startsWith('0.')) s = s.slice(1);
  else if (s.startsWith('-0.')) s = `-${s.slice(2)}`;
  return s;
}

/** Joins formatted numbers with the minimum separators. */
function joinNums(nums) {
  let out = '';
  let prevHasDot = false;
  nums.forEach((s, k) => {
    if (k > 0 && !(s[0] === '-' || (s[0] === '.' && prevHasDot))) out += ' ';
    out += s;
    prevHasDot = s.includes('.') || /e/i.test(s);
  });
  return out;
}

function serialize(segs, scale, smooth, fs = scale) {
  const tol = smooth * scale;
  let out = '';
  let last = ''; // last emitted command letter (for implicit repetition)
  let lastNumHasDot = false;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let prev = null;
  const emit = (letter, nums, implicitOk) => {
    const strs = nums.map((v) => (typeof v === 'string' ? v : fmt(v, fs)));
    if (implicitOk && letter === last && strs.length) {
      const s = strs[0];
      if (!(s[0] === '-' || (s[0] === '.' && lastNumHasDot))) out += ' ';
      out += joinNums(strs);
    } else {
      out += letter + joinNums(strs);
    }
    last = letter;
    const tail = strs[strs.length - 1] ?? '';
    lastNumHasDot = tail.includes('.');
  };
  const pick = (absL, absN, relL, relN) => {
    const fa = absN.map((v) => (typeof v === 'string' ? v : fmt(v, fs)));
    const fr = relN.map((v) => (typeof v === 'string' ? v : fmt(v, fs)));
    const la = joinNums(fa).length + (last === absL ? 0 : 1);
    const lr = joinNums(fr).length + (last === relL ? 0 : 1);
    return lr < la ? [relL, relN] : [absL, absN];
  };
  for (const seg of segs) {
    const a = seg.a;
    if (seg.c === 'Z') {
      out += 'z';
      last = 'z';
      x = sx;
      y = sy;
      prev = null;
      continue;
    }
    let L;
    let N;
    switch (seg.c) {
      case 'M': {
        [L, N] = pick('M', a, 'm', [a[0] - x, a[1] - y]);
        // never fold an M into the previous command letter: a repeated M would read as L
        out += L + joinNums(N.map((v) => fmt(v, fs)));
        last = L === 'M' ? 'L' : 'l'; // numbers after a moveto are implicit linetos
        lastNumHasDot = fmt(N[1], fs).includes('.');
        sx = a[0];
        sy = a[1];
        break;
      }
      case 'L': {
        const dx = a[0] - x;
        const dy = a[1] - y;
        if (dy === 0 && dx !== 0) [L, N] = pick('H', [a[0]], 'h', [dx]);
        else if (dx === 0 && dy !== 0) [L, N] = pick('V', [a[1]], 'v', [dy]);
        else [L, N] = pick('L', a, 'l', [dx, dy]);
        emit(L, N, true);
        break;
      }
      case 'C': {
        const rx = prev && prev.c === 'C' ? 2 * x - prev.a[2] : x;
        const ry = prev && prev.c === 'C' ? 2 * y - prev.a[3] : y;
        if (Math.abs(a[0] - rx) <= tol && Math.abs(a[1] - ry) <= tol) {
          [L, N] = pick('S', a.slice(2), 's', [a[2] - x, a[3] - y, a[4] - x, a[5] - y]);
          // the S reflects the previous control, so record the control actually rendered
          seg.a = [rx, ry, a[2], a[3], a[4], a[5]];
        } else {
          [L, N] = pick('C', a, 'c', [a[0] - x, a[1] - y, a[2] - x, a[3] - y, a[4] - x, a[5] - y]);
        }
        emit(L, N, true);
        break;
      }
      case 'Q': {
        const rx = prev && prev.c === 'Q' ? 2 * x - prev.a[0] : x;
        const ry = prev && prev.c === 'Q' ? 2 * y - prev.a[1] : y;
        if (Math.abs(a[0] - rx) <= tol && Math.abs(a[1] - ry) <= tol) {
          [L, N] = pick('T', a.slice(2), 't', [a[2] - x, a[3] - y]);
          seg.a = [rx, ry, a[2], a[3]];
        } else {
          [L, N] = pick('Q', a, 'q', [a[0] - x, a[1] - y, a[2] - x, a[3] - y]);
        }
        emit(L, N, true);
        break;
      }
      case 'A': {
        const flags = [String(a[2]), String(a[3]), String(a[4])];
        const absN = [a[0], a[1], fmt(a[2] * fs, fs), flags[1], flags[2], a[5], a[6]];
        const relN = [a[0], a[1], fmt(a[2] * fs, fs), flags[1], flags[2], a[5] - x, a[6] - y];
        [L, N] = pick('A', absN, 'a', relN);
        emit(L, N, true);
        break;
      }
      default:
        throw new Error(`svg-optimize: unexpected segment ${seg.c}`);
    }
    if (seg.c !== 'M') {
      const e = seg.a.length;
      x = seg.a[e - 2];
      y = seg.a[e - 1];
    } else {
      x = a[0];
      y = a[1];
    }
    prev = seg;
  }
  return out;
}

/**
 * Rewrites one path's data. `grid` = coordinate step in user units (0.1, 0.5, 1…); `smooth` = S/T tolerance;
 * `ints` writes integer grid units instead (the path must then be drawn under transform="scale(grid)").
 */
export function optimizePath(d, { grid = 0.1, smooth = 0, ints = false } = {}) {
  const scale = Math.round(1 / grid);
  return serialize(parse(d, scale), scale, smooth, ints ? 1 : scale);
}

/** Merges runs of adjacent self-closing <use> siblings that share fill and opacity into <g fill opacity>. */
function groupUses(svg) {
  const USE = /<use href="([^"]+)" fill="([^"]+)" opacity="([^"]+)" ([^>]*?)\/>/y;
  let out = '';
  let i = 0;
  while (i < svg.length) {
    USE.lastIndex = i;
    let m = USE.exec(svg);
    if (!m) {
      const next = svg.indexOf('<use href="', i + 1);
      const end = next === -1 ? svg.length : next;
      out += svg.slice(i, end);
      i = end;
      continue;
    }
    const fill = m[2];
    const opacity = m[3];
    const run = [];
    const raw = m[0];
    while (m && m[2] === fill && m[3] === opacity) {
      run.push(`<use href="${m[1]}" ${m[4]}/>`);
      i = USE.lastIndex;
      USE.lastIndex = i;
      m = USE.exec(svg);
    }
    out += run.length > 1 ? `<g fill="${fill}" opacity="${opacity}">${run.join('')}</g>` : raw;
  }
  return out;
}

/**
 * Replaces the per-instance transform of repeated motifs (`<use href="#id" … transform="translate(x y)rotate(r)scale(s)"/>`,
 * as written by blossom() in journey-lib.mjs) with a reference to a shared pre-transformed variant placed by x/y.
 * Rotation snaps to `rotStep` degrees modulo `period` (the motif's symmetry) and scale to a geometric grid of ratio
 * `scaleStep`; the variants are inserted into <defs> after the motif's own definition.
 */
function shareVariants(svg, { rotStep = 12, period = 72, scaleStep = 1.06 } = {}) {
  const variants = new Map(); // key -> { id, base, rot, scale }
  const USE = /<use href="#([\w-]+)"((?: (?:fill|opacity)="[^"]*")*) transform="translate\(([-\d.]+) ([-\d.]+)\)(?:rotate\(([-\d.]+)\))?scale\(([-\d.]+)\)"\/>/g;
  const lnStep = Math.log(scaleStep);
  const body = svg.replace(USE, (_, base, attrs, x, y, rot = '0', sc) => {
    const r = (((Math.round(Number(rot) / rotStep) * rotStep) % period) + period) % period;
    const k = Math.round(Math.log(Number(sc)) / lnStep);
    const scale = Math.round(scaleStep ** k * 1000) / 1000;
    const key = `${base}|${r}|${k}`;
    if (!variants.has(key)) variants.set(key, { id: `${base}-${variants.size.toString(36)}`, base, r, scale });
    return `<use href="#${variants.get(key).id}"${attrs} x="${x}" y="${y}"/>`;
  });
  if (!variants.size) return svg;
  let out = body;
  const bases = [...new Set([...variants.values()].map((v) => v.base))];
  for (const base of bases) {
    const open = out.indexOf(`<g id="${base}">`);
    if (open === -1) throw new Error(`svg-optimize: no <g id="${base}"> definition for shared variants`);
    const close = out.indexOf('</g>', open) + 4;
    const defs = [...variants.values()]
      .filter((v) => v.base === base)
      .map((v) => `<use id="${v.id}" href="#${base}" transform="${v.r ? `rotate(${v.r})` : ''}scale(${String(v.scale).replace(/^0\./, '.')})"/>`)
      .join('');
    out = out.slice(0, close) + defs + out.slice(close);
  }
  return out;
}

/**
 * Optimizes a runtime SVG string: every `d` attribute is rewritten by optimizePath, repeated motifs share
 * pre-transformed variants and <use> runs are grouped. Options: { grid = 0.1, smooth = 0.15, variants = true,
 * rotStep = 12, scaleStep = 1.06 } (the last two: how finely shared variants snap rotation and scale).
 */
export function optimizeSvg(svg, { grid = 0.1, smooth = 0.15, variants = true, rotStep = 12, scaleStep = 1.06 } = {}) {
  // plain filled paths (only a fill colour, opacity or fill-rule besides d: nothing that depends on user-space units)
  // may be written in integer grid units under transform="scale(grid)": the same grid, without a decimal point in
  // every number. Whichever form is shorter wins.
  const tf = ` transform="scale(${String(grid).replace(/^0\./, '.')})"`;
  const strokeStack = [false]; // does the current element inherit a stroke from an ancestor group?
  let out = svg.replace(/<(\/?)(\w+)\b([^>]*?)(\/?)>/g, (m, closing, tag, attrs, selfClose) => {
    if (closing) {
      strokeStack.pop();
      return m;
    }
    const stroked = strokeStack[strokeStack.length - 1] || /\sstroke="(?!none")/.test(attrs);
    if (tag !== 'path') {
      if (!selfClose) strokeStack.push(stroked);
      return m;
    }
    if (!selfClose) strokeStack.push(stroked);
    const dm = / d="([^"]*)"/.exec(attrs);
    if (!dm) return m;
    const plain = optimizePath(dm[1], { grid, smooth });
    const others = attrs.replace(dm[0], '');
    const simple =
      !stroked && / fill="#/.test(others) && /^(?: (?:fill="#[0-9A-Fa-f]{3,6}"|opacity="[^"]*"|fill-rule="[^"]*"|id="[^"]*"))*$/.test(others);
    if (simple) {
      const ints = optimizePath(dm[1], { grid, smooth, ints: true });
      if (ints.length + tf.length < plain.length) return `<path${attrs.replace(dm[0], `${tf} d="${ints}"`)}${selfClose}>`;
    }
    return `<path${attrs.replace(dm[0], ` d="${plain}"`)}${selfClose}>`;
  });
  // a <use> whose target is not defined in the file renders nothing: drop it
  const ids = new Set([...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  out = out.replace(/<use href="#([^"]+)"[^>]*\/>/g, (m, id) => (ids.has(id) ? m : ''));
  if (variants) out = shareVariants(out, { rotStep, scaleStep });
  return classifyUses(groupUses(out));
}

/**
 * Remaining single <use> elements with their own fill and opacity (e.g. overlapping blossoms whose paint order must be
 * kept) get a short class instead, defined once in a <style>: `class="u0"` instead of `fill="#F0C6A2" opacity=".9"`.
 * A class on the <use> is inherited by its shadow tree exactly like the presentation attributes it replaces.
 */
function classifyUses(svg) {
  const USE = /<use href="([^"]+)" fill="([^"]+)" opacity="([^"]+)" /g;
  const counts = new Map();
  for (const m of svg.matchAll(USE)) counts.set(`${m[2]}|${m[3]}`, (counts.get(`${m[2]}|${m[3]}`) ?? 0) + 1);
  const names = new Map();
  for (const [k, n] of counts) if (n >= 3) names.set(k, `u${names.size.toString(36)}`);
  if (!names.size) return svg;
  const css = [...names].map(([k, name]) => {
    const [fill, opacity] = k.split('|');
    return `.${name}{fill:${fill};opacity:${opacity}}`;
  });
  const body = svg.replace(USE, (m, href, fill, opacity) => {
    const name = names.get(`${fill}|${opacity}`);
    return name ? `<use href="${href}" class="${name}" ` : m;
  });
  return body.replace(/(<svg\b[^>]*>)/, `$1<style>${css.join('')}</style>`);
}
