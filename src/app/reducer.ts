/**
 * Pure application reducer. No I/O, no clocks, no randomness: ids and timestamps arrive inside
 * actions (created by src/app/actions.ts, which owns every side effect).
 */
import type { EngineSnapshot } from '../audio/engine';
import { DEFAULT_VOLUME } from '../audio/engine';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import { CATALOG_VERSION, START_VOICING_ID, getExercise, getVoicing } from '../catalog';
import { createSequence } from '../domain/sequence';
import type { Sequence } from '../domain/types';
import { DEFAULT_SETTINGS } from '../persistence/defaults';
import type {
  DiscoveryMarker,
  ExerciseProgress,
  NoteExerciseProgress,
  Settings,
  ShapeProgress,
  StorageMode,
} from '../persistence/types';
import { initialPracticeState, practiceReducer } from '../practice/machine';
import type { PracticeEvent } from '../practice/types';
import type {
  AppState,
  Orientation,
  PlayingKind,
  PracticeSession,
  ProgressState,
  Route,
  SoundPulse,
  UpdateState,
} from './types';
import { initialOnboarding, onboardingReducer, type OnboardingEvent } from './onboarding';

/** Maximum number of earlier selections kept for back(). */
export const HISTORY_LIMIT = 50;

/** Maximum number of earlier routes kept for navigateBack(). */
export const ROUTE_HISTORY_LIMIT = 12;

/**
 * Route history after moving from `from` to `to`: going to a place already in the history returns to it (the
 * history is cut back to before its last visit, so back never loops); otherwise `from` is remembered.
 */
export function nextRouteHistory(history: readonly Route[], from: Route, to: Route): Route[] {
  const index = history.lastIndexOf(to);
  if (index >= 0) return history.slice(0, index);
  return [...history, from].slice(-ROUTE_HISTORY_LIMIT);
}

/** Engine snapshot used before the services have loaded. */
export const INITIAL_AUDIO_SNAPSHOT: EngineSnapshot = Object.freeze({
  status: 'locked',
  volume: DEFAULT_VOLUME,
  muted: false,
  playing: false,
  paused: false,
  currentBeat: null,
}) as EngineSnapshot;

/** Placeholder timestamp for the pre-load draft (replaced on LOADED). */
const EPOCH = '1970-01-01T00:00:00.000Z';

export type AppAction =
  | {
      type: 'LOADED';
      settings: Settings;
      storageMode: StorageMode;
      savedSequences: Sequence[];
      progress: ProgressState;
      draft: Sequence;
      audio: EngineSnapshot;
    }
  | { type: 'AUDIO_SNAPSHOT'; snapshot: EngineSnapshot }
  | { type: 'NAVIGATE'; route: Route }
  | { type: 'NAVIGATE_BACK' }
  | { type: 'REPLAY_INTRODUCTION' }
  | { type: 'SELECT'; id: string; entryKey?: string | null }
  | { type: 'BACK' }
  | { type: 'PLAYING'; kind: PlayingKind }
  | { type: 'PLAY_BEAT'; entryIndex: number; beat: number }
  | { type: 'PLAYING_DONE' }
  | { type: 'SET_DRAFT'; draft: Sequence; editingSequenceId?: string | null; selectedEntryKey?: string | null }
  | { type: 'SET_SAVED'; sequences: Sequence[] }
  | { type: 'SETTINGS'; settings: Settings }
  | { type: 'SYSTEM_REDUCED_MOTION'; value: boolean }
  | { type: 'ORIENTATION'; value: Orientation }
  | { type: 'DISMISS_STORAGE_WARNING' }
  | { type: 'MARKER_AWARDED'; marker: DiscoveryMarker }
  | { type: 'DISMISS_MARKER' }
  | { type: 'ANNOUNCE'; message: string }
  | { type: 'UPDATE_READY' }
  | { type: 'UPDATE_RELOAD_NEEDED' }
  | { type: 'UPDATE_DISMISS' }
  | { type: 'PRACTICE_OPEN'; session: PracticeSession }
  | { type: 'PRACTICE_EVENT'; event: PracticeEvent }
  | { type: 'PRACTICE_CENTS'; cents: number | null }
  | { type: 'PRACTICE_CLOSE' }
  | { type: 'LESSON_OPEN'; id: string }
  | { type: 'LESSON_STEP'; stepIndex: number }
  | { type: 'LESSON_CHOICE'; choice: string }
  | { type: 'LESSON_CLOSE' }
  | { type: 'PROGRESS_EXERCISE'; record: ExerciseProgress }
  | { type: 'PROGRESS_SHAPE'; record: ShapeProgress }
  | { type: 'PROGRESS_NOTE'; record: NoteExerciseProgress }
  | { type: 'PREVIEW'; id: string | null }
  | { type: 'ONBOARDING'; event: OnboardingEvent }
  | { type: 'PULSE'; pulse: SoundPulse }
  | { type: 'BLOOM' };

/** Effective reduced motion: an explicit setting wins, otherwise the OS preference. */
export function effectiveReducedMotion(settings: Settings, systemReducedMotion: boolean): boolean {
  return settings.reducedMotion ?? systemReducedMotion;
}

export interface InitialStateOptions {
  systemReducedMotion?: boolean;
  orientation?: Orientation;
  draft?: Sequence;
}

/** State before the services load: Explore with Em selected, nothing playing, empty draft. */
export function createInitialAppState(opts: InitialStateOptions = {}): AppState {
  const systemReducedMotion = opts.systemReducedMotion ?? false;
  const settings = { ...DEFAULT_SETTINGS };
  return {
    status: 'loading',
    storageMode: null,
    storageWarningDismissed: false,
    settings,
    reducedMotion: effectiveReducedMotion(settings, systemReducedMotion),
    systemReducedMotion,
    route: 'explore',
    routeHistory: [],
    currentId: START_VOICING_ID,
    previousId: null,
    history: [],
    draft:
      opts.draft ??
      createSequence({ id: 'draft', name: '', now: EPOCH, catalogVersion: CATALOG_VERSION, tempo: settings.tempo }),
    selectedEntryKey: null,
    editingSequenceId: null,
    savedSequences: [],
    audio: INITIAL_AUDIO_SNAPSHOT,
    playing: { kind: 'none', entryIndex: null, beat: null },
    practice: null,
    lesson: null,
    progress: { exercises: [], shapes: [], markers: [], notes: [] },
    newMarker: null,
    pendingMarkers: [],
    announcement: '',
    orientation: opts.orientation ?? 'portrait',
    update: 'none',
    previewId: null,
    onboarding: initialOnboarding(settings.onboardingDone, START_VOICING_ID),
    pulse: null,
    bloom: 0,
  };
}

function withUpdate(state: AppState, update: UpdateState): AppState {
  return state.update === update ? state : { ...state, update };
}

function upsertBy<T>(list: readonly T[], record: T, same: (a: T, b: T) => boolean): T[] {
  const index = list.findIndex((x) => same(x, record));
  if (index < 0) return [...list, record];
  return list.map((x, i) => (i === index ? record : x));
}

function sessionFromPracticeState(session: PracticeSession, event: PracticeEvent): PracticeSession {
  const next = practiceReducer(session.state, event);
  if (next === session.state) return session;
  let { voicingId, fromVoicingId, noteMidi } = session;
  if (event.type === 'START') {
    const t = event.target;
    noteMidi = t.noteMidi ?? null;
    voicingId = noteMidi !== null ? '' : (t.voicingId ?? voicingId);
    fromVoicingId = noteMidi !== null ? null : (t.fromVoicingId ?? null);
  }
  const detectedCents = event.type === 'START' || event.type === 'BEGIN_ATTEMPT' || event.type === 'REPEAT'
    ? null
    : session.detectedCents;
  return { voicingId, fromVoicingId, noteMidi, state: next, micFeedback: next.micFeedback, detectedCents };
}

/** Pure reducer for {@link AppState}. Returns the same object when nothing changes. */
export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'LOADED':
      return {
        ...state,
        status: 'ready',
        settings: action.settings,
        storageMode: action.storageMode,
        reducedMotion: effectiveReducedMotion(action.settings, state.systemReducedMotion),
        savedSequences: action.savedSequences,
        progress: action.progress,
        draft: action.draft,
        audio: action.audio,
        onboarding: initialOnboarding(action.settings.onboardingDone, state.currentId),
      };

    case 'AUDIO_SNAPSHOT':
      return action.snapshot === state.audio ? state : { ...state, audio: action.snapshot };

    case 'NAVIGATE':
      return action.route === state.route
        ? state
        : {
            ...state,
            route: action.route,
            routeHistory: nextRouteHistory(state.routeHistory, state.route, action.route),
            previewId: null,
          };

    case 'NAVIGATE_BACK': {
      const route = state.routeHistory[state.routeHistory.length - 1] ?? 'explore';
      if (route === state.route && state.routeHistory.length === 0) return state;
      return { ...state, route, routeHistory: state.routeHistory.slice(0, -1), previewId: null };
    }

    case 'REPLAY_INTRODUCTION':
      return {
        ...state,
        route: 'explore',
        routeHistory: [],
        currentId: START_VOICING_ID,
        previousId: null,
        history: [],
        selectedEntryKey: null,
        previewId: null,
        onboarding: initialOnboarding(false, START_VOICING_ID),
      };

    case 'SELECT': {
      if (!getVoicing(action.id)) return state;
      const entryKey = action.entryKey === undefined ? null : action.entryKey;
      if (action.id === state.currentId) {
        return entryKey === state.selectedEntryKey && state.previewId === null
          ? state
          : { ...state, selectedEntryKey: entryKey, previewId: null };
      }
      const history = [...state.history, state.currentId].slice(-HISTORY_LIMIT);
      return {
        ...state,
        currentId: action.id,
        previousId: state.currentId,
        history,
        selectedEntryKey: entryKey,
        previewId: null,
      };
    }

    case 'BACK': {
      const restored = state.history[state.history.length - 1];
      if (restored === undefined) return state;
      return {
        ...state,
        currentId: restored,
        previousId: state.currentId,
        history: state.history.slice(0, -1),
        selectedEntryKey: null,
        previewId: null,
      };
    }

    case 'PLAYING':
      return { ...state, playing: { kind: action.kind, entryIndex: null, beat: null } };

    case 'PLAY_BEAT':
      if (state.playing.kind !== 'progression') return state;
      return { ...state, playing: { kind: 'progression', entryIndex: action.entryIndex, beat: action.beat } };

    case 'PLAYING_DONE':
      if (state.playing.kind === 'none') return state;
      return { ...state, playing: { kind: 'none', entryIndex: null, beat: null } };

    case 'SET_DRAFT': {
      const editingSequenceId =
        action.editingSequenceId === undefined ? state.editingSequenceId : action.editingSequenceId;
      let selectedEntryKey =
        action.selectedEntryKey === undefined ? state.selectedEntryKey : action.selectedEntryKey;
      if (selectedEntryKey !== null && !action.draft.entries.some((e) => e.key === selectedEntryKey)) {
        selectedEntryKey = null;
      }
      return { ...state, draft: action.draft, editingSequenceId, selectedEntryKey };
    }

    case 'SET_SAVED':
      return { ...state, savedSequences: action.sequences };

    case 'SETTINGS':
      return {
        ...state,
        settings: action.settings,
        reducedMotion: effectiveReducedMotion(action.settings, state.systemReducedMotion),
      };

    case 'SYSTEM_REDUCED_MOTION':
      if (action.value === state.systemReducedMotion) return state;
      return {
        ...state,
        systemReducedMotion: action.value,
        reducedMotion: effectiveReducedMotion(state.settings, action.value),
      };

    case 'ORIENTATION':
      return action.value === state.orientation ? state : { ...state, orientation: action.value };

    case 'DISMISS_STORAGE_WARNING':
      return state.storageWarningDismissed ? state : { ...state, storageWarningDismissed: true };

    case 'MARKER_AWARDED': {
      if (state.progress.markers.some((m) => m.id === action.marker.id)) return state;
      return {
        ...state,
        progress: { ...state.progress, markers: [...state.progress.markers, action.marker] },
        // One Moment at a time: a second one waits until the first is dismissed (never stacked).
        ...(state.newMarker === null
          ? { newMarker: action.marker.id as DiscoveryMarkerId }
          : { pendingMarkers: [...state.pendingMarkers, action.marker.id as DiscoveryMarkerId] }),
      };
    }

    case 'DISMISS_MARKER':
      if (state.newMarker === null) return state;
      return { ...state, newMarker: state.pendingMarkers[0] ?? null, pendingMarkers: state.pendingMarkers.slice(1) };

    case 'ANNOUNCE':
      return { ...state, announcement: action.message };

    case 'UPDATE_READY':
      // 'reload-needed' is stronger: another tab already switched to the new version.
      return state.update === 'reload-needed' ? state : withUpdate(state, 'ready');

    case 'UPDATE_RELOAD_NEEDED':
      return withUpdate(state, 'reload-needed');

    case 'UPDATE_DISMISS':
      return withUpdate(state, 'none');

    case 'PRACTICE_OPEN':
      return { ...state, practice: action.session };

    case 'PRACTICE_EVENT': {
      if (!state.practice) return state;
      if (action.event.type === 'EXIT') return { ...state, practice: null };
      const next = sessionFromPracticeState(state.practice, action.event);
      return next === state.practice ? state : { ...state, practice: next };
    }

    case 'PRACTICE_CENTS':
      if (!state.practice || state.practice.detectedCents === action.cents) return state;
      return { ...state, practice: { ...state.practice, detectedCents: action.cents } };

    case 'PRACTICE_CLOSE':
      return state.practice === null ? state : { ...state, practice: null };

    case 'LESSON_OPEN':
      if (!getExercise(action.id)) return state;
      return { ...state, lesson: { id: action.id, stepIndex: 0, choice: null } };

    case 'LESSON_STEP': {
      const lesson = state.lesson;
      const exercise = lesson ? getExercise(lesson.id) : undefined;
      if (!lesson || !exercise) return state;
      const last = Math.max(0, exercise.steps.length - 1);
      const stepIndex = Number.isFinite(action.stepIndex)
        ? Math.min(last, Math.max(0, Math.trunc(action.stepIndex)))
        : lesson.stepIndex;
      return stepIndex === lesson.stepIndex ? state : { ...state, lesson: { ...lesson, stepIndex } };
    }

    case 'LESSON_CHOICE':
      if (!state.lesson) return state;
      return { ...state, lesson: { ...state.lesson, choice: action.choice } };

    case 'LESSON_CLOSE':
      return state.lesson === null ? state : { ...state, lesson: null };

    case 'PROGRESS_EXERCISE':
      return {
        ...state,
        progress: {
          ...state.progress,
          exercises: upsertBy(state.progress.exercises, action.record, (a, b) => a.exerciseId === b.exerciseId),
        },
      };

    case 'PROGRESS_SHAPE':
      return {
        ...state,
        progress: {
          ...state.progress,
          shapes: upsertBy(state.progress.shapes, action.record, (a, b) => a.voicingId === b.voicingId),
        },
      };

    case 'PROGRESS_NOTE':
      return {
        ...state,
        progress: {
          ...state.progress,
          notes: upsertBy(state.progress.notes, action.record, (a, b) => a.midi === b.midi),
        },
      };

    case 'PREVIEW': {
      const id = action.id !== null && action.id !== state.currentId && getVoicing(action.id) ? action.id : null;
      return id === state.previewId ? state : { ...state, previewId: id };
    }

    case 'ONBOARDING': {
      const onboarding = onboardingReducer(state.onboarding, action.event);
      return onboarding === state.onboarding ? state : { ...state, onboarding };
    }

    case 'PULSE':
      return { ...state, pulse: action.pulse };

    case 'BLOOM':
      return { ...state, bloom: state.bloom + 1 };

    default:
      return state;
  }
}

/** A fresh practice session in its idle state (the caller dispatches START next). */
export function idlePracticeSession(): PracticeSession {
  return {
    voicingId: '',
    fromVoicingId: null,
    noteMidi: null,
    state: initialPracticeState,
    micFeedback: null,
    detectedCents: null,
  };
}
