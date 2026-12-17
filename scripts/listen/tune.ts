/**
 * Threshold tuning on the DEV split of the synthetic corpus (seed 101 by default). Never tune on the
 * test seed that LISTENING_SYNTHETIC_RESULTS.md reports.
 *
 *   npx vite-node scripts/listen/tune.ts [-- --seed 101 --clean 12 --errors 2]
 *
 * Each clip is streamed through ListenerCore once to get the real analysis window; the threshold-
 * independent part of verification (prepareVerification) is cached, then a grid of thresholds is
 * scored. Prints the configurations on the false-match / clean-match frontier.
 */
import { requireVoicing } from '../../src/catalog';
import { computeSpectrum } from '../../src/audio/listen/analysis';
import { decideVerification, DEFAULT_THRESHOLDS, prepareVerification, type PreparedVerification, type VerifyThresholds } from '../../src/audio/listen/chord';
import { DEFAULT_CORE_CONFIG, ListenerCore } from '../../src/audio/listen/core';
import type { ChordEvent, ListenEvent } from '../../src/audio/listen/types';
import { generateCorpus, renderClip, type ClipSpec } from './corpus';
import { KEY_PAIRS } from './pairs';

declare const process: { argv: string[] };

const argv = process.argv.slice(2).filter((x) => x !== '--');
const arg = (k: string, d: number): number => {
  const i = argv.indexOf(k);
  return i >= 0 ? Number(argv[i + 1]) : d;
};

interface Item {
  clip: ClipSpec;
  prepared: PreparedVerification | null;
  /** Prepared verification against each key-pair partner (clean clips only). */
  partners: PreparedVerification[];
}

const clips = generateCorpus({
  seed: arg('--seed', 101),
  cleanPerVoicing: arg('--clean', 12),
  errorsPerType: arg('--errors', 2),
  noiseClips: arg('--noise', 30),
  pluckClips: 0,
  durationSec: 1.1,
});

const items: Item[] = [];
for (const c of clips) {
  if (!c.expectedId) continue;
  const x = renderClip(c);
  const sr = c.render.sampleRate;
  const events: ListenEvent[] = [];
  const core = new ListenerCore({ sampleRate: sr, onEvent: (e) => events.push(e), config: { identify: 'off', settleAfterLastSec: arg('--settle', DEFAULT_CORE_CONFIG.settleAfterLastSec), settleAfterFirstSec: arg('--first', DEFAULT_CORE_CONFIG.settleAfterFirstSec) } });
  for (let i = 0; i < x.length; i += 1024) core.push(x.subarray(i, i + 1024), i / sr);
  const chord = events.find((e): e is ChordEvent => e.type === 'chord');
  if (!chord) {
    items.push({ clip: c, prepared: null, partners: [] });
    continue;
  }
  const oracle = argv.includes('--oracle');
  const end = oracle
    ? Math.round((Math.max(c.onset + 0.06, c.lastOnset + 0.03) + DEFAULT_CORE_CONFIG.analysisSec) * sr)
    : Math.round(chord.analysisEnd * sr);
  const len = Math.round(DEFAULT_CORE_CONFIG.analysisSec * sr);
  const spec = computeSpectrum(x.subarray(end - len, end), sr);
  const prepared = prepareVerification(spec, requireVoicing(c.expectedId));
  const partners: PreparedVerification[] = [];
  if (c.kind === 'clean') {
    for (const [p, q] of KEY_PAIRS) {
      if (c.expectedId === p) partners.push(prepareVerification(spec, requireVoicing(q)));
      if (c.expectedId === q) partners.push(prepareVerification(spec, requireVoicing(p)));
    }
  }
  items.push({ clip: c, prepared, partners });
}
console.log(`prepared ${items.length} clips`);

function score(t: Partial<VerifyThresholds>) {
  const r = { clean: 0, cleanMatch: 0, cleanReject: 0, strict: 0, strictFm: 0, dbl: 0, dblFm: 0, noise: 0, noiseFm: 0, pair: 0, pairFm: 0 };
  for (const it of items) {
    const v = it.prepared ? decideVerification(it.prepared, t).verdict : null;
    const m = v === 'match';
    const c = it.clip;
    if (c.kind === 'clean') {
      r.clean++;
      if (m) r.cleanMatch++;
      if (v === 'close' || v === 'not-yet') r.cleanReject++;
      for (const p of it.partners) {
        r.pair++;
        if (decideVerification(p, t).verdict === 'match') r.pairFm++;
      }
    } else if (c.kind === 'error') {
      if (c.doublingOnly) {
        r.dbl++;
        if (m) r.dblFm++;
      } else {
        r.strict++;
        if (m) r.strictFm++;
      }
    } else {
      r.noise++;
      if (m) r.noiseFm++;
    }
  }
  return r;
}

const fmt = (n: number, d: number) => `${((100 * n) / Math.max(1, d)).toFixed(1)}%`;
const grid: Array<Partial<VerifyThresholds>> = [];
for (const present of [0.02, 0.03, 0.04])
  for (const presentLow of [0, 0.002, 0.003, 0.004, 0.006, 0.008])
    for (const mistakeLow of [0.015, 0.02, 0.03])
      for (const maskedUniqueness of [0.3, 0.4, 0.5])
        grid.push({ present, presentLow, mistakeLow, maskedUniqueness });

const rows = grid.map((t) => ({ t, r: score(t) }));
rows.sort((a, b) => b.r.cleanMatch - a.r.cleanMatch);
console.log('baseline', JSON.stringify(score({})), JSON.stringify(DEFAULT_THRESHOLDS));
let bestFm = Infinity;
for (const { t, r } of [...rows].sort((a, b) => b.r.cleanMatch - a.r.cleanMatch)) {
  const fm = r.strictFm + r.pairFm + r.noiseFm;
  if (fm >= bestFm) continue;
  bestFm = fm;
  console.log(
    `FRONTIER clean ${fmt(r.cleanMatch, r.clean)} reject ${fmt(r.cleanReject, r.clean)} strictFM ${fmt(r.strictFm, r.strict)} pairFM ${fmt(r.pairFm, r.pair)} dblFM ${fmt(r.dblFm, r.dbl)} noiseFM ${r.noiseFm} ${JSON.stringify(t)}`,
  );
}

if (argv.includes('--dist')) {
  const { truthMidis } = await import('./corpus');
  const T: number[][] = [];
  const F: number[][] = [];
  for (const it of items) {
    if (!it.prepared || (it.clip.kind !== 'clean' && it.clip.kind !== 'error')) continue;
    const truth = truthMidis(it.clip);
    for (const se of it.prepared.strings) {
      if (se.expectedMidi === null || !se.expected || se.detectability < 0.4) continue;
      const row = [se.detectability, se.expected.evidence, se.expected.evidenceLow];
      (truth[se.string] === se.expectedMidi ? T : F).push(row);
    }
  }
  const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))]!.toFixed(4);
  for (const [name, rows] of [['present', T], ['absent', F]] as const) {
    console.log(name, rows.length, 'ev p5/p50/p95', q(rows.map((r) => r[1]!), 0.05), q(rows.map((r) => r[1]!), 0.5), q(rows.map((r) => r[1]!), 0.95), 'low p5/p10/p50/p95', q(rows.map((r) => r[2]!), 0.05), q(rows.map((r) => r[2]!), 0.1), q(rows.map((r) => r[2]!), 0.5), q(rows.map((r) => r[2]!), 0.95));
  }
  const absEvHigh = F.filter((r) => r[1]! >= 0.02);
  console.log('absent with ev>=0.02:', absEvHigh.length, absEvHigh.map((r) => `${r[0]!.toFixed(2)}/${r[1]!.toFixed(3)}/${r[2]!.toFixed(4)}`).join(' '));
  const presLowLow = T.filter((r) => r[2]! < 0.004 && r[1]! >= 0.02);
  console.log('present with low<0.004 & ev>=0.02:', presLowLow.length, 'of', T.filter((r) => r[1]! >= 0.02).length);
}

