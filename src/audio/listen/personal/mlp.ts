/**
 * A tiny multilayer perceptron in plain TypeScript (no dependencies): dense layers, ReLU hidden units, a linear
 * output with softmax cross-entropy, backpropagation and Adam. Small enough to train in a Web Worker in seconds
 * (77 → 64 → 32 → ~12 classes is about 7 500 weights). Deterministic for a given seed.
 */
import { mulberry32 } from '../../synth';

export interface DenseLayer {
  inSize: number;
  outSize: number;
  /** Row-major weights: w[o * inSize + i]. */
  w: Float64Array;
  b: Float64Array;
}

export interface Mlp {
  layers: DenseLayer[];
}

export interface Gradients {
  w: Float64Array[];
  b: Float64Array[];
}

/** Standard normal from a uniform source (Box–Muller). */
export function gaussian(rand: () => number): number {
  let u = 0;
  while (u <= 1e-12) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** He-initialised network with layer sizes [in, hidden…, out]. */
export function createMlp(sizes: readonly number[], seed: number): Mlp {
  if (sizes.length < 2) throw new Error('an MLP needs at least an input and an output size');
  const rand = mulberry32(seed);
  const layers: DenseLayer[] = [];
  for (let l = 0; l + 1 < sizes.length; l++) {
    const inSize = sizes[l]!;
    const outSize = sizes[l + 1]!;
    const scale = Math.sqrt(2 / inSize);
    const w = new Float64Array(inSize * outSize);
    for (let i = 0; i < w.length; i++) w[i] = gaussian(rand) * scale;
    layers.push({ inSize, outSize, w, b: new Float64Array(outSize) });
  }
  return { layers };
}

export function parameterCount(m: Mlp): number {
  return m.layers.reduce((s, l) => s + l.w.length + l.b.length, 0);
}

/** Activations of every layer: acts[0] = input, acts[L] = logits (pre-softmax). Hidden layers are ReLU. */
export function forwardAll(m: Mlp, x: ArrayLike<number>): Float64Array[] {
  const acts: Float64Array[] = [Float64Array.from(x as ArrayLike<number>)];
  m.layers.forEach((layer, l) => {
    const a = acts[l]!;
    const z = new Float64Array(layer.outSize);
    const last = l === m.layers.length - 1;
    for (let o = 0; o < layer.outSize; o++) {
      let s = layer.b[o]!;
      const row = o * layer.inSize;
      for (let i = 0; i < layer.inSize; i++) s += layer.w[row + i]! * a[i]!;
      z[o] = last || s > 0 ? s : 0;
    }
    acts.push(z);
  });
  return acts;
}

export function logitsOf(m: Mlp, x: ArrayLike<number>): Float64Array {
  return forwardAll(m, x).at(-1)!;
}

/** Softmax of logits / temperature (numerically stable). */
export function softmax(logits: ArrayLike<number>, temperature = 1): Float64Array {
  const t = temperature > 0 && Number.isFinite(temperature) ? temperature : 1;
  const out = new Float64Array(logits.length);
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i]! / t);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i]! / t - max);
    out[i] = e;
    sum += e;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / sum;
  return out;
}

export function zeroGradients(m: Mlp): Gradients {
  return { w: m.layers.map((l) => new Float64Array(l.w.length)), b: m.layers.map((l) => new Float64Array(l.b.length)) };
}

/**
 * Mean softmax cross-entropy over a batch, plus `l2/2 · Σw²` (weights only), and its gradient. Optional per-example
 * weights (class balancing).
 */
export function lossAndGradients(
  m: Mlp,
  xs: readonly ArrayLike<number>[],
  ys: readonly number[],
  l2 = 0,
  weights?: readonly number[],
): { loss: number; grads: Gradients } {
  const grads = zeroGradients(m);
  let loss = 0;
  let wTotal = 0;
  for (let n = 0; n < xs.length; n++) wTotal += weights?.[n] ?? 1;
  const norm = wTotal > 0 ? 1 / wTotal : 0;
  for (let n = 0; n < xs.length; n++) {
    const ew = (weights?.[n] ?? 1) * norm;
    const acts = forwardAll(m, xs[n]!);
    const p = softmax(acts.at(-1)!);
    const y = ys[n]!;
    loss -= ew * Math.log(Math.max(p[y]!, 1e-12));
    // dL/dz for the output layer.
    let delta = new Float64Array(p.length);
    for (let k = 0; k < p.length; k++) delta[k] = ew * (p[k]! - (k === y ? 1 : 0));
    for (let l = m.layers.length - 1; l >= 0; l--) {
      const layer = m.layers[l]!;
      const a = acts[l]!;
      const gw = grads.w[l]!;
      const gb = grads.b[l]!;
      const prev = new Float64Array(layer.inSize);
      for (let o = 0; o < layer.outSize; o++) {
        const d = delta[o]!;
        if (d === 0) continue;
        gb[o]! += d;
        const row = o * layer.inSize;
        for (let i = 0; i < layer.inSize; i++) {
          gw[row + i]! += d * a[i]!;
          prev[i]! += d * layer.w[row + i]!;
        }
      }
      if (l > 0) for (let i = 0; i < prev.length; i++) if (!(a[i]! > 0)) prev[i] = 0; // ReLU'
      delta = prev;
    }
  }
  if (l2 > 0) {
    m.layers.forEach((layer, l) => {
      const gw = grads.w[l]!;
      for (let i = 0; i < layer.w.length; i++) {
        loss += 0.5 * l2 * layer.w[i]! * layer.w[i]!;
        gw[i]! += l2 * layer.w[i]!;
      }
    });
  }
  return { loss, grads };
}

/** Adam optimiser state for one network. */
export class Adam {
  private t = 0;
  private readonly mw: Float64Array[];
  private readonly vw: Float64Array[];
  private readonly mb: Float64Array[];
  private readonly vb: Float64Array[];

  constructor(
    m: Mlp,
    private readonly beta1 = 0.9,
    private readonly beta2 = 0.999,
    private readonly eps = 1e-8,
  ) {
    this.mw = m.layers.map((l) => new Float64Array(l.w.length));
    this.vw = m.layers.map((l) => new Float64Array(l.w.length));
    this.mb = m.layers.map((l) => new Float64Array(l.b.length));
    this.vb = m.layers.map((l) => new Float64Array(l.b.length));
  }

  step(m: Mlp, g: Gradients, lr: number): void {
    this.t++;
    const c1 = 1 - Math.pow(this.beta1, this.t);
    const c2 = 1 - Math.pow(this.beta2, this.t);
    const update = (p: Float64Array, grad: Float64Array, mm: Float64Array, vv: Float64Array): void => {
      for (let i = 0; i < p.length; i++) {
        const gi = grad[i]!;
        mm[i] = this.beta1 * mm[i]! + (1 - this.beta1) * gi;
        vv[i] = this.beta2 * vv[i]! + (1 - this.beta2) * gi * gi;
        p[i]! -= (lr * (mm[i]! / c1)) / (Math.sqrt(vv[i]! / c2) + this.eps);
      }
    };
    m.layers.forEach((layer, l) => {
      update(layer.w, g.w[l]!, this.mw[l]!, this.vw[l]!);
      update(layer.b, g.b[l]!, this.mb[l]!, this.vb[l]!);
    });
  }
}

/** Plain-array form (for storage and structured clone). */
export interface SerializedLayer {
  inSize: number;
  outSize: number;
  w: number[];
  b: number[];
}

export function serializeMlp(m: Mlp): SerializedLayer[] {
  return m.layers.map((l) => ({ inSize: l.inSize, outSize: l.outSize, w: Array.from(l.w, (v) => Math.fround(v)), b: Array.from(l.b, (v) => Math.fround(v)) }));
}

export function deserializeMlp(layers: readonly SerializedLayer[]): Mlp {
  return {
    layers: layers.map((l) => {
      if (l.w.length !== l.inSize * l.outSize || l.b.length !== l.outSize) throw new Error('malformed layer');
      return { inSize: l.inSize, outSize: l.outSize, w: Float64Array.from(l.w), b: Float64Array.from(l.b) };
    }),
  };
}
