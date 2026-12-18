/**
 * Fusing the personal model with the DSP verdicts (docs/adr/0019-personal-model-and-voice.md). The DSP stays in
 * charge; the personal model can only resolve its doubt, never silence its evidence:
 *
 *   DSP verdict   personal says "it is E" (p_E ≥ τ)       personal names ANOTHER calibrated chord (p_X ≥ τ, p_E < 0.05)
 *   match         match                                    uncertain   (strong disagreement)
 *   uncertain     match, unless a confident wrong-note     uncertain
 *   close         close                                    close
 *   not-yet       uncertain, unless a confident wrong-note not-yet
 *
 *   - τ is the model's accept threshold, calibrated on the learner's held-out strums (calibration.ts).
 *   - A "confident wrong-note" is a DSP per-string 'wrong-note' with confidence ≥ STRONG_WRONG_NOTE. The personal
 *     model never overrides it.
 *   - Nor does it upgrade while the DSP holds a hint of a mistake: a string 'uncertain' because a mistake note
 *     competes with the expected one ('conflict'), or a string that should be MUTED left 'uncertain' (an open string
 *     may be ringing). Measured on the synthetic owner guitar: without this guard, extra-open-string mistakes that the
 *     phone EQ hides were upgraded to matches.
 *   - A confident 'other' (the model's catch-all for noise, muted brushes and wrong shapes) does NOT veto a DSP match
 *     by default (FusionOptions.disagreeOnOther). Measured on the synthetic owner guitar it prevented no false match
 *     and, in a different room, turned 18% of correct strums into "strum again" (ADR 0019).
 *   - When the model was not trained on the expected chord it has no opinion and the DSP verdict stands.
 *   - Per-string feedback always comes from the DSP, unchanged.
 * Identification: the model can name a chord the DSP left 'unknown' only when it is confident, the chord is a
 * candidate, and the DSP's own verification of that chord is 'match' or 'uncertain' with no confident wrong-note; a
 * DSP-named chord becomes 'unknown' when the model confidently names another calibrated chord.
 */
import type { Identification, IdentifyCandidate, OverallVerdict, StringVerdict } from '../chord';
import { OTHER_LABEL, probabilityOf, type PersonalModel, type PersonalPrediction } from './model';

/** DSP wrong-note confidence at or above which the personal model may not upgrade or soften a verdict. */
export const STRONG_WRONG_NOTE = 0.3;
/** Below this probability for the expected chord, a confident other label counts as strong disagreement. */
export const DISAGREE_MAX_EXPECTED = 0.05;

export type FusionEffect = 'no-opinion' | 'agreed' | 'upgraded' | 'disagreed' | 'blocked-by-wrong-note' | 'unchanged';

export interface PersonalOpinion {
  /** The model's top label (a voicing id or 'other') and its calibrated probability. */
  label: string;
  confidence: number;
  /** Calibrated probability of the expected chord (null: no expectation, or not a trained class). */
  expectedConfidence: number | null;
  /** What the DSP alone said. */
  dspVerdict: OverallVerdict | null;
  dspBest?: string;
  /** What the fusion did to the verdict. */
  effect: FusionEffect;
}

export function hasStrongWrongNote(perString: readonly StringVerdict[], min = STRONG_WRONG_NOTE): boolean {
  return perString.some((s) => s.status === 'wrong-note' && s.confidence >= min);
}

export interface FusionOptions {
  /** A confident 'other' (not any calibrated chord) counts as strong disagreement with a DSP match. */
  disagreeOnOther: boolean;
  /** Also block upgrades when an expected note is 'uncertain' for lack of evidence ('weak'). */
  blockWeak: boolean;
}

export const DEFAULT_FUSION: Readonly<FusionOptions> = Object.freeze({ disagreeOnOther: false, blockWeak: false });

/** The DSP has a hint of a mistake that the personal model may not talk away (see the header). */
export function hasMistakeHint(perString: readonly StringVerdict[], blockWeak = false): boolean {
  return perString.some((s) => s.status === 'uncertain' && (s.reason === 'conflict' || s.expectedMidi === null || (blockWeak && s.reason === 'weak')));
}

/** The fused verdict for an expectation. */
export function fuseVerdict(
  dsp: OverallVerdict,
  perString: readonly StringVerdict[],
  prediction: PersonalPrediction,
  expectedId: string,
  model: PersonalModel,
  opts: FusionOptions = DEFAULT_FUSION,
): { verdict: OverallVerdict; effect: FusionEffect; expectedConfidence: number | null } {
  const pE = probabilityOf(model, prediction, expectedId);
  if (pE === null) return { verdict: dsp, effect: 'no-opinion', expectedConfidence: null };
  const tau = model.acceptThreshold;
  const saysE = pE >= tau;
  const saysOther =
    !saysE &&
    prediction.label !== expectedId &&
    (opts.disagreeOnOther || prediction.label !== OTHER_LABEL) &&
    prediction.confidence >= tau &&
    pE < DISAGREE_MAX_EXPECTED;
  const wrong = hasStrongWrongNote(perString);
  const hint = hasMistakeHint(perString, opts.blockWeak);
  switch (dsp) {
    case 'match':
      if (saysOther) return { verdict: 'uncertain', effect: 'disagreed', expectedConfidence: pE };
      return { verdict: 'match', effect: saysE ? 'agreed' : 'unchanged', expectedConfidence: pE };
    case 'uncertain':
      if (saysE && (wrong || hint)) return { verdict: 'uncertain', effect: 'blocked-by-wrong-note', expectedConfidence: pE };
      if (saysE) return { verdict: 'match', effect: 'upgraded', expectedConfidence: pE };
      return { verdict: 'uncertain', effect: saysOther ? 'agreed' : 'unchanged', expectedConfidence: pE };
    case 'not-yet':
      if (saysE && wrong) return { verdict: 'not-yet', effect: 'blocked-by-wrong-note', expectedConfidence: pE };
      if (saysE) return { verdict: 'uncertain', effect: 'disagreed', expectedConfidence: pE };
      return { verdict: 'not-yet', effect: saysOther ? 'agreed' : 'unchanged', expectedConfidence: pE };
    case 'close':
    default:
      return { verdict: dsp, effect: 'unchanged', expectedConfidence: pE };
  }
}

/**
 * The fused identification. `verifyCandidate(id)` returns the DSP's own verification of one candidate (verdict and
 * per-string), or null when it is not in the candidate pool.
 */
export function fuseIdentification(
  dsp: Identification,
  prediction: PersonalPrediction,
  model: PersonalModel,
  verifyCandidate: (id: string) => { verdict: OverallVerdict; perString: readonly StringVerdict[] } | null,
): { identified: Identification; effect: FusionEffect } {
  const tau = model.acceptThreshold;
  const top = prediction.label;
  const confident = prediction.confidence >= tau;
  if (dsp.best !== 'unknown') {
    const pBest = probabilityOf(model, prediction, dsp.best);
    if (pBest === null) return { identified: dsp, effect: 'no-opinion' };
    if (confident && top !== dsp.best && top !== OTHER_LABEL && pBest < DISAGREE_MAX_EXPECTED) {
      return { identified: withBest(dsp, 'unknown'), effect: 'disagreed' };
    }
    return { identified: dsp, effect: top === dsp.best && confident ? 'agreed' : 'unchanged' };
  }
  if (!confident || top === OTHER_LABEL) return { identified: dsp, effect: confident ? 'agreed' : 'unchanged' };
  const v = verifyCandidate(top);
  if (!v) return { identified: dsp, effect: 'no-opinion' };
  if (hasStrongWrongNote(v.perString) || hasMistakeHint(v.perString)) return { identified: dsp, effect: 'blocked-by-wrong-note' };
  if (v.verdict !== 'match' && v.verdict !== 'uncertain') return { identified: dsp, effect: 'unchanged' };
  return { identified: withBest(dsp, top, v.verdict), effect: 'upgraded' };
}

/** Re-rank an identification so `best` leads (scores are kept; 'unknown' is placed second when displaced). */
function withBest(dsp: Identification, best: string, verdict?: OverallVerdict): Identification {
  const rest = dsp.top.filter((c) => c.id !== best);
  const found = dsp.top.find((c) => c.id === best);
  const lead: IdentifyCandidate = found ?? { id: best, score: (dsp.top[0]?.score ?? 0) + 1e-6, ...(verdict ? { verdict } : {}) };
  return { ...dsp, best, top: [lead, ...rest].slice(0, 3) };
}
