/**
 * Polyphonic pitch salience by template fitting (pure, deterministic).
 *
 * 1. Spectrum: Hann window of ~128–170 ms, zero-padded to 16384 points (≈ 2.9 Hz bins at 48 kHz),
 *    amplitude-scaled so a sinusoid of amplitude A peaks at A.
 * 2. Whitening weights: each bin is weighted by 1/envelope^ν, where the envelope is the spectrum
 *    smoothed over ±1/6 octave. This is a diagonal weighting, so additivity of partials is kept.
 *    It stops the loud low partials from dominating the fit and partly undoes microphone EQ
 *    (e.g. the phone high-pass that attenuates the low-E fundamental).
 * 3. Note templates: for each candidate MIDI note, a few non-negative columns over the spectrum,
 *    built from the window's exact magnitude response placed at the (slightly inharmonic) partial
 *    frequencies: the fundamental alone, plus three smooth harmonic envelopes (k^-0.5, k^-1, k^-2 for
 *    k ≥ 2). Smooth envelopes are the key to octave/harmonic ambiguity: a lower note can explain an
 *    upper note's partials only as far as its own smooth envelope allows; excess energy on a shared
 *    partial (e.g. E3 on top of E2's 2nd harmonic) is left for the upper note (Klapuri's "spectral
 *    smoothness" principle).
 * 4. Non-negative least squares (coordinate descent on the Gram matrix of sparse columns).
 * 5. Evidence for a note = how much the weighted residual grows when that note is removed and the
 *    rest refit (ΔR), as a fraction of the explained energy. A masked note (all partials shared with
 *    other notes) gets little evidence even when it is loud, which is exactly the honest answer.
 */
import { amplitudeSpectrum, hannWindow, nextPowerOfTwo, windowSum } from './fft';
import { midiToFrequency } from '../../domain/pitch';

export interface AnalysisConfig {
  /** Lowest frequency included in the fit, Hz. */
  fMin: number;
  /** Highest frequency included in the fit, Hz. */
  fMax: number;
  /** Minimum FFT size (zero padding). */
  minFftSize: number;
  /** Whitening exponent ν (0 = none, 1 = full). */
  whitenExponent: number;
  /** Maximum partials per note. */
  maxPartials: number;
  /** Inharmonicity coefficient used for templates. */
  inharmonicity: number;
  /** Per-note fine-tuning search range, ± cents. */
  refineCents: number;
  /** Partials 1…freePartials get one free column each. */
  freePartials: number;
  /** Then pairs up to this partial, then groups of four. */
  pairedPartials: number;
}

export const DEFAULT_ANALYSIS_CONFIG: Readonly<AnalysisConfig> = Object.freeze({
  fMin: 65,
  fMax: 2500,
  minFftSize: 16384,
  whitenExponent: 0.3,
  maxPartials: 48,
  inharmonicity: 8e-5,
  refineCents: 12,
  freePartials: 4,
  pairedPartials: 8,
});

/** Magnitude response of the analysis window, |W(δ)|/W(0), tabulated in FFT bins. */
interface Kernel {
  /** Grid step, bins. */
  step: number;
  /** Support half-width, bins. */
  support: number;
  values: Float64Array;
}

const KERNELS = new Map<string, Kernel>();

function kernelFor(frameLength: number, fftSize: number): Kernel {
  const key = `${frameLength}/${fftSize}`;
  let k = KERNELS.get(key);
  if (k) return k;
  const w = hannWindow(frameLength);
  const sum = windowSum(w);
  // Hann main lobe half-width = 2 DFT bins of the frame = 2·fftSize/frameLength padded bins.
  const support = Math.ceil(3 * 2 * (fftSize / frameLength));
  const step = 1 / 16;
  const count = Math.ceil(support / step) + 2;
  const values = new Float64Array(count);
  // Direct DTFT with a recursive phasor (exact enough, computed once per configuration).
  for (let i = 0; i < count; i++) {
    const delta = i * step;
    const omega = (2 * Math.PI * delta) / fftSize;
    const cr = Math.cos(omega);
    const ci = -Math.sin(omega);
    let pr = 1;
    let pi = 0;
    let re = 0;
    let im = 0;
    for (let n = 0; n < frameLength; n++) {
      re += w[n]! * pr;
      im += w[n]! * pi;
      const npr = pr * cr - pi * ci;
      pi = pr * ci + pi * cr;
      pr = npr;
    }
    values[i] = Math.hypot(re, im) / sum;
  }
  k = { step, support, values };
  KERNELS.set(key, k);
  return k;
}

function kernelAt(k: Kernel, deltaBins: number): number {
  const d = Math.abs(deltaBins);
  if (d >= k.support) return 0;
  const pos = d / k.step;
  const i = Math.floor(pos);
  const f = pos - i;
  return k.values[i]! * (1 - f) + k.values[i + 1]! * f;
}

/** A frame's spectrum prepared for template fitting. */
export interface Spectrum {
  sampleRate: number;
  fftSize: number;
  frameLength: number;
  binHz: number;
  /** Full amplitude spectrum (fftSize/2 + 1 bins). */
  amp: Float64Array;
  /** Fit range [lo, hi] (inclusive bins). */
  lo: number;
  hi: number;
  /** Whitening weight per bin in the fit range (index b − lo). */
  weight: Float64Array;
  /** Weighted amplitude per bin in the fit range. */
  yw: Float64Array;
  /** ‖yw‖². */
  energy: number;
  /** Frame RMS. */
  rms: number;
  config: AnalysisConfig;
  kernel: Kernel;
}

/** Build the analysis spectrum of a frame. */
export function computeSpectrum(
  frame: ArrayLike<number>,
  sampleRate: number,
  config: Partial<AnalysisConfig> = {},
): Spectrum {
  const cfg: AnalysisConfig = { ...DEFAULT_ANALYSIS_CONFIG, ...config };
  const frameLength = frame.length;
  const fftSize = Math.max(cfg.minFftSize, nextPowerOfTwo(frameLength * 2));
  const amp = amplitudeSpectrum(frame, fftSize);
  const binHz = sampleRate / fftSize;
  const lo = Math.max(1, Math.floor(cfg.fMin / binHz));
  const hi = Math.min(amp.length - 2, Math.ceil(Math.min(cfg.fMax, sampleRate * 0.45) / binHz));
  const n = hi - lo + 1;
  // Envelope: mean amplitude over ±1/6 octave (prefix sums), plus a small floor.
  const prefix = new Float64Array(amp.length + 1);
  for (let i = 0; i < amp.length; i++) prefix[i + 1] = prefix[i]! + amp[i]!;
  const env = new Float64Array(n);
  let envMax = 0;
  const ratio = Math.pow(2, 1 / 6) - 1;
  for (let b = lo; b <= hi; b++) {
    const hw = Math.max(4, Math.round(b * ratio));
    const a = Math.max(0, b - hw);
    const z = Math.min(amp.length - 1, b + hw);
    const e = (prefix[z + 1]! - prefix[a]!) / (z - a + 1);
    env[b - lo] = e;
    if (e > envMax) envMax = e;
  }
  const floor = Math.max(envMax * 1e-3, 1e-9);
  const weight = new Float64Array(n);
  const yw = new Float64Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const w = 1 / Math.pow(env[i]! + floor, cfg.whitenExponent);
    weight[i] = w;
    const v = amp[lo + i]! * w;
    yw[i] = v;
    energy += v * v;
  }
  let sq = 0;
  for (let i = 0; i < frameLength; i++) sq += frame[i]! * frame[i]!;
  return {
    sampleRate,
    fftSize,
    frameLength,
    binHz,
    amp,
    lo,
    hi,
    weight,
    yw,
    energy,
    rms: frameLength ? Math.sqrt(sq / frameLength) : 0,
    config: cfg,
    kernel: kernelFor(frameLength, fftSize),
  };
}

/** Linear interpolation of the weighted amplitude at a fractional frequency (0 outside range). */
export function weightedAmpAt(s: Spectrum, freq: number): number {
  const pos = freq / s.binHz - s.lo;
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= s.yw.length) return 0;
  const f = pos - i;
  return s.yw[i]! * (1 - f) + s.yw[i + 1]! * f;
}

/** Partial frequency k of a string with fundamental f0 and inharmonicity B. */
export function partialFrequency(f0: number, k: number, B: number): number {
  return k * f0 * Math.sqrt((1 + B * k * k) / (1 + B));
}

/**
 * Harmonic-sum salience of a fundamental on the weighted spectrum (used for per-note fine tuning
 * and quick blind checks). Takes the max of the interpolated amplitude within ±1 bin of each
 * partial, weighted 1/√k, over up to 8 partials.
 */
export function harmonicSum(s: Spectrum, f0: number, partials = 8): number {
  let sum = 0;
  const B = s.config.inharmonicity;
  for (let k = 1; k <= partials; k++) {
    const f = partialFrequency(f0, k, B);
    if (f > s.config.fMax) break;
    const v = Math.max(weightedAmpAt(s, f), weightedAmpAt(s, f - s.binHz * 0.5), weightedAmpAt(s, f + s.binHz * 0.5));
    sum += v / Math.sqrt(k);
  }
  return sum;
}

/** Equal-tempered frequency of a MIDI note with a global tuning offset in cents. */
export function noteFrequency(midi: number, tuningCents: number): number {
  return midiToFrequency(midi) * Math.pow(2, tuningCents / 1200);
}

/** Fine-tune a note's fundamental within ±refineCents by maximising the harmonic sum. */
export function refineFundamental(s: Spectrum, midi: number, tuningCents: number): number {
  const range = s.config.refineCents;
  let best = noteFrequency(midi, tuningCents);
  let bestScore = -1;
  for (let c = -range; c <= range; c += 1) {
    const f = noteFrequency(midi, tuningCents + c);
    // Small prior toward the nominal pitch so a flat spectrum stays put.
    const score = harmonicSum(s, f) * (1 - 0.002 * Math.abs(c));
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/** Candidate inharmonicity coefficients for per-note refinement. */
export const INHARMONICITY_GRID = [0, 3e-5, 8e-5, 1.5e-4, 3e-4] as const;

/**
 * Choose the inharmonicity coefficient that best aligns partials 6…24 of a fundamental with the
 * spectrum (harmonic sum). Low partials barely move with B, high partials of low strings move by
 * tens of cents, so without this the templates miss them and the leftover energy turns into false
 * evidence for other notes.
 */
export function refineInharmonicity(s: Spectrum, f0: number): number {
  let best: number = s.config.inharmonicity;
  let bestScore = -1;
  for (const B of INHARMONICITY_GRID) {
    let score = 0;
    for (let k = 6; k <= 24; k++) {
      const f = partialFrequency(f0, k, B);
      if (f > s.config.fMax) break;
      score += Math.max(weightedAmpAt(s, f), weightedAmpAt(s, f - s.binHz * 0.5), weightedAmpAt(s, f + s.binHz * 0.5));
    }
    if (score > bestScore * 1.02) {
      bestScore = score;
      best = B;
    }
  }
  return best;
}

/** Sparse non-negative column over the fit range (weighted domain). */
interface Column {
  idx: Int32Array;
  val: Float64Array;
  norm2: number;
}

/**
 * Partial groups per note. Low partials are free (their amplitudes vary a lot between strings,
 * pick positions and microphones); higher partials are tied in small groups with a 1/k slope. A
 * note's columns can therefore explain its own partials well, and a note whose partials all
 * coincide with other notes' partials gets no unique evidence (reported as masked/uncertain).
 */
export function partialGroups(freeUpTo: number, pairUpTo: number, maxPartials: number): number[][] {
  const groups: number[][] = [];
  let k = 1;
  for (; k <= Math.min(freeUpTo, maxPartials); k++) groups.push([k]);
  for (; k <= Math.min(pairUpTo, maxPartials); k += 2) groups.push([k, k + 1].filter((x) => x <= maxPartials));
  for (; k <= maxPartials; k += 4) groups.push([k, k + 1, k + 2, k + 3].filter((x) => x <= maxPartials));
  return groups;
}

function buildColumns(s: Spectrum, f0: number, B: number): Column[] {
  const { kernel, binHz, lo, hi, weight, config } = s;
  const fTop = Math.min(config.fMax, s.sampleRate * 0.45);
  return partialGroups(config.freePartials, config.pairedPartials, config.maxPartials).map((group) => {
    const map = new Map<number, number>();
    for (const k of group) {
      if (k > config.maxPartials) continue;
      const f = partialFrequency(f0, k, B);
      if (f > fTop) continue;
      const center = f / binHz;
      const a = Math.max(lo, Math.ceil(center - kernel.support));
      const z = Math.min(hi, Math.floor(center + kernel.support));
      for (let b = a; b <= z; b++) {
        const kv = (kernelAt(kernel, b - center) * weight[b - lo]!) / (group.length > 1 ? k : 1);
        if (kv > 1e-12) map.set(b - lo, (map.get(b - lo) ?? 0) + kv);
      }
    }
    const idx = Int32Array.from([...map.keys()].sort((x, y) => x - y));
    const val = Float64Array.from(idx, (i) => map.get(i)!);
    let norm2 = 0;
    for (let t = 0; t < val.length; t++) norm2 += val[t]! * val[t]!;
    return { idx, val, norm2 };
  });
}

/** Result of fitting a set of candidate notes. */
export interface NoteFit {
  midis: number[];
  /** Fitted fundamental per note, Hz. */
  freqs: number[];
  /** Weighted energy of each note's fitted component, ‖D_n x_n‖², as a share of the explained energy. */
  level: number[];
  /** Evidence per note: residual increase when the note is removed, / explained energy. */
  evidence: number[];
  /**
   * The same residual increase measured only on the bins under the note's first four partials.
   * Real notes carry most of their unique energy there; evidence picked up from model misfit is
   * scattered over high partials, so this is the more specific of the two.
   */
  evidenceLow: number[];
  /** Residual of the full fit. */
  residual: number;
  /** Total weighted energy ‖yw‖². */
  energy: number;
  /** 1 − residual/energy. */
  explained: number;
}

/** Sparse symmetric Gram matrix: for each column, its overlapping columns and inner products. */
interface Problem {
  n: number;
  diag: Float64Array;
  adj: Int32Array[];
  adjVal: Float64Array[];
  b: Float64Array;
}

function buildProblem(s: Spectrum, cols: Column[]): Problem {
  const n = cols.length;
  const b = new Float64Array(n);
  const diag = new Float64Array(n);
  const adjL: number[][] = cols.map(() => []);
  const adjV: number[][] = cols.map(() => []);
  const scatter = new Float64Array(s.yw.length);
  // Sort columns by first bin so overlap search can stop early.
  const order = cols.map((_, i) => i).filter((i) => cols[i]!.idx.length > 0);
  order.sort((p, q) => cols[p]!.idx[0]! - cols[q]!.idx[0]!);
  for (let i = 0; i < n; i++) {
    const ci = cols[i]!;
    let bi = 0;
    for (let t = 0; t < ci.idx.length; t++) bi += ci.val[t]! * s.yw[ci.idx[t]!]!;
    b[i] = bi;
    diag[i] = ci.norm2;
  }
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi]!;
    const ci = cols[i]!;
    const iHi = ci.idx[ci.idx.length - 1]!;
    for (let t = 0; t < ci.idx.length; t++) scatter[ci.idx[t]!] = ci.val[t]!;
    for (let oj = oi + 1; oj < order.length; oj++) {
      const j = order[oj]!;
      const cj = cols[j]!;
      if (cj.idx[0]! > iHi) break;
      let g = 0;
      for (let t = 0; t < cj.idx.length; t++) g += scatter[cj.idx[t]!]! * cj.val[t]!;
      if (g > 0) {
        adjL[i]!.push(j);
        adjV[i]!.push(g);
        adjL[j]!.push(i);
        adjV[j]!.push(g);
      }
    }
    for (let t = 0; t < ci.idx.length; t++) scatter[ci.idx[t]!] = 0;
  }
  return { n, diag, b, adj: adjL.map((a) => Int32Array.from(a)), adjVal: adjV.map((a) => Float64Array.from(a)) };
}

/**
 * Coordinate-descent NNLS on the (sparse) normal equations: minimise ‖y − Dx‖² s.t. x ≥ 0, with
 * columns where `enabled[j] = 0` forced to zero. `x` is the warm start and is updated in place.
 * Returns the residual ‖y − Dx‖² given E = ‖y‖².
 */
function solveNnls(p: Problem, energy: number, x: Float64Array, enabled?: Uint8Array, maxSweeps = 120, tol = 1e-6): number {
  const { n, diag, adj, adjVal, b } = p;
  const g = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    if ((enabled && !enabled[j]) || x[j]! < 0) x[j] = 0;
  }
  for (let i = 0; i < n; i++) {
    let s = -b[i]! + diag[i]! * x[i]!;
    const a = adj[i]!;
    const v = adjVal[i]!;
    for (let t = 0; t < a.length; t++) s += v[t]! * x[a[t]!]!;
    g[i] = s;
  }
  const scale = Math.max(energy, 1e-30);
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxChange = 0;
    for (let j = 0; j < n; j++) {
      if (enabled && !enabled[j]) continue;
      const gjj = diag[j]!;
      if (!(gjj > 0)) continue;
      const old = x[j]!;
      const next = Math.max(0, old - g[j]! / gjj);
      const d = next - old;
      if (d === 0) continue;
      x[j] = next;
      g[j] = g[j]! + gjj * d;
      const a = adj[j]!;
      const v = adjVal[j]!;
      for (let t = 0; t < a.length; t++) g[a[t]!] = g[a[t]!]! + v[t]! * d;
      const change = d * d * gjj;
      if (change > maxChange) maxChange = change;
    }
    if (maxChange < tol * scale) break;
  }
  let r = energy;
  for (let j = 0; j < n; j++) r += x[j]! * (g[j]! - b[j]!);
  return Math.max(0, r);
}

export interface FitOptions {
  /** Global tuning offset, cents. */
  tuningCents?: number;
  /** Compute per-note evidence (one refit per note). Default true. */
  evidence?: boolean;
  /** Fine-tune each fundamental within ±refineCents. Default true. */
  refine?: boolean;
}

/** Result of one constrained fit of a NoteModel. */
export interface SubsetFit {
  residual: number;
  /** Weighted residual vector over the fit range. */
  res: Float64Array;
  x: Float64Array;
}

/**
 * Template columns for a fixed set of candidate notes, built once per frame. Any subset of the notes
 * can then be fitted (NNLS restricted to that subset's columns), which is what hypothesis tests
 * ("this string plays X / Y / nothing, the others as expected") need.
 */
export class NoteModel {
  readonly midis: number[];
  readonly freqs: number[];
  private readonly cols: Column[];
  private readonly owner: number[];
  private readonly problem: Problem;
  private readonly index: Map<number, number>;
  private readonly cache = new Map<string, SubsetFit>();
  /** Warm start for subset fits: the solution of the first (usually largest) fit. */
  private warm: Float64Array | null = null;

  constructor(
    readonly spectrum: Spectrum,
    midis: readonly number[],
    opts: Pick<FitOptions, 'tuningCents' | 'refine'> = {},
  ) {
    const s = spectrum;
    const tuning = opts.tuningCents ?? 0;
    this.midis = [...new Set(midis)].sort((a, b) => a - b);
    this.freqs = this.midis.map((m) => (opts.refine === false ? noteFrequency(m, tuning) : refineFundamental(s, m, tuning)));
    const inharm = this.freqs.map((f) => (opts.refine === false ? s.config.inharmonicity : refineInharmonicity(s, f)));
    this.cols = [];
    this.owner = [];
    this.freqs.forEach((f, i) => {
      for (const c of buildColumns(s, f, inharm[i]!)) {
        this.cols.push(c);
        this.owner.push(i);
      }
    });
    this.problem = buildProblem(s, this.cols);
    this.index = new Map(this.midis.map((m, i) => [m, i]));
  }

  has(midi: number): boolean {
    return this.index.has(midi);
  }

  /** Weighted energy of one note's fitted component in a solution vector. */
  noteEnergy(x: Float64Array, midi: number): number {
    const i = this.index.get(midi);
    return i === undefined ? 0 : groupEnergy(this.cols, this.owner, x, i, this.spectrum.yw.length);
  }

  /** Fit only the given notes (others forced to zero). Results are cached per subset. */
  fit(subset: Iterable<number>): SubsetFit {
    const notes = [...new Set(subset)].filter((m) => this.index.has(m)).sort((a, b) => a - b);
    const key = notes.join(',');
    const hit = this.cache.get(key);
    if (hit) return hit;
    const allowed = new Set(notes.map((m) => this.index.get(m)!));
    const enabled = new Uint8Array(this.problem.n);
    for (let j = 0; j < this.problem.n; j++) enabled[j] = allowed.has(this.owner[j]!) ? 1 : 0;
    const x = this.warm ? Float64Array.from(this.warm) : new Float64Array(this.problem.n);
    const residual = notes.length ? solveNnls(this.problem, this.spectrum.energy, x, enabled) : this.spectrum.energy;
    if (!this.warm && notes.length) this.warm = Float64Array.from(x);
    const out = { residual, res: residualVector(this.spectrum, this.cols, x), x };
    this.cache.set(key, out);
    return out;
  }

  /** Fit-range bins under the main lobes of a note's first `kMax` partials. */
  lowBins(midi: number, kMax = 4): number[] {
    const i = this.index.get(midi);
    if (i === undefined) return [];
    return lowPartialBins(this.spectrum, this.freqs[i]!, kMax);
  }

  /**
   * Masking measure: how much of a note's expected template (first 8 partials) the given other
   * notes' columns could reproduce. Returns the unexplainable share, 0…1 (0 = fully masked: e.g. E3
   * above E2, or a semitone pair the window cannot resolve).
   */
  detectability(midi: number, others: Iterable<number>): number {
    const i = this.index.get(midi);
    if (i === undefined) return 0;
    const s = this.spectrum;
    const f0 = this.freqs[i]!;
    const y = new Float64Array(s.yw.length);
    for (let k = 1; k <= 8; k++) {
      const f = k * f0;
      if (f > s.config.fMax) break;
      const center = f / s.binHz;
      const a = Math.max(s.lo, Math.ceil(center - s.kernel.support));
      const z = Math.min(s.hi, Math.floor(center + s.kernel.support));
      for (let b = a; b <= z; b++) y[b - s.lo] = y[b - s.lo]! + (kernelAt(s.kernel, b - center) * s.weight[b - s.lo]!) / k;
    }
    let energy = 0;
    for (let t = 0; t < y.length; t++) energy += y[t]! * y[t]!;
    if (energy <= 0) return 0;
    const allowed = new Set([...others].filter((m) => m !== midi && this.index.has(m)).map((m) => this.index.get(m)!));
    if (!allowed.size) return 1;
    const sub: Column[] = [];
    for (let j = 0; j < this.cols.length; j++) if (allowed.has(this.owner[j]!)) sub.push(this.cols[j]!);
    const p = buildProblem({ ...s, yw: y, energy }, sub);
    const x = new Float64Array(p.n);
    return solveNnls(p, energy, x) / energy;
  }
}

/** Fit the given candidate notes (unique MIDI numbers) to the spectrum. */
export function fitNotes(s: Spectrum, midis: readonly number[], opts: FitOptions = {}): NoteFit {
  const model = new NoteModel(s, midis, opts);
  const unique = model.midis;
  const full = model.fit(unique);
  const explainedEnergy = Math.max(s.energy - full.residual, 1e-30);
  const evidence: number[] = [];
  const evidenceLow: number[] = [];
  const level: number[] = [];
  for (const m of unique) {
    level.push(model.noteEnergy(full.x, m) / explainedEnergy);
    if (opts.evidence === false) {
      evidence.push(0);
      evidenceLow.push(0);
      continue;
    }
    const without = model.fit(unique.filter((o) => o !== m));
    evidence.push(Math.max(0, without.residual - full.residual) / explainedEnergy);
    evidenceLow.push(lowEvidence(model, m, without, full) / explainedEnergy);
  }
  return {
    midis: unique,
    freqs: model.freqs,
    level,
    evidence,
    evidenceLow,
    residual: full.residual,
    energy: s.energy,
    explained: s.energy > 0 ? 1 - full.residual / s.energy : 0,
  };
}

/** Residual increase from `withNote` to `withoutNote`, restricted to the note's low-partial bins. */
export function lowEvidence(model: NoteModel, midi: number, withoutNote: SubsetFit, withNote: SubsetFit, kMax = 4): number {
  let d = 0;
  for (const b of model.lowBins(midi, kMax)) d += withoutNote.res[b]! * withoutNote.res[b]! - withNote.res[b]! * withNote.res[b]!;
  return Math.max(0, d);
}

function residualVector(s: Spectrum, cols: Column[], x: Float64Array): Float64Array {
  const r = Float64Array.from(s.yw);
  for (let j = 0; j < cols.length; j++) {
    const xj = x[j]!;
    if (xj === 0) continue;
    const c = cols[j]!;
    for (let t = 0; t < c.idx.length; t++) r[c.idx[t]!] = r[c.idx[t]!]! - c.val[t]! * xj;
  }
  return r;
}

/** Fit-range bin indices within the main lobe of partials 1…k of f0. */
function lowPartialBins(s: Spectrum, f0: number, kMax: number): number[] {
  const half = (2 * s.fftSize) / s.frameLength; // Hann main-lobe half-width, bins
  const out = new Set<number>();
  for (let k = 1; k <= kMax; k++) {
    const c = (k * f0) / s.binHz - s.lo;
    for (let b = Math.ceil(c - half); b <= Math.floor(c + half); b++) if (b >= 0 && b < s.yw.length) out.add(b);
  }
  return [...out];
}

function groupEnergy(cols: Column[], owner: number[], x: Float64Array, ni: number, m: number): number {
  const dense = new Float64Array(m);
  for (let j = 0; j < cols.length; j++) {
    if (owner[j] !== ni) continue;
    const col = cols[j]!;
    const xj = x[j]!;
    if (xj === 0) continue;
    for (let t = 0; t < col.idx.length; t++) dense[col.idx[t]!] = dense[col.idx[t]!]! + col.val[t]! * xj;
  }
  let e = 0;
  for (let i = 0; i < m; i++) e += dense[i]! * dense[i]!;
  return e;
}

/** Frame length in samples for an analysis window of `seconds` at `sampleRate`. */
export function frameLengthFor(seconds: number, sampleRate: number): number {
  return Math.max(256, Math.round(seconds * sampleRate));
}
