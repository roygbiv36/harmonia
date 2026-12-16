/** IndexedDB connection and small promise helpers. */
import { DB_NAME, DB_SCHEMA_VERSION } from './types';
import { META_KEYS, MIGRATIONS, STORES, runMigrations, type Migration } from './migrations';

export interface OpenDatabaseOptions {
  /** Factory to use (defaults to `globalThis.indexedDB`). Tests pass isolated fake factories. */
  indexedDB?: IDBFactory;
  name?: string;
  version?: number;
  migrations?: readonly Migration[];
  /**
   * Called when the open is blocked by another tab holding an older connection open. The open
   * keeps waiting; it completes once that connection closes.
   */
  onBlocked?: () => void;
  /**
   * Called after this connection has been closed because another tab requested a newer schema.
   * The app should ask the user to reload; further repository calls on this connection fail.
   */
  onVersionChange?: () => void;
}

/** Wraps an IDBRequest in a promise. */
export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/** Resolves when the transaction commits; rejects when it errors or aborts. */
export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'));
  });
}

/**
 * Opens (and if needed upgrades) the Harmonia database.
 *
 * - Runs the migration registry inside the versionchange transaction; a throwing migration
 *   aborts the upgrade, so the database stays at its previous version with data intact.
 * - Installs an `onversionchange` handler that closes this connection so newer tabs are not
 *   blocked, then notifies `onVersionChange`.
 *
 * Rejects if IndexedDB is unavailable, `open` throws (e.g. SecurityError) or the open fails.
 */
export function openDatabase(opts: OpenDatabaseOptions = {}): Promise<IDBDatabase> {
  const factory = opts.indexedDB ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  const name = opts.name ?? DB_NAME;
  const migrations = opts.migrations ?? MIGRATIONS;
  const version = opts.version ?? Math.max(DB_SCHEMA_VERSION, migrations.length);

  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!factory) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, version);
    } catch (err) {
      reject(err);
      return;
    }
    let upgradeError: unknown = null;

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;
      if (!tx) {
        upgradeError = new Error('Missing versionchange transaction');
        return;
      }
      try {
        runMigrations(db, tx, event.oldVersion, event.newVersion ?? version, migrations);
      } catch (err) {
        upgradeError = err;
        try {
          tx.abort();
        } catch {
          // Already finished; the open request will report the failure.
        }
      }
    };
    request.onblocked = () => {
      opts.onBlocked?.();
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opts.onVersionChange?.();
      };
      resolve(db);
    };
    request.onerror = (event) => {
      // Prevent the error from surfacing as an uncaught exception on some engines.
      event.preventDefault?.();
      reject(upgradeError ?? request.error ?? new Error('Failed to open IndexedDB'));
    };
  });
}

/** Reads a value from the key-value `meta` store (undefined when absent). */
export async function readMeta(db: IDBDatabase, key: string): Promise<unknown> {
  const tx = db.transaction(STORES.meta, 'readonly');
  return requestToPromise(tx.objectStore(STORES.meta).get(key));
}

/** Writes a value to the key-value `meta` store. */
export async function writeMeta(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(STORES.meta, 'readwrite');
  tx.objectStore(STORES.meta).put(value, key);
  await transactionDone(tx);
}

/** Last catalog version the app has seen on this device (null when never recorded). */
export async function readCatalogVersionSeen(db: IDBDatabase): Promise<number | null> {
  const value = await readMeta(db, META_KEYS.catalogVersionSeen);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Records the catalog version the app is running with. */
export function writeCatalogVersionSeen(db: IDBDatabase, catalogVersion: number): Promise<void> {
  return writeMeta(db, META_KEYS.catalogVersionSeen, catalogVersion);
}
