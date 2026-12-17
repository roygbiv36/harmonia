/**
 * Build-time catalog validation (docs/ARCHITECTURE.md "Catalog: … schema validation at build time").
 * Recomputes every voicing's pitches from its frets and checks intended harmony, fingering consistency
 * and lesson references. Exits non-zero on any issue, which fails `npm run build`.
 */
import { VOICINGS, CATALOG_VERSION } from '../src/catalog/voicings';
import { EXERCISES, JOURNEY_VERSION } from '../src/catalog/lessons';
import { validateVoicings } from '../src/catalog/validateVoicings';
import { lessonWarnings, validateLessons } from '../src/catalog/validateLessons';
import { identifyVoicing, voicingSummary } from '../src/domain';

// Minimal Node global (avoids pulling @types/node into the browser type environment).
declare const process: { exit(code: number): never };

const issues = [...validateVoicings(VOICINGS), ...validateLessons(EXERCISES, VOICINGS)];

for (const v of VOICINGS) {
  const id = identifyVoicing(v);
  const names = voicingSummary(v)
    .noteNames.map((n) => n ?? 'x')
    .join(' ');
  const alternates = id.candidates
    .slice(1)
    .map((c) => c.symbol)
    .join(', ');
  console.log(
    `${v.id.padEnd(12)} ${v.displayName.padEnd(7)} ${names.padEnd(20)} ${id.status}${alternates ? ` (also ${alternates})` : ''}`,
  );
}

const warnings = lessonWarnings(EXERCISES, VOICINGS);
if (warnings.length > 0) {
  console.warn(`\n${warnings.length} catalog reminder(s) (not errors):`);
  for (const w of warnings) console.warn(`  ${w.path}: ${w.message}`);
}

if (issues.length > 0) {
  console.error(`\n${issues.length} catalog issue(s):`);
  for (const i of issues) console.error(`  ${i.path}: ${i.message}`);
  process.exit(1);
}
console.log(
  `\nCatalog v${CATALOG_VERSION}: ${VOICINGS.length} voicings valid. Journey v${JOURNEY_VERSION}: ${EXERCISES.length} discoveries valid.`,
);
