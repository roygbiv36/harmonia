/**
 * Versioned IndexedDB schema migrations. The schema version is independent of the catalog
 * version (see docs/adr/0006-local-storage-and-migrations.md).
 *
 * Every step runs inside the single `versionchange` transaction opened by `indexedDB.open`, so a
 * failing step aborts the whole upgrade and leaves the previous version and its data intact.
 * Steps may transform existing records with cursors on `tx.objectStore(...)`; requests issued by
 * consecutive steps against the same store execute in order.
 */

/** Object store names (v1). */
export const STORES = {
  settings: 'settings',
  sequences: 'sequences',
  exerciseProgress: 'exerciseProgress',
  shapeProgress: 'shapeProgress',
  noteProgress: 'noteProgress',
  markers: 'markers',
  meta: 'meta',
  /** v2: the game world (one record, key WORLD_KEY), ADR 0017. */
  world: 'world',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

/** Key of the single settings record in the `settings` store. */
export const SETTINGS_KEY = 'app';

/** Key of the single world record in the `world` store (v2). */
export const WORLD_KEY = 'world';

/** Keys used in the key-value `meta` store. */
export const META_KEYS = {
  schemaVersion: 'schemaVersion',
  catalogVersionSeen: 'catalogVersionSeen',
} as const;

export interface Migration {
  /** Target schema version this step upgrades to (1, 2, 3 …). */
  version: number;
  description: string;
  /**
   * Applies this step. Must be synchronous in structure (issue requests, do not await other
   * work) so the versionchange transaction stays active.
   */
  upgrade(db: IDBDatabase, tx: IDBTransaction, oldVersion: number): void;
}

/** The migration registry. Append new steps; never edit a released step. */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: 'Create settings, sequences, progress, markers and meta stores',
    upgrade(db) {
      db.createObjectStore(STORES.settings); // out-of-line key: SETTINGS_KEY
      const sequences = db.createObjectStore(STORES.sequences, { keyPath: 'id' });
      sequences.createIndex('updatedAt', 'updatedAt', { unique: false });
      db.createObjectStore(STORES.exerciseProgress, { keyPath: 'exerciseId' });
      db.createObjectStore(STORES.shapeProgress, { keyPath: 'voicingId' });
      db.createObjectStore(STORES.noteProgress, { keyPath: 'midi' });
      db.createObjectStore(STORES.markers, { keyPath: 'id' });
      db.createObjectStore(STORES.meta); // out-of-line keys: META_KEYS
    },
  },
  {
    version: 2,
    description: 'Create the world store for the game world (ADR 0017); every v1 store and record is kept as it is',
    upgrade(db) {
      // The world record itself is built by the app on first load from the kept progress (lesson completions become
      // island flags, src/game/persist.ts seedWorld), so nothing here reads or rewrites existing data.
      if (!db.objectStoreNames.contains(STORES.world)) db.createObjectStore(STORES.world); // out-of-line key: WORLD_KEY
    },
  },
];

/**
 * Validates a registry: positive integer versions, unique, and (after sorting) contiguous from 1.
 * Throws an Error describing the first problem.
 */
export function validateMigrations(migrations: readonly Migration[]): void {
  const versions = migrations.map((m) => m.version);
  for (const v of versions) {
    if (!Number.isInteger(v) || v < 1) throw new Error(`Invalid migration version: ${v}`);
  }
  const sorted = [...versions].sort((a, b) => a - b);
  sorted.forEach((v, i) => {
    if (v !== i + 1) {
      throw new Error(sorted[i - 1] === v ? `Duplicate migration version: ${v}` : `Missing migration version: ${i + 1}`);
    }
  });
}

/**
 * Applies every migration with `oldVersion < version <= newVersion`, in ascending order, then
 * records `schemaVersion` in the meta store (when it exists).
 *
 * @param db         The database being upgraded (from `request.result` in `onupgradeneeded`).
 * @param tx         The versionchange transaction (`request.transaction`).
 * @param oldVersion Version before the upgrade (0 for a fresh install).
 * @param newVersion Requested version.
 * @param migrations Registry to apply (defaults to {@link MIGRATIONS}).
 */
export function runMigrations(
  db: IDBDatabase,
  tx: IDBTransaction,
  oldVersion: number,
  newVersion: number,
  migrations: readonly Migration[] = MIGRATIONS,
): void {
  validateMigrations(migrations);
  const highest = migrations.length;
  if (newVersion > highest) {
    throw new Error(`No migration registered for schema version ${newVersion} (highest is ${highest})`);
  }
  const steps = migrations
    .filter((m) => m.version > oldVersion && m.version <= newVersion)
    .sort((a, b) => a.version - b.version);
  for (const step of steps) {
    step.upgrade(db, tx, oldVersion);
  }
  if (db.objectStoreNames.contains(STORES.meta)) {
    tx.objectStore(STORES.meta).put(newVersion, META_KEYS.schemaVersion);
  }
}
