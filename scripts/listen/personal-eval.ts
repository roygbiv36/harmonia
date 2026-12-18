/**
 * End-to-end SYNTHETIC check of the personal chord model (docs/adr/0019-personal-model-and-voice.md).
 *
 *   npx vite-node scripts/listen/personal-eval.ts
 *   npx vite-node scripts/listen/personal-eval.ts -- --out docs/testing/PERSONAL_MODEL_SYNTHETIC.md --chords all
 *   options: --seed N  --strums N (calibration strums per chord, default 8)  --clean N (eval clean per chord)
 *            --chords islands|all
 *
 * A fixed synthetic "owner guitar" stands in for the learner's instrument: one modal-synthesis guitar with fixed
 * per-string timbre and body resonances, 12 cents flat, heard through one fixed phone-like microphone EQ in one
 * fixed room (reverb and noise floor). Per strum only the playing varies (velocity, spread, direction, small
 * detune). Calibration follows the app's own plan and rules (personal/collect.ts): N strums per chord through the
 * real ListenerCore with features on, outliers rejected by the DSP, muted brushes and deliberate wrong shapes as
 * 'other'. The model is trained with the app's own trainer. Then fresh clips of the same guitar (new seeds: clean
 * strums, the corpus's error types, taps and noise) are streamed through ListenerCore twice, DSP only and fused,
 * and the verdicts compared.
 *
 * SYNTHETIC audio is not a real guitar. This shows what the method does on a consistent instrument; it does not
 * measure a real learner's guitar. The real measurement is the held-out score the app shows after calibration.
 */
import { writeFileSync } from 'node:fs';
import { getVoicing } from '../../src/catalog';
import { VOICINGS } from '../../src/catalog/voicings';
import type { Voicing } from '../../src/domain/types';
import { mulberry32 } from '../../src/audio/synth';
import { nearNeighbors } from '../../src/audio/listen/chord';
import { ListenerCore, type CoreConfig } from '../../src/audio/listen/core';
import { highpass, lowpass, makeNoise, OPEN_MIDI, peaking, renderGuitar, reverb, rmsOf, uniform, type StringNote } from '../../src/audio/listen/synthetic';
import type { ChordEvent, ListenEvent } from '../../src/audio/listen/types';
import { calibrationPlan, judgeCalibrationStrum, ISLAND_CHORDS } from '../../src/audio/listen/personal/collect';
import { personalModelLabel, type PersonalModel } from '../../src/audio/listen/personal/model';
import { trainPersonalModel, type LabeledExample } from '../../src/audio/listen/personal/train';

declare const process: { argv: string[]; exit(code: number): never };

const args = process.argv.slice(2).filter((a) => a !== '--');
const get = (k: string): string | undefined => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const SEED = Number(get('--seed') ?? 20261218);
const STRUMS = Number(get('--strums') ?? 8);
const CLEAN = Number(get('--clean') ?? 12);
const ALL = (get('--chords') ?? 'all') === 'all';
const OUT = get('--out') ?? null;
const FUSION = { disagreeOnOther: args.includes('--disagree-other'), blockWeak: args.includes('--block-weak') };
const SR = 48000;
const BLOCK = 1024;

// ------------------------------------------------------------------ the fixed "owner guitar", mic and room
interface Room {
  name: string;
  phone: boolean;
  /** Phone mic high-pass corner, Hz. */
  hp: number;
  snrDb: number;
  reverb: { mix: number; decaySec: number } | null;
}
const OWNER = {
  detuneCents: -12,
  pick: [0.13, 0.14, 0.15, 0.15, 0.16, 0.17],
  brightness: [0.45, 0.5, 0.55, 0.6, 0.62, 0.66],
  decay: [3.6, 3.3, 3.0, 2.6, 2.3, 2.1],
  inharmonicity: [1.2e-4, 1e-4, 8e-5, 6e-5, 5e-5, 4e-5],
  body: [
    [104, 4, 6],
    [212, 3, 5],
    [415, 2, -4],
    [2900, 1.5, 2.5],
  ] as const,
};
const OWNER_ROOM: Room = { name: 'owner room, phone mic', phone: true, hp: 125, snrDb: 30, reverb: { mix: 0.16, decaySec: 0.9 } };
const OTHER_ROOM: Room = { name: 'different room and mic (noisier, more reverberant, steeper bass cut)', phone: true, hp: 160, snrDb: 16, reverb: { mix: 0.3, decaySec: 1.4 } };

function ownerStrum(frets: readonly (number | null)[], dead: readonly number[], rand: () => number, start: number): StringNote[] {
  const strings = frets.flatMap((f, s) => (f === null ? [] : [s]));
  const up = rand() < 0.35;
  if (up) strings.reverse();
  const spread = uniform(rand, 0.008, 0.03);
  const base = uniform(rand, 0.55, 1);
  const detune = OWNER.detuneCents + uniform(rand, -3, 3);
  let t = start;
  return strings.map((s, i) => {
    if (i > 0) t += spread * uniform(rand, 0.75, 1.25);
    return {
      midi: OPEN_MIDI[s]! + frets[s]! + detune / 100,
      start: t,
      velocity: Math.min(1, base * Math.pow(10, ((rand() + rand() - 1) * 3 + (up ? (s - 2.5) * 1.0 : 0)) / 20)),
      detuneCents: uniform(rand, -4, 4),
      pickPosition: OWNER.pick[s]! + uniform(rand, -0.01, 0.01),
      brightness: OWNER.brightness[s]! + uniform(rand, -0.05, 0.05),
      decay: OWNER.decay[s]!,
      inharmonicity: OWNER.inharmonicity[s]!,
      dead: dead.includes(s),
    };
  });
}

function render(notes: StringNote[], seed: number, room: Room, opts: { noiseOnly?: boolean } = {}): Float32Array {
  const x = renderGuitar(notes, { sampleRate: SR, durationSec: 1.1, seed, model: 'modal', body: false, reverb: null, phoneEq: false, noise: null, peak: 0.5 });
  for (const [f, q, g] of OWNER.body) peaking(x, SR, f, q, g);
  if (room.reverb) reverb(x, SR, room.reverb.mix, room.reverb.decaySec);
  if (room.phone) {
    highpass(x, SR, room.hp);
    highpass(x, SR, room.hp);
    peaking(x, SR, 3200, 1, 3.5);
    lowpass(x, SR, 7000);
  }
  const rand = mulberry32(seed ^ 0x77);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!));
  const level = Math.pow(10, uniform(rand, -20, -6) / 20);
  if (peak > 0) for (let i = 0; i < x.length; i++) x[i] = (x[i]! * level) / peak;
  const sig = opts.noiseOnly ? level * 0.15 : rmsOf(x, Math.round(0.3 * SR), Math.round(0.9 * SR));
  const noise = makeNoise('room', x.length, SR, rand);
  const amp = sig / Math.pow(10, room.snrDb / 20);
  for (let i = 0; i < x.length; i++) x[i] = x[i]! + noise[i]! * amp;
  if (opts.noiseOnly) {
    // A knock: a short broadband burst so the onset detector fires.
    const at = Math.round(0.3 * SR);
    for (let i = 0; i < 0.01 * SR; i++) x[at + i] = x[at + i]! + (rand() * 2 - 1) * level * Math.exp(-i / (0.002 * SR));
  }
  return x;
}

function listen(x: Float32Array, expected: Voicing | null, config: Partial<CoreConfig>): ChordEvent | null {
  const events: ListenEvent[] = [];
  const core = new ListenerCore({ sampleRate: SR, onEvent: (e) => events.push(e), config: { identify: 'off', ...config } });
  core.setExpectation(expected);
  for (let i = 0; i < x.length; i += BLOCK) core.push(x.subarray(i, i + BLOCK), 3 + i / SR);
  return events.find((e): e is ChordEvent => e.type === 'chord' && e.kind === 'strum') ?? events.find((e): e is ChordEvent => e.type === 'chord') ?? null;
}

// ------------------------------------------------------------------ calibration
const rand = mulberry32(SEED);
const plan = calibrationPlan({ all: ALL, strumsPerChord: STRUMS });
const examples: LabeledExample[] = [];
const rejected: Record<string, number> = {};
let attempts = 0;
for (const step of plan) {
  let kept = 0;
  let tries = 0;
  while (kept < step.count && tries < step.count * 3) {
    tries++;
    attempts++;
    let x: Float32Array;
    if (step.kind === 'muted') {
      // Brush across strings the fretting hand mutes: a percussive, nearly pitchless strum.
      x = render(ownerStrum([0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5], rand, 0.3), Math.floor(rand() * 2 ** 31), OWNER_ROOM);
    } else {
      x = render(ownerStrum(step.voicing!.frets, [], rand, 0.3), Math.floor(rand() * 2 ** 31), OWNER_ROOM);
    }
    const e = listen(x, step.voicing, { emitFeatures: true, personal: null });
    if (!e) {
      rejected['no-onset'] = (rejected['no-onset'] ?? 0) + 1;
      continue;
    }
    const j = judgeCalibrationStrum(e, step);
    if (!j.keep) {
      rejected[j.reason] = (rejected[j.reason] ?? 0) + 1;
      continue;
    }
    examples.push({ features: e.features!, label: step.label });
    kept++;
  }
}
const t0 = performance.now();
const { model, metrics } = trainPersonalModel(examples, { seed: SEED });
const trainMs = performance.now() - t0;

// ------------------------------------------------------------------ evaluation clips (fresh seeds)
type Kind = 'clean' | 'error' | 'tap' | 'noise';
interface Clip {
  kind: Kind;
  expected: Voicing;
  frets: (number | null)[];
  dead: number[];
  /** True when the played notes keep the expected pitch classes and bass (a lost doubling, not a learner error). */
  doublingOnly: boolean;
  type: string;
}
const evalRand = mulberry32(SEED ^ 0xe7a1);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(evalRand() * xs.length)]!;
const chordIds = ALL ? VOICINGS.map((v) => v.id) : [...ISLAND_CHORDS];
const pcKey = (frets: readonly (number | null)[], dead: readonly number[] = []): string => {
  const m = frets.flatMap((f, s) => (f === null || dead.includes(s) ? [] : [OPEN_MIDI[s]! + f]));
  return `${[...new Set(m.map((x) => x % 12))].sort((a, b) => a - b).join(',')}/${Math.min(...m)}`;
};
const clips: Clip[] = [];
for (const id of chordIds) {
  const v = getVoicing(id)!;
  const frets = [...v.frets];
  const sounding = frets.flatMap((f, s) => (f === null ? [] : [s]));
  for (let i = 0; i < CLEAN; i++) clips.push({ kind: 'clean', expected: v, frets, dead: [], doublingOnly: false, type: 'clean' });
  const err = (type: string, actual: (number | null)[], dead: number[] = []): void => {
    clips.push({ kind: 'error', expected: v, frets: actual, dead, doublingOnly: pcKey(actual, dead) === pcKey(frets), type });
  };
  for (let i = 0; i < 2; i++) {
    const s = pick(sounding);
    const a = [...frets];
    a[s] = a[s] === 0 ? 1 : evalRand() < 0.5 ? a[s]! - 1 : a[s]! + 1;
    err('wrong-fret', a);
  }
  const ns = nearNeighbors(v);
  if (ns.length) err('neighbor', [...pick(ns).frets]);
  {
    const s = pick(sounding);
    const a = [...frets];
    a[s] = null;
    err('muted-string', a);
  }
  const mutedStrings = frets.flatMap((f, s) => (f === null ? [s] : []));
  if (mutedStrings.length) {
    const a = [...frets];
    a[pick(mutedStrings)] = 0;
    err('extra-open', a);
  }
  err('dead-string', frets, [pick(sounding)]);
}
for (let i = 0; i < 30; i++) {
  const v = getVoicing(pick(chordIds))!;
  clips.push({ kind: i % 2 ? 'tap' : 'noise', expected: v, frets: [null, null, null, null, null, null], dead: [], doublingOnly: false, type: i % 2 ? 'tap' : 'noise' });
}

interface Tally {
  n: number;
  match: number;
  uncertain: number;
  other: number;
  none: number;
}
const tally = (): Tally => ({ n: 0, match: 0, uncertain: 0, other: 0, none: 0 });
function add(t: Tally, e: ChordEvent | null): void {
  t.n++;
  if (!e || e.verdict === null) t.none++;
  else if (e.verdict === 'match') t.match++;
  else if (e.verdict === 'uncertain') t.uncertain++;
  else t.other++;
}

function evaluate(room: Room): Record<string, { dsp: Tally; fused: Tally }> {
  const out: Record<string, { dsp: Tally; fused: Tally }> = {};
  const r = mulberry32(SEED ^ 0xbeef ^ room.snrDb);
  for (const c of clips) {
    const seed = Math.floor(r() * 2 ** 31);
    let x: Float32Array;
    if (c.kind === 'noise') x = render([], seed, room, { noiseOnly: true });
    else if (c.kind === 'tap') x = render(ownerStrum([0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5], r, 0.3), seed, room);
    else x = render(ownerStrum(c.frets, c.dead, r, 0.3), seed, room);
    const key = c.kind === 'error' ? (c.doublingOnly ? 'error (doubling only)' : 'error (chord-changing)') : c.kind;
    const keys = [key, ...(c.kind === 'error' && !c.doublingOnly ? [`  ${c.type}`] : [])];
    const dsp = listen(x, c.expected, { personal: null });
    const fused = listen(x, c.expected, { personal: model, fusion: FUSION });
    if (process.argv.includes('--debug') && c.kind === 'error' && !c.doublingOnly && fused?.verdict === 'match')
      console.error('FALSE MATCH', room.name, c.type, c.expected.id, JSON.stringify(c.frets), 'dsp', dsp?.verdict, JSON.stringify(fused.personal), JSON.stringify(dsp?.perString.map((q) => [q.status, q.reason, +q.confidence.toFixed(2), q.heardMidi])));
    for (const k of keys) {
      out[k] ??= { dsp: tally(), fused: tally() };
      add(out[k]!.dsp, dsp);
      add(out[k]!.fused, fused);
    }
  }
  return out;
}

const pct = (a: number, n: number): string => (n ? `${((100 * a) / n).toFixed(1)}%` : '—');
function table(res: Record<string, { dsp: Tally; fused: Tally }>): string[] {
  const lines = [
    '| Clips | N | DSP only: match / uncertain / rejected | DSP + personal: match / uncertain / rejected |',
    '|---|---|---|---|',
  ];
  const order = ['clean', 'error (chord-changing)', ...Object.keys(res).filter((k) => k.startsWith('  ')).sort(), 'error (doubling only)', 'tap', 'noise'];
  for (const k of order) {
    const v = res[k];
    if (!v) continue;
    const f = (t: Tally): string => `${pct(t.match, t.n)} / ${pct(t.uncertain, t.n)} / ${pct(t.other + t.none, t.n)}`;
    lines.push(`| ${k.startsWith('  ') ? `↳ ${k.trim()}` : k} | ${v.dsp.n} | ${f(v.dsp)} | ${f(v.fused)} |`);
  }
  return lines;
}
function headline(res: Record<string, { dsp: Tally; fused: Tally }>): string[] {
  const c = res['clean']!;
  const e = res['error (chord-changing)']!;
  const tn = (res['tap']?.dsp.n ?? 0) + (res['noise']?.dsp.n ?? 0);
  const tm = (t: 'dsp' | 'fused'): number => (res['tap']?.[t].match ?? 0) + (res['noise']?.[t].match ?? 0);
  return [
    `| Metric | DSP only | DSP + personal model | Change |`,
    `|---|---|---|---|`,
    `| Clean strums matched | ${pct(c.dsp.match, c.dsp.n)} | ${pct(c.fused.match, c.fused.n)} | ${((100 * (c.fused.match - c.dsp.match)) / c.dsp.n).toFixed(1)} pts |`,
    `| Clean strums uncertain ("strum again") | ${pct(c.dsp.uncertain, c.dsp.n)} | ${pct(c.fused.uncertain, c.fused.n)} | ${((100 * (c.fused.uncertain - c.dsp.uncertain)) / c.dsp.n).toFixed(1)} pts |`,
    `| Clean strums wrongly rejected (close / not-yet) | ${pct(c.dsp.other + c.dsp.none, c.dsp.n)} | ${pct(c.fused.other + c.fused.none, c.fused.n)} | |`,
    `| False matches on chord-changing mistakes | ${pct(e.dsp.match, e.dsp.n)} (${e.dsp.match}/${e.dsp.n}) | ${pct(e.fused.match, e.fused.n)} (${e.fused.match}/${e.fused.n}) | |`,
    `| False matches on taps and noise | ${pct(tm('dsp'), tn)} | ${pct(tm('fused'), tn)} | |`,
  ];
}

const own = evaluate(OWNER_ROOM);
const other = evaluate(OTHER_ROOM);
const kb = (JSON.stringify(model).length / 1024).toFixed(1);
const report = [
  '## Synthetic end-to-end result (generated by scripts/listen/personal-eval.ts)',
  '',
  `SYNTHETIC: a fixed modal-synthesis "owner guitar", not a real instrument. Seed ${SEED}; ${ALL ? 'all 21 chords' : 'the 11 island chords'}; ${STRUMS} calibration strums per chord.`,
  '',
  `- Calibration: ${examples.length} strums kept of ${attempts} heard (rejected: ${Object.entries(rejected).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}).`,
  `- Training: ${metrics.trainExamples} training examples, ${metrics.epochs} epochs, ${trainMs.toFixed(0)} ms in Node on this machine; model ${kb} KiB as JSON.`,
  `- Held-out (what the app would show): "${personalModelLabel(model)}".`,
  `  Chord accuracy ${pct(metrics.chordAccuracy * metrics.heldOutChords, metrics.heldOutChords)}, accept rate at the threshold ${pct(metrics.acceptRate * metrics.heldOutChords, metrics.heldOutChords)}, held-out false-accept ${pct(metrics.falseAcceptRate * metrics.heldOut, metrics.heldOut)}; temperature ${model.temperature.toFixed(2)}, accept threshold ${model.acceptThreshold.toFixed(3)}; NLL ${metrics.nllBefore.toFixed(3)} → ${metrics.nllAfter.toFixed(3)}.`,
  '',
  `### Same guitar, same mic, same room (${OWNER_ROOM.name}); ${clips.length} fresh clips`,
  '',
  ...headline(own),
  '',
  ...table(own),
  '',
  `### Same guitar, ${OTHER_ROOM.name}`,
  '',
  ...headline(other),
  '',
  ...table(other),
  '',
];
console.log(report.join('\n'));
if (OUT) writeFileSync(OUT, `${report.join('\n')}\n`);
export type { PersonalModel };
