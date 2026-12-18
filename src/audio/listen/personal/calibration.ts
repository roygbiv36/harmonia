/**
 * Hold-out tools for the personal model: a stratified split, temperature scaling (calibrated confidence) and the
 * accept threshold. All pure and deterministic.
 */
import { mulberry32 } from '../../synth';
import { softmax } from './mlp';

/**
 * Stratified hold-out: for every label, a deterministic shuffle, then `fraction` of its examples (rounded, at least
 * one when the label has 3 or more, and always leaving at least 2 for training) go to the hold-out.
 * Returns example indices.
 */
export function stratifiedSplit(labels: readonly string[], fraction: number, seed: number): { train: number[]; test: number[] } {
  const by = new Map<string, number[]>();
  labels.forEach((l, i) => {
    const xs = by.get(l) ?? [];
    xs.push(i);
    by.set(l, xs);
  });
  const rand = mulberry32(seed);
  const train: number[] = [];
  const test: number[] = [];
  for (const label of [...by.keys()].sort()) {
    const xs = by.get(label)!;
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [xs[i], xs[j]] = [xs[j]!, xs[i]!];
    }
    let k = Math.round(xs.length * fraction);
    if (xs.length >= 3) k = Math.max(1, k);
    k = Math.min(k, Math.max(0, xs.length - 2));
    test.push(...xs.slice(0, k));
    train.push(...xs.slice(k));
  }
  return { train: train.sort((a, b) => a - b), test: test.sort((a, b) => a - b) };
}

/** Mean negative log-likelihood of the true classes at a temperature. */
export function meanNll(logits: readonly ArrayLike<number>[], ys: readonly number[], temperature: number): number {
  if (logits.length === 0) return 0;
  let s = 0;
  logits.forEach((z, n) => {
    s -= Math.log(Math.max(softmax(z, temperature)[ys[n]!]!, 1e-12));
  });
  return s / logits.length;
}

/**
 * Temperature scaling (Guo et al. 2017): the single T > 0 that minimises the hold-out NLL of softmax(z / T).
 * Golden-section search on log T over [0.05, 20]; T = 1 when there is no hold-out.
 */
export function fitTemperature(logits: readonly ArrayLike<number>[], ys: readonly number[]): number {
  if (logits.length === 0) return 1;
  let a = Math.log(0.05);
  let b = Math.log(20);
  const g = (Math.sqrt(5) - 1) / 2;
  const f = (lt: number): number => meanNll(logits, ys, Math.exp(lt));
  let c = b - g * (b - a);
  let d = a + g * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < 60; i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - g * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + g * (b - a);
      fd = f(d);
    }
  }
  return Math.exp((a + b) / 2);
}

export interface ThresholdOptions {
  /** Highest acceptable false-accept rate on the hold-out. */
  targetFalseAccept: number;
  /** The threshold is never lower than this. */
  floor: number;
  /** Above this the model is not trusted at all: the threshold becomes NEVER_ACCEPT. */
  ceiling: number;
}

export const DEFAULT_THRESHOLD_OPTIONS: Readonly<ThresholdOptions> = Object.freeze({ targetFalseAccept: 0.02, floor: 0.7, ceiling: 0.995 });

/** Threshold meaning "the model never upgrades a verdict". */
export const NEVER_ACCEPT = 1.01;

/**
 * Accept threshold from the hold-out "wrong scores": for every held-out example, the highest calibrated probability
 * given to a chord it is NOT. The threshold is the smallest value (≥ floor) at which at most `targetFalseAccept` of
 * those scores reach it; NEVER_ACCEPT if that needs more than `ceiling`.
 */
export function chooseThreshold(wrongScores: readonly number[], opts: ThresholdOptions = DEFAULT_THRESHOLD_OPTIONS): number {
  if (wrongScores.length === 0) return NEVER_ACCEPT;
  const sorted = [...wrongScores].sort((x, y) => y - x); // descending
  const allowed = Math.floor(opts.targetFalseAccept * sorted.length);
  // With `allowed` examples permitted at or above the threshold, it must sit just above the next one.
  const blocker = sorted[allowed];
  const t = Math.max(opts.floor, blocker === undefined ? opts.floor : blocker + 1e-6);
  return t > opts.ceiling ? NEVER_ACCEPT : t;
}
