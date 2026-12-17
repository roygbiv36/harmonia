// Lists the license of every installed dependency (ARCHITECTURE: "Pin dependencies, document licenses").
// Usage: npm run licenses [-- --prod] [-- --all]   (--prod = runtime dependencies only)
// Workbox packages are dev-dependency transitives of vite-plugin-pwa, yet their code ships to users inside
// the generated service worker and its registration helper, so they are always listed (also with --prod).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const prodOnly = process.argv.includes('--prod');

/** Packages bundled into the shipped service worker (sw.js + workbox-*.js) and the workbox-window registration code. */
const PWA_BUNDLED = ['workbox-window', 'workbox-core', 'workbox-precaching', 'workbox-routing'];
const PWA_NOTE = 'bundled via vite-plugin-pwa';

/** Version and license of an installed package, read from node_modules (falling back to the lockfile). */
function resolveInstalled(name) {
  const manifest = join(root, 'node_modules', name, 'package.json');
  if (existsSync(manifest)) {
    const info = JSON.parse(readFileSync(manifest, 'utf8'));
    const license = typeof info.license === 'string' ? info.license : info.license?.type;
    return { version: info.version ?? 'UNKNOWN', license: license ?? 'UNKNOWN' };
  }
  const locked = lock.packages?.[`node_modules/${name}`];
  if (locked) return { version: locked.version ?? 'UNKNOWN', license: locked.license ?? 'UNKNOWN' };
  return null;
}

const rows = [];
for (const [path, info] of Object.entries(lock.packages ?? {})) {
  if (!path.startsWith('node_modules/')) continue;
  if (prodOnly && info.dev) continue;
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  rows.push({ name, version: info.version, license: info.license ?? 'UNKNOWN', dev: Boolean(info.dev) });
}

const shipped = [];
for (const name of PWA_BUNDLED) {
  const resolved = resolveInstalled(name);
  if (!resolved) {
    console.warn(`Warning: ${name} (${PWA_NOTE}) is not installed; run npm ci to list its license.`);
    continue;
  }
  shipped.push({ name, ...resolved });
  const existing = rows.find((r) => r.name === name);
  if (existing) existing.bundled = true;
  else rows.push({ name, ...resolved, dev: true, bundled: true });
}
rows.sort((a, b) => a.name.localeCompare(b.name));

const byLicense = new Map();
for (const r of rows) byLicense.set(r.license, (byLicense.get(r.license) ?? 0) + 1);

console.log(`Direct runtime dependencies: ${Object.entries(pkg.dependencies ?? {}).map(([n, v]) => `${n}@${v}`).join(', ')}`);
console.log(`\n${rows.length} installed packages${prodOnly ? ' (runtime and service worker only)' : ''} by license:`);
for (const [lic, n] of [...byLicense].sort((a, b) => b[1] - a[1])) console.log(`  ${lic.padEnd(28)} ${n}`);
if (shipped.length) {
  console.log(`\nShipped to users inside the service worker (${PWA_NOTE}, dev-dependency transitives):`);
  for (const r of shipped) console.log(`  ${`${r.name}@${r.version}`.padEnd(28)} ${r.license}\t(${PWA_NOTE})`);
}
const unknown = rows.filter((r) => r.license === 'UNKNOWN');
if (unknown.length) console.log(`\nNo license field: ${unknown.map((r) => `${r.name}@${r.version}`).join(', ')}`);
if (process.argv.includes('--all')) for (const r of rows) console.log(`${r.name}@${r.version}\t${r.license}${r.bundled ? `\t(${PWA_NOTE})` : r.dev ? '\t(dev)' : ''}`);
