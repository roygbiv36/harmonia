/**
 * Deterministic synthetic guitar renderer for TESTS and the SYNTHETIC evaluation corpus.
 *
 * This is NOT a real guitar. Two simple physical approximations are offered so results are not
 * tuned to a single synthesis model:
 * - 'ks'    Karplus–Strong (the same maths as src/audio/synth.ts: seeded noise excitation,
 *           one-zero loop lowpass, all-pass fractional delay, T60 loop gain) with a variable pick
 *           position. Harmonic partials, no stiffness.
 * - 'modal' Additive decaying partials with string-specific inharmonicity
 *           f_k = k·f0·√((1 + B·k²)/(1 + B)), pick-position comb |sin(π·k·β)|, brightness tilt and
 *           frequency-dependent decay, plus a short pick-noise transient.
 * Post chain (all optional): body resonances, simple Schroeder reverb, phone-microphone EQ
 * (4th-order high-pass ~120 Hz, which strongly attenuates the low-E fundamental, plus a 7 kHz
 * low-pass and a presence bump), additive white/pink/room noise at a given SNR.
 *
 * Everything is seeded (mulberry32), never Math.random, so the same spec renders the same samples.
 * Not used by the app at runtime.
 */
import { midiToFrequency } from '../../domain/pitch';
import { mulberry32 } from '../synth';

export type SynthModel = 'ks' | 'modal';
export type NoiseKind = 'white' | 'pink' | 'room';

export interface StringNote {
  midi: number;
  /** Start time in seconds from the beginning of the clip. */
  start: number;
  /** Linear amplitude scale (≈ 0.2 … 1). */
  velocity: number;
  /** Detune in cents applied to this string (on top of any global detune already in midi). */
  detuneCents?: number;
  /** Pick position along the string, 0.05 … 0.45 (fraction of the string length). */
  pickPosition?: number;
  /** 0 dark … 1 bright. */
  brightness?: number;
  /** T60 decay in seconds. */
  decay?: number;
  /** Inharmonicity coefficient B (modal model only). */
  inharmonicity?: number;
  /**
   * A "dead" string: touched by a finger, so it gives a short damped thud instead of a tone.
   * Decay is forced to ~40–80 ms.
   */
  dead?: boolean;
}

export interface RenderOptions {
  sampleRate: number;
  durationSec: number;
  seed: number;
  model: SynthModel;
  body?: boolean;
  reverb?: { mix: number; decaySec: number } | null;
  phoneEq?: boolean;
  noise?: { kind: NoiseKind; snrDb: number } | null;
  /** Peak level after normalisation (before noise), linear. Default 0.5. */
  peak?: number;
}

/** Inclusive-exclusive seeded uniform helper. */
export function uniform(rand: () => number, lo: number, hi: number): number {
  return lo + (hi - lo) * rand();
}

function renderKs(n: StringNote, sr: number, length: number, rand: () => number, out: Float32Array): void {
  const f0 = midiToFrequency(n.midi) * Math.pow(2, (n.detuneCents ?? 0) / 1200);
  const period = sr / f0;
  if (period < 2) return;
  const brightness = n.brightness ?? 0.5;
  const decay = n.dead ? uniform(rand, 0.04, 0.08) : (n.decay ?? 2.4);
  const s = 0.5 - 0.4 * brightness;
  const N = Math.max(1, Math.floor(period - s - 0.1));
  const frac = period - s - N;
  const apC = (1 - frac) / (1 + frac);
  const loopGain = Math.pow(10, -3 / (decay * f0));
  const line = new Float64Array(N);
  const smooth = 0.25 + 0.75 * brightness;
  let lp = 0;
  for (let i = 0; i < N; i++) {
    lp += smooth * (rand() * 2 - 1 - lp);
    line[i] = lp;
  }
  const pick = Math.max(1, Math.round((n.pickPosition ?? 0.18) * N));
  if (pick < N) for (let i = N - 1; i >= pick; i--) line[i] = line[i]! - line[i - pick]!;
  let mean = 0;
  for (let i = 0; i < N; i++) mean += line[i]!;
  mean /= N;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    line[i] = line[i]! - mean;
    peak = Math.max(peak, Math.abs(line[i]!));
  }
  const g = peak > 0 ? n.velocity / peak : 0;
  const start = Math.round(n.start * sr);
  const attack = Math.max(1, Math.round(0.002 * sr));
  let idx = 0;
  let prev = 0;
  let apX = 0;
  let apY = 0;
  for (let i = 0; start + i < length; i++) {
    const x = line[idx]!;
    const env = i < attack ? i / attack : 1;
    out[start + i] = out[start + i]! + g * x * env;
    const filtered = (1 - s) * x + s * prev;
    prev = x;
    const ap = apC * filtered + apX - apC * apY;
    apX = filtered;
    apY = ap;
    line[idx] = loopGain * ap;
    idx = idx + 1 === N ? 0 : idx + 1;
    if (i > sr * 0.1 && i % 4096 === 0) {
      // Stop when the loop has decayed to nothing (saves time on long clips).
      let e = 0;
      for (let j = 0; j < N; j++) e = Math.max(e, Math.abs(line[j]!));
      if (e * g < 1e-6) break;
    }
  }
}

function renderModal(n: StringNote, sr: number, length: number, rand: () => number, out: Float32Array): void {
  const f0 = midiToFrequency(n.midi) * Math.pow(2, (n.detuneCents ?? 0) / 1200);
  const B = n.inharmonicity ?? 1e-4;
  const beta = n.pickPosition ?? 0.18;
  const brightness = n.brightness ?? 0.5;
  const decay = n.dead ? uniform(rand, 0.04, 0.08) : (n.decay ?? 2.4);
  // Radiated spectrum of a plucked string ~ sin(πkβ)/k^p; brighter = flatter.
  const p = 1.5 - 0.9 * brightness;
  const start = Math.round(n.start * sr);
  const maxF = Math.min(6000, sr * 0.45);
  const partials: Array<{ w: number; a: number; r: number }> = [];
  let norm = 0;
  for (let k = 1; k <= 40; k++) {
    const fk = k * f0 * Math.sqrt((1 + B * k * k) / (1 + B));
    if (fk >= maxF) break;
    const comb = Math.abs(Math.sin(Math.PI * k * beta));
    const amp = (comb / Math.pow(k, p)) * (0.85 + 0.3 * rand());
    // Higher partials decay faster (more so for dark strings); dead strings decay fast for all.
    const tk = decay / (1 + (fk / 1000) * (fk / 1000) * (1.6 - brightness) * 0.8 + 0.02 * k);
    partials.push({ w: (2 * Math.PI * fk) / sr, a: amp, r: Math.pow(10, -3 / (tk * sr)) });
    norm += amp;
  }
  if (norm === 0) return;
  const g = n.velocity / norm * 2.2;
  const attack = Math.max(1, Math.round(0.0015 * sr));
  for (const pt of partials) {
    const phase = rand() * 2 * Math.PI;
    let zr = Math.cos(phase) * pt.a * g;
    let zi = Math.sin(phase) * pt.a * g;
    const cr = Math.cos(pt.w) * pt.r;
    const ci = Math.sin(pt.w) * pt.r;
    for (let i = 0; start + i < length; i++) {
      const env = i < attack ? i / attack : 1;
      out[start + i] = out[start + i]! + zi * env;
      const nr = zr * cr - zi * ci;
      zi = zr * ci + zi * cr;
      zr = nr;
      if ((i & 1023) === 0 && Math.abs(zr) + Math.abs(zi) < 1e-7) break;
    }
  }
  // Pick noise: a few ms of bandpassed noise at the attack.
  const noiseLen = Math.round(uniform(rand, 0.004, 0.012) * sr);
  let lp1 = 0;
  let lp2 = 0;
  const noiseAmp = n.velocity * uniform(rand, 0.05, 0.15);
  for (let i = 0; i < noiseLen && start + i < length; i++) {
    const x = rand() * 2 - 1;
    lp1 += 0.5 * (x - lp1);
    lp2 += 0.5 * (lp1 - lp2);
    const env = Math.exp((-4 * i) / noiseLen);
    out[start + i] = out[start + i]! + (lp1 - lp2) * noiseAmp * env;
  }
}

/** Direct-form-I biquad applied in place. Coefficients normalised (a0 = 1). */
export function biquad(x: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
}

/** RBJ cookbook biquads. */
export function highpass(x: Float32Array, sr: number, f: number, q = Math.SQRT1_2): void {
  const w = (2 * Math.PI * f) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  biquad(x, (1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0);
}

export function lowpass(x: Float32Array, sr: number, f: number, q = Math.SQRT1_2): void {
  const w = (2 * Math.PI * f) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  biquad(x, (1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0);
}

export function peaking(x: Float32Array, sr: number, f: number, q: number, gainDb: number): void {
  const A = Math.pow(10, gainDb / 40);
  const w = (2 * Math.PI * f) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + alpha / A;
  biquad(x, (1 + alpha * A) / a0, (-2 * c) / a0, (1 - alpha * A) / a0, (-2 * c) / a0, (1 - alpha / A) / a0);
}

/** Simple guitar-body colouring: air mode ~100 Hz, top plate ~200 Hz, a dip ~400 Hz, upper resonances. */
export function bodyFilter(x: Float32Array, sr: number, rand: () => number): void {
  peaking(x, sr, uniform(rand, 95, 115), 4, uniform(rand, 4, 8));
  peaking(x, sr, uniform(rand, 180, 230), 3, uniform(rand, 3, 7));
  peaking(x, sr, uniform(rand, 380, 450), 2, uniform(rand, -5, -2));
  peaking(x, sr, uniform(rand, 2500, 3500), 1.5, uniform(rand, 1, 4));
}

/** Phone microphone: steep high-pass ~120 Hz (4th order), presence bump, 7 kHz low-pass. */
export function phoneMicEq(x: Float32Array, sr: number, rand: () => number): void {
  const fc = uniform(rand, 110, 140);
  highpass(x, sr, fc);
  highpass(x, sr, fc);
  peaking(x, sr, uniform(rand, 2000, 4000), 1, uniform(rand, 2, 5));
  lowpass(x, sr, Math.min(7000, sr * 0.45));
}

/** Schroeder reverb: 4 parallel combs + 2 series all-passes, mixed with the dry signal. */
export function reverb(x: Float32Array, sr: number, mix: number, decaySec: number): void {
  const combDelays = [0.0297, 0.0371, 0.0411, 0.0437].map((d) => Math.round(d * sr));
  const wet = new Float32Array(x.length);
  for (const d of combDelays) {
    const g = Math.pow(10, (-3 * d) / (decaySec * sr));
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < x.length; i++) {
      const y = buf[idx]!;
      buf[idx] = x[i]! + g * y;
      wet[i] = wet[i]! + y * 0.25;
      idx = idx + 1 === d ? 0 : idx + 1;
    }
  }
  for (const [delaySec, g] of [
    [0.005, 0.7],
    [0.0017, 0.7],
  ] as const) {
    const d = Math.max(1, Math.round(delaySec * sr));
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < wet.length; i++) {
      const delayed = buf[idx]!;
      const input = wet[i]!;
      const y = -g * input + delayed;
      buf[idx] = input + g * y;
      wet[i] = y;
      idx = idx + 1 === d ? 0 : idx + 1;
    }
  }
  for (let i = 0; i < x.length; i++) x[i] = (1 - mix) * x[i]! + mix * wet[i]!;
}

/** Seeded noise of the given colour, unit RMS. 'room' = pink rumble plus mains hum. */
export function makeNoise(kind: NoiseKind, length: number, sr: number, rand: () => number): Float32Array {
  const out = new Float32Array(length);
  if (kind === 'white') {
    for (let i = 0; i < length; i++) out[i] = rand() * 2 - 1;
  } else {
    // Paul Kellet's economy pink filter.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const w = rand() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      out[i] = b0 + b1 + b2 + w * 0.1848;
    }
    if (kind === 'room') {
      lowpass(out, sr, 1500);
      const hz = rand() < 0.5 ? 50 : 60;
      const phase = rand() * 2 * Math.PI;
      let rmsTmp = 0;
      for (let i = 0; i < length; i++) rmsTmp += out[i]! * out[i]!;
      const r = Math.sqrt(rmsTmp / Math.max(1, length));
      for (let i = 0; i < length; i++) {
        const t = (2 * Math.PI * hz * i) / sr + phase;
        out[i] = out[i]! + r * (0.6 * Math.sin(t) + 0.3 * Math.sin(2 * t) + 0.2 * Math.sin(3 * t));
      }
    }
  }
  let sum = 0;
  for (let i = 0; i < length; i++) sum += out[i]! * out[i]!;
  const rms = Math.sqrt(sum / Math.max(1, length));
  if (rms > 0) for (let i = 0; i < length; i++) out[i] = out[i]! / rms;
  return out;
}

/** RMS of x over [from, to) samples. */
export function rmsOf(x: Float32Array, from = 0, to = x.length): number {
  let s = 0;
  const a = Math.max(0, from);
  const b = Math.min(x.length, to);
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return b > a ? Math.sqrt(s / (b - a)) : 0;
}

/** Render a clip of string notes through the post chain. Deterministic for a given spec. */
export function renderGuitar(notes: readonly StringNote[], opts: RenderOptions): Float32Array {
  const sr = opts.sampleRate;
  const length = Math.max(1, Math.round(opts.durationSec * sr));
  const rand = mulberry32(opts.seed);
  const out = new Float32Array(length);
  for (const n of notes) {
    if (opts.model === 'ks') renderKs(n, sr, length, rand, out);
    else renderModal(n, sr, length, rand, out);
  }
  if (opts.body) bodyFilter(out, sr, rand);
  if (opts.reverb) reverb(out, sr, opts.reverb.mix, opts.reverb.decaySec);
  if (opts.phoneEq) phoneMicEq(out, sr, rand);
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  const target = opts.peak ?? 0.5;
  if (peak > 0) for (let i = 0; i < length; i++) out[i] = (out[i]! * target) / peak;
  if (opts.noise) {
    const noise = makeNoise(opts.noise.kind, length, sr, rand);
    // SNR relative to the signal RMS over the first 0.6 s after the first note starts.
    const first = notes.length ? Math.min(...notes.map((n) => n.start)) : 0;
    const a = Math.round(first * sr);
    const sig = notes.length ? rmsOf(out, a, a + Math.round(0.6 * sr)) : target * 0.1;
    const nAmp = sig / Math.pow(10, opts.noise.snrDb / 20);
    for (let i = 0; i < length; i++) out[i] = out[i]! + noise[i]! * nAmp;
  }
  return out;
}

/** Open-string MIDI for standard tuning (low E first). */
export const OPEN_MIDI = [40, 45, 50, 55, 59, 64] as const;

export interface StrumSpec {
  /** Per string fret (null = not sounded). */
  frets: readonly (number | null)[];
  start: number;
  direction: 'down' | 'up';
  /** Seconds between consecutive sounding strings. */
  spread: number;
  velocity?: number;
  detuneCents?: number;
}

/** Simple strum helper used by tests: equal velocity, deterministic order. */
export function strumNotes(spec: StrumSpec): StringNote[] {
  const strings = spec.frets
    .map((f, s) => ({ f, s }))
    .filter((x): x is { f: number; s: number } => x.f !== null);
  if (spec.direction === 'up') strings.reverse();
  return strings.map(({ f, s }, i) => ({
    midi: OPEN_MIDI[s]! + f,
    start: spec.start + i * spec.spread,
    velocity: spec.velocity ?? 0.8,
    detuneCents: spec.detuneCents ?? 0,
    pickPosition: 0.16,
    brightness: 0.5,
    decay: 2.5,
    inharmonicity: s < 3 ? 1e-4 : 6e-5,
  }));
}
