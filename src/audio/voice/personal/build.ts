/**
 * Builds one root of the learner's own-guitar voice from a recorded pluck, in the browser
 * (docs/adr/0019-personal-model-and-voice.md). A port of scripts/audio/build-guitar-samples.ts (ADR 0018), minus
 * the AAC step, plus loop selection (a home recording has no authored loop):
 *
 *   1. find the pick attack and trim to it (2 ms pre-roll, short fade-in);
 *   2. measure the steady-state pitch with the app's YIN (median over 0.15–0.9 s) → tuneCents, divided out at
 *      playback exactly as for the Martin roots; a pluck more than 60 cents from the asked note is rejected;
 *   3. choose a loop in the decay tail: a whole number of periods, start and length picked by correlation so the seam
 *      is smooth; measure the natural decay rate before it;
 *   4. extend the note to its baked length by repeating the loop with that decay (the loop is first flattened by
 *      the same decay, so it does not flutter), then a 60 ms cosine fade;
 *   5. normalise loudness: RMS over the first 0.4 s equal to the synth's (so voices switch at equal loudness), peaks
 *      kept ≤ −1 dBFS with the shortfall carried as a playback gain;
 *   6. pitch check: resample at the runtime playbackRate for every note this root may play (±3 semitones) and
 *      measure again; any note more than 3 cents out rejects the root.
 * Pure and deterministic.
 */
import { detectPitch } from '../../mic/yin';
import { renderPluck } from '../../synth';
import { midiToFrequency } from '../../../domain/pitch';
import { PERSONAL_MAX_SHIFT, PERSONAL_RANGE } from './plan';

export const PEAK_CEILING = 0.89; // −1 dBFS
export const RMS_WINDOW_SEC = 0.4;
export const FADE_OUT_SEC = 0.06;
export const PITCH_TOLERANCE_CENTS = 3;
/** A pluck further than this from the asked note is the wrong note (or badly out of tune). */
export const WRONG_NOTE_CENTS = 60;
/** Baked length per register, as the Martin roots: low strings ring longest. */
export const bakedLengthFor = (midi: number): number => (midi < 48 ? 5 : midi < 62 ? 4.2 : 3.6);
/** Shortest usable recording after the attack, seconds. */
export const MIN_RECORDED_SEC = 1.2;

export interface BuiltRoot {
  midi: number;
  sampleRate: number;
  /** Baked mono PCM, loudness-normalised, peaks ≤ PEAK_CEILING. */
  samples: Float32Array;
  /** Measured tuning of `samples` relative to `midi`, cents (positive = sharp). */
  tuneCents: number;
  /** Linear playback gain (≥ 1 only when the peak ceiling forced a lower level). */
  gain: number;
  durationSec: number;
  /** Loop used for the extension, samples into `samples`. */
  loopStart: number;
  loopEnd: number;
  /** Natural decay measured before the loop, dB/s. */
  decayDbPerSec: number;
  /** Recorded length after the attack, seconds. */
  recordedSec: number;
  /** Measured pitch error at the runtime rate, per MIDI note this root may play. */
  pitchCheck: { midi: number; cents: number }[];
}

export type BuildRejection =
  | { reason: 'too-quiet' }
  | { reason: 'clipped' }
  | { reason: 'too-short' }
  | { reason: 'no-pitch' }
  | { reason: 'wrong-note'; heardMidi: number | null; cents: number | null }
  | { reason: 'pitch-check'; worst: { midi: number; cents: number } };

export type BuildResult = { ok: true; root: BuiltRoot } | ({ ok: false } & BuildRejection);

const cents = (f: number, ref: number): number => 1200 * Math.log2(f / ref);
const dbToGain = (db: number): number => Math.pow(10, db / 20);

export function rmsRange(x: Float32Array, from: number, to: number): number {
  let s = 0;
  const a = Math.max(0, from);
  const b = Math.min(x.length, to);
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return b > a ? Math.sqrt(s / (b - a)) : 0;
}

function peakOf(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]!));
  return p;
}

/**
 * Index of the pick attack (minus a 2 ms pre-roll) in a recording that may start with silence: walking back from
 * the loudest peak, the first sample of that attack reaching 10% of it. -1 when the recording is too quiet.
 */
export function findPluckOnset(x: Float32Array, sr: number, minPeak = 0.01): number {
  const n = x.length;
  let peak = 0;
  let at = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(x[i]!);
    if (a > peak) {
      peak = a;
      at = i;
    }
  }
  if (peak < minPeak) return -1;
  const level = peak * 0.1;
  let first = at;
  // Walk back from the peak to the first sample of this attack above 10% (the attack rises within ~20 ms).
  const limit = Math.max(0, at - Math.round(0.05 * sr));
  for (let i = at; i >= limit; i--) if (Math.abs(x[i]!) >= level) first = i;
  return Math.max(0, first - Math.round(0.002 * sr));
}

/** Median YIN pitch over [t0, t1] s, searching ±25% around `nominal`; null when too few confident frames. */
export function medianPitch(x: Float32Array, sr: number, nominal: number, t0: number, t1: number): number | null {
  const frame = 4096;
  const hop = 1024;
  const found: number[] = [];
  for (let i = Math.round(t0 * sr); i + frame <= Math.min(x.length, Math.round(t1 * sr)); i += hop) {
    const est = detectPitch(x.subarray(i, i + frame), sr, {
      minFrequency: nominal * 0.8,
      maxFrequency: nominal * 1.25,
      silenceRms: 0.0005,
      threshold: 0.2,
    });
    if (est.kind === 'pitched' && est.frequency !== null && est.confidence > 0.8) found.push(est.frequency);
  }
  if (found.length < 5) return null;
  found.sort((a, b) => a - b);
  return found[Math.floor(found.length / 2)]!;
}

/** Whatever note YIN hears over 0.15–0.6 s (wide search), for a calm "that sounded like …" message. */
function heardNote(x: Float32Array, sr: number): { midi: number; cents: number } | null {
  const frame = 4096;
  const fs: number[] = [];
  for (let i = Math.round(0.15 * sr); i + frame <= Math.min(x.length, Math.round(0.6 * sr)); i += 2048) {
    const est = detectPitch(x.subarray(i, i + frame), sr, { minFrequency: 70, maxFrequency: 1400, silenceRms: 0.0005, threshold: 0.15 });
    if (est.kind === 'pitched' && est.frequency !== null) fs.push(est.frequency);
  }
  if (fs.length < 2) return null;
  fs.sort((a, b) => a - b);
  const f = fs[Math.floor(fs.length / 2)]!;
  const exact = 69 + 12 * Math.log2(f / 440);
  const midi = Math.round(exact);
  return { midi, cents: (exact - midi) * 100 };
}

/** Least-squares decay slope (dB/s) of the RMS envelope between t0 and t1. */
export function decaySlope(x: Float32Array, sr: number, t0: number, t1: number, win: number): number {
  const pts: [number, number][] = [];
  for (let i = Math.round(t0 * sr); i + win <= Math.round(t1 * sr); i += Math.max(1, Math.round(win / 2))) {
    const r = rmsRange(x, i, i + win);
    if (r > 0) pts.push([(i + win / 2) / sr, 20 * Math.log10(r)]);
  }
  if (pts.length < 2) return -6;
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [t, d] of pts) {
    num += (t - mx) * (d - my);
    den += (t - mx) * (t - mx);
  }
  return den > 0 ? num / den : -6;
}

/**
 * Loop in the decay tail: length a whole number of periods (≥ ~120 ms), start within the last usable 0.6 s; both
 * refined (±3 samples on the length) by maximising the normalised correlation of one period across the seam.
 */
export function chooseLoop(x: Float32Array, sr: number, f0: number, usableEnd: number): { start: number; end: number; score: number } {
  const period = sr / f0;
  const periods = Math.max(2, Math.ceil(0.12 * f0));
  const L0 = Math.round(periods * period);
  const w = Math.max(16, Math.round(period));
  const searchFrom = Math.max(Math.round(0.4 * sr), usableEnd - Math.round(0.6 * sr) - L0);
  const searchTo = usableEnd - L0 - w - 1;
  let best = { start: Math.max(0, searchTo), end: Math.max(0, searchTo) + L0, score: -Infinity };
  const step = Math.max(1, Math.round(period / 8));
  for (let s = searchFrom; s <= searchTo; s += step) {
    for (let L = L0 - 3; L <= L0 + 3; L++) {
      if (s + L + w >= x.length) continue;
      let ab = 0;
      let aa = 0;
      let bb = 0;
      for (let k = 0; k < w; k++) {
        const a = x[s + k]!;
        const b = x[s + L + k]!;
        ab += a * b;
        aa += a * a;
        bb += b * b;
      }
      const score = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : -1;
      if (score > best.score) best = { start: s, end: s + L, score };
    }
  }
  return best;
}

/** Linear-interpolation resampler, a stand-in for AudioBufferSourceNode.playbackRate. */
export function resampleLinear(x: Float32Array, rate: number, seconds: number, sr: number): Float32Array {
  const n = Math.max(0, Math.min(Math.round(seconds * sr), Math.floor((x.length - 2) / rate)));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * rate;
    const k = Math.floor(p);
    const f = p - k;
    out[i] = x[k]! * (1 - f) + x[k + 1]! * f;
  }
  return out;
}

let synthReference: number | null = null;
/** RMS of the synth voice over the loudness window, averaged over the range (as ADR 0018's makeup gain). */
export function synthReferenceRms(): number {
  if (synthReference !== null) return synthReference;
  const sr = 44100;
  let sum = 0;
  let n = 0;
  for (let m = PERSONAL_RANGE[0]; m <= PERSONAL_RANGE[1]; m += 4) {
    const s = renderPluck(midiToFrequency(m), sr, 0.5, { seed: 1 });
    sum += rmsRange(s, 0, Math.round(RMS_WINDOW_SEC * sr));
    n++;
  }
  synthReference = sum / n;
  return synthReference;
}

/** playbackRate that turns a root (measured tuneCents) into exactly `midi`. */
export function personalRate(root: { midi: number; tuneCents: number }, midi: number): number {
  return Math.pow(2, (midi - root.midi) / 12 - root.tuneCents / 1200);
}

export interface BuildOptions {
  /** Notes to pitch-check (default: every note within ±PERSONAL_MAX_SHIFT in range). */
  checkMidis?: readonly number[];
}

/** Build one personal root from a recording of the asked note `midi`. */
export function buildPersonalRoot(recording: Float32Array, sr: number, midi: number, opts: BuildOptions = {}): BuildResult {
  const onset = findPluckOnset(recording, sr);
  if (onset < 0) return { ok: false, reason: 'too-quiet' };
  let clipped = 0;
  for (let i = 0; i < recording.length; i++) if (Math.abs(recording[i]!) >= 0.999) clipped++;
  if (clipped > Math.max(8, recording.length * 0.0005)) return { ok: false, reason: 'clipped' };
  const x = recording.slice(onset);
  const fade = Math.max(1, Math.round(0.0005 * sr));
  for (let i = 0; i < Math.min(fade, x.length); i++) x[i] = x[i]! * (i / fade);
  const recordedSec = x.length / sr;
  if (recordedSec < MIN_RECORDED_SEC) return { ok: false, reason: 'too-short' };

  // Pitch.
  const nominal = midiToFrequency(midi);
  const f = medianPitch(x, sr, nominal, 0.15, Math.min(0.9, recordedSec - 0.1));
  if (f === null) {
    const heard = heardNote(x, sr);
    return heard ? { ok: false, reason: 'wrong-note', heardMidi: heard.midi, cents: heard.cents } : { ok: false, reason: 'no-pitch' };
  }
  const tune = cents(f, nominal);
  if (Math.abs(tune) > WRONG_NOTE_CENTS) {
    const exact = 69 + 12 * Math.log2(f / 440);
    return { ok: false, reason: 'wrong-note', heardMidi: Math.round(exact), cents: (exact - Math.round(exact)) * 100 };
  }

  // Usable end: where the envelope falls 45 dB under its opening level, or the end of the recording.
  const win = Math.max(Math.round(0.03 * sr), Math.round((3 * sr) / nominal));
  const opening = rmsRange(x, 0, Math.round(0.1 * sr));
  let usableEnd = x.length - win;
  for (let i = Math.round(0.5 * sr); i + win < x.length; i += win) {
    if (rmsRange(x, i, i + win) < opening * dbToGain(-45)) {
      usableEnd = i;
      break;
    }
  }
  if (usableEnd / sr < 0.9) return { ok: false, reason: 'too-short' };
  const loop = chooseLoop(x, sr, f, usableEnd);
  const ls = loop.start;
  const L = loop.end - loop.start;
  const raw = decaySlope(x, sr, Math.max(0.3, ls / sr - 1.0), ls / sr, win);
  const slope = Math.min(-3, Math.max(-36, raw));

  // Extend.
  const total = Math.round(bakedLengthFor(midi) * sr);
  const y = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (i < ls) {
      y[i] = x[i]!;
      continue;
    }
    const j = ls + ((i - ls) % L);
    const flat = x[j]! / dbToGain((slope * (j - ls)) / sr);
    y[i] = flat * dbToGain((slope * (i - ls)) / sr);
  }
  const fadeOut = Math.round(FADE_OUT_SEC * sr);
  for (let k = 0; k < fadeOut; k++) {
    const i = total - fadeOut + k;
    y[i] = y[i]! * 0.5 * (1 + Math.cos((Math.PI * (k + 1)) / fadeOut));
  }
  y[total - 1] = 0;

  // Loudness.
  const target = synthReferenceRms();
  const r = rmsRange(y, 0, Math.round(RMS_WINDOW_SEC * sr));
  let g = r > 0 ? target / r : 1;
  let gain = 1;
  const p = peakOf(y) * g;
  if (p > PEAK_CEILING) {
    gain = p / PEAK_CEILING;
    g /= gain;
  }
  for (let i = 0; i < total; i++) y[i] = y[i]! * g;

  // Re-measure the baked root (the source of truth at playback), then check every note it may play.
  const fb = medianPitch(y, sr, nominal, 0.15, 0.9);
  if (fb === null) return { ok: false, reason: 'no-pitch' };
  const tuneCents = Math.round(cents(fb, nominal) * 100) / 100;
  const checkMidis =
    opts.checkMidis ??
    Array.from({ length: 2 * PERSONAL_MAX_SHIFT + 1 }, (_, k) => midi - PERSONAL_MAX_SHIFT + k).filter((m) => m >= PERSONAL_RANGE[0] && m <= PERSONAL_RANGE[1]);
  const pitchCheck: { midi: number; cents: number }[] = [];
  for (const m of checkMidis) {
    const rate = personalRate({ midi, tuneCents }, m);
    const z = resampleLinear(y, rate, 1.2, sr);
    const fm = medianPitch(z, sr, midiToFrequency(m), 0.15, Math.min(0.9, z.length / sr - 0.1));
    const c = fm === null ? Infinity : Math.round(cents(fm, midiToFrequency(m)) * 100) / 100;
    pitchCheck.push({ midi: m, cents: c });
  }
  const worst = pitchCheck.reduce((w, q) => (Math.abs(q.cents) > Math.abs(w.cents) ? q : w), { midi, cents: 0 });
  if (Math.abs(worst.cents) > PITCH_TOLERANCE_CENTS) return { ok: false, reason: 'pitch-check', worst };

  return {
    ok: true,
    root: {
      midi,
      sampleRate: sr,
      samples: y,
      tuneCents,
      gain: Math.round(gain * 1e4) / 1e4,
      durationSec: total / sr,
      loopStart: ls,
      loopEnd: loop.end,
      decayDbPerSec: Math.round(slope * 10) / 10,
      recordedSec: Math.round(recordedSec * 100) / 100,
      pitchCheck,
    },
  };
}

/** Calm, plain-language redo message for a rejected pluck. */
export function rejectionMessage(r: BuildRejection, asked: string, nameOf: (midi: number) => string): string {
  switch (r.reason) {
    case 'too-quiet':
      return `I didn't hear ${asked} clearly. Pluck it a little firmer, close to the mic.`;
    case 'clipped':
      return 'That was loud enough to distort. Pluck a little softer, or move the mic back.';
    case 'too-short':
      return 'Let the note ring for about three seconds without touching the string.';
    case 'no-pitch':
      return `I couldn't hold a steady pitch there. Pluck ${asked} once and let it ring.`;
    case 'wrong-note':
      return r.heardMidi !== null ? `That sounded like ${nameOf(r.heardMidi)}. Let's try ${asked} again.` : `Let's try ${asked} again.`;
    case 'pitch-check':
      return `That one wobbled in pitch (${r.worst.cents.toFixed(1)} cents). Let's record ${asked} once more.`;
  }
}
