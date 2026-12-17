/**
 * Small, dependency-free radix-2 FFT (iterative Cooley–Tukey, in place) and window helpers.
 *
 * Pure and deterministic. Twiddle and bit-reversal tables are cached per size, so repeated
 * transforms of the same size allocate nothing.
 */

interface FftTables {
  readonly n: number;
  readonly rev: Uint32Array;
  readonly cos: Float64Array;
  readonly sin: Float64Array;
}

const TABLES = new Map<number, FftTables>();

/** True when n is a positive power of two. */
export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

/** Smallest power of two ≥ n (n ≥ 1). */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

function tablesFor(n: number): FftTables {
  let t = TABLES.get(n);
  if (t) return t;
  if (!isPowerOfTwo(n)) throw new RangeError(`FFT size must be a power of two, got ${n}`);
  const bits = Math.round(Math.log2(n));
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
    rev[i] = r >>> 0;
  }
  const half = n >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  t = { n, rev, cos, sin };
  TABLES.set(n, t);
  return t;
}

/**
 * In-place forward complex FFT: X[k] = Σ x[n]·e^(−2πi·kn/N). `re` and `im` must have the same
 * power-of-two length.
 */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (im.length !== n) throw new RangeError('re and im must have equal length');
  if (n <= 1) return;
  const { rev, cos, sin } = tablesFor(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i]!;
    if (j > i) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0, t = 0; k < halfSize; k++, t += step) {
        const wr = cos[t]!;
        const wi = sin[t]!;
        const a = start + k;
        const b = a + halfSize;
        const xr = re[b]! * wr - im[b]! * wi;
        const xi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
      }
    }
  }
}

/** Inverse complex FFT (in place), scaled by 1/N so ifft(fft(x)) = x. */
export function ifft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i]!;
  fft(re, im);
  for (let i = 0; i < n; i++) {
    re[i] = re[i]! / n;
    im[i] = -im[i]! / n;
  }
}

const HANN = new Map<number, Float64Array>();

/** Periodic-free (symmetric) Hann window of length n, cached. */
export function hannWindow(n: number): Float64Array {
  let w = HANN.get(n);
  if (w) return w;
  w = new Float64Array(n);
  if (n === 1) w[0] = 1;
  for (let i = 0; i < n && n > 1; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  HANN.set(n, w);
  return w;
}

/** Sum of window coefficients (coherent gain × n). */
export function windowSum(w: Float64Array): number {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += w[i]!;
  return s;
}

/**
 * Amplitude spectrum of a real frame: Hann-windowed, zero-padded to `fftSize`, scaled so a
 * sinusoid of amplitude A shows a peak of ≈ A. Returns `fftSize/2 + 1` bins.
 * Scratch arrays may be supplied to avoid allocation.
 */
export function amplitudeSpectrum(
  frame: ArrayLike<number>,
  fftSize: number,
  scratch?: { re: Float64Array; im: Float64Array },
): Float64Array {
  const len = frame.length;
  if (len > fftSize) throw new RangeError('frame longer than FFT size');
  const re = scratch?.re ?? new Float64Array(fftSize);
  const im = scratch?.im ?? new Float64Array(fftSize);
  re.fill(0);
  im.fill(0);
  const w = hannWindow(len);
  for (let i = 0; i < len; i++) re[i] = frame[i]! * w[i]!;
  fft(re, im);
  const scale = 2 / windowSum(w);
  const out = new Float64Array(fftSize / 2 + 1);
  for (let k = 0; k < out.length; k++) out[k] = Math.hypot(re[k]!, im[k]!) * scale;
  return out;
}
