/**
 * Deterministic plucked-string synthesis (docs/AUDIO.md "Audition": synthesized plucked-string
 * approximation). Karplus–Strong with:
 * - seeded PRNG excitation (no Math.random → identical buffers for identical inputs),
 * - pick-position comb on the excitation and a brightness-controlled loop filter,
 * - first-order all-pass fractional delay so pitch is accurate (not rounded to whole samples),
 * - per-period loop gain derived from a T60 decay time, so low and high notes decay alike,
 * - 2 ms attack ramp, short fade to exactly zero at the end, peak normalised to ≤ 0.9.
 *
 * Pure: no Web Audio dependency. See docs/adr/0005-audio-synthesis-and-scheduling.md.
 */
import { midiToFrequency } from '../domain/pitch';

/** Peak amplitude after normalisation. */
export const PLUCK_PEAK = 0.9;
/** Attack ramp length, seconds (avoids a click at onset while staying "fast"). */
export const PLUCK_ATTACK_SEC = 0.002;
/** Fade-out length at the end of the buffer, seconds. */
export const PLUCK_FADE_SEC = 0.02;
/** Default T60 (time to decay by 60 dB), seconds. */
export const PLUCK_DEFAULT_DECAY = 2.4;
/** Default brightness 0..1. */
export const PLUCK_DEFAULT_BRIGHTNESS = 0.5;
/** Default length of cached buffers, seconds. */
export const PLUCK_CACHE_DURATION = 3;
/** Relative pick position along the string (comb filter on the excitation). */
const PICK_POSITION = 0.18;

export interface PluckOptions {
  /** PRNG seed for the excitation noise. Default 1. */
  seed?: number;
  /** 0 (dark, mellow) … 1 (bright). Default 0.5. */
  brightness?: number;
  /** T60 decay time in seconds. Default 2.4. */
  decay?: number;
}

/** Mulberry32: small, fast, deterministic 32-bit PRNG returning values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number | undefined, fallback: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return Math.min(1, Math.max(0, v));
}

/**
 * Render a plucked-string tone as mono samples.
 * @throws RangeError when frequency/sampleRate are invalid or the pitch is too high for the rate.
 */
export function renderPluck(
  frequency: number,
  sampleRate: number,
  durationSec: number,
  opts: PluckOptions = {},
): Float32Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError(`Invalid sample rate: ${sampleRate}`);
  if (!Number.isFinite(frequency) || frequency <= 0) throw new RangeError(`Invalid frequency: ${frequency}`);
  const period = sampleRate / frequency;
  if (period < 2) throw new RangeError(`Frequency ${frequency} Hz too high for sample rate ${sampleRate}`);
  if (!Number.isFinite(durationSec) || durationSec <= 0) return new Float32Array(0);

  const brightness = clamp01(opts.brightness, PLUCK_DEFAULT_BRIGHTNESS);
  const decay = opts.decay !== undefined && Number.isFinite(opts.decay) && opts.decay > 0 ? opts.decay : PLUCK_DEFAULT_DECAY;
  const rand = mulberry32(opts.seed ?? 1);

  // Loop filter: one-zero lowpass y = (1-s)x[n] + s·x[n-1], phase delay ≈ s samples.
  // s = 0.5 is the classic (darkest) averager; smaller s = brighter.
  const s = 0.5 - 0.4 * brightness;
  // Total loop delay must equal `period`: N (integer) + s + Δ (all-pass fraction in [0.1, 1.1)).
  const n = Math.max(1, Math.floor(period - s - 0.1));
  const frac = period - s - n;
  const apC = (1 - frac) / (1 + frac);
  // Per-pass gain so amplitude falls 60 dB after `decay` seconds (≈ frequency passes per second).
  const loopGain = Math.pow(10, -3 / (decay * frequency));

  // Excitation: seeded noise, lowpassed by brightness, pick-position comb, zero mean.
  const line = new Float32Array(n);
  const smooth = 0.25 + 0.75 * brightness;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += smooth * (rand() * 2 - 1 - lp);
    line[i] = lp;
  }
  const pick = Math.max(1, Math.round(PICK_POSITION * n));
  if (pick < n) for (let i = n - 1; i >= pick; i--) line[i] = line[i]! - line[i - pick]!;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += line[i]!;
  mean /= n;
  for (let i = 0; i < n; i++) line[i] = line[i]! - mean;

  const length = Math.max(1, Math.round(durationSec * sampleRate));
  const out = new Float32Array(length);
  let idx = 0;
  let prev = 0;
  let apX = 0;
  let apY = 0;
  for (let i = 0; i < length; i++) {
    const x = line[idx]!;
    out[i] = x;
    const filtered = (1 - s) * x + s * prev;
    prev = x;
    const ap = apC * filtered + apX - apC * apY;
    apX = filtered;
    apY = ap;
    line[idx] = loopGain * ap;
    idx = idx + 1 === n ? 0 : idx + 1;
  }

  // Envelope: fast attack ramp and a final fade that lands exactly on zero.
  const attack = Math.min(length, Math.max(1, Math.round(PLUCK_ATTACK_SEC * sampleRate)));
  for (let i = 0; i < attack; i++) out[i] = out[i]! * (i / attack);
  const fade = Math.min(length, Math.max(1, Math.round(PLUCK_FADE_SEC * sampleRate)));
  for (let k = 0; k < fade; k++) {
    const i = length - fade + k;
    out[i] = out[i]! * ((fade - 1 - k) / fade);
  }

  // Peak normalisation.
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(out[i]!);
    if (a > peak) peak = a;
  }
  if (peak > 0) {
    const scale = PLUCK_PEAK / peak;
    for (let i = 0; i < length; i++) out[i] = Math.fround(out[i]! * scale);
  }
  // Exact (positive) zeros at both ends.
  out[0] = 0;
  out[length - 1] = 0;
  return out;
}

/** Deterministic seed for a MIDI note so every pitch has its own (but repeatable) noise. */
export function seedForMidi(midi: number): number {
  return (Math.imul(Math.round(midi) + 1, 2654435761) ^ 0x5bd1e995) >>> 0;
}

export interface PluckCacheOptions {
  /** Buffer length in seconds. Default PLUCK_CACHE_DURATION. */
  durationSec?: number;
  /** Renderer (injectable for tests). Default renderPluck. */
  render?: typeof renderPluck;
  /** Extra synthesis options applied to every rendered note (seed is always per-MIDI). */
  pluck?: Omit<PluckOptions, 'seed'>;
}

/** Renders each (midi, sampleRate) buffer once and reuses it. */
export class PluckCache {
  readonly durationSec: number;
  private readonly render: typeof renderPluck;
  private readonly pluck: Omit<PluckOptions, 'seed'>;
  private readonly buffers = new Map<string, Float32Array>();

  constructor(opts: PluckCacheOptions = {}) {
    this.durationSec = opts.durationSec ?? PLUCK_CACHE_DURATION;
    this.render = opts.render ?? renderPluck;
    this.pluck = opts.pluck ?? {};
  }

  /** Samples for `midi` at `sampleRate`, rendering on first request only. */
  get(midi: number, sampleRate: number): Float32Array {
    const key = `${midi}@${sampleRate}`;
    let buf = this.buffers.get(key);
    if (!buf) {
      buf = this.render(midiToFrequency(midi), sampleRate, this.durationSec, { ...this.pluck, seed: seedForMidi(midi) });
      this.buffers.set(key, buf);
    }
    return buf;
  }

  has(midi: number, sampleRate: number): boolean {
    return this.buffers.has(`${midi}@${sampleRate}`);
  }

  get size(): number {
    return this.buffers.size;
  }

  clear(): void {
    this.buffers.clear();
  }
}
