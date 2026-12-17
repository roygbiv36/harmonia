// Usage: node tests/e2e/tools/render-icons.mjs .   (from the repo root; needs the installed Playwright Chromium)
// Renders the PWA PNG icons from public/icon.svg with the installed Playwright Chromium.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const root = process.argv[2] ?? process.cwd();
const require = createRequire(join(root, 'package.json'));
const { chromium } = require('@playwright/test');

const src = readFileSync(join(root, 'public/icon.svg'), 'utf8');
const inner = src.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
// Artwork without the rounded background tile.
const art = inner.replace(/<rect width="64" height="64" rx="14" fill="#f6f1ea"\/>/, '');
if (art === inner) throw new Error('background rect not found; update render script');
const bg = '#f6f1ea';

// Artwork bbox (64-unit space): x 16–50, y 10–52, centre (33, 31). Half-diagonal ≈ 27 units.
// Maskable safe zone = circle of radius 40% (25.6 units). Scale 0.8 → half-diagonal 21.6 < 25.6,
// so the whole artwork is well inside the central 80% (and inside the safe circle).
const centred = (scale) =>
  `<g transform="translate(32 32) scale(${scale}) translate(-33 -31)">${art}</g>`;

const svgs = {
  'icon-192.png': [192, src],
  'icon-512.png': [512, src],
  // Full-bleed square: launchers crop it to their own mask shape.
  'icon-maskable-512.png': [512, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/>${centred(0.8)}</svg>`],
  // iOS rounds the corners itself and fills transparency with black, so use an opaque square.
  'apple-touch-icon.png': [180, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/>${centred(0.9)}</svg>`],
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, [size, svg]] of Object.entries(svgs)) {
  await page.setViewportSize({ width: size, height: size });
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
  await page.locator('svg').screenshot({ path: join(root, 'public', name), omitBackground: true });
  console.log('wrote', name, size);
}
await browser.close();
