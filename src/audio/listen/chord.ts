/**
 * Expectation-driven chord verification and closed-set identification (pure, deterministic).
 *
 * Both work on one analysis frame taken shortly after a strum (see core.ts for timing):
 *
 * verify(expected): for each string, the expected note competes with the likely mistakes on that
 *   string (adjacent fret, the open string where a mute was expected, the note a neighbouring
 *   catalog chord would put there). A note's presence score combines two residual-increase
 *   measures from the template fit (analysis.ts). Each string gets present / missing / wrong-note /
 *   muted / uncertain, and the chord gets match / close / not-yet / uncertain.
 *
 * identify(candidates): which catalog voicing (from a candidate subset, default all 21) best
 *   explains the frame, or 'unknown'.
 *
 * Honesty rules built in:
 * - A string whose expected note only doubles another string's note at the octave / twelfth (all
 *   its low partials coincide with other notes' partials) cannot be confirmed or refuted from one
 *   microphone frame. It is reported 'uncertain' with reason 'masked'; it is never called missing.
 * - 'match' requires every unmasked string to be positively present and no likely mistake heard.
 * - Weak or non-harmonic input → 'uncertain', never a guess.
 */
import { STANDARD_TUNING } from '../../domain/pitch';
import type { Voicing } from '../../domain/types';
import { VOICINGS } from '../../catalog/voicings';
import { computeSpectrum, frameLengthFor, lowEvidence, NoteModel, type AnalysisConfig, type Spectrum, type SubsetFit } from './analysis';
import { estimateTuning, type TuningEstimate } from './tuning';

export type StringStatus = 'present' | 'missing' | 'wrong-note' | 'muted' | 'uncertain';
export type OverallVerdict = 'match' | 'close' | 'not-yet' | 'uncertain';
export type UncertainReason = 'masked' | 'weak' | 'conflict' | 'low-signal';

export interface StringVerdict {
  /** 0 = low E … 5 = high E. */
  string: number;
  /** Expected sounding MIDI, or null when the string should be muted. */
  expectedMidi: number | null;
  /**
   * present: the expected note is heard. missing: an unmasked expected note is clearly absent.
   * wrong-note: a different note is heard on this string (adjacent fret, neighbour chord's note,
   * or an open string where a mute was expected) — see heardMidi. muted: a string that should be
   * muted is silent, as intended. uncertain: the evidence does not allow a call (see reason).
   */
  status: StringStatus;
  heardMidi?: number;
  /** 0…1, how far the evidence is past the decision threshold. */
  confidence: number;
  reason?: UncertainReason;
}

export interface ChordVerification {
  verdict: OverallVerdict;
  perString: StringVerdict[];
  /** 0…1. */
  confidence: number;
  tuningCents: number;
  /** Fraction of the (whitened) spectrum explained by the candidate notes. */
  explained: number;
}

/** Decision thresholds. Tuned on the dev split of the synthetic corpus (see the ADR). */
export interface VerifyThresholds {
  /** Weight of the low-partial evidence in the presence score. */
  lowWeight: number;
  /** Presence score needed to call an expected note present. */
  present: number;
  /** …and the low-partial evidence it needs as well (a real note shows up in its first partials;
   *  misfit picked up elsewhere does not). */
  presentLow: number;
  /** Presence score at or below which an unmasked expected note may be called missing. */
  absent: number;
  /** Presence score needed to call a mistake note heard (wrong fret / unwanted open string). */
  mistake: number;
  /** A mistake note must also show at least this much low-partial evidence. */
  mistakeLow: number;
  /** A mistake note must also beat the expected note's score by this factor. */
  mistakeMargin: number;
  /** Detectability (share of a note's typical spectrum the other sounding notes cannot explain)
   *  below which an expected note counts as masked: never called present or missing. */
  maskedUniqueness: number;
  /** Below this explained fraction the frame is not a harmonic sound we can judge. */
  minExplained: number;
  /** Frame RMS below this is too quiet to judge. */
  minRms: number;
  /** Masked strings left uncertain that still allow a 'match'. */
  maxMaskedUncertain: number;
}

export const DEFAULT_THRESHOLDS: Readonly<VerifyThresholds> = Object.freeze({
  lowWeight: 1,
  present: 0.03,
  presentLow: 0.004,
  absent: 0.02,
  mistake: 0.02,
  mistakeLow: 0.02,
  mistakeMargin: 1.5,
  maskedUniqueness: 0.4,
  minExplained: 0.45,
  minRms: 0.0015,
  maxMaskedUncertain: 3,
});

/** Expected sounding MIDI per string for a voicing (null = muted). */
export function stringMidis(v: Pick<Voicing, 'frets'>): (number | null)[] {
  return v.frets.map((f, s) => (f === null ? null : STANDARD_TUNING.openMidi[s]! + f));
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export interface AnalyzeOptions {
  /** Global tuning in cents; estimated from the frame when omitted. */
  tuningCents?: number;
  thresholds?: Partial<VerifyThresholds>;
  /** Neighbour voicings whose differing notes count as likely mistakes (default: catalog voicings
   *  that differ from the expected one on one or two strings). */
  neighbors?: readonly Voicing[];
  analysis?: Partial<AnalysisConfig>;
  /** Shared note model (internal: lets identification reuse fits across candidates). */
  model?: NoteModel;
}

/** Catalog voicings that differ from `v` on one or two strings. */
export function nearNeighbors(v: Pick<Voicing, 'id' | 'frets'>, pool: readonly Voicing[] = VOICINGS): Voicing[] {
  return pool.filter((o) => {
    if (o.id === v.id) return false;
    let diff = 0;
    for (let s = 0; s < 6; s++) if (o.frets[s] !== v.frets[s]) diff++;
    return diff >= 1 && diff <= 2;
  });
}

/** Likely mistakes per string for an expected voicing. */
export function mistakeNotes(expected: Pick<Voicing, 'id' | 'frets'>, neighbors: readonly Voicing[]): number[][] {
  const exp = stringMidis(expected);
  return exp.map((e, s) => {
    const open = STANDARD_TUNING.openMidi[s]!;
    const out = new Set<number>();
    if (e === null) out.add(open);
    else {
      out.add(e + 1);
      if (e > open) out.add(e - 1);
    }
    for (const n of neighbors) {
      const f = n.frets[s];
      if (f === null || f === undefined) continue;
      const m = open + f;
      if (m !== e) out.add(m);
    }
    return [...out].sort((a, b) => a - b);
  });
}

/**
 * Verify a frame against the voicing the learner is meant to play. Pure: give it the samples of the
 * analysis window (≈ 128–170 ms starting after the strum's attack) and the sample rate.
 */
export function verifyFrame(
  frame: ArrayLike<number>,
  sampleRate: number,
  expected: Pick<Voicing, 'id' | 'frets'>,
  opts: AnalyzeOptions = {},
): ChordVerification {
  const spectrum = computeSpectrum(frame, sampleRate, opts.analysis);
  return verifySpectrum(spectrum, expected, opts);
}

/** As verifyFrame, on a prepared spectrum. */
export function verifySpectrum(
  s: Spectrum,
  expected: Pick<Voicing, 'id' | 'frets'>,
  opts: AnalyzeOptions = {},
): ChordVerification {
  return decideVerification(prepareVerification(s, expected, opts), opts.thresholds);
}

/** Evidence for one candidate note on one string (fractions of the expected model's explained energy). */
export interface NoteEvidence {
  midi: number;
  /** Residual drop when this note is added to the other strings' notes. */
  evidence: number;
  /** The same drop measured on the note's first four partials only. */
  evidenceLow: number;
}

/** Pairwise test of a likely mistake against the expected note on the same string. */
export interface MistakeEvidence extends NoteEvidence {
  /** For an expected-muted string: how detectable this note would be among the other notes (0…1). */
  detectability: number;
  /**
   * For a string with an expected note e: `evidence`/`evidenceLow` measure what the mistake m explains
   * BEYOND e (m added to base ∪ {e}), and `expectedBeyond` what e explains beyond m (e added to
   * base ∪ {m}). A real wrong note scores high on the first and low on the second; a semitone
   * neighbour that merely overlaps a correctly played note scores low on the first.
   * For a string that should be muted, `evidence` is m added to the full expected chord and
   * `expectedBeyond` is 0.
   */
  expectedBeyond: number;
}

/** Per-string hypothesis-test results. */
export interface StringEvidence {
  string: number;
  expectedMidi: number | null;
  /** Evidence for the expected note (null for a string that should be muted). */
  expected: NoteEvidence | null;
  /** Evidence for each likely mistake on this string (excluding notes another string is meant to play). */
  mistakes: MistakeEvidence[];
  /** Share of the expected note's typical template the other strings cannot reproduce (1 = unmasked). */
  detectability: number;
}

/** Everything verification needs from the signal; thresholds are applied separately. */
export interface PreparedVerification {
  expected: (number | null)[];
  /** Decoded configuration: what each string most plausibly played (null = nothing heard). */
  decoded: (number | null)[];
  strings: StringEvidence[];
  /** Explained fraction of the whitened spectrum for the expected notes alone. */
  explained: number;
  rms: number;
  tuningCents: number;
}

/**
 * Internal prior of the string-aware decoder: a deviation from the expected chord must reduce the
 * residual by at least this score (evidence + 3 × low-partial evidence, as a fraction of the
 * explained energy) to be adopted. The final verdict thresholds are applied afterwards.
 */
const DECODE_DEVIATION_COST = 0.06;

/**
 * Fit the expected notes and test each string's alternatives (the expensive part).
 *
 * 1. String-aware decoding: start from the expected chord; for each string in turn try its likely
 *    mistakes (and, for a muted string, its open note) given the other strings' current choices, and
 *    adopt a mistake only if it explains clearly more than the expected note (prior cost above).
 *    Two sweeps. This stops one real wrong note (e.g. C3 on the A string) from making its own
 *    partials (C4) look like a second mistake on another string.
 * 2. Final evidence per string, against the decoded configuration of the other strings:
 *    - expected note: residual drop when it is added;
 *    - each mistake: what it explains beyond the expected note, and what the expected note explains
 *      beyond it (pairwise test, so a semitone neighbour that merely overlaps a correct note does not
 *      count).
 *    Candidates are tested one at a time against the same base, so semitone neighbours never split
 *    each other's energy.
 */
export function prepareVerification(
  s: Spectrum,
  expected: Pick<Voicing, 'id' | 'frets'>,
  opts: Omit<AnalyzeOptions, 'thresholds'> = {},
): PreparedVerification {
  const tuning: TuningEstimate = opts.tuningCents !== undefined ? { cents: opts.tuningCents, confidence: 1, peaks: 0 } : estimateTuning(s);
  const exp = stringMidis(expected);
  const neighbors = opts.neighbors ?? nearNeighbors(expected);
  const mistakesAll = mistakeNotes(expected, neighbors);
  const expectedNotes = exp.filter((m): m is number => m !== null);
  const expectedSet = new Set(expectedNotes);
  const mistakes = mistakesAll.map((ms) => ms.filter((m) => !expectedSet.has(m)));
  const candidates = new Set<number>(expectedNotes);
  mistakes.forEach((ms) => ms.forEach((m) => candidates.add(m)));
  const model = opts.model && [...candidates].every((m) => opts.model!.has(m)) ? opts.model : new NoteModel(s, [...candidates], { tuningCents: tuning.cents });
  const full = model.fit(expectedNotes);
  const norm = Math.max(s.energy - full.residual, s.energy * 0.05, 1e-30);
  const notesOf = (config: readonly (number | null)[], skip: number): number[] =>
    config.filter((m, j): m is number => m !== null && j !== skip);
  const gain = (c: number, without: SubsetFit, withC: SubsetFit): NoteEvidence => ({
    midi: c,
    evidence: Math.max(0, without.residual - withC.residual) / norm,
    evidenceLow: lowEvidence(model, c, without, withC) / norm,
  });

  // 1. Decode.
  const decoded: (number | null)[] = [...exp];
  for (let sweep = 0; sweep < 2; sweep++) {
    let changed = false;
    for (let si = 0; si < 6; si++) {
      const others = notesOf(decoded, si);
      const e = exp[si] ?? null;
      const ref = e === null ? model.fit(others) : model.fit([...others, e]);
      let best: number | null = e;
      let bestGain = 0;
      for (const m of mistakes[si]!) {
        const withM = model.fit([...others, m]);
        const g = gain(m, ref, e === null ? withM : model.fit([...others, e, m]));
        const score = g.evidence + 3 * g.evidenceLow;
        if (score < DECODE_DEVIATION_COST) continue;
        if (e !== null) {
          // The expected note must add little beyond the mistake for the mistake to replace it.
          const back = gain(e, withM, model.fit([...others, e, m]));
          if (back.evidence + 3 * back.evidenceLow > 0.5 * score) continue;
          // And the mistake alone must explain the frame better than the expected note alone.
          if (withM.residual >= ref.residual) continue;
        }
        if (score > bestGain) {
          bestGain = score;
          best = m;
        }
      }
      if (best !== decoded[si]) {
        decoded[si] = best;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 2. Final evidence against the decoded configuration of the other strings.
  const strings: StringEvidence[] = exp.map((e, si) => {
    const others = notesOf(decoded, si);
    const base = model.fit(others);
    const withE = e === null ? base : model.fit([...others, e]);
    const mistakeTest = (m: number): MistakeEvidence => {
      if (e === null) {
        return { ...gain(m, base, model.fit([...others, m])), expectedBeyond: 0, detectability: model.detectability(m, others) };
      }
      const both = model.fit([...others, e, m]);
      const onlyM = model.fit([...others, m]);
      return { ...gain(m, withE, both), expectedBeyond: gain(e, onlyM, both).evidence, detectability: 1 };
    };
    return {
      string: si,
      expectedMidi: e,
      expected: e === null ? null : gain(e, base, withE),
      mistakes: mistakes[si]!.map(mistakeTest),
      detectability: e === null ? 1 : model.detectability(e, others),
    };
  });
  return {
    expected: exp,
    decoded,
    strings,
    explained: s.energy > 0 ? 1 - full.residual / s.energy : 0,
    rms: s.rms,
    tuningCents: tuning.cents,
  };
}

function scoreOf(n: NoteEvidence, t: Pick<VerifyThresholds, 'lowWeight'>): number {
  return n.evidence + t.lowWeight * n.evidenceLow;
}

/** Apply decision thresholds to a prepared verification. */
export function decideVerification(p: PreparedVerification, thresholds?: Partial<VerifyThresholds>): ChordVerification {
  const t: VerifyThresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const weakFrame = !(p.rms >= t.minRms) || p.explained < t.minExplained;

  const perString: StringVerdict[] = p.strings.map((se) => {
    const s = se.string;
    const e = se.expectedMidi;
    if (weakFrame) return { string: s, expectedMidi: e, status: 'uncertain', confidence: 0, reason: 'low-signal' };
    // Heard mistakes need both whole-spectrum and low-partial evidence; any mistake evidence at all
    // prevents confirming that a string is cleanly muted.
    let bestMistake: number | null = null;
    let bestMistakeScore = 0;
    let bestExpectedBeyond = 0;
    let anyMistakeScore = 0;
    for (const m of se.mistakes) {
      const z = scoreOf(m, t);
      anyMistakeScore = Math.max(anyMistakeScore, z);
      if (m.evidenceLow < t.mistakeLow) continue;
      if (z > bestMistakeScore) {
        bestMistakeScore = z;
        bestMistake = m.midi;
        bestExpectedBeyond = m.expectedBeyond;
      }
    }
    const mistakeConfidence = clamp01((bestMistakeScore - t.mistake) / t.mistake + 0.5);
    if (e === null || !se.expected) {
      if (bestMistake !== null && bestMistakeScore >= t.mistake) {
        return { string: s, expectedMidi: null, status: 'wrong-note', heardMidi: bestMistake, confidence: mistakeConfidence };
      }
      if (anyMistakeScore <= t.absent) {
        // Silence on this string is only provable if a note it could ring would be audible. A
        // masked note that would become the new bass changes the chord, so it blocks a match.
        const lowestExpected = Math.min(...p.expected.filter((m): m is number => m !== null));
        const hiddenBass = se.mistakes.some((m) => m.midi < lowestExpected && m.detectability < t.maskedUniqueness);
        if (hiddenBass) return { string: s, expectedMidi: null, status: 'uncertain', confidence: 0, reason: 'masked' };
        return { string: s, expectedMidi: null, status: 'muted', confidence: clamp01(1 - (anyMistakeScore / t.absent) * 0.5) };
      }
      return { string: s, expectedMidi: null, status: 'uncertain', confidence: 0, reason: 'weak' };
    }
    const ze = scoreOf(se.expected, t);
    const masked = se.detectability < t.maskedUniqueness;
    if (bestMistake !== null && bestMistakeScore >= t.mistake) {
      // The mistake explains energy the expected note cannot. If the expected note adds little
      // beyond the mistake, the string plays the mistake; otherwise both seem to sound, which one
      // string cannot do (another string may be off, or the frame is ambiguous).
      if (bestExpectedBeyond * t.mistakeMargin <= bestMistakeScore) {
        return { string: s, expectedMidi: e, status: 'wrong-note', heardMidi: bestMistake, confidence: mistakeConfidence };
      }
      return { string: s, expectedMidi: e, status: 'uncertain', confidence: 0, reason: 'conflict' };
    }
    // A masked note's evidence is unreliable in both directions (it measures model misfit more than
    // the note), so it is never confirmed and never called missing.
    if (masked) return { string: s, expectedMidi: e, status: 'uncertain', confidence: 0, reason: 'masked' };
    if (ze >= t.present && se.expected.evidenceLow >= t.presentLow) return { string: s, expectedMidi: e, status: 'present', confidence: clamp01((ze - t.present) / t.present + 0.5) };
    if (ze <= t.absent) return { string: s, expectedMidi: e, status: 'missing', confidence: clamp01(1 - (ze / t.absent) * 0.5) };
    return { string: s, expectedMidi: e, status: 'uncertain', confidence: 0, reason: 'weak' };
  });

  const verdict = overallVerdict(perString, t, weakFrame);
  const confidence = weakFrame ? 0 : perString.reduce((a, q) => a + (q.status === 'uncertain' ? 0 : q.confidence), 0) / perString.length;
  return { verdict, perString, confidence, tuningCents: p.tuningCents, explained: p.explained };
}

function overallVerdict(perString: readonly StringVerdict[], t: VerifyThresholds, weakFrame: boolean): OverallVerdict {
  if (weakFrame) return 'uncertain';
  const wrong = perString.filter((p) => p.status === 'wrong-note').length;
  const missing = perString.filter((p) => p.status === 'missing').length;
  const present = perString.filter((p) => p.status === 'present');
  const presentPcs = new Set(present.map((p) => (p.expectedMidi ?? 0) % 12));
  const masked = perString.filter((p) => p.status === 'uncertain' && p.reason === 'masked');
  // A masked string may stay unverified only when it merely doubles a pitch class that another
  // string is confirmed to play (losing it does not change the chord's pitch-class content).
  const maskedDoublings = masked.filter((p) => p.expectedMidi !== null && presentPcs.has(p.expectedMidi % 12)).length;
  const maskedUnique = masked.length - maskedDoublings;
  const otherUncertain = perString.filter((p) => p.status === 'uncertain' && p.reason !== 'masked').length;
  const problems = wrong + missing;
  if (problems === 0) {
    if (otherUncertain === 0 && maskedUnique === 0 && maskedDoublings <= t.maxMaskedUncertain && present.length >= 2) return 'match';
    return 'uncertain';
  }
  if (problems === 1 && present.length >= 2) return 'close';
  if (present.length + problems < 2) return 'uncertain';
  return 'not-yet';
}

export interface IdentifyCandidate {
  /** Voicing id, or 'unknown'. */
  id: string;
  /** Higher is better; comparable within one call (≈ −2 … 1). */
  score: number;
  /** The verification verdict this candidate got (absent for 'unknown'). */
  verdict?: OverallVerdict;
}

export interface Identification {
  /** Best three, 'unknown' included when it ranks. */
  top: IdentifyCandidate[];
  /** Best voicing id, or 'unknown'. */
  best: string;
  /** Score gap between the best and second-best voicing. */
  margin: number;
  tuningCents: number;
}

export interface IdentifyOptions {
  /** Candidate voicing subset (e.g. the current neighbours). Default: the whole catalog. */
  candidates?: readonly Voicing[];
  tuningCents?: number;
  thresholds?: Partial<VerifyThresholds>;
  analysis?: Partial<AnalysisConfig>;
  /** Required score gap between the best voicing and the runner-up. Default 0.15. */
  minMargin?: number;
}

/** Identify which candidate voicing a frame most likely contains. */
export function identifyFrame(frame: ArrayLike<number>, sampleRate: number, opts: IdentifyOptions = {}): Identification {
  return identifySpectrum(computeSpectrum(frame, sampleRate, opts.analysis), opts);
}

/** Verification of every candidate against the same frame (the expensive part). */
export interface PreparedIdentification {
  pool: readonly Voicing[];
  prepared: PreparedVerification[];
  tuningCents: number;
}

/**
 * Closed-set identification by verification: the frame is verified against every candidate voicing,
 * with the OTHER candidates' differing notes as that candidate's likely mistakes (plus adjacent
 * frets and open strings). All candidates share one note model, so fits are reused.
 */
export function prepareIdentification(s: Spectrum, opts: Pick<IdentifyOptions, 'candidates' | 'tuningCents'> = {}): PreparedIdentification {
  const pool = opts.candidates && opts.candidates.length ? opts.candidates : VOICINGS;
  const tuningCents = opts.tuningCents ?? estimateTuning(s).cents;
  const all = new Set<number>();
  const plans = pool.map((v) => {
    const neighbors = pool.filter((o) => o.id !== v.id);
    for (const m of stringMidis(v)) if (m !== null) all.add(m);
    for (const ms of mistakeNotes(v, neighbors)) for (const m of ms) all.add(m);
    return { v, neighbors };
  });
  const model = new NoteModel(s, [...all], { tuningCents });
  const prepared = plans.map(({ v, neighbors }) => prepareVerification(s, v, { tuningCents, neighbors, model }));
  return { pool, prepared, tuningCents };
}

export function identifySpectrum(s: Spectrum, opts: IdentifyOptions = {}): Identification {
  return decideIdentification(prepareIdentification(s, opts), opts);
}

const STATUS_SCORE: Record<StringStatus, number> = { present: 1, muted: 0.5, uncertain: 0, missing: -1.5, 'wrong-note': -2 };
const VERDICT_BONUS: Record<OverallVerdict, number> = { match: 1, close: 0, 'not-yet': -0.5, uncertain: -0.25 };

/** Score each candidate from its verification and pick the best (or 'unknown'). */
export function decideIdentification(
  p: PreparedIdentification,
  opts: Pick<IdentifyOptions, 'thresholds' | 'minMargin'> = {},
): Identification {
  const minMargin = opts.minMargin ?? 0.15;
  const scored: IdentifyCandidate[] = p.pool.map((v, i) => {
    const r = decideVerification(p.prepared[i]!, opts.thresholds);
    let sum = 0;
    for (const q of r.perString) sum += STATUS_SCORE[q.status] * (q.status === 'uncertain' ? 1 : 0.5 + 0.5 * q.confidence) - (q.reason === 'conflict' ? 0.5 : 0);
    return { id: v.id, score: sum / 6 + VERDICT_BONUS[r.verdict], verdict: r.verdict };
  });
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const first = scored[0];
  const second = scored[1];
  const margin = first ? first.score - (second?.score ?? -Infinity) : 0;
  // Only a verified match can be named; and it must clearly beat the runner-up.
  const unknownWins = !first || first.verdict !== 'match' || (second !== undefined && margin < minMargin);
  const bestScore = first?.score ?? 0;
  const unknown: IdentifyCandidate = { id: 'unknown', score: unknownWins ? bestScore + 1e-6 : bestScore - 1e-6 };
  const ranked = unknownWins ? [unknown, ...scored] : [scored[0]!, unknown, ...scored.slice(1)];
  return { top: ranked.slice(0, 3), best: ranked[0]!.id, margin: Number.isFinite(margin) ? Math.max(0, margin) : 1, tuningCents: p.tuningCents };
}

/** Analysis window length in samples for the default window. */
export function defaultFrameLength(sampleRate: number, seconds = 0.17): number {
  return frameLengthFor(seconds, sampleRate);
}
