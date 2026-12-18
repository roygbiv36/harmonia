/**
 * Storage-agnostic repository logic shared by the IndexedDB and in-memory implementations, so
 * both have identical semantics (idempotent completion, evidence upgrade, corrupt-record policy).
 */
import type { Sequence } from '../domain/types';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import type { EvidenceType } from '../practice/types';
import { sanitizeSettings } from './defaults';
import { META_KEYS, SETTINGS_KEY, STORES, WORLD_KEY, type StoreName } from './migrations';
import {
  isDiscoveryMarker,
  isDiscoveryMarkerId,
  isEvidenceType,
  isExerciseProgress,
  isIsoDateTime,
  isMidiNote,
  isNoteExerciseProgress,
  isSequenceRecord,
  isShapeProgress,
  salvageExerciseProgress,
  salvageNoteExerciseProgress,
  salvageShapeProgress,
  sequenceWriteProblems,
} from './records';
import type {
  DiscoveryMarker,
  ExerciseProgress,
  NoteExerciseProgress,
  Repositories,
  Settings,
  ShapeProgress,
  StorageMode,
  WorldRecord,
} from './types';

function isWorldRecord(raw: unknown): raw is WorldRecord {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    !Array.isArray(raw) &&
    typeof (raw as { version?: unknown }).version === 'number' &&
    Number.isFinite((raw as { version: number }).version)
  );
}

/** Cap for the recent-difficulty signal of a shape. */
export const MAX_RECENT_STRUGGLES = 5;

export interface StoredEntry {
  key: IDBValidKey;
  value: unknown;
}

/** Result of an atomic read-modify-write step: optionally a value to write, and a result to return. */
export interface UpdateStep<R> {
  /** When present, written at the same key in the same atomic operation. */
  write?: unknown;
  result: R;
}

/** Minimal key-value backend the repositories are built on. Values are always untrusted on read. */
export interface KvBackend {
  get(store: StoreName, key: IDBValidKey): Promise<unknown>;
  /** All raw records of a store with their primary keys. */
  entries(store: StoreName): Promise<StoredEntry[]>;
  put(store: StoreName, key: IDBValidKey, value: unknown): Promise<void>;
  delete(store: StoreName, key: IDBValidKey): Promise<void>;
  /** Atomically reads the raw value at `key` (undefined when absent), then applies `compute`. */
  update<R>(store: StoreName, key: IDBValidKey, compute: (raw: unknown) => UpdateStep<R>): Promise<R>;
}

export type WarnFn = (message: string, ...details: unknown[]) => void;

const EVIDENCE_RANK: Record<EvidenceType, number> = { 'self-report': 1, detected: 2 };

/** Evidence only ever upgrades (self-report → detected), never downgrades. */
export function upgradeEvidence(current: EvidenceType | null, next: EvidenceType): EvidenceType {
  if (current === null) return next;
  return EVIDENCE_RANK[next] > EVIDENCE_RANK[current] ? next : current;
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new TypeError(message);
}

function assertId(id: unknown, what: string): asserts id is string {
  assert(typeof id === 'string' && id.length > 0, `${what} must be a non-empty string`);
}

function assertVersion(version: unknown): asserts version is number {
  assert(typeof version === 'number' && Number.isInteger(version) && version >= 0, 'exercise version must be a non-negative integer');
}

function assertIso(at: unknown): asserts at is string {
  assert(isIsoDateTime(at), 'timestamp must be an ISO 8601 date-time string');
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function timeOf(iso: string): number {
  return Date.parse(iso);
}

/**
 * Builds a {@link Repositories} over any {@link KvBackend}.
 *
 * Corrupt records (failing the structural validators) are skipped by reads and reported once per
 * store/key through `warn`; they are never deleted. A write that targets the key of a corrupt
 * progress record repairs it from its individually-valid fields (see records.ts salvage helpers).
 */
export function createRepositoriesFromBackend(
  backend: KvBackend,
  mode: StorageMode,
  warn: WarnFn = (...args) => console.warn(...args),
): Repositories {
  const warned = new Set<string>();

  function reportCorrupt(store: StoreName, key: IDBValidKey, raw: unknown): void {
    const id = `${store}:${String(key)}`;
    if (warned.has(id)) return;
    warned.add(id);
    warn(`[harmonia/persistence] Skipping corrupt record in "${store}" (key ${JSON.stringify(key)}); it was left in place.`, raw);
  }

  async function getValid<T>(store: StoreName, key: IDBValidKey, guard: (raw: unknown) => raw is T): Promise<T | null> {
    const raw = await backend.get(store, key);
    if (raw === undefined) return null;
    if (guard(raw)) return raw;
    reportCorrupt(store, key, raw);
    return null;
  }

  async function listValid<T>(store: StoreName, guard: (raw: unknown) => raw is T): Promise<T[]> {
    const out: T[] = [];
    for (const { key, value } of await backend.entries(store)) {
      if (guard(value)) out.push(value);
      else reportCorrupt(store, key, value);
    }
    return out;
  }

  /** Existing valid record, a salvaged repair of a corrupt one, or null when absent. */
  function existing<T>(
    store: StoreName,
    key: IDBValidKey,
    raw: unknown,
    guard: (raw: unknown) => raw is T,
    salvage: (raw: unknown) => T,
  ): T | null {
    if (raw === undefined) return null;
    if (guard(raw)) return raw;
    reportCorrupt(store, key, raw);
    return salvage(raw);
  }

  async function updateExercise(
    id: string,
    version: number,
    change: (base: ExerciseProgress) => ExerciseProgress,
  ): Promise<ExerciseProgress> {
    assertId(id, 'exercise id');
    assertVersion(version);
    return backend.update(STORES.exerciseProgress, id, (raw) => {
      const base = existing(STORES.exerciseProgress, id, raw, isExerciseProgress, (r) =>
        salvageExerciseProgress(r, id, version),
      ) ?? {
        exerciseId: id,
        exerciseVersion: version,
        attempts: 0,
        completedAt: null,
        evidence: null,
        seenAt: null,
      };
      const next = change({ ...base, exerciseVersion: Math.max(base.exerciseVersion, version) });
      return { write: next, result: next };
    });
  }

  return {
    mode,
    settings: {
      async get(): Promise<Settings> {
        return sanitizeSettings(await backend.get(STORES.settings, SETTINGS_KEY));
      },
      async update(patch: Partial<Settings>): Promise<Settings> {
        return backend.update(STORES.settings, SETTINGS_KEY, (raw) => {
          const next = sanitizeSettings(patch, sanitizeSettings(raw));
          // Keep unknown keys written by newer builds; known keys are replaced by sanitised values.
          const write = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...raw, ...next } : next;
          return { write, result: next };
        });
      },
    },
    sequences: {
      async list(): Promise<Sequence[]> {
        const seqs = await listValid(STORES.sequences, isSequenceRecord);
        return seqs.sort((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt) || compareStrings(a.id, b.id));
      },
      async get(id: string): Promise<Sequence | null> {
        assertId(id, 'sequence id');
        return getValid(STORES.sequences, id, isSequenceRecord);
      },
      async save(seq: Sequence): Promise<void> {
        const problems = sequenceWriteProblems(seq);
        assert(problems.length === 0, `Invalid sequence: ${problems.join('; ')}`);
        await backend.put(STORES.sequences, seq.id, seq);
      },
      async remove(id: string): Promise<void> {
        assertId(id, 'sequence id');
        await backend.delete(STORES.sequences, id);
      },
    },
    progress: {
      async getExercise(id: string): Promise<ExerciseProgress | null> {
        assertId(id, 'exercise id');
        return getValid(STORES.exerciseProgress, id, isExerciseProgress);
      },
      async listExercises(): Promise<ExerciseProgress[]> {
        const list = await listValid(STORES.exerciseProgress, isExerciseProgress);
        return list.sort((a, b) => compareStrings(a.exerciseId, b.exerciseId));
      },
      async recordExerciseSeen(id: string, version: number, at: string): Promise<ExerciseProgress> {
        assertIso(at);
        return updateExercise(id, version, (base) => ({ ...base, seenAt: base.seenAt ?? at }));
      },
      async completeExercise(id: string, version: number, evidence: EvidenceType, at: string): Promise<ExerciseProgress> {
        assertIso(at);
        assert(isEvidenceType(evidence), 'evidence must be "self-report" or "detected"');
        return updateExercise(id, version, (base) => ({
          ...base,
          completedAt: base.completedAt ?? at,
          evidence: upgradeEvidence(base.evidence, evidence),
          seenAt: base.seenAt ?? at,
        }));
      },
      async incrementExerciseAttempt(id: string, version: number): Promise<ExerciseProgress> {
        return updateExercise(id, version, (base) => ({ ...base, attempts: base.attempts + 1 }));
      },
      async getShape(voicingId: string): Promise<ShapeProgress | null> {
        assertId(voicingId, 'voicing id');
        return getValid(STORES.shapeProgress, voicingId, isShapeProgress);
      },
      async listShapes(): Promise<ShapeProgress[]> {
        const list = await listValid(STORES.shapeProgress, isShapeProgress);
        return list.sort((a, b) => compareStrings(a.voicingId, b.voicingId));
      },
      async recordShapeOutcome(
        voicingId: string,
        outcome: 'got-it' | 'try-again' | 'easier-shape',
        at: string,
      ): Promise<ShapeProgress> {
        assertId(voicingId, 'voicing id');
        assertIso(at);
        assert(outcome === 'got-it' || outcome === 'try-again' || outcome === 'easier-shape', `Unknown outcome: ${String(outcome)}`);
        return backend.update(STORES.shapeProgress, voicingId, (raw) => {
          const base = existing(STORES.shapeProgress, voicingId, raw, isShapeProgress, (r) =>
            salvageShapeProgress(r, voicingId),
          ) ?? { voicingId, attempts: 0, comfortable: false, recentStruggles: 0, lastPracticedAt: null };
          const next: ShapeProgress =
            outcome === 'got-it'
              ? { ...base, comfortable: true, recentStruggles: Math.max(0, base.recentStruggles - 1) }
              : { ...base, recentStruggles: Math.min(MAX_RECENT_STRUGGLES, base.recentStruggles + 1) };
          next.attempts = base.attempts + 1;
          next.lastPracticedAt = at;
          return { write: next, result: next };
        });
      },
      async recordShapeHeard(voicingId: string, at: string): Promise<ShapeProgress> {
        assertId(voicingId, 'voicing id');
        assertIso(at);
        return backend.update(STORES.shapeProgress, voicingId, (raw) => {
          const base = existing(STORES.shapeProgress, voicingId, raw, isShapeProgress, (r) =>
            salvageShapeProgress(r, voicingId),
          ) ?? { voicingId, attempts: 0, comfortable: false, recentStruggles: 0, lastPracticedAt: null };
          const next: ShapeProgress = { ...base, heardMatches: (base.heardMatches ?? 0) + 1, lastHeardAt: at };
          return { write: next, result: next };
        });
      },
      async listNoteExercises(): Promise<NoteExerciseProgress[]> {
        const list = await listValid(STORES.noteProgress, isNoteExerciseProgress);
        return list.sort((a, b) => a.midi - b.midi);
      },
      async recordNoteMatch(midi: number, at: string): Promise<NoteExerciseProgress> {
        assert(isMidiNote(midi), 'midi must be an integer 0–127');
        assertIso(at);
        return backend.update(STORES.noteProgress, midi, (raw) => {
          const base = existing(STORES.noteProgress, midi, raw, isNoteExerciseProgress, (r) =>
            salvageNoteExerciseProgress(r, midi),
          ) ?? { midi, detectedMatches: 0, lastMatchedAt: null };
          const next: NoteExerciseProgress = { ...base, detectedMatches: base.detectedMatches + 1, lastMatchedAt: at };
          return { write: next, result: next };
        });
      },
      async listMarkers(): Promise<DiscoveryMarker[]> {
        const list = await listValid(STORES.markers, isDiscoveryMarker);
        return list.sort((a, b) => timeOf(a.awardedAt) - timeOf(b.awardedAt) || compareStrings(a.id, b.id));
      },
      async awardMarker(id: DiscoveryMarkerId, at: string): Promise<boolean> {
        assert(isDiscoveryMarkerId(id), `Unknown discovery marker: ${String(id)}`);
        assertIso(at);
        return backend.update(STORES.markers, id, (raw): UpdateStep<boolean> => {
          if (raw === undefined) return { write: { id, awardedAt: at } satisfies DiscoveryMarker, result: true };
          // Already awarded. A corrupt record still proves an earlier award; leave it untouched.
          if (!isDiscoveryMarker(raw)) reportCorrupt(STORES.markers, id, raw);
          return { result: false };
        });
      },
    },
    world: {
      async get(): Promise<WorldRecord | null> {
        return getValid(STORES.world, WORLD_KEY, isWorldRecord);
      },
      async save(world: WorldRecord): Promise<void> {
        assert(isWorldRecord(world), 'world must be an object with a numeric version');
        await backend.put(STORES.world, WORLD_KEY, world);
      },
    },
    meta: {
      async getCatalogVersionSeen(): Promise<number | null> {
        const raw = await backend.get(STORES.meta, META_KEYS.catalogVersionSeen);
        if (raw === undefined) return null;
        if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
        reportCorrupt(STORES.meta, META_KEYS.catalogVersionSeen, raw);
        return null;
      },
      async setCatalogVersionSeen(v: number): Promise<void> {
        assert(typeof v === 'number' && Number.isInteger(v) && v >= 0, 'catalog version must be a non-negative integer');
        await backend.put(STORES.meta, META_KEYS.catalogVersionSeen, v);
      },
    },
  };
}
