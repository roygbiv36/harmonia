/**
 * The personal chord model as stored and used at inference (docs/adr/0019-personal-model-and-voice.md): a tiny MLP
 * over the strum feature vector (features.ts), with input standardisation, a temperature for calibrated confidence,
 * the accept threshold calibrated on the learner's held-out strums, and the held-out metrics shown in the UI.
 * Plain data only, so it can be structured-cloned into the listening worker and stored in IndexedDB.
 */
import { FEATURE_SIZE, FEATURE_VERSION } from './features';
import { deserializeMlp, logitsOf, softmax, type Mlp, type SerializedLayer } from './mlp';

export const PERSONAL_MODEL_KIND = 'harmonia-personal-chord-model';
/** Bump when the stored model format changes; older models are ignored (the learner re-trains). */
export const PERSONAL_MODEL_VERSION = 1;
/** Class label for "not one of the calibrated chords" (noise, muted brushes, wrong chords). */
export const OTHER_LABEL = 'other';

export interface PerClassMetric {
  label: string;
  /** Held-out examples of this class. */
  n: number;
  /** …of which the model's top prediction was right. */
  correct: number;
}

export interface PersonalMetrics {
  /** Held-out examples (all classes). The UI's "N of your held-out strums". */
  heldOut: number;
  /** Top-1 accuracy on all held-out examples, 0…1. */
  accuracy: number;
  /** Top-1 accuracy on held-out chord strums only (not 'other'). */
  chordAccuracy: number;
  heldOutChords: number;
  perClass: PerClassMetric[];
  /** confusion[true][predicted], indices into `labels`. */
  confusion: number[][];
  labels: string[];
  /**
   * False-accept rate at the accept threshold: share of held-out examples whose top label is a chord they are NOT,
   * with confidence ≥ threshold. Over every held-out example (chords and 'other').
   */
  falseAcceptRate: number;
  /** The same, on held-out 'other' examples only (noise, muted brushes, deliberate wrong chords). */
  otherFalseAcceptRate: number;
  heldOutOther: number;
  /** Share of held-out chord strums the model accepts (right label, confidence ≥ threshold). */
  acceptRate: number;
  /** Mean NLL on the hold-out before and after temperature scaling. */
  nllBefore: number;
  nllAfter: number;
  trainExamples: number;
  epochs: number;
  trainMs: number;
}

export interface PersonalModel {
  kind: typeof PERSONAL_MODEL_KIND;
  version: number;
  featureVersion: number;
  /** ISO time the model was trained. */
  createdAt: string;
  /** Class labels: voicing ids, plus OTHER_LABEL. */
  labels: string[];
  layers: SerializedLayer[];
  /** Input standardisation: (x − mean) / std. */
  mean: number[];
  std: number[];
  /** Softmax temperature fitted on the hold-out (calibrated confidence). */
  temperature: number;
  /**
   * Confidence at or above which the model may upgrade an 'uncertain' DSP verdict, chosen on the hold-out so the
   * false-accept rate there is at most the target (and never below a floor). > 1 means "never".
   */
  acceptThreshold: number;
  metrics: PersonalMetrics;
}

export interface PersonalPrediction {
  /** Calibrated class probabilities, aligned with model.labels. */
  probs: Float64Array;
  /** Top label and its calibrated probability. */
  label: string;
  confidence: number;
}

/** True when `m` is a usable model of the current format. */
export function isPersonalModel(m: unknown): m is PersonalModel {
  if (!m || typeof m !== 'object') return false;
  const x = m as Partial<PersonalModel>;
  return (
    x.kind === PERSONAL_MODEL_KIND &&
    x.version === PERSONAL_MODEL_VERSION &&
    x.featureVersion === FEATURE_VERSION &&
    Array.isArray(x.labels) &&
    x.labels.length >= 2 &&
    Array.isArray(x.layers) &&
    x.layers.length >= 1 &&
    x.layers[0]!.inSize === FEATURE_SIZE &&
    x.layers.at(-1)!.outSize === x.labels.length &&
    Array.isArray(x.mean) &&
    x.mean.length === FEATURE_SIZE &&
    Array.isArray(x.std) &&
    x.std.length === FEATURE_SIZE &&
    typeof x.temperature === 'number' &&
    typeof x.acceptThreshold === 'number' &&
    !!x.metrics
  );
}

/** Standardise a feature vector with the model's statistics. */
export function standardise(x: ArrayLike<number>, mean: ArrayLike<number>, std: ArrayLike<number>): Float64Array {
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = (x[i]! - mean[i]!) / (std[i]! || 1);
  return out;
}

const cache = new WeakMap<PersonalModel, Mlp>();
function netOf(model: PersonalModel): Mlp {
  let net = cache.get(model);
  if (!net) {
    net = deserializeMlp(model.layers);
    cache.set(model, net);
  }
  return net;
}

/** Calibrated prediction for one feature vector. */
export function predictPersonal(model: PersonalModel, features: ArrayLike<number>): PersonalPrediction {
  const probs = softmax(logitsOf(netOf(model), standardise(features, model.mean, model.std)), model.temperature);
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i]! > probs[best]!) best = i;
  return { probs, label: model.labels[best]!, confidence: probs[best]! };
}

/** Probability the model gives `label` (null when the model was not trained on it). */
export function probabilityOf(model: PersonalModel, p: PersonalPrediction, label: string): number | null {
  const i = model.labels.indexOf(label);
  return i >= 0 ? p.probs[i]! : null;
}

/** The honest one-line label for settings and the overlay. */
export function personalModelLabel(model: Pick<PersonalModel, 'metrics'> | null): string {
  if (!model) return 'Personal model: not trained yet. Listening uses the general engine (beta).';
  const pct = Math.round(model.metrics.accuracy * 100);
  return `Personal model: measured ${pct}% on ${model.metrics.heldOut} of your held-out strums (your guitar, this mic)`;
}
