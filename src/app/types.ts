/**
 * Application-layer contracts (UI_BRIEF "Application layer"). The app layer orchestrates the
 * pure domain, the audio engine, the microphone adapter and the repositories; React components
 * only read {@link AppState} and call {@link AppActions}.
 */
import type { AudioEngine, EngineSnapshot } from '../audio/engine';
import type { Listener, ListenEvent, OverallVerdict, StringVerdict } from '../audio/listen';
import type { MicAdapter } from '../audio/mic/micAdapter';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import type { Sequence } from '../domain/types';
import type {
  DiscoveryMarker,
  ExerciseProgress,
  NoteExerciseProgress,
  Repositories,
  Settings,
  ShapeProgress,
  StorageMode,
} from '../persistence/types';
import type { ManualOutcome, MicFeedback, PracticeState } from '../practice/types';
import type { OnboardingState } from './onboarding';
import type { GameCommand, Gesture, IslandId, LumenPlace, Reaction, TravelKind, WorldState } from '../game';

/**
 * The audio surface the app uses. A real {@link AudioEngine} satisfies it; tests pass a fake
 * with the same methods.
 */
export type AppAudioEngine = Pick<
  AudioEngine,
  | 'getSnapshot'
  | 'subscribe'
  | 'unlock'
  | 'pause'
  | 'resume'
  | 'setVolume'
  | 'setMuted'
  | 'playVoicing'
  | 'playString'
  | 'playNote'
  | 'compare'
  | 'playProgression'
  | 'stop'
  | 'audibleLead'
>;

/** The microphone surface the app uses. A real {@link MicAdapter} satisfies it. */
export type AppMic = Pick<MicAdapter, 'start' | 'stop' | 'isActive'>;

/**
 * The listening surface the app uses (ADR 0015/0016). A real {@link Listener} from createListener satisfies it; tests
 * and the e2e window hook pass a scripted fake that emits events deterministically.
 */
export type AppListener = Pick<
  Listener,
  'start' | 'stop' | 'setExpectation' | 'setCandidates' | 'muteFor' | 'setMuted' | 'setTunerMode' | 'now' | 'toPerformanceTime'
>;

/** Creates the one app listener. Called at most once, and only from an explicit "Listen" gesture (never at startup). */
export type ListenerFactory = (opts: { onEvent: (e: ListenEvent) => void }) => AppListener;

/** Everything with side effects, injected so tests can use fakes. */
export interface AppServices {
  audio: AppAudioEngine;
  repositories: Repositories;
  /** Creates a microphone adapter. Only called by requestMic() (never at startup). */
  createMic: () => AppMic;
  /**
   * Creates the listener (ADR 0016). Optional: without it listening reports 'unavailable' and the touch path is
   * unchanged. Only called by startListening(), inside the learner's tap.
   */
  createListener?: ListenerFactory;
  /** Current time as an ISO 8601 string. */
  now: () => string;
  /** New unique id (sequences, draft entry keys). */
  newId: () => string;
  /**
   * Best-effort request for persistent storage (navigator.storage.persist). Called at most once
   * per session, after the learner first saves or imports something. Optional (tests, old builds).
   */
  requestPersistentStorage?: () => Promise<boolean>;
}

/**
 * Places. 'world' is the game world (ADR 0017), the home since G1. 'explore' is the R2 Explore scene, kept in the code
 * for G3 to remove but no longer routed from the UI.
 */
export type Route = 'world' | 'explore' | 'journey' | 'library' | 'phrase';

export type PlayingKind = 'none' | 'voicing' | 'string' | 'compare' | 'progression';

export interface PlayingState {
  kind: PlayingKind;
  /** Progression entry currently sounding (progression playback only). */
  entryIndex: number | null;
  /** 0-based beat within the entry (progression playback only). */
  beat: number | null;
}

/** An open practice sheet. Exactly one of (voicingId) or (noteMidi) describes the target. */
/**
 * Transition practice judged by listening: counts clean change cycles (a heard match of `from`, then of `to`). A
 * not-yet or close strum while waiting for `to` makes that cycle unclean (it starts again from `from`).
 */
export interface ListenCycle {
  expecting: 'from' | 'to';
  clean: number;
  target: number;
}

export interface PracticeSession {
  /** Voicing practised (chord or the destination of a transition); '' for note practice. */
  voicingId: string;
  /** Transition source, or null for a single chord / note. */
  fromVoicingId: string | null;
  /** Single-note practice target (MIDI), or null for chord / transition practice. */
  noteMidi: number | null;
  state: PracticeState;
  /** Mirrors state.micFeedback (kept for convenient rendering). */
  micFeedback: MicFeedback | null;
  /** Signed cents from the target of the latest confident estimate (note practice only). */
  detectedCents: number | null;
  /** Transition practice by listening (null for a single chord, a note, or when not listening). */
  cycle?: ListenCycle | null;
}

export interface LessonSession {
  id: string;
  stepIndex: number;
  choice: string | null;
}

export interface ProgressState {
  exercises: ExerciseProgress[];
  shapes: ShapeProgress[];
  markers: DiscoveryMarker[];
  notes: NoteExerciseProgress[];
}

export type Orientation = 'portrait' | 'landscape';

/**
 * App update state (ADR 0010): 'ready' = a new version is waiting and will be applied only when
 * the learner chooses to; 'reload-needed' = another tab applied it and this page should reload.
 */
export type UpdateState = 'none' | 'ready' | 'reload-needed';

/**
 * A sound the learner just started, for audio-synchronised visuals (string vibration, voice lights). `offset` is the
 * note's start in seconds after the gesture, taken from the same strum plan the engine schedules (planStrum /
 * planString), so lights follow the audio clock rather than an arbitrary timer.
 */
export interface SoundPulse {
  /** Increases with every pulse (use as a React key to restart animations). */
  seq: number;
  voicingId: string;
  kind: 'string' | 'strum';
  strings: { string: number; offset: number }[];
  /**
   * When the pulse was emitted (performance.now(), ms) and how long after that the plan's time 0 is heard (s): the
   * scheduler's start delay plus output latency. A string lights at at + (lead + offset) s, in step with the audio.
   */
  at: number;
  lead: number;
  /**
   * A strum the listener heard on the learner's guitar (not the app's sound): `at` is its onset mapped to the
   * performance clock, usually already in the past, so the animation starts partway through to stay in time.
   */
  heard?: boolean;
}

/** Listening status (ADR 0016). 'paused' = turned on but not live this session: offer "Resume listening". */
export type ListeningStatus = 'off' | 'starting' | 'live' | 'denied' | 'unavailable' | 'paused';

/** The latest strum the listener judged (strums only; plucks are notes). */
export interface HeardChord {
  /** Increases with every heard strum (React key for one-shot visuals). */
  seq: number;
  /** Onset on the listener clock (s) and on performance.now() (ms, null when unknown). */
  time: number;
  at: number | null;
  verdict: OverallVerdict | null;
  perString: StringVerdict[];
  /** The voicing the verdict refers to. */
  expectedId: string | null;
  /** Identified voicing id (a verified match that clearly beat the other candidates), or null. */
  identifiedId: string | null;
  margin: number;
  computeMs: number;
}

/** The latest plucked note (single-note events). */
export interface HeardNote {
  seq: number;
  midi: number;
  cents: number;
  at: number | null;
}

/** A move the listener made on its own (Explore "Heard Em7 — moved here · Undo"). */
export interface HeardMove {
  seq: number;
  fromId: string;
  toId: string;
}

export interface ListeningState {
  status: ListeningStatus;
  /** Input level, coarse 0…1 (quarter steps, updated only when the step changes). */
  level: number;
  lastHeard: HeardChord | null;
  lastVerdict: OverallVerdict | null;
  lastNote: HeardNote | null;
  /** The app's own sound is playing: input is ignored (sequential listen/play). */
  selfMuted: boolean;
  /** Session tuning estimate, cents from A440 (null until known). */
  tuningCents: number | null;
  /** Suggest a quick tuner check (global offset > 30 cents, or a string repeatedly a semitone off). */
  tunerOffer: boolean;
  heardMove: HeardMove | null;
  /** Calm, one-line notice after listening could not start or stopped (the touch path stays). */
  notice: string | null;
  /** Show the one-time headphones tip. */
  tip: boolean;
}

/** What the current scene wants the listener to expect (Explore, a discovery step, the phrase play-along). */
export interface ListenFocus {
  /** Voicing to verify against, or null (identify only). */
  expectation: string | null;
  /** Candidate voicing ids for identification (small sets keep the main thread light). */
  candidates: string[] | null;
}

/** A move of Lumen the world just made (drives the walk animation). */
export interface GameMove {
  seq: number;
  from: LumenPlace;
  to: LumenPlace;
  via: TravelKind;
  /** Transition cost (walk duration). */
  cost: number;
  /** performance.now() when it happened (ms). */
  at: number;
}

/** Transient game state (not persisted): reactions to animate and announce, the aim, the step-back trail. */
export interface GameTransient {
  /** Stone aimed at (the instrument previews it; a ghost bridge brightens), or null. */
  aim: string | null;
  /** Latest world reactions (seq increases each time). */
  reactions: { seq: number; list: Reaction[]; at: number } | null;
  move: GameMove | null;
  /** Lumen tilts its head ("strum again"): increases each time. */
  tilt: number;
  /** The lantern flares and the stone resonates (a strum of Lumen's own chord): seq and when (ms). */
  flare: { seq: number; at: number; heard: boolean } | null;
  /** Places Lumen came from, oldest first (step back). */
  trail: LumenPlace[];
  /**
   * The latest guitar gesture (a double-pluck, GAME-DESIGN §9), acknowledged on screen: hear it again, Lumen help, or a
   * signpost choice (`sign` is the option id, e.g. 'tuner', which the scene opens).
   */
  gesture: { seq: number; kind: 'hear' | 'help' | 'choose'; string: number; sign: string | null } | null;
}

export interface AppState {
  status: 'loading' | 'ready';
  storageMode: StorageMode | null;
  storageWarningDismissed: boolean;
  settings: Settings;
  /** Effective reduced motion: settings.reducedMotion ?? the OS preference. */
  reducedMotion: boolean;
  /** OS prefers-reduced-motion (used when settings.reducedMotion is null). */
  systemReducedMotion: boolean;
  route: Route;
  /** Earlier routes, oldest first (R3 shell): navigateBack() returns to the last one. */
  routeHistory: Route[];
  currentId: string;
  previousId: string | null;
  /** Earlier selections, oldest first; back() pops the last one. */
  history: string[];
  draft: Sequence;
  selectedEntryKey: string | null;
  /** Saved sequence the draft is editing (save updates it), or null for a new phrase. */
  editingSequenceId: string | null;
  savedSequences: Sequence[];
  audio: EngineSnapshot;
  playing: PlayingState;
  practice: PracticeSession | null;
  lesson: LessonSession | null;
  progress: ProgressState;
  /** The Moment shown now (a one-time discovery marker), or null. */
  newMarker: DiscoveryMarkerId | null;
  /** Moments awarded while another was showing; shown one at a time after it is dismissed. */
  pendingMarkers: DiscoveryMarkerId[];
  /** Latest polite live-region message. */
  announcement: string;
  orientation: Orientation;
  /** Waiting app update (never applied without consent). */
  update: UpdateState;
  /** Neighbor being previewed in the Explore scene (shown on the instrument, not yet committed), or null. */
  previewId: string | null;
  /** First-run storyboard progress (docs/CREATIVE-DIRECTION.md "First 60 seconds"). */
  onboarding: OnboardingState;
  /** Latest sound started by the learner (string or strum), or null. */
  pulse: SoundPulse | null;
  /** Increases on every successful phrase save (the scene answers with a small bloom). */
  bloom: number;
  /** Listening (beta): status, level and the latest heard strum / note (ADR 0016). */
  listening: ListeningState;
  /** The game world (persisted, ADR 0017). Lumen's stone is the current chord. */
  world: WorldState;
  game: GameTransient;
}

export type PracticeTargetInput = { voicingId: string; fromVoicingId?: string | null } | { noteMidi: number };

export interface ImportResult {
  imported: number;
  errors: string[];
}

export interface SelectOptions {
  /** Default true: audition when audio is ready and not muted. */
  audition?: boolean;
}

export interface LoadSequenceOptions {
  /** Route to show after loading (default 'explore'); null stays on the current route. */
  route?: Route | null;
}

export interface AppActions {
  navigate(route: Route): void;
  /** Return to the previous route (the scene back control); Explore when there is none. Stops sound like navigate. */
  navigateBack(): void;
  /** Unlocks audio inside the current gesture. `announce: false` when a play action follows and speaks. */
  enableSound(opts?: { announce?: boolean }): Promise<void>;
  selectVoicing(id: string, opts?: SelectOptions): Promise<void>;
  back(): void;
  playCurrent(): Promise<void>;
  playVoicing(id: string): Promise<void>;
  /**
   * One string of the current chord, or of `voicingId` when given (a Journey discovery's own shape; that never
   * advances the Explore storyboard).
   */
  playString(stringIndex: number, voicingId?: string): Promise<void>;
  playOpenString(stringIndex: number): Promise<void>;
  compare(aId: string, bId: string): Promise<void>;
  stop(): void;
  /** Pause a playing progression at its current position (no-op otherwise). */
  pausePlayback(): void;
  /**
   * From a gesture: resume a suspended/locked audio context, then a paused progression.
   * Paused state is read from `state.audio.paused`; interruptions set `state.audio.status` to 'suspended'.
   */
  resumePlayback(): Promise<void>;
  addToDraft(voicingId?: string): void;
  removeFromDraft(key: string): void;
  moveInDraft(key: string, toIndex: number): void;
  /** Beats (1–16) for one draft entry; a playing progression stops (like reordering). */
  setEntryBeats(key: string, beats: number): void;
  inspectEntry(key: string): Promise<void>;
  setTempo(bpm: number): Promise<void>;
  playDraft(): Promise<void>;
  saveDraft(name?: string): Promise<void>;
  newDraft(): void;
  loadSequence(id: string, opts?: LoadSequenceOptions): Promise<void>;
  deleteSequence(id: string): Promise<void>;
  renameSequence(id: string, name: string): Promise<void>;
  exportSequences(): string;
  importSequences(json: string): Promise<ImportResult>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  dismissStorageWarning(): void;
  dismissMarker(): void;
  openPractice(target: PracticeTargetInput): void;
  practicePlayReference(): Promise<void>;
  practiceSkipReference(): void;
  practiceBeginAttempt(): void;
  practiceManual(outcome: ManualOutcome): Promise<void>;
  practiceRepeat(): void;
  closePractice(): void;
  requestMic(): Promise<void>;
  openLesson(id: string): Promise<void>;
  lessonGoTo(stepIndex: number): void;
  lessonChoose(choice: string): void;
  /** Complete the open discovery. `detected` when listening heard the target (default self-report). */
  completeLesson(opts?: { evidence?: 'self-report' | 'detected' }): Promise<void>;
  closeLesson(): void;
  /** Apply the waiting update (stops sound, releases the mic, then reloads). Only on explicit consent. */
  applyUpdate(): void;
  /** Hide the update notice for now (the update stays waiting). */
  dismissUpdate(): void;
  /**
   * Preview a neighbor without committing: it is shown on the instrument and auditioned when sound is on (never
   * unlocks audio by itself). Previewing the current chord does nothing.
   */
  previewVoicing(id: string): Promise<void>;
  /** Make the previewed chord the current one (the explicit "Move here"). No-op without a preview. */
  commitPreview(): Promise<void>;
  /** Drop the preview; the current chord is unchanged. */
  cancelPreview(): void;
  /**
   * Listening (ADR 0016). Must be called from a tap: opens the microphone (the browser asks for permission here, never
   * earlier). Any failure falls back to touch with a calm message.
   */
  startListening(): Promise<void>;
  /** Stop listening and release the microphone (persisted: listening stays off until turned on again). */
  stopListening(): void;
  /** The current scene's expectation and candidates (null clears it). */
  setListenFocus(focus: ListenFocus | null): void;
  /** Tuner mode on while the tuner is open (continuous note events with a tuner reading). */
  setTunerOpen(open: boolean): void;
  /** Raw listener events (tuner needle, discoveries, phrase play-along). Returns an unsubscribe function. */
  subscribeListen(handler: (e: ListenEvent) => void): () => void;
  /** Undo a move the listener made ("Heard Em7 — moved here · Undo"). */
  undoHeardMove(): void;
  /** Hide the listening notice / tip / tuner offer. */
  dismissListenNotice(which?: 'notice' | 'tip' | 'tuner'): void;
  /** Leave the first-run storyboard for free exploration (persisted). */
  skipOnboarding(): Promise<void>;
  /** Storyboard offer accepted: keep the visited path as a saved phrase (or save the draft if it has chords). */
  keepOnboardingPath(): Promise<void>;
  /** Storyboard offer declined: finish the storyboard without saving. */
  declineOnboardingPath(): Promise<void>;
  /**
   * Settings "Replay the introduction": resets settings.onboardingDone, returns to Explore on the start chord with a
   * fresh storyboard (the draft and saved phrases are untouched). Stops sound first.
   */
  replayIntroduction(): Promise<void>;
  /**
   * The game world (ADR 0017). Every input (listening, touch, keyboard) becomes a {@link GameCommand}: aim, cross, strum,
   * hear, back, notes. Sound only follows an explicit gesture; heard strums never sound.
   */
  worldCommand(command: GameCommand): Promise<void>;
  /** Tap a creature or a lantern: it sings (a request). */
  /** A guitar gesture or its on-screen equivalent (GAME-DESIGN §9): hear it again, Lumen help, choose a signpost. */
  worldGesture(gesture: Gesture): Promise<void>;
  worldAsk(target: string): Promise<void>;
  /** The next hint of an echo creature. */
  worldHint(target: string): Promise<void>;
  /** Walk a mist path or cross to a legacy island (opens its discovery). */
  worldTravel(exitId: string): Promise<void>;
  /** From the archipelago map: go to an island (walkable islands by the mist; islands 3–7 open their discovery). */
  worldVisit(islandId: IslandId): Promise<void>;
  /** First run: leave the Listening Arch for Moss Hollow (persisted). */
  worldSkipIntro(): Promise<void>;
}
