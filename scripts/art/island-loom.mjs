// Generates the Loom island (G3, lesson 7: make a phrase): a broad teal terrace with a great wooden loom at its back,
// whose warp waits empty for the song Lumen walks.
//
//   node scripts/art/island-loom.mjs .      (from the repo root; the root defaults to the current directory)
//
// Output (a standalone SVG placed by the app with <image>, so gradients are fine here):
//   public/art/isl-loom.svg   viewBox "-400 -340 800 680", island-local units (0,0 = the island centre)
//     terrace (walkable top)  ellipse centre (0, 105), rx 365, ry 150
//     loom                    posts at x -150 and 150, top beam y -250, feet on the terrace at y -20
//     tapestry area           rect x -120..120, y -225..-55: bare ivory warp, left empty for the app to weave into
//     landing                 a small front step, top ellipse centre (0, 300) rx 70 ry 17
//     signpost ledge          a small side step, top ellipse centre (-330, 232) rx 44 ry 12
//     open stone spots        (-300,40) (-230,165) (-85,215) (85,215) (230,165) (300,40) (0,80)
//
// Same art language as the G1 kit (scripts/art/game-art.mjs), seeded (re-running produces byte-identical files). Rose
// is reserved for feedback and never used.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, P, curve, mulberry32, n1, poly, range, shrub, taper } from './journey-lib.mjs';
import { B5, BLOSSOM_DEF, circ, contact, ell, fern, op, pathEl, skyIsland, strokeEl } from './island-stones-lib.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

const root = process.argv[2] ?? process.cwd();

/** Region 'tide': teal moss over blue-grey rock. */
const TIDE = {
  cap: ['#6A9F92', '#4F857A', '#41716A', '#30564F', '#24423D'],
  earth: ['#22343D', '#1C2C35', '#16232C', '#111C24'],
  tuft: '#B7DECF',
  rootFill: '#2E2A26',
  blooms: [C.ivory, C.paleGold, C.tealWhite],
};

const WOOD = { dark: '#3A2618', mid: '#5A3B24', lit: '#7E5636', edge: '#9A6E45' };
const TAP = { x0: -120, x1: 120, y0: -225, y1: -55 };
const STONE_SPOTS = [[-130, 55], [-130, 178], [-44, 208], [44, 208], [130, 178], [130, 55], [0, 85]];

/** A squared timber from a to b (vertical or horizontal), `w` thick, lit on its left / top face. */
function beam(x0, y0, x1, y1, w) {
  const vertical = Math.abs(x1 - x0) < Math.abs(y1 - y0);
  let out = '';
  if (vertical) {
    out += pathEl(poly([[x0 - w / 2, y0], [x0 + w / 2, y0], [x1 + w / 2, y1], [x1 - w / 2, y1]]), WOOD.mid);
    out += pathEl(poly([[x0 - w / 2, y0], [x0 - w / 6, y0], [x1 - w / 6, y1], [x1 - w / 2, y1]]), WOOD.lit);
    out += pathEl(poly([[x0 + w / 4, y0], [x0 + w / 2, y0], [x1 + w / 2, y1], [x1 + w / 4, y1]]), WOOD.dark);
    out += strokeEl(`M${P(x0 - w / 2, y0)}L${P(x1 - w / 2, y1)}`, C.ivory, 0.7, op(0.25));
  } else {
    out += pathEl(poly([[x0, y0 - w / 2], [x1, y1 - w / 2], [x1, y1 + w / 2], [x0, y0 + w / 2]]), WOOD.mid);
    out += pathEl(poly([[x0, y0 - w / 2], [x1, y1 - w / 2], [x1, y1 - w / 6], [x0, y0 - w / 6]]), WOOD.lit);
    out += pathEl(poly([[x0, y0 + w / 4], [x1, y1 + w / 4], [x1, y1 + w / 2], [x0, y0 + w / 2]]), WOOD.dark);
    out += strokeEl(`M${P(x0, y0 - w / 2)}L${P(x1, y1 - w / 2)}`, C.ivory, 0.7, op(0.28));
  }
  return out;
}

/** Wood grain: a few long, slightly wavy strokes along a timber. */
function grain(r, x0, y0, x1, y1, w, n = 3) {
  let d = '';
  const vertical = Math.abs(x1 - x0) < Math.abs(y1 - y0);
  for (let i = 0; i < n; i += 1) {
    const off = range(r, -w * 0.3, w * 0.3);
    const a = range(r, 0.05, 0.3);
    const b = range(r, 0.55, 0.95);
    if (vertical) d += `M${P(x0 + off, y0 + (y1 - y0) * a)}q${n1(range(r, -1.5, 1.5))} ${n1((y1 - y0) * (b - a) * 0.5)} 0 ${n1((y1 - y0) * (b - a))}`;
    else d += `M${P(x0 + (x1 - x0) * a, y0 + off)}q${n1((x1 - x0) * (b - a) * 0.5)} ${n1(range(r, -1.5, 1.5))} ${n1((x1 - x0) * (b - a))} 0`;
  }
  return strokeEl(d, WOOD.dark, 0.7, ` stroke-linecap="round"${op(0.7)}`);
}

/** A brass collar around a timber at (x, y). */
function collar(x, y, w, h = 6) {
  return (
    pathEl(poly([[x - w / 2 - 1.5, y - h / 2], [x + w / 2 + 1.5, y - h / 2], [x + w / 2 + 1.5, y + h / 2], [x - w / 2 - 1.5, y + h / 2]]), '#8E6E36') +
    pathEl(poly([[x - w / 2 - 1.5, y - h / 2], [x + w / 2 + 1.5, y - h / 2], [x + w / 2 + 1.5, y - h / 6], [x - w / 2 - 1.5, y - h / 6]]), C.brass) +
    circ(x - w / 4, y, 1, C.paleGold, op(0.8)) +
    circ(x + w / 4, y, 1, C.paleGold, op(0.8))
  );
}

/** A brass orb finial on top of a post at (x, y). */
function finial(x, y) {
  return (
    pathEl(`M${P(x - 9, y)}H${n1(x + 9)}L${P(x + 7, y - 4)}H${n1(x - 7)}Z`, '#8E6E36') +
    pathEl(`M${P(x - 5, y - 4)}Q${P(x, y - 12)} ${P(x + 5, y - 4)}Z`, C.brass) +
    circ(x, y - 15, 4.2, C.brass) +
    circ(x - 1.4, y - 16.4, 1.4, C.ivory, op(0.7))
  );
}

/** A thread spool (a small bobbin) standing at (x, y), wound with `color`. */
function spool(x, y, color, s = 1) {
  const w = 7 * s;
  const h = 14 * s;
  let out = contact(x, y + 1, w + 2, 2.4, 0.4);
  out += ell(x, y, w, 2.4 * s, WOOD.dark);
  out += pathEl(poly([[x - w * 0.72, y - 1], [x + w * 0.72, y - 1], [x + w * 0.72, y - h + 1], [x - w * 0.72, y - h + 1]]), color);
  let wind = '';
  for (let i = 1; i < 6; i += 1) wind += `M${P(x - w * 0.72, y - 1 - (h - 2) * (i / 6))}l${n1(w * 1.44)} ${n1(-1.2 * s)}`;
  out += strokeEl(wind, C.nightDeep, 0.5, op(0.3));
  out += pathEl(poly([[x - w * 0.72, y - 1], [x - w * 0.3, y - 1], [x - w * 0.3, y - h + 1], [x - w * 0.72, y - h + 1]]), C.ivory, op(0.18));
  out += ell(x, y - h, w, 2.4 * s, WOOD.lit);
  out += ell(x, y - h, w * 0.3, 0.9 * s, WOOD.dark);
  return out;
}

/** A woven basket of spools beside the loom, at (x, y). */
function basket(r, x, y) {
  let out = contact(x, y + 2, 34, 6, 0.45);
  // spools peeking out of the basket (behind its front)
  out += spool(x - 14, y - 16, C.ivory, 1) + spool(x + 2, y - 19, C.amber, 1.05) + spool(x + 16, y - 15, '#7DB2A4', 0.95);
  // the basket: a wide, slightly tapered drum of wicker
  const body = poly([[x - 30, y - 22], [x + 30, y - 22], [x + 25, y + 2], [x - 25, y + 2]]);
  out += pathEl(body, '#7A5A36');
  let wick = '';
  for (let i = 0; i < 4; i += 1) {
    const yy = y - 18 + i * 5.5;
    wick += `M${P(x - 29 + i * 1.2, yy)}Q${P(x, yy + 3)} ${P(x + 29 - i * 1.2, yy)}`;
  }
  out += strokeEl(wick, '#4E3720', 1, op(0.8));
  let ribs = '';
  for (let i = 0; i < 9; i += 1) {
    const t = i / 8;
    ribs += `M${P(x - 30 + 60 * t, y - 22)}L${P(x - 25 + 50 * t, y + 2)}`;
  }
  out += strokeEl(ribs, '#5C4227', 0.8, op(0.7));
  out += ell(x, y - 22, 30, 5.5, '#8E6C44');
  out += `<ellipse cx="${n1(x)}" cy="${n1(y - 22)}" rx="30" ry="5.5" fill="none" stroke="${C.ivory}" stroke-width=".7"${op(0.25)}/>`;
  // a loose thread falling over the rim and trailing on the moss
  out += strokeEl(`M${P(x + 2, y - 26)}C${P(x + 30, y - 30)} ${P(x + 40, y - 6)} ${P(x + 36, y + 4)}S${P(x + 52, y + 12)} ${P(x + 64, y + 8)}`, C.amber, 1, ` stroke-linecap="round"${op(0.85)}`);
  // the shuttle resting on top
  out += pathEl(`M${P(x - 26, y - 30)}Q${P(x - 4, y - 36)} ${P(x + 20, y - 31)}Q${P(x - 4, y - 26)} ${P(x - 26, y - 30)}Z`, WOOD.lit);
  out += strokeEl(`M${P(x - 18, y - 31)}H${n1(x + 10)}`, C.ivory, 0.8, op(0.6));
  void r;
  return out;
}

/** The great loom, standing on the terrace at the back. */
function loom(r) {
  let out = '';
  const PX = 150;
  const top = -250;
  const foot = -20;
  // shadows and feet on the moss
  out += contact(0, foot + 2, 190, 12, 0.32);
  for (const x of [-PX, PX]) {
    out += contact(x, foot + 1, 30, 6, 0.45);
    out += beam(x - 26, foot - 5, x + 26, foot - 5, 10);
  }
  // back braces (slanted), behind the posts
  for (const s of [-1, 1]) {
    const x = s * PX;
    out += pathEl(poly([[x + s * 2, top + 70], [x + s * 8, top + 70], [x + s * 30, foot - 10], [x + s * 22, foot - 10]]), WOOD.dark);
  }
  // the warp: fine ivory threads from the cloth beam at the top to the breast beam below the tapestry
  let warp = '';
  for (let x = TAP.x0; x <= TAP.x1 + 0.1; x += 6) warp += `M${n1(x)} ${TAP.y0 - 14}V${TAP.y1 + 14}`;
  out += strokeEl(warp, C.ivory, 0.7, op(0.5));
  // the tapestry's empty field: a faint paler backing so the woven song will read against it
  out += pathEl(poly([[TAP.x0, TAP.y0], [TAP.x1, TAP.y0], [TAP.x1, TAP.y1], [TAP.x0, TAP.y1]]), C.tealWhite, op(0.05));
  // heddle cords above the field (the warp passes through them)
  let heddles = '';
  for (let x = TAP.x0; x <= TAP.x1 + 0.1; x += 12) heddles += `M${n1(x)} ${TAP.y0 - 14}l${n1(range(r, -0.6, 0.6))} -10`;
  out += strokeEl(heddles, C.ivoryDim, 0.8, op(0.6));
  // posts
  for (const x of [-PX, PX]) {
    out += beam(x, top - 4, x, foot - 6, 18);
    out += grain(r, x, top, x, foot - 8, 18, 3);
  }
  // top beam with brass end caps, the heddle bar, the cloth beam (warp roll) and the breast beam with the beater
  out += beam(-PX - 22, top, PX + 22, top, 16) + grain(r, -PX - 20, top, PX + 20, top, 16, 3);
  out += collar(-PX, top, 18, 20) + collar(PX, top, 18, 20);
  out += finial(-PX - 12, top - 8) + finial(PX + 12, top - 8);
  out += beam(-PX + 6, TAP.y0 - 26, PX - 6, TAP.y0 - 26, 7);
  // the cloth beam: a roll with warp wound on it
  out += pathEl(poly([[TAP.x0 - 12, TAP.y0 - 19], [TAP.x1 + 12, TAP.y0 - 19], [TAP.x1 + 12, TAP.y0 - 9], [TAP.x0 - 12, TAP.y0 - 9]]), WOOD.mid);
  out += pathEl(poly([[TAP.x0 - 6, TAP.y0 - 18], [TAP.x1 + 6, TAP.y0 - 18], [TAP.x1 + 6, TAP.y0 - 10], [TAP.x0 - 6, TAP.y0 - 10]]), C.ivory, op(0.55));
  out += strokeEl(`M${TAP.x0 - 6} ${TAP.y0 - 16}H${TAP.x1 + 6}M${TAP.x0 - 6} ${TAP.y0 - 12.5}H${TAP.x1 + 6}`, C.ivoryDim, 0.5, op(0.6));
  // the beater (a hanging reed bar) just below the field, then the breast beam
  out += beam(-PX + 9, TAP.y1 + 9, PX - 9, TAP.y1 + 9, 8);
  let reed = '';
  for (let x = TAP.x0; x <= TAP.x1 + 0.1; x += 6) reed += `M${n1(x)} ${TAP.y1 + 5}v8`;
  out += strokeEl(reed, WOOD.dark, 0.6, op(0.7));
  out += beam(-PX + 9, TAP.y1 + 24, PX - 9, TAP.y1 + 24, 12) + grain(r, -PX + 10, TAP.y1 + 24, PX - 10, TAP.y1 + 24, 12, 2);
  out += collar(-PX, TAP.y1 + 24, 18, 14) + collar(PX, TAP.y1 + 24, 18, 14);
  // treadles at the foot, between the posts
  for (const x of [-34, -12, 12, 34]) out += pathEl(poly([[x - 5, foot - 4], [x + 5, foot - 4], [x + 6, foot - 1], [x - 6, foot - 1]]), WOOD.mid) + strokeEl(`M${x} ${foot - 4}V${TAP.y1 + 30}`, C.ivoryDim, 0.5, op(0.4));
  // a little hanging lantern on the top beam's right end (warm light for the weaving)
  const lx = PX + 34;
  const ly = top + 34;
  out += strokeEl(`M${lx - 12} ${top + 4}Q${lx - 6} ${top + 12} ${lx} ${ly - 12}`, WOOD.dark, 1.2);
  out += circ(lx, ly, 30, 'url(#lm-lamp)');
  out += pathEl(`M${lx - 5} ${ly - 8}H${lx + 5}L${lx + 6} ${ly + 6}H${lx - 6}Z`, C.paleGold);
  out += circ(lx, ly, 2.2, C.amber);
  out += strokeEl(`M${lx - 5} ${ly - 8}L${lx - 6} ${ly + 6}M${lx + 5} ${ly - 8}L${lx + 6} ${ly + 6}M${lx} ${ly - 8}V${ly + 6}`, WOOD.dark, 0.9);
  out += pathEl(`M${lx - 7} ${ly - 8}H${lx + 7}L${lx + 3} ${ly - 13}H${lx - 3}Z`, '#8E6E36');
  out += pathEl(`M${lx - 7} ${ly + 6}H${lx + 7}V${ly + 9}H${lx - 7}Z`, '#8E6E36');
  return out;
}

function landLoom() {
  const r = mulberry32(711);
  const T = skyIsland(r, { cx: 0, cy: 105, rx: 365, ry: 150, depth: 82, lip: 12, tipT: 0.46, power: 1.35, roots: 40, rootLen: 1.5, mottleDiv: 22, grassDiv: 3.4, tuftDiv: 3.2, bands: 2, bloomCount: 12, ...TIDE });
  const step = skyIsland(r, { cx: 0, cy: 300, rx: 70, ry: 17, depth: 20, lip: 7, tipT: 0.5, power: 1.4, roots: 6, rootLen: 0.7, grassDiv: 3.6, tuftDiv: 4, bands: 2, bloomCount: 3, ...TIDE });
  const ledge = skyIsland(r, { cx: -330, cy: 232, rx: 44, ry: 12, depth: 40, lip: 6, tipT: 0.5, power: 1.4, roots: 4, rootLen: 0.7, grassDiv: 4, tuftDiv: 4.6, bands: 2, bloomCount: 2, ...TIDE });
  const defs = BLOSSOM_DEF + `<radialGradient id="lm-lamp" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#E6B86B" stop-opacity=".45"/><stop offset=".4" stop-color="#E6B86B" stop-opacity=".14"/><stop offset="1" stop-color="#E6B86B" stop-opacity="0"/></radialGradient>` + `<radialGradient id="lm-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#F3D595" stop-opacity=".2"/><stop offset="1" stop-color="#F3D595" stop-opacity="0"/></radialGradient>`;

  let body = '';
  // threads trailing from the underside, like loose warp ends blowing below the island
  let trail = '';
  for (let i = 0; i < 7; i += 1) {
    const x = range(r, -240, 240);
    const y0 = T.frontY(x) + 26;
    const len = range(r, 30, 60);
    const sw = range(r, -14, 14);
    trail += `M${P(x, y0)}C${P(x + sw, y0 + len * 0.35)} ${P(x - sw, y0 + len * 0.7)} ${P(x + sw * 0.5, y0 + len)}`;
  }
  body += T.back;
  body += strokeEl(trail, C.ivory, 0.8, ` stroke-linecap="round"${op(0.3)}`);
  body += T.top;
  // a worn path on the moss: from the landing step in front, around the stones' ring, up to the loom
  const path = [[0, 292], [-40, 250], [-130, 200], [-210, 130], [-180, 60], [-90, 20], [0, 6], [90, 20], [180, 60], [210, 130], [130, 200], [40, 250], [0, 292]];
  body += strokeEl(curve(path), '#3E7064', 14, ` stroke-linecap="round" stroke-linejoin="round"${op(0.45)}`);
  body += strokeEl(curve(path), TIDE.tuft, 0.8, ` stroke-dasharray="2 5"${op(0.25)}`);
  // soft open patches where the chord stones stand (no props there)
  for (const [x, y] of STONE_SPOTS) body += ell(x, y + 4, 34, 10, TIDE.cap[3], op(0.32));
  // warm light pooling under the loom
  body += ell(0, -40, 230, 70, 'url(#lm-glow)');
  // ferns and shrubs along the back rim (behind the loom), clear of the stone spots
  body += fern(r, -248, -22, 20, '#1F4A43', '#7DB2A4', 6) + fern(r, 252, -18, 18, '#1F4A43', '#7DB2A4', 5);
  body += shrub(r, -196, -28, 26, 16, '#24564D', C.paleGold, B5) + shrub(r, 222, -26, 22, 14, '#24564D', C.ivory, B5);
  body += loom(r);
  body += basket(r, 196, 8);
  // two spools fallen by the left post
  body += spool(-196, 4, '#7DB2A4', 0.9) + spool(-178, 12, C.ivory, 0.8);
  body += fern(r, 340, 92, 14, '#1F4A43', '#7DB2A4', 5) + fern(r, -352, 98, 14, '#1F4A43', '#7DB2A4', 5);
  body += T.front;
  // the landing step and the signpost ledge, in front of the terrace's rim
  body += ledge.back + ledge.top + contact(-330, 234, 15, 3.4, 0.3) + ledge.front;
  body += step.back + step.top;
  body += `<ellipse cx="0" cy="301" rx="30" ry="7" fill="none" stroke="${C.ivory}" stroke-width=".7" stroke-dasharray="2 3"${op(0.24)}/>`;
  body += step.front;
  // a single amber thread drifting across the terrace from the basket: the song yet to be woven
  body += strokeEl('M260 12C296 30 318 52 306 74S286 96 312 108', C.amber, 0.9, ` stroke-linecap="round"${op(0.55)}`);
  void taper;
  return { defs, body };
}

function write(rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  console.log(`${rel.padEnd(36)} ${(Buffer.byteLength(content) / 1024).toFixed(1)} KiB`);
}

const { defs, body } = landLoom();
write('public/art/isl-loom.svg', optimizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-400 -340 800 680"><defs>${defs}</defs>${body}</svg>\n`));
