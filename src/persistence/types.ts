/** Persistence contracts (docs/ARCHITECTURE.md "Data contracts"). */
import type { Sequence } from '../domain/types';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import type { EvidenceType } from '../practice/types';

export type Handedness = 'right' | 'left';

export interface Settings {
  volume: number; // 0..1
  muted: boolean;
  tempo: number; // BPM 40–160, default 80
  handedness: Handedness; // left = mirrored diagram with explicit labels
  showPitchNames: boolean;
  showStringLabels: boolean;
  /** null = follow prefers-reduced-motion; true/false = explicit override. */
  reducedMotion: boolean | null;
  /** Optional user-selected tonal centre pitch class for neighbor tie-breaks. */
  tonalCenterPc: number | null;
  /** Neighbor filter overrides chosen explicitly by the user. */
  allowBarre: boolean;
  allowStretch: boolean;
  maxFingers: number;
  /** Experimental mic note practice (M4) — off by default until measured. */
  experimentalMic: boolean;
  /**
   * The first-run storyboard in the Explore scene was finished or skipped (R2 redesign). Returning learners then
   * start in free exploration. Additive field: older records without it read as false.
   */
  onboardingDone: boolean;
  /**
   * Listening (beta, ADR 0016): the learner turned listening on. Browsers still need a tap each session before the
   * microphone opens, so this only offers "Resume listening"; it never opens the microphone by itself. Additive
   * field: older records read as false.
   */
  listening: boolean;
  /** The one-time "headphones help" tip for listening was shown (additive, default false). */
  listeningTipSeen: boolean;
}

export interface ExerciseProgress {
  exerciseId: string;
  exerciseVersion: number;
  attempts: number;
  /** ISO timestamp of first completion; completion is idempotent. */
  completedAt: string | null;
  evidence: EvidenceType | null;
  seenAt: string | null;
}

export interface ShapeProgress {
  voicingId: string;
  attempts: number;
  /** Self-reported comfortable (Got it). */
  comfortable: boolean;
  /** Recent difficulty signal: count of "try again"/"easier shape" in the last attempts. */
  recentStruggles: number;
  lastPracticedAt: string | null;
  /**
   * Detected evidence (ADR 0016): times listening heard this shape match in practice, kept apart from the self-reported
   * fields above. Optional (additive): older records have neither field.
   */
  heardMatches?: number;
  lastHeardAt?: string | null;
}

export interface NoteExerciseProgress {
  midi: number;
  detectedMatches: number;
  lastMatchedAt: string | null;
}

export interface DiscoveryMarker {
  id: DiscoveryMarkerId;
  awardedAt: string;
}

/** Storage mode reported to UI: 'session' shows the session-only warning. */
export type StorageMode = 'persistent' | 'session';

export interface Repositories {
  readonly mode: StorageMode;
  settings: {
    get(): Promise<Settings>;
    update(patch: Partial<Settings>): Promise<Settings>;
  };
  sequences: {
    list(): Promise<Sequence[]>; // newest updatedAt first; corrupt records skipped, not deleted
    get(id: string): Promise<Sequence | null>;
    save(seq: Sequence): Promise<void>;
    remove(id: string): Promise<void>;
  };
  progress: {
    getExercise(id: string): Promise<ExerciseProgress | null>;
    listExercises(): Promise<ExerciseProgress[]>;
    recordExerciseSeen(id: string, version: number, at: string): Promise<ExerciseProgress>;
    /** Idempotent: completing twice keeps the first completedAt. Upgrades self-report → detected. */
    completeExercise(id: string, version: number, evidence: EvidenceType, at: string): Promise<ExerciseProgress>;
    incrementExerciseAttempt(id: string, version: number): Promise<ExerciseProgress>;
    getShape(voicingId: string): Promise<ShapeProgress | null>;
    listShapes(): Promise<ShapeProgress[]>;
    recordShapeOutcome(voicingId: string, outcome: 'got-it' | 'try-again' | 'easier-shape', at: string): Promise<ShapeProgress>;
    /** Listening heard this shape match (detected evidence, never mixed with the self-reported "comfortable"). */
    recordShapeHeard(voicingId: string, at: string): Promise<ShapeProgress>;
    listNoteExercises(): Promise<NoteExerciseProgress[]>;
    recordNoteMatch(midi: number, at: string): Promise<NoteExerciseProgress>;
    listMarkers(): Promise<DiscoveryMarker[]>;
    /** One-time: returns true only the first time a marker is awarded. */
    awardMarker(id: DiscoveryMarkerId, at: string): Promise<boolean>;
  };
  /**
   * The game world (v2 `world` store, ADR 0017): one opaque record. The app validates it on read (src/game/persist.ts
   * sanitizeWorld); here it only has to be a plain object with a numeric `version`.
   */
  world: {
    /** The stored world record, or null when absent or not an object with a numeric version (left in place). */
    get(): Promise<WorldRecord | null>;
    save(world: WorldRecord): Promise<void>;
  };
  /** Small device-level bookkeeping values (key-value `meta` store). */
  meta: {
    /** Last catalog version the app recorded on this device; null when never recorded or unreadable. */
    getCatalogVersionSeen(): Promise<number | null>;
    /** Records the catalog version the app is running with (non-negative integer). */
    setCatalogVersionSeen(v: number): Promise<void>;
  };
}

/** The stored game world (validated by the app, src/game/persist.ts). */
export type WorldRecord = { version: number } & Record<string, unknown>;

export const DB_NAME = 'harmonia';
/** IndexedDB schema version (independent of catalog version). v2 adds the `world` store. */
export const DB_SCHEMA_VERSION = 2;
