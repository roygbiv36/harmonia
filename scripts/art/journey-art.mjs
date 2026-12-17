// Generates the Journey art (R3a): the atlas panorama, seven island locations and seven discovery backdrops.
//
//   node scripts/art/journey-art.mjs .      (from the repo root)
//
// Output:
//   public/art/atlas-panorama.svg        far scenery of the atlas: a horizon that walks through the six regions, a
//                                        sea of clouds, waterfalls and cartographic linework (1600×1000, cropped
//                                        with object-fit: cover)
//   public/art/atlas-island-{1..7}.svg   the seven discovery locations as floating islands (600×560 artboards). The
//                                        atlas shows them small; each discovery scene shows its island up close.
//   public/art/discovery-{1..7}.svg      the location's own midground frame (1600×1000, cover), layered over R2's
//                                        sky.svg and far-<silhouette>.svg
//   art/atlas-scene.svg                  layered, editable master of the atlas (panorama + islands placed)
//   art/atlas-islands.svg                editable sheet of the seven islands (one named layer each)
//   art/discovery-{1..7}.svg             layered, editable master of each discovery (frame + island)
//
// Everything is drawn from deterministic seeded randomness, so re-running produces byte-identical files. Chord
// names, markers, lanterns that light, stepping stones and every control are React-rendered on top (src/ui/world/
// atlas and src/ui/world/discoveries); the anchor points they use are listed in ISLAND_ANCHORS below and mirrored in
// src/ui/world/atlas/atlasModel.ts (ISLANDS) and src/ui/world/discoveries/locations.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BARK_DEF,
  C,
  NS,
  P,
  archShape,
  archStones,
  blob,
  blossom,
  blossomRun,
  blossomSymbol,
  cloudBand,
  curve,
  distantIslet,
  fallGradient,
  ferns,
  floatingIsland,
  floweringTree,
  footbridge,
  layer,
  leaf,
  lerp,
  mulberry32,
  n1,
  poly,
  quadPoints,
  range,
  ridge,
  ropeBridge,
  shrub,
  sparkle,
  starPath,
  stones,
  svg,
  taper,
  waterfall,
} from './journey-lib.mjs';
import { optimizeSvg } from './svg-optimize.mjs';

const root = process.argv[2] ?? process.cwd();

const IW = 600;
const IH = 560;
const BW = 1600;
const BH = 1000;

/**
 * Anchor points (island artboard coordinates) the React layer uses. Keep in sync with
 * src/ui/world/atlas/atlasModel.ts and src/ui/world/discoveries/locations.ts.
 */
export const ISLAND_ANCHORS = {
  1: { marker: [300, 362], soundObject: [300, 286] },
  2: { marker: [300, 263], lanterns: [[180, 307], [300, 263], [420, 307]] },
  3: { marker: [300, 356], beds: [[170, 360], [300, 352], [430, 360]] },
  4: { marker: [312, 326], homes: [[160, 352], [455, 322]], medallions: [[160, 228], [455, 198]] },
  5: { marker: [300, 150], pivot: [300, 268], stars: [[178, 92], [424, 70]] },
  6: { marker: [290, 300], stones: { g: [140, 238], gb: [292, 300], dfs: [304, 372], em: [462, 356] } },
  7: { marker: [300, 232], hooks: [[186, 220], [262, 228], [338, 228], [414, 220]] },
};

const defsFor = (extra = '') => `<defs>${BARK_DEF}${blossomSymbol('b5')}${extra}</defs>`;

// ------------------------------------------------------------------------------------------------ island 1: archway

function island1() {
  const r = mulberry32(301);
  const base = floatingIsland(r, { pre: 'i1', cx: 300, top: 372, half: 232, depth: 172 });
  let body = base.back;
  // stepping stones leading to the arch
  body += stones(r, 300, 378, 3, 1.1);
  // left: a flowering tree, behind it a ruined pillar
  body += `<path d="M86 372V300l8-8h20l6 8v72Z" fill="#202838"/><path d="M86 300h34" stroke="${C.moss}" stroke-width="3" stroke-linecap="round" opacity=".7"/><path d="M90 320h26M90 342h26" stroke="${C.ivory}" stroke-width=".6" opacity=".14"/>`;
  body += floweringTree(r, 150, 372, 176, { spread: 92, clusters: 8, bloom: [C.sage, C.ivory, C.peach] });
  // the archway (the sound object hangs inside it)
  const ax = 222;
  const ay = 170;
  const aw = 156;
  const ah = 202;
  body += `<path d="${archShape(ax, ay, aw, ah, 26)}" fill="#1E2636" fill-rule="evenodd"/>`;
  body += `<path d="${archShape(ax + 3, ay + 3, aw - 6, ah - 3, 6)}" fill="#2A3346" fill-rule="evenodd" opacity=".7"/>`;
  body += `<path d="${archStones(ax, ay, aw, ah, 26, 12, 16)}" stroke="${C.ivory}" stroke-width=".8" opacity=".16"/>`;
  body += `<path d="M${P(ax + 4, ay + 70)}A74 74 0 0 1 ${P(ax + aw - 4, ay + 70)}" stroke="${C.ivory}" stroke-width="1.2" fill="none" opacity=".22"/>`;
  // keystone
  body += `<path d="M292 168h16l-3 22h-10Z" fill="#2E3850" stroke="${C.ivory}" stroke-width=".6" stroke-opacity=".25"/>`;
  // moss on the crown and vines
  body += `<path d="M228 214Q248 172 300 168Q352 172 372 214" stroke="${C.moss}" stroke-width="7" fill="none" stroke-linecap="round" opacity=".75"/>`;
  let vines = '';
  let vineLeaves = '';
  for (let i = 0; i < 9; i += 1) {
    const x = range(r, 232, 368);
    const y0 = 214 - Math.sqrt(Math.max(0, 78 ** 2 - (x - 300) ** 2)) * 0.55;
    const len = range(r, 30, 110);
    vines += `M${P(x, y0)}q${n1(range(r, -8, 8))} ${n1(len / 2)} ${n1(range(r, -5, 5))} ${n1(len)}`;
    for (let k = 0; k < 4; k += 1) vineLeaves += leaf(x + range(r, -4, 4), y0 + (len * (k + 1)) / 5, Math.PI / 2 + range(r, -1, 1), range(r, 4, 7), 1.8);
  }
  body += `<path d="${vines}" stroke="#2F5A48" stroke-width="1.2" fill="none"/><path d="${vineLeaves}" fill="${C.moss}" opacity=".8"/>`;
  body += blossomRun(Array.from({ length: 7 }, (_, i) => [range(r, 236, 364), range(r, 186, 232), range(r, 0.6, 1), r() * 70, i % 3 ? C.sage : C.ivory, 0.9]));
  // right: ferns, stones and a little unlit lantern post
  body += ferns(r, 452, 374, 56);
  body += ferns(r, 498, 368, 40);
  body += stones(r, 410, 376, 3, 1);
  body += `<g><path d="M520 370V312" stroke="${C.barkDark}" stroke-width="2.6"/><path d="M520 312h12" stroke="${C.barkDark}" stroke-width="1.6"/><path d="M526 316h12l-1.5 13h-9Z" fill="#7A5C34"/><path d="M525 316h14" stroke="${C.barkDark}" stroke-width="1.4"/></g>`;
  // fallen petals
  for (let i = 0; i < 12; i += 1) body += blossom(range(r, 110, 470), range(r, 364, 378), range(r, 0.35, 0.55), r() * 90, C.sage, 0.7);
  return { defs: base.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 2: lantern bridge

function lanternPost(x, deckY, side = -1) {
  // a crook post standing beside the lantern's hanging point (x, deckY - 60)
  const px = x + side * 13;
  const top = deckY - 66;
  return `<path d="M${P(px, deckY + 2)}V${n1(top + 6)}q0 -6 ${n1(-side * 6)} -6h${n1(-side * 7)}" stroke="#3B2A1E" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M${P(x, top)}v6" stroke="${C.barkDark}" stroke-width="1"/><path d="M${P(px, top + 8)}v${n1(deckY - top - 8)}" stroke="${C.ivory}" stroke-width=".5" opacity=".2"/>`;
}

function island2() {
  const r = mulberry32(302);
  const left = floatingIsland(r, {
    pre: 'i2a',
    cx: 100,
    top: 356,
    half: 98,
    depth: 150,
    cap: ['#9F98A8', '#706A80', '#383246'],
    earth: ['#2E2A3C', '#262236', '#1D1A2C', '#151322'],
    tuft: '#D2CCDC',
    drip: '#57506A',
  });
  const right = floatingIsland(r, {
    pre: 'i2b',
    cx: 500,
    top: 356,
    half: 98,
    depth: 150,
    cap: ['#9F98A8', '#706A80', '#383246'],
    earth: ['#2E2A3C', '#262236', '#1D1A2C', '#151322'],
    tuft: '#D2CCDC',
    drip: '#57506A',
  });
  let body = left.back + right.back;
  // a ruined arch fragment behind the right tree, a stone stair on the left
  body += `<path d="${archShape(470, 236, 74, 120, 14)}" fill="#241F30" fill-rule="evenodd"/><path d="${archStones(470, 236, 74, 120, 14, 18, 14)}" stroke="${C.ivory}" stroke-width=".6" opacity=".12"/><path d="M470 280q16-10 37-8t37 9" stroke="#706A80" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>`;
  body += floweringTree(r, 74, 354, 160, { spread: 74, clusters: 7, bloomDensity: 0.65 });
  body += floweringTree(r, 528, 354, 140, { spread: 66, clusters: 6, bloomDensity: 0.65 });
  // the footbridge between the two rocks
  const a = [176, 352];
  const c = [300, 218];
  const b = [424, 352];
  body += footbridge(a, c, b, { posts: 12, rail: 13 });
  // three lantern posts: left end, crown, right end (the lanterns are React objects)
  const deckAt = (x) => {
    const t = (x - a[0]) / (b[0] - a[0]);
    return lerp(lerp(a[1], c[1], t), lerp(c[1], b[1], t), t);
  };
  body += lanternPost(180, deckAt(180) + 0, -1) + lanternPost(300, deckAt(300), -1) + lanternPost(420, deckAt(420), 1);
  // bridge abutments
  body += `<path d="M160 356l16-8 10 10-6 14h-18Z M440 356l-16-8-10 10 6 14h18Z" fill="#2A2436"/>`;
  for (let i = 0; i < 14; i += 1) body += blossom(range(r, 20, 580), range(r, 346, 362), range(r, 0.35, 0.55), r() * 90, C.peach, 0.75);
  // petals drifting under the bridge
  for (let i = 0; i < 8; i += 1) body += blossom(range(r, 200, 400), range(r, 380, 470), range(r, 0.3, 0.5), r() * 90, C.apricot, 0.6);
  return { defs: left.defs + right.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 3: garden

function flowerBed(r, x, y, w) {
  let out = `<ellipse cx="${x}" cy="${y + 2}" rx="${w}" ry="${n1(w * 0.28)}" fill="#1B2B2E"/>`;
  out += `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${n1(w * 0.26)}" fill="#2A3C3A"/>`;
  // edging stones
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 9) {
    out += `<ellipse cx="${n1(x + Math.cos(a) * w)}" cy="${n1(y + Math.sin(a) * w * 0.26)}" rx="5" ry="2.6" fill="#3A4A4A"/>`;
  }
  out += `<ellipse cx="${x}" cy="${y - 1}" rx="${n1(w * 0.8)}" ry="${n1(w * 0.18)}" fill="#203230"/>`;
  out += `<path d="M${P(x - w, y)}A${n1(w)} ${n1(w * 0.26)} 0 0 1 ${P(x + w, y)}" fill="none" stroke="${C.ivory}" stroke-width=".6" opacity=".2"/>`;
  return out;
}

function island3() {
  const r = mulberry32(303);
  const base = floatingIsland(r, {
    pre: 'i3',
    cx: 300,
    top: 368,
    half: 236,
    depth: 166,
    cap: ['#83B8AC', '#4F8C84', '#24504C'],
    earth: ['#23343C', '#1D2B34', '#17222B', '#111A22'],
    tuft: '#A9D6CC',
    drip: '#336A62',
  });
  let body = base.back;
  // a willow on the left (drooping strands)
  const wx = 96;
  body += `<path d="${taper([[wx, 368], [wx + 4, 320], [wx - 2, 270], [wx + 6, 226]], 14, 6)}" fill="url(#bark)"/>`;
  let strands = '';
  let wl = '';
  for (let i = 0; i < 26; i += 1) {
    const sx = wx + range(r, -70, 74);
    const sy = 212 + Math.abs(sx - wx) * 0.35 + range(r, -6, 6);
    const len = range(r, 70, 140);
    strands += `M${P(sx, sy)}q${n1(range(r, -6, 6))} ${n1(len / 2)} ${n1(range(r, -10, 4))} ${n1(len)}`;
    for (let k = 0; k < 6; k += 1) wl += leaf(sx + range(r, -3, 3), sy + (len * (k + 0.5)) / 6, Math.PI / 2 + range(r, -0.5, 0.5), range(r, 6, 10), 1.6);
  }
  body += `<path d="${blob([[wx - 80, 236], [wx - 30, 196], [wx + 40, 192], [wx + 84, 230], [wx + 30, 250], [wx - 40, 252]])}" fill="#123634"/>`;
  body += `<path d="${strands}" stroke="#1F4A48" stroke-width="1.2" fill="none"/><path d="${wl}" fill="#2F6A62"/>`;
  body += `<path d="${curve([[wx - 70, 228], [wx - 20, 196], [wx + 50, 196], [wx + 80, 226]])}" stroke="#7FB3A8" stroke-width="1" fill="none" opacity=".5"/>`;
  // the trellis arch at the back
  body += `<path d="M236 366V262a64 64 0 0 1 128 0V366" stroke="#3B2A1E" stroke-width="5" fill="none"/><path d="M248 366V262a52 52 0 0 1 104 0V366" stroke="#3B2A1E" stroke-width="2" fill="none"/>`;
  let lattice = '';
  for (let y = 270; y < 366; y += 16) lattice += `M236 ${y}h12M352 ${y}h12`;
  body += `<path d="${lattice}" stroke="#3B2A1E" stroke-width="1.4"/>`;
  let tv = '';
  for (let i = 0; i < 40; i += 1) {
    const a = Math.PI + range(r, 0, Math.PI);
    const rr = range(r, 52, 66);
    const x = 300 + Math.cos(a) * rr;
    const y = 262 + Math.sin(a) * rr;
    tv += leaf(x, y, a + range(r, -1, 1), range(r, 6, 10), 2.4);
  }
  for (let i = 0; i < 24; i += 1) {
    const side = i % 2 ? 236 : 364;
    tv += leaf(side + range(r, -6, 6), range(r, 270, 360), range(r, 0, Math.PI * 2), range(r, 5, 9), 2);
  }
  body += `<path d="${tv}" fill="#2F6A62"/>`;
  const trellisBlooms = [];
  for (let i = 0; i < 14; i += 1) {
    const a = Math.PI + range(r, 0.2, Math.PI - 0.2);
    trellisBlooms.push([300 + Math.cos(a) * 60, 262 + Math.sin(a) * 60, range(r, 0.6, 1), r() * 72, i % 3 ? '#8CC9D0' : C.ivory, 0.9]);
  }
  body += blossomRun(trellisBlooms);
  // hedges and a right-hand tree
  body += shrub(r, 520, 366, 46, 30, '#1F4A48', '#8CC9D0');
  body += floweringTree(r, 508, 360, 150, { spread: 64, clusters: 6, bloom: ['#8CC9D0', C.ivory, C.tealWhite], bloomDensity: 0.6 });
  body += shrub(r, 200, 368, 24, 14, '#1A4040', null);
  body += shrub(r, 400, 368, 24, 14, '#1A4040', null);
  // three flower beds (the flowers are React objects)
  body += flowerBed(r, 170, 360, 44) + flowerBed(r, 300, 352, 48) + flowerBed(r, 430, 360, 44);
  // a little water channel
  body += `<path d="M120 376q60 6 120 2t120 0 120 -2" stroke="#8CC9D0" stroke-width="1.4" fill="none" opacity=".35"/>`;
  return { defs: base.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 4: two dwellings

function roundHut(x, baseY) {
  // a round stone hut with a domed thatch roof and a doorway
  let out = `<path d="M${P(x - 38, baseY)}V${n1(baseY - 40)}h76V${n1(baseY)}Z" fill="#2B2C34"/>`;
  let joints = '';
  for (let y = baseY - 34; y < baseY; y += 9) joints += `M${P(x - 38, y)}h76`;
  for (let i = 0; i < 9; i += 1) joints += `M${P(x - 34 + i * 9, baseY - 40 + ((i * 7) % 9))}v6`;
  out += `<path d="${joints}" stroke="${C.ivory}" stroke-width=".5" opacity=".14"/>`;
  out += `<path d="M${P(x - 46, baseY - 38)}Q${P(x, baseY - 110)} ${P(x + 46, baseY - 38)}Z" fill="#6B5A3A"/>`;
  let thatch = '';
  for (let i = 0; i < 12; i += 1) thatch += `M${P(x - 42 + i * 7.6, baseY - 40)}q${n1(2 - i * 0.3)} -18 ${n1(4 - i * 0.6)} -30`;
  out += `<path d="${thatch}" stroke="#4A3E28" stroke-width="1" fill="none"/>`;
  out += `<path d="M${P(x - 46, baseY - 38)}Q${P(x, baseY - 110)} ${P(x + 46, baseY - 38)}" stroke="${C.ivory}" stroke-width=".8" fill="none" opacity=".25"/>`;
  out += `<path d="M${P(x - 11, baseY)}v-22a11 11 0 0 1 22 0v22Z" fill="#14161E"/>`;
  out += `<path d="M${P(x + 20, baseY - 28)}h9v9h-9Z" fill="#14161E"/>`;
  return out;
}

function gabledCottage(x, baseY) {
  let out = `<path d="M${P(x - 36, baseY)}V${n1(baseY - 46)}h72V${n1(baseY)}Z" fill="#3A2C22"/>`;
  out += `<path d="M${P(x - 36, baseY - 46)}h72M${P(x - 36, baseY - 23)}h72M${P(x - 18, baseY - 46)}v46M${P(x + 18, baseY - 46)}v46" stroke="#24180F" stroke-width="2"/>`;
  out += `<path d="M${P(x - 46, baseY - 44)}L${P(x, baseY - 94)}L${P(x + 46, baseY - 44)}Z" fill="#4E3F5A"/>`;
  let tiles = '';
  for (let k = 1; k < 5; k += 1) tiles += `M${P(x - 46 + k * 9.2, baseY - 44 - k * 10)}h${n1(92 - k * 18.4)}`;
  out += `<path d="${tiles}" stroke="#2E2438" stroke-width="1"/>`;
  out += `<path d="M${P(x - 46, baseY - 44)}L${P(x, baseY - 94)}L${P(x + 46, baseY - 44)}" stroke="${C.ivory}" stroke-width=".8" fill="none" opacity=".25"/>`;
  out += `<path d="M${P(x + 16, baseY - 82)}v-14h9v22" fill="#2A2030"/>`;
  out += `<path d="M${P(x - 9, baseY)}v-24h18v24Z" fill="#14161E"/>`;
  out += `<path d="M${P(x - 28, baseY - 38)}h10v10h-10Z" fill="#14161E"/>`;
  return out;
}

function island4() {
  const r = mulberry32(304);
  const palette = {
    cap: ['#B4A577', '#86804F', '#45452C'],
    earth: ['#2E2C34', '#26252D', '#1D1C24', '#15141B'],
    tuft: '#D9CB98',
    drip: '#5E5A36',
  };
  const left = floatingIsland(r, { pre: 'i4a', cx: 160, top: 358, half: 128, depth: 150, ...palette });
  const right = floatingIsland(r, { pre: 'i4b', cx: 455, top: 328, half: 118, depth: 140, ...palette });
  let body = left.back + right.back;
  // terraced field lines
  body += `<path d="M60 352q50-6 100-4M196 350q40-4 80 0M372 322q40-4 80-2M480 320q40-2 70 2" stroke="#D9CB98" stroke-width="1" fill="none" opacity=".35"/>`;
  body += roundHut(160, 352) + gabledCottage(455, 322);
  body += ropeBridge([282, 356], [342, 328], 16);
  body += shrub(r, 84, 354, 26, 18, '#3C4A2E', '#E8CFA0');
  body += shrub(r, 236, 352, 22, 14, '#3C4A2E', null);
  body += shrub(r, 528, 324, 24, 16, '#3C4A2E', '#E8CFA0');
  body += ferns(r, 378, 330, 30, '#2E3A26', '#86804F');
  body += stones(r, 196, 356, 2, 0.9, '#3A3A40');
  // a washing line of small pennants by the cottage (a quiet sign of life)
  body += `<path d="M498 290q18 8 36 0" stroke="#8C6A3A" stroke-width=".8" fill="none"/><path d="M504 293l3 7 3-6M516 296l3 7 3-7M527 293l3 6 3-7" fill="${C.ivoryDim}" opacity=".6"/>`;
  return { defs: left.defs + right.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 5: observatory

function island5() {
  const r = mulberry32(305);
  const base = floatingIsland(r, {
    pre: 'i5',
    cx: 300,
    top: 380,
    half: 228,
    depth: 176,
    cap: ['#AEB8AA', '#7D8D82', '#3E4B48'],
    earth: ['#2C3240', '#252B38', '#1D2230', '#151A25'],
    tuft: '#D7DDD0',
    drip: '#56645E',
  });
  let body = base.back;
  // an armillary on a post (left)
  body += `<path d="M118 378V300" stroke="#3B2A1E" stroke-width="3"/><circle cx="118" cy="282" r="20" fill="none" stroke="${C.brass}" stroke-width="1.6" opacity=".8"/><ellipse cx="118" cy="282" rx="20" ry="7" fill="none" stroke="${C.brass}" stroke-width="1.2" opacity=".7" transform="rotate(-24 118 282)"/><ellipse cx="118" cy="282" rx="7" ry="20" fill="none" stroke="${C.brass}" stroke-width="1" opacity=".6"/><circle cx="118" cy="282" r="3" fill="${C.brass}"/>`;
  // the observatory: drum, dome with a slit, steps
  body += `<path d="M212 380V312h176V380Z" fill="#2A3040"/>`;
  let joints = '';
  for (let y = 322; y < 380; y += 10) joints += `M212 ${y}h176`;
  for (let i = 0; i < 12; i += 1) joints += `M${n1(220 + i * 15 + ((i * 5) % 7))} ${312 + (i % 6) * 10}v10`;
  body += `<path d="${joints}" stroke="${C.ivory}" stroke-width=".5" opacity=".12"/>`;
  body += `<path d="M206 314h188v-8H206Z" fill="#3A4256"/>`;
  body += `<path d="M212 306a88 88 0 0 1 176 0Z" fill="#C9C2B0"/>`;
  body += `<path d="M212 306a88 88 0 0 1 176 0" fill="none" stroke="#8C8576" stroke-width="1"/>`;
  let ribs = '';
  for (const k of [-0.62, -0.3, 0.3, 0.62]) ribs += `M${n1(300 + k * 88)} 306Q${n1(300 + k * 60)} ${n1(232)} 300 218`;
  body += `<path d="${ribs}" stroke="#8C8576" stroke-width="1" fill="none"/>`;
  body += `<path d="M212 306a88 88 0 0 1 72 -86" fill="none" stroke="${C.ivory}" stroke-width="1.4" opacity=".55"/>`;
  // the open slit (the telescope pivots inside, drawn by React)
  body += `<path d="M290 221q10-3 20 0v85h-20Z" fill="#141A26"/>`;
  body += `<path d="M284 380v-34a16 16 0 0 1 32 0v34Z" fill="#141A26"/><path d="M276 380h48v4h-48Z" fill="#3A4256"/>`;
  body += `<path d="M232 330h14v14h-14ZM354 330h14v14h-14Z" fill="#141A26"/>`;
  // a star chart pillar (right) and stones
  body += `<path d="M462 378V318l8-6 8 6v60Z" fill="#2A3040"/><circle cx="470" cy="300" r="10" fill="none" stroke="${C.ivory}" stroke-width=".8" opacity=".4"/><path d="M462 300h16M470 292v16" stroke="${C.ivory}" stroke-width=".6" opacity=".3"/>`;
  body += ferns(r, 168, 382, 34, '#2C3A36', '#7D8D82');
  body += ferns(r, 420, 380, 30, '#2C3A36', '#7D8D82');
  body += stones(r, 510, 378, 3, 1, '#3A4256');
  return { defs: base.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 6: cascade

function island6() {
  const r = mulberry32(306);
  const base = floatingIsland(r, {
    pre: 'i6',
    cx: 300,
    top: 376,
    half: 236,
    depth: 168,
    cap: ['#9E92BE', '#6E6394', '#383052'],
    earth: ['#2A2840', '#232136', '#1C1A2C', '#141322'],
    tuft: '#CFC5EA',
    drip: '#4E4470',
  });
  let body = `<defs>${fallGradient('i6-fall', 230, 520, 0.8)}</defs>`;
  // two thin spires behind (Violet Spires)
  body += `<path d="M470 372L486 176L496 168L506 178L516 372Z" fill="#221F36"/><path d="M486 176L496 168L506 178" stroke="${C.ivory}" stroke-width=".8" fill="none" opacity=".2"/>`;
  body += `<path d="M526 372L538 236L546 228L554 238L562 372Z" fill="#1B192D"/>`;
  body += base.back;
  // the high outcrop where the path starts (G): stacked, rounded crag layers with a moss cap
  const crag = (x0, x1, topY, baseY, seed, light) => {
    const rr = mulberry32(seed);
    const pts = [[x0, baseY]];
    const n = 9;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      const x = lerp(x0 + 6, x1 - 6, t);
      const k = Math.sin(t * Math.PI) ** 0.35;
      pts.push([x + range(rr, -3, 3), lerp(baseY - 30, topY, k) + range(rr, -3, 3)]);
    }
    pts.push([x1, baseY]);
    let o = `<path d="${blob(pts)}" fill="${light}"/>`;
    let st = '';
    for (let y = topY + 16; y < baseY - 6; y += 13) st += `M${n1(x0 + range(rr, 8, 30))} ${n1(y)}q${n1((x1 - x0) * 0.25)} ${n1(range(rr, -3, 3))} ${n1((x1 - x0) * range(rr, 0.3, 0.55))} ${n1(range(rr, -2, 2))}`;
    o += `<path d="${st}" stroke="${C.ivory}" stroke-width=".6" fill="none" opacity=".1"/>`;
    o += `<path d="${curve(pts.slice(2, 7))}" stroke="#CFC5EA" stroke-width="1" fill="none" opacity=".28"/>`;
    return o;
  };
  body += crag(52, 232, 228, 384, 61, '#2E2946');
  body += crag(70, 210, 252, 384, 62, '#262240');
  body += `<path d="M84 250q56-26 114-6" stroke="#6E6394" stroke-width="7" fill="none" stroke-linecap="round" opacity=".9"/>`;
  body += `<path d="${leaf(96, 248, 1.9, 12, 3)}${leaf(120, 240, 1.4, 14, 3)}${leaf(176, 238, 1.7, 12, 3)}" fill="#4E4470"/>`;
  // the middle ledge (upper path: G/B)
  body += crag(240, 350, 300, 384, 63, '#28243F');
  body += `<path d="M250 312q46-18 92-4" stroke="#6E6394" stroke-width="5" fill="none" stroke-linecap="round" opacity=".85"/>`;
  // the waterfall from the outcrop down past the island
  body += waterfall(r, 226, 246, 520, 14, 'i6-fall', 12);
  body += `<path d="M206 380q16 6 40 4t50 4" stroke="${C.ivory}" stroke-width="1" fill="none" opacity=".25"/>`;
  // a small pool on the cap (lower path: D/F#)
  body += `<ellipse cx="300" cy="380" rx="70" ry="9" fill="#2C3E58" opacity=".9"/><path d="M246 378q30-4 60 0M290 384q24-3 50 0" stroke="${C.ivory}" stroke-width=".7" fill="none" opacity=".3"/>`;
  body += ferns(r, 410, 378, 36, '#2A2442', '#6E6394');
  body += shrub(r, 520, 374, 30, 18, '#2A2442', '#C3B4E6');
  body += stones(r, 110, 384, 3, 1, '#3A3654');
  return { defs: base.defs, body };
}

// ------------------------------------------------------------------------------------------------ island 7: phrase orrery

function island7() {
  const r = mulberry32(307);
  const base = floatingIsland(r, {
    pre: 'i7',
    cx: 300,
    top: 376,
    half: 232,
    depth: 166,
    cap: ['#7C9C92', '#4E6E66', '#24383A'],
    earth: ['#26304A', '#1F283F', '#192034', '#121828'],
    tuft: '#AFCBC0',
    drip: '#365650',
  });
  let body = base.back;
  // the armillary on its plinth
  body += `<path d="M262 376v-30h76v30Z" fill="#26304A"/><path d="M254 348h92v-8h-92Z" fill="#33405E"/><path d="M290 340v-24h20v24Z" fill="#33405E"/>`;
  body += `<g fill="none" stroke="${C.brass}"><circle cx="300" cy="276" r="46" stroke-width="2.2"/><circle cx="300" cy="276" r="52" stroke-width=".8" stroke-dasharray="1.5 4" opacity=".8"/><ellipse cx="300" cy="276" rx="46" ry="15" stroke-width="1.6" transform="rotate(-20 300 276)"/><ellipse cx="300" cy="276" rx="15" ry="46" stroke-width="1.2" transform="rotate(12 300 276)"/><path d="M262 300L338 252" stroke-width="1"/></g>`;
  body += `<path d="M258 262a46 46 0 0 1 40 -32" fill="none" stroke="${C.ivory}" stroke-width="1.2" opacity=".5"/><circle cx="300" cy="276" r="6" fill="${C.copper}"/>`;
  let ticks = '';
  for (let a = 0; a < 360; a += 15) {
    const rad = (a * Math.PI) / 180;
    ticks += `M${P(300 + Math.cos(rad) * 46, 276 + Math.sin(rad) * 46)}L${P(300 + Math.cos(rad) * 41, 276 + Math.sin(rad) * 41)}`;
  }
  body += `<path d="${ticks}" stroke="${C.brass}" stroke-width=".8"/>`;
  // two slender brass posts with a wire for hanging the phrase lanterns (React)
  body += `<path d="M110 376V196M490 376V196" stroke="#8C6A3A" stroke-width="3.2"/><path d="M110 196m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M490 196m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0" fill="${C.brass}"/>`;
  const wire = quadPoints([110, 200], [300, 256], [490, 200], 24);
  body += `<path d="${curve(wire)}" stroke="#B9955A" stroke-width="1.1" fill="none"/>`;
  body += `<path d="M110 376V200M490 376V200" stroke="${C.ivory}" stroke-width=".6" opacity=".25"/>`;
  // hooks on the wire
  for (const [hx, hy] of ISLAND_ANCHORS[7].hooks) body += `<path d="M${P(hx, hy)}v5q0 3 3 3" stroke="#B9955A" stroke-width="1" fill="none"/>`;
  body += floweringTree(r, 168, 376, 112, { spread: 50, clusters: 5, bloom: [C.ivory, C.peach, C.lilacGrey], bloomDensity: 0.5 });
  body += floweringTree(r, 440, 376, 100, { spread: 46, clusters: 5, bloom: [C.paleGold, C.ivory, C.peach], bloomDensity: 0.5 });
  body += stones(r, 300, 382, 4, 1.1, '#33405E');
  return { defs: base.defs, body };
}

const ISLANDS = [island1, island2, island3, island4, island5, island6, island7];

// ------------------------------------------------------------------------------------------------ atlas panorama

const MIST = `<linearGradient id="pmist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.ivory}" stop-opacity="0"/><stop offset=".5" stop-color="${C.ivory}" stop-opacity=".9"/><stop offset="1" stop-color="${C.ivory}" stop-opacity="0"/></linearGradient>`;

function atlasPanorama() {
  const r = mulberry32(401);
  let body = `<defs>${MIST}${fallGradient('pfall', 420, 700, 0.5)}</defs>`;

  // cartographic linework: a faint graticule, a compass rose and rhumb lines (the atlas is a map as well as a land)
  let grid = '';
  for (let x = 100; x < BW; x += 200) grid += `M${x} 60V940`;
  for (let y = 100; y < BH; y += 200) grid += `M40 ${y}H1560`;
  body += `<path d="${grid}" stroke="${C.amber}" stroke-width=".6" opacity=".05" stroke-dasharray="2 8"/>`;
  const cx = 1460;
  const cy = 150;
  let rose = `<circle cx="${cx}" cy="${cy}" r="58"/><circle cx="${cx}" cy="${cy}" r="64" stroke-dasharray="1 4"/>`;
  let rays = '';
  for (let a = 0; a < 360; a += 45) {
    const rad = (a * Math.PI) / 180;
    const long = a % 90 === 0 ? 74 : 44;
    rays += `M${P(cx, cy)}L${P(cx + Math.cos(rad) * long, cy + Math.sin(rad) * long)}`;
  }
  rose += `<path d="${rays}"/>`;
  rose += `<path d="M${P(cx, cy - 74)}l7 66-7 8-7-8Z" fill="${C.amber}" fill-opacity=".25"/>`;
  let rhumbs = '';
  for (let a = 0; a < 360; a += 22.5) {
    const rad = (a * Math.PI) / 180;
    rhumbs += `M${P(cx, cy)}L${P(cx + Math.cos(rad) * 900, cy + Math.sin(rad) * 900)}`;
  }
  body += `<g fill="none" stroke="${C.amber}" stroke-width=".8" opacity=".12">${rose}</g><path d="${rhumbs}" stroke="${C.ivory}" stroke-width=".5" opacity=".035"/>`;

  // the horizon walks through the six regions, left to right: peaks, arches, mesas, terraces, domes, spires
  const far = ridge({
    x0: -20,
    x1: BW + 20,
    y: 560,
    amp: 40,
    rand: r,
    base: 6,
    peaks: [
      { x: 90, w: 90, h: 120 },
      { x: 190, w: 70, h: 80 },
      { x: 1360, w: 22, h: 160, sharp: 1 },
      { x: 1400, w: 18, h: 210, sharp: 1 },
      { x: 1450, w: 24, h: 130, sharp: 1 },
      { x: 1520, w: 20, h: 180, sharp: 1 },
    ],
  });
  body += `<path d="${far.fill}" fill="#B9CAD6" opacity=".08"/><path d="${far.edge}" fill="none" stroke="${C.ivory}" stroke-width="1" opacity=".08"/>`;
  // region ornaments on the far band
  let orn = '';
  for (let i = 0; i < 6; i += 1) orn += archShape(300 + i * 46, 520, 38, 46, 6); // aqueduct (Rose Dusk)
  orn += `M296 520h276v-6H296Z`;
  // mesas (Tidewater)
  orn += poly([[560, 560], [580, 500], [660, 496], [680, 560]]) + poly([[690, 560], [706, 520], [760, 518], [776, 560]]);
  // terraces (Lantern Terraces)
  orn += poly([[800, 560], [800, 530], [850, 530], [850, 512], [900, 512], [900, 494], [950, 494], [950, 512], [1000, 512], [1000, 560]]);
  // domes (Ivory Observatory)
  orn += `M1060 560V520a40 40 0 0 1 80 0V560ZM1160 560V534a26 26 0 0 1 52 0V560Z`;
  body += `<path d="${orn}" fill="${C.night}" fill-rule="evenodd" opacity=".45"/>`;
  const lights = [[826, 526, 1.6], [876, 508, 1.6], [926, 490, 1.6], [976, 508, 1.6], [1100, 506, 1.4]];
  body += `<path d="${starPath(lights)}" fill="${C.ivory}" opacity=".45"/>`;
  body += `<rect x="0" y="520" width="${BW}" height="120" fill="url(#pmist)" opacity=".06"/>`;

  const mid = ridge({ x0: -20, x1: BW + 20, y: 640, amp: 30, rand: r, base: 5, smooth: true });
  body += `<path d="${mid.fill}" fill="${C.nightDeep}" opacity=".4" transform="translate(0 4)"/><path d="${mid.fill}" fill="${C.night}" opacity=".45"/><path d="${mid.edge}" fill="none" stroke="${C.ivory}" stroke-width="1" opacity=".06"/>`;

  // distant waterfalls falling from the horizon into the cloud sea
  // waterfalls spilling from the mesas and the domes' terrace into the cloud sea
  body += waterfall(r, 668, 500, 700, 8, 'pfall', 7) + waterfall(r, 1126, 522, 700, 6, 'pfall', 6);

  // the sea of clouds: layered cut-paper bands, lighter at the back
  body += cloudBand(r, -60, BW + 60, 690, 22, '#33466A', 0.5, 0.16);
  body += cloudBand(r, -60, BW + 60, 742, 28, '#25375A', 0.72, 0.14);
  body += cloudBand(r, -60, BW + 60, 808, 34, '#1A2A47', 0.88, 0.12);
  body += cloudBand(r, -60, BW + 60, 884, 40, '#122036', 0.96, 0.1);

  // a few tiny distant islets in the sky
  body += distantIslet(130, 300, 0.6) + distantIslet(980, 250, 0.45) + distantIslet(1560, 420, 0.5) + distantIslet(560, 220, 0.35);
  // stray sparkles (no amber: amber is for sound)
  let sp = '';
  for (let i = 0; i < 10; i += 1) sp += sparkle(range(r, 40, BW - 40), range(r, 60, 460), range(r, 3, 6));
  body += `<path d="${sp}" fill="${C.ivory}" opacity=".35"/>`;
  return body;
}

// ------------------------------------------------------------------------------------------------ discovery frames

function frameMossyPillars(r) {
  // discovery 1: great mossy stone pillars at both edges, hanging vines, ferns in the corners, fireflies
  let body = '';
  const pillar = (x, w, top) => {
    let out = `<path d="M${P(x, BH)}V${top + 30}l${n1(w * 0.1)} -30h${n1(w * 0.8)}l${n1(w * 0.1)} 30V${BH}Z" fill="${C.nightDeep}" opacity=".92"/>`;
    let joints = '';
    for (let y = top + 50; y < BH; y += 46) joints += `M${P(x, y)}h${n1(w)}`;
    for (let y = top + 50, k = 0; y < BH; y += 46, k += 1) joints += `M${P(x + (k % 2 ? w * 0.35 : w * 0.65), y)}v46`;
    out += `<path d="${joints}" stroke="${C.ivory}" stroke-width=".8" opacity=".07"/>`;
    out += `<path d="M${P(x + w * 0.1, top)}h${n1(w * 0.8)}" stroke="${C.moss}" stroke-width="10" stroke-linecap="round" opacity=".55"/>`;
    return out;
  };
  body += pillar(-40, 220, 140) + pillar(1420, 220, 170);
  // a lintel fragment across the top-left
  body += `<path d="M-40 120h420l20 30H-40Z" fill="${C.nightDeep}" opacity=".9"/><path d="M-40 120h420" stroke="${C.moss}" stroke-width="8" opacity=".5"/>`;
  let vines = '';
  let vl = '';
  for (let i = 0; i < 22; i += 1) {
    const x = i < 14 ? range(r, 0, 380) : range(r, 1440, 1600);
    const y0 = i < 14 ? 150 : 200;
    const len = range(r, 80, 360);
    vines += `M${P(x, y0)}q${n1(range(r, -14, 14))} ${n1(len / 2)} ${n1(range(r, -8, 8))} ${n1(len)}`;
    for (let k = 0; k < 6; k += 1) vl += leaf(x + range(r, -5, 5), y0 + (len * (k + 1)) / 7, Math.PI / 2 + range(r, -1.2, 1.2), range(r, 7, 12), 3);
  }
  body += `<path d="${vines}" stroke="#1F3F34" stroke-width="1.6" fill="none"/><path d="${vl}" fill="#2F5A48" opacity=".9"/>`;
  body += ferns(r, 120, BH + 10, 260, '#0E2526', C.moss) + ferns(r, 1500, BH + 10, 240, '#0E2526', C.moss);
  const motes = [];
  for (let i = 0; i < 40; i += 1) motes.push([range(r, 60, 1540), range(r, 300, 900), range(r, 0.8, 1.8)]);
  body += `<path d="${starPath(motes)}" fill="#E8F0C8" opacity=".35"/>`;
  return body;
}

function frameRavine(r) {
  // discovery 2: rose-dusk ravine cliffs at the edges with blossoming trees, drifting petals
  let body = '';
  const cliff = (pts) => `<path d="${poly(pts)}" fill="${C.nightDeep}" opacity=".9"/>`;
  body += cliff([[-20, BH], [-20, 360], [120, 340], [210, 380], [260, 470], [300, 620], [330, 800], [360, BH]]);
  body += cliff([[BW + 20, BH], [BW + 20, 330], [1480, 320], [1390, 370], [1340, 480], [1310, 640], [1270, 820], [1240, BH]]);
  body += `<path d="M120 340L210 380L260 470" stroke="${C.peach}" stroke-width="1.2" fill="none" opacity=".25"/><path d="M1480 320L1390 370L1340 480" stroke="${C.peach}" stroke-width="1.2" fill="none" opacity=".25"/>`;
  let strata = '';
  for (let i = 0; i < 18; i += 1) {
    const left = i % 2 === 0;
    const y = range(r, 420, 960);
    const x = left ? range(r, 0, 220) : range(r, 1340, 1580);
    strata += `M${P(x, y)}l${n1(range(r, 30, 80))} ${n1(range(r, -3, 3))}`;
  }
  body += `<path d="${strata}" stroke="${C.ivory}" stroke-width=".8" opacity=".07"/>`;
  body += floweringTree(r, 110, 346, 300, { spread: 170, clusters: 6, bloomDensity: 0.35, leafDensity: 1.6, mass: '#1A1422', leaves: ['#251C30', '#2E2238', '#3A2A44', '#4A3452'], rim: C.apricot });
  body += floweringTree(r, 1490, 326, 280, { spread: 160, clusters: 6, bloomDensity: 0.35, leafDensity: 1.6, mass: '#1A1422', leaves: ['#251C30', '#2E2238', '#3A2A44', '#4A3452'], rim: C.apricot });
  body += blossomRun(Array.from({ length: 40 }, (_, i) => [range(r, 200, 1400), range(r, 140, 940), range(r, 0.5, 1.1), r() * 90, i % 3 ? C.peach : C.apricot, range(r, 0.25, 0.6)]));
  return body;
}

function frameGarden(r) {
  // discovery 3: trellis arches and tall bell-flowers at the edges, hedges along the bottom, a water channel
  let body = '';
  const trellis = (x, top) => {
    let out = `<path d="M${P(x, BH)}V${top + 80}a80 80 0 0 1 160 0V${BH}" stroke="#1C140E" stroke-width="10" fill="none"/>`;
    let lat = '';
    for (let y = top + 90; y < BH; y += 26) lat += `M${P(x - 5, y)}h10M${P(x + 155, y)}h10`;
    out += `<path d="${lat}" stroke="#1C140E" stroke-width="3"/>`;
    let lv = '';
    for (let i = 0; i < 70; i += 1) {
      const a = Math.PI + range(r, 0, Math.PI);
      const rr = range(r, 70, 92);
      lv += leaf(x + 80 + Math.cos(a) * rr, top + 80 + Math.sin(a) * rr, a + range(r, -1, 1), range(r, 10, 16), 4);
    }
    for (let i = 0; i < 40; i += 1) lv += leaf(x + (i % 2 ? 0 : 160) + range(r, -8, 8), range(r, top + 90, BH), range(r, 0, 6.3), range(r, 8, 14), 3.4);
    out += `<path d="${lv}" fill="#163A38"/>`;
    const blooms = [];
    for (let i = 0; i < 18; i += 1) {
      const a = Math.PI + range(r, 0.2, Math.PI - 0.2);
      blooms.push([x + 80 + Math.cos(a) * 84, top + 80 + Math.sin(a) * 84, range(r, 1, 1.6), r() * 72, i % 3 ? '#8CC9D0' : C.ivory, 0.75]);
    }
    out += blossomRun(blooms);
    return out;
  };
  body += trellis(-60, 180) + trellis(1500, 210);
  // tall bell-flower stems
  let stems = '';
  let bells = '';
  for (let i = 0; i < 12; i += 1) {
    const left = i < 6;
    const bx = left ? range(r, 60, 300) : range(r, 1300, 1540);
    const h = range(r, 260, 520);
    const tip = [bx + (left ? 1 : -1) * range(r, 20, 60), BH - h];
    stems += `M${P(bx, BH)}Q${P(bx, BH - h * 0.6)} ${P(...tip)}`;
    for (let k = 0; k < 6; k += 1) {
      const t = 0.3 + k * 0.12;
      const px = lerp(bx, tip[0], t * t);
      const py = lerp(BH, tip[1], t);
      bells += `M${P(px - 6, py)}q6 -10 12 0q-1 8 -6 9q-5 -1 -6 -9Z`;
    }
  }
  body += `<path d="${stems}" stroke="#123230" stroke-width="2" fill="none"/><path d="${bells}" fill="#8CC9D0" opacity=".55"/>`;
  body += shrub(r, 240, BH + 20, 240, 90, '#0D2424', null) + shrub(r, 1360, BH + 20, 240, 90, '#0D2424', null);
  return body;
}

function frameCloudSea(r) {
  // discovery 4: a sea of clouds below, distant inhabited islets with small lit windows
  let body = '';
  const hut = (x, y, s) =>
    `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(s * 100) / 100})"><path d="M-50 0Q0 -12 50 0L24 26Q0 46 -20 24Z" fill="${C.nightDeep}"/><path d="M-50 0Q0 -12 50 0" stroke="#86804F" stroke-width="3" fill="none" opacity=".6"/><path d="M-14 -4v-22h28v22Z" fill="${C.nightDeep}"/><path d="M-18 -24L0 -40L18 -24Z" fill="${C.nightDeep}"/><path d="M-4 -18h8v8h-8Z" fill="#E8CFA0" opacity=".55"/></g>`;
  body += hut(180, 360, 1.1) + hut(1420, 300, 0.9) + hut(1260, 470, 0.6) + hut(360, 520, 0.5);
  body += distantIslet(80, 600, 0.9, C.nightDeep, '#86804F') + distantIslet(1540, 640, 1, C.nightDeep, '#86804F');
  body += cloudBand(r, -60, BW + 60, 700, 26, '#3A4660', 0.55, 0.16);
  body += cloudBand(r, -60, BW + 60, 772, 32, '#2A364E', 0.75, 0.14);
  body += cloudBand(r, -60, BW + 60, 850, 38, '#1C2740', 0.9, 0.12);
  body += cloudBand(r, -60, BW + 60, 930, 40, '#121B2E', 1, 0.1);
  // a pair of birds (tiny, quiet)
  body += `<path d="M1180 220q6-5 12 0q6-5 12 0M1214 240q4-4 9 0q4-4 9 0" stroke="${C.ivoryDim}" stroke-width="1.2" fill="none" opacity=".5"/>`;
  return body;
}

function frameObservatory(r) {
  // discovery 5: sweeping brass arcs of a great armillary across the sky, star-chart lines, a balustrade
  let body = '';
  body += `<g fill="none" stroke="${C.brass}"><circle cx="800" cy="1180" r="900" stroke-width="2.2" opacity=".22"/><circle cx="800" cy="1180" r="930" stroke-width=".8" stroke-dasharray="2 8" opacity=".25"/><ellipse cx="800" cy="520" rx="980" ry="260" stroke-width="1.4" opacity=".12" transform="rotate(-8 800 520)"/></g>`;
  let ticks = '';
  for (let a = 196; a <= 344; a += 3) {
    const rad = (a * Math.PI) / 180;
    const long = a % 15 === 0;
    ticks += `M${P(800 + Math.cos(rad) * 900, 1180 + Math.sin(rad) * 900)}L${P(800 + Math.cos(rad) * (long ? 870 : 884), 1180 + Math.sin(rad) * (long ? 870 : 884))}`;
  }
  body += `<path d="${ticks}" stroke="${C.brass}" stroke-width="1" opacity=".22"/>`;
  // star-chart figures
  const figs = [
    [[120, 160], [190, 220], [260, 190], [330, 250]],
    [[1280, 140], [1340, 190], [1420, 170], [1480, 230]],
  ];
  let fl = '';
  const dots = [];
  for (const f of figs) {
    fl += `M${f.map((p) => P(...p)).join('L')}`;
    for (const [x, y] of f) dots.push([x, y, 2]);
  }
  body += `<path d="${fl}" stroke="${C.ivory}" stroke-width=".8" fill="none" opacity=".25"/><path d="${starPath(dots)}" fill="${C.ivory}" opacity=".7"/>`;
  // balustrade along the bottom
  let bal = `<path d="M0 860h1600v20H0ZM0 960h1600v40H0Z" fill="${C.nightDeep}"/>`;
  let posts = '';
  for (let x = 20; x < BW; x += 46) posts += `M${x} 880c-10 20 -10 40 0 80h18c10-40 10-60 0-80Z`;
  bal += `<path d="${posts}" fill="${C.nightDeep}"/><path d="M0 860h1600" stroke="${C.ivory}" stroke-width="1" opacity=".12"/>`;
  body += bal;
  return body;
}

function frameCascade(r) {
  // discovery 6: waterfalls at both edges falling between spires, mist bands and cascading ledges in the foreground
  let body = `<defs>${fallGradient('dfall', 120, 900, 0.6)}</defs>`;
  const crag = (pts) => `<path d="${poly(pts)}" fill="${C.nightDeep}" opacity=".9"/>`;
  body += crag([[-20, BH], [-20, 100], [60, 80], [110, 120], [140, 300], [180, 360], [200, 560], [250, 620], [270, BH]]);
  body += crag([[BW + 20, BH], [BW + 20, 140], [1540, 120], [1490, 180], [1460, 340], [1410, 420], [1390, 600], [1340, 680], [1320, BH]]);
  body += waterfall(r, 150, 120, 900, 26, 'dfall', 16) + waterfall(r, 1470, 160, 900, 22, 'dfall', 14);
  body += `<path d="M110 120L140 300L180 360M1490 180L1460 340L1410 420" stroke="#C3B4E6" stroke-width="1.2" fill="none" opacity=".2"/>`;
  // foreground ledges stepping down left → right (echoing the bass path)
  body += `<path d="M260 ${BH}V900h260v40h260v30h260v30Z" fill="#100E1C"/><path d="M260 900h260M520 940h260M780 970h260" stroke="#C3B4E6" stroke-width="1" opacity=".18"/>`;
  body += `<rect x="0" y="780" width="${BW}" height="90" fill="url(#pmist2)" opacity=".1"/>`;
  return `<defs><linearGradient id="pmist2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.ivory}" stop-opacity="0"/><stop offset=".5" stop-color="${C.ivory}" stop-opacity=".9"/><stop offset="1" stop-color="${C.ivory}" stop-opacity="0"/></linearGradient></defs>${body}`;
}

function frameOrrery(r) {
  // discovery 7: the great rings of a brass orrery behind everything, strings of small lanterns at the top, a stone
  // balcony at the bottom
  let body = '';
  body += `<g fill="none" stroke="${C.brass}"><ellipse cx="800" cy="470" rx="760" ry="250" stroke-width="2" opacity=".2" transform="rotate(-6 800 470)"/><ellipse cx="800" cy="470" rx="620" ry="420" stroke-width="1.2" opacity=".14" transform="rotate(18 800 470)"/><circle cx="800" cy="470" r="520" stroke-width=".8" stroke-dasharray="2 9" opacity=".2"/></g>`;
  // small planets riding the rings
  body += `<circle cx="132" cy="560" r="10" fill="${C.copper}" opacity=".5"/><circle cx="1420" cy="250" r="7" fill="${C.ivoryDim}" opacity=".5"/><circle cx="1140" cy="860" r="12" fill="${C.teal}" opacity=".6"/>`;
  // lantern strings (unlit; React lights them for the phrase)
  const str = (a, b, sag, count) => {
    const pts = quadPoints(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag], b, count + 1);
    let out = `<path d="${curve(pts)}" stroke="#8C6A3A" stroke-width="1.2" fill="none" opacity=".7"/>`;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const [x, y] = pts[i];
      out += `<path d="M${P(x, y)}v8" stroke="#2A1E16" stroke-width="1"/><path d="M${P(x - 5, y + 8)}q-2 7 0 13h10q2 -6 0 -13Z" fill="#5A4026"/><path d="M${P(x - 4, y + 21)}h8l-1.5 2.5h-5Z" fill="#2A1E16"/>`;
    }
    return out;
  };
  body += str([-20, 60], [520, 90], 70, 6) + str([1080, 80], [1620, 50], 80, 6);
  // balcony
  let bal = `<path d="M0 890h1600v18H0ZM0 970h1600v30H0Z" fill="${C.nightDeep}"/>`;
  let posts = '';
  for (let x = 14; x < BW; x += 40) posts += `M${x} 908h14v62h-14Z`;
  bal += `<path d="${posts}" fill="${C.nightDeep}"/><path d="M0 890h1600" stroke="${C.brass}" stroke-width="1" opacity=".25"/>`;
  return body + bal;
}

const FRAMES = [frameMossyPillars, frameRavine, frameGarden, frameCloudSea, frameObservatory, frameCascade, frameOrrery];

// ------------------------------------------------------------------------------------------------ write

function write(rel, content) {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  return content.length;
}

const sizes = {};
const out = (rel, content, opt = {}) => {
  // runtime copies are size-optimized (svg-optimize.mjs); the editable masters in art/ keep readable path data
  sizes[rel] = write(rel, rel.startsWith('public/') ? optimizeSvg(content, opt) : content);
};

const islands = ISLANDS.map((fn) => fn());
islands.forEach((isl, i) => {
  out(`public/art/atlas-island-${i + 1}.svg`, svg(IW, IH, `${defsFor(isl.defs)}${isl.body}`, ' overflow="visible"'));
});
out('public/art/atlas-panorama.svg', svg(BW, BH, atlasPanorama()));
// a runtime frame that draws trees or blossoms needs the shared bark gradient and blossom definition in its own file
// (the masters get them from the location layer)
const frameDefs = (body) => (/#(b5|bark)\b/.test(body) ? defsFor() : '');
FRAMES.forEach((fn, i) => {
  const body = fn(mulberry32(500 + i));
  // the frames are seen at about 1x, so their randomly turned blossoms can share coarser variants
  out(`public/art/discovery-${i + 1}.svg`, svg(BW, BH, `${frameDefs(body)}${body}`), { rotStep: 18, scaleStep: 1.08 });
});

// editable masters
const TITLES = ['First sound', 'One finger changes everything', 'A new color', 'Home and departure', 'Open question', 'Bass motion', 'Make a phrase'];
out(
  'art/atlas-islands.svg',
  svg(
    IW * 4,
    IH * 2,
    `${defsFor(islands.map((i) => i.defs).join(''))}${islands
      .map((isl, i) => layer(`island-${i + 1}`, `Island ${i + 1}: ${TITLES[i]}`, isl.body, ` transform="translate(${(i % 4) * IW} ${Math.floor(i / 4) * IH})"`))
      .join('')}`,
    NS,
  ),
);
// atlas master: panorama with islands at their desktop positions (src/ui/world/atlas/atlasModel.ts ISLANDS.wide)
const WIDE = [
  [170, 600],
  [400, 380],
  [620, 620],
  [830, 360],
  [1050, 600],
  [1260, 350],
  [1450, 590],
];
const ISLAND_SCALE = 0.42;
out(
  'art/atlas-scene.svg',
  svg(
    BW,
    BH,
    [
      `<defs><linearGradient id="atlas-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08121F"/><stop offset=".55" stop-color="#16263F"/><stop offset="1" stop-color="#2A3550"/></linearGradient></defs>`,
      layer('sky-gradient', 'Sky gradient (CSS at runtime)', `<rect width="${BW}" height="${BH}" fill="url(#atlas-sky)"/>`),
      layer('panorama', 'Panorama: horizon through the regions, cloud sea, cartography', atlasPanorama()),
      layer(
        'islands',
        'Seven islands (React places them; trail and markers are React-rendered)',
        `${defsFor(islands.map((i) => i.defs).join(''))}${islands
          .map(
            (isl, i) =>
              `<g id="atlas-island-${i + 1}" transform="translate(${n1(WIDE[i][0] - (IW * ISLAND_SCALE) / 2)} ${n1(WIDE[i][1] - 360 * ISLAND_SCALE)}) scale(${ISLAND_SCALE})">${isl.body}</g>`,
          )
          .join('')}`,
      ),
    ].join(''),
    NS,
  ),
);
FRAMES.forEach((fn, i) => {
  const isl = islands[i];
  out(
    `art/discovery-${i + 1}.svg`,
    svg(
      BW,
      BH,
      [
        layer('frame', `Discovery ${i + 1} frame: ${TITLES[i]} (over R2 sky + far silhouettes)`, fn(mulberry32(500 + i))),
        layer(
          'location',
          'Location island (React adds the interactive objects at ISLAND_ANCHORS)',
          `${defsFor(isl.defs)}<g transform="translate(500 260) scale(1)">${isl.body}</g>`,
        ),
      ].join(''),
      NS,
    ),
  );
});

for (const [k, v] of Object.entries(sizes)) console.log(`${k.padEnd(36)} ${(v / 1024).toFixed(1)} KiB`);
