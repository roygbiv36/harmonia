/**
 * First-60-seconds storyboard (docs/CREATIVE-DIRECTION.md "First 60 seconds storyboard"), as a pure state machine.
 *
 *   touch   quiet scene, one luminous Em, "Strum your guitar" (listening, ADR 0016) or "Touch a string" (on screen)
 *   emerge  after the first sound: the Em7 body emerges, "Change one finger. Hear what happens."
 *   commit  Em7 is previewed: "Move here" keeps it (cancelling the preview returns to emerge)
 *   choose  after the first move: two more reachable choices appear (free choice, not a quiz)
 *   phrase  after the next move: an offer to keep the path as a phrase (a small bloom answers)
 *   done    free exploration (persisted as settings.onboardingDone)
 *
 * Every step can be skipped; nothing waits on a timer.
 */

export type OnboardingStep = 'touch' | 'emerge' | 'commit' | 'choose' | 'phrase' | 'done';

export interface OnboardingState {
  step: OnboardingStep;
  /** Voicing ids visited during the storyboard, starting with the start chord (offered as the phrase). */
  path: string[];
}

export type OnboardingEvent =
  | { type: 'sound' }
  | { type: 'preview'; id: string }
  | { type: 'cancel-preview' }
  | { type: 'commit'; id: string }
  | { type: 'keep-path' }
  | { type: 'decline-path' }
  | { type: 'skip' };

/** The storyboard's first change: Em (022000) → Em7 (020000) lifts one finger (catalog id). */
export const FIRST_CHANGE_ID = 'em7-open';

/** How many chords the offered phrase keeps at most. */
export const ONBOARDING_PATH_LIMIT = 6;

/** The state for a fresh session: 'done' for returning learners, otherwise the first step. */
export function initialOnboarding(done: boolean, startId: string): OnboardingState {
  return { step: done ? 'done' : 'touch', path: [startId] };
}

function withPath(state: OnboardingState, step: OnboardingStep, id: string): OnboardingState {
  const last = state.path[state.path.length - 1];
  const path = last === id ? state.path : [...state.path, id].slice(-ONBOARDING_PATH_LIMIT);
  return { step, path };
}

/** Pure transition. Returns the same object when the event changes nothing. */
export function onboardingReducer(state: OnboardingState, event: OnboardingEvent): OnboardingState {
  if (state.step === 'done') return state;
  if (event.type === 'skip') return { ...state, step: 'done' };
  switch (state.step) {
    case 'touch':
      if (event.type === 'sound') return { ...state, step: 'emerge' };
      if (event.type === 'preview') return { ...state, step: 'commit' };
      if (event.type === 'commit') return withPath(state, 'choose', event.id);
      return state;
    case 'emerge':
      if (event.type === 'preview') return { ...state, step: 'commit' };
      if (event.type === 'commit') return withPath(state, 'choose', event.id);
      return state;
    case 'commit':
      if (event.type === 'cancel-preview') return { ...state, step: 'emerge' };
      if (event.type === 'commit') return withPath(state, 'choose', event.id);
      return state;
    case 'choose':
      if (event.type === 'commit') return withPath(state, 'phrase', event.id);
      return state;
    case 'phrase':
      if (event.type === 'commit') return withPath(state, 'phrase', event.id);
      if (event.type === 'keep-path' || event.type === 'decline-path') return { ...state, step: 'done' };
      return state;
    default:
      return state;
  }
}

/** Visible invitation for a step ('' when the scene should stay silent). */
export const ONBOARDING_INVITATION: Readonly<Record<OnboardingStep, string>> = {
  touch: 'Strum your guitar',
  emerge: 'Change one finger. Hear what happens.',
  commit: 'The kept notes stay lit. Move here to keep the change.',
  choose: 'Two more paths open. Choose freely.',
  phrase: 'Keep this path as a phrase?',
  done: '',
};

/** The first invitation when the learner chose to play on screen (or listening is unavailable). */
export const TOUCH_INVITATION = 'Touch a string';

/**
 * Listening versions of the invitations (ADR 0016): the learner plays the real guitar, so the words name the hand
 * movement. `emerge` is built from the shapes ("Lift your ring finger"), see firstChangeInvitation in the UI.
 */
export const LISTENING_INVITATION: Readonly<Partial<Record<OnboardingStep, string>>> = {
  touch: 'Strum your guitar',
  commit: 'Strum it to move there, or choose Move here.',
  choose: 'Two more paths open. Play one, or touch it.',
};
