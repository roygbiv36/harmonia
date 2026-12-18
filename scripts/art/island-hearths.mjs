// Generates the G2 Twin Hearths island sprite (lesson: Em and G, "choose home").
//
//   node scripts/art/island-hearths.mjs .      (from the repo root)
//
// Output:
//   public/art/isl-hearths.svg   optimized runtime sprite, one <symbol> per piece with a fixed viewBox, placed with
//                                <use href="art/isl-hearths.svg#ID" x y width height> at scale 1
//   art/isl-hearths.svg          editable master sheet (one Inkscape layer per piece, viewBoxes as dashed guides)
//
// Symbols (origin in brackets):
//   hearths-land             -340 -200 680 440   two islets [between them]; tops (-180, 0) and (180, -8), rx 120 ry 28;
//                                                open sky between x -60 and 60 for the game's rope bridge
//   hearth-cold / hearth-lit -32 -70 64 76       ring of stones, fire pit, log stack [base centre]
//   camp                     -52 -86 104 92      tent, lantern pole, bedroll [tent base centre]
//   smoke                    -24 -170 48 176     rising smoke curl for a lit hearth [base]
//
// Same art language as the G1 kit (scripts/art/game-art.mjs), in a warm palette: ochre grass, amber, copper, bark.
// Rose/pink is reserved for UI feedback and never used.
import {
  C,
  P,
  ROUND,
  blob,
  bloomTree,
  blossomsGrouped,
  buildSprite,
  circ,
  contact,
  curve,
  ell,
  fern,
  glow,
  handLantern,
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
  shrub,
  skyIsland,
  starPath,
  strokeEl,
  taper,
  tr,
  tufts,
  useBlossom,
  g,
} from './island-g2-lib.mjs';

const root = process.argv[2] ?? process.cwd();
const SYM = 'ht-b5';
useBlossom(SYM);

// warm palette on the night: ochre grass, amber, copper, bark browns
const H = {
  cap: ['#B09660', '#97804D', '#857044', '#685733', '#4F4127'],
  earth: ['#3A2D28', '#302520', '#271D1A', '#1D1614'],
  tuft: '#DCC68E',
  root: '#3E2A1E',
  shrub: '#4A3A22',
  shrubDeep: '#3A2D1B',
  stone: '#4A4140',
  stoneLit: '#625754',
  stoneShade: '#332C2C',
  bark: '#4A3424',
  barkLit: '#7A5A3C',
  barkDark: '#2E2018',
  canvas: '#D3C5A8',
  canvasSide: '#A99B80',
  canvasShade: '#7E715C',
};

// ------------------------------------------------------------------------------------------------ props

/** Small mushrooms (copper caps with ivory spots) clustered at (x, y). */
function mushrooms(r, x, y, n = 3) {
  let out = '';
  for (let i = 0; i < n; i += 1) {
    const mx = x + range(r, -7, 7);
    const my = y + range(r, -1.5, 1.5);
    const h = range(r, 3.6, 6.4);
    const w = h * range(r, 0.7, 0.95);
    out += contact(mx, my, w * 0.7, 1, 0.3);
    out += pathEl(`M${P(mx - 0.8, my)}V${n1(my - h)}H${n1(mx + 0.8)}V${n1(my)}Z`, C.ivoryDim);
    out += pathEl(`M${P(mx - w, my - h + 0.6)}Q${P(mx - w * 0.9, my - h - w * 0.9)} ${P(mx, my - h - w * 0.85)}Q${P(mx + w * 0.9, my - h - w * 0.9)} ${P(mx + w, my - h + 0.6)}Z`, i % 2 ? C.copper : '#A3633C');
    out += strokeEl(`M${P(mx - w * 0.7, my - h - w * 0.3)}Q${P(mx - w * 0.3, my - h - w * 0.8)} ${P(mx + w * 0.2, my - h - w * 0.8)}`, C.peach, 0.5, op(0.6));
    out += pathEl(starPath([[mx - w * 0.3, my - h - w * 0.35, 0.45], [mx + w * 0.35, my - h - w * 0.4, 0.4]]), C.ivory, op(0.85));
  }
  return out;
}

/** A fallen-log seat (side view): bark body, lit top, a pale end grain with rings. */
function logSeat(x, y, len, rad, flip = 1) {
  const x0 = x - (len / 2) * flip;
  const x1 = x + (len / 2) * flip;
  let out = contact(x, y + 1, len * 0.6, 2.4, 0.35);
  out += pathEl(`M${P(x0, y - rad * 2)}L${P(x1, y - rad * 2)}L${P(x1, y)}L${P(x0, y)}Z`, H.bark);
  out += pathEl(`M${P(x0, y - rad * 2)}L${P(x1, y - rad * 2)}L${P(x1, y - rad * 1.4)}L${P(x0, y - rad * 1.4)}Z`, H.barkLit, op(0.7));
  out += strokeEl(`M${P(lerp(x0, x1, 0.2), y - rad * 0.7)}h${n1(len * 0.25 * flip)}M${P(lerp(x0, x1, 0.55), y - rad * 1.2)}h${n1(len * 0.3 * flip)}`, H.barkDark, 0.6, op(0.8));
  out += ell(x1, y - rad, rad * 0.55, rad, '#C9A878') + ell(x1, y - rad, rad * 0.32, rad * 0.6, 'none', ` stroke="#8A6A44" stroke-width=".5"`);
  out += strokeEl(`M${P(x0, y - rad * 2 + 0.4)}L${P(x1, y - rad * 2 + 0.4)}`, C.ivory, 0.5, op(0.25));
  return out;
}

/** A low stone abutment at the inner edge of an islet (the game's rope bridge ties on here). */
function abutment(x, y) {
  let out = contact(x, y + 3, 13, 3, 0.35);
  out += pathEl(poly([[x - 11, y + 5], [x - 9, y - 4], [x - 3, y - 8], [x + 5, y - 7], [x + 10, y - 2], [x + 11, y + 5]]), H.stone);
  out += pathEl(poly([[x - 11, y + 5], [x - 9, y - 4], [x - 3, y - 8], [x - 2, y + 5]]), H.stoneLit, op(0.8));
  out += strokeEl(`M${P(x - 8, y - 3)}L${P(x - 2.4, y - 6.6)}L${P(x + 4.6, y - 6)}`, C.ivory, 0.6, op(0.25));
  out += strokeEl(`M${P(x - 6, y + 2)}H${n1(x + 7)}`, C.copper, 0.7, op(0.5));
  return out;
}

// ------------------------------------------------------------------------------------------------ hearths-land

function hearthsLand() {
  const r = mulberry32(1301);
  const common = {
    rx: 120,
    ry: 28,
    lip: 8,
    power: 1.3,
    roots: 10,
    rootLen: 0.9,
    grassDiv: 4.4,
    tuftDiv: 4.4,
    mottleDiv: 16,
    bands: 2,
    cap: H.cap,
    earth: H.earth,
    tuft: H.tuft,
    rootFill: H.root,
    blooms: [C.amber, C.paleGold, C.ivory],
    bloomCount: 8,
    dot: C.paleGold,
  };
  const L = skyIsland(r, { ...common, cx: -180, cy: 0, depth: 150, tipT: 0.56 });
  const R = skyIsland(r, { ...common, cx: 180, cy: -8, depth: 138, tipT: 0.44 });
  let body = L.back + R.back + L.top + R.top;

  // twin autumn trees, one behind each hearth (amber / copper leaves, pale-gold blossoms)
  body += contact(-152, -20, 22, 5, 0.35) + contact(150, -30, 22, 5, 0.35);
  body += bloomTree(r, -152, -22, 124, {
    spread: 60,
    clusters: 6,
    lean: -6,
    bloom: [C.paleGold, C.ivory, C.amber],
    leaves: ['#4A2C1C', '#6A3E24', '#8C5830', '#B27A3E'],
    mass: '#2E1B12',
    rim: C.amber,
    leafDensity: 2,
    leafScale: 1.7,
    bloomDensity: 0.3,
    bloomScale: 0.55,
  });
  body += bloomTree(r, 150, -32, 114, {
    spread: 54,
    clusters: 6,
    lean: 6,
    bloom: [C.paleGold, C.ivory, C.amber],
    leaves: ['#4E2A1A', '#73401F', '#9A5E2C', '#C08A44'],
    mass: '#301A10',
    rim: C.amber,
    leafDensity: 2,
    leafScale: 1.7,
    bloomDensity: 0.3,
    bloomScale: 0.55,
  });
  // falling leaves
  let fall = '';
  for (const [lx, ly, a] of [[-120, -60, 0.6], [-96, -34, 2.2], [-186, -40, 1.4], [118, -66, 2.8], [196, -50, 0.4], [92, -40, 1.9]]) fall += leaf(lx, ly, a, 4.4, 1.6);
  body += pathEl(fall, '#B27A3E', op(0.85));

  // back rims: low shrubs and boulders (behind the tent spots and between the props)
  body += shrub(r, -232, -22, 16, 10, H.shrub, [C.amber, C.paleGold], 4) + shrub(r, -84, -22, 14, 9, H.shrubDeep, [C.paleGold], 3);
  body += shrub(r, 226, -32, 15, 10, H.shrub, [C.paleGold, C.ivory], 4) + shrub(r, 84, -30, 12, 8, H.shrubDeep, [C.amber], 3);
  // stones and pebbles
  body += pebbles(r, -150, 18, 3, 12, H.stone) + pebbles(r, 140, 10, 3, 12, H.stone) + pebbles(r, -238, 14, 2, 8, H.stone) + pebbles(r, 230, 4, 2, 8, H.stone);
  // log seats beside the hearths, facing the gap
  body += logSeat(-80, 12, 22, 4, 1) + logSeat(84, 2, 22, 4, -1);
  // bridge abutments at the inner edges
  body += abutment(-68, -2) + abutment(68, -10);
  // worn earth rings round the hearth spots and the tent spots (where the game places them)
  for (const [hx, hy, w] of [[-112, -10, 30], [112, -18, 30], [-262, -12, 40], [262, -20, 40]]) body += ell(hx, hy + 1, w, w * 0.22, H.cap[3], op(0.45));
  // mushrooms, ferns, front shrubs
  body += mushrooms(r, -218, 18, 3) + mushrooms(r, 214, 10, 3) + mushrooms(r, -136, -24, 2);
  body += fern(r, -284, 6, 22, '#4A3A22', H.tuft, 4) + fern(r, 290, -4, 20, '#4A3A22', H.tuft, 4);
  body += shrub(r, -176, 26, 12, 7, H.shrubDeep, [C.peach, C.ivory], 3) + shrub(r, 186, 18, 12, 7, H.shrubDeep, [C.paleGold, C.ivory], 3);
  body += tufts(r, -180, 6, 100, 18, 40, H.tuft, 0.8, 0.5) + tufts(r, 180, -2, 100, 18, 40, H.tuft, 0.8, 0.5);
  // fireflies over the gap
  body += pathEl(starPath([[-30, -70, 0.8], [12, -96, 0.6], [34, -58, 0.7], [-8, -120, 0.5]]), C.paleGold, op(0.75));
  body += pathEl(starPath([[-30, -70, 2.2], [34, -58, 2]]), C.paleGold, op(0.15));
  const petals = [];
  for (let i = 0; i < 14; i += 1) {
    const side = i % 2 ? 1 : -1;
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.85;
    petals.push([side * 180 + Math.cos(a) * 110 * d, (side > 0 ? -8 : 0) + Math.sin(a) * 24 * d, range(r, 0.32, 0.46), r() * 72, [C.amber, C.paleGold, C.ivory][i % 3], 0.8]);
  }
  return body + blossomsGrouped(petals) + L.front + R.front;
}

// ------------------------------------------------------------------------------------------------ hearth

/** A flame shape: a teardrop with tongues, base width w at y0, height h. */
function flame(r, x, y0, w, h, lean = 0) {
  const pts = [
    [x - w / 2, y0],
    [x - w * 0.55, y0 - h * 0.25],
    [x - w * 0.32, y0 - h * 0.55],
    [x - w * 0.36 + lean * 0.4, y0 - h * 0.72],
    [x - w * 0.12 + lean * 0.6, y0 - h * 0.66],
    [x + lean, y0 - h],
    [x + w * 0.2 + lean * 0.6, y0 - h * 0.7],
    [x + w * 0.34 + lean * 0.5, y0 - h * 0.78],
    [x + w * 0.34, y0 - h * 0.5],
    [x + w * 0.55, y0 - h * 0.22],
    [x + w / 2, y0],
    [x, y0 + w * 0.12],
  ];
  return blob(pts);
}

function hearth(lit) {
  const r = mulberry32(1310);
  let out = '';
  if (lit) out += glow(0, -22, 27, 28, C.amber, 0.15, 3) + glow(0, -14, 12, 14, C.paleGold, 0.16, 2) + ell(0, -2, 28, 6.4, C.amber, op(0.26));
  out += contact(0, -1, 25, 6, 0.4);
  // ring of stones: back half, pit, contents, front half
  const ring = [];
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * Math.PI * 2 + 0.2;
    ring.push({ a, x: Math.cos(a) * 19, y: -3 + Math.sin(a) * 6.4, w: range(r, 4.2, 5.6), h: range(r, 3.2, 4.4) });
  }
  const stone = (s) => {
    const lit2 = lit && s.y > -4;
    const base = lit2 ? mix(H.stone, C.amber, 0.18) : H.stone;
    let o = pathEl(`M${P(s.x - s.w, s.y + 1)}Q${P(s.x - s.w, s.y - s.h)} ${P(s.x, s.y - s.h)}Q${P(s.x + s.w, s.y - s.h)} ${P(s.x + s.w, s.y + 1)}Z`, base);
    o += pathEl(`M${P(s.x - s.w, s.y + 1)}Q${P(s.x - s.w, s.y - s.h)} ${P(s.x, s.y - s.h)}Q${P(s.x - s.w * 0.4, s.y - s.h * 0.4)} ${P(s.x - s.w * 0.3, s.y + 1)}Z`, H.stoneLit, op(0.8));
    o += strokeEl(`M${P(s.x - s.w * 0.7, s.y - s.h * 0.6)}Q${P(s.x - s.w * 0.2, s.y - s.h * 1.05)} ${P(s.x + s.w * 0.4, s.y - s.h * 0.9)}`, lit ? C.paleGold : C.ivory, 0.5, op(lit ? 0.45 : 0.22));
    return o;
  };
  out += ring.filter((s) => s.y < -3).map(stone).join('');
  out += ell(0, -3, 16, 5, '#1A1412');
  if (!lit) {
    // grey ash and charred logs
    out += ell(0, -3.4, 12.6, 3.6, '#5E5A5A') + ell(-1.4, -4.2, 8.4, 2.2, '#7A7574', op(0.9));
    out += pathEl(taper([[-11, -2.6], [-2, -6], [6, -7.6]], 3, 2.2), '#2A2220') + pathEl(taper([[10, -2.4], [2, -5.6], [-5, -8.6]], 2.8, 2), '#332A27');
    out += pathEl(taper([[-6, -3], [-2, -12], [0, -17]], 2.6, 1.6), '#2A2220') + pathEl(taper([[6, -3], [2, -12], [0.4, -17]], 2.6, 1.6), '#2E2522');
    out += strokeEl('M-9 -3.4L-2.4 -5.8M-5.2 -4.2L-1.8 -11', '#8A8584', 0.4, op(0.5));
    out += pathEl(starPath([[-3, -5.4, 0.5], [4, -4.8, 0.4]]), '#9A9594', op(0.5));
  } else {
    out += ell(0, -3.4, 13, 3.8, C.copper) + ell(0, -3.8, 9, 2.6, C.amber, op(0.9));
  }
  // log stack (a small teepee)
  const logs = [[[-12, -3], [-1, -21]], [[12, -2.6], [1, -21]], [[-5, -1.2], [0, -22]], [[6, -1.6], [-0.6, -20]]];
  for (const [[ax, ay], [bx, by]] of logs) {
    out += pathEl(taper([[ax, ay], [lerp(ax, bx, 0.5), lerp(ay, by, 0.5)], [bx, by]], 3.2, 2), lit ? H.bark : '#2E2522');
    out += strokeEl(`M${P(ax - 0.8, ay - 0.6)}L${P(lerp(ax, bx, 0.75) - 0.6, lerp(ay, by, 0.75))}`, lit ? C.amber : '#5E5655', 0.5, op(lit ? 0.7 : 0.5));
    out += ell(ax, ay, 1.6, 1.2, lit ? '#C9A878' : '#4A4240');
  }
  if (lit) {
    // layered flames: copper, amber, pale gold, ivory core; sparks rising
    out += pathEl(flame(r, 0, -2, 22, 46, -2), C.copper, op(0.95));
    out += pathEl(flame(r, -0.6, -2.4, 17, 38, 2), C.amber);
    out += pathEl(flame(r, 0.4, -3, 11.6, 27, -1.4), C.paleGold);
    out += pathEl(flame(r, 0, -3.4, 6, 15, 0.6), C.ivory, op(0.95));
    out += pathEl(leaf(-7, -26, -1.9, 9, 2.2) + leaf(8, -22, -1.2, 7, 2), C.amber, op(0.85));
    out += pathEl(starPath([[-4, -54, 0.8], [5, -60, 0.6], [-8, -63, 0.5], [9, -50, 0.7], [1, -66, 0.45]]), C.paleGold, op(0.9));
    out += pathEl(starPath([[-11, -40, 0.5], [12, -44, 0.45]]), C.ivory, op(0.8));
  }
  out += ring.filter((s) => s.y >= -3).sort((a, b) => a.y - b.y).map(stone).join('');
  return out;
}

// ------------------------------------------------------------------------------------------------ camp

function camp() {
  const r = mulberry32(1320);
  let out = '';
  // lantern glow (flat, stacked) behind everything near the lantern
  const LX = 33;
  const LY = -58;
  out += glow(LX, LY, 15, 15, C.amber, 0.15, 3);
  out += contact(2, 0, 42, 5.4, 0.42);
  out += tufts(r, 2, 1.2, 42, 2.4, 24, H.tuft, 0.8, 0.6, [2, 5]);
  // tent: front triangle (lit), right roof plane (shaded), dark open doorway, copper trim
  const A = [-10, -52]; // front apex
  const B = [12, -58]; // back apex
  const FL = [-36, 0];
  const FR = [16, 0];
  const BR = [38, -7];
  out += pathEl(poly([A, B, BR, FR]), H.canvasSide);
  out += pathEl(poly([[lerp(A[0], FR[0], 0.5), lerp(A[1], FR[1], 0.5)], [lerp(B[0], BR[0], 0.5), lerp(B[1], BR[1], 0.5)], BR, FR]), H.canvasShade, op(0.55));
  out += strokeEl(`M${P(lerp(A[0], B[0], 0.33), lerp(A[1], B[1], 0.33))}L${P(lerp(FR[0], BR[0], 0.33), lerp(FR[1], BR[1], 0.33))}M${P(lerp(A[0], B[0], 0.66), lerp(A[1], B[1], 0.66))}L${P(lerp(FR[0], BR[0], 0.66), lerp(FR[1], BR[1], 0.66))}`, H.canvasShade, 0.7, op(0.8));
  out += pathEl(poly([A, FR, FL]), H.canvas);
  out += pathEl(poly([A, [A[0] - 4, A[1] + 8], [FL[0] + 6, 0], FL]), C.ivory, op(0.25));
  // open doorway: flaps tied back, warm interior
  const D = [-11, -38];
  out += pathEl(poly([D, [-0.5, 0], [-21, 0]]), '#2A1E16');
  out += pathEl(poly([[-11, -30], [-4, 0], [-17.4, 0]]), C.amber, op(0.18));
  out += pathEl(poly([D, [-21, 0], [-25, 0], [-14.6, -30]]), H.canvasSide);
  out += pathEl(poly([D, [-0.5, 0], [3, 0], [-7.6, -30]]), H.canvasSide, op(0.9));
  out += strokeEl(`M${P(-19.6, -14)}l3 1.2M${P(-2.4, -14)}l-3 1.2`, C.copper, 1, ROUND);
  // trim: ridge, edges, a copper band at the hem
  out += strokeEl(`M${P(...FL)}L${P(...A)}L${P(...FR)}`, C.copper, 1.4, ' stroke-linejoin="round"');
  out += strokeEl(`M${P(...A)}L${P(...B)}`, '#8A5634', 1.4, ROUND);
  out += pathEl(poly([[FL[0] + 1.4, -2.6], [FR[0] - 1.2, -2.6], FR, FL]), C.copper, op(0.85));
  out += pathEl(poly([[FR[0], -2.6], [BR[0], -9.4], BR, FR]), '#8A5634', op(0.85));
  // pole tip, guy ropes, pegs
  out += strokeEl(`M${P(A[0], A[1])}l-1 -6`, H.barkDark, 1.4, ROUND) + circ(A[0] - 1, A[1] - 6.6, 1, C.brass);
  out += strokeEl(`M${P(A[0] - 1, A[1] - 4)}L-44 -1M${P(B[0], B[1])}L46 -10`, '#8C7A5E', 0.5, op(0.8));
  out += strokeEl('M-44 -1l0.6 3M46 -10l0.4 3', H.barkDark, 1.2, ROUND);
  // bedroll (teal wool, copper straps) beside the tent
  out += `<g${tr(50, 3)}>`;
  out += contact(-30, -0.6, 14, 2.4, 0.4);
  out += pathEl('M-42 -9.6H-22Q-17.6 -9.6 -17.6 -5Q-17.6 -0.4 -22 -0.4H-42Z', '#2D6C6B');
  out += pathEl('M-42 -9.6H-22Q-19 -9.6 -18.2 -7H-42Z', C.tealWhite, op(0.25));
  out += ell(-42, -5, 3, 4.6, '#3E8580') + strokeEl('M-42 -5m-1.6 0a1.6 2.4 0 1 0 3.2 0a1.6 2.4 0 1 0 -3.2 0', '#1E4C4A', 0.6);
  out += strokeEl('M-35 -9.8V-0.2M-26 -9.8V-0.2', C.copper, 1.3);
  out += '</g>';
  // lantern pole with a crook; the lantern hangs at (LX, LY)
  out += contact(44, 0, 5, 1.4, 0.4);
  out += pathEl('M42.8 0V-78H45.2V0Z', H.bark) + strokeEl('M43.4 -2V-76', H.barkLit, 0.5, op(0.7));
  out += strokeEl(`M44 -77Q44 -84 38 -83Q${n1(LX)} -82 ${n1(LX)} -76`, H.bark, 1.8, ROUND);
  out += strokeEl(`M${n1(LX)} -76V${n1(LY - 10)}`, '#2A1E16', 0.6);
  out += g(handLantern(1.5, true), tr(LX, LY));
  out += circ(LX, LY + 1, 2.4, C.paleGold, op(0.25));
  return out;
}

// ------------------------------------------------------------------------------------------------ smoke

function smoke() {
  const r = mulberry32(1330);
  let out = '';
  // overlapping puffs rising in a loose S, swelling and fading; two greys of the night palette, each puff with a
  // lit upper edge (cut paper)
  const N = 17;
  const path = (t) => [Math.sin(t * 4.6 + 0.3) * 9 * t ** 0.8 + t * 2, -4 - t * 146];
  // a soft column underneath so the puffs never read as separate beads
  const column = (t1, w0, w1) => {
    const left = [];
    const right = [];
    for (let i = 0; i <= 10; i += 1) {
      const t = (i / 10) * t1;
      const [x, y] = path(t);
      const w = lerp(w0, w1, t / t1) * (1 - (t / t1) ** 5) + 0.6;
      left.push([x - w / 2, y]);
      right.push([x + w / 2, y]);
    }
    return `${curve(left)}${curve([...right].reverse(), false)}Z`;
  };
  out += pathEl(column(1, 7, 24), C.lilacGrey, op(0.06)) + pathEl(column(0.6, 5, 14), C.ivoryDim, op(0.07));
  for (let i = 0; i < N; i += 1) {
    const t = i / (N - 1);
    const [x, y] = path(t);
    const rr = 4.4 + t * 9;
    const pts = [];
    for (let k = 0; k < 10; k += 1) {
      const a = (k / 10) * Math.PI * 2;
      const q = rr * range(r, 0.84, 1.1);
      pts.push([x + Math.cos(a) * q * 1.1, y + Math.sin(a) * q * 1.05]);
    }
    const o = 0.1 * (1 - t) ** 1.1 + 0.03;
    out += pathEl(blob(pts), i % 2 ? C.lilacGrey : C.ivoryDim, op(o));
    if (i % 2 === 0) out += strokeEl(`M${P(x - rr * 0.8, y - rr * 0.3)}Q${P(x - rr * 0.2, y - rr * 1.05)} ${P(x + rr * 0.6, y - rr * 0.6)}`, C.ivory, 0.7, `${ROUND}${op(o * 0.9)}`);
  }
  // a thin curl line through the column
  const line = [];
  for (let i = 0; i <= 12; i += 1) {
    const t = i / 12;
    line.push([Math.sin(t * 4.6 + 0.3) * 9 * t ** 0.8 + t * 2 + Math.sin(t * 13) * 2.4, -4 - t * 136]);
  }
  out += strokeEl(curve(line), C.ivory, 0.8, `${ROUND}${op(0.12)}`);
  return out;
}

// ------------------------------------------------------------------------------------------------ assemble

buildSprite(root, {
  name: 'isl-hearths',
  title: 'Harmonia G2: Twin Hearths (public/art/isl-hearths.svg). Origins in brass; dashed frames are the symbol viewBoxes.',
  sym: SYM,
  symbols: [
    ['hearths-land', '-340 -200 680 440', hearthsLand(), 'Twin Hearths (two islets)', 0.5],
    ['hearth-cold', '-32 -70 64 76', hearth(false), 'Hearth: cold', 0.1],
    ['hearth-lit', '-32 -70 64 76', hearth(true), 'Hearth: lit', 0.1],
    ['camp', '-52 -86 104 92', camp(), 'Camp (tent, lantern, bedroll)', 0.1],
    ['smoke', '-24 -170 48 176', smoke(), 'Smoke curl', 0.2],
  ],
});
