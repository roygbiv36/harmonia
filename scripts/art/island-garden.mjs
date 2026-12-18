// Generates the G2 Color Garden island sprite (lesson: Am, Am7, A, "a new color").
//
//   node scripts/art/island-garden.mjs .      (from the repo root)
//
// Output:
//   public/art/isl-garden.svg   optimized runtime sprite, one <symbol> per piece with a fixed viewBox, placed with
//                               <use href="art/isl-garden.svg#ID" x y width height> at scale 1
//   art/isl-garden.svg          editable master sheet (one Inkscape layer per piece, viewBoxes as dashed guides)
//
// Symbols (origin in brackets):
//   garden-land                 -340 -230 680 520   the island [top-surface centre]; walkable top rx 270 ry 56
//   garden-gate-closed / -open  -60 -130 120 140    vine-and-blossom gate [foot centre]
//   garden-flower-closed / -open -22 -60 44 64      tall single flower [stem foot]; petals are currentColor
//   bloomwing-sleep / -awake / -sing -24 -40 48 48  the garden creature [feet, perched]
//
// Same art language as the G1 kit (scripts/art/game-art.mjs). Rose/pink is reserved for UI feedback and never used.
import {
  C,
  P,
  ROUND,
  blob,
  bloom,
  bloomTree,
  blossomsGrouped,
  buildSprite,
  circ,
  contact,
  curve,
  ell,
  fern,
  g,
  leaf,
  lerp,
  mix,
  mulberry32,
  n1,
  op,
  pathEl,
  pebbles,
  poly,
  range,
  rot,
  shrub,
  skyIsland,
  sparkle,
  starPath,
  strokeEl,
  taper,
  tr,
  tufts,
  useBlossom,
  vine,
} from './island-g2-lib.mjs';

const root = process.argv[2] ?? process.cwd();
const SYM = 'gd-b5';
useBlossom(SYM);

// garden palette: sage / teal / moss greens, lilac-grey, apricot, peach, pale gold, ivory blossoms; dusky violet night
const G = {
  cap: ['#7FAE95', '#5F957C', '#518569', '#3D6B57', '#2C5444'],
  earth: ['#2F2B42', '#28243A', '#201D31', '#191727'],
  tuft: '#B5DABF',
  hedge: '#1E4642',
  hedgeDeep: '#163634',
  hedgeLit: '#2C5C55',
  leafDark: '#1B403D',
  stem: '#2F5A48',
  vineLeaf: '#5B8F72',
  path: '#8C978E',
  pathShade: '#5E6B66',
  wood: '#4E3A2B',
  woodLit: '#7A5C42',
  woodDark: '#33251B',
};
const BLOOMS = [C.lilacGrey, C.ivory, C.apricot, C.peach, C.paleGold];

// ------------------------------------------------------------------------------------------------ garden plants

/** A tall flower spike (lupin-like raceme) rooted at (x, y): stem, basal leaves, stacked florets tapering upward. */
function spike(r, x, y, h, color, o = {}) {
  const lean = o.lean ?? range(r, -4, 4);
  const top = [x + lean, y - h];
  let out = strokeEl(`M${P(x, y)}Q${P(x + lean * 0.2, y - h * 0.5)} ${P(...top)}`, G.stem, 1.1, ROUND);
  let lv = '';
  for (let k = 0; k < 4; k += 1) {
    const side = k % 2 ? 1 : -1;
    lv += leaf(x, y - 1 - k * 1.5, -Math.PI / 2 + side * range(r, 0.6, 1.1), range(r, h * 0.2, h * 0.32), 1.8);
  }
  out += pathEl(lv, o.leaf ?? G.leafDark);
  // florets: small ellipses up the top 60%, shaded side darker, a few lit
  const n = Math.round(h / 4);
  let dark = '';
  let main = '';
  let lit = '';
  for (let i = 0; i < n; i += 1) {
    const t = 0.38 + (i / (n - 1)) * 0.62;
    const px = lerp(x, top[0], t) + lean * 0.1 * Math.sin(t * 3);
    const py = lerp(y, top[1], t);
    const w = 3.6 * (1.15 - t * 0.75);
    const pair = (sx) => `M${P(px + sx * w * 0.2 - w * 0.5, py)}a${n1(w * 0.5)} ${n1(w * 0.42)} 0 1 0 ${n1(w)} 0a${n1(w * 0.5)} ${n1(w * 0.42)} 0 1 0 ${n1(-w)} 0`;
    dark += pair(1.6);
    main += pair(-0.6);
    if (i % 3 === 1) lit += `M${P(px - w * 0.55, py - w * 0.15)}l${n1(w * 0.4)} ${n1(-w * 0.25)}`;
  }
  out += pathEl(dark, mix(color, C.night, 0.5)) + pathEl(main, color);
  out += strokeEl(lit, C.ivory, 0.6, `${ROUND}${op(0.5)}`);
  return out;
}

/** A low clipped hedge along points (back edge), a cut-paper wall of rounded billows with a lit top and blossoms. */
function hedge(r, x0, x1, baseAt, h, o = {}) {
  const pts = [];
  let x = x0;
  pts.push([x0, baseAt(x0) + 2]);
  while (x < x1) {
    const w = range(r, 9, 16);
    const nx = Math.min(x1, x + w);
    const top = baseAt((x + nx) / 2) - h * range(r, 0.82, 1.08);
    pts.push([x, baseAt(x) - h * 0.75], [(x + nx) / 2, top]);
    x = nx;
  }
  pts.push([x1, baseAt(x1) - h * 0.75], [x1, baseAt(x1) + 2]);
  const shape = `M${P(...pts[0])}${curve(pts.slice(1, -1), false)}L${P(...pts[pts.length - 1])}Z`;
  let out = pathEl(shape, o.color ?? G.hedge);
  // front face darker (form), top lit
  const lower = [];
  for (let xx = x0; xx <= x1 + 0.1; xx += (x1 - x0) / 12) lower.push([xx, baseAt(xx) - h * 0.32]);
  out += pathEl(`${curve(lower)}L${P(x1, baseAt(x1) + 2)}L${P(x0, baseAt(x0) + 2)}Z`, G.hedgeDeep, op(0.8));
  const crest = pts.filter((_, i) => i % 2 === 0 && i > 0 && i < pts.length - 1).map(([px, py]) => [px, py + 1]);
  if (crest.length > 2) out += strokeEl(curve(crest), C.ivory, 0.7, op(0.14));
  const tops = pts.filter((_, i) => i % 2 === 0 && i > 0 && i < pts.length - 1);
  let lit = '';
  for (const [px, py] of tops) lit += `M${P(px - 4, py + 2)}q4 -3 8 0`;
  out += strokeEl(lit, G.hedgeLit, 1.4, `${ROUND}${op(0.8)}`);
  const list = [];
  const n = o.blooms ?? Math.round((x1 - x0) / 11);
  for (let i = 0; i < n; i += 1) {
    const bx = range(r, x0 + 4, x1 - 4);
    list.push([bx, baseAt(bx) - h * range(r, 0.35, 0.95), range(r, 0.42, 0.7), r() * 72, (o.cols ?? BLOOMS)[i % (o.cols ?? BLOOMS).length], 0.92]);
  }
  return out + blossomsGrouped(list);
}

/** A flat stepping stone with a lit top edge and a contact shadow. */
function stepStone(r, x, y, w) {
  const h = w * 0.36;
  const pts = [];
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2;
    const k = range(r, 0.86, 1.06);
    pts.push([x + Math.cos(a) * w * k, y + Math.sin(a) * h * k]);
  }
  return (
    ell(x + 0.6, y + 1.4, w * 1.02, h * 0.95, C.nightDeep, op(0.32)) +
    pathEl(blob(pts), G.pathShade) +
    pathEl(blob(pts.map(([px, py]) => [lerp(x, px, 0.92) - 0.4, lerp(y, py, 0.86) - 0.8])), G.path, op(0.9)) +
    strokeEl(`M${P(x - w * 0.7, y - h * 0.4)}Q${P(x - w * 0.1, y - h * 1.05)} ${P(x + w * 0.6, y - h * 0.55)}`, C.ivory, 0.6, op(0.3))
  );
}

// ------------------------------------------------------------------------------------------------ garden-land

const TERRACE = { x: 110, y: -70, rx: 70, ry: 12 }; // the knoll the gate stands on (gate foot = its top centre)
const PERCH = [262, -34];

function gardenLand() {
  const r = mulberry32(1201);
  const isl = skyIsland(r, {
    cx: 0,
    cy: 0,
    rx: 270,
    ry: 56,
    depth: 158,
    lip: 11,
    tipT: 0.46,
    power: 1.35,
    roots: 22,
    rootW: 1.3,
    rootLen: 0.9,
    grassDiv: 9.5,
    tuftDiv: 6,
    mottleDiv: 22,
    bands: 2,
    cap: G.cap,
    earth: G.earth,
    tuft: G.tuft,
    rootFill: '#3A2E30',
    blooms: [C.lilacGrey, C.ivory, C.apricot, C.peach],
    bloomCount: 16,
    dot: C.lilacGrey,
  });
  const backY = (x) => -56 * Math.sqrt(Math.max(0, 1 - (x / 270) ** 2));

  // vines and blossoms hanging from the front lip (in front of the underside)
  let hang = '';
  let hangLeaves = '';
  const hangBlooms = [];
  for (const [vx, len] of [[-206, 46], [-146, 84], [-40, 58], [52, 92], [168, 70], [226, 34]]) {
    const y0 = isl.frontY(vx) + isl.lipAt(vx) - 2;
    const pts = [[vx, y0], [vx + range(r, -4, 4), y0 + len * 0.35], [vx + range(r, -6, 6), y0 + len * 0.7], [vx + range(r, -3, 3), y0 + len]];
    const v = vine(r, pts, { leaves: Math.round(len / 8.5), leafLen: [3.4, 6], blooms: Math.round(len / 22), bloomCols: [C.lilacGrey, C.ivory, C.apricot], stem: G.stem, leaf: G.vineLeaf });
    hang += v.stem;
    hangLeaves += v.leaves;
    hangBlooms.push(...v.blooms, [pts[3][0], pts[3][1] + 2, 0.5, r() * 72, C.ivory, 0.9]);
  }
  hang += hangLeaves + blossomsGrouped(hangBlooms);

  let back = '';
  // back-left: a lilac flowering tree
  back += contact(-228, -22, 30, 6, 0.35);
  back += bloomTree(r, -228, -24, 160, {
    spread: 74,
    clusters: 7,
    bloom: [C.lilacGrey, C.peach, C.ivory],
    leaves: ['#14302F', '#1B3F3C', '#245049', '#2E6157'],
    leafDensity: 1.6,
    leafScale: 2,
    bloomDensity: 0.52,
    bloomScale: 0.62,
    lean: 6,
  });
  // back hedges along the rim (gap behind the knoll)
  back += hedge(r, -200, -112, (x) => backY(x) + 6, 20, { cols: [C.ivory, C.lilacGrey] });
  back += hedge(r, -60, 34, (x) => backY(x) + 5, 18, { cols: [C.apricot, C.ivory] });
  back += hedge(r, 186, 246, (x) => backY(x) + 7, 17, { cols: [C.lilacGrey, C.peach] });
  // flower spikes behind the knoll framing the gate
  let spikes = '';
  for (const [sx, h, col] of [[32, 40, C.lilacGrey], [44, 52, C.apricot], [56, 36, C.lilacGrey], [166, 44, C.lilacGrey], [178, 56, C.peach], [192, 38, C.apricot]]) {
    spikes += spike(r, sx, backY(sx) - 2, h, col);
  }
  back += spikes;

  // the knoll the gate stands on: a mossy rise with a stone-edged top
  const { x: kx, y: ky, rx: krx, ry: kry } = TERRACE;
  let knoll = contact(kx, ky + 26, krx + 6, 8, 0.3);
  knoll += pathEl(`M${P(kx - krx, ky)}C${P(kx - krx - 8, ky + 14)} ${P(kx - krx * 0.6, ky + 28)} ${P(kx, ky + 28)}C${P(kx + krx * 0.6, ky + 28)} ${P(kx + krx + 8, ky + 14)} ${P(kx + krx, ky)}Z`, G.cap[3]);
  knoll += pathEl(`M${P(kx - krx, ky)}C${P(kx - krx - 4, ky + 9)} ${P(kx - krx * 0.6, ky + 18)} ${P(kx - 10, ky + 20)}L${P(kx - 30, ky + 6)}Z`, G.cap[2], op(0.8));
  knoll += ell(kx, ky, krx, kry, G.cap[2]) + ell(kx - 6, ky - 1.5, krx * 0.86, kry * 0.72, G.cap[1], op(0.9)) + ell(kx - 14, ky - 3, krx * 0.55, kry * 0.45, G.cap[0], op(0.35));
  knoll += strokeEl(`M${P(kx - krx + 3, ky - 3)}Q${P(kx - krx * 0.3, ky - kry - 2)} ${P(kx + krx * 0.4, ky - kry + 0.5)}`, C.ivory, 0.9, op(0.25));
  // edging stones along the front of the top
  let edge = '';
  let edgeLit = '';
  for (let i = 0; i <= 12; i += 1) {
    const a = Math.PI * (0.06 + (i / 12) * 0.88);
    const ex = kx + Math.cos(a) * krx * 0.99;
    const ey = ky + Math.sin(a) * kry * 0.99 + 1.6;
    const w = range(r, 4.4, 6.4);
    edge += `M${P(ex - w, ey)}q0 ${n1(-w * 0.8)} ${n1(w)} ${n1(-w * 0.8)}q${n1(w)} 0 ${n1(w)} ${n1(w * 0.8)}q0 ${n1(w * 0.5)} ${n1(-w)} ${n1(w * 0.5)}q${n1(-w)} 0 ${n1(-w)} ${n1(-w * 0.5)}Z`;
    edgeLit += `M${P(ex - w * 0.7, ey - w * 0.45)}q${n1(w * 0.6)} ${n1(-w * 0.4)} ${n1(w * 1.2)} 0`;
  }
  knoll += pathEl(edge, '#5E6670') + strokeEl(edgeLit, C.ivory, 0.6, op(0.32));
  // drips and tufts on the knoll face, two stepping stones up the front
  let kd = '';
  for (let i = 0; i < 12; i += 1) {
    const dx = range(r, -krx * 0.9, krx * 0.9);
    kd += leaf(kx + dx, ky + kry * Math.sqrt(1 - (dx / krx) ** 2) + 5, Math.PI / 2 + range(r, -0.3, 0.3), range(r, 3, 8), 1.8);
  }
  knoll += pathEl(kd, G.cap[4]);
  knoll += tufts(r, kx, ky - 2, krx * 0.9, kry * 0.7, 16, G.tuft, 0.8, 0.5);
  knoll += stepStone(r, kx - 2, ky + 21, 13) + stepStone(r, kx + 3, ky + 30, 12);
  knoll += blossomsGrouped([
    [kx - krx + 6, ky + 4, 0.5, 10, C.ivory, 0.92],
    [kx - krx + 14, ky + 12, 0.45, 40, C.lilacGrey, 0.92],
    [kx + krx - 8, ky + 6, 0.5, 20, C.apricot, 0.92],
    [kx + krx - 16, ky + 14, 0.42, 50, C.ivory, 0.92],
    [kx - 34, ky + 18, 0.4, 30, C.peach, 0.9],
    [kx + 30, ky + 20, 0.4, 60, C.ivory, 0.9],
  ]);
  back += knoll;

  // flower beds: back-left bed (stone-edged), right bed
  let beds = '';
  const bed = (bx, by, brx, bry, items) => {
    let out = ell(bx, by + 1, brx + 2, bry + 1.6, C.nightDeep, op(0.25)) + ell(bx, by, brx, bry, '#3B2E2A') + ell(bx - 2, by - 1, brx * 0.9, bry * 0.7, '#4A3A31', op(0.8));
    out += pebbles(r, bx, by + bry * 0.9, Math.round(brx / 5), brx * 0.9, '#55606A', [2, 3.4]);
    return out + items;
  };
  let bedL = '';
  for (let i = 0; i < 7; i += 1) {
    const sx = -134 + i * 13 + range(r, -3, 3);
    bedL += spike(r, sx, -36 + range(r, -3, 3), range(r, 24, 40), [C.lilacGrey, C.apricot, C.ivory, C.lilacGrey, C.peach][i % 5]);
  }
  bedL += shrub(r, -146, -30, 16, 10, G.hedge, [C.ivory, C.lilacGrey], 5);
  bedL += shrub(r, -48, -30, 14, 9, G.hedge, [C.apricot, C.peach], 4);
  beds += bed(-96, -32, 52, 8, bedL);
  let bedR = '';
  for (let i = 0; i < 5; i += 1) bedR += spike(r, 176 + i * 11 + range(r, -2, 2), -16 + range(r, -2, 2), range(r, 22, 34), [C.peach, C.lilacGrey, C.apricot, C.ivory, C.lilacGrey][i]);
  beds += bed(196, -14, 30, 6, bedR);

  // stepping-stone path: left stone point, round the front, up to the knoll and on to the branch (gaps at the stones)
  let path = '';
  const route = [[-246, 4], [-214, 20], [-120, 26], [-80, 16], [-42, 4], [-8, -10], [70, -34], [150, -24], [182, 6], [212, 22]];
  for (const [px, py] of route) path += stepStone(r, px + range(r, -2, 2), py + range(r, -1, 1), range(r, 9, 12));

  // front: ferns, shrubs and small flower clumps along the front rim (clear of the stone points)
  let front = '';
  front += fern(r, -254, 22, 30, G.leafDark, C.moss) + fern(r, 252, 18, 24, G.leafDark, C.moss, 4);
  front += shrub(r, -96, 46, 20, 11, G.hedge, [C.lilacGrey, C.ivory], 6);
  front += shrub(r, 96, 46, 22, 12, G.hedge, [C.apricot, C.ivory, C.peach], 7);
  front += shrub(r, -18, 52, 14, 8, G.hedgeDeep, [C.ivory], 4);
  front += shrub(r, 186, 40, 16, 9, G.hedge, [C.lilacGrey, C.peach], 5) + spike(r, 170, 44, 24, C.apricot) + spike(r, 200, 42, 20, C.lilacGrey);
  front += shrub(r, -226, 4, 12, 8, G.hedgeDeep, [C.apricot, C.ivory], 4);
  front += spike(r, -128, 50, 26, C.apricot) + spike(r, -120, 52, 20, C.lilacGrey) + spike(r, 128, 48, 28, C.lilacGrey) + spike(r, 138, 50, 20, C.ivory);
  const meadow = [];
  for (let i = 0; i < 18; i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.92;
    const mx = Math.cos(a) * 270 * d;
    const my = Math.sin(a) * 56 * d;
    if (Math.hypot((mx + 170) / 40, (my - 22) / 18) < 1 || Math.hypot((mx - 30) / 40, (my + 30) / 16) < 1) continue;
    meadow.push([mx, my, range(r, 0.3, 0.46), r() * 72, BLOOMS[i % 4], 0.85]);
  }
  front += blossomsGrouped(meadow);
  // fireflies over the beds
  front += pathEl(starPath([[-120, -78, 0.9], [-62, -66, 0.7], [-176, -60, 0.6], [206, -60, 0.8], [150, -100, 0.6], [-6, -60, 0.6]]), C.paleGold, op(0.75));
  front += pathEl(starPath([[-120, -78, 2.4], [206, -60, 2.2]]), C.paleGold, op(0.15));

  // the flowering branch on the right rim, its tip a perch at PERCH
  const [px, py] = PERCH;
  let branch = contact(228, 34, 12, 3, 0.35);
  // a secondary sprig behind, rising up and to the left
  const sprig = [[222, 4], [214, -30], [204, -66], [198, -96]];
  branch += pathEl(taper(sprig, 4, 1.2), G.wood);
  const sprigV = vine(r, sprig, { leaves: 8, leafLen: [4, 7], blooms: 0, stem: G.wood, leaf: G.vineLeaf, width: 0.1 });
  branch += sprigV.leaves;
  const main = [[228, 36], [222, 14], [224, -8], [236, -24], [250, -31.5], [px, py + 2.4], [274, py + 0.6], [282, py - 3]];
  branch += pathEl(taper(main, 8, 2.2), G.wood);
  branch += strokeEl(curve(main.slice(1, 6).map(([x, y]) => [x - 1.2, y - 1.6])), G.woodLit, 1, `${ROUND}${op(0.7)}`);
  // a small fork below the perch with hanging blossoms
  branch += pathEl(taper([[244, -28], [252, -16], [256, -2]], 2.4, 0.8), G.wood);
  const bv = vine(r, [[230, 26], [226, 8], [230, -12], [244, -26]], { leaves: 7, leafLen: [4, 6.5], blooms: 0, stem: G.stem, leaf: G.vineLeaf, width: 0.8 });
  branch += bv.stem + bv.leaves;
  let bl = '';
  for (const [lx, ly, a] of [[262, -30, 1.9], [270, -31, 1.2], [280, -35, -0.5], [246, -29, 2.6], [236, -20, 3.2]]) bl += leaf(lx, ly, a, 7, 2.2);
  branch += pathEl(bl, G.vineLeaf);
  const flowers = [];
  for (const [bx, by] of [[198, -98], [204, -88], [194, -84], [210, -74], [200, -70], [208, -58], [216, -44], [212, -30]]) {
    flowers.push([bx + range(r, -3, 3), by + range(r, -3, 3), range(r, 0.8, 1.15), r() * 72, [C.lilacGrey, C.ivory, C.apricot][flowers.length % 3], 0.94]);
  }
  for (const [bx, by] of [[256, 2], [252, -8], [262, -22], [276, -27], [284, -40], [240, -18], [232, -2]]) {
    flowers.push([bx + range(r, -2, 2), by, range(r, 0.6, 0.9), r() * 72, [C.ivory, C.peach, C.lilacGrey][flowers.length % 3], 0.94]);
  }
  branch += blossomsGrouped(flowers);
  // a lit ivory rim on the perch's top so feet read as standing on it
  branch += strokeEl(`M${P(px - 10, py - 0.2)}Q${P(px, py - 1.2)} ${P(px + 10, py - 0.4)}`, C.ivory, 0.7, op(0.35));

  // order: underside, hanging vines, surface, back props, path, beds, branch, front props, front rim
  return isl.back + hang + isl.top + back + path + beds + branch + isl.front + front;
}

// ------------------------------------------------------------------------------------------------ the gate

const GATE = { post: 40, pw: 4.6, top: -72, R: 40, t: 7 };

/** Lattice door between hinge u=0 and free edge u=1 (v=0 bottom .. 1 top), mapped through `map(u, v)`. */
function latticeDoor(map, crown, o = {}) {
  const wood = o.wood ?? G.wood;
  const edge = (u0, v0, u1, v1) => `M${P(...map(u0, v0))}L${P(...map(u1, v1))}`;
  const outline = [];
  for (let i = 0; i <= 8; i += 1) outline.push(map(i / 8, 1 + crown(i / 8)));
  const frame = poly([map(0, 0), ...outline, map(1, 0)]);
  let out = pathEl(frame, C.nightDeep, op(o.back ?? 0.35));
  // diagonal lattice: two families of bars
  let lat = '';
  for (let k = -6; k <= 6; k += 1) {
    const c = k * 0.22;
    const pts1 = [];
    const pts2 = [];
    for (let i = 0; i <= 40; i += 1) {
      const u = i / 40;
      const v1 = (u - c) * 0.9;
      const v2 = (c - u) * 0.9 + 0.5;
      if (v1 >= 0 && v1 <= 1 + crown(u) - 0.03) pts1.push(map(u, v1));
      if (v2 >= 0 && v2 <= 1 + crown(u) - 0.03) pts2.push(map(u, v2));
    }
    // the map is affine along each bar, so a bar is a straight segment: keep only its ends
    if (pts1.length > 1) lat += `M${P(...pts1[0])}L${P(...pts1[pts1.length - 1])}`;
    if (pts2.length > 1) lat += `M${P(...pts2[0])}L${P(...pts2[pts2.length - 1])}`;
  }
  out += strokeEl(lat, wood, o.bar ?? 1.3, op(0.95));
  out += strokeEl(lat, C.ivory, 0.35, op(0.12));
  // stiles and rails
  let frameD = `M${P(...map(0, 0))}L${P(...map(0, 1 + crown(0)))}M${P(...map(1, 0))}L${P(...map(1, 1 + crown(1)))}`;
  frameD += `M${P(...map(0, 0.04))}L${P(...map(1, 0.04))}M${P(...map(0, 0.55))}L${P(...map(1, 0.55))}`;
  frameD += `M${outline.map((p) => P(...p)).join('L')}`;
  out += strokeEl(frameD, wood, o.frame ?? 2.6, ' stroke-linejoin="round"');
  out += strokeEl(`M${outline.map((p) => P(p[0], p[1] - 0.8)).join('L')}`, G.woodLit, 0.7, op(0.7));
  return out;
}

function gate(open) {
  const r = mulberry32(1210);
  const { post, pw, top, R, t } = GATE;
  let out = contact(0, 0, 52, 4.4, 0.4);
  // soft inner glow through the open arch (flat, stacked, low opacity)
  const inner = (inset) => `M${P(-post + pw + inset, -1)}L${P(-post + pw + inset, top)}A${n1(R - t / 2 - inset + 2)} ${n1(R - t / 2 - inset + 2)} 0 0 1 ${P(post - pw - inset, top)}L${P(post - pw - inset, -1)}Z`;
  if (open) {
    out += pathEl(inner(0), C.amber, op(0.2));
    out += pathEl(inner(7), C.amber, op(0.2));
    out += pathEl(inner(14), C.paleGold, op(0.26));
    out += pathEl(inner(21), C.ivory, op(0.24));
    out += pathEl(inner(27), C.ivory, op(0.26));
    out += ell(0, -2, 32, 4.6, C.amber, op(0.35)) + ell(0, -2, 18, 2.8, C.ivory, op(0.4));
    out += pathEl(starPath([[-12, -30, 0.9], [9, -46, 0.8], [-4, -64, 0.7], [15, -18, 0.6], [-18, -54, 0.55], [3, -86, 0.6]]), C.ivory, op(0.8));
    out += pathEl(sparkle(-2, -40, 4) + sparkle(13, -70, 2.6), C.paleGold, op(0.6));
  } else {
    out += pathEl(inner(0), C.nightDeep, op(0.18));
  }
  const pre = out;
  out = '';
  // threshold stone
  out += ell(0, -0.6, 30, 3.6, '#4B525C') + strokeEl('M-26 -2Q0 -4.6 26 -2', C.ivory, 0.6, op(0.25));
  // posts: wooden, with stone footings and brass caps
  for (const s of [-1, 1]) {
    const x = s * post;
    out += contact(x, 0, 9, 2, 0.4);
    out += pathEl(`M${P(x - 7, 0)}L${P(x - 6, -8)}H${n1(x + 6)}L${P(x + 7, 0)}Z`, '#4B525C') + strokeEl(`M${P(x - 6, -7.6)}H${n1(x + 6)}`, C.ivory, 0.6, op(0.3));
    out += pathEl(`M${P(x - pw, -8)}V${n1(top)}H${n1(x + pw)}V-8Z`, G.wood);
    out += pathEl(`M${P(x - pw, -8)}V${n1(top)}H${n1(x - pw + 2.2)}V-8Z`, G.woodLit, op(0.6));
    out += pathEl(`M${P(x + pw - 1.6, -8)}V${n1(top)}H${n1(x + pw)}V-8Z`, G.woodDark, op(0.8));
    out += strokeEl(`M${P(x - pw, -30)}h${n1(pw * 2)}M${P(x - pw, -52)}h${n1(pw * 2)}`, G.woodDark, 0.6, op(0.8));
  }
  // the arch: a bent wooden hoop (two layers) with a brass keystone
  const arcD = (rr) => `M${P(-rr, top)}A${n1(rr)} ${n1(rr)} 0 0 1 ${P(rr, top)}`;
  out += strokeEl(arcD(R), G.woodDark, t + 1.4);
  out += strokeEl(arcD(R), G.wood, t);
  out += strokeEl(arcD(R + t / 2 - 1.2), G.woodLit, 1, op(0.7));
  out += pathEl(`M${P(-3.6, top - R - 5)}H3.6L2.6 ${n1(top - R + 4.6)}H-2.6Z`, C.brass) + strokeEl(`M${P(-3, top - R - 4)}H3`, C.ivory, 0.5, op(0.5));
  const back = out;
  out = '';

  // doors
  const crown = (u) => 0.1 * Math.sin(u * Math.PI * 0.5);
  const doorH = 58;
  const hinge = post - pw;
  if (!open) {
    for (const s of [-1, 1]) {
      const map = (u, v) => [s * (hinge - u * (hinge - 0.6)), -3 - v * doorH];
      out += latticeDoor(map, (u) => crown(u));
    }
    out += circ(-2.4, -32, 1.6, 'none', ` stroke="${C.brass}" stroke-width=".9"`) + circ(2.4, -32, 1.6, 'none', ` stroke="${C.brass}" stroke-width=".9"`);
    out += strokeEl('M0 -3V-62', G.woodDark, 0.8, op(0.9));
  } else {
    // swung outward past the posts, towards the viewer: foreshortened, the free edge lower
    for (const s of [-1, 1]) {
      const map = (u, v) => [s * (hinge + u * 15.5), -3 + u * 7 - v * doorH * (1 - u * 0.05)];
      out += latticeDoor(map, (u) => crown(1 - u), { back: 0.5 });
    }
  }

  const doors = out;
  out = '';
  // vines wrapping the posts and the arch, dense blossom clusters at the crown and shoulders
  let stems = '';
  let leaves = '';
  const blooms = [];
  for (const s of [-1, 1]) {
    const x = s * post;
    const pts = [];
    for (let i = 0; i <= 10; i += 1) pts.push([x + Math.sin(i * 1.4) * (pw + 0.8) * s, -6 - i * 6.8]);
    const v = vine(r, pts, { leaves: 12, leafLen: [3.6, 6], stem: G.stem, leaf: G.vineLeaf, width: 1 });
    stems += v.stem;
    leaves += v.leaves;
  }
  const arcPts = [];
  for (let i = 0; i <= 18; i += 1) {
    const a = Math.PI + (i / 18) * Math.PI;
    const rr = R + Math.sin(i * 1.7) * 3;
    arcPts.push([Math.cos(a) * rr, top + Math.sin(a) * rr]);
  }
  const av = vine(r, arcPts, { leaves: 26, leafLen: [4, 7.4], stem: G.stem, leaf: G.vineLeaf, width: 1.1 });
  stems += av.stem;
  leaves += av.leaves;
  // a second, darker leaf layer behind the lit one along the arch
  let dark = '';
  for (let i = 0; i < 30; i += 1) {
    const a = Math.PI + range(r, 0.02, 0.98) * Math.PI;
    const rr = R + range(r, -4, 6);
    dark += leaf(Math.cos(a) * rr, top + Math.sin(a) * rr, a + range(r, -1.2, 1.2), range(r, 5, 9), 2.4);
  }
  out += pathEl(dark, G.leafDark);
  out += stems + leaves;
  // hanging tendrils inside the arch
  let tendrils = '';
  let tl = '';
  for (const [x0, len] of [[-22, 22], [-8, 14], [6, 26], [20, 16]]) {
    const y0 = top - Math.sqrt(Math.max(0, (R - t / 2) ** 2 - x0 * x0)) + 2;
    tendrils += `M${P(x0, y0)}q${n1(range(r, -3, 3))} ${n1(len / 2)} ${n1(range(r, -2, 2))} ${n1(len)}`;
    for (let k = 1; k <= 3; k += 1) tl += leaf(x0 + range(r, -1.5, 1.5), y0 + (len * k) / 3.4, Math.PI / 2 + (k % 2 ? -0.8 : 0.8), 3.6, 1.2);
    blooms.push([x0, y0 + len + 1.4, 0.42, r() * 72, k2col(x0), 0.92]);
  }
  out += strokeEl(tendrils, G.stem, 0.8, ROUND) + pathEl(tl, G.vineLeaf, op(0.9));
  for (let i = 0; i < 34; i += 1) {
    // more blossoms towards the crown and the shoulders
    const t0 = r();
    const tt = t0 < 0.5 ? 0.5 + (t0 - 0.25) * 0.8 : t0 < 0.75 ? 0.18 + (t0 - 0.5) * 0.5 : 0.82 - (t0 - 0.75) * 0.5;
    const a = Math.PI + tt * Math.PI;
    const rr = R + range(r, -3, 6);
    blooms.push([Math.cos(a) * rr, top + Math.sin(a) * rr, range(r, 0.6, 1.05), r() * 72, BLOOMS[i % BLOOMS.length], 0.95]);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 6; i += 1) blooms.push([s * post + range(r, -5, 5), range(r, -68, -12), range(r, 0.45, 0.7), r() * 72, BLOOMS[(i + 2) % 4], 0.92]);
  out += blossomsGrouped(blooms);
  // grass at the feet
  out += tufts(r, -post, -1, 10, 1.6, 9, G.tuft, 0.8, 0.6, [2.5, 6]) + tufts(r, post, -1, 10, 1.6, 9, G.tuft, 0.8, 0.6, [2.5, 6]);
  return { pre, back, doors, front: out };
}
// the frame (posts, hoop) and the vines are identical in both states: kept once in <defs>, drawn with <use>
const GATE_CLOSED = gate(false);
const GATE_OPEN = gate(true);
const gateSymbol = (p) => `${p.pre}<use href="#gd-gate-frame"/>${p.doors}<use href="#gd-gate-vines"/>`;
function k2col(x) {
  return x < 0 ? C.ivory : C.lilacGrey;
}

// ------------------------------------------------------------------------------------------------ the flower

function flower(open) {
  const r = mulberry32(1220);
  let out = contact(0, 0, 7, 1.4, 0.35);
  const headY = open ? -43 : -40;
  // stem and leaves (fixed greens)
  out += pathEl(taper([[0, 0], [1.4, -12], [-0.8, -26], [0, headY + 3]], 2, 1.2), G.stem);
  out += strokeEl(`M${P(-0.4, -2)}Q${P(0.8, -14)} ${P(-1.2, -26)}`, C.moss, 0.5, op(0.6));
  const leafCol = '#3D6B57';
  out += pathEl(leaf(0, -1, -2.35, 17, 3.4), G.leafDark) + pathEl(leaf(0, -1.5, -0.62, 15, 3.2), leafCol);
  out += pathEl(leaf(0.4, -20, -0.5, 11, 2.6), leafCol) + pathEl(leaf(-0.4, -27, -2.7, 8.4, 2.2), G.leafDark);
  out += strokeEl('M0 -1.5L10.5 -9.5M0.4 -20L8.6 -24.4', C.sage, 0.4, op(0.45));
  if (!open) {
    // a furled bud: spiral-wrapped petals in currentColor, sepals clasping its foot
    const bud = 'M0 -38C-4.6 -39 -5.6 -44 -4.6 -48C-3.6 -52 -1.4 -55 0.8 -57.4C2.4 -54.6 4.6 -51.6 4.8 -47.4C5 -43 3.8 -39 0 -38Z';
    out += pathEl(bud, 'currentColor');
    out += pathEl('M0.8 -57.4C2.4 -54.6 4.6 -51.6 4.8 -47.4C5 -43 3.8 -39 0 -38C2.4 -41 2.8 -46 0.8 -57.4Z', C.nightDeep, op(0.3));
    out += strokeEl('M-3.8 -41.4Q0 -45 3.6 -49.6M-4.4 -46.6Q-1 -50 1.8 -54.6', C.nightDeep, 0.5, op(0.35));
    out += strokeEl('M-3.6 -47Q-3 -52 0.2 -55.6', C.ivory, 0.6, `${ROUND}${op(0.45)}`);
    out += pathEl(leaf(0, -37, -1.95, 8.6, 2.2), '#3D6B57') + pathEl(leaf(0, -37, -1.2, 8, 2), G.stem);
    out += pathEl(leaf(0, -37.4, -1.6, 6.4, 1.6), C.moss, op(0.9));
    return out;
  }
  // open: a wide cup of petals seen slightly from above, a bright gold centre
  const cy = headY;
  const petal = (a, len, w, sq) => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = (u, v) => [u * len * ca - v * w * sa, cy + (u * len * sa + v * w * ca) * sq];
    return blob([p(0.05, 0), p(0.4, 0.8), p(0.8, 0.95), p(1, 0.45), p(1.04, -0.1), p(0.88, -0.8), p(0.42, -0.8)]);
  };
  // back ring: petals standing up behind the centre (the cup's far wall), darker
  let backD = '';
  for (let i = 0; i < 6; i += 1) backD += petal(-Math.PI + (i + 0.5) * (Math.PI / 6) + range(r, -0.06, 0.06), 14, 6.4, 0.9);
  out += pathEl(backD, 'currentColor') + pathEl(backD, C.nightDeep, op(0.34));
  // glow behind the centre
  out += ell(0, cy, 10, 6, C.paleGold, op(0.22));
  // front ring: petals flaring out and towards the viewer
  let frontD = '';
  const fa = [];
  const SQ = 0.5;
  for (let i = 0; i < 7; i += 1) fa.push(-0.12 + (i / 6) * (Math.PI + 0.24) + range(r, -0.05, 0.05));
  for (const a of fa) frontD += petal(a, 16.5, 6.6, SQ);
  out += pathEl(frontD, 'currentColor');
  // shading at the petal bases and etched veins, lit tips
  let veins = '';
  let tips = '';
  for (const a of fa) {
    const tip = [Math.cos(a) * 14, cy + Math.sin(a) * SQ * 14];
    veins += `M${P(Math.cos(a) * 3, cy + Math.sin(a) * SQ * 3)}L${P(...tip)}`;
    tips += `M${P(Math.cos(a - 0.2) * 12, cy + Math.sin(a - 0.2) * SQ * 12 - 1.6)}Q${P(Math.cos(a) * 13.4, cy + Math.sin(a) * SQ * 13.4 - 2.4)} ${P(Math.cos(a + 0.2) * 12, cy + Math.sin(a + 0.2) * SQ * 12 - 1.6)}`;
  }
  out += ell(0, cy + 1.6, 8.4, 4.6, C.nightDeep, op(0.16));
  out += strokeEl(veins, C.nightDeep, 0.45, op(0.3)) + strokeEl(tips, C.ivory, 0.6, `${ROUND}${op(0.5)}`);
  // centre: amber disc, pale-gold crown, ivory stamens
  out += ell(0, cy, 4.6, 3.2, C.amber) + ell(-0.5, cy - 0.6, 3, 2, C.paleGold) + ell(-1, cy - 1, 1.2, 0.8, C.ivory, op(0.9));
  const st = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    st.push([Math.cos(a) * 5.6, cy - 1.4 + Math.sin(a) * 3.2, 0.55]);
  }
  out += pathEl(starPath(st), C.ivory, op(0.9));
  out += pathEl(starPath([[-9, cy - 10, 0.6], [8, cy - 13, 0.5], [12, cy - 6, 0.4]]), C.paleGold, op(0.7));
  return out;
}

// ------------------------------------------------------------------------------------------------ the bloomwing

const BLOOMWING_POSES = {
  sleep: { cy: -14, wing: 'fold', antenna: 'droop', eyes: 'closed', beak: 'shut', dim: true },
  awake: { cy: -16, wing: 'open', antenna: 'up', eyes: 'open', beak: 'shut', dim: false },
  sing: { cy: -16.6, wing: 'up', antenna: 'up', eyes: 'sing', beak: 'open', dim: false, notes: true },
};

/** A small round moth-bird of the garden: four petal wings (apricot over lilac), a petal crest, glowing antenna tips. */
function bloomwing(name) {
  const p = BLOOMWING_POSES[name];
  const dim = p.dim;
  const col = dim
    ? { body: '#5A5470', deep: '#46415A', belly: '#8E8698', up: '#857680', upIn: '#97868C', lo: '#6E6880', loIn: '#827C92', beak: '#9A8460', rim: '#8E88A2', tip: C.ivoryDim, eye: '#141A28', crest: '#8A8296' }
    : { body: '#A79DC0', deep: '#7F7499', belly: C.ivory, up: C.apricot, upIn: C.peach, lo: C.lilacGrey, loIn: '#E4DEEC', beak: C.amber, rim: C.ivory, tip: C.paleGold, eye: '#121726', crest: C.ivory };
  const cy = p.cy;
  const R = 10.2;
  let out = contact(0, 0, 8, 1.6, dim ? 0.22 : 0.28);

  // petal wing from base b along angle a (degrees, screen), length L, width W
  const petalWing = (b, a, L, W, fill, inFill, vein) => {
    const pts = [[0, 0], [L * 0.3, W * 0.48], [L * 0.72, W * 0.56], [L, W * 0.12], [L * 0.86, -W * 0.34], [L * 0.42, -W * 0.46]].map((q) => {
      const [x, y] = rot(q, a);
      return [b[0] + x, b[1] + y];
    });
    const inPts = pts.map(([x, y]) => [lerp(b[0], x, 0.62), lerp(b[1], y, 0.62)]);
    const tip = rot([L * 0.88, 0], a);
    return pathEl(blob(pts), fill) + pathEl(blob(inPts), inFill, op(0.8)) + strokeEl(`M${P(...b)}L${P(b[0] + tip[0], b[1] + tip[1])}`, vein, 0.5, op(0.6));
  };
  const wings = (front) => {
    let w = '';
    for (const s of [-1, 1]) {
      const sh = [s * 5.4, cy - 3];
      const ang = (deg) => (s > 0 ? deg : 180 - deg);
      if (p.wing === 'fold' && front) {
        w += petalWing([s * 6, cy - 6], ang(76), 13, 6.4, col.up, col.upIn, col.deep);
      } else if (p.wing === 'open' && !front) {
        w += petalWing([sh[0], sh[1] + 3], ang(26), 11.5, 7, col.lo, col.loIn, col.deep);
        w += petalWing(sh, ang(-24), 15.5, 8.4, col.up, col.upIn, col.deep);
      } else if (p.wing === 'up' && !front) {
        w += petalWing([sh[0], sh[1] + 2], ang(-8), 12, 7, col.lo, col.loIn, col.deep);
        w += petalWing([sh[0], sh[1] - 1], ang(-58), 16, 8.4, col.up, col.upIn, col.deep);
      } else if (p.wing === 'fold' && !front) {
        w += petalWing([s * 5, cy + 1], ang(58), 10, 5.6, col.lo, col.loIn, col.deep);
      }
    }
    return w;
  };
  out += wings(false);
  // tail petals
  for (const s of [-1, 1]) {
    const b = [s * 4, cy + 6];
    const [x1, y1] = rot([9, 0], s > 0 ? 40 : 140);
    out += pathEl(leaf(b[0], b[1], Math.atan2(y1, x1), 9, 2.6), col.lo, op(0.95));
  }
  // antennae with glowing tips
  for (const s of [-1, 1]) {
    const a0 = [s * 2.6, cy - R + 1.6];
    const tip = p.antenna === 'up' ? [s * 8, cy - R - 10.6] : [s * 10.4, cy - R - 1.4];
    const ctrl = p.antenna === 'up' ? [s * 2.2, cy - R - 8] : [s * 6, cy - R - 6];
    out += strokeEl(`M${P(...a0)}Q${P(...ctrl)} ${P(...tip)}`, col.deep, 0.8, ROUND);
    out += circ(tip[0], tip[1], 2.2, col.tip, op(dim ? 0.1 : 0.22)) + circ(tip[0], tip[1], 1.2, col.tip, op(dim ? 0.6 : 1));
  }
  // round body: lit rim copy offset up-left, body, form shadow lower right, belly
  const body = (rr) => {
    const pts = [];
    for (let i = 0; i < 22; i += 1) {
      const a = (i / 22) * Math.PI * 2;
      const k = i % 2 ? 0.95 : 1;
      pts.push([Math.cos(a) * rr * k, cy + Math.sin(a) * rr * k * 0.96]);
    }
    return blob(pts);
  };
  out += g(pathEl(body(R), col.rim), `${tr(-0.8, -0.8)}${op(dim ? 0.3 : 0.55)}`);
  out += pathEl(body(R), col.body);
  out += pathEl(`M${P(R * 0.98, cy - 2)}Q${P(R * 0.9, cy + R * 0.9)} ${P(-R * 0.2, cy + R * 0.98)}Q${P(R * 0.5, cy + R * 0.5)} ${P(R * 0.98, cy - 2)}Z`, col.deep, op(0.8));
  out += ell(0, cy + R * 0.42, R * 0.56, R * 0.46, col.belly, op(dim ? 0.3 : 0.55));
  out += strokeEl(`M${P(-4, cy + 3.4)}q1 1 2 0q1 1 2 0q1 1 2 0q1 1 2 0`, col.deep, 0.5, op(0.45));
  // petal crest between the antennae
  out += pathEl(leaf(0, cy - R + 1.4, -Math.PI / 2, 6.4, 2.4) + leaf(-0.8, cy - R + 1.6, -Math.PI / 2 - 0.5, 5, 2) + leaf(0.8, cy - R + 1.6, -Math.PI / 2 + 0.5, 5, 2), col.crest, op(dim ? 0.6 : 0.95));
  // folded wings wrap the body like a closed bud
  out += wings(true);
  // eyes
  const ey = cy - 2.6;
  if (p.eyes === 'closed') {
    out += strokeEl(`M${P(-6, ey)}q1.6 1.5 3.2 0M${P(2.8, ey)}q1.6 1.5 3.2 0`, col.eye, 0.85, ROUND);
  } else {
    const ery = p.eyes === 'sing' ? 1.6 : 2.2;
    out += ell(-4, ey, 1.8, ery, col.eye) + ell(4, ey, 1.8, ery, col.eye);
    out += circ(-3.5, ey - 0.8, 0.7, C.ivory) + circ(4.5, ey - 0.8, 0.7, C.ivory);
  }
  // cheeks (pale-gold mineral dots)
  out += pathEl(starPath([[-7, ey + 2.6, 0.7], [7, ey + 2.6, 0.7]]), C.paleGold, op(dim ? 0.3 : 0.8));
  // beak: shut = a small diamond; open = parted with a dark gap
  if (p.beak === 'shut') {
    out += pathEl(`M${P(-1.7, cy + 0.2)}L${P(0, cy - 1)}L${P(1.7, cy + 0.2)}L${P(0, cy + 2.8)}Z`, col.beak);
    out += strokeEl(`M${P(-1.7, cy + 0.2)}L${P(1.7, cy + 0.2)}`, col.deep, 0.4, op(0.6));
  } else {
    out += pathEl(`M${P(-1.9, cy - 0.2)}L${P(0, cy - 1.4)}L${P(1.9, cy - 0.2)}Z`, col.beak);
    out += pathEl(`M${P(-1.6, cy + 0.4)}L${P(1.6, cy + 0.4)}L${P(0, cy + 2.6)}Z`, col.eye);
    out += pathEl(`M${P(-1.6, cy + 1.6)}L${P(1.6, cy + 1.6)}L${P(0, cy + 3.8)}Z`, col.beak);
  }
  // feet gripping the perch
  let feet = '';
  for (const s of [-1, 1]) feet += `M${P(s * 3.2, cy + R * 0.86)}L${P(s * 3.2, -0.8)}M${P(s * 3.2 - 1.6, 0)}L${P(s * 3.2, -0.9)}L${P(s * 3.2 + 1.6, 0)}`;
  out += strokeEl(feet, '#5E4632', 0.9, ROUND);
  if (p.notes) {
    // note-like motes rising from the song (drawn shapes, no text)
    const note = (x, y, s, c, o) => `<g${tr(x, y, -16)}${op(o)}>${ell(0, 0, 1.7 * s, 1.2 * s, c)}${strokeEl(`M${P(1.5 * s, -0.2)}V${n1(-5.6 * s)}q${n1(1.6 * s)} ${n1(0.8 * s)} ${n1(2.2 * s)} ${n1(2.6 * s)}`, c, 0.6, ROUND)}</g>`;
    out += note(14.6, -27, 1, C.paleGold, 0.9) + note(-15.8, -31, 0.85, C.paleGold, 0.9) + note(18.4, -36.4, 0.7, C.ivory, 0.75);
    out += pathEl(starPath([[-19.4, -22, 0.6], [20.6, -20, 0.5], [-11, -37, 0.5]]), C.ivory, op(0.8));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ assemble

const VB = {
  land: '-340 -230 680 520',
  gate: '-60 -130 120 140',
  flower: '-22 -60 44 64',
  bloomwing: '-24 -40 48 48',
};

buildSprite(root, {
  name: 'isl-garden',
  title: 'Harmonia G2: The Color Garden (public/art/isl-garden.svg). Origins in brass; dashed frames are the symbol viewBoxes.',
  sym: SYM,
  color: C.lilacGrey,
  shared: [
    ['gd-gate-frame', GATE_CLOSED.back, 0.2],
    ['gd-gate-vines', GATE_CLOSED.front, 0.2],
  ],
  symbols: [
    ['garden-land', VB.land, gardenLand(), 'The Color Garden (island)', 0.5],
    ['garden-gate-closed', VB.gate, gateSymbol(GATE_CLOSED), 'Garden gate: closed', 0.2],
    ['garden-gate-open', VB.gate, gateSymbol(GATE_OPEN), 'Garden gate: open', 0.2],
    ['garden-flower-closed', VB.flower, flower(false), 'Flower: closed (petals currentColor)', 0.1],
    ['garden-flower-open', VB.flower, flower(true), 'Flower: open (petals currentColor)', 0.1],
    ...Object.keys(BLOOMWING_POSES).map((k) => [`bloomwing-${k}`, VB.bloomwing, bloomwing(k), `Bloomwing: ${k}`, 0.1]),
  ],
});
