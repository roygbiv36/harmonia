// Generates the art of the Library (docs/ART-BIBLE.md "Library: illustrated atlas of saved paths"): the observatory's
// map room, with a celestial chart, shelves of rolled charts, a map table and brass plates for each saved path.
//
//   node scripts/art/library-art.mjs .      (from the repo root)
//
// Output (runtime copies in public/art/, editable layered masters in art/):
//   library-chart.svg        1600×1000 celestial chart linework and neatline (over the sky)
//   library-shelf-left.svg   420×1000  stone pillar, shelves of scroll cases and books, hanging lantern
//   library-shelf-right.svg  420×1000  (mirrored, different contents)
//   library-table.svg        1600×300  map-table edge with dividers, a rolled chart and an inkwell (bottom-aligned)
//   library-plate.svg        240×240   the brass plate each saved path's miniature constellation is drawn on
//   library-empty.svg        320×260   the empty-state vignette: an armillary sphere and an unlit lantern
//
// Phrase names, chords, stars and controls are never baked in: src/ui/world/library renders them on top.
import { C, INKSCAPE_NS, P, SIGILS, arcPath, circlePath, curve, layer, mulberry32, n1, polar, range, ringPath, sparkle, svg, ticks, writeAt } from './engraving.mjs';

const root = process.argv[2] ?? process.cwd();

// ------------------------------------------------------------------------------------------------ chart (1600×1000)

function chart() {
  const W = 1600;
  const H = 1000;
  const cx = 800;
  const cy = 560;
  const rand = mulberry32(4111);
  const stars = [];
  for (let i = 0; i < 260; i += 1) stars.push([range(rand, 40, W - 40), range(rand, 40, H - 40), rand() ** 3 * 1.8 + 0.4]);
  const starD = stars.map(([x, y, r]) => circlePath(x, y, r)).join('');
  const bright = Array.from({ length: 16 }, () => [range(rand, 80, W - 80), range(rand, 120, H - 80), range(rand, 3, 6)]);
  const figures = [
    [[220, 260], [300, 220], [370, 248], [420, 200], [500, 214]],
    [[1120, 230], [1190, 270], [1260, 250], [1300, 300], [1250, 350]],
    [[260, 700], [330, 660], [400, 690], [380, 760]],
    [[1180, 640], [1250, 610], [1330, 650], [1400, 620]],
  ];
  const fig = figures.map((pts) => `M${pts.map((p) => P(...p)).join('L')}`).join('');
  const figStars = figures.flat().map(([x, y]) => `<path d="${sparkle(x, y, 4)}"/>`).join('');
  // neatline with a degree scale along the edges (an atlas page)
  let edge = '';
  for (let x = 40; x <= W - 40; x += 20) edge += `M${x} 28v${x % 100 === 0 ? 12 : 6}M${x} ${H - 28}v-${x % 100 === 0 ? 12 : 6}`;
  for (let y = 40; y <= H - 40; y += 20) edge += `M28 ${y}h${y % 100 === 0 ? 12 : 6}M${W - 28} ${y}h-${y % 100 === 0 ? 12 : 6}`;
  // compass rose
  const rose = (x, y, r) => {
    const pts = [0, 90, 180, 270]
      .map((a) => {
        const [tx, ty] = polar(x, y, r, a - 90);
        const [lx, ly] = polar(x, y, r * 0.18, a - 135);
        const [rx2, ry2] = polar(x, y, r * 0.18, a - 45);
        return `M${P(lx, ly)}L${P(tx, ty)}L${P(rx2, ry2)}Z`;
      })
      .join('');
    const small = [45, 135, 225, 315]
      .map((a) => {
        const [tx, ty] = polar(x, y, r * 0.6, a - 90);
        const [lx, ly] = polar(x, y, r * 0.12, a - 135);
        const [rx2, ry2] = polar(x, y, r * 0.12, a - 45);
        return `M${P(lx, ly)}L${P(tx, ty)}L${P(rx2, ry2)}Z`;
      })
      .join('');
    return `<path d="${circlePath(x, y, r * 0.78)}${circlePath(x, y, r * 0.7)}" fill="none" stroke="${C.brass}" stroke-width="1"/><path d="${ticks(x, y, r * 0.7, r * 0.78, 10)}" stroke="${C.brass}" stroke-width=".6"/><path d="${small}" fill="${C.brass}" opacity=".6"/><path d="${pts}" fill="${C.brass}"/>`;
  };
  const body = [
    `<g fill="none" stroke="${C.brass}" stroke-width="1" opacity=".22">`,
    `<path d="${[160, 300, 440, 580, 720].map((r) => circlePath(cx, cy, r)).join('')}"/>`,
    `<path d="${ticks(cx, cy, 90, 760, 15)}" stroke-dasharray="2 6"/>`,
    `<path d="${circlePath(cx + 60, cy - 90, 380)}" stroke-dasharray="10 6 2 6"/>`,
    `<path d="${curve([[60, 760], [420, 560], [820, 470], [1220, 520], [1560, 700]])}" stroke-width="1.6"/>`,
    `</g>`,
    `<path d="${ticks(cx, cy, 712, 728, 2)}" stroke="${C.brass}" stroke-width=".7" opacity=".25"/>`,
    `<path d="${starD}" fill="${C.ivory}" opacity=".5"/>`,
    `<g fill="${C.ivory}" opacity=".75">${bright.map(([x, y, s]) => `<path d="${sparkle(x, y, s)}"/>`).join('')}</g>`,
    `<path d="${fig}" fill="none" stroke="${C.ivoryDim}" stroke-width=".8" stroke-dasharray="2 4" opacity=".5"/>`,
    `<g fill="${C.amberBright}" opacity=".7">${figStars}</g>`,
    `<g opacity=".5">${rose(1440, 860, 80)}</g>`,
    `<rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="${C.brass}" stroke-width="1.4" opacity=".45"/>`,
    `<rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none" stroke="${C.brass}" stroke-width=".7" opacity=".4"/>`,
    `<path d="${edge}" stroke="${C.brass}" stroke-width=".8" opacity=".45"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ shelves (420×1000)

function shelf(seed, mirror) {
  const W = 420;
  const H = 1000;
  const rand = mulberry32(seed);
  const X = (x) => (mirror ? W - x : x);
  const rect = (x, y, w, h) => (mirror ? `M${n1(W - x - w)} ${n1(y)}h${n1(w)}v${n1(h)}h${n1(-w)}Z` : `M${n1(x)} ${n1(y)}h${n1(w)}v${n1(h)}h${n1(-w)}Z`);
  // stone pillar at the outer edge, with an arch springing inward at the top
  const pillar = rect(0, 0, 110, H);
  const archOuter = mirror
    ? `M${W} 0H${n1(W - 420)}V60Q${n1(W - 260)} 70 ${n1(W - 110)} 230V0Z`
    : `M0 0H420V60Q260 70 110 230V0Z`;
  let joints = '';
  for (let y = 40; y < H; y += 70) joints += `M${X(0)} ${y}H${X(110)}`;
  for (let y = 40, k = 0; y < H; y += 70, k += 1) joints += `M${X(k % 2 ? 40 : 70)} ${y}V${y + 70}`;
  // shelves with books and scroll cases
  let books = '';
  let spines = '';
  let scrolls = '';
  const boards = [330, 500, 670, 840];
  for (const by of boards) {
    let x = 118;
    while (x < 330) {
      const kind = rand();
      if (kind < 0.62) {
        const w = range(rand, 12, 22);
        const h = range(rand, 70, 120);
        const lean = rand() < 0.12 ? range(rand, -10, 10) : 0;
        const y = by - h;
        books += mirror
          ? `<path d="${rect(x, y, w, h)}" transform="rotate(${n1(lean)} ${n1(W - x - w / 2)} ${by})"/>`
          : `<path d="${rect(x, y, w, h)}" transform="rotate(${n1(lean)} ${n1(x + w / 2)} ${by})"/>`;
        spines += `M${X(x + 2)} ${n1(y + 14)}H${X(x + w - 2)}M${X(x + 2)} ${n1(y + h - 14)}H${X(x + w - 2)}`;
        x += w + range(rand, 1, 3);
      } else {
        // a stack of rolled charts, seen end-on
        const r = range(rand, 9, 13);
        const n = 2 + Math.floor(rand() * 2);
        for (let k = 0; k < n; k += 1) {
          const cxs = x + r + k * (r * 1.7);
          const cys = by - r;
          scrolls += circlePath(X(cxs), cys, r);
          if (k < n - 1 && rand() < 0.7) scrolls += circlePath(X(cxs + r * 0.85), cys - r * 1.6, r);
        }
        x += n * r * 1.7 + r + 6;
      }
    }
  }
  const boardD = boards.map((by) => rect(110, by, 300, 10)).join('');
  // hanging lantern
  const lx = X(250);
  const lantern = `<path d="M${lx} 230V300" stroke="#2A1E16" stroke-width="2"/><path d="M${n1(lx - 15)} 300h30l-5 -8h-20Z" fill="#2A1E16"/><path d="M${n1(lx - 15)} 302q-6 22 0 44h30q6 -22 0 -44Z" fill="#8C6A3A"/><path d="M${n1(lx - 6)} 304v40M${n1(lx + 6)} 304v40" stroke="#5A4026" stroke-width="1.2"/><path d="M${n1(lx - 13)} 346h26l-4 8h-18Z" fill="#2A1E16"/><circle cx="${lx}" cy="324" r="30" fill="${C.amber}" opacity=".12"/><path d="M${n1(lx - 9)} 306q-4 18 0 36h18q4 -18 0 -36Z" fill="${C.amber}" opacity=".85"/>`;
  const body = [
    `<defs><linearGradient id="stone-${seed}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${mirror ? '#1A2740' : '#0E1729'}"/><stop offset="1" stop-color="${mirror ? '#0E1729' : '#1A2740'}"/></linearGradient><linearGradient id="niche-${seed}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1424" stop-opacity=".0"/><stop offset=".25" stop-color="#0B1424" stop-opacity=".75"/><stop offset="1" stop-color="#070D18" stop-opacity=".92"/></linearGradient></defs>`,
    `<path d="${rect(110, 240, 310, H - 240)}" fill="url(#niche-${seed})"/>`,
    `<path d="${boardD}" fill="#3B2416" stroke="#1C110A" stroke-width="1"/>`,
    `<g fill="#22324F" stroke="#0B1424" stroke-width="1">${books}</g>`,
    `<path d="${spines}" stroke="${C.brass}" stroke-width="1.2" opacity=".55"/>`,
    `<path d="${scrolls}" fill="#C8BCA6" fill-opacity=".22" stroke="#C8BCA6" stroke-opacity=".5" stroke-width="1.2"/>`,
    `<path d="${archOuter}" fill="url(#stone-${seed})"/>`,
    `<path d="${pillar}" fill="url(#stone-${seed})"/>`,
    `<path d="${joints}" stroke="#070D18" stroke-width="1.4" opacity=".7"/>`,
    `<path d="M${X(110)} 0V${H}" stroke="${C.brass}" stroke-width="1" opacity=".35"/>`,
    lantern,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ map table (1600×300)

function table() {
  const W = 1600;
  const H = 300;
  const top = 120;
  const dividers = (x, y) =>
    `<g stroke="${C.brass}" stroke-width="5" stroke-linecap="round"><path d="M${x} ${y}l-70 120M${x} ${y}l60 124"/></g><circle cx="${x}" cy="${y}" r="9" fill="${C.amber}" stroke="${C.brassShadow}" stroke-width="1.5"/><path d="M${x - 40} ${y + 70}q40 -16 76 4" fill="none" stroke="${C.brass}" stroke-width="2.5"/>`;
  const roll = `<path d="M180 ${top - 6}h260a24 24 0 0 1 0 48h-260Z" fill="#C8BCA6" opacity=".85"/><path d="M180 ${top - 6}a24 24 0 0 0 0 48" fill="#A89C86"/><path d="M${n1(180)} ${top + 18}m-12 0a12 12 0 1 0 24 0a12 12 0 1 0 -24 0" fill="#8E826D"/><path d="M220 ${top - 6}v48M400 ${top - 6}v48" stroke="${C.copper}" stroke-width="3" opacity=".8"/>`;
  const ink = `<path d="M1210 ${top + 6}h56l-6 36h-44Z" fill="#141F33" stroke="${C.brass}" stroke-width="1.5"/><path d="M1226 ${top + 6}v-10h24v10" fill="#141F33" stroke="${C.brass}" stroke-width="1.5"/><path d="M1240 ${top - 4}Q1300 ${top - 120} 1352 ${top - 150}" stroke="${C.ivoryDim}" stroke-width="3" fill="none"/><path d="M1352 ${top - 150}q-26 30 -60 52q34 -46 60 -52Z" fill="${C.ivoryDim}"/>`;
  const body = [
    `<defs><linearGradient id="table-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A2E1C"/><stop offset="1" stop-color="#24150C"/></linearGradient><linearGradient id="table-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.nightDeep}" stop-opacity="0"/><stop offset="1" stop-color="${C.nightDeep}" stop-opacity=".9"/></linearGradient></defs>`,
    `<path d="M0 ${top}h${W}v${H - top}H0Z" fill="url(#table-top)"/>`,
    `<path d="M0 ${top}h${W}" stroke="${C.brass}" stroke-width="2" opacity=".7"/>`,
    `<path d="M0 ${top + 22}h${W}" stroke="#1C110A" stroke-width="3"/>`,
    roll,
    dividers(820, top - 40),
    ink,
    `<rect x="0" y="${top}" width="${W}" height="${H - top}" fill="url(#table-fade)"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ plate (240×240)

function plate() {
  const W = 240;
  const cx = 120;
  const cy = 120;
  const sig = [0, 90, 180, 270]
    .map((a, i) => {
      const [x, y] = polar(cx, cy, 106, a - 45);
      return `<path d="${SIGILS[(i * 3) % SIGILS.length]}" transform="translate(${n1(x)} ${n1(y)}) scale(.62)"/>`;
    })
    .join('');
  const body = [
    `<defs><linearGradient id="pl-brass" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="${C.brassLight}"/><stop offset=".45" stop-color="${C.brass}"/><stop offset="1" stop-color="#5C4426"/></linearGradient><radialGradient id="pl-enamel" cx=".45" cy=".38" r=".75"><stop offset="0" stop-color="#22395C"/><stop offset=".6" stop-color="${C.enamel}"/><stop offset="1" stop-color="#091120"/></radialGradient></defs>`,
    `<circle cx="${cx + 2}" cy="${cy + 4}" r="119" fill="${C.nightDeep}" opacity=".6"/>`,
    `<path d="${ringPath(cx, cy, 110, 118)}" fill="url(#pl-brass)" fill-rule="evenodd" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="${ringPath(cx, cy, 98, 110)}" fill="#0E1829" fill-rule="evenodd"/>`,
    `<path d="${ticks(cx, cy, 104, 110, 5)}" stroke="${C.brass}" stroke-width=".6" opacity=".7"/>`,
    `<path d="${ticks(cx, cy, 98, 110, 45, 0, 360)}" stroke="${C.brassLight}" stroke-width="1.2"/>`,
    `<g fill="none" stroke="${C.brass}" stroke-width="1.2" stroke-linecap="round">${sig}</g>`,
    `<circle cx="${cx}" cy="${cy}" r="98" fill="url(#pl-enamel)" stroke="${C.brassShadow}" stroke-width="1"/>`,
    `<path d="${circlePath(cx, cy, 70)}${circlePath(cx, cy, 40)}" fill="none" stroke="${C.brass}" stroke-width=".6" opacity=".3"/>`,
    `<path d="${ticks(cx, cy, 12, 96, 30)}" stroke="${C.brass}" stroke-width=".5" opacity=".22" stroke-dasharray="2 4"/>`,
    `<path d="${arcPath(cx, cy, 114, 200, 290)}" fill="none" stroke="${C.ivory}" stroke-width="1.2" opacity=".4" stroke-linecap="round"/>`,
  ].join('');
  return { W, H: W, body };
}

// ------------------------------------------------------------------------------------------------ empty vignette (320×260)

function empty() {
  const W = 320;
  const H = 260;
  const cx = 150;
  const cy = 112;
  const body = [
    `<defs><linearGradient id="em-brass" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="${C.brassLight}"/><stop offset=".5" stop-color="${C.brass}"/><stop offset="1" stop-color="#5C4426"/></linearGradient><radialGradient id="em-glow"><stop offset="0" stop-color="${C.amber}" stop-opacity=".22"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></radialGradient></defs>`,
    `<circle cx="${cx}" cy="${cy}" r="110" fill="url(#em-glow)"/>`,
    // armillary sphere: meridian, equator, an inclined ecliptic band
    `<path d="${ringPath(cx, cy, 68, 74)}" fill="url(#em-brass)" fill-rule="evenodd"/>`,
    `<ellipse cx="${cx}" cy="${cy}" rx="71" ry="20" fill="none" stroke="url(#em-brass)" stroke-width="5"/>`,
    `<ellipse cx="${cx}" cy="${cy}" rx="71" ry="26" fill="none" stroke="url(#em-brass)" stroke-width="4" transform="rotate(-24 ${cx} ${cy})"/>`,
    `<ellipse cx="${cx}" cy="${cy}" rx="22" ry="71" fill="none" stroke="${C.brass}" stroke-width="1.5" opacity=".7"/>`,
    `<circle cx="${cx}" cy="${cy}" r="9" fill="url(#em-brass)"/>`,
    // (a filled rect: a gradient stroke on a zero-width line would not paint)
    `<rect x="${cx - 3}" y="${cy + 73}" width="6" height="38" fill="url(#em-brass)"/>`,
    `<path d="M${cx - 44} ${cy + 124}q44 -22 88 0Z" fill="url(#em-brass)"/>`,
    // three faint, unjoined stars: the first path is not drawn yet
    `<g fill="${C.ivory}" opacity=".55"><path d="${sparkle(238, 60, 6)}"/><path d="${sparkle(270, 100, 4)}"/><path d="${sparkle(250, 140, 5)}"/></g>`,
    `<path d="M238 60L270 100L250 140" fill="none" stroke="${C.ivoryDim}" stroke-width="1" stroke-dasharray="1 6" opacity=".6"/>`,
    // unlit hanging lantern
    `<path d="M40 0V40" stroke="#2A1E16" stroke-width="1.5"/><path d="M30 40h20l-3 -6h-14Z" fill="#2A1E16"/><path d="M30 42q-5 16 0 32h20q5 -16 0 -32Z" fill="#6B4E2C" stroke="${C.brass}" stroke-width=".8"/><path d="M36 44v28M44 44v28" stroke="#4A3520" stroke-width="1"/><path d="M31 74h18l-3 6h-12Z" fill="#2A1E16"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ write

const sizes = {};
const out = (name, art, extra = '', label = name) => {
  sizes[`public/art/${name}`] = writeAt(root, `public/art/${name}`, svg(art.W, art.H, art.body, extra));
  sizes[`art/${name}`] = writeAt(root, `art/${name}`, svg(art.W, art.H, layer(name.replace('.svg', ''), label, art.body), INKSCAPE_NS + extra));
};
out('library-chart.svg', chart(), ' preserveAspectRatio="xMidYMid slice"', 'Celestial chart linework and neatline');
out('library-shelf-left.svg', shelf(5101, false), '', 'Map room: left pillar, shelves and lantern');
out('library-shelf-right.svg', shelf(5113, true), '', 'Map room: right pillar, shelves and lantern');
out('library-table.svg', table(), ' preserveAspectRatio="xMidYMax slice"', 'Map table edge: rolled chart, dividers, inkwell');
out('library-plate.svg', plate(), '', 'Brass plate for a saved path');
out('library-empty.svg', empty(), '', 'Empty atlas: armillary sphere and unlit lantern');
for (const [k, v] of Object.entries(sizes)) console.log(`${k.padEnd(34)} ${(v / 1024).toFixed(1)} KiB`);
