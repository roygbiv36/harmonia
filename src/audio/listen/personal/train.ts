/**
 * Training the personal chord model on the learner's own strums (docs/adr/0019-personal-model-and-voice.md).
 *
 *   1. Stratified hold-out of 25% of every class (calibration.ts).
 *   2. Input standardisation from the training split.
 *   3. Adam on class-balanced softmax cross-entropy with L2, every batch freshly augmented (augment.ts).
 *   4. Temperature scaling on the hold-out, then the accept threshold on the hold-out.
 *   5. Held-out metrics: accuracy, per-class accuracy, confusion matrix, false-accept rates.
 *
 * The SHIPPED model is the one trained on the training split, so the measured numbers describe exactly the model in
 * use. Pure and deterministic for a given seed (apart from the reported wall time).
 */
import { getVoicing } from '../../../catalog';
import { stringMidis } from '../chord';
import { mulberry32 } from '../../synth';
import { addWrongNote, augment, DEFAULT_AUGMENT, dropUniqueNote, type AugmentOptions } from './augment';
import { chooseThreshold, DEFAULT_THRESHOLD_OPTIONS, fitTemperature, meanNll, stratifiedSplit, type ThresholdOptions } from './calibration';
import { FEATURE_SIZE, FEATURE_VERSION, isFeatureVector } from './features';
import { Adam, createMlp, logitsOf, lossAndGradients, serializeMlp, softmax } from './mlp';
import {
  OTHER_LABEL,
  PERSONAL_MODEL_KIND,
  PERSONAL_MODEL_VERSION,
  standardise,
  type PerClassMetric,
  type PersonalMetrics,
  type PersonalModel,
} from './model';

export interface LabeledExample {
  features: ArrayLike<number>;
  /** Voicing id, or OTHER_LABEL. */
  label: string;
}

export interface TrainOptions {
  seed: number;
  hidden: readonly number[];
  epochs: number;
  batchSize: number;
  learningRate: number;
  l2: number;
  holdOutFraction: number;
  /** Probability that a training example is augmented in a batch. */
  augmentProbability: number;
  /**
   * Per batch, this many extra synthetic 'other' examples per real example: a chord strum with one added wrong
   * note, or with a note it alone plays removed (augment.ts addWrongNote / dropUniqueNote). 0 disables.
   */
  syntheticNegatives: number;
  augment: AugmentOptions;
  threshold: ThresholdOptions;
  /** Minimum standard deviation used for standardisation. */
  minStd: number;
  /** Called after every epoch (progress UI). */
  onProgress?: (epoch: number, epochs: number, loss: number) => void;
  /** Wall clock for trainMs (default performance.now). */
  now?: () => number;
}

export const DEFAULT_TRAIN_OPTIONS: Readonly<Omit<TrainOptions, 'onProgress' | 'now'>> = Object.freeze({
  seed: 20261217,
  hidden: [64, 32],
  epochs: 160,
  batchSize: 32,
  learningRate: 3e-3,
  l2: 1e-3,
  holdOutFraction: 0.25,
  augmentProbability: 0.85,
  syntheticNegatives: 0.25,
  augment: DEFAULT_AUGMENT,
  threshold: DEFAULT_THRESHOLD_OPTIONS,
  minStd: 0.02,
});

export interface TrainResult {
  model: PersonalModel;
  metrics: PersonalMetrics;
}

/** Labels of a model trained on these examples: chords in first-seen order, then OTHER_LABEL. */
export function modelLabels(examples: readonly LabeledExample[]): string[] {
  const seen: string[] = [];
  for (const e of examples) if (e.label !== OTHER_LABEL && !seen.includes(e.label)) seen.push(e.label);
  return [...seen, OTHER_LABEL];
}

function voicingMidis(label: string): (number | null)[] | null {
  if (label === OTHER_LABEL) return null;
  const v = getVoicing(label);
  return v ? stringMidis(v) : null;
}

export function trainPersonalModel(all: readonly LabeledExample[], options: Partial<TrainOptions> = {}): TrainResult {
  const o: TrainOptions = { ...DEFAULT_TRAIN_OPTIONS, ...options };
  const now = o.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const t0 = now();
  const examples = all.filter((e) => isFeatureVector(e.features) && typeof e.label === 'string');
  const labels = modelLabels(examples);
  if (labels.length < 2 || examples.length < 4) throw new Error('not enough examples to train');
  const ys = examples.map((e) => labels.indexOf(e.label));
  const { train, test } = stratifiedSplit(
    examples.map((e) => e.label),
    o.holdOutFraction,
    o.seed ^ 0x5eed,
  );

  // Standardisation from the training split.
  const mean = new Float64Array(FEATURE_SIZE);
  const std = new Float64Array(FEATURE_SIZE);
  for (const i of train) for (let k = 0; k < FEATURE_SIZE; k++) mean[k]! += examples[i]!.features[k]! / train.length;
  for (const i of train) for (let k = 0; k < FEATURE_SIZE; k++) std[k]! += (examples[i]!.features[k]! - mean[k]!) ** 2 / train.length;
  for (let k = 0; k < FEATURE_SIZE; k++) std[k] = Math.max(o.minStd, Math.sqrt(std[k]!));

  // Class balance: every class contributes equally to the loss.
  const counts = new Array<number>(labels.length).fill(0);
  for (const i of train) counts[ys[i]!]!++;
  const present = counts.filter((c) => c > 0).length;
  const classWeight = counts.map((c) => (c > 0 ? train.length / (present * c) : 0));

  const net = createMlp([FEATURE_SIZE, ...o.hidden, labels.length], o.seed);
  const adam = new Adam(net);
  const rand = mulberry32(o.seed ^ 0xa11ce);
  const midis = labels.map(voicingMidis);
  const otherIndex = labels.indexOf(OTHER_LABEL);
  const order = [...train];
  let lastLoss = 0;
  for (let epoch = 0; epoch < o.epochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    // Cosine learning-rate decay to 10%.
    const lr = o.learningRate * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * epoch) / o.epochs)));
    let lossSum = 0;
    let batches = 0;
    for (let b = 0; b < order.length; b += o.batchSize) {
      const idx = order.slice(b, b + o.batchSize);
      const xs = idx.map((i) => {
        const e = examples[i]!;
        const raw = rand() < o.augmentProbability ? augment(e.features, rand, midis[ys[i]!]!, o.augment) : e.features;
        return standardise(raw, mean, std);
      });
      const by = idx.map((i) => ys[i]!);
      const w = idx.map((i) => classWeight[ys[i]!]!);
      // Synthetic negatives: chord strums with one wrong note added, labelled 'other'.
      if (o.syntheticNegatives > 0 && otherIndex >= 0) {
        for (const i of idx) {
          const chord = midis[ys[i]!];
          if (!chord || rand() >= o.syntheticNegatives) continue;
          const neg = rand() < 0.5 ? addWrongNote(examples[i]!.features, rand, chord) : dropUniqueNote(examples[i]!.features, rand, chord);
          if (!neg) continue;
          xs.push(standardise(rand() < o.augmentProbability ? augment(neg, rand, null, o.augment) : neg, mean, std));
          by.push(otherIndex);
          w.push(1);
        }
      }
      const { loss, grads } = lossAndGradients(net, xs, by, o.l2, w);
      adam.step(net, grads, lr);
      lossSum += loss;
      batches++;
    }
    lastLoss = batches ? lossSum / batches : 0;
    o.onProgress?.(epoch + 1, o.epochs, lastLoss);
  }

  // Hold-out: temperature, threshold, metrics.
  const testLogits = test.map((i) => logitsOf(net, standardise(examples[i]!.features, mean, std)));
  const testYs = test.map((i) => ys[i]!);
  const temperature = fitTemperature(testLogits, testYs);
  const probs = testLogits.map((z) => softmax(z, temperature));
  const wrongScores = probs.map((p, n) => {
    let w = 0;
    for (let k = 0; k < p.length; k++) if (k !== testYs[n] && k !== otherIndex) w = Math.max(w, p[k]!);
    return w;
  });
  const acceptThreshold = chooseThreshold(wrongScores, o.threshold);

  const confusion = labels.map(() => new Array<number>(labels.length).fill(0));
  let correct = 0;
  let chordN = 0;
  let chordCorrect = 0;
  let falseAccepts = 0;
  let otherN = 0;
  let otherFalse = 0;
  let accepted = 0;
  probs.forEach((p, n) => {
    let top = 0;
    for (let k = 1; k < p.length; k++) if (p[k]! > p[top]!) top = k;
    const y = testYs[n]!;
    confusion[y]![top]!++;
    if (top === y) correct++;
    const isOther = y === otherIndex;
    if (isOther) otherN++;
    else {
      chordN++;
      if (top === y) chordCorrect++;
      if (top === y && p[top]! >= acceptThreshold) accepted++;
    }
    const falseAccept = top !== y && top !== otherIndex && p[top]! >= acceptThreshold;
    if (falseAccept) {
      falseAccepts++;
      if (isOther) otherFalse++;
    }
  });
  const perClass: PerClassMetric[] = labels.map((label, k) => ({
    label,
    n: confusion[k]!.reduce((s, v) => s + v, 0),
    correct: confusion[k]![k]!,
  }));
  const metrics: PersonalMetrics = {
    heldOut: test.length,
    accuracy: test.length ? correct / test.length : 0,
    chordAccuracy: chordN ? chordCorrect / chordN : 0,
    heldOutChords: chordN,
    perClass,
    confusion,
    labels,
    falseAcceptRate: test.length ? falseAccepts / test.length : 0,
    otherFalseAcceptRate: otherN ? otherFalse / otherN : 0,
    heldOutOther: otherN,
    acceptRate: chordN ? accepted / chordN : 0,
    nllBefore: meanNll(testLogits, testYs, 1),
    nllAfter: meanNll(testLogits, testYs, temperature),
    trainExamples: train.length,
    epochs: o.epochs,
    trainMs: Math.round(now() - t0),
  };
  const model: PersonalModel = {
    kind: PERSONAL_MODEL_KIND,
    version: PERSONAL_MODEL_VERSION,
    featureVersion: FEATURE_VERSION,
    createdAt: new Date().toISOString(),
    labels,
    layers: serializeMlp(net),
    mean: Array.from(mean, (v) => Math.fround(v)),
    std: Array.from(std, (v) => Math.fround(v)),
    temperature,
    acceptThreshold,
    metrics,
  };
  return { model, metrics };
}
