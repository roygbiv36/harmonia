// Generates the art of the phrase scene (docs/ART-BIBLE.md "Phrase builder: brass astronomical instrument with
// editable chord orbit and beat pulses").
//
//   node scripts/art/phrase-art.mjs .      (from the repo root)
//
// Output:
//   art/phrase-instrument.svg     layered, editable master (Inkscape layers: throne, rings, scale, rete, hub, stand…)
//   public/art/phrase-orrery.svg  runtime instrument (600×720; orbit centre (300, 340), chord orbit radius 205)
//   public/art/phrase-terrace.svg runtime foreground balustrade (1600×360, bottom-aligned)
//
// The chords, the orbit path, the beat pulses, the pointer arm and every label are rendered by React on top
// (src/ui/world/phrase), never baked into the art. Geometry constants must match src/ui/world/phrase/model.ts.
import { C, INKSCAPE_NS, P, SIGILS, arcPath, circlePath, curve, flame, layer, mulberry32, n1, polar, range, ringPath, sparkle, svg, ticks, writeAt } from './engraving.mjs';

const root = process.argv[2] ?? process.cwd();

export const ORRERY = { width: 600, height: 720, cx: 300, cy: 340, orbit: 205, hub: 58 };
const { cx, cy } = ORRERY;

const DEFS = `<defs>
<linearGradient id="brass" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${C.brassLight}"/><stop offset=".28" stop-color="${C.amber}"/><stop offset=".55" stop-color="${C.brass}"/><stop offset=".82" stop-color="${C.brassDeep}"/><stop offset="1" stop-color="#5C4426"/></linearGradient>
<linearGradient id="brass-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6E5230"/><stop offset=".35" stop-color="${C.brassLight}"/><stop offset=".6" stop-color="${C.brass}"/><stop offset="1" stop-color="#4E3820"/></linearGradient>
<radialGradient id="enamel" cx=".45" cy=".38" r=".75"><stop offset="0" stop-color="#22395C"/><stop offset=".55" stop-color="${C.enamel}"/><stop offset="1" stop-color="#091120"/></radialGradient>
<radialGradient id="boss" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#FFF1CF"/><stop offset=".35" stop-color="${C.amber}"/><stop offset=".8" stop-color="${C.brassDeep}"/><stop offset="1" stop-color="#4A3520"/></radialGradient>
<radialGradient id="sphere-teal" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#9FD3C9"/><stop offset=".5" stop-color="${C.teal}"/><stop offset="1" stop-color="#123433"/></radialGradient>
<radialGradient id="sphere-apricot" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#F8DEC6"/><stop offset=".5" stop-color="${C.apricot}"/><stop offset="1" stop-color="#5A3424"/></radialGradient>
<radialGradient id="sphere-moss" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#C5E3CF"/><stop offset=".5" stop-color="${C.moss}"/><stop offset="1" stop-color="#22392C"/></radialGradient>
</defs>`;

// ------------------------------------------------------------------------------------------------ instrument parts

function throne() {
  // A scrolled bracket and shackle ring above the instrument (the astrolabe's "throne").
  const scroll = (s) =>
    `M${P(cx, 58)}C${P(cx + s * 18, 58)} ${P(cx + s * 30, 50)} ${P(cx + s * 34, 38)}C${P(cx + s * 37, 28)} ${P(cx + s * 30, 20)} ${P(cx + s * 23, 24)}C${P(cx + s * 17, 27)} ${P(cx + s * 20, 35)} ${P(cx + s * 25, 34)}`;
  const body = `M${P(cx - 46, 52)}Q${P(cx, 30)} ${P(cx + 46, 52)}L${P(cx + 30, 52)}Q${P(cx, 42)} ${P(cx - 30, 52)}Z`;
  return [
    `<path d="${ringPath(cx, 22, 9, 15)}" fill="url(#brass)" fill-rule="evenodd" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="${body}" fill="url(#brass)" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="${scroll(1)}${scroll(-1)}" fill="none" stroke="url(#brass-side)" stroke-width="4.2" stroke-linecap="round"/>`,
    `<path d="${scroll(1)}${scroll(-1)}" fill="none" stroke="${C.brassShadow}" stroke-width=".7" stroke-linecap="round" opacity=".7"/>`,
    `<path d="M${P(cx - 9, 36)}h18" stroke="${C.brassShadow}" stroke-width="1"/>`,
    `<path d="${sparkle(cx, 44, 4.5)}" fill="${C.brassLight}"/>`,
  ].join('');
}

function stand() {
  // A meridian cradle under the ring, a fluted column and a stepped, engraved foot.
  const cradle = `${arcPath(cx, cy, 316, 28, 152)}${arcPath(cx, cy, 304, 152, 28, false)}Z`;
  return [
    `<path d="${cradle}" fill="url(#brass-side)" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="${arcPath(cx, cy, 310, 30, 150)}" fill="none" stroke="${C.brassShadow}" stroke-width=".6" stroke-dasharray="1 5" opacity=".8"/>`,
    // collar under the cradle
    `<path d="M${P(cx - 26, 648)}h52l-6 14h-40Z" fill="url(#brass-side)" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="M${P(cx - 14, 662)}h28l3 30h-34Z" fill="url(#brass-side)" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="M${P(cx - 6, 664)}v27M${P(cx + 6, 664)}v27M${P(cx, 664)}v27" stroke="${C.brassShadow}" stroke-width=".6" opacity=".7"/>`,
    `<path d="M${P(cx - 70, 712)}Q${P(cx - 60, 692)} ${P(cx - 22, 690)}H${n1(cx + 22)}Q${P(cx + 60, 692)} ${P(cx + 70, 712)}Z" fill="url(#brass)" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="M${P(cx - 58, 704)}Q${P(cx, 694)} ${P(cx + 58, 704)}" fill="none" stroke="${C.brassShadow}" stroke-width=".6" stroke-dasharray="2 3"/>`,
  ].join('');
}

function outerRing() {
  return [
    `<path d="${ringPath(cx, cy, 282, 296)}" fill="url(#brass)" fill-rule="evenodd"/>`,
    `<path d="${circlePath(cx, cy, 296)}${circlePath(cx, cy, 282)}" fill="none" stroke="${C.brassShadow}" stroke-width=".9"/>`,
    `<path d="${arcPath(cx, cy, 293.5, 196, 292)}" fill="none" stroke="${C.ivory}" stroke-width="1.4" opacity=".45" stroke-linecap="round"/>`,
    `<path d="${arcPath(cx, cy, 284.5, 20, 150)}" fill="none" stroke="#3A2A18" stroke-width="2" opacity=".5"/>`,
    // rivets every 45° (offset), small domed heads
    ...[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((a) => {
      const [x, y] = polar(cx, cy, 289, a);
      return `<circle cx="${n1(x)}" cy="${n1(y)}" r="2.6" fill="url(#boss)" stroke="${C.brassShadow}" stroke-width=".5"/>`;
    }),
  ].join('');
}

function scaleBand() {
  const sigils = Array.from({ length: 12 }, (_, i) => {
    const a = i * 30 + 15;
    const [x, y] = polar(cx, cy, 266.5, a);
    return `<path d="${SIGILS[i % SIGILS.length]}" transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(a + 90)}) scale(.78)"/>`;
  }).join('');
  return [
    `<path d="${ringPath(cx, cy, 256, 282)}" fill="#0E1829" fill-rule="evenodd"/>`,
    `<path d="${ticks(cx, cy, 274, 282, 2, 0, 360, (a) => a % 10 === 0)}" stroke="${C.brass}" stroke-width=".6" opacity=".75"/>`,
    `<path d="${ticks(cx, cy, 262, 282, 10, 0, 360, (a) => a % 30 === 0)}" stroke="${C.brass}" stroke-width="1"/>`,
    `<path d="${ticks(cx, cy, 256, 282, 30)}" stroke="${C.brassLight}" stroke-width="1.5"/>`,
    `<g fill="none" stroke="${C.brass}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${sigils}</g>`,
    `<path d="${circlePath(cx, cy, 256)}" fill="none" stroke="${C.brassShadow}" stroke-width="1"/>`,
  ].join('');
}

function innerBrass() {
  return [
    `<path d="${ringPath(cx, cy, 244, 256)}" fill="url(#brass)" fill-rule="evenodd"/>`,
    `<path d="${circlePath(cx, cy, 250)}" fill="none" stroke="${C.brassShadow}" stroke-width=".8" stroke-dasharray=".8 3.2"/>`,
    `<path d="${circlePath(cx, cy, 244)}" fill="none" stroke="${C.brassShadow}" stroke-width="1"/>`,
  ].join('');
}

function enamel(rand) {
  const stars = [];
  for (let i = 0; i < 90; i += 1) {
    const a = rand() * 360;
    const r = Math.sqrt(rand()) * 178;
    if (r < 62) continue;
    const [x, y] = polar(cx, cy, r, a);
    stars.push([x, y, range(rand, 0.5, 1.5)]);
  }
  const starD = stars.map(([x, y, s]) => circlePath(x, y, s)).join('');
  // two small engraved constellations (original figures)
  const figA = [[-120, -70], [-92, -96], [-60, -88], [-44, -118], [-12, -128]].map(([x, y]) => [cx + x, cy + y]);
  const figB = [[70, 88], [102, 70], [128, 92], [112, 124], [150, 112]].map(([x, y]) => [cx + x, cy + y]);
  const fig = (pts) => `M${pts.map((p) => P(...p)).join('L')}`;
  const figStars = [...figA, ...figB].map(([x, y]) => `<path d="${sparkle(x, y, 3.2)}"/>`).join('');
  return [
    `<circle cx="${cx}" cy="${cy}" r="187" fill="url(#enamel)"/>`,
    `<path d="${circlePath(cx, cy, 160)}${circlePath(cx, cy, 120)}${circlePath(cx, cy, 82)}" fill="none" stroke="${C.brass}" stroke-width=".6" opacity=".28"/>`,
    `<path d="${ticks(cx, cy, 160, 166, 5)}" stroke="${C.brass}" stroke-width=".5" opacity=".35"/>`,
    `<path d="${starD}" fill="${C.ivory}" opacity=".55"/>`,
    `<path d="${fig(figA)}${fig(figB)}" fill="none" stroke="${C.ivoryDim}" stroke-width=".6" opacity=".45" stroke-dasharray="1 2"/>`,
    `<g fill="${C.ivory}" opacity=".8">${figStars}</g>`,
  ].join('');
}

function rete() {
  // The pierced star map: an eccentric ecliptic ring and flame-shaped star pointers.
  const ex = cx + 14;
  const ey = cy - 22;
  const flames = [
    [ex, ey, 118, -60, 30],
    [ex, ey, 118, 18, 26],
    [ex, ey, 118, 96, 32],
    [ex, ey, 118, 168, 24],
    [ex, ey, 118, 228, 28],
  ]
    .map(([x0, y0, r, a, len]) => {
      const [x, y] = polar(x0, y0, r, a);
      const out = Math.atan2(y - cy, x - cx) * (180 / Math.PI);
      const [tx, ty] = polar(x, y, len, out);
      return `<path d="${flame(x, y, out, len, 4.5)}" fill="url(#brass)" stroke="${C.brassShadow}" stroke-width=".5"/><circle cx="${n1(tx)}" cy="${n1(ty)}" r="1.8" fill="${C.amberBright}"/>`;
    })
    .join('');
  return [
    `<path d="${ringPath(ex, ey, 114, 121)}" fill="url(#brass)" fill-rule="evenodd" opacity=".92"/>`,
    `<path d="${circlePath(ex, ey, 117.5)}" fill="none" stroke="${C.brassShadow}" stroke-width=".5" stroke-dasharray="3 3"/>`,
    flames,
    `<path d="${curve([[cx - 150, cy + 40], [cx - 40, cy + 92], [cx + 90, cy + 70], [cx + 160, cy - 10]])}" fill="none" stroke="${C.brass}" stroke-width="1.6" opacity=".55"/>`,
  ].join('');
}

function orbitGroove() {
  return [
    `<path d="${ringPath(cx, cy, 188, 222)}" fill="#08101D" fill-rule="evenodd" opacity=".92"/>`,
    `<path d="${ringPath(cx, cy, 188, 193)}" fill="#04080F" fill-rule="evenodd" opacity=".7"/>`,
    `<path d="${circlePath(cx, cy, 222)}${circlePath(cx, cy, 188)}" fill="none" stroke="${C.brass}" stroke-width="1.3"/>`,
    `<path d="${circlePath(cx, cy, 205)}" fill="none" stroke="${C.brass}" stroke-width=".7" stroke-dasharray="1.5 7" opacity=".5"/>`,
    `<path d="${ticks(cx, cy, 218, 222, 7.5)}" stroke="${C.brass}" stroke-width=".7" opacity=".6"/>`,
  ].join('');
}

function spokes() {
  return [45, 135, 225, 315]
    .map((a) => {
      const [x0, y0] = polar(cx, cy, 58, a);
      const [x1, y1] = polar(cx, cy, 246, a);
      const nx = -Math.sin((a * Math.PI) / 180) * 3.6;
      const ny = Math.cos((a * Math.PI) / 180) * 3.6;
      const bar = `M${P(x0 + nx, y0 + ny)}L${P(x1 + nx * 0.6, y1 + ny * 0.6)}L${P(x1 - nx * 0.6, y1 - ny * 0.6)}L${P(x0 - nx, y0 - ny)}Z`;
      const [rx, ry] = polar(cx, cy, 238, a);
      return `<path d="${bar}" fill="url(#brass-side)" stroke="${C.brassShadow}" stroke-width=".6"/><circle cx="${n1(rx)}" cy="${n1(ry)}" r="3" fill="url(#boss)" stroke="${C.brassShadow}" stroke-width=".5"/>`;
    })
    .join('');
}

function planets() {
  const sphere = (a, r, size, grad) => {
    const [x, y] = polar(cx, cy, r, a);
    return `<circle cx="${n1(x)}" cy="${n1(y)}" r="${size + 2.2}" fill="none" stroke="${C.brass}" stroke-width=".7" opacity=".6"/><circle cx="${n1(x)}" cy="${n1(y)}" r="${size}" fill="url(#${grad})"/>`;
  };
  return [sphere(200, 160, 7, 'sphere-teal'), sphere(332, 120, 5, 'sphere-apricot'), sphere(78, 140, 4.2, 'sphere-moss')].join('');
}

function hub() {
  return [
    `<circle cx="${cx + 2}" cy="${cy + 4}" r="60" fill="${C.nightDeep}" opacity=".55"/>`,
    `<path d="${ringPath(cx, cy, 45, 58)}" fill="url(#boss)" fill-rule="evenodd" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<path d="${ticks(cx, cy, 50, 56, 15)}" stroke="${C.brassShadow}" stroke-width=".8"/>`,
    `<circle cx="${cx}" cy="${cy}" r="45" fill="#0D1829"/>`,
    `<circle cx="${cx}" cy="${cy}" r="41" fill="none" stroke="${C.brass}" stroke-width=".6" stroke-dasharray="1 3" opacity=".7"/>`,
  ].join('');
}

function instrumentLayers(rand) {
  return [
    ['shadow', 'Cast shadow', `<circle cx="${cx + 7}" cy="${cy + 12}" r="300" fill="${C.nightDeep}" opacity=".5"/>`],
    ['stand', 'Meridian cradle and pedestal', stand()],
    ['throne', 'Throne and shackle', throne()],
    ['outer-ring', 'Outer brass ring and rivets', outerRing()],
    ['scale', 'Engraved degree scale and sigils', scaleBand()],
    ['inner-ring', 'Inner brass ring', innerBrass()],
    ['orbit-groove', 'Chord orbit groove (chords are drawn here by the app)', orbitGroove()],
    ['enamel', 'Enamel star map', enamel(rand)],
    ['rete', 'Rete: ecliptic ring and star pointers', rete()],
    ['planets', 'Mineral planets', planets()],
    ['spokes', 'Spokes', spokes()],
    ['hub', 'Hub boss (the app draws the current chord inside)', hub()],
  ];
}

// ------------------------------------------------------------------------------------------------ terrace (1600×360)

function terrace() {
  const W = 1600;
  const H = 360;
  const rand = mulberry32(311);
  const top = 200;
  let balusters = '';
  for (let x = 30; x < W; x += 46) {
    const w = 18;
    balusters += `M${P(x, top + 22)}h${w}l-2 10q-5 14 -1 30q6 18 2 40l2 14h-${w}l2 -14q-4 -22 2 -40q4 -16 -1 -30Z`;
  }
  const pots = [130, 1470]
    .map((x, i) => {
      const leaves = Array.from({ length: 9 }, (_, k) => {
        const a = -150 + k * 15 + (rand() - 0.5) * 8;
        const len = range(rand, 60, 110);
        const [tx, ty] = polar(x, top - 4, len, a);
        const [mx, my] = polar(x, top - 4, len * 0.55, a + (i ? -10 : 10));
        return `M${P(x, top - 4)}Q${P(mx, my)} ${P(tx, ty)}Q${P(mx + 6, my + 4)} ${P(x + 3, top - 4)}Z`;
      }).join('');
      return `<path d="${leaves}" fill="#203B33"/><path d="M${P(x - 34, top - 8)}h68l-8 34h-52Z" fill="#2A2018" stroke="${C.brassShadow}" stroke-width="1"/><path d="M${P(x - 30, top + 2)}h60" stroke="${C.brass}" stroke-width="1" opacity=".5"/>`;
    })
    .join('');
  const body = [
    `<defs><linearGradient id="ledge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2C3A55"/><stop offset="1" stop-color="#141F33"/></linearGradient><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.night}" stop-opacity="0"/><stop offset=".55" stop-color="${C.night}" stop-opacity=".85"/><stop offset="1" stop-color="${C.nightDeep}"/></linearGradient></defs>`,
    `<path d="${balusters}" fill="#16223A"/>`,
    `<path d="M0 ${top}h${W}v22H0Z" fill="url(#ledge)"/>`,
    `<path d="M0 ${top}h${W}" stroke="${C.brass}" stroke-width="1.2" opacity=".55"/>`,
    `<path d="M0 ${top + 22}h${W}" stroke="#070D18" stroke-width="2"/>`,
    `<path d="M0 ${top + 128}h${W}v${H - top - 128}H0Z" fill="#101A2C"/>`,
    pots,
    `<rect x="0" y="${top - 40}" width="${W}" height="${H - top + 40}" fill="url(#fade)"/>`,
  ].join('');
  return { W, H, body };
}

// ------------------------------------------------------------------------------------------------ write

const parts = instrumentLayers(mulberry32(2207));
const runtimeBody = DEFS + parts.map(([id, , body]) => `<g id="${id}">${body}</g>`).join('');
const sizes = {};
sizes['public/art/phrase-orrery.svg'] = writeAt(root, 'public/art/phrase-orrery.svg', svg(ORRERY.width, ORRERY.height, runtimeBody));
const t = terrace();
sizes['public/art/phrase-terrace.svg'] = writeAt(root, 'public/art/phrase-terrace.svg', svg(t.W, t.H, t.body, ' preserveAspectRatio="xMidYMax slice"'));
const master = svg(
  ORRERY.width,
  ORRERY.height,
  DEFS +
    parts.map(([id, label, body]) => layer(id, label, body)).join('') +
    layer(
      'guide-orbit',
      'Guide: chord orbit r=205 and hub (hidden)',
      `<path d="${circlePath(cx, cy, ORRERY.orbit)}${circlePath(cx, cy, ORRERY.hub)}" fill="none" stroke="#f0f" stroke-dasharray="6 6"/>`,
      ' style="display:none"',
    ),
  INKSCAPE_NS,
);
sizes['art/phrase-instrument.svg'] = writeAt(root, 'art/phrase-instrument.svg', master);
sizes['art/phrase-terrace.svg'] = writeAt(root, 'art/phrase-terrace.svg', svg(t.W, t.H, layer('terrace', 'Foreground balustrade and potted fronds', t.body), INKSCAPE_NS));
for (const [k, v] of Object.entries(sizes)) console.log(`${k.padEnd(34)} ${(v / 1024).toFixed(1)} KiB`);
