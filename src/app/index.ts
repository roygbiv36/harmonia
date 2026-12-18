/** Application layer barrel. Test doubles live in './testing' (not exported here). */
export type * from './types';
export { AppProvider, AppContext, useApp, queryOrientation, querySystemReducedMotion } from './AppProvider';
export type { AppContextValue, AppProviderProps } from './AppProvider';
export {
  useCurrentVoicing,
  usePreviousVoicing,
  useNeighbors,
  useDraftEntries,
  useOrientation,
  useEffectiveReducedMotion,
} from './hooks';
export {
  selectCurrentVoicing,
  selectPreviousVoicing,
  selectDraftEntries,
  computeNeighbors,
  neighborFiltersFromSettings,
  sharedPitchClasses,
  isAudioUnlocked,
  canAudition,
} from './selectors';
export type { DraftEntryView, NeighborsView } from './selectors';
export {
  appReducer,
  createInitialAppState,
  effectiveReducedMotion,
  nextRouteHistory,
  HISTORY_LIMIT,
  ROUTE_HISTORY_LIMIT,
  INITIAL_AUDIO_SNAPSHOT,
} from './reducer';
export type { AppAction, InitialStateOptions } from './reducer';
export {
  createAppController,
  defaultPhraseName,
  midiNoteName,
  CENTS_UPDATE_INTERVAL_MS,
  NOTE_REFERENCE_SEC,
  REANNOUNCE_DELAY_MS,
  TEMPO_RESTART_DEBOUNCE_MS,
  INTERRUPTED_MESSAGE,
  BACKGROUND_PAUSED_MESSAGE,
} from './actions';
export type { AppController, AppControllerDeps } from './actions';
export { createDefaultServices, generateId } from './services';
export { registerServiceWorker, applyServiceWorkerUpdate, shouldSkipRegistration, OFFLINE_READY_MESSAGE } from './pwa';
export type { RegisterServiceWorkerOptions } from './pwa';
export {
  FIRST_CHANGE_ID,
  LISTENING_INVITATION,
  TOUCH_INVITATION,
  ONBOARDING_INVITATION,
  ONBOARDING_PATH_LIMIT,
  initialOnboarding,
  onboardingReducer,
} from './onboarding';
export type { OnboardingEvent, OnboardingState, OnboardingStep } from './onboarding';
export {
  HEARD_MOVE_MIN_MARGIN,
  TRANSITION_CYCLES,
  TUNER_OFFER_CENTS,
  LISTEN_MESSAGES,
  levelStep,
} from './listening';
export {
  UNCERTAIN_TEXT,
  HEADPHONES_TIP,
  LISTENING_LABEL,
  heardMoveText,
  problemTexts,
  stringMarkWord,
  stringProblemText,
  stringWord,
  noteWord,
  verdictText,
} from './listenFeedback';
export { layoutSettings, worldListenFocus, reactionWords } from './world';
