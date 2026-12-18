// Generates the G2 Quiet Observatory island sprite (lesson: Cmaj7 and C, listen to B -> C).
//
//   node scripts/art/island-observatory.mjs .      (from the repo root)
//
// Output:
//   public/art/isl-observatory.svg   optimized runtime sprite, one <symbol> per piece with a fixed viewBox, placed with
//                                    <use href="art/isl-observatory.svg#ID" x y width height> at scale 1
//   art/isl-observatory.svg          editable master sheet (one Inkscape layer per piece, viewBoxes as dashed guides)
//
// Symbols (origin in brackets):
//   obs-land                    -340 -230 680 500   island + observatory drum [top-surface centre]; walkable top rx 260
//                                                   ry 54; the drum's base at (0, -40), its roof line at y = -110
//   obs-dome-closed / -open     -110 -110 220 120   dome [base centre; placed at obs-land (0, -110)]
//   obs-telescope               -24 -16 96 32       brass telescope [pivot; tube along +x; the game rotates it]
//   obs-mount                   -24 -10 48 40       fork mount on the dome crown [pivot; placed at obs-land (0, -212)]
//   obs-constellation           -200 -130 400 260   arrow / swift-bird constellation pointing down-right at 60° [centre]
//
// The dome, its crown and the mount share one projection (domePoint) so the mount sits on the crown exactly.
// Same art language as the G1 kit (scripts/art/game-art.mjs): ivory stone, brass, indigo, night. No rose/pink.
import {
  C,
  P,
  ROUND,
  blob,
  blossomsGrouped,
  buildSprite,
  circ,
  contact,
  curve,
  ell,
  fern,
  g,
  glow,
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
  sparkle,
  starPath,
  strokeEl,
  taper,
  tr,
  tufts,
  useBlossom,
} from './island-g2-lib.mjs';

const root = process.argv[2] ?? process.cwd();
const SYM = 'ob-b5';
useBlossom(SYM);

const O = {
  cap: ['#7D9A97', '#647F7D', '#56706F', '#435B5C', '#33484A'],
  earth: ['#26304A', '#1F2840', '#192136', '#13192B'],
  tuft: '#B7CEC9',
  // stone of the drum, lit (left) to shaded (right)
  wall: ['#D3C6AB', '#C2B59A', '#AB9F86', '#8E8470', '#6E6658'],
  joint: '#6E6658',
  brass: C.brass,
  brassLit: '#E2C584',
  brassDark: '#8A6A34',
  flag: '#8D9096',
  flagShade: '#5E626C',
  shrub: '#1F3F44',
  shrubDeep: '#173236',
  cypress: ['#14292E', '#1B363A', '#244548'],
  window: C.amber,
};

// ------------------------------------------------------------------------------------------------ obs-land

const DRUM = { rx: 95, topY: -110, topRy: 9, botY: -56, botRy: 16 }; // front of the base at (0, -40)

/** A tall slender cypress (cut-paper flame of three layers with a lit left edge). */
function cypress(x, y, h, w) {
  const shape = (k, dx) =>
    `M${P(x + dx, y - h * k)}C${P(x + dx - w * 0.5 * k, y - h * 0.7 * k)} ${P(x + dx - w * 0.62, y - h * 0.25)} ${P(x + dx - w * 0.42, y)}L${P(x + dx + w * 0.42, y)}C${P(x + dx + w * 0.62, y - h * 0.25)} ${P(x + dx + w * 0.5 * k, y - h * 0.7 * k)} ${P(x + dx, y - h * k)}Z`;
  let out = contact(x, y, w * 0.6, 2.4, 0.35);
  out += pathEl(shape(1, 0), O.cypress[0]);
  out += pathEl(shape(0.9, -w * 0.08), O.cypress[1]);
  out += pathEl(shape(0.7, -w * 0.16), O.cypress[2], op(0.8));
  out += strokeEl(`M${P(x - w * 0.05, y - h * 0.96)}C${P(x - w * 0.4, y - h * 0.65)} ${P(x - w * 0.55, y - h * 0.3)} ${P(x - w * 0.44, y - 2)}`, C.ivory, 0.7, op(0.18));
  let tufts2 = '';
  for (let i = 1; i < 6; i += 1) tufts2 += `M${P(x - w * 0.3, y - h * (i / 6.5))}q${n1(w * 0.3)} ${n1(-h * 0.03)} ${n1(w * 0.6)} 0`;
  out += strokeEl(tufts2, O.cypress[0], 0.8, op(0.7));
  return out;
}

/** A small brass armillary sphere on a stone pedestal (base centre at (x, y)). */
function armillary(x, y) {
  let out = contact(x, y, 12, 2.6, 0.4);
  out += pathEl(`M${P(x - 7, y)}L${P(x - 5, y - 4)}H${n1(x + 5)}L${P(x + 7, y)}Z`, O.flagShade);
  out += pathEl(`M${P(x - 3, y - 4)}V${n1(y - 18)}H${n1(x + 3)}V${n1(y - 4)}Z`, O.wall[2]) + pathEl(`M${P(x - 3, y - 4)}V${n1(y - 18)}H${n1(x - 1)}V${n1(y - 4)}Z`, O.wall[0], op(0.8));
  out += pathEl(`M${P(x - 5, y - 18)}H${n1(x + 5)}V${n1(y - 20.4)}H${n1(x - 5)}Z`, O.wall[1]);
  const cy = y - 32;
  out += `<circle cx="${n1(x)}" cy="${n1(cy)}" r="10" fill="none" stroke="${O.brass}" stroke-width="1.3"/>`;
  out += ell(x, cy, 10, 3.4, 'none', ` stroke="${O.brass}" stroke-width="1"`);
  out += ell(x, cy, 4, 10, 'none', ` stroke="${O.brassDark}" stroke-width=".9"`);
  out += `<ellipse cx="${n1(x)}" cy="${n1(cy)}" rx="10" ry="3" fill="none" stroke="${O.brassLit}" stroke-width=".8" transform="rotate(-28 ${P(x, cy)})"/>`;
  out += strokeEl(`M${P(x - 6, cy + 9)}L${P(x + 6, cy - 9)}`, O.brassDark, 0.9) + circ(x, cy, 1.8, C.paleGold) + circ(x - 0.5, cy - 0.5, 0.6, C.ivory);
  out += strokeEl(`M${P(x, y - 20.4)}V${n1(cy + 10)}`, O.brassDark, 1.2);
  out += strokeEl(`M${P(x - 9.4, cy - 3.4)}A10 10 0 0 1 ${P(x - 2, cy - 9.8)}`, C.ivory, 0.6, op(0.5));
  return out;
}

/** A short stone bollard lamp with a warm light (base centre at (x, y)). */
function bollard(x, y) {
  let out = contact(x, y, 5, 1.4, 0.4) + glow(x, y - 14, 9, 8, C.amber, 0.12, 2);
  out += pathEl(`M${P(x - 3.4, y)}V${n1(y - 10)}H${n1(x + 3.4)}V${n1(y)}Z`, O.wall[2]) + pathEl(`M${P(x - 3.4, y)}V${n1(y - 10)}H${n1(x - 1.4)}V${n1(y)}Z`, O.wall[0], op(0.8));
  out += pathEl(`M${P(x - 3, y - 10)}H${n1(x + 3)}V${n1(y - 16)}H${n1(x - 3)}Z`, C.paleGold) + pathEl(`M${P(x - 1.6, y - 10.6)}H${n1(x + 1.6)}V${n1(y - 15)}H${n1(x - 1.6)}Z`, C.ivory, op(0.8));
  out += strokeEl(`M${P(x, y - 10)}V${n1(y - 16)}`, O.brassDark, 0.5);
  out += pathEl(`M${P(x - 4.4, y - 16)}H${n1(x + 4.4)}L${P(x, y - 19.6)}Z`, O.brass) + strokeEl(`M${P(x - 3.4, y - 16.6)}L${P(x, y - 19)}`, C.ivory, 0.5, op(0.5));
  return out;
}

/** A flagstone (a soft-cornered slab) centred at (x, y). */
function flag(r, x, y, w, h) {
  const pts = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const k = range(r, 0.9, 1.04);
    pts.push([x + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.6 * (w / 2) * k, y + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6 * (h / 2) * k]);
  }
  return { shade: blob(pts.map(([a, b]) => [a + 0.5, b + 1])), body: blob(pts), rim: `M${P(pts[4][0] + 1, pts[4][1] + 0.6)}Q${P(x, y - h / 2 - 0.4)} ${P(pts[7][0] - 1, pts[7][1] + 0.6)}` };
}

function drum() {
  const { rx, topY, topRy, botY, botRy } = DRUM;
  const topF = (x) => topY + topRy * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
  const botF = (x) => botY + botRy * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
  const strip = (x0, x1) => {
    const xs = Array.from({ length: 9 }, (_, i) => lerp(x0, x1, i / 8));
    return `M${xs.map((x) => P(x, topF(x))).join('L')}L${[...xs].reverse().map((x) => P(x, botF(x))).join('L')}Z`;
  };
  let out = contact(0, botY + 12, rx + 14, botRy + 4, 0.45);
  // plinth: a slightly wider stone course at the foot
  const plinthF = (x) => botY + 4 + (botRy + 1) * Math.sqrt(Math.max(0, 1 - (x / (rx + 5)) ** 2));
  const pxs = Array.from({ length: 21 }, (_, i) => lerp(-rx - 5, rx + 5, i / 20));
  out += pathEl(`M${pxs.map((x) => P(x, plinthF(x) - 10)).join('L')}L${[...pxs].reverse().map((x) => P(x, plinthF(x))).join('L')}Z`, O.wall[3]);
  out += strokeEl(`M${pxs.map((x) => P(x, plinthF(x) - 10)).join('L')}`, C.ivory, 0.6, op(0.3));
  // the wall in vertical shading strips (cylinder lit from the upper left)
  const cuts = [-rx, -62, -30, 8, 46, 76, rx];
  for (let i = 0; i < cuts.length - 1; i += 1) out += pathEl(strip(cuts[i], cuts[i + 1]), O.wall[[1, 0, 1, 2, 3, 4][i]]);
  // stone coursing: arcs following the drum, staggered vertical joints
  let joints = '';
  const courses = 6;
  for (let k = 1; k < courses; k += 1) {
    const f = (x) => lerp(topF(x), botF(x), k / courses);
    const xs = Array.from({ length: 21 }, (_, i) => lerp(-rx, rx, i / 20));
    joints += `M${xs.map((x) => P(x, f(x))).join('L')}`;
    for (let a = -1.4 + (k % 2) * 0.17; a < 1.45; a += 0.34) {
      const x = Math.sin(a) * rx;
      joints += `M${P(x, f(x))}L${P(x, lerp(topF(x), botF(x), (k + 1) / courses))}`;
    }
  }
  out += strokeEl(joints, O.joint, 0.6, op(0.5));
  // cornice: a brass band on a stone course at the roof line
  const cxs = Array.from({ length: 25 }, (_, i) => lerp(-rx - 3, rx + 3, i / 24));
  const cF = (x) => topY + (topRy + 0.6) * Math.sqrt(Math.max(0, 1 - (x / (rx + 3)) ** 2));
  out += pathEl(`M${cxs.map((x) => P(x, cF(x) - 1)).join('L')}L${[...cxs].reverse().map((x) => P(x, cF(x) + 7)).join('L')}Z`, O.wall[2]);
  out += pathEl(`M${cxs.map((x) => P(x, cF(x) + 4)).join('L')}L${[...cxs].reverse().map((x) => P(x, cF(x) + 7)).join('L')}Z`, O.brass);
  out += strokeEl(`M${cxs.map((x) => P(x, cF(x) + 4.4)).join('L')}`, O.brassLit, 0.6, op(0.7));
  out += ell(0, topY, rx + 2, topRy, '#1A2133');
  // windows: small arched lights with warm glass, foreshortened towards the sides
  const win = (xc, yb, w, h) => {
    const sp = yb - h + w / 2;
    const shape = (inset) => `M${P(xc - w / 2 + inset, yb - inset)}V${n1(sp)}A${n1(w / 2 - inset)} ${n1(w / 2 - inset)} 0 0 1 ${P(xc + w / 2 - inset, sp)}V${n1(yb - inset)}Z`;
    let o = pathEl(shape(-1.4), O.wall[4], op(0.7)) + pathEl(shape(0), '#2A1E16') + pathEl(shape(1), O.window) + pathEl(shape(2.2), C.paleGold, op(0.9));
    o += strokeEl(`M${P(xc, yb - 1)}V${n1(sp - w / 2 + 1)}M${P(xc - w / 2 + 1, sp + 2)}H${n1(xc + w / 2 - 1)}`, '#3A2A1C', 0.7);
    o += pathEl(`M${P(xc - w / 2 - 1, yb)}H${n1(xc + w / 2 + 1)}V${n1(yb + 1.8)}H${n1(xc - w / 2 - 1)}Z`, O.wall[0]);
    return o;
  };
  for (const xc of [-78, -46, 46, 78]) {
    const k = Math.sqrt(1 - (xc / rx) ** 2);
    out += win(xc, lerp(topF(xc), botF(xc), 0.62), 12 * k, 20);
  }
  // door: round-arched, planked, brass studs, voussoirs, a warm oculus above
  const dy = botF(0) - 1;
  const sp = dy - 30;
  let door = pathEl(`M-17 ${n1(dy)}V${n1(sp)}A17 17 0 0 1 17 ${n1(sp)}V${n1(dy)}Z`, O.wall[3]);
  door += pathEl(`M-12.6 ${n1(dy)}V${n1(sp)}A12.6 12.6 0 0 1 12.6 ${n1(sp)}V${n1(dy)}Z`, '#3A2A1C');
  door += strokeEl(`M-6.3 ${n1(dy)}V${n1(sp - 11)}M0 ${n1(dy)}V${n1(sp - 12.6)}M6.3 ${n1(dy)}V${n1(sp - 11)}`, '#24190F', 0.7);
  door += pathEl(`M-12.6 ${n1(dy)}V${n1(sp)}A12.6 12.6 0 0 1 -6 ${n1(sp - 11)}V${n1(dy)}Z`, '#5A4230', op(0.6));
  let vs = '';
  for (let a = 180; a <= 360; a += 22.5) {
    const ar = (a * Math.PI) / 180;
    vs += `M${P(Math.cos(ar) * 12.6, sp + Math.sin(ar) * 12.6)}L${P(Math.cos(ar) * 17, sp + Math.sin(ar) * 17)}`;
  }
  door += strokeEl(vs, O.joint, 0.7, op(0.8)) + strokeEl(`M-16 ${n1(sp)}A16 16 0 0 1 16 ${n1(sp)}`, C.ivory, 0.6, op(0.3));
  door += pathEl(starPath([[-9, sp + 4, 0.6], [-9, sp + 14, 0.6], [9, sp + 4, 0.6], [9, sp + 14, 0.6]]), O.brass);
  door += circ(4, sp + 10, 1.4, 'none', ` stroke="${O.brass}" stroke-width=".8"`);
  door += circ(0, sp - 22, 5, O.wall[3]) + circ(0, sp - 22, 3.6, O.window) + circ(-0.6, sp - 22.6, 2.2, C.paleGold, op(0.9));
  door += strokeEl(`M-3.6 ${n1(sp - 22)}H3.6M0 ${n1(sp - 25.6)}V${n1(sp - 18.4)}`, '#3A2A1C', 0.6);
  out += door;
  // etched band of tiny stars under the cornice (astronomical linework)
  let band = '';
  const xs = Array.from({ length: 17 }, (_, i) => lerp(-rx + 6, rx - 6, i / 16));
  band += `M${xs.map((x) => P(x, topF(x) + 11)).join('L')}`;
  out += strokeEl(band, C.ivory, 0.5, ` stroke-dasharray="1.2 3"${op(0.35)}`);
  // steps down from the door
  out += ell(0, dy + 4, 26, 5.4, O.flagShade) + ell(0, dy + 3, 24, 4.4, O.wall[2]) + strokeEl(`M-22 ${n1(dy + 1.6)}Q0 ${n1(dy - 1.2)} 22 ${n1(dy + 1.6)}`, C.ivory, 0.6, op(0.3));
  out += ell(0, dy + 10, 32, 6.4, O.flagShade) + ell(0, dy + 9, 30, 5.4, O.wall[3]) + strokeEl(`M-28 ${n1(dy + 7.6)}Q0 ${n1(dy + 4)} 28 ${n1(dy + 7.6)}`, C.ivory, 0.6, op(0.25));
  // ivy on the left of the wall, moss along the plinth
  let ivy = '';
  for (let i = 0; i < 22; i += 1) {
    const x = range(mulberry32(1450 + i), -94, -64);
    const y = range(mulberry32(1480 + i), topF(x) + 10, botF(x) - 2);
    ivy += `M${P(x, y)}q1.6 -2.4 3.2 0q-1.6 2 -3.2 0`;
  }
  out += pathEl(ivy, '#3E6B5A', op(0.9));
  out += strokeEl(`M${P(-92, topF(-92) + 12)}Q${P(-80, -80)} ${P(-86, botF(-86) - 2)}M${P(-74, topF(-74) + 18)}Q${P(-70, -78)} ${P(-76, botF(-76) - 4)}`, '#2F5A48', 0.8, op(0.9));
  return out;
}

function obsLand() {
  const r = mulberry32(1401);
  const isl = skyIsland(r, {
    cx: 0,
    cy: 0,
    rx: 260,
    ry: 54,
    depth: 166,
    lip: 10,
    tipT: 0.52,
    power: 1.4,
    roots: 18,
    rootW: 1.2,
    rootLen: 0.85,
    grassDiv: 7,
    tuftDiv: 6,
    mottleDiv: 20,
    bands: 2,
    cap: O.cap,
    earth: O.earth,
    tuft: O.tuft,
    rootFill: '#2E2A30',
    blooms: [C.ivory, C.tealWhite, C.paleGold],
    bloomCount: 14,
    dot: C.tealWhite,
  });
  let body = isl.back + isl.top;
  // back: two cypresses framing the drum, an armillary on the left, shrubs on the rim
  body += cypress(-136, -42, 104, 26) + cypress(-162, -36, 78, 20) + cypress(140, -44, 112, 28);
  body += shrub(r, -222, -26, 18, 10, O.shrub, [C.ivory, C.tealWhite], 4) + shrub(r, 206, -30, 16, 9, O.shrubDeep, [C.paleGold, C.ivory], 4);
  body += armillary(-206, -18);
  // forecourt flagstones in front of the drum and a path running east-west past the stone points
  let shade = '';
  let flags = '';
  let rims = '';
  const add = (f) => {
    shade += f.shade;
    flags += f.body;
    rims += f.rim;
  };
  for (let row = 0; row < 2; row += 1) {
    const y = -24 + row * 10;
    const half = 46 + row * 12;
    for (let x = -half; x < half - 2; x += range(r, 13, 17)) add(flag(r, x + 7, y, range(r, 11, 14), 7.4));
  }
  const pathPts = [[-238, 12], [-214, 18], [-140, 30], [-108, 26], [-78, 16], [-50, 8], [-22, 4], [6, 4], [34, 8], [62, 14], [90, 22], [122, 30], [206, 26], [232, 18]];
  const worn = curve(pathPts);
  const spur = 'M0 -4L-2 24L0 50';
  body += strokeEl(worn + spur, '#A8B6B0', 19, `${ROUND}${op(0.2)}`) + strokeEl(worn + spur, '#C5CFC8', 9, `${ROUND}${op(0.12)}`);
  for (const [x, y] of pathPts) add(flag(r, x + range(r, -2, 2), y + range(r, -1, 1), range(r, 13, 17), range(r, 6.4, 8)));
  for (const [x, y] of [[0, -4], [-4, 12], [2, 24], [-2, 36]]) add(flag(r, x, y + 16, range(r, 14, 17), 7.4));
  body += pathEl(shade, C.nightDeep, op(0.3)) + pathEl(flags, O.flagShade) + pathEl(flags, O.flag, ` transform="translate(-.4 -.6)"${op(0.85)}`) + strokeEl(rims, C.ivory, 0.6, op(0.3));
  // the observatory drum
  body += drum();
  body += bollard(-40, -18) + bollard(40, -18);
  // ferns at the foot of the drum, low shrubs at the front, stones
  body += fern(r, -104, -40, 26, O.shrubDeep, C.moss) + fern(r, 102, -42, 22, O.shrubDeep, C.moss, 4);
  body += shrub(r, -100, 40, 18, 10, O.shrub, [C.ivory, C.tealWhite], 4) + shrub(r, 96, 44, 20, 10, O.shrub, [C.paleGold, C.ivory], 5);
  body += shrub(r, -244, 8, 12, 8, O.shrubDeep, [C.tealWhite], 3) + shrub(r, 240, 6, 12, 8, O.shrubDeep, [C.ivory], 3);
  body += pebbles(r, -56, 40, 3, 10, '#2E3850') + pebbles(r, 182, -6, 2, 8, '#2E3850') + pebbles(r, -150, -10, 2, 8, '#2E3850');
  body += tufts(r, -60, 30, 40, 10, 16, O.tuft, 0.8, 0.5) + tufts(r, 60, 30, 40, 10, 16, O.tuft, 0.8, 0.5);
  const petals = [];
  for (let i = 0; i < 16; i += 1) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.9;
    const px = Math.cos(a) * 260 * d;
    const py = Math.sin(a) * 54 * d;
    if (Math.hypot((px + 175) / 34, (py - 26) / 14) < 1 || Math.hypot((px - 165) / 34, (py - 30) / 14) < 1) continue;
    petals.push([px, py, range(r, 0.3, 0.44), r() * 72, [C.ivory, C.tealWhite, C.paleGold][i % 3], 0.8]);
  }
  body += blossomsGrouped(petals);
  // fireflies
  body += pathEl(starPath([[-176, -96, 0.7], [-120, -150, 0.6], [180, -120, 0.7], [210, -70, 0.5]]), C.paleGold, op(0.75));
  return body + isl.front;
}

// ------------------------------------------------------------------------------------------------ the dome

const DOME = { R: 98, sinT: 0.1 };
const COS_T = Math.sqrt(1 - DOME.sinT ** 2);
/** Projects a point on the dome (azimuth th from the front, elevation ph, both radians; radius R) to dome-local 2D. */
function domePoint(th, ph, R = DOME.R) {
  return [R * Math.cos(ph) * Math.sin(th), -R * Math.sin(ph) * COS_T + R * Math.cos(ph) * Math.cos(th) * DOME.sinT];
}
const deg = (d) => (d * Math.PI) / 180;
/** A patch of the dome between azimuths th0..th1 and elevations ph0..ph1 (degrees) as a polygon. */
function patch(th0, th1, ph0, ph1, R = DOME.R) {
  const pts = [];
  for (let i = 0; i <= 8; i += 1) pts.push(domePoint(deg(lerp(th0, th1, i / 8)), deg(ph0), R));
  for (let i = 0; i <= 10; i += 1) pts.push(domePoint(deg(th1), deg(lerp(ph0, ph1, i / 10)), R));
  for (let i = 8; i >= 0; i -= 1) pts.push(domePoint(deg(lerp(th0, th1, i / 8)), deg(ph1), R));
  for (let i = 10; i >= 0; i -= 1) pts.push(domePoint(deg(th0), deg(lerp(ph0, ph1, i / 10)), R));
  return poly(pts);
}
const meridian = (th, ph0 = 0, ph1 = 90, R = DOME.R) => curve(Array.from({ length: 9 }, (_, i) => domePoint(deg(th), deg(lerp(ph0, ph1, i / 8)), R)));
const parallel = (ph, th0 = -90, th1 = 90, R = DOME.R) => curve(Array.from({ length: 13 }, (_, i) => domePoint(deg(lerp(th0, th1, i / 12)), deg(ph), R)));

const SLIT = { half: 8, top: 80, panel: 15 };

function dome(open) {
  const r = mulberry32(1410);
  const { R } = DOME;
  let out = '';
  // gores: shaded by azimuth, light from the upper left
  const shades = ['#9E937E', '#C4B89E', '#D4C8AE', '#CFC3A8', '#C2B69C', '#B3A78E', '#A49881', '#948975', '#837968', '#72695B', '#615A4F', '#544E46'];
  for (let i = 0; i < 12; i += 1) out += pathEl(patch(-90 + i * 15, -75 + i * 15, 0, 90), shades[i]);
  // a darker lower band (the dome's skirt) and a lit cap
  out += pathEl(patch(-90, 90, 0, 12), C.nightDeep, op(0.12));
  out += pathEl(patch(-70, 10, 55, 90), C.ivory, op(0.08));
  // ribs (brass) on the meridians, a parallel ring, a top-lit rim on the left limb
  let ribs = '';
  for (let th = -75; th <= 75; th += 15) if (Math.abs(th) > SLIT.half + SLIT.panel) ribs += meridian(th, 0, 84);
  out += strokeEl(ribs, O.brassDark, 1.6, op(0.85)) + strokeEl(ribs, O.brass, 0.8, op(0.9));
  out += strokeEl(parallel(40), O.brassDark, 1, op(0.6)) + strokeEl(parallel(40), O.brass, 0.5, op(0.7));
  let rivets = '';
  for (let th = -82; th <= 82; th += 7.5) {
    if (Math.abs(th) < SLIT.half + SLIT.panel + 2) continue;
    const [x, y] = domePoint(deg(th), deg(40));
    rivets += `M${P(x - 0.6, y)}a.6 .6 0 1 0 1.2 0a.6 .6 0 1 0 -1.2 0`;
  }
  out += pathEl(rivets, O.brassLit, op(0.8));
  out += strokeEl(`M${P(-R * 0.995, -2)}A${R} ${R} 0 0 1 ${P(-R * 0.35, -R * 0.93)}`, C.ivory, 1.2, op(0.4));
  // slit and shutters
  const hw = SLIT.half;
  const pw = SLIT.panel;
  const panel = (th0, th1) => {
    let o = pathEl(patch(th0, th1, 0, SLIT.top + 4), O.wall[2]);
    o += pathEl(patch(th0, lerp(th0, th1, 0.3), 0, SLIT.top + 4), C.ivory, op(0.12));
    o += strokeEl(`${meridian(th0, 0, SLIT.top + 4)}${meridian(th1, 0, SLIT.top + 4)}`, O.brassDark, 1.2);
    let rv = '';
    for (let ph = 8; ph < SLIT.top; ph += 12) {
      for (const th of [lerp(th0, th1, 0.2), lerp(th0, th1, 0.8)]) {
        const [x, y] = domePoint(deg(th), deg(ph));
        rv += `M${P(x - 0.7, y)}a.7 .7 0 1 0 1.4 0a.7 .7 0 1 0 -1.4 0`;
      }
    }
    o += pathEl(rv, O.brass);
    o += strokeEl(parallel(22, th0, th1) + parallel(52, th0, th1), O.brassDark, 0.6, op(0.7));
    return o;
  };
  if (!open) {
    out += panel(-hw - 0.6, 0) + panel(0, hw + 0.6);
    out += strokeEl(meridian(0, 0, SLIT.top + 4), '#3A3328', 0.9);
    out += strokeEl(meridian(-hw * 0.5, 2, SLIT.top), C.ivory, 0.5, op(0.3));
    // the shutter track: brass rails either side
    out += strokeEl(`${meridian(-hw - pw, 0, SLIT.top + 6)}${meridian(hw + pw, 0, SLIT.top + 6)}`, O.brassDark, 1.6);
  } else {
    // open: deep night inside, the slit's thickness on its right side, stars; shutters slid aside onto the dome
    out += pathEl(patch(-hw, hw, 0, SLIT.top), C.nightDeep);
    out += pathEl(patch(-hw, hw, 0, SLIT.top, R * 0.9), '#101A2E');
    out += pathEl(patch(hw - 2.6, hw, 0, SLIT.top), O.wall[4]);
    out += pathEl(patch(-hw, -hw + 1.4, 0, SLIT.top), O.wall[1], op(0.8));
    const st = [];
    for (let i = 0; i < 7; i += 1) {
      const [x, y] = domePoint(deg(range(r, -hw + 3, hw - 4)), deg(range(r, 8, SLIT.top - 6)));
      st.push([x, y, range(r, 0.5, 1)]);
    }
    out += pathEl(starPath(st), C.ivory, op(0.85));
    const [sx, sy] = domePoint(0, deg(52));
    out += pathEl(sparkle(sx - 1, sy, 3.6), C.paleGold, op(0.95));
    const [tx, ty] = domePoint(deg(-3), deg(24));
    out += pathEl(sparkle(tx, ty, 2.2), C.paleGold, op(0.8));
    out += panel(-hw - pw, -hw - 0.6) + panel(hw + 0.6, hw + pw);
    out += strokeEl(`${meridian(-hw - pw - 1, 0, SLIT.top + 6)}${meridian(hw + pw + 1, 0, SLIT.top + 6)}`, O.brassDark, 1.6);
    out += pathEl(patch(hw + pw + 1, hw + pw + 5, 0, SLIT.top + 4), C.nightDeep, op(0.25));
  }
  // crown: a brass ring at the pole where the mount stands, and the base band on the cornice
  const pole = domePoint(0, deg(90));
  out += ell(pole[0], pole[1] + 1, 15, 2.6, O.brassDark) + ell(pole[0], pole[1] + 0.4, 14, 2, O.brass) + strokeEl(`M${P(-12, pole[1] - 0.4)}Q0 ${n1(pole[1] - 2.2)} 12 ${n1(pole[1] - 0.4)}`, O.brassLit, 0.6, op(0.8));
  const baseFront = [];
  for (let i = 0; i <= 24; i += 1) baseFront.push(domePoint(deg(-90 + i * 7.5), 0, R + 2));
  const lift = baseFront.map(([x, y]) => [x, y - 6]);
  out += pathEl(`M${lift.map((p) => P(...p)).join('L')}L${[...baseFront].reverse().map((p) => P(...p)).join('L')}Z`, O.brassDark);
  out += pathEl(`M${lift.map((p) => P(...p)).join('L')}L${[...lift].reverse().map(([x, y]) => P(x, y + 2.4)).join('L')}Z`, O.brass);
  out += strokeEl(`M${lift.slice(0, 13).map(([x, y]) => P(x, y + 0.4)).join('L')}`, O.brassLit, 0.6, op(0.8));
  return out;
}

// ------------------------------------------------------------------------------------------------ telescope and mount

function telescope() {
  let out = '';
  // tube: tapered brass, lit top band, shaded underside
  const tube = (x0, r0, x1, r1, fill) => pathEl(`M${P(x0, -r0)}L${P(x1, -r1)}L${P(x1, r1)}L${P(x0, r0)}Z`, fill);
  out += tube(-20, 1.8, -12, 2.2, O.brassDark) + pathEl('M-20 -1.8L-12 -2.2V-0.8L-20 -0.6Z', O.brassLit, op(0.8));
  out += ell(-20, 0, 0.8, 1.8, '#3A2A1C');
  out += tube(-12, 4.2, 56, 6.2, O.brass);
  out += pathEl(`M-12 -4.2L56 -6.2L56 -3.4L-12 -2.2Z`, O.brassLit, op(0.85));
  out += pathEl(`M-12 2.4L56 3.6L56 6.2L-12 4.2Z`, O.brassDark, op(0.9));
  // dew shield
  out += tube(56, 7, 68, 7.4, '#A88343') + pathEl('M56 -7L68 -7.4V-4.6L56 -4.2Z', O.brassLit, op(0.7)) + pathEl('M56 4.4L68 4.8V7.4L56 7Z', O.brassDark);
  out += ell(68, 0, 1.8, 7.4, '#1B2E4B') + ell(68, 0, 1.2, 6, '#26406A') + pathEl('M67.8 -4.6Q68.8 -2 68.6 1', 'none', ` stroke="${C.tealWhite}" stroke-width=".6"${op(0.7)}`);
  // rings, a finder scope, etched graduations
  let rings = '';
  for (const [x, rr] of [[-12, 4.4], [8, 5], [32, 5.7], [56, 7.2]]) rings += `M${P(x, -rr)}V${n1(rr)}`;
  out += strokeEl(rings, '#6E5228', 1.6) + strokeEl(rings.replace(/M(-?[\d.]+)/g, (m, x) => `M${n1(Number(x) - 0.6)}`), O.brassLit, 0.4, op(0.8));
  out += pathEl('M14 -7.8H34V-6.2H14Z', O.brassDark) + pathEl('M14 -9.2H34L34 -7.8H14Z', O.brass) + strokeEl('M18 -7.6V-6M30 -7.6V-6', O.brassDark, 1);
  let grad = '';
  for (let x = 36; x < 54; x += 3) grad += `M${n1(x)} ${n1(-5.4 - (x - 36) * 0.03)}v1.2`;
  out += strokeEl(grad, '#6E5228', 0.4, op(0.8));
  // cradle: a clamp ring and the pivot pin
  out += pathEl('M-5 -5.4H5V5.4H-5Z', '#6E5228') + pathEl('M-5 -5.4H5V-3.4H-5Z', O.brassLit, op(0.6));
  out += circ(0, 0, 3, O.brassDark) + circ(0, 0, 2, O.brass) + circ(-0.5, -0.5, 0.7, C.ivory, op(0.8));
  out += pathEl('M-3 5.4H3L2 9H-2Z', O.brassDark);
  return out;
}

function mount() {
  let out = '';
  // brass straps fixing the mount to the crown, running down the dome on two meridians (dome -> mount: y + 102)
  const toMount = ([x, y]) => [x, y + 102];
  let straps = '';
  for (const th of [-30, 30]) straps += curve(Array.from({ length: 7 }, (_, i) => toMount(domePoint(deg(th), deg(lerp(86, 60, i / 6))))));
  out += strokeEl(straps, O.brassDark, 2.2, ROUND) + strokeEl(straps, O.brass, 1, op(0.9));
  for (const th of [-30, 30]) {
    const [x, y] = toMount(domePoint(deg(th), deg(60)));
    out += circ(x, y, 1.4, O.brassDark) + circ(x - 0.3, y - 0.3, 0.6, O.brassLit);
  }
  // turntable ring on the pole
  const [, py] = toMount(domePoint(0, deg(90)));
  out += ell(0, py + 1.4, 11, 2.4, O.brassDark) + ell(0, py, 10, 2, O.brass) + strokeEl(`M-8 ${n1(py - 0.8)}Q0 ${n1(py - 2.2)} 8 ${n1(py - 0.8)}`, O.brassLit, 0.6);
  // fork: a yoke on a short neck, two arms rising either side of the pivot
  out += pathEl(`M-2.4 ${n1(py)}V3H2.4V${n1(py)}Z`, O.brassDark);
  out += pathEl('M-9 4H9V1.6Q9 0.6 8 0.6H-8Q-9 0.6 -9 1.6Z', O.brass) + strokeEl('M-8.4 1.2H8.4', O.brassLit, 0.5, op(0.8));
  for (const s of [-1, 1]) {
    out += pathEl(`M${n1(s * 9)} 1V-6.4Q${n1(s * 9)} -8 ${n1(s * 7.4)} -8H${n1(s * 6.2)}V1Z`, O.brassDark);
    out += strokeEl(`M${n1(s * 8.4)} 0V-6.6`, O.brassLit, 0.5, op(s < 0 ? 0.8 : 0.4));
  }
  out += circ(0, 0, 2.4, O.brassDark) + circ(0, 0, 1.2, '#3A2A1C');
  return out;
}

// ------------------------------------------------------------------------------------------------ constellation

function constellation() {
  // an arrow / swift: head, swept wings near the head, shaft, forked tail; axis 60° below horizontal (down-right)
  const d = [Math.cos(deg(60)), Math.sin(deg(60))];
  const nrm = [-d[1], d[0]];
  const uv = [
    ['head', 104, 0, 7.4],
    ['wingL', 44, 52, 5],
    ['wingR', 44, -52, 5],
    ['s1', 46, 0, 4.4],
    ['s2', -16, 0, 4.8],
    ['s3', -72, 0, 4],
    ['tailL', -116, 30, 4.4],
    ['tailR', -116, -30, 4.4],
  ];
  const raw = Object.fromEntries(uv.map(([k, u, v, s]) => [k, [u * d[0] + v * nrm[0], u * d[1] + v * nrm[1], s]]));
  const xs = Object.values(raw).map((p) => p[0]);
  const ys = Object.values(raw).map((p) => p[1]);
  const ox = (Math.max(...xs) + Math.min(...xs)) / 2;
  const oy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const S = Object.fromEntries(Object.entries(raw).map(([k, [x, y, s]]) => [k, [x - ox, y - oy, s]]));
  const seg = (a, b) => `M${P(S[a][0], S[a][1])}L${P(S[b][0], S[b][1])}`;
  const lines = seg('wingL', 'head') + seg('head', 'wingR') + seg('head', 's1') + seg('s1', 's2') + seg('s2', 's3') + seg('s3', 'tailL') + seg('s3', 'tailR');
  let out = strokeEl(lines, C.ivory, 1.2, `${ROUND}${op(0.12)}`) + strokeEl(lines, C.paleGold, 0.6, ` stroke-dasharray="2 3"${ROUND}${op(0.45)}`);
  // stars: halo, 4-point sparkle, bright core
  let halos = '';
  let sparks = '';
  let cores = '';
  for (const [, [x, y, s]] of Object.entries(S)) {
    halos += `M${P(x - s * 1.5, y)}a${n1(s * 1.5)} ${n1(s * 1.5)} 0 1 0 ${n1(s * 3)} 0a${n1(s * 1.5)} ${n1(s * 1.5)} 0 1 0 ${n1(-s * 3)} 0`;
    sparks += sparkle(x, y, s);
    cores += `M${P(x - s * 0.22, y)}a${n1(s * 0.22)} ${n1(s * 0.22)} 0 1 0 ${n1(s * 0.44)} 0a${n1(s * 0.22)} ${n1(s * 0.22)} 0 1 0 ${n1(-s * 0.44)} 0`;
  }
  out += pathEl(halos, C.paleGold, op(0.04)) + pathEl(sparks, C.paleGold, op(0.95)) + pathEl(cores, C.ivory);
  // the head star brighter: a second, rotated sparkle
  const [hx, hy, hs] = S.head;
  out += g(pathEl(sparkle(0, 0, hs * 0.7), C.ivory, op(0.9)), ` transform="translate(${P(hx, hy)})rotate(45)"`);
  out += circ(hx, hy, hs * 2.2, C.paleGold, op(0.05));
  return out;
}

// ------------------------------------------------------------------------------------------------ assemble

buildSprite(root, {
  name: 'isl-observatory',
  title: 'Harmonia G2: The Quiet Observatory (public/art/isl-observatory.svg). Origins in brass; dashed frames are the symbol viewBoxes.',
  sym: SYM,
  symbols: [
    ['obs-land', '-340 -230 680 500', obsLand(), 'The Quiet Observatory (island + drum)', 0.5],
    ['obs-dome-closed', '-110 -110 220 120', dome(false), 'Dome: closed', 0.2],
    ['obs-dome-open', '-110 -110 220 120', dome(true), 'Dome: open', 0.2],
    ['obs-telescope', '-24 -16 96 32', telescope(), 'Telescope (pivot at origin, tube along +x)', 0.1],
    ['obs-mount', '-24 -10 48 40', mount(), 'Telescope mount (pivot at origin)', 0.1],
    ['obs-constellation', '-200 -130 400 260', constellation(), 'Constellation: the swift (points down-right, 60°)', 0.2],
  ],
});
