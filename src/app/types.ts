/**
 * Application-layer contracts (UI_BRIEF "Application layer"). The app layer orchestrates the
 * pure domain, the audio engine, the microphone adapter and the repositories; React components
 * only read {@link AppState} and call {@link AppActions}.
 */
import type { AudioEngine, EngineSnapshot } from '../audio/engine';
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

/** Everything with side effects, injected so tests can use fakes. */
export interface AppServices {
  audio: AppAudioEngine;
  repositories: Repositories;
  /** Creates a microphone adapter. Only called by requestMic() (never at startup). */
  createMic: () => AppMic;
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

export type Route = 'explore' | 'journey' | 'library' | 'phrase';

export type PlayingKind = 'none' | 'voicing' | 'string' | 'compare' | 'progression';

export interface PlayingState {
  kind: PlayingKind;
  /** Progression entry currently sounding (progression playback only). */
  entryIndex: number | null;
  /** 0-based beat within the entry (progression playback only). */
  beat: number | null;
}

/** An open practice sheet. Exactly one of (voicingId) or (noteMidi) describes the target. */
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
  completeLesson(): Promise<void>;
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
}
