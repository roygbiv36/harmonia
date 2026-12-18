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
  HeardChord,
  HeardMove,
  HeardNote,
  ListenCycle,
  ListeningState,
  ListeningStatus,
  Orientation,
  PlayingKind,
  PracticeSession,
  ProgressState,
  Route,
  SoundPulse,
  UpdateState,
} from './types';
import { initialOnboarding, onboardingReducer, type OnboardingEvent } from './onboarding';
import { createWorld } from '../game/world';
import type { LumenPlace, Reaction, TravelKind, WorldState } from '../game/types';
import type { GameTransient } from './types';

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

/** Listening before anything was heard (status follows the persisted preference on LOADED). */
export const INITIAL_LISTENING: ListeningState = Object.freeze({
  status: 'off',
  level: 0,
  lastHeard: null,
  lastVerdict: null,
  lastNote: null,
  selfMuted: false,
  tuningCents: null,
  tunerOffer: false,
  heardMove: null,
  notice: null,
  tip: false,
}) as ListeningState;

/** Places kept for "step back". */
export const TRAIL_LIMIT = 24;

/** Transient game state of a fresh session. */
export const INITIAL_GAME: GameTransient = Object.freeze({
  aim: null,
  reactions: null,
  move: null,
  tilt: 0,
  flare: null,
  trail: [],
  gesture: null,
}) as GameTransient;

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
      /** The loaded (or freshly seeded) game world; Lumen's stone becomes the current chord. */
      world?: WorldState;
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
  | { type: 'BLOOM' }
  | { type: 'LISTEN_STATUS'; status: ListeningStatus; notice?: string | null }
  | { type: 'LISTEN_LEVEL'; level: number }
  | { type: 'LISTEN_HEARD'; heard: HeardChord }
  | { type: 'LISTEN_NOTE'; note: HeardNote }
  | { type: 'LISTEN_SELF_MUTED'; muted: boolean }
  | { type: 'LISTEN_TUNING'; cents: number | null }
  | { type: 'LISTEN_TUNER_OFFER'; on: boolean }
  | { type: 'LISTEN_MOVE'; move: HeardMove | null }
  | { type: 'LISTEN_NOTICE'; notice: string | null }
  | { type: 'LISTEN_TIP'; on: boolean }
  | { type: 'PRACTICE_CYCLE'; cycle: ListenCycle | null }
  /**
   * The world changed (ADR 0017). `move` animates Lumen (and is pushed on the step-back trail unless it was a step
   * back), `reactions` are animated and announced. The aim is cleared whenever Lumen moves.
   */
  | {
      type: 'WORLD';
      world: WorldState;
      move?: { from: LumenPlace; to: LumenPlace; via: TravelKind; cost: number; at: number } | null;
      reactions?: Reaction[];
      at?: number;
    }
  | { type: 'GAME_AIM'; stone: string | null }
  | { type: 'GAME_TILT' }
  | { type: 'GAME_FLARE'; at: number; heard: boolean }
  | { type: 'GAME_GESTURE'; kind: 'hear' | 'help' | 'choose'; string: number; sign: string | null };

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
    route: 'world',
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
    listening: INITIAL_LISTENING,
    world: createWorld(),
    game: INITIAL_GAME,
  };
}

function samePlace(a: LumenPlace, b: LumenPlace): boolean {
  return a.island === b.island && a.stone === b.stone;
}

function withListening(state: AppState, patch: Partial<ListeningState>): AppState {
  const cur = state.listening;
  const changed = (Object.keys(patch) as (keyof ListeningState)[]).some((k) => patch[k] !== cur[k]);
  return changed ? { ...state, listening: { ...cur, ...patch } } : state;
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
  return {
    voicingId,
    fromVoicingId,
    noteMidi,
    state: next,
    micFeedback: next.micFeedback,
    detectedCents,
    cycle: event.type === 'START' ? null : (session.cycle ?? null),
  };
}

/** Pure reducer for {@link AppState}. Returns the same object when nothing changes. */
export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'LOADED': {
      const world = action.world ?? state.world;
      const stone = world.lumen.stone;
      const currentId = stone && getVoicing(stone) ? stone : state.currentId;
      return {
        ...state,
        currentId,
        world,
        status: 'ready',
        settings: action.settings,
        storageMode: action.storageMode,
        reducedMotion: effectiveReducedMotion(action.settings, state.systemReducedMotion),
        savedSequences: action.savedSequences,
        progress: action.progress,
        draft: action.draft,
        audio: action.audio,
        onboarding: initialOnboarding(action.settings.onboardingDone, state.currentId),
        // Persisted "on" never opens the microphone by itself: it offers "Resume listening" (a tap is needed).
        listening:
          state.listening.status === 'off' && action.settings.listening
            ? { ...state.listening, status: 'paused' }
            : state.listening,
      };
    }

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
            listening: state.listening.heardMove ? { ...state.listening, heardMove: null } : state.listening,
          };

    case 'NAVIGATE_BACK': {
      const route = state.routeHistory[state.routeHistory.length - 1] ?? 'world';
      if (route === state.route && state.routeHistory.length === 0) return state;
      return { ...state, route, routeHistory: state.routeHistory.slice(0, -1), previewId: null };
    }

    case 'REPLAY_INTRODUCTION':
      return {
        ...state,
        route: 'world',
        game: { ...INITIAL_GAME },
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
        game: state.game.aim === null ? state.game : { ...state.game, aim: null },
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

    case 'LISTEN_STATUS': {
      const patch: Partial<ListeningState> = { status: action.status };
      if (action.notice !== undefined) patch.notice = action.notice;
      if (action.status !== 'live') {
        patch.level = 0;
        patch.selfMuted = false;
      }
      return withListening(state, patch);
    }

    case 'LISTEN_LEVEL':
      return withListening(state, { level: action.level });

    case 'LISTEN_HEARD':
      return withListening(state, { lastHeard: action.heard, lastVerdict: action.heard.verdict });

    case 'LISTEN_NOTE':
      return withListening(state, { lastNote: action.note });

    case 'LISTEN_SELF_MUTED':
      return withListening(state, { selfMuted: action.muted });

    case 'LISTEN_TUNING':
      return withListening(state, { tuningCents: action.cents });

    case 'LISTEN_TUNER_OFFER':
      return withListening(state, { tunerOffer: action.on });

    case 'LISTEN_MOVE':
      return withListening(state, { heardMove: action.move });

    case 'LISTEN_NOTICE':
      return withListening(state, { notice: action.notice });

    case 'LISTEN_TIP':
      return withListening(state, { tip: action.on });

    case 'PRACTICE_CYCLE':
      if (!state.practice || state.practice.cycle === action.cycle) return state;
      return { ...state, practice: { ...state.practice, cycle: action.cycle } };

    case 'WORLD': {
      const at = action.at ?? 0;
      let game = state.game;
      const move = action.move ?? null;
      if (move && !samePlace(move.from, move.to)) {
        // Back pops the trail; skipping (or replaying) the introduction starts a fresh one.
        const trail =
          move.via === 'back'
            ? game.trail.slice(0, -1)
            : move.via === 'intro'
              ? []
              : [...game.trail, move.from].slice(-TRAIL_LIMIT);
        game = { ...game, aim: null, trail, move: { seq: (game.move?.seq ?? 0) + 1, ...move } };
      }
      if (action.reactions && action.reactions.length > 0) {
        game = { ...game, reactions: { seq: (game.reactions?.seq ?? 0) + 1, list: action.reactions, at } };
      }
      if (action.world === state.world && game === state.game) return state;
      return { ...state, world: action.world, game };
    }

    case 'GAME_AIM':
      return state.game.aim === action.stone ? state : { ...state, game: { ...state.game, aim: action.stone } };

    case 'GAME_TILT':
      return { ...state, game: { ...state.game, tilt: state.game.tilt + 1 } };

    case 'GAME_FLARE':
      return { ...state, game: { ...state.game, flare: { seq: (state.game.flare?.seq ?? 0) + 1, at: action.at, heard: action.heard } } };

    case 'GAME_GESTURE':
      return {
        ...state,
        game: { ...state.game, gesture: { seq: (state.game.gesture?.seq ?? 0) + 1, kind: action.kind, string: action.string, sign: action.sign } },
      };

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
