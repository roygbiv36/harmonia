// Splits the world's sprite sheets into one standalone SVG per symbol, so the game world can draw its static art
// with <image> instead of <use> (docs/game/G1-PERFORMANCE.md, "G4").
//
//   node scripts/art/standalone-symbols.mjs .      (from the repo root; run after the sheet generators)
//
// Why: a <use> of an external sheet clones the symbol's whole subtree into the page. The world drew hundreds of them
// (an islet and a stone per chord, every island's land), which gave Chromium thousands of paint chunks to layerize on
// every repaint and thousands of elements to restyle on every zoom. An <image> of a standalone SVG is one draw op:
// the browser rasterizes it on its own and caches the result. The sheets stay the vector source; this only re-packages
// them.
//
// Input:  public/art/game-kit.svg, isl-garden.svg, isl-hearths.svg, isl-observatory.svg (one <symbol> per piece).
// Output: public/art/sym/<id>.svg            one file per symbol (only the defs it references are copied in)
//         public/art/sym/<id>.<rrggbb>.svg   colour variants of symbols drawn with currentColor (runes, flowers)
//         src/ui/game/symbolBoxes.generated.ts   each file's box in symbol units: the symbol's viewBox grown to the
//                                            art's real extent (symbols are overflow: visible), so placement matches
//                                            the <use> it replaces exactly.
// Byte-identical on re-runs. The bounding boxes are measured in Playwright's Chromium (getBBox), plus a stroke margin.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { JSDOM } from 'jsdom';

const root = process.argv[2] ?? process.cwd();
const SHEETS = ['game-kit', 'isl-garden', 'isl-hearths', 'isl-observatory'];
/** Lumen and the companions stay <use> in their own small, animated SVGs (WorldView); everything else is static art. */
const SKIP = /^(lumen-)/;
/** currentColor symbols and the colours the world draws them in (WorldArt runes; GardenScenery FLOWER_COLOR). */
const VARIANTS = {
  'rune-0': ['#f3d595', '#8d9bb0'],
  'rune-1': ['#f3d595', '#8d9bb0'],
  'rune-2': ['#f3d595', '#8d9bb0'],
  'rune-3': ['#f3d595', '#8d9bb0'],
  'rune-4': ['#f3d595', '#8d9bb0'],
  'rune-5': ['#f3d595', '#8d9bb0'],
  'garden-flower-closed': ['#c9c1d9', '#d2eae5', '#e3a27a'],
  'garden-flower-open': ['#c9c1d9', '#d2eae5', '#e3a27a'],
};
/** Margin (symbol units) around the measured geometry: getBBox ignores stroke width. */
const MARGIN = 4;

const r1 = (v) => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};

function refsOf(el) {
  const out = new Set();
  const html = el.outerHTML;
  for (const m of html.matchAll(/href="#([^"]+)"/g)) out.add(m[1]);
  for (const m of html.matchAll(/url\(#([^)]+)\)/g)) out.add(m[1]);
  return out;
}

const symbols = [];
for (const sheet of SHEETS) {
  const text = readFileSync(join(root, 'public/art', `${sheet}.svg`), 'utf8');
  const doc = new JSDOM(text, { contentType: 'image/svg+xml' }).window.document;
  const byId = new Map([...doc.querySelectorAll('[id]')].map((e) => [e.id, e]));
  for (const sym of doc.querySelectorAll('symbol')) {
    if (SKIP.test(sym.id)) continue;
    // Defs referenced transitively (shared blossoms, boots, lanterns, gradients).
    const need = new Set();
    const queue = [...refsOf(sym)];
    while (queue.length) {
      const id = queue.shift();
      if (need.has(id) || id === sym.id) continue;
      const el = byId.get(id);
      if (!el) throw new Error(`${sheet}#${sym.id} references missing #${id}`);
      need.add(id);
      queue.push(...refsOf(el));
    }
    // Keep sheet order (a def may itself <use> an earlier one).
    const defs = [...byId.entries()].filter(([id]) => need.has(id)).map(([, el]) => el.outerHTML).join('');
    const vb = sym.getAttribute('viewBox').split(/\s+/).map(Number);
    symbols.push({ sheet, id: sym.id, vb, defs, inner: sym.innerHTML, cc: sym.outerHTML.includes('currentColor') });
  }
}

const ids = new Set();
for (const s of symbols) {
  if (ids.has(s.id)) throw new Error(`duplicate symbol id ${s.id}`);
  ids.add(s.id);
}

// Measure each symbol's real extent in Chromium.
const browser = await chromium.launch();
const boxes = {};
try {
  const page = await browser.newPage();
  for (const s of symbols) {
    const box = await page.evaluate(
      ({ defs, inner }) => {
        document.body.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" style="overflow:visible"><defs>${defs}</defs><g id="probe">${inner}</g></svg>`;
        const b = document.getElementById('probe').getBBox();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      },
      { defs: s.defs, inner: s.inner },
    );
    const [vx, vy, vw, vh] = s.vb;
    const x0 = Math.floor(Math.min(vx, box.x - MARGIN));
    const y0 = Math.floor(Math.min(vy, box.y - MARGIN));
    const x1 = Math.ceil(Math.max(vx + vw, box.x + box.w + MARGIN));
    const y1 = Math.ceil(Math.max(vy + vh, box.y + box.h + MARGIN));
    boxes[s.id] = [r1(x0), r1(y0), r1(x1 - x0), r1(y1 - y0)];
  }
} finally {
  await browser.close();
}

const outDir = join(root, 'public/art/sym');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
let files = 0;
for (const s of symbols) {
  const [x, y, w, h] = boxes[s.id];
  const file = (color) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"${color ? ` color="${color}"` : ''}>` +
    `${s.defs ? `<defs>${s.defs}</defs>` : ''}${s.inner}</svg>\n`;
  if (s.cc) {
    const colors = VARIANTS[s.id];
    if (!colors) throw new Error(`${s.id} uses currentColor: list its colours in VARIANTS`);
    for (const c of colors) {
      writeFileSync(join(outDir, `${s.id}.${c.slice(1)}.svg`), file(c));
      files += 1;
    }
  } else {
    writeFileSync(join(outDir, `${s.id}.svg`), file(null));
    files += 1;
  }
}

const ts = `// Generated by scripts/art/standalone-symbols.mjs. Do not edit.
// The box of each standalone symbol file (public/art/sym/<id>.svg) in symbol units: [x, y, width, height].

export const SYMBOL_BOX: Readonly<Record<string, readonly [number, number, number, number]>> = {
${Object.entries(boxes)
  .map(([id, b]) => `  '${id}': [${b.join(', ')}],`)
  .join('\n')}
};

/** Symbols drawn with currentColor: one file per colour, public/art/sym/<id>.<rrggbb>.svg. */
export const SYMBOL_COLORS: Readonly<Record<string, readonly string[]>> = {
${Object.entries(VARIANTS)
  .map(([id, c]) => `  '${id}': [${c.map((x) => `'${x}'`).join(', ')}],`)
  .join('\n')}
};
`;
writeFileSync(join(root, 'src/ui/game/symbolBoxes.generated.ts'), ts);
console.log(`wrote ${files} files to public/art/sym and src/ui/game/symbolBoxes.generated.ts`);
