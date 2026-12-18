/**
 * Calibration plan and auto-labelling rules (docs/adr/0019-personal-model-and-voice.md). The label of a calibration
 * strum is the chord the app asked for; this module decides whether a heard strum is kept, using the DSP verdict to
 * reject clear outliers (a confident 'not-yet': the learner played something else or fumbled the shape). Shared by
 * the calibration overlay and the synthetic end-to-end evaluation, so both apply exactly the same rules.
 */
import { getVoicing } from '../../../catalog';
import type { Voicing } from '../../../domain/types';
import type { ChordEvent } from '../types';
import { isFeatureVector } from './features';
import { OTHER_LABEL } from './model';

/** The islands' chords, in the order the game meets them (docs/game/GAME-DESIGN.md §5). */
export const ISLAND_CHORDS = [
  'em-open',
  'em7-open',
  'dsus2-open',
  'd-open',
  'dsus4-open',
  'am-open',
  'am7-open',
  'a-open',
  'g-open',
  'cmaj7-open',
  'c-open',
] as const;

/** The rest of the catalog (optional "all 21" calibration). */
export const EXTRA_CHORDS = ['e-open', 'e7-open', 'g-easy', 'gb-open', 'd7-open', 'dfs-full', 'dfs-partial', 'asus2-open', 'bm7-open', 'bm7-d'] as const;

export const DEFAULT_STRUMS_PER_CHORD = 8;
/** Muted-string brushes and taps, labelled 'other'. */
export const DEFAULT_MUTED_EXAMPLES = 6;
/** Deliberate wrong chords (one finger a fret off), labelled 'other'. */
export const DEFAULT_WRONG_EXAMPLES = 8;

export type CalibrationStepKind = 'chord' | 'muted' | 'wrong';

export interface CalibrationStep {
  kind: CalibrationStepKind;
  /** Label stored with the examples: the voicing id, or 'other'. */
  label: string;
  /** Voicing to show and to verify against: the target chord, or the deliberately wrong shape. */
  voicing: Voicing | null;
  /** For 'wrong': the chord the wrong shape was derived from. */
  baseId?: string;
  /** Strums wanted for this step. */
  count: number;
}

/**
 * A deliberately wrong shape: `base` with one fretted string moved one fret up (never a catalog voicing). Used to
 * teach the model what "not this chord" sounds like on this guitar.
 */
export function wrongShape(base: Voicing, which: number): Voicing {
  const fretted = base.frets.flatMap((f, s) => (f !== null && f > 0 ? [s] : []));
  const s = fretted.length ? fretted[which % fretted.length]! : base.frets.findIndex((f) => f !== null);
  const frets = [...base.frets] as (number | null)[];
  frets[s] = (frets[s] ?? 0) + 1;
  return { ...base, id: `${base.id}~wrong${s}`, frets: frets as unknown as Voicing['frets'], displayName: `${base.displayName}, one finger moved`, description: undefined } as Voicing;
}

/** The calibration plan: the chords, then muted brushes, then deliberate wrong chords. */
export function calibrationPlan(opts: { all?: boolean; strumsPerChord?: number; muted?: number; wrong?: number } = {}): CalibrationStep[] {
  const per = opts.strumsPerChord ?? DEFAULT_STRUMS_PER_CHORD;
  const ids = [...ISLAND_CHORDS, ...(opts.all ? EXTRA_CHORDS : [])];
  const steps: CalibrationStep[] = [];
  for (const id of ids) {
    const v = getVoicing(id);
    if (v) steps.push({ kind: 'chord', label: id, voicing: v, count: per });
  }
  const muted = opts.muted ?? DEFAULT_MUTED_EXAMPLES;
  if (muted > 0) steps.push({ kind: 'muted', label: OTHER_LABEL, voicing: null, count: muted });
  const wrong = opts.wrong ?? DEFAULT_WRONG_EXAMPLES;
  // Wrong shapes: a few strums each of shapes derived from the island chords.
  const perShape = 2;
  for (let i = 0; i * perShape < wrong; i++) {
    const base = getVoicing(ISLAND_CHORDS[(i * 3) % ISLAND_CHORDS.length]!)!;
    steps.push({ kind: 'wrong', label: OTHER_LABEL, voicing: wrongShape(base, i), baseId: base.id, count: Math.min(perShape, wrong - i * perShape) });
  }
  return steps;
}

export type StrumJudgement =
  | { keep: true }
  | { keep: false; reason: 'pluck' | 'no-features' | 'too-quiet' | 'outlier' };

/** Wrong-note confidence that makes a calibration strum a clear outlier. */
export const OUTLIER_WRONG_NOTE = 0.5;

/**
 * Keep or reject a heard strum for a calibration step. Chord steps reject clear outliers: a 'not-yet' verdict with a
 * confident wrong note, or two or more missing/wrong strings. 'other' steps keep anything audible.
 */
export function judgeCalibrationStrum(e: ChordEvent, step: Pick<CalibrationStep, 'kind'>): StrumJudgement {
  // Plucks are gestures (double-plucks) or single notes, never calibration strums.
  if (e.kind !== 'strum') return { keep: false, reason: 'pluck' };
  if (!isFeatureVector(e.features)) return { keep: false, reason: 'no-features' };
  const lowSignal = e.perString.length > 0 && e.perString.every((s) => s.status === 'muted' || (s.status === 'uncertain' && s.reason === 'low-signal'));
  if (lowSignal && step.kind !== 'muted') return { keep: false, reason: 'too-quiet' };
  if (step.kind === 'chord' && e.verdict === 'not-yet') {
    const problems = e.perString.filter((s) => s.status === 'missing' || s.status === 'wrong-note').length;
    const confidentWrong = e.perString.some((s) => s.status === 'wrong-note' && s.confidence >= OUTLIER_WRONG_NOTE);
    if (confidentWrong || problems >= 2) return { keep: false, reason: 'outlier' };
  }
  return { keep: true };
}
