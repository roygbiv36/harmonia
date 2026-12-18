// Generates the art of Lumen's songbook (docs/game/GAME-DESIGN.md §5, island 7): a small leather-bound book with
// gilt tooling, a stitched spine, lamplit indigo vellum pages, a brass silk ribbon, gilt corner flourishes, a little
// stepping stone for the play-along path and an engraved frontispiece vignette of the archipelago.
//
//   node scripts/art/songbook.mjs .      (from the repo root)
//
// Output (runtime copies in public/art/, editable layered masters in art/):
//   songbook-leather.svg   900×1100  brown leather cover with blind and gilt tooling (stretched behind the pages)
//   songbook-spine.svg     72×1000   the spine: raised bands and stitching (the gutter of a spread, the left edge on phones)
//   songbook-vellum.svg    240×240   indigo vellum grain (tiles behind page text; very low contrast)
//   songbook-corner.svg    96×96     a gilt corner flourish (mirrored into the four corners of a page)
//   songbook-ribbon.svg    44×260    the brass silk ribbon bookmark, notched
//   songbook-stone.svg     72×52     a stepping stone of the play-along path (the chord shape is drawn on top)
//   songbook-vignette.svg  360×200   frontispiece: floating islands joined by a sky-bridge, Lumen's lantern above
//
// Song names, chords, shapes and controls are never baked in: src/ui/game/songbook renders them on top. The palette is
// the game kit's (night, ivory, amber, brass, wood); rose stays reserved for feedback and never appears here.
import { C, INKSCAPE_NS, P, circlePath, curve, layer, mulberry32, n1, range, sparkle, svg, writeAt } from './engraving.mjs';

const root = process.argv[2] ?? process.cwd();

const LEATHER = { deep: '#1E120A', base: '#3B2416', lit: '#5A3822', edge: '#6B4329' };
const VELLUM = { deep: '#0F1B2E', base: '#14233D', lit: '#1B2E4B' };

const gradients = `<defs>
<linearGradient id="sb-gilt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.brassLight}"/><stop offset=".5" stop-color="${C.brass}"/><stop offset="1" stop-color="${C.brassDeep}"/></linearGradient>
<radialGradient id="sb-leather" cx=".42" cy=".36" r=".85"><stop offset="0" stop-color="${LEATHER.lit}"/><stop offset=".55" stop-color="${LEATHER.base}"/><stop offset="1" stop-color="${LEATHER.deep}"/></radialGradient>
<linearGradient id="sb-band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${LEATHER.deep}"/><stop offset=".5" stop-color="${LEATHER.edge}"/><stop offset="1" stop-color="${LEATHER.deep}"/></linearGradient>
<linearGradient id="sb-ribbon" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.brassDeep}"/><stop offset=".45" stop-color="${C.amber}"/><stop offset=".6" stop-color="${C.brassLight}"/><stop offset="1" stop-color="${C.brassDeep}"/></linearGradient>
<radialGradient id="sb-stone" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#4C5975"/><stop offset=".6" stop-color="#34405A"/><stop offset="1" stop-color="#1E2536"/></radialGradient>
</defs>`;

// ------------------------------------------------------------------------------------------------ leather cover

function leather() {
  const W = 900;
  const H = 1100;
  const rand = mulberry32(7301);
  // pebbled grain: many tiny, faint lighter and darker flecks
  let lightD = '';
  let darkD = '';
  for (let i = 0; i < 600; i += 1) {
    const x = range(rand, 0, W);
    const y = range(rand, 0, H);
    const r = range(rand, 0.6, 2.2);
    if (rand() > 0.5) lightD += circlePath(x, y, r);
    else darkD += circlePath(x, y, r);
  }
  // scuffs: soft long strokes
  const scuffs = Array.from({ length: 18 }, () => {
    const x = range(rand, 60, W - 60);
    const y = range(rand, 60, H - 60);
    const l = range(rand, 30, 120);
    const a = range(rand, -0.5, 0.5);
    return `M${P(x, y)}q${n1(l / 2)} ${n1(a * 20)} ${n1(l)} ${n1(a * 8)}`;
  }).join('');
  // tooled frames: a blind (debossed) outer frame and a gilt inner frame with corner fleurons
  const blind = `<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="18" fill="none" stroke="${LEATHER.deep}" stroke-width="5" opacity=".8"/><rect x="36" y="36" width="${W - 72}" height="${H - 72}" rx="17" fill="none" stroke="${LEATHER.edge}" stroke-width="1.2" opacity=".55"/>`;
  const gilt = `<rect x="64" y="64" width="${W - 128}" height="${H - 128}" rx="10" fill="none" stroke="url(#sb-gilt)" stroke-width="2.2"/><rect x="74" y="74" width="${W - 148}" height="${H - 148}" rx="7" fill="none" stroke="url(#sb-gilt)" stroke-width=".9" stroke-dasharray="2 5"/>`;
  const fleuron = (x, y, rot) =>
    `<g transform="translate(${x} ${y}) rotate(${rot})" fill="url(#sb-gilt)"><path d="M0 0C14 -2 26 6 30 18C20 12 10 12 4 18C6 10 4 4 0 0Z"/><path d="M0 0C-2 14 6 26 18 30C12 20 12 10 18 4C10 6 4 4 0 0Z"/><path d="${sparkle(0, 0, 9)}"/></g>`;
  const corners = [fleuron(64, 64, 0), fleuron(W - 64, 64, 90), fleuron(W - 64, H - 64, 180), fleuron(64, H - 64, 270)].join('');
  // centre lozenge: a lantern flame inside a gilt lozenge (Lumen's mark)
  const cx = W / 2;
  const cy = H / 2;
  const lozenge = `<g fill="none" stroke="url(#sb-gilt)" stroke-width="2"><path d="M${cx} ${cy - 120}L${cx + 82} ${cy}L${cx} ${cy + 120}L${cx - 82} ${cy}Z"/><path d="M${cx} ${cy - 104}L${cx + 70} ${cy}L${cx} ${cy + 104}L${cx - 70} ${cy}Z" stroke-width=".9"/></g><path d="M${cx} ${cy - 46}C${cx + 22} ${cy - 12} ${cx + 20} ${cy + 22} ${cx} ${cy + 34}C${cx - 20} ${cy + 22} ${cx - 22} ${cy - 12} ${cx} ${cy - 46}Z" fill="url(#sb-gilt)"/><path d="M${cx} ${cy - 16}C${cx + 9} ${cy} ${cx + 8} ${cy + 16} ${cx} ${cy + 22}C${cx - 8} ${cy + 16} ${cx - 9} ${cy} ${cx} ${cy - 16}Z" fill="${LEATHER.base}"/>`;
  const body = [
    gradients,
    `<rect width="${W}" height="${H}" rx="26" fill="url(#sb-leather)"/>`,
    `<path d="${darkD}" fill="${LEATHER.deep}" opacity=".35"/>`,
    `<path d="${lightD}" fill="${LEATHER.edge}" opacity=".22"/>`,
    `<path d="${scuffs}" fill="none" stroke="${LEATHER.edge}" stroke-width="3" stroke-linecap="round" opacity=".18"/>`,
    blind,
    gilt,
    corners,
    lozenge,
    // worn edges: a darker rim
    `<rect x="3" y="3" width="${W - 6}" height="${H - 6}" rx="24" fill="none" stroke="${LEATHER.deep}" stroke-width="6" opacity=".7"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ spine

function spine() {
  const W = 72;
  const H = 1000;
  const bands = [120, 330, 540, 750, 900]
    .map((y) => `<rect x="0" y="${y}" width="${W}" height="16" rx="6" fill="url(#sb-band)"/><path d="M4 ${y + 3}H${W - 4}" stroke="${C.brass}" stroke-width="1" opacity=".55"/><path d="M4 ${y + 13}H${W - 4}" stroke="${C.brass}" stroke-width="1" opacity=".55"/>`)
    .join('');
  let stitches = '';
  for (let y = 20; y < H - 20; y += 22) stitches += `M${W / 2} ${y}v11`;
  const body = [
    gradients,
    `<rect width="${W}" height="${H}" fill="url(#sb-band)"/>`,
    `<path d="M10 0V${H}M${W - 10} 0V${H}" stroke="${LEATHER.deep}" stroke-width="2" opacity=".8"/>`,
    `<path d="${stitches}" stroke="${C.ivoryDim}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`,
    bands,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ vellum grain

function vellum() {
  const W = 240;
  const H = 240;
  const rand = mulberry32(9127);
  // fibres: short, faint, mostly horizontal strokes, wrapped so the tile repeats seamlessly
  let fibres = '';
  for (let i = 0; i < 120; i += 1) {
    const x = range(rand, 0, W);
    const y = range(rand, 0, H);
    const l = range(rand, 6, 26);
    const dy = range(rand, -2, 2);
    for (const [ox, oy] of [[0, 0], [-W, 0], [0, -H], [-W, -H]]) {
      if (x + ox + l < 0 && ox !== 0) continue;
      fibres += `M${P(x + ox, y + oy)}l${n1(l)} ${n1(dy)}`;
    }
  }
  let specks = '';
  for (let i = 0; i < 70; i += 1) specks += circlePath(range(rand, 2, W - 2), range(rand, 2, H - 2), range(rand, 0.4, 1.1));
  const body = [
    `<path d="${fibres}" fill="none" stroke="${C.ivory}" stroke-width=".6" stroke-linecap="round" opacity=".05"/>`,
    `<path d="${specks}" fill="${C.amber}" opacity=".07"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ corner flourish

function corner() {
  const W = 96;
  const H = 96;
  const scroll = curve([
    [8, 88],
    [8, 40],
    [26, 16],
    [56, 10],
    [88, 8],
  ]);
  const inner = curve([
    [18, 80],
    [20, 46],
    [36, 28],
    [80, 18],
  ]);
  const curl = `M22 40c10 -2 16 6 12 12c-4 6 -12 2 -10 -4`;
  const curl2 = `M40 22c-2 10 6 16 12 12c6 -4 2 -12 -4 -10`;
  const body = [
    gradients,
    `<path d="${scroll}" fill="none" stroke="url(#sb-gilt)" stroke-width="2" stroke-linecap="round"/>`,
    `<path d="${inner}" fill="none" stroke="url(#sb-gilt)" stroke-width=".9" stroke-linecap="round" opacity=".85"/>`,
    `<path d="${curl}${curl2}" fill="none" stroke="url(#sb-gilt)" stroke-width="1.4" stroke-linecap="round"/>`,
    `<path d="${sparkle(14, 14, 7)}" fill="url(#sb-gilt)"/>`,
    `<circle cx="8" cy="88" r="2.2" fill="${C.brass}"/><circle cx="88" cy="8" r="2.2" fill="${C.brass}"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ ribbon

function ribbon() {
  const W = 44;
  const H = 260;
  const body = [
    gradients,
    `<path d="M6 0H38V${H}L22 ${H - 22}L6 ${H}Z" fill="url(#sb-ribbon)"/>`,
    `<path d="M11 0V${H - 10}M33 0V${H - 10}" stroke="${C.brassDeep}" stroke-width=".8" opacity=".6"/>`,
    `<path d="M6 0H38V8H6Z" fill="${C.brassShadow}" opacity=".55"/>`,
    `<path d="M22 0V${H - 26}" stroke="${C.brassLight}" stroke-width="1" opacity=".35"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ stepping stone

function stone() {
  const W = 72;
  const H = 52;
  const body = [
    gradients,
    `<ellipse cx="36" cy="40" rx="32" ry="9" fill="${C.nightDeep}" opacity=".45"/>`,
    `<path d="M6 30C4 16 18 6 36 6C54 6 68 14 66 28C64 40 52 44 36 44C20 44 8 40 6 30Z" fill="url(#sb-stone)"/>`,
    `<path d="M10 26C12 15 22 10 36 10C50 10 60 15 62 24" fill="none" stroke="#5E6B88" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`,
    `<path d="M14 36C22 41 50 41 58 35" fill="none" stroke="#1E2536" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`,
    // moss tufts at the edge
    `<path d="M8 32q3 -5 6 0q3 -4 5 1M52 39q3 -4 6 -1q2 -3 5 0" fill="none" stroke="${C.moss}" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ frontispiece vignette

function vignette() {
  const W = 360;
  const H = 200;
  const rand = mulberry32(5153);
  const island = (cx, cy, w, h) => {
    const top = `M${P(cx - w, cy)}Q${P(cx - w * 0.4, cy - h * 0.35)} ${P(cx, cy - h * 0.3)}Q${P(cx + w * 0.5, cy - h * 0.3)} ${P(cx + w, cy)}`;
    const under = `Q${P(cx + w * 0.6, cy + h * 0.5)} ${P(cx + w * 0.1, cy + h)}Q${P(cx - w * 0.2, cy + h * 0.4)} ${P(cx - w, cy)}Z`;
    let hatch = '';
    for (let i = 1; i < 7; i += 1) {
      const t = i / 7;
      const x = cx - w * 0.8 + w * 1.5 * t;
      hatch += `M${P(x, cy + 4)}l${n1(-w * 0.12)} ${n1(h * (0.35 + 0.3 * Math.sin(t * Math.PI)))}`;
    }
    return `<path d="${top}${under}" fill="${C.stoneDeep}" stroke="url(#sb-gilt)" stroke-width="1.4"/><path d="${hatch}" stroke="${C.brass}" stroke-width=".7" opacity=".55"/><path d="${top}" fill="none" stroke="${C.moss}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`;
  };
  let stars = '';
  for (let i = 0; i < 26; i += 1) stars += `<path d="${sparkle(range(rand, 10, W - 10), range(rand, 8, 70), range(rand, 1.5, 3.5))}"/>`;
  const bridge = `M92 108Q180 20 268 100`;
  let planks = '';
  for (let i = 1; i < 12; i += 1) {
    const t = i / 12;
    const x = (1 - t) ** 2 * 92 + 2 * (1 - t) * t * 180 + t * t * 268;
    const y = (1 - t) ** 2 * 108 + 2 * (1 - t) * t * 20 + t * t * 100;
    planks += `M${P(x, y - 3)}v6`;
  }
  // three small stones on the left island, a tiny loom frame on the right one
  const stones = [[62, 102], [80, 99], [44, 104]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="3.4" fill="#34405A" stroke="${C.brass}" stroke-width=".6"/>`).join('');
  const loom = `<g stroke="url(#sb-gilt)" stroke-width="1.6" fill="none"><path d="M282 98V66M310 98V66M278 66H314M280 78H312"/><path d="M286 68V96M290 68V96M294 68V96M298 68V96M302 68V96M306 68V96" stroke-width=".6" opacity=".8"/></g>`;
  // Lumen's lantern hanging above the bridge
  const lantern = `<g transform="translate(180 40)"><circle r="18" fill="${C.amber}" opacity=".18"/><path d="M0 -14V-8" stroke="${C.brass}" stroke-width="1.2"/><path d="M-6 -8H6L4 -5H-4Z" fill="${C.brass}"/><path d="M-6 -5Q-8 3 -6 10H6Q8 3 6 -5Z" fill="${C.amberBright}" stroke="${C.brass}" stroke-width="1"/><path d="M-6 10H6L4 13H-4Z" fill="${C.brass}"/></g>`;
  const body = [
    gradients,
    `<g fill="${C.ivory}" opacity=".7">${stars}</g>`,
    `<path d="${bridge}" fill="none" stroke="${C.amber}" stroke-width="7" opacity=".14"/>`,
    `<path d="${bridge}" fill="none" stroke="url(#sb-gilt)" stroke-width="1.6"/>`,
    `<path d="${planks}" stroke="${C.brassLight}" stroke-width="1.2" opacity=".85"/>`,
    island(68, 106, 52, 70),
    island(292, 100, 50, 66),
    stones,
    loom,
    lantern,
    // wisps of mist under the islands
    `<path d="M10 160q30 -8 60 0t60 0M200 170q30 -8 60 0t60 0" fill="none" stroke="${C.ivoryDim}" stroke-width="1.2" stroke-linecap="round" opacity=".35"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ write

const sizes = {};
const out = (name, art, extra = '', label = name) => {
  sizes[`public/art/${name}`] = writeAt(root, `public/art/${name}`, svg(art.W, art.H, art.body, extra));
  sizes[`art/${name}`] = writeAt(root, `art/${name}`, svg(art.W, art.H, layer(name.replace('.svg', ''), label, art.body), INKSCAPE_NS + extra));
};
out('songbook-leather.svg', leather(), ' preserveAspectRatio="none"', 'Leather cover with gilt tooling');
out('songbook-spine.svg', spine(), ' preserveAspectRatio="none"', 'Spine: raised bands and stitching');
out('songbook-vellum.svg', vellum(), '', 'Indigo vellum grain (tile)');
out('songbook-corner.svg', corner(), '', 'Gilt corner flourish');
out('songbook-ribbon.svg', ribbon(), '', 'Brass silk ribbon');
out('songbook-stone.svg', stone(), '', 'Play-along stepping stone');
out('songbook-vignette.svg', vignette(), '', 'Frontispiece: islands and a sky-bridge');
for (const [k, v] of Object.entries(sizes)) console.log(`${k.padEnd(34)} ${(v / 1024).toFixed(1)} KiB`);
