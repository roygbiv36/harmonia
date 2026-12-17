// Regenerates docs/THIRD_PARTY_LICENSES.md and public/third-party-licenses.txt from node_modules.
// Usage: node tests/e2e/tools/third-party-licenses.mjs .   (from the repo root)
// Keep the package list in sync with what ships in dist/ (tests/e2e/pwa-assets.spec.ts checks the runtime deps).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2] ?? process.cwd();
const pkgs = [
  ['react', 'Runtime UI library (dist/assets/index-*.js).'],
  ['react-dom', 'Runtime DOM renderer (dist/assets/index-*.js).'],
  ['scheduler', 'Dependency of react-dom, bundled into dist/assets/index-*.js.'],
  ['workbox-window', 'Service-worker registration helper (dist/assets/workbox-window.prod.es5-*.js).'],
  ['workbox-core', 'Bundled into the generated service-worker runtime (dist/workbox-*.js).'],
  ['workbox-precaching', 'Bundled into dist/workbox-*.js (offline precache).'],
  ['workbox-routing', 'Bundled into dist/workbox-*.js (navigation fallback).'],
  ['workbox-strategies', 'Bundled into dist/workbox-*.js (used by workbox-precaching).'],
  ['vite-plugin-pwa', 'Its client registration code (virtual:pwa-register) is bundled into dist/assets/virtual_pwa-register-*.js.'],
  ['tailwindcss', 'Generated stylesheet, including its preflight base styles (dist/assets/index-*.css).'],
  ['vite', 'Small runtime helpers (module preload) injected into dist/assets/index-*.js.'],
];
let out = `# Third-party licenses

Harmonia ships the code below to the browser (in \`dist/\`). Every package is MIT licensed. Versions are
the exact pinned versions from package-lock.json. Development-only tools (TypeScript, Vitest, Playwright,
Testing Library, axe-core and so on) are not shipped and are not listed. Run \`npm run licenses\` for the full
installed tree.

A plain-text copy of this file ships with the app as \`third-party-licenses.txt\`, so it is available offline.
Regenerate both files with \`node tests/e2e/tools/third-party-licenses.mjs\` whenever a shipped dependency changes.

No audio samples, fonts or images from third parties are shipped. The sound is synthesized (ADR 0005) and
the icon is original.

| Package | Version | License | Where it ships |
|---|---|---|---|
`;
const texts = [];
for (const [name, where] of pkgs) {
  const dir = join(root, 'node_modules', name);
  const pj = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  let text = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  if (name === 'vite') text = text.split(/\n# Licenses of bundled dependencies/)[0].replace(/^# Vite core license\n/, '').trim();
  out += `| ${name} | ${pj.version} | ${pj.license} | ${where} |\n`;
  texts.push(`## ${name}@${pj.version} (${pj.license})\n\n\`\`\`text\n${text.trim()}\n\`\`\`\n`);
}
out += '\n' + texts.join('\n');
writeFileSync(join(root, 'docs/THIRD_PARTY_LICENSES.md'), out);
const plain = out
  .replace(/^\| Package.*\n\|---.*\n/m, '')
  .replace(/^\| (.*?) \| (.*?) \| (.*?) \| (.*?) \|$/gm, '- $1 $2 ($3): $4')
  .replace(/```text\n|```\n/g, '')
  .replace(/`/g, '');
writeFileSync(join(root, 'public/third-party-licenses.txt'), plain);
