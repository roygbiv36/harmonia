/**
 * Listening evidence: renders old (Karplus–Strong synth) vs new (recorded Martin HD-28 samples)
 * strums and single plucks as mono 22.05 kHz WAVs in docs/audio/compare/, and prints a spectral
 * analysis for docs/audio/README.md.
 *
 *   npx vite-node scripts/audio/render-compare.ts -- <work-dir>
 *
 * The new voice is rendered from the SHIPPED .m4a files, decoded with macOS afconvert and trimmed
 * like the browser loader. Both voices go through the same plan (planStrum / planString, including
 * strum velocities), note envelope, master volume and an approximation of the engine's limiter, so
 * the only difference is the voice. Stereo spread is not represented (mono files).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getVoicing } from '../../src/catalog';
import { DEFAULT_VOLUME, LIMITER_SETTINGS, NOTE_RELEASE_SEC, SAMPLE_RELEASE_SEC } from '../../src/audio/engine';
import { amplitudeSpectrum } from '../../src/audio/listen/fft';
import { planString, planStrum } from '../../src/audio/strum';
import { PluckCache } from '../../src/audio/synth';
import type { ScheduledNote } from '../../src/audio/types';
import { GUITAR_SAMPLES } from '../../src/audio/voice/guitarSamples.generated';
import { pickRoot, playbackRateFor } from '../../src/audio/voice/sampleMap';
import { trimToOnset } from '../../src/audio/voice/trim';
import { readWav, writeWav16 } from './wav';

declare const process: { argv: string[]; exit(code: number): never };

const workDir = process.argv.slice(2).filter((a) => a !== '--')[0];
if (!workDir) {
  console.error('usage: vite-node scripts/audio/render-compare.ts -- <work-dir>');
  process.exit(2);
}
mkdirSync(workDir, { recursive: true });
const OUT = 'docs/audio/compare';
mkdirSync(OUT, { recursive: true });
const SR = 44100;
const OUT_SR = 22050;

// --- voices ----------------------------------------------------------------------------------

const decoded = new Map<number, Float32Array>();
for (const r of GUITAR_SAMPLES.roots) {
  const wav = `${workDir}/${r.file}.wav`;
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEF32@44100', `public/audio/guitar/${r.file}`, wav], { stdio: 'pipe' });
  const w = readWav(readFileSync(wav));
  if (w.sampleRate !== SR) throw new Error(`unexpected rate ${w.sampleRate}`);
  decoded.set(r.midi, trimToOnset(w.samples, SR));
}
const synth = new PluckCache();

interface Source {
  data: Float32Array;
  rate: number;
  gain: number;
  release: number;
}
function sourceFor(midi: number, voice: 'old' | 'new'): Source {
  if (voice === 'old') return { data: synth.get(midi, SR), rate: 1, gain: 1, release: NOTE_RELEASE_SEC };
  const root = pickRoot(GUITAR_SAMPLES, midi)!;
  return { data: decoded.get(root.midi)!, rate: playbackRateFor(root, midi), gain: GUITAR_SAMPLES.makeupGain, release: SAMPLE_RELEASE_SEC };
}

/** Mix notes the way WebAudioOutput schedules them (envelope, velocity, rate), then master + limiter. */
function render(notes: ScheduledNote[], seconds: number, voice: 'old' | 'new'): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (const n of notes) {
    const s = sourceFor(n.midi, voice);
    const level = Math.min(1, n.gain * (n.velocity ?? 1)) * s.gain;
    const playable = s.data.length / SR / s.rate;
    const end = Math.max(0.02, Math.min(n.duration, playable - s.release));
    const i0 = Math.round(n.startTime * SR);
    const len = Math.round((end + s.release) * SR);
    for (let i = 0; i < len && i0 + i < out.length; i++) {
      const p = i * s.rate;
      const k = Math.floor(p);
      if (k + 1 >= s.data.length) break;
      const x = s.data[k]! + (s.data[k + 1]! - s.data[k]!) * (p - k);
      const t = i / SR;
      const env = t <= end ? 1 : Math.max(0, 1 - (t - end) / s.release);
      out[i0 + i] = out[i0 + i]! + x * level * env;
    }
  }
  // Master volume and a feed-forward peak limiter approximating the DynamicsCompressorNode settings.
  const thr = Math.pow(10, LIMITER_SETTINGS.threshold / 20);
  const att = Math.exp(-1 / (LIMITER_SETTINGS.attack * SR));
  const rel = Math.exp(-1 / (LIMITER_SETTINGS.release * SR));
  let envl = 0;
  for (let i = 0; i < out.length; i++) {
    const x = out[i]! * DEFAULT_VOLUME;
    const a = Math.abs(x);
    envl = a > envl ? att * envl + (1 - att) * a : rel * envl + (1 - rel) * a;
    let g = 1;
    if (envl > thr) {
      const overDb = 20 * Math.log10(envl / thr);
      g = Math.pow(10, -(overDb * (1 - 1 / LIMITER_SETTINGS.ratio)) / 20);
    }
    out[i] = x * g;
  }
  return out;
}

/** 2:1 decimation with a 63-tap windowed-sinc low-pass at 10 kHz. */
function toOutRate(x: Float32Array): Float32Array {
  const taps = 63;
  const fc = 10000 / SR;
  const h: number[] = [];
  let sum = 0;
  for (let k = 0; k < taps; k++) {
    const m = k - (taps - 1) / 2;
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * k) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * k) / (taps - 1));
    h.push(sinc * w);
    sum += sinc * w;
  }
  const y = new Float32Array(Math.floor(x.length / 2));
  for (let i = 0; i < y.length; i++) {
    let acc = 0;
    for (let k = 0; k < taps; k++) {
      const j = 2 * i + k - (taps - 1) / 2;
      if (j >= 0 && j < x.length) acc += x[j]! * h[k]!;
    }
    y[i] = acc / sum;
  }
  return y;
}

// --- analysis --------------------------------------------------------------------------------

function rmsDb(x: Float32Array, a: number, b: number): number {
  let s = 0;
  const i0 = Math.max(0, Math.round(a * SR));
  const i1 = Math.min(x.length, Math.round(b * SR));
  for (let i = i0; i < i1; i++) s += x[i]! * x[i]!;
  return 10 * Math.log10(s / Math.max(1, i1 - i0) + 1e-20);
}

/** Power spectrum (Hann, zero-padded) of x[a..b] seconds. */
function power(x: Float32Array, a: number, b: number, n = 16384): Float64Array {
  const seg = x.subarray(Math.round(a * SR), Math.min(x.length, Math.round(b * SR)));
  const frame = new Float32Array(n);
  frame.set(seg.subarray(0, n));
  const amp = amplitudeSpectrum(frame, n);
  const p = new Float64Array(amp.length);
  for (let i = 0; i < amp.length; i++) p[i] = amp[i]! * amp[i]!;
  return p;
}
const binHz = (n: number) => SR / n;
function bandShareDb(p: Float64Array, lo: number, hi: number, n = 16384): number {
  let band = 0;
  let total = 0;
  for (let i = 1; i < p.length; i++) {
    const f = i * binHz(n);
    if (f < 40 || f > 10000) continue;
    total += p[i]!;
    if (f >= lo && f < hi) band += p[i]!;
  }
  return 10 * Math.log10(band / total + 1e-20);
}
function centroid(p: Float64Array, n = 16384): number {
  let num = 0;
  let den = 0;
  for (let i = 1; i < p.length; i++) {
    const f = i * binHz(n);
    if (f < 40 || f > 10000) continue;
    num += f * p[i]!;
    den += p[i]!;
  }
  return num / den;
}
/** Least-squares decay rate (dB/s) of 20 ms RMS frames between a and b seconds. */
function decayDbPerSec(x: Float32Array, a: number, b: number): number {
  const pts: [number, number][] = [];
  for (let t = a; t + 0.02 <= b; t += 0.02) pts.push([t + 0.01, rmsDb(x, t, t + 0.02)]);
  const mx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
  const my = pts.reduce((s, q) => s + q[1], 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const [t, d] of pts) {
    num += (t - mx) * (d - my);
    den += (t - mx) ** 2;
  }
  return num / den;
}
/** Time from onset to the 2 ms RMS envelope peak, ms. */
function attackMs(x: Float32Array, t0: number): number {
  let best = -Infinity;
  let at = t0;
  for (let t = t0; t < t0 + 0.2; t += 0.0005) {
    const d = rmsDb(x, t, t + 0.002);
    if (d > best) {
      best = d;
      at = t;
    }
  }
  return (at - t0) * 1000;
}

// --- clips -----------------------------------------------------------------------------------

const START = 0.05;
const chords: [string, string][] = [
  ['em', 'em-open'],
  ['em7', 'em7-open'],
  ['g', 'g-open'],
  ['c', 'c-open'],
  ['d', 'd-open'],
];
const plucks: [string, string, number][] = [
  ['pluck-e2', 'em-open', 0], // open low E, 82 Hz
  ['pluck-g3', 'em-open', 3], // open G string, 196 Hz
  ['pluck-c4', 'c-open', 4], // B string fret 1, 262 Hz
];

/** Strongest frequency between 60 Hz and 90% of the lowest note's fundamental (body/air, not a string partial). */
function subFundamental(p: Float64Array, lowestHz: number, n = 16384): { hz: number; shareDb: number } {
  let best = 0;
  let at = 0;
  let band = 0;
  let total = 0;
  for (let i = 1; i < p.length; i++) {
    const f = i * binHz(n);
    if (f < 40 || f > 10000) continue;
    total += p[i]!;
    if (f >= 60 && f < 0.9 * lowestHz) {
      band += p[i]!;
      if (p[i]! > best) {
        best = p[i]!;
        at = f;
      }
    }
  }
  return { hz: at, shareDb: 10 * Math.log10(band / total + 1e-20) };
}

const lines: string[] = [];
const row = (name: string, voice: string, x: Float32Array, notes: ScheduledNote[]) => {
  const t0 = notes[0]!.startTime;
  const early = power(x, t0, t0 + 0.03, 2048);
  const late = power(x, t0 + 0.6, t0 + 0.9, 16384);
  const body = power(x, t0, t0 + 1.2);
  lines.push(
    [
      name.padEnd(9),
      voice.padEnd(4),
      notes.length === 1 ? `attack ${attackMs(x, t0).toFixed(1).padStart(5)} ms` : 'attack    (strum)',
      `>4k first30ms ${bandShareDb(early, 4000, 10000, 2048).toFixed(1).padStart(6)} dB`,
      `centroid 0-30ms ${centroid(early, 2048).toFixed(0).padStart(5)} Hz`,
      `0.6-0.9s ${centroid(late).toFixed(0).padStart(5)} Hz`,
      (() => {
        const lowest = 440 * Math.pow(2, (Math.min(...notes.map((q) => q.midi)) - 69) / 12);
        const sub = subFundamental(body, lowest);
        return `below f0 (60-${(0.9 * lowest).toFixed(0)} Hz) ${sub.shareDb.toFixed(1).padStart(6)} dB, peak ${sub.hz.toFixed(0)} Hz`;
      })(),
      `decay 0.3-1.4s ${decayDbPerSec(x, t0 + 0.3, t0 + 1.4).toFixed(1).padStart(6)} dB/s`,
    ].join(' | '),
  );
};

let bytes = 0;
for (const [name, id] of chords) {
  const v = getVoicing(id)!;
  const notes = planStrum(v, START);
  for (const voice of ['old', 'new'] as const) {
    const x = render(notes, 2.4, voice);
    row(name, voice, x, notes);
    const wav = writeWav16(toOutRate(x), OUT_SR);
    bytes += wav.length;
    writeFileSync(`${OUT}/${name}-${voice}.wav`, wav);
  }
}
for (const [name, id, string] of plucks) {
  const notes = planString(getVoicing(id)!, string, START);
  for (const voice of ['old', 'new'] as const) {
    const x = render(notes, 2.0, voice);
    row(name, voice, x, notes);
    const wav = writeWav16(toOutRate(x), OUT_SR);
    bytes += wav.length;
    writeFileSync(`${OUT}/${name}-${voice}.wav`, wav);
  }
}
console.log(lines.join('\n'));
console.log(`\n${bytes} bytes of WAV in ${OUT}`);
