// Lists the license of every installed dependency (ARCHITECTURE: "Pin dependencies, document licenses").
// Usage: npm run licenses [-- --prod]   (--prod = runtime dependencies only)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const prodOnly = process.argv.includes('--prod');

const rows = [];
for (const [path, info] of Object.entries(lock.packages ?? {})) {
  if (!path.startsWith('node_modules/')) continue;
  if (prodOnly && info.dev) continue;
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  rows.push({ name, version: info.version, license: info.license ?? 'UNKNOWN', dev: Boolean(info.dev) });
}
rows.sort((a, b) => a.name.localeCompare(b.name));

const byLicense = new Map();
for (const r of rows) byLicense.set(r.license, (byLicense.get(r.license) ?? 0) + 1);

console.log(`Direct runtime dependencies: ${Object.entries(pkg.dependencies ?? {}).map(([n, v]) => `${n}@${v}`).join(', ')}`);
console.log(`\n${rows.length} installed packages${prodOnly ? ' (runtime only)' : ''} by license:`);
for (const [lic, n] of [...byLicense].sort((a, b) => b[1] - a[1])) console.log(`  ${lic.padEnd(28)} ${n}`);
const unknown = rows.filter((r) => r.license === 'UNKNOWN');
if (unknown.length) console.log(`\nNo license field: ${unknown.map((r) => `${r.name}@${r.version}`).join(', ')}`);
if (process.argv.includes('--all')) for (const r of rows) console.log(`${r.name}@${r.version}\t${r.license}${r.dev ? '\t(dev)' : ''}`);
