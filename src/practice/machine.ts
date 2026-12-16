/**
 * Practice state machine (docs/AUDIO.md "Practice state", docs/UX.md "Feedback").
 *
 * Idle → reference → ready → attempt → feedback → repeat/complete.
 *
 * The reducer is pure and deterministic: no clocks, no randomness, no side effects.
 * Events that are not valid in the current phase are ignored and the SAME state object is
 * returned, so callers (e.g. React `useReducer`) can cheaply detect "nothing happened".
 *
 * Invariants:
 * - The manual path (Got it / Try again / Easier shape) is never blocked by microphone state.
 * - Self-reported success (`'self-report'`) is always distinguished from detected evidence
 *   (`'detected'`).
 * - Microphone feedback never produces a failure state; only `'matched'` during an attempt
 *   changes the phase. MIC_FEEDBACK is ignored in 'idle', 'reference' and 'complete'.
 * - EXIT always returns `initialPracticeState`; the app layer must release microphone tracks
 *   (MicAdapter.stop()) when it dispatches EXIT.
 */
import type {
  MicAvailability,
  MicFeedback,
  PracticeEvent,
  PracticePhase,
  PracticeState,
} from './types';

/** The resting state: no target, no session, microphone never requested. */
export const initialPracticeState: PracticeState = Object.freeze({
  phase: 'idle',
  target: Object.freeze({}),
  attempts: 0,
  lastOutcome: null,
  mic: 'unrequested',
  micFeedback: null,
  evidence: null,
}) as PracticeState;

/** Phases in which the learner may press the manual practice buttons. */
const MANUAL_PHASES: readonly PracticePhase[] = ['ready', 'attempt', 'feedback'];

/** Phases in which microphone feedback is shown and may complete (attempt) the exercise. */
const LISTENING_PHASES: readonly PracticePhase[] = ['ready', 'attempt', 'feedback'];

/** Phases from which a (re)START with a new target is accepted. */
const START_PHASES: readonly PracticePhase[] = ['idle', 'feedback', 'complete'];

/** Microphone states from which a (new) permission request may be made. */
const REQUESTABLE_MIC: readonly MicAvailability[] = ['unrequested', 'denied', 'unavailable'];

/** Microphone states that can transition to denied/unavailable. */
const LIVE_MIC: readonly MicAvailability[] = ['requesting', 'granted'];

/** micFeedback to show when (re)entering a listening phase. */
function restingMicFeedback(mic: MicAvailability): MicFeedback | null {
  return mic === 'granted' ? 'listening' : null;
}

/**
 * Pure practice reducer. Returns the same object when the event is not valid in the current
 * phase / microphone state.
 */
export function practiceReducer(state: PracticeState, event: PracticeEvent): PracticeState {
  switch (event.type) {
    case 'START': {
      if (!START_PHASES.includes(state.phase)) return state;
      // A START from feedback/complete is a restart with a (possibly different) target, e.g.
      // after "Easier shape" swapped the voicing. Attempts restart; microphone state is kept
      // because the session (and any granted stream) is still open.
      return {
        phase: event.playReference ? 'reference' : 'ready',
        target: { ...event.target },
        attempts: 0,
        lastOutcome: null,
        mic: state.mic,
        micFeedback: restingMicFeedback(state.mic),
        evidence: null,
      };
    }

    case 'REFERENCE_DONE':
    case 'SKIP_REFERENCE':
      if (state.phase !== 'reference') return state;
      return { ...state, phase: 'ready' };

    case 'BEGIN_ATTEMPT':
      if (state.phase !== 'ready') return state;
      return { ...state, phase: 'attempt', micFeedback: restingMicFeedback(state.mic) };

    case 'MANUAL': {
      if (!MANUAL_PHASES.includes(state.phase)) return state;
      switch (event.outcome) {
        case 'got-it':
          return {
            ...state,
            phase: 'complete',
            attempts: state.attempts + 1,
            lastOutcome: 'got-it',
            evidence: 'self-report',
          };
        case 'try-again':
          return {
            ...state,
            phase: 'feedback',
            attempts: state.attempts + 1,
            lastOutcome: 'try-again',
          };
        case 'easier-shape':
          // Not counted as an attempt: the learner asks for a different voicing. The app swaps
          // the voicing and dispatches START with the new target.
          return { ...state, phase: 'feedback', lastOutcome: 'easier-shape' };
        default:
          return state;
      }
    }

    case 'REPEAT':
      if (state.phase !== 'feedback' && state.phase !== 'complete') return state;
      return {
        ...state,
        phase: 'ready',
        evidence: null,
        micFeedback: restingMicFeedback(state.mic),
      };

    case 'MIC_REQUESTED':
      if (!REQUESTABLE_MIC.includes(state.mic)) return state;
      return { ...state, mic: 'requesting', micFeedback: null };

    case 'MIC_GRANTED':
      if (state.mic !== 'requesting') return state;
      return { ...state, mic: 'granted', micFeedback: 'listening' };

    case 'MIC_DENIED':
      if (!LIVE_MIC.includes(state.mic)) return state;
      // Phase unchanged: back on the manual path, manual buttons keep working.
      return { ...state, mic: 'denied', micFeedback: null };

    case 'MIC_UNAVAILABLE':
      if (!LIVE_MIC.includes(state.mic)) return state;
      return { ...state, mic: 'unavailable', micFeedback: null };

    case 'MIC_FEEDBACK': {
      if (state.mic !== 'granted') return state;
      // Only listened to while the learner may be playing. Ignored in 'reference' (the
      // synthesised reference must never be "detected" as the learner's note — sequential
      // listen/play), in 'idle' (no target) and in 'complete' (the result is frozen until
      // REPEAT / START, so a decaying note cannot overwrite 'matched').
      if (!LISTENING_PHASES.includes(state.phase)) return state;
      if (event.feedback === 'matched' && state.phase === 'attempt') {
        return {
          ...state,
          phase: 'complete',
          attempts: state.attempts + 1,
          lastOutcome: null,
          micFeedback: 'matched',
          evidence: 'detected',
        };
      }
      if (state.micFeedback === event.feedback) return state;
      return { ...state, micFeedback: event.feedback };
    }

    case 'EXIT':
      return initialPracticeState;

    default:
      return state;
  }
}

/** True when the manual "Got it" (self-reported success) button should be enabled. */
export function canSelfReport(state: PracticeState): boolean {
  return MANUAL_PHASES.includes(state.phase);
}

/** True when the exercise is complete (a terminal phase until REPEAT, START or EXIT). */
export function isTerminal(state: PracticeState): boolean {
  return state.phase === 'complete';
}
