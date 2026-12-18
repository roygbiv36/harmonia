import { describe, expect, it } from 'vitest';
import { requireVoicing } from '../../../catalog';
import { mulberry32 } from '../../synth';
import type { OverallVerdict, StringVerdict } from '../chord';
import { ListenerCore } from '../core';
import { renderStrum } from '../testing';
import type { ChordEvent, ListenEvent } from '../types';
import { augment, dropNote, shiftSalience } from './augment';
import { chooseThreshold, fitTemperature, meanNll, NEVER_ACCEPT, stratifiedSplit } from './calibration';
import { CHROMA_OFFSET, FEATURE_SIZE, LEVEL_INDEX, SALIENCE_BINS, SALIENCE_LO, STRING_MAX_OFFSET, isFeatureVector } from './features';
import { fuseIdentification, fuseVerdict, hasStrongWrongNote, STRONG_WRONG_NOTE } from './fusion';
import { createMlp, deserializeMlp, gaussian, logitsOf, lossAndGradients, serializeMlp, softmax } from './mlp';
import { isPersonalModel, OTHER_LABEL, personalModelLabel, predictPersonal, type PersonalModel } from './model';
import { getActivePersonalModel, onActivePersonalModel, setActivePersonalModel } from './registry';
import { trainPersonalModel, type LabeledExample } from './train';

describe('MLP', () => {
  it('forward pass: softmax sums to 1, logits have the output size', () => {
    const m = createMlp([5, 4, 3], 1);
    const z = logitsOf(m, [0.1, -0.2, 0.3, 0.5, -1]);
    expect(z).toHaveLength(3);
    const p = softmax(z);
    expect(p.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 12);
    // Temperature flattens.
    const hot = softmax(z, 5);
    expect(Math.max(...hot)).toBeLessThan(Math.max(...p));
  });

  it('backward pass matches a numerical gradient check (with L2 and example weights)', () => {
    const m = createMlp([6, 5, 4, 3], 7);
    const rand = mulberry32(3);
    // Biases start at exactly 0; move them off the ReLU kink (a unit with all-zero inputs sits at z = b = 0).
    for (const layer of m.layers) for (let i = 0; i < layer.b.length; i++) layer.b[i] = 0.1 * gaussian(rand);
    const xs = Array.from({ length: 4 }, () => Array.from({ length: 6 }, () => gaussian(rand)));
    const ys = [0, 2, 1, 2];
    const w = [1, 0.5, 2, 1];
    const l2 = 0.01;
    const { grads } = lossAndGradients(m, xs, ys, l2, w);
    const eps = 1e-6;
    let worst = 0;
    m.layers.forEach((layer, l) => {
      for (const [params, g] of [
        [layer.w, grads.w[l]!],
        [layer.b, grads.b[l]!],
      ] as const) {
        for (let i = 0; i < params.length; i += 3) {
          const keep = params[i]!;
          params[i] = keep + eps;
          const up = lossAndGradients(m, xs, ys, l2, w).loss;
          params[i] = keep - eps;
          const down = lossAndGradients(m, xs, ys, l2, w).loss;
          params[i] = keep;
          const num = (up - down) / (2 * eps);
          const err = Math.abs(num - g[i]!) / Math.max(1e-4, Math.abs(num) + Math.abs(g[i]!));
          worst = Math.max(worst, err);
        }
      }
    });
    expect(worst).toBeLessThan(1e-4);
  });

  it('serialises and deserialises to the same function (float32 precision)', () => {
    const m = createMlp([4, 3, 2], 9);
    const back = deserializeMlp(JSON.parse(JSON.stringify(serializeMlp(m))));
    const x = [0.3, -0.1, 0.7, 0.2];
    const a = logitsOf(m, x);
    const b = logitsOf(back, x);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i]!, 5);
  });
});

/** Synthetic, linearly separable "feature vectors": a salience peak at a class-specific set of bins. */
function syntheticExamples(perClass: number, labels: string[], seed: number): LabeledExample[] {
  const rand = mulberry32(seed);
  const out: LabeledExample[] = [];
  labels.forEach((label, c) => {
    for (let n = 0; n < perClass; n++) {
      const x = new Float32Array(FEATURE_SIZE);
      for (let i = 0; i < FEATURE_SIZE; i++) x[i] = Math.abs(gaussian(rand)) * 0.05;
      if (label !== OTHER_LABEL) for (const b of [c * 4, c * 4 + 7, c * 4 + 12]) x[b % SALIENCE_BINS] = 0.8 + 0.2 * rand();
      else for (let i = 0; i < SALIENCE_BINS; i++) x[i] = x[i]! + 0.3 * rand();
      x[LEVEL_INDEX] = 0.6 + 0.1 * rand();
      out.push({ features: x, label });
    }
  });
  return out;
}

describe('training', () => {
  it('converges on synthetic separable data and reports honest held-out metrics', () => {
    const labels = ['em-open', 'g-open', 'c-open', 'd-open', OTHER_LABEL];
    const examples = syntheticExamples(12, labels, 5);
    const losses: number[] = [];
    const { model, metrics } = trainPersonalModel(examples, {
      epochs: 60,
      seed: 11,
      augment: { gainDb: 3, tuningCents: 10, noise: 0.01, stringDrop: 0, tiltDb: 0 },
      syntheticNegatives: 0, // the synthetic classes are not real voicings
      onProgress: (_e, _n, loss) => losses.push(loss),
      now: () => 0,
    });
    expect(losses.at(-1)!).toBeLessThan(losses[0]! * 0.5);
    expect(metrics.heldOut).toBe(15); // 25% of 12 = 3 per class
    expect(metrics.trainExamples).toBe(45);
    expect(metrics.accuracy).toBeGreaterThanOrEqual(0.9);
    expect(metrics.confusion).toHaveLength(5);
    expect(metrics.perClass.reduce((s, c) => s + c.n, 0)).toBe(15);
    expect(isPersonalModel(model)).toBe(true);
    expect(model.labels).toEqual(labels);
    // Round trip through JSON (IndexedDB / postMessage) keeps the predictions.
    const back = JSON.parse(JSON.stringify(model)) as PersonalModel;
    const p1 = predictPersonal(model, examples[0]!.features);
    const p2 = predictPersonal(back, examples[0]!.features);
    expect(p2.label).toBe(p1.label);
    expect(p2.confidence).toBeCloseTo(p1.confidence, 4);
    expect(personalModelLabel(model)).toMatch(/^Personal model: measured \d+% on 15 of your held-out strums \(your guitar, this mic\)$/);
  });

  it('is deterministic for a seed', () => {
    const ex = syntheticExamples(6, ['em-open', 'g-open', OTHER_LABEL], 2);
    const a = trainPersonalModel(ex, { epochs: 10, seed: 4, now: () => 0 });
    const b = trainPersonalModel(ex, { epochs: 10, seed: 4, now: () => 0 });
    expect(a.model.layers).toEqual(b.model.layers);
    expect(a.metrics.accuracy).toBe(b.metrics.accuracy);
  });

  it('refuses to train on too little data', () => {
    expect(() => trainPersonalModel(syntheticExamples(1, ['em-open'], 1))).toThrow();
  });
});

describe('augmentation', () => {
  const base = (): Float32Array => {
    const x = new Float32Array(FEATURE_SIZE);
    x[52 - SALIENCE_LO] = 1; // E3
    x[55 - SALIENCE_LO] = 0.5;
    x[LEVEL_INDEX] = 0.5;
    return x;
  };

  it('a tuning shift moves salience between neighbouring bins by the interpolation fraction', () => {
    const x = base();
    shiftSalience(x, 20);
    expect(x[52 - SALIENCE_LO]).toBeCloseTo(0.8, 6);
    expect(x[53 - SALIENCE_LO]).toBeCloseTo(0.2, 6);
    const y = base();
    shiftSalience(y, -20);
    expect(y[51 - SALIENCE_LO]).toBeCloseTo(0.2, 6);
  });

  it('a string drop attenuates the note and, more gently, its octave and twelfth', () => {
    const x = new Float32Array(FEATURE_SIZE).fill(1);
    dropNote(x, 45, 0.2);
    expect(x[45 - SALIENCE_LO]).toBeCloseTo(0.2);
    expect(x[57 - SALIENCE_LO]).toBeCloseTo(0.6);
    expect(x[64 - SALIENCE_LO]).toBeCloseTo(0.6);
    expect(x[46 - SALIENCE_LO]).toBe(1);
  });

  it('keeps the vector valid, gain-normalised and consistent, and is deterministic', () => {
    const a = augment(base(), mulberry32(1), [40, 47, 52, 55, 59, 64]);
    const b = augment(base(), mulberry32(1), [40, 47, 52, 55, 59, 64]);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(isFeatureVector(a)).toBe(true);
    expect(Math.max(...a.subarray(0, SALIENCE_BINS))).toBeCloseTo(1, 6);
    expect(Math.abs(a[LEVEL_INDEX]! - 0.5)).toBeLessThanOrEqual(6 / 80 + 1e-6);
    // Chroma is re-derived from the augmented salience.
    expect(Math.max(...a.subarray(CHROMA_OFFSET, CHROMA_OFFSET + 12))).toBeCloseTo(1, 6);
    expect(a[STRING_MAX_OFFSET + 2]).toBeGreaterThan(0); // D string range covers E3
  });
});

describe('stratified split', () => {
  it('holds out 25% of every class, deterministically, and never empties a class', () => {
    const labels = [...Array(8).fill('a'), ...Array(8).fill('b'), ...Array(4).fill('c'), ...Array(2).fill('d')];
    const s = stratifiedSplit(labels, 0.25, 1);
    const count = (idx: number[], l: string) => idx.filter((i) => labels[i] === l).length;
    expect(count(s.test, 'a')).toBe(2);
    expect(count(s.test, 'b')).toBe(2);
    expect(count(s.test, 'c')).toBe(1);
    expect(count(s.test, 'd')).toBe(0);
    expect(count(s.train, 'd')).toBe(2);
    expect(new Set([...s.train, ...s.test]).size).toBe(labels.length);
    expect(stratifiedSplit(labels, 0.25, 1)).toEqual(s);
    expect(stratifiedSplit(labels, 0.25, 2)).not.toEqual(s);
  });
});

describe('temperature scaling and threshold', () => {
  it('fits T > 1 for over-confident logits and lowers the NLL', () => {
    // Over-confident: big logits, but 30% wrong.
    const logits: number[][] = [];
    const ys: number[] = [];
    for (let i = 0; i < 100; i++) {
      logits.push([8, 0, 0]);
      ys.push(i < 70 ? 0 : 1);
    }
    const t = fitTemperature(logits, ys);
    expect(t).toBeGreaterThan(2);
    expect(meanNll(logits, ys, t)).toBeLessThan(meanNll(logits, ys, 1));
    // Calibrated: p(class 0) ≈ 0.7.
    expect(softmax(logits[0]!, t)[0]).toBeCloseTo(0.7, 1);
  });

  it('fits T < 1 for under-confident logits', () => {
    const logits = Array.from({ length: 50 }, () => [0.5, 0, 0]);
    expect(fitTemperature(logits, Array(50).fill(0))).toBeLessThan(0.5);
  });

  it('chooses the smallest threshold above the floor that keeps the false-accept target', () => {
    expect(chooseThreshold([0.1, 0.2, 0.3], { targetFalseAccept: 0, floor: 0.7, ceiling: 0.995 })).toBe(0.7);
    expect(chooseThreshold([0.1, 0.9, 0.3], { targetFalseAccept: 0, floor: 0.7, ceiling: 0.995 })).toBeCloseTo(0.900001, 5);
    // One of 50 may pass at 2%.
    const scores = [0.99, 0.85, ...Array(48).fill(0.1)];
    expect(chooseThreshold(scores, { targetFalseAccept: 0.02, floor: 0.7, ceiling: 0.995 })).toBeCloseTo(0.850001, 5);
    expect(chooseThreshold([0.999], { targetFalseAccept: 0, floor: 0.7, ceiling: 0.995 })).toBe(NEVER_ACCEPT);
    expect(chooseThreshold([])).toBe(NEVER_ACCEPT);
  });
});

/** A fake model whose prediction we set directly through `predictPersonal`-shaped objects. */
function fakeModel(labels: string[], tau = 0.8): PersonalModel {
  return { labels, acceptThreshold: tau } as unknown as PersonalModel;
}
function pred(labels: string[], probs: Record<string, number>) {
  const p = Float64Array.from(labels.map((l) => probs[l] ?? 0));
  let best = 0;
  for (let i = 1; i < p.length; i++) if (p[i]! > p[best]!) best = i;
  return { probs: p, label: labels[best]!, confidence: p[best]! };
}
const sv = (status: StringVerdict['status'], confidence = 0.8, string = 0): StringVerdict => ({ string, expectedMidi: 40, status, confidence });

describe('fusion rules', () => {
  const labels = ['em-open', 'em7-open', 'g-open', OTHER_LABEL];
  const m = fakeModel(labels);
  const clean = [sv('present'), sv('present', 0.5, 1), sv('uncertain', 0, 2)];

  it('upgrades uncertain to match only when the model is confident above its threshold', () => {
    expect(fuseVerdict('uncertain', clean, pred(labels, { 'em-open': 0.9 }), 'em-open', m)).toMatchObject({ verdict: 'match', effect: 'upgraded' });
    expect(fuseVerdict('uncertain', clean, pred(labels, { 'em-open': 0.79, 'em7-open': 0.21 }), 'em-open', m).verdict).toBe('uncertain');
  });

  it('does not upgrade while the DSP hints at a mistake (conflict, or an expected-muted string left uncertain)', () => {
    const conflict = [...clean, { string: 4, expectedMidi: 59, status: 'uncertain' as const, confidence: 0, reason: 'conflict' as const }];
    expect(fuseVerdict('uncertain', conflict, pred(labels, { 'em-open': 0.99 }), 'em-open', m).verdict).toBe('uncertain');
    const ringing = [...clean, { string: 0, expectedMidi: null, status: 'uncertain' as const, confidence: 0, reason: 'weak' as const }];
    expect(fuseVerdict('uncertain', ringing, pred(labels, { 'em-open': 0.99 }), 'em-open', m).verdict).toBe('uncertain');
  });

  it('never overrides a confident DSP wrong-note', () => {
    const wrong = [...clean, sv('wrong-note', STRONG_WRONG_NOTE, 3)];
    expect(hasStrongWrongNote(wrong)).toBe(true);
    expect(fuseVerdict('uncertain', wrong, pred(labels, { 'em-open': 0.99 }), 'em-open', m)).toMatchObject({ verdict: 'uncertain', effect: 'blocked-by-wrong-note' });
    expect(fuseVerdict('not-yet', wrong, pred(labels, { 'em-open': 0.99 }), 'em-open', m)).toMatchObject({ verdict: 'not-yet', effect: 'blocked-by-wrong-note' });
    // A weak wrong-note does not block.
    const weak = [...clean, sv('wrong-note', 0.1, 3)];
    expect(fuseVerdict('uncertain', weak, pred(labels, { 'em-open': 0.99 }), 'em-open', m).verdict).toBe('match');
  });

  it('strong disagreement gives uncertain', () => {
    expect(fuseVerdict('match', clean, pred(labels, { 'em7-open': 0.97, 'em-open': 0.01 }), 'em-open', m)).toMatchObject({ verdict: 'uncertain', effect: 'disagreed' });
    // A confident 'other' (catch-all) does not veto a DSP match by default; it can, as an evaluated option.
    expect(fuseVerdict('match', clean, pred(labels, { other: 0.95, 'em-open': 0.02 }), 'em-open', m).verdict).toBe('match');
    expect(fuseVerdict('match', clean, pred(labels, { other: 0.95, 'em-open': 0.02 }), 'em-open', m, { disagreeOnOther: true, blockWeak: false }).verdict).toBe('uncertain');
    expect(fuseVerdict('not-yet', [sv('missing')], pred(labels, { 'em-open': 0.95 }), 'em-open', m)).toMatchObject({ verdict: 'uncertain', effect: 'disagreed' });
    // Mild disagreement (p_E not tiny) keeps the DSP match.
    expect(fuseVerdict('match', clean, pred(labels, { 'em7-open': 0.85, 'em-open': 0.15 }), 'em-open', m).verdict).toBe('match');
  });

  it('leaves close alone, and has no opinion about chords it was not trained on', () => {
    const verdicts: OverallVerdict[] = ['match', 'close', 'not-yet', 'uncertain'];
    for (const v of verdicts) expect(fuseVerdict(v, clean, pred(labels, { 'g-open': 1 }), 'c-open', m)).toMatchObject({ verdict: v, effect: 'no-opinion' });
    expect(fuseVerdict('close', clean, pred(labels, { 'em-open': 1 }), 'em-open', m).verdict).toBe('close');
  });

  it('identification: names an unknown only with a confident model and a clean DSP check of that chord', () => {
    const unknown = { top: [{ id: 'unknown', score: 0.2 }, { id: 'em-open', score: 0.19, verdict: 'uncertain' as const }], best: 'unknown', margin: 0.01, tuningCents: 0 };
    const ok = fuseIdentification(unknown, pred(labels, { 'em-open': 0.95 }), m, () => ({ verdict: 'uncertain', perString: clean }));
    expect(ok.identified.best).toBe('em-open');
    expect(ok.identified.top[0]!.id).toBe('em-open');
    const blocked = fuseIdentification(unknown, pred(labels, { 'em-open': 0.95 }), m, () => ({ verdict: 'uncertain', perString: [sv('wrong-note', 0.9)] }));
    expect(blocked.identified.best).toBe('unknown');
    const notCandidate = fuseIdentification(unknown, pred(labels, { 'em-open': 0.95 }), m, () => null);
    expect(notCandidate.identified.best).toBe('unknown');
    const named = { ...unknown, best: 'em-open', top: [{ id: 'em-open', score: 1, verdict: 'match' as const }] };
    expect(fuseIdentification(named, pred(labels, { 'g-open': 0.97, 'em-open': 0.01 }), m, () => null).identified.best).toBe('unknown');
  });
});

describe('registry', () => {
  it('notifies subscribers of the active model', () => {
    const seen: (PersonalModel | null)[] = [];
    const off = onActivePersonalModel((x) => seen.push(x));
    const model = fakeModel(['a', OTHER_LABEL]);
    setActivePersonalModel(model);
    setActivePersonalModel(model); // no duplicate notification
    setActivePersonalModel(null);
    off();
    setActivePersonalModel(model);
    setActivePersonalModel(null);
    expect(seen).toEqual([model, null]);
    expect(getActivePersonalModel()).toBeNull();
  });
});

describe('ListenerCore hooks', () => {
  function run(frets: (number | null)[], config: Record<string, unknown>, expected = 'em-open'): ChordEvent {
    const f = renderStrum(frets, { start: 0.3, spread: 0.01, durationSec: 1 });
    const events: ListenEvent[] = [];
    const core = new ListenerCore({ sampleRate: f.sampleRate, onEvent: (e) => events.push(e), config: { identify: 'off', ...config } });
    core.setExpectation(requireVoicing(expected));
    for (let i = 0; i < f.samples.length; i += 1024) core.push(f.samples.subarray(i, i + 1024), 2 + i / f.sampleRate);
    return events.find((e): e is ChordEvent => e.type === 'chord')!;
  }

  it('attaches the feature vector only when asked, and features reflect the chord', () => {
    const em = [...requireVoicing('em-open').frets];
    expect(run(em, {}).features).toBeUndefined();
    const e = run(em, { emitFeatures: true });
    expect(isFeatureVector(e.features)).toBe(true);
    // E (pc 4) and B (pc 11) dominate the chroma of Em.
    const chroma = e.features!.slice(CHROMA_OFFSET, CHROMA_OFFSET + 12);
    const order = chroma.map((v, pc) => ({ v, pc })).sort((a, b) => b.v - a.v);
    expect([4, 7, 11]).toContain(order[0]!.pc);
    expect(e.personal).toBeUndefined();
  });

  it('applies a personal model and reports the DSP verdict alongside the fused one', () => {
    const em = [...requireVoicing('em-open').frets];
    const raw = run(em, { emitFeatures: true });
    // A model trained on copies of this strum (and noise as 'other') must agree with a DSP match.
    const rand = mulberry32(1);
    const ex: LabeledExample[] = [];
    for (let i = 0; i < 12; i++) ex.push({ features: augment(raw.features!, rand, null), label: 'em-open' });
    for (let i = 0; i < 12; i++) {
      const x = new Float32Array(FEATURE_SIZE);
      for (let k = 0; k < SALIENCE_BINS; k++) x[k] = rand();
      ex.push({ features: x, label: OTHER_LABEL });
    }
    const { model } = trainPersonalModel(ex, { epochs: 40, now: () => 0 });
    const fused = run(em, { personal: model });
    expect(fused.personal).toBeDefined();
    expect(fused.personal!.dspVerdict).toBe(raw.verdict);
    expect(fused.personal!.label).toBe('em-open');
    expect(fused.verdict).toBe(raw.verdict === 'uncertain' && model.acceptThreshold <= fused.personal!.expectedConfidence! ? 'match' : raw.verdict);
    expect(fused.perString).toEqual(raw.perString);
  });
});

describe('synthetic negatives', () => {
  it('drops only doubled notes as positives, and builds unique-note-dropped and wrong-note negatives', async () => {
    const { doubledNotes, dropUniqueNote, addWrongNote } = await import('./augment');
    const em = [40, 47, 52, 55, 59, 64]; // E2 B2 E3 G3 B3 E4
    expect(doubledNotes(em).sort()).toEqual([40, 47, 52, 59, 64]);
    const x = new Float32Array(FEATURE_SIZE);
    for (const m of em) x[m - SALIENCE_LO] = 1;
    const noG = dropUniqueNote(x, mulberry32(1), em)!;
    expect(noG[55 - SALIENCE_LO]).toBeLessThan(0.06); // G3 is the only G
    expect(noG[40 - SALIENCE_LO]).toBe(1);
    const extra = addWrongNote(x, mulberry32(2), em)!;
    const chordPcs = new Set(em.map((m) => m % 12)); // E, G, B
    const outside = [...extra.subarray(0, SALIENCE_BINS)].some((v, i) => v > 0 && !chordPcs.has((i + SALIENCE_LO) % 12));
    expect(outside).toBe(true);
    expect(dropUniqueNote(x, mulberry32(1), [40, 52, 64])).toBeNull(); // all E: nothing unique to drop
  });
});
