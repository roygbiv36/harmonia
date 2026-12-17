/**
 * Deterministic, seeded SYNTHETIC evaluation corpus for the listening engine.
 *
 * Karplus–Strong and modal synthesis are NOT a real guitar. Results on this corpus say how the
 * engine behaves on plausible, varied, controlled signals; they say nothing final about real
 * instruments (see docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md).
 *
 * Every clip is fully described by a ClipSpec (plain data) and rendered on demand, so the corpus
 * never needs to be stored. Same seed → same specs → same samples.
 */
import { VOICINGS } from '../../src/catalog/voicings';
import type { Voicing } from '../../src/domain/types';
import { mulberry32 } from '../../src/audio/synth';
import { nearNeighbors } from '../../src/audio/listen/chord';
import {
  OPEN_MIDI,
  renderGuitar,
  uniform,
  type NoiseKind,
  type RenderOptions,
  type StringNote,
  type SynthModel,
} from '../../src/audio/listen/synthetic';

export type ErrorType =
  | 'muted-string'
  | 'dead-string'
  | 'wrong-fret'
  | 'extra-open'
  | 'partial-strum'
  | 'neighbor';

export type ClipKind = 'clean' | 'error' | 'noise' | 'tap' | 'pluck';

export interface ClipSpec {
  id: string;
  kind: ClipKind;
  /** Voicing the learner was asked to play (null for noise/tap clips). */
  expectedId: string | null;
  /** What was actually played, per string (null = not sounding). Dead strings are listed separately. */
  actualFrets: (number | null)[];
  /** Strings that were touched but deadened (short thud, no sustained pitch). */
  deadStrings: number[];
  error?: { type: ErrorType; string?: number; detail: string };
  /** True when the error leaves the sounding pitch-class set AND the bass unchanged (only an octave/doubling is lost). */
  doublingOnly?: boolean;
  /** Voicing id actually played when it is a catalog voicing (clean or neighbor), else null. */
  actualId: string | null;
  /** Time of the first string's onset, seconds. */
  onset: number;
  /** Time of the last string's onset, seconds. */
  lastOnset: number;
  notes: StringNote[];
  render: RenderOptions;
  /** Short description of the variation (for confusion analysis). */
  tags: string[];
}

const pick = <T,>(rand: () => number, xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

function soundingStrings(frets: readonly (number | null)[]): number[] {
  return frets.flatMap((f, s) => (f === null ? [] : [s]));
}

function pcSet(frets: readonly (number | null)[], dead: readonly number[] = []): { pcs: string; bass: number | null } {
  const midis = frets.flatMap((f, s) => (f === null || dead.includes(s) ? [] : [OPEN_MIDI[s]! + f]));
  const pcs = [...new Set(midis.map((m) => m % 12))].sort((a, b) => a - b).join(',');
  return { pcs, bass: midis.length ? Math.min(...midis) : null };
}

/** Musically: does the played chord keep the expected pitch classes and bass? */
function isDoublingOnly(expected: readonly (number | null)[], actual: readonly (number | null)[], dead: readonly number[]): boolean {
  const a = pcSet(expected);
  const b = pcSet(actual, dead);
  return a.pcs === b.pcs && a.bass === b.bass;
}

interface Variation {
  model: SynthModel;
  sampleRate: number;
  direction: 'down' | 'up';
  spread: number;
  globalDetune: number;
  body: boolean;
  reverb: { mix: number; decaySec: number } | null;
  phoneEq: boolean;
  noise: { kind: NoiseKind; snrDb: number } | null;
  peak: number;
  tags: string[];
}

function sampleVariation(rand: () => number, opts: { forceClean?: boolean } = {}): Variation {
  const model: SynthModel = rand() < 0.5 ? 'ks' : 'modal';
  const sampleRate = rand() < 0.8 ? 48000 : 44100;
  const direction = rand() < 0.8 ? 'down' : 'up';
  const spread = uniform(rand, 0.005, 0.04);
  const globalDetune = uniform(rand, -30, 30);
  const body = rand() < 0.7;
  const reverbOn = !opts.forceClean && rand() < 0.3;
  const reverb = reverbOn ? { mix: uniform(rand, 0.1, 0.3), decaySec: uniform(rand, 0.6, 1.5) } : null;
  const phoneEq = !opts.forceClean && rand() < 0.4;
  const snrChoice = opts.forceClean ? null : pick(rand, [null, 30, 20, 10] as const);
  const noise = snrChoice === null ? null : { kind: pick(rand, ['white', 'pink', 'room'] as const), snrDb: snrChoice };
  const peak = Math.pow(10, uniform(rand, -26, -3) / 20);
  const tags = [
    model,
    `${sampleRate / 1000}k`,
    direction,
    spread < 0.015 ? 'fast' : spread < 0.028 ? 'medium-spread' : 'slow',
    noise ? `snr${noise.snrDb}` : 'quiet',
    ...(phoneEq ? ['phone'] : []),
    ...(reverb ? ['reverb'] : []),
  ];
  return { model, sampleRate, direction, spread, globalDetune, body, reverb, phoneEq, noise, peak, tags };
}

/** Turn played frets into string notes with per-string variation. */
function strum(
  rand: () => number,
  frets: readonly (number | null)[],
  dead: readonly number[],
  v: Variation,
  start: number,
  order?: number[],
): { notes: StringNote[]; last: number } {
  let strings = order ?? soundingStrings(frets);
  if (!order && v.direction === 'up') strings = [...strings].reverse();
  const notes: StringNote[] = [];
  const baseVel = uniform(rand, 0.5, 1);
  let t = start;
  strings.forEach((s, i) => {
    if (i > 0) t += v.spread * uniform(rand, 0.7, 1.3);
    const f = frets[s]!;
    if (f === null) return;
    const velDb = (rand() + rand() + rand() - 1.5) * 4 + (v.direction === 'up' ? (s - 2.5) * 1.2 : 0);
    notes.push({
      midi: OPEN_MIDI[s]! + f + v.globalDetune / 100,
      start: t,
      velocity: Math.min(1, baseVel * Math.pow(10, velDb / 20)),
      detuneCents: uniform(rand, -10, 10),
      pickPosition: uniform(rand, 0.08, 0.3),
      brightness: uniform(rand, 0.2, 0.9),
      decay: uniform(rand, 1.5, 4) * (s < 3 ? 1.2 : 0.9),
      inharmonicity: s < 3 ? uniform(rand, 4e-5, 1.5e-4) : uniform(rand, 2e-5, 1e-4),
      dead: dead.includes(s),
    });
  });
  return { notes, last: t };
}

function renderOptions(v: Variation, seed: number, durationSec: number): RenderOptions {
  return {
    sampleRate: v.sampleRate,
    durationSec,
    seed,
    model: v.model,
    body: v.body,
    reverb: v.reverb,
    phoneEq: v.phoneEq,
    noise: v.noise,
    peak: v.peak,
  };
}

export { nearNeighbors };

export interface CorpusOptions {
  seed: number;
  /** Clean takes per voicing. */
  cleanPerVoicing: number;
  /** Error takes per voicing per error type. */
  errorsPerType: number;
  /** Noise-only / tap clips. */
  noiseClips: number;
  /** Single-note plucks (for strum/pluck classification). */
  pluckClips: number;
  durationSec?: number;
}

export const DEFAULT_CORPUS: CorpusOptions = {
  seed: 20261217,
  cleanPerVoicing: 24,
  errorsPerType: 3,
  noiseClips: 60,
  pluckClips: 60,
  durationSec: 1.1,
};

/** Generate the corpus specs (cheap: no audio rendered). */
export function generateCorpus(opts: CorpusOptions = DEFAULT_CORPUS): ClipSpec[] {
  const rand = mulberry32(opts.seed);
  const dur = opts.durationSec ?? 1.1;
  const clips: ClipSpec[] = [];
  let n = 0;
  const nextSeed = (): number => (Math.floor(rand() * 2 ** 31) ^ (n++ * 2654435761)) >>> 0;

  const add = (
    kind: ClipKind,
    expected: Voicing | null,
    actualFrets: (number | null)[],
    dead: number[],
    actualId: string | null,
    extra: Partial<ClipSpec>,
    order?: number[],
    variationOverride?: Partial<Variation>,
  ): void => {
    const v = { ...sampleVariation(rand), ...variationOverride };
    const start = uniform(rand, 0.28, 0.34);
    const { notes, last } = strum(rand, actualFrets, dead, v, start, order);
    const seed = nextSeed();
    clips.push({
      id: `${kind}-${expected?.id ?? 'none'}-${clips.length}`,
      kind,
      expectedId: expected?.id ?? null,
      actualFrets,
      deadStrings: dead,
      actualId,
      onset: notes.length ? Math.min(...notes.map((x) => x.start)) : start,
      lastOnset: notes.length ? Math.max(...notes.map((x) => x.start)) : last,
      notes,
      render: renderOptions(v, seed, dur),
      tags: v.tags,
      ...extra,
    });
  };

  for (const voicing of VOICINGS) {
    const frets = [...voicing.frets];
    const sounding = soundingStrings(frets);
    for (let i = 0; i < opts.cleanPerVoicing; i++) add('clean', voicing, frets, [], voicing.id, {});

    for (let i = 0; i < opts.errorsPerType; i++) {
      // One string not sounding at all (not strummed / fully muted).
      {
        const s = pick(rand, sounding);
        const actual = [...frets];
        actual[s] = null;
        add('error', voicing, actual, [], null, {
          error: { type: 'muted-string', string: s, detail: `string ${s} silent` },
          doublingOnly: isDoublingOnly(frets, actual, []),
        });
      }
      // One string deadened by a finger (short thud).
      {
        const s = pick(rand, sounding);
        add('error', voicing, [...frets], [s], null, {
          error: { type: 'dead-string', string: s, detail: `string ${s} dead` },
          doublingOnly: isDoublingOnly(frets, frets, [s]),
        });
      }
      // One wrong fret (adjacent fret on one string).
      {
        const s = pick(rand, sounding);
        const f = frets[s]!;
        const nf = f === 0 ? 1 : rand() < 0.5 ? f - 1 : f + 1;
        const actual = [...frets];
        actual[s] = nf;
        add('error', voicing, actual, [], VOICINGS.find((o) => sameFrets(o.frets, actual))?.id ?? null, {
          error: { type: 'wrong-fret', string: s, detail: `string ${s} fret ${f}→${nf}` },
          doublingOnly: false,
        });
      }
      // An open string ringing where a mute was expected.
      const mutedStrings = frets.flatMap((f, s) => (f === null ? [s] : []));
      if (mutedStrings.length) {
        const s = pick(rand, mutedStrings);
        const actual = [...frets];
        actual[s] = 0;
        add('error', voicing, actual, [], VOICINGS.find((o) => sameFrets(o.frets, actual))?.id ?? null, {
          error: { type: 'extra-open', string: s, detail: `string ${s} open` },
          doublingOnly: isDoublingOnly(frets, actual, []),
        });
      }
      // Sloppy partial strum: miss the lowest or highest one or two sounding strings.
      if (sounding.length >= 4) {
        const missCount = rand() < 0.6 ? 1 : 2;
        const missLow = rand() < 0.5;
        const kept = missLow ? sounding.slice(missCount) : sounding.slice(0, sounding.length - missCount);
        const actual = frets.map((f, s) => (kept.includes(s) ? f : null));
        add('error', voicing, actual, [], VOICINGS.find((o) => sameFrets(o.frets, actual))?.id ?? null, {
          error: { type: 'partial-strum', detail: `missed ${missLow ? 'low' : 'high'} ${missCount}` },
          doublingOnly: isDoublingOnly(frets, actual, []),
        });
      }
      // Played a neighbouring catalog chord instead (e.g. Em7 for Em).
      const neighbors = nearNeighbors(voicing);
      if (neighbors.length) {
        const o = pick(rand, neighbors);
        add('error', voicing, [...o.frets], [], o.id, {
          error: { type: 'neighbor', detail: `played ${o.id}` },
          doublingOnly: isDoublingOnly(frets, [...o.frets], []),
        });
      }
    }
  }

  // Noise-only and percussive taps: there is no chord to match.
  for (let i = 0; i < opts.noiseClips; i++) {
    const v = sampleVariation(rand);
    const seed = nextSeed();
    const tap = i % 2 === 1;
    const kind: NoiseKind = pick(rand, ['white', 'pink', 'room'] as const);
    const start = uniform(rand, 0.28, 0.34);
    clips.push({
      id: `${tap ? 'tap' : 'noise'}-${clips.length}`,
      kind: tap ? 'tap' : 'noise',
      expectedId: pick(rand, VOICINGS).id,
      actualFrets: [null, null, null, null, null, null],
      deadStrings: [],
      actualId: null,
      onset: start,
      lastOnset: start,
      // A tap = all six strings deadened (a percussive hit with almost no pitch).
      notes: tap
        ? strum(rand, [0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5], { ...v, spread: 0.004 }, start).notes
        : [],
      render: {
        ...renderOptions(v, seed, dur),
        noise: { kind, snrDb: tap ? 25 : 0 },
        // Noise-only clips: the "signal" level reference is the peak parameter itself.
        peak: v.peak,
      },
      tags: [tap ? 'tap' : `noise-${kind}`],
    });
  }

  // Single plucked notes on one string (pluck vs strum classification, note events).
  for (let i = 0; i < opts.pluckClips; i++) {
    const v = sampleVariation(rand);
    const s = Math.floor(rand() * 6);
    const fret = Math.floor(rand() * 4);
    const actual: (number | null)[] = [null, null, null, null, null, null];
    actual[s] = fret;
    const start = uniform(rand, 0.28, 0.34);
    const { notes } = strum(rand, actual, [], v, start);
    clips.push({
      id: `pluck-${clips.length}`,
      kind: 'pluck',
      expectedId: null,
      actualFrets: actual,
      deadStrings: [],
      actualId: null,
      onset: start,
      lastOnset: start,
      notes,
      render: renderOptions(v, nextSeed(), dur),
      tags: v.tags,
    });
  }
  return clips;
}

function sameFrets(a: readonly (number | null)[], b: readonly (number | null)[]): boolean {
  for (let i = 0; i < 6; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Render one clip's samples. */
export function renderClip(spec: ClipSpec): Float32Array {
  if (spec.kind === 'noise') {
    // Pure noise: render silence then add noise at an absolute level derived from `peak`.
    const x = renderGuitar([], { ...spec.render, noise: null });
    const rand = mulberry32(spec.render.seed ^ 0x9e3779b9);
    const level = spec.render.peak ?? 0.1;
    const kind = spec.render.noise?.kind ?? 'pink';
    let b0 = 0;
    for (let i = 0; i < x.length; i++) {
      const w = rand() * 2 - 1;
      if (kind === 'white') x[i] = w * level * 0.3;
      else {
        b0 = 0.98 * b0 + 0.2 * w;
        x[i] = b0 * level * 0.5;
      }
    }
    // A short broadband burst (door knock / handling noise) so onsets do fire on some clips.
    const at = Math.round(spec.onset * spec.render.sampleRate);
    for (let i = 0; i < 0.01 * spec.render.sampleRate && at + i < x.length; i++) {
      x[at + i] = x[at + i]! + (rand() * 2 - 1) * level * Math.exp(-i / (0.002 * spec.render.sampleRate));
    }
    return x;
  }
  return renderGuitar(spec.notes, spec.render);
}

/** Ground truth MIDI per string (null = silent or dead). */
export function truthMidis(spec: ClipSpec): (number | null)[] {
  return spec.actualFrets.map((f, s) => (f === null || spec.deadStrings.includes(s) ? null : OPEN_MIDI[s]! + f));
}
