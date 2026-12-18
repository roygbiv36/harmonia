// Generates the Falling Stones island (G3, lesson 6: bass motion): a violet sky island split by a deep chasm, and the
// basalt column the app raises under each stepping stone.
//
//   node scripts/art/island-stones.mjs .      (from the repo root; the root defaults to the current directory)
//
// Output (standalone SVGs placed by the app with <image>, so gradients and masks are fine here):
//   public/art/isl-stones.svg         viewBox "-400 -340 800 680", island-local units (0,0 = the island centre)
//     west cliff top (the landing)   centre (-300, 30), top ellipse rx 95 ry 26
//     signpost ledge                 centre (-300, 122), top ellipse rx 50 ry 13
//     east cliff top                 centre (300, 20), top ellipse rx 95 ry 26; sky-bridge gate room near (260, 10)
//     chasm                          open air between x -205 and 205 above y 210; its misty floor centre (0, 228)
//   public/art/isl-stones-pillar.svg  viewBox "-30 0 60 420": a basalt column, flat cap ellipse centre (0, 7) rx 25 ry 7,
//                                     fading into violet mist toward y 420 (crop it by height: xMidYMin slice)
//
// Same art language as the G1 kit (scripts/art/game-art.mjs): cut-paper layers, top-lit rims, etched linework, seeded
// randomness (re-running produces byte-identical files). Rose is reserved for feedback and never used.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, P, curve, leaf, mulberry32, n1, poly, range, taper } from './journey-lib.mjs';
import { BLOSSOM_DEF, circ, contact, ell, fern, g, op, pathEl, skyIsland, strokeEl } from './island-stones-lib.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

const root = process.argv[2] ?? process.cwd();

/** Region 'violet': deeper than Lantern Bridge's lilac, so the two islands read apart. */
const VIOLET = {
  cap: ['#A99CC4', '#9184AE', '#786B95', '#574C72', '#41375A'],
  earth: ['#2D2842', '#252038', '#1D192E', '#151224'],
  tuft: '#D3CAE4',
  rootFill: '#30263A',
  blooms: [C.paleGold, C.ivory, C.lilacGrey],
};

export const STONES_ANCHORS = {
  landing: { x: -300, y: 30 },
  ledge: { x: -300, y: 122 },
  east: { x: 300, y: 20 },
  gate: { x: 260, y: 10 },
  floor: { x: 0, y: 228 },
};

/** Mist strands (as in the kit's mist wisp), centred at (x, y), `w` wide. */
function mist(r, x, y, w, fill = '#D9D0EC', o = 1) {
  const strand = (x0, x1, yy, h, f, a) => {
    const mid = (x0 + x1) / 2;
    const sag = range(r, -2, 2);
    return pathEl(`M${P(x0, yy)}Q${P(mid - (x1 - x0) * 0.15, yy - h + sag)} ${P(x1, yy + sag * 0.5)}Q${P(mid + (x1 - x0) * 0.1, yy + h * 0.7 + sag)} ${P(x0, yy)}Z`, f, op(a * o));
  };
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    const a = x - w / 2 + range(r, -0.1, 0.3) * w;
    const b = a + range(r, 0.45, 0.8) * w;
    out += strand(a, b, y + range(r, -6, 6), range(r, 3, 8), i % 2 ? fill : C.ivory, range(r, 0.06, 0.12));
  }
  return out;
}

/** A carved spiral glyph (a bass-clef-like curl with its two dots), etched faintly into a rock face. */
function spiralGlyph(x, y, s, o = 0.16) {
  const pts = [];
  for (let i = 0; i <= 24; i += 1) {
    const t = i / 24;
    const a = Math.PI * 0.9 + t * Math.PI * 2.1;
    const rr = s * (0.25 + t * 0.85);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 1.1]);
  }
  return strokeEl(curve(pts), C.ivory, 1, ` stroke-linecap="round"${op(o)}`) + circ(x + s * 1.35, y - s * 0.45, s * 0.14, C.ivory, op(o + 0.04)) + circ(x + s * 1.35, y + s * 0.35, s * 0.14, C.ivory, op(o + 0.04));
}

/** A small cairn of flat stones. */
function cairn(r, x, y, n = 4) {
  let out = contact(x, y + 1, 13, 3.4, 0.4);
  let yy = y;
  let w = 12;
  for (let i = 0; i < n; i += 1) {
    const h = range(r, 4, 6);
    const dx = range(r, -1.5, 1.5);
    out += ell(x + dx, yy - h / 2, w, h / 2 + 1, i % 2 ? '#3A3352' : '#463E60');
    out += strokeEl(`M${P(x + dx - w * 0.7, yy - h * 0.75)}q${n1(w * 0.7)} ${n1(-h * 0.5)} ${n1(w * 1.4)} 0`, C.ivory, 0.6, op(0.22));
    yy -= h * 0.95;
    w *= range(r, 0.72, 0.85);
  }
  return out;
}

/** Grass tufts and a couple of ferns on a cliff top. */
function cliffPlants(r, cx, cy, rx, ry, skip) {
  let out = '';
  const spots = [];
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI * range(r, 1.05, 1.95);
    const x = cx + Math.cos(a) * rx * range(r, 0.55, 0.85);
    const y = cy + Math.sin(a) * ry * range(r, 0.4, 0.8);
    if (skip && Math.hypot(x - skip.x, (y - skip.y) * 2) < skip.r) continue;
    spots.push([x, y]);
  }
  for (const [x, y] of spots) out += fern(r, x, y, range(r, 12, 18), '#3B3158', '#A99CC4', 5);
  return out;
}

function landStones() {
  const r = mulberry32(611);
  const W = skyIsland(r, { cx: -300, cy: 30, rx: 95, ry: 26, depth: 282, lip: 9, tipT: 0.84, power: 1.25, roots: 9, rootLen: 0.6, grassDiv: 3.6, tuftDiv: 4, bands: 3, ...VIOLET });
  const E = skyIsland(r, { cx: 300, cy: 20, rx: 95, ry: 26, depth: 268, lip: 9, tipT: 0.16, power: 1.25, roots: 9, rootLen: 0.6, grassDiv: 3.6, tuftDiv: 4, bands: 3, ...VIOLET });
  const ledge = skyIsland(r, { cx: -300, cy: 122, rx: 50, ry: 13, depth: 58, lip: 6, tipT: 0.45, power: 1.4, roots: 4, rootLen: 0.7, grassDiv: 4, tuftDiv: 4.6, bands: 2, bloomCount: 2, ...VIOLET });

  let defs = BLOSSOM_DEF;
  defs += `<radialGradient id="st-haze" cx=".5" cy=".62" r=".5"><stop offset="0" stop-color="#A597CC" stop-opacity=".2"/><stop offset=".55" stop-color="#7A6BA6" stop-opacity=".08"/><stop offset="1" stop-color="#7A6BA6" stop-opacity="0"/></radialGradient>`;
  defs += `<linearGradient id="st-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120F20" stop-opacity="0"/><stop offset=".45" stop-color="#151226" stop-opacity=".55"/><stop offset="1" stop-color="#1A1530" stop-opacity=".95"/></linearGradient>`;
  defs += `<radialGradient id="st-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#B9A8E2" stop-opacity=".34"/><stop offset=".6" stop-color="#8E7DC0" stop-opacity=".1"/><stop offset="1" stop-color="#8E7DC0" stop-opacity="0"/></radialGradient>`;
  defs += `<linearGradient id="st-wall-w" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#151224" stop-opacity="0"/><stop offset="1" stop-color="#9C8CC8" stop-opacity=".22"/></linearGradient>`;
  defs += `<linearGradient id="st-wall-e" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#151224" stop-opacity="0"/><stop offset="1" stop-color="#9C8CC8" stop-opacity=".16"/></linearGradient>`;

  let body = '';
  // the gorge's far wall, deep in shadow: fades to nothing upward so the air above the chasm stays open
  body += pathEl(poly([[-224, 30], [224, 22], [238, 232], [-238, 232]]), 'url(#st-back)');
  // the chasm: its floor far below, a soft violet glow rising from it, and drifting mist
  // the depths: a dark saddle of rock joining the two cliffs far below, its floor drowned in violet mist
  let sad = pathEl('M-244 226Q-120 212 0 214T244 220L240 262Q170 292 70 318Q20 334 -10 336Q-80 318 -170 288L-240 262Z', '#1D192E');
  sad += pathEl('M-240 246Q-120 236 0 238T240 244L238 270Q160 300 70 322Q20 334 -10 336Q-80 320 -170 292L-238 268Z', '#181528');
  sad += pathEl('M-200 280Q-100 300 -10 336Q20 334 70 318Q140 296 200 276Q120 300 40 312Q-60 308 -200 280Z', '#120F1E');
  let sf = '';
  for (let i = 0; i < 10; i += 1) {
    const x = range(r, -200, 200);
    const y = range(r, 256, 300);
    const w = range(r, 8, 18);
    sf += `M${P(x, y)}l${n1(w)} ${n1(-w * 0.12)}l${n1(-w * 0.7)} ${n1(w * 0.5)}Z`;
  }
  sad += pathEl(sf, C.ivory, op(0.05));
  sad += strokeEl('M-236 264L-170 290Q-80 320 -10 336Q20 334 70 318Q170 292 238 264', C.lilacGrey, 0.8, op(0.12));
  let sroots = '';
  for (let i = 0; i < 9; i += 1) {
    const x = range(r, -170, 190);
    const y = x < -10 ? 290 + ((x + 170) / 160) * 40 : 336 - ((x + 10) / 200) * 70;
    const len = range(r, 14, 34);
    const sway = range(r, -6, 6);
    sroots += taper([[x, y - 4], [x + sway * 0.3, y + len * 0.4], [x + sway, y + len]], range(r, 1.4, 2.4), 0.3);
  }
  body += pathEl(sroots, VIOLET.rootFill, op(0.9));
  body += sad;
  body += ell(0, 228, 236, 20, '#2A2440');
  body += ell(-10, 226, 200, 14, '#332B4A', op(0.7));
  body += ell(0, 224, 220, 70, 'url(#st-glow)');
  let rubble = '';
  for (let i = 0; i < 14; i += 1) {
    const x = range(r, -190, 190);
    const y = 228 + range(r, -10, 12);
    const rx = range(r, 3, 8);
    rubble += ell(x, y, rx, rx * 0.45, '#2A2440') + strokeEl(`M${P(x - rx * 0.6, y - rx * 0.2)}q${n1(rx * 0.6)} ${n1(-rx * 0.35)} ${n1(rx * 1.2)} 0`, C.ivory, 0.5, op(0.16));
  }
  body += rubble;
  // fallen basalt stubs on the floor (where the stones sank)
  for (const [x, h] of [[-120, 16], [-14, 12], [118, 18], [56, 9]]) {
    const y = 226 + range(r, -4, 6);
    body += contact(x, y + 2, 13, 3, 0.45);
    body += pathEl(poly([[x - 10, y], [x - 9, y - h], [x - 3, y - h - 3], [x + 6, y - h - 1], [x + 10, y - h + 2], [x + 10, y]]), '#2B2542');
    body += pathEl(poly([[x - 9, y - h], [x - 3, y - h - 3], [x + 6, y - h - 1], [x + 10, y - h + 2], [x + 1, y - h + 3]]), '#4A4066');
    body += strokeEl(`M${P(x - 2, y - h + 4)}l1.5 6l-2 5`, C.amber, 0.7, op(0.4));
  }
  body += mist(r, -90, 222, 190, '#D9D0EC', 1.8) + mist(r, 80, 230, 200, '#D9D0EC', 1.7) + mist(r, 0, 206, 280, '#C9C1D9', 1.2) + mist(r, -30, 242, 320, '#D9D0EC', 1.5);
  // the air of the gorge: a faint violet haze, densest near the floor, so the open space reads as depth
  body += ell(0, 170, 226, 90, 'url(#st-haze)');

  // the two cliffs
  body += W.back + E.back;
  // lit inner walls (the gorge glow catches the faces that look into it)
  body += pathEl(poly([[-238, 44], [-206, 40], [-208, 120], [-222, 220], [-250, 290], [-262, 200]]), 'url(#st-wall-w)');
  body += pathEl(poly([[238, 34], [206, 30], [208, 110], [220, 210], [246, 280], [258, 190]]), 'url(#st-wall-e)');
  // vertical basalt joints on the inner walls (the island itself is columnar rock)
  let joints = '';
  for (let i = 0; i < 7; i += 1) {
    const xw = -214 - i * 7 - range(r, 0, 3);
    joints += `M${P(xw, 60 + range(r, 0, 30))}L${P(xw - range(r, 2, 6), 120 + i * 10 + range(r, 0, 30))}`;
    const xe = 214 + i * 7 + range(r, 0, 3);
    joints += `M${P(xe, 50 + range(r, 0, 30))}L${P(xe + range(r, 2, 6), 110 + i * 10 + range(r, 0, 30))}`;
  }
  body += strokeEl(joints, C.ivory, 0.7, ` stroke-linecap="round"${op(0.06)}`);
  // carved spirals on the cliff faces (decorative)
  body += spiralGlyph(-330, 110, 9, 0.13) + spiralGlyph(318, 96, 10, 0.15) + spiralGlyph(-268, 168, 6, 0.1);
  body += W.top + E.top;
  // the landing: a worn flat spot, a ring of small stones; the east cliff: a cairn and the gate's footing
  body += ell(-300, 32, 40, 9, '#9184AE', op(0.55)) + `<ellipse cx="-300" cy="32" rx="40" ry="9" fill="none" stroke="${C.ivory}" stroke-width=".7" stroke-dasharray="2 3"${op(0.22)}/>`;
  body += cliffPlants(r, -300, 30, 95, 26, { x: -300, y: 30, r: 60 });
  body += cliffPlants(r, 300, 20, 95, 26, { x: 260, y: 10, r: 50 });
  body += cairn(r, 350, 18, 4) + cairn(r, -362, 26, 3);
  body += contact(260, 13, 30, 5, 0.25);
  // a lip of stone at each brink: where the stepping stones begin and end
  for (const [x, y, s] of [[-212, 42, 1], [212, 32, -1]]) {
    body += pathEl(poly([[x - 9 * s, y + 4], [x - 7 * s, y - 5], [x, y - 8], [x + 6 * s, y - 4], [x + 7 * s, y + 4]]), '#3A3352');
    body += strokeEl(`M${P(x - 6 * s, y - 4)}L${P(x, y - 7)}L${P(x + 5 * s, y - 4)}`, C.ivory, 0.6, op(0.25));
  }
  body += W.front + E.front;
  // the signpost ledge, a step down in front of the landing
  body += ledge.back + ledge.top;
  body += contact(-300, 124, 16, 3.6, 0.3);
  body += fern(r, -334, 118, 11, '#3B3158', '#A99CC4', 4);
  body += ledge.front;
  // a few loose motes of light over the gorge (the stones' song)
  for (let i = 0; i < 9; i += 1) {
    const x = range(r, -180, 180);
    const y = range(r, 100, 200);
    body += circ(x, y, range(r, 0.8, 1.6), i % 3 ? C.paleGold : C.ivory, op(range(r, 0.25, 0.5)));
  }
  return { defs, body };
}

function pillar() {
  const r = mulberry32(612);
  const top = 7;
  const bot = 420;
  // a hexagonal column seen in 3/4: three visible faces, narrowing slightly downward
  const wTop = 25;
  const wBot = 19;
  const at = (y, k) => {
    const t = (y - top) / (bot - top);
    return k * (wTop + (wBot - wTop) * t);
  };
  let defs = `<linearGradient id="pl-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff"/><stop offset=".92" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  defs += `<mask id="pl-m" maskUnits="userSpaceOnUse" x="-30" y="0" width="60" height="420"><rect x="-30" y="0" width="60" height="420" fill="url(#pl-fade)"/></mask>`;
  defs += `<linearGradient id="pl-mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B7A9DE" stop-opacity="0"/><stop offset=".6" stop-color="#9F90CC" stop-opacity=".28"/><stop offset="1" stop-color="#9F90CC" stop-opacity="0"/></linearGradient>`;
  let col = '';
  const L = (y) => at(y, -1);
  const Rr = (y) => at(y, 1);
  const ML = (y) => at(y, -0.38);
  const MR = (y) => at(y, 0.42);
  // faces: lit left, front, shaded right
  col += pathEl(poly([[L(top), top], [ML(top), top + 6], [ML(bot), bot + 4], [L(bot), bot]]), '#5A4F7C');
  col += pathEl(poly([[ML(top), top + 6], [MR(top), top + 6], [MR(bot), bot + 4], [ML(bot), bot + 4]]), '#3E355A');
  col += pathEl(poly([[MR(top), top + 6], [Rr(top), top], [Rr(bot), bot], [MR(bot), bot + 4]]), '#272140');
  // horizontal fracture joints (basalt columns break in drums)
  let joints = '';
  let y = top + range(r, 40, 60);
  while (y < bot - 20) {
    joints += `M${P(L(y), y - 2)}L${P(ML(y), y + 3)}L${P(MR(y), y + 3)}L${P(Rr(y), y - 2)}`;
    y += range(r, 46, 78);
  }
  col += strokeEl(joints, '#18142A', 1.2, op(0.8));
  col += strokeEl(joints.replace(/(-?\d+\.?\d*) (-?\d+\.?\d*)/g, (m, a, b) => `${a} ${n1(Number(b) + 1.4)}`), C.ivory, 0.6, op(0.12));
  // edge highlights: the lit left arris and the front's left edge
  col += strokeEl(`M${P(L(top), top + 1)}L${P(L(bot), bot)}`, C.lilacGrey, 1, op(0.35));
  col += strokeEl(`M${P(ML(top), top + 7)}L${P(ML(bot), bot + 4)}`, C.ivory, 0.6, op(0.18));
  // mineral facets on the lit face
  let fac = '';
  for (let i = 0; i < 6; i += 1) {
    const fy = range(r, top + 20, 300);
    const fx = L(fy) + range(r, 2, 8);
    fac += `M${P(fx, fy)}l${n1(range(r, 4, 8))} ${n1(-range(r, 1, 3))}l${n1(-range(r, 2, 5))} ${n1(range(r, 5, 9))}Z`;
  }
  col += pathEl(fac, C.ivory, op(0.08));
  // amber-lit cracks: the song glowing inside the rock
  let cracks = '';
  for (let i = 0; i < 3; i += 1) {
    let cy = range(r, top + 30, 260);
    let cx = range(r, ML(cy) + 2, MR(cy) - 3);
    cracks += `M${P(cx, cy)}`;
    for (let k = 0; k < 4; k += 1) {
      cx += range(r, -3, 3);
      cy += range(r, 6, 12);
      cracks += `L${P(cx, cy)}`;
    }
  }
  col += strokeEl(cracks, C.amber, 2.4, ` stroke-linecap="round" stroke-linejoin="round"${op(0.18)}`);
  col += strokeEl(cracks, C.paleGold, 0.8, ` stroke-linecap="round" stroke-linejoin="round"${op(0.75)}`);
  // hanging moss under the cap
  let moss = '';
  for (let i = 0; i < 7; i += 1) {
    const mx = range(r, -wTop + 3, wTop - 3);
    moss += leaf(mx, top + 8, Math.PI / 2 + range(r, -0.3, 0.3), range(r, 4, 11), 1.8);
  }
  col += pathEl(moss, '#41375A', op(0.9));
  // the cap: a flat hexagonal top (the stone stands here)
  const cap = [[-wTop, top], [-wTop * 0.38, top + 6.5], [wTop * 0.42, top + 6.5], [wTop, top], [wTop * 0.4, top - 6], [-wTop * 0.4, top - 6]];
  col += pathEl(poly(cap), '#786B95');
  col += pathEl(poly([[-wTop * 0.8, top - 0.5], [-wTop * 0.32, top + 4], [wTop * 0.34, top + 4], [wTop * 0.8, top - 0.5], [wTop * 0.32, top - 4.2], [-wTop * 0.32, top - 4.2]]), '#9184AE', op(0.7));
  col += strokeEl(`M${P(-wTop, top)}L${P(-wTop * 0.4, top - 6)}L${P(wTop * 0.4, top - 6)}L${P(wTop, top)}`, C.ivory, 0.8, op(0.4));
  let tufts = '';
  for (let i = 0; i < 8; i += 1) tufts += `M${P(range(r, -wTop + 2, wTop - 2), top + range(r, 2, 6))}l${n1(range(r, -1, 1))} ${n1(-range(r, 2, 4))}`;
  col += strokeEl(tufts, VIOLET.tuft, 0.7, ` stroke-linecap="round"${op(0.6)}`);
  let body = g(col, ' mask="url(#pl-m)"');
  // mist wrapping the lower part
  body += pathEl(poly([[-30, 230], [30, 230], [30, 420], [-30, 420]]), 'url(#pl-mist)');
  for (let i = 0; i < 4; i += 1) {
    const yy = 270 + i * 34 + range(r, -6, 6);
    body += pathEl(`M${P(-30, yy)}Q${P(-6, yy - range(r, 4, 8))} ${P(30, yy + range(r, -2, 2))}Q${P(2, yy + range(r, 3, 6))} ${P(-30, yy)}Z`, C.ivory, op(range(r, 0.06, 0.12)));
  }
  return { defs, body };
}

function svgDoc(vb, { defs, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"><defs>${defs}</defs>${body}</svg>\n`;
}

function write(rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  console.log(`${rel.padEnd(36)} ${(Buffer.byteLength(content) / 1024).toFixed(1)} KiB`);
}

write('public/art/isl-stones.svg', optimizeSvg(svgDoc('-400 -340 800 680', landStones())));
write('public/art/isl-stones-pillar.svg', optimizeSvg(svgDoc('-30 0 60 420', pillar())));
