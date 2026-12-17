/**
 * Listening engine evaluation on the deterministic SYNTHETIC corpus (scripts/listen/corpus.ts).
 *
 *   npx vite-node scripts/listen/evaluate.ts                 # test split, seed 20261217
 *   npx vite-node scripts/listen/evaluate.ts -- --dev        # tuning split, seed 101
 *   npx vite-node scripts/listen/evaluate.ts -- --out docs/testing/LISTENING_SYNTHETIC_RESULTS.md
 *   options: --seed N  --clean N (per voicing)  --errors N (per type)  --noise N  --plucks N
 *
 * Every clip is streamed through the real ListenerCore in 1024-sample blocks (as the AudioWorklet
 * delivers them): onset detection, strum/pluck, analysis scheduling, verification and
 * identification all run exactly as in the app. Nothing is oracle-timed.
 *
 * SYNTHETIC audio is not a real guitar. These numbers bound the method; they do not measure
 * real-world accuracy (docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { requireVoicing } from '../../src/catalog';
import { VOICINGS } from '../../src/catalog/voicings';
import { nearNeighbors, stringMidis } from '../../src/audio/listen/chord';
import { ListenerCore } from '../../src/audio/listen/core';
import type { ChordEvent, ListenEvent, NoteEvent, OnsetEvent } from '../../src/audio/listen/types';
import { KEY_PAIRS } from './pairs';
import { DEFAULT_CORPUS, generateCorpus, renderClip, truthMidis, type ClipSpec, type CorpusOptions } from './corpus';

declare const process: { argv: string[]; exit(code: number): never };

const BLOCK = 1024;

interface Args {
  corpus: CorpusOptions;
  out: string | null;
  split: 'test' | 'dev';
}

function parseArgs(argv: string[]): Args {
  const a = argv.slice(2).filter((x) => x !== '--');
  const get = (k: string): string | undefined => {
    const i = a.indexOf(k);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const dev = a.includes('--dev');
  const num = (k: string, d: number): number => (get(k) !== undefined ? Number(get(k)) : d);
  return {
    split: dev ? 'dev' : 'test',
    out: get('--out') ?? null,
    corpus: {
      seed: num('--seed', dev ? 101 : DEFAULT_CORPUS.seed),
      cleanPerVoicing: num('--clean', DEFAULT_CORPUS.cleanPerVoicing),
      errorsPerType: num('--errors', DEFAULT_CORPUS.errorsPerType),
      noiseClips: num('--noise', DEFAULT_CORPUS.noiseClips),
      pluckClips: num('--plucks', DEFAULT_CORPUS.pluckClips),
      durationSec: DEFAULT_CORPUS.durationSec,
    },
  };
}

interface Run {
  events: ListenEvent[];
  wallMs: number;
}

function stream(x: Float32Array, sr: number, setup: (c: ListenerCore) => void): Run {
  const events: ListenEvent[] = [];
  const core = new ListenerCore({ sampleRate: sr, onEvent: (e) => events.push(e) });
  setup(core);
  const t0 = performance.now();
  for (let i = 0; i < x.length; i += BLOCK) core.push(x.subarray(i, Math.min(x.length, i + BLOCK)), i / sr);
  return { events, wallMs: performance.now() - t0 };
}

const onsetsOf = (r: Run) => r.events.filter((e): e is OnsetEvent => e.type === 'onset');
const chordsOf = (r: Run) => r.events.filter((e): e is ChordEvent => e.type === 'chord');
const notesOf = (r: Run) => r.events.filter((e): e is NoteEvent => e.type === 'note');

const pct = (n: number, d: number): string => (d === 0 ? '—' : `${((100 * n) / d).toFixed(1)}%`);
function quantile(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}
const f0 = (x: number): string => (Number.isFinite(x) ? x.toFixed(0) : '—');
const f1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '—');

function speedTag(c: ClipSpec): string {
  return c.tags.find((t) => t === 'fast' || t === 'medium-spread' || t === 'slow') ?? '?';
}

const SHORT: Record<string, string> = Object.fromEntries(
  VOICINGS.map((v) => [v.id, v.id.replace('-open', '').replace('dfs-', 'd/f#-').replace('gb', 'g/b')]),
);

function main(): void {
  const args = parseArgs(process.argv);
  const clips = generateCorpus(args.corpus);
  const lines: string[] = [];
  const log = (s = ''): void => {
    lines.push(s);
    console.log(s);
  };
  const started = performance.now();

  // ---------- accumulators ----------
  const verdictsClean = { match: 0, close: 0, 'not-yet': 0, uncertain: 0, none: 0 };
  const perVoicing = new Map<string, { n: number; match: number; uncertain: number; wrong: number }>();
  const fm = {
    strict: { n: 0, match: 0 },
    doubling: { n: 0, match: 0 },
    noise: { n: 0, match: 0, identified: 0, chordEvents: 0 },
  };
  const byErrorType = new Map<string, { n: number; match: number; caught: number; uncertain: number }>();
  const strings = { tp: 0, fp: 0, fn: 0, uncertainOnWrong: 0, uncertainOnRight: 0, rightStrings: 0, heardCorrect: 0, wrongNoteCalls: 0 };
  const latencyAll: number[] = [];
  const latencyAfterLast: number[] = [];
  const latencyBySpeed = new Map<string, number[]>();
  const computeVerify: number[] = [];
  const computeIdentifyAll: number[] = [];
  let wallTotal = 0;
  let audioTotal = 0;
  const onsetStats = { strums: 0, detected: 0, extra: 0, kindOk: 0, timing: [] as number[], plucks: 0, pluckDetected: 0, pluckKindOk: 0 };
  const noteStats = { n: 0, midiOk: 0, centsErr: [] as number[] };
  const confusion = new Map<string, Map<string, number>>();
  const idSubset = { n: 0, correct: 0, unknown: 0, wrong: 0 };
  const idAll = { n: 0, correct: 0, unknown: 0, wrong: 0 };
  const pairStats = new Map<string, { n: number; falseMatch: number; idCorrect: number; idUnknown: number; idWrong: number; selfMatch: number }>();

  const firstChord = (r: Run): ChordEvent | undefined => chordsOf(r)[0];

  for (const [ci, c] of clips.entries()) {
    const x = renderClip(c);
    const sr = c.render.sampleRate;
    audioTotal += x.length / sr;
    const expected = c.expectedId ? requireVoicing(c.expectedId) : null;

    // ----- pass A: verify against the expectation (identification over its neighbours) -----
    const a = stream(x, sr, (core) => core.setExpectation(c.kind === 'pluck' ? null : expected));
    wallTotal += a.wallMs;
    const onsets = onsetsOf(a);
    const chord = firstChord(a);
    if (chord && c.kind !== 'pluck') computeVerify.push(chord.computeMs);

    if (c.kind === 'clean' || c.kind === 'error') {
      onsetStats.strums++;
      const hit = onsets.find((o) => o.time > c.onset - 0.05 && o.time < c.lastOnset + 0.1);
      if (hit) {
        onsetStats.detected++;
        onsetStats.timing.push((hit.time - c.onset) * 1000);
        if (hit.kind === 'strum' || c.notes.length === 1) onsetStats.kindOk++;
      }
      onsetStats.extra += Math.max(0, onsets.length - 1);
      if (chord) {
        const lat = (chord.analysisEnd - c.onset) * 1000 + chord.computeMs;
        latencyAll.push(lat);
        latencyAfterLast.push((chord.analysisEnd - c.lastOnset) * 1000 + chord.computeMs);
        const k = speedTag(c);
        latencyBySpeed.set(k, [...(latencyBySpeed.get(k) ?? []), lat]);
      }
    }
    if (c.kind === 'pluck') {
      onsetStats.plucks++;
      const hit = onsets.find((o) => Math.abs(o.time - c.onset) < 0.05);
      if (hit) {
        onsetStats.pluckDetected++;
        if (hit.kind === 'pluck') onsetStats.pluckKindOk++;
      }
      const note = notesOf(a)[0];
      const n0 = c.notes[0]!;
      const exact = n0.midi + (n0.detuneCents ?? 0) / 100;
      if (note) {
        noteStats.n++;
        if (note.midi === Math.round(exact)) noteStats.midiOk++;
        noteStats.centsErr.push(Math.abs(note.midi + note.cents / 100 - exact) * 100);
      }
      continue;
    }

    const verdict = chord?.verdict ?? null;
    if (c.kind === 'clean') {
      if (!chord || verdict === null) verdictsClean.none++;
      else verdictsClean[verdict]++;
      const pv = perVoicing.get(c.expectedId!) ?? { n: 0, match: 0, uncertain: 0, wrong: 0 };
      pv.n++;
      if (verdict === 'match') pv.match++;
      else if (verdict === 'uncertain' || verdict === null) pv.uncertain++;
      else pv.wrong++;
      perVoicing.set(c.expectedId!, pv);
    }
    if (c.kind === 'error') {
      const bucket = c.doublingOnly ? fm.doubling : fm.strict;
      bucket.n++;
      if (verdict === 'match') bucket.match++;
      const t = c.error!.type + (c.doublingOnly ? ' (doubling only)' : '');
      const be = byErrorType.get(t) ?? { n: 0, match: 0, caught: 0, uncertain: 0 };
      be.n++;
      if (verdict === 'match') be.match++;
      else if (verdict === 'close' || verdict === 'not-yet') be.caught++;
      else be.uncertain++;
      byErrorType.set(t, be);
    }
    if (c.kind === 'noise' || c.kind === 'tap') {
      fm.noise.n++;
      if (chordsOf(a).length) fm.noise.chordEvents++;
      if (chordsOf(a).some((e) => e.verdict === 'match')) fm.noise.match++;
    }

    // Per-string error detection (clean + error clips with a verdict).
    if (expected && chord && chord.perString.length === 6 && (c.kind === 'clean' || c.kind === 'error')) {
      const exp = stringMidis(expected);
      const truth = truthMidis(c);
      chord.perString.forEach((s, i) => {
        const wrong = truth[i] !== exp[i];
        const flagged = s.status === 'missing' || s.status === 'wrong-note';
        if (wrong && flagged) strings.tp++;
        if (!wrong && flagged) strings.fp++;
        if (wrong && !flagged) strings.fn++;
        if (wrong && s.status === 'uncertain') strings.uncertainOnWrong++;
        if (!wrong) {
          strings.rightStrings++;
          if (s.status === 'uncertain') strings.uncertainOnRight++;
        }
        if (s.status === 'wrong-note') {
          strings.wrongNoteCalls++;
          if (wrong && s.heardMidi === truth[i]) strings.heardCorrect++;
        }
      });
    }

    // Neighbour-subset identification (pool = expectation + its neighbours). The right answer is the
    // played catalog voicing when it is in the pool, otherwise 'unknown'.
    if (chord?.identified && expected) {
      const pool = new Set([expected.id, ...nearNeighbors(expected).map((v) => v.id)]);
      const answer = c.actualId && pool.has(c.actualId) ? c.actualId : 'unknown';
      const best = chord.identified.best;
      idSubset.n++;
      if (best === answer) idSubset.correct++;
      else if (best === 'unknown') idSubset.unknown++;
      else idSubset.wrong++;
    }

    // ----- pass B: identification over the whole catalog (no expectation) -----
    if (c.kind === 'clean' || c.kind === 'noise' || c.kind === 'tap' || (c.kind === 'error' && c.actualId)) {
      const b = stream(x, sr, (core) => core.setExpectation(null));
      const bc = firstChord(b);
      const truthId = c.kind === 'noise' || c.kind === 'tap' ? 'noise' : c.actualId!;
      const pred = bc?.identified?.best ?? 'unknown';
      if (bc) computeIdentifyAll.push(bc.computeMs);
      const row = confusion.get(truthId) ?? new Map<string, number>();
      row.set(pred, (row.get(pred) ?? 0) + 1);
      confusion.set(truthId, row);
      if (truthId === 'noise') {
        if (pred !== 'unknown') fm.noise.identified++;
      } else {
        idAll.n++;
        if (pred === truthId) idAll.correct++;
        else if (pred === 'unknown') idAll.unknown++;
        else idAll.wrong++;
      }
    }

    // ----- pass C: key pairs (clean clips only): expect the partner; identify within the pair -----
    if (c.kind === 'clean') {
      for (const [p, q] of KEY_PAIRS) {
        if (c.expectedId !== p && c.expectedId !== q) continue;
        const partner = c.expectedId === p ? q : p;
        const key = `${p} / ${q}`;
        const ps = pairStats.get(key) ?? { n: 0, falseMatch: 0, idCorrect: 0, idUnknown: 0, idWrong: 0, selfMatch: 0 };
        const r = stream(x, sr, (core) => {
          core.setExpectation(requireVoicing(partner));
          core.setCandidates([p, q]);
        });
        const rc = firstChord(r);
        ps.n++;
        if (rc?.verdict === 'match') ps.falseMatch++;
        if (verdict === 'match') ps.selfMatch++;
        const best = rc?.identified?.best ?? 'unknown';
        if (best === c.expectedId) ps.idCorrect++;
        else if (best === 'unknown') ps.idUnknown++;
        else ps.idWrong++;
        pairStats.set(key, ps);
      }
    }
    if (ci % 100 === 99) console.error(`  … ${ci + 1}/${clips.length} clips`);
  }

  // ---------- report ----------
  const cleanN = Object.values(verdictsClean).reduce((s, v) => s + v, 0);
  const totalErr = fm.strict.n + fm.doubling.n;
  log(`**SYNTHETIC AUDIO ONLY.** Karplus–Strong and modal-synthesis guitars with noise, reverb and phone-mic EQ. Real-guitar accuracy is NOT measured here.`);
  log();
  log(`- Split: **${args.split}** · corpus seed **${args.corpus.seed}** · ${clips.length} clips (${cleanN} clean, ${totalErr} error, ${fm.noise.n} noise/tap, ${onsetStats.plucks} single notes)`);
  log(`- Engine: streaming ListenerCore, ${BLOCK}-sample blocks, default thresholds; no oracle timing.`);
  log(`- Evaluation wall time: ${(((performance.now() - started) / 1000) | 0)} s`);
  log();
  log(`### Headline`);
  log();
  log(`| Metric | Value |`);
  log(`|---|---|`);
  log(`| **False match on errors that change the chord** (pitch-class set or bass) | **${pct(fm.strict.match, fm.strict.n)}** (${fm.strict.match}/${fm.strict.n}) |`);
  log(`| False match on doubling-only errors (an octave/unison doubling missing, chord unchanged) | ${pct(fm.doubling.match, fm.doubling.n)} (${fm.doubling.match}/${fm.doubling.n}) |`);
  log(`| False match on noise / percussive taps | ${pct(fm.noise.match, fm.noise.n)} (${fm.noise.match}/${fm.noise.n}) |`);
  const emPair = pairStats.get('em-open / em7-open');
  if (emPair) log(`| **Em ↔ Em7**: false match when the other is expected | **${pct(emPair.falseMatch, emPair.n)}** (${emPair.falseMatch}/${emPair.n}) |`);
  if (emPair) log(`| Em ↔ Em7: identification within the pair (correct / unknown / wrong) | ${pct(emPair.idCorrect, emPair.n)} / ${pct(emPair.idUnknown, emPair.n)} / ${pct(emPair.idWrong, emPair.n)} |`);
  log(`| Clean strums verified as match | ${pct(verdictsClean.match, cleanN)} |`);
  log(`| Clean strums uncertain (incl. no verdict) | ${pct(verdictsClean.uncertain + verdictsClean.none, cleanN)} |`);
  log(`| Clean strums wrongly rejected (close / not-yet) | ${pct(verdictsClean.close + verdictsClean['not-yet'], cleanN)} |`);
  log(`| Verdict latency after the first string, p50 / p90 (all strums) | ${f0(quantile(latencyAll, 0.5))} / ${f0(quantile(latencyAll, 0.9))} ms |`);
  log(`| Analysis CPU per strum (verify + neighbour identify), p50 / p95 | ${f1(quantile(computeVerify, 0.5))} / ${f1(quantile(computeVerify, 0.95))} ms |`);
  log();

  log(`### Verification of clean strums`);
  log();
  log(`| Verdict | Share |`);
  log(`|---|---|`);
  for (const k of ['match', 'close', 'not-yet', 'uncertain', 'none'] as const) log(`| ${k === 'none' ? 'no verdict (onset missed)' : k} | ${pct(verdictsClean[k], cleanN)} (${verdictsClean[k]}) |`);
  log();
  log(`Per voicing (clean strums): match / uncertain / wrongly rejected`);
  log();
  log(`| Voicing | Frets | Match | Uncertain | Rejected |`);
  log(`|---|---|---|---|---|`);
  for (const v of VOICINGS) {
    const pv = perVoicing.get(v.id);
    if (!pv) continue;
    log(`| ${v.id} | ${v.frets.map((f) => (f === null ? 'x' : f)).join('')} | ${pct(pv.match, pv.n)} | ${pct(pv.uncertain, pv.n)} | ${pct(pv.wrong, pv.n)} |`);
  }
  log();

  log(`### Errors: false-match rate by mistake type`);
  log();
  log(`"Caught" = verdict close or not-yet. "Uncertain" = the engine declined to judge. "False match" = the mistake was accepted.`);
  log();
  log(`| Mistake | n | False match | Caught | Uncertain |`);
  log(`|---|---|---|---|---|`);
  for (const [t, be] of [...byErrorType.entries()].sort()) log(`| ${t} | ${be.n} | ${pct(be.match, be.n)} | ${pct(be.caught, be.n)} | ${pct(be.uncertain, be.n)} |`);
  log();

  log(`### Per-string error detection (clean + error strums)`);
  log();
  const prec = strings.tp / Math.max(1, strings.tp + strings.fp);
  const rec = strings.tp / Math.max(1, strings.tp + strings.fn);
  log(`| Metric | Value |`);
  log(`|---|---|`);
  log(`| Precision (string flagged missing / wrong-note and really wrong) | ${(100 * prec).toFixed(1)}% (${strings.tp}/${strings.tp + strings.fp}) |`);
  log(`| Recall (wrong strings flagged) | ${(100 * rec).toFixed(1)}% (${strings.tp}/${strings.tp + strings.fn}) |`);
  log(`| Wrong strings left uncertain | ${pct(strings.uncertainOnWrong, strings.tp + strings.fn)} |`);
  log(`| Correct strings left uncertain (mostly masked doublings) | ${pct(strings.uncertainOnRight, strings.rightStrings)} |`);
  log(`| wrong-note calls naming the actually played note | ${pct(strings.heardCorrect, strings.wrongNoteCalls)} |`);
  log();

  log(`### Key pairs`);
  log();
  log(`Clean strums of either chord; verified against the OTHER chord (must not match), and identified with the pair as the candidate set.`);
  log();
  log(`| Pair | n | False match vs partner | Self match | Identify correct | Unknown | Wrong |`);
  log(`|---|---|---|---|---|---|---|`);
  for (const [k, ps] of pairStats) {
    log(`| ${k} | ${ps.n} | ${pct(ps.falseMatch, ps.n)} | ${pct(ps.selfMatch, ps.n)} | ${pct(ps.idCorrect, ps.n)} | ${pct(ps.idUnknown, ps.n)} | ${pct(ps.idWrong, ps.n)} |`);
  }
  log();

  log(`### Identification`);
  log();
  log(`| Candidate set | n | Correct | Unknown | Wrong |`);
  log(`|---|---|---|---|---|`);
  log(`| Expected chord + its catalog neighbours (clean + error strums; answer = played chord if in the set, else unknown) | ${idSubset.n} | ${pct(idSubset.correct, idSubset.n)} | ${pct(idSubset.unknown, idSubset.n)} | ${pct(idSubset.wrong, idSubset.n)} |`);
  log(`| Whole catalog (21 voicings) | ${idAll.n} | ${pct(idAll.correct, idAll.n)} | ${pct(idAll.unknown, idAll.n)} | ${pct(idAll.wrong, idAll.n)} |`);
  log(`| Noise / taps named as a chord (whole catalog) | ${fm.noise.n} | — | — | ${pct(fm.noise.identified, fm.noise.n)} |`);
  log();
  log(`Confusion matrix, whole-catalog identification (rows = played, columns = identified; "?" = unknown):`);
  log();
  const cols = [...VOICINGS.map((v) => v.id), 'unknown'];
  log(`| played \\ heard | ${cols.map((c) => (c === 'unknown' ? '?' : SHORT[c])).join(' | ')} |`);
  log(`|---|${cols.map(() => '---').join('|')}|`);
  for (const r of [...VOICINGS.map((v) => v.id), 'noise']) {
    const row = confusion.get(r);
    if (!row) continue;
    log(`| ${r === 'noise' ? 'noise/tap' : SHORT[r]} | ${cols.map((c) => (row.get(c) ? String(row.get(c)) : '·')).join(' | ')} |`);
  }
  log();

  log(`### Onsets, strum/pluck and single notes`);
  log();
  log(`| Metric | Value |`);
  log(`|---|---|`);
  log(`| Strums detected | ${pct(onsetStats.detected, onsetStats.strums)} |`);
  log(`| Onset time error vs first string, p5 / p50 / p95 | ${f1(quantile(onsetStats.timing, 0.05))} / ${f1(quantile(onsetStats.timing, 0.5))} / ${f1(quantile(onsetStats.timing, 0.95))} ms |`);
  log(`| Extra onset events per strum (re-triggers) | ${(onsetStats.extra / Math.max(1, onsetStats.strums)).toFixed(2)} |`);
  log(`| Strums classified as strum | ${pct(onsetStats.kindOk, onsetStats.detected)} |`);
  log(`| Single notes detected / classified as pluck | ${pct(onsetStats.pluckDetected, onsetStats.plucks)} / ${pct(onsetStats.pluckKindOk, onsetStats.pluckDetected)} |`);
  log(`| Single notes: correct MIDI note | ${pct(noteStats.midiOk, noteStats.n)} (${noteStats.n} reported) |`);
  log(`| Single notes: pitch error p50 / p95 | ${f1(quantile(noteStats.centsErr, 0.5))} / ${f1(quantile(noteStats.centsErr, 0.95))} cents |`);
  log(`| Noise/tap clips producing a chord analysis | ${pct(fm.noise.chordEvents, fm.noise.n)} (verdicts uncertain unless a match is listed above) |`);
  log();

  log(`### Latency and CPU`);
  log();
  log(`Verdict latency = end of the analysed window − first string's true onset + main-thread compute. Audio output/input device latency (typically 10–40 ms on phones) is NOT included.`);
  log();
  log(`| Strum speed | n | p50 | p90 | max | ≤ 250 ms |`);
  log(`|---|---|---|---|---|---|`);
  for (const k of ['fast', 'medium-spread', 'slow']) {
    const xs = latencyBySpeed.get(k) ?? [];
    log(`| ${k} (${k === 'fast' ? '5–15' : k === 'slow' ? '28–40' : '15–28'} ms/string) | ${xs.length} | ${f0(quantile(xs, 0.5))} ms | ${f0(quantile(xs, 0.9))} ms | ${f0(Math.max(...xs))} ms | ${pct(xs.filter((v) => v <= 250).length, xs.length)} |`);
  }
  log(`| all | ${latencyAll.length} | ${f0(quantile(latencyAll, 0.5))} ms | ${f0(quantile(latencyAll, 0.9))} ms | ${f0(Math.max(...latencyAll))} ms | ${pct(latencyAll.filter((v) => v <= 250).length, latencyAll.length)} |`);
  log();
  log(`Measured from the LAST string instead (the strum itself is over): p50 ${f0(quantile(latencyAfterLast, 0.5))} ms, p90 ${f0(quantile(latencyAfterLast, 0.9))} ms, max ${f0(Math.max(...latencyAfterLast))} ms.`);
  log();
  log(`| CPU (this machine, Node, single thread) | p50 | p95 | max |`);
  log(`|---|---|---|---|`);
  log(`| Verify + neighbour identify, per strum | ${f1(quantile(computeVerify, 0.5))} ms | ${f1(quantile(computeVerify, 0.95))} ms | ${f1(Math.max(...computeVerify))} ms |`);
  log(`| Whole-catalog identify, per strum | ${f1(quantile(computeIdentifyAll, 0.5))} ms | ${f1(quantile(computeIdentifyAll, 0.95))} ms | ${f1(Math.max(...computeIdentifyAll))} ms |`);
  log(`| Streaming real-time factor (pass A: onset detection + analyses) | ${((wallTotal / 1000 / audioTotal) * 100).toFixed(1)}% of real time | | |`);

  if (args.out) writeReport(args.out, lines.join('\n'));
}

const BEGIN = '<!-- BEGIN GENERATED: scripts/listen/evaluate.ts -->';
const END = '<!-- END GENERATED -->';

function writeReport(path: string, body: string): void {
  const block = `${BEGIN}\n\n${body}\n\n${END}`;
  if (existsSync(path)) {
    const cur = readFileSync(path, 'utf8');
    const a = cur.indexOf(BEGIN);
    const b = cur.indexOf(END);
    if (a >= 0 && b > a) {
      writeFileSync(path, cur.slice(0, a) + block + cur.slice(b + END.length));
      console.error(`updated generated section of ${path}`);
      return;
    }
  }
  writeFileSync(path, `# Listening engine — SYNTHETIC results\n\n${block}\n`);
  console.error(`wrote ${path}`);
}

main();
