/**
 * The calibration session as a pure state machine ("Teach Harmonia your guitar", ADR 0019). The overlay feeds it
 * what it hears and what the learner asks for (by guitar gesture, tap or key) and renders its state; side effects
 * (microphone, storage, training) live in the overlay. Pure and unit-testable.
 */
import { calibrationPlan, type CalibrationStep, type StrumJudgement } from '../../audio/listen/personal/collect';
import type { TrainResult } from '../../audio/listen/personal/train';

export type RejectReason = Extract<StrumJudgement, { keep: false }>['reason'];

export type CalibrationPhase = 'intro' | 'starting' | 'listening' | 'training' | 'results' | 'error';

export interface CalibrationState {
  phase: CalibrationPhase;
  all: boolean;
  strumsPerChord: number;
  plan: CalibrationStep[];
  step: number;
  /** Strums kept in the current step. */
  kept: number;
  /** Example ids kept in the current step (for undo). */
  keptIds: number[];
  /** Total examples kept this session (including resumed ones). */
  totalKept: number;
  /** Last rejection, for a calm message. */
  rejected: RejectReason | null;
  /** Help level for the current step (0 = none). */
  help: number;
  training: { epoch: number; epochs: number } | null;
  result: TrainResult | null;
  error: string | null;
}

export type CalibrationAction =
  | { type: 'configure'; all: boolean; strumsPerChord: number; resume?: { step: number; kept: number; totalKept: number } }
  | { type: 'starting' }
  | { type: 'started' }
  | { type: 'kept'; id: number }
  | { type: 'rejected'; reason: RejectReason }
  | { type: 'undo' }
  | { type: 'skip' }
  | { type: 'help' }
  | { type: 'train-progress'; epoch: number; epochs: number }
  | { type: 'trained'; result: TrainResult }
  | { type: 'failed'; message: string }
  | { type: 'reset' };

export function initialCalibration(all = false, strumsPerChord = 8): CalibrationState {
  return {
    phase: 'intro',
    all,
    strumsPerChord,
    plan: calibrationPlan({ all, strumsPerChord }),
    step: 0,
    kept: 0,
    keptIds: [],
    totalKept: 0,
    rejected: null,
    help: 0,
    training: null,
    result: null,
    error: null,
  };
}

/** The step being recorded, or null when every step is done. */
export function currentStep(s: CalibrationState): CalibrationStep | null {
  return s.plan[s.step] ?? null;
}

/** Chord steps done / total (for progress). */
export function chordProgress(s: CalibrationState): { done: number; total: number } {
  const chords = s.plan.filter((p) => p.kind === 'chord');
  const done = s.plan.slice(0, s.step).filter((p) => p.kind === 'chord').length;
  return { done, total: chords.length };
}

function advance(s: CalibrationState): CalibrationState {
  const step = s.step + 1;
  const next = { ...s, step, kept: 0, keptIds: [], help: 0, rejected: null };
  return step >= s.plan.length ? { ...next, phase: 'training', training: { epoch: 0, epochs: 1 } } : next;
}

export function calibrationReducer(s: CalibrationState, a: CalibrationAction): CalibrationState {
  switch (a.type) {
    case 'configure': {
      const base = initialCalibration(a.all, a.strumsPerChord);
      if (!a.resume) return base;
      const step = Math.max(0, Math.min(a.resume.step, base.plan.length));
      const kept = Math.max(0, Math.min(a.resume.kept, base.plan[step]?.count ?? 0));
      return { ...base, step, kept, totalKept: a.resume.totalKept };
    }
    case 'starting':
      return { ...s, phase: 'starting', error: null };
    case 'started':
      return s.step >= s.plan.length ? { ...s, phase: 'training', training: { epoch: 0, epochs: 1 } } : { ...s, phase: 'listening' };
    case 'kept': {
      if (s.phase !== 'listening') return s;
      const step = currentStep(s);
      if (!step) return s;
      const next = { ...s, kept: s.kept + 1, keptIds: [...s.keptIds, a.id], totalKept: s.totalKept + 1, rejected: null };
      return next.kept >= step.count ? advance(next) : next;
    }
    case 'rejected':
      return s.phase === 'listening' ? { ...s, rejected: a.reason } : s;
    case 'undo':
      if (s.phase !== 'listening' || s.kept === 0) return s;
      return { ...s, kept: s.kept - 1, keptIds: s.keptIds.slice(0, -1), totalKept: Math.max(0, s.totalKept - 1), rejected: null };
    case 'skip':
      return s.phase === 'listening' ? advance(s) : s;
    case 'help':
      return s.phase === 'listening' ? { ...s, help: Math.min(2, s.help + 1) } : s;
    case 'train-progress':
      return s.phase === 'training' ? { ...s, training: { epoch: a.epoch, epochs: a.epochs } } : s;
    case 'trained':
      return { ...s, phase: 'results', result: a.result, training: null };
    case 'failed':
      return { ...s, phase: 'error', error: a.message, training: null };
    case 'reset':
      return initialCalibration(s.all, s.strumsPerChord);
  }
}

/** Calm, plain words for a rejected strum. */
export function rejectionText(reason: RejectReason, chord: string): string {
  switch (reason) {
    case 'too-quiet':
      return 'That was very quiet. Strum a little firmer, or come closer to the microphone.';
    case 'outlier':
      return `That didn’t sound like ${chord}, so I left it out. Check the shape and strum again.`;
    case 'pluck':
      return 'That sounded like a single note. Strum all the strings of the shape.';
    case 'no-features':
      return 'I missed that one. Strum again.';
  }
}
