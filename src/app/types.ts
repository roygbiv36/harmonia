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

export type Route = 'explore' | 'journey' | 'library';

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
  newMarker: DiscoveryMarkerId | null;
  /** Latest polite live-region message. */
  announcement: string;
  orientation: Orientation;
  /** Waiting app update (never applied without consent). */
  update: UpdateState;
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

export interface AppActions {
  navigate(route: Route): void;
  enableSound(): Promise<void>;
  selectVoicing(id: string, opts?: SelectOptions): Promise<void>;
  back(): void;
  playCurrent(): Promise<void>;
  playVoicing(id: string): Promise<void>;
  playString(stringIndex: number): Promise<void>;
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
  inspectEntry(key: string): Promise<void>;
  setTempo(bpm: number): Promise<void>;
  playDraft(): Promise<void>;
  saveDraft(name?: string): Promise<void>;
  newDraft(): void;
  loadSequence(id: string): Promise<void>;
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
}
