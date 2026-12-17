/**
 * Deterministic test fixtures for the listening engine (synthetic audio only; used by unit tests and
 * scripts, never by the app at runtime).
 */
import { renderGuitar, strumNotes, type RenderOptions, type StringNote } from './synthetic';

export interface StrumFixture {
  samples: Float32Array;
  sampleRate: number;
  /** First and last string attack times, seconds from the start of the clip. */
  onset: number;
  lastOnset: number;
}

export interface StrumFixtureOptions {
  sampleRate?: number;
  seed?: number;
  model?: RenderOptions['model'];
  spread?: number;
  direction?: 'down' | 'up';
  /** Global detune applied to every string, cents. */
  detuneCents?: number;
  noise?: RenderOptions['noise'];
  phoneEq?: boolean;
  durationSec?: number;
  start?: number;
  /** Strings (0 = low E) that are touched but not fretted cleanly: a short dead thud. */
  deadStrings?: readonly number[];
}

/** Render a strum of `frets` (null = not played) with clean, repeatable settings. */
export function renderStrum(frets: readonly (number | null)[], o: StrumFixtureOptions = {}): StrumFixture {
  const sampleRate = o.sampleRate ?? 48000;
  const start = o.start ?? 0.1;
  const order = frets.map((f, i) => (f === null ? -1 : i)).filter((i) => i >= 0);
  if ((o.direction ?? 'down') === 'up') order.reverse();
  const notes: StringNote[] = strumNotes({
    frets,
    start,
    direction: o.direction ?? 'down',
    spread: o.spread ?? 0.012,
    detuneCents: o.detuneCents ?? 0,
  }).map((n, i) => (o.deadStrings?.includes(order[i]!) ? { ...n, dead: true } : n));
  const samples = renderGuitar(notes, {
    sampleRate,
    durationSec: o.durationSec ?? 0.8,
    seed: o.seed ?? 7,
    model: o.model ?? 'ks',
    body: true,
    phoneEq: o.phoneEq ?? false,
    noise: o.noise ?? null,
    peak: 0.4,
  });
  const starts = notes.map((n) => n.start);
  return { samples, sampleRate, onset: Math.min(...starts), lastOnset: Math.max(...starts) };
}

/** The analysis window the streaming core would use for this strum (0.17 s after settling). */
export function analysisWindow(f: StrumFixture, seconds = 0.17): Float32Array {
  const t = Math.max(f.onset + 0.06, f.lastOnset + 0.03);
  const a = Math.round(t * f.sampleRate);
  return f.samples.slice(a, a + Math.round(seconds * f.sampleRate));
}
