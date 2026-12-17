/** Persistence module entry point. */
import { openDatabase, transactionDone } from './db';
import { META_KEYS, STORES } from './migrations';
import { createIdbRepositories } from './idbRepositories';
import { createMemoryRepositories } from './memoryRepositories';
import type { Repositories } from './types';

export * from './types';
export * from './defaults';
export * from './records';
export * from './migrations';
export * from './db';
export * from './repositoryCore';
export * from './idbRepositories';
export * from './memoryRepositories';
export * from './transfer';
export * from './storage';

/** How long to wait for IndexedDB to open before falling back to session storage. */
export const OPEN_TIMEOUT_MS = 3000;

export interface CreateRepositoriesOptions {
  /** Factory to use; `null` forces the session fallback; undefined uses `globalThis.indexedDB`. */
  indexedDB?: IDBFactory | null;
  /** Database name (tests). */
  name?: string;
  /** Open timeout in ms before falling back (default {@link OPEN_TIMEOUT_MS}). */
  timeoutMs?: number;
  /** Called with the reason when falling back to session-only storage. */
  onFallback?: (reason: unknown) => void;
  /** Called when another tab upgrades the schema and this connection was closed. */
  onVersionChange?: () => void;
}

/**
 * Confirms an opened database is usable for writes (some engines open fine in private mode and
 * only fail on the first write). Re-writes the schema version, which the migration already stored.
 */
async function probeWritable(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(STORES.meta, 'readwrite');
  tx.objectStore(STORES.meta).put(db.version, META_KEYS.schemaVersion);
  await transactionDone(tx);
}

/**
 * Creates the app's repositories. Tries IndexedDB; when it is missing (or reading it throws),
 * throws on open (Safari private mode, SecurityError), fails, rejects a probe write, or does not
 * open within the timeout (including a long 'blocked' state), falls back to in-memory repositories with mode 'session' so the app keeps
 * working and the UI can show the session-only warning. Never rejects.
 */
export async function createRepositories(opts: CreateRepositoriesOptions = {}): Promise<Repositories> {
  const fallback = (reason: unknown): Repositories => {
    try {
      opts.onFallback?.(reason);
    } catch {
      // A faulty listener must not break startup.
    }
    return createMemoryRepositories();
  };
  let factory: IDBFactory | null | undefined;
  try {
    // Merely reading `indexedDB` throws a SecurityError in some sandboxed/third-party contexts.
    factory = opts.indexedDB === undefined ? (globalThis as { indexedDB?: IDBFactory }).indexedDB : opts.indexedDB;
  } catch (reason) {
    return fallback(reason);
  }
  if (!factory) return fallback(new Error('IndexedDB is not available'));

  const timeoutMs = opts.timeoutMs ?? OPEN_TIMEOUT_MS;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const opening = openDatabase({
    indexedDB: factory,
    ...(opts.name !== undefined ? { name: opts.name } : {}),
    ...(opts.onVersionChange ? { onVersionChange: opts.onVersionChange } : {}),
  }).then(async (db) => {
    try {
      await probeWritable(db);
      return db;
    } catch (err) {
      db.close();
      throw err;
    }
  });
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error(`IndexedDB did not open within ${timeoutMs} ms`));
    }, timeoutMs);
  });

  try {
    const db = await Promise.race([opening, timeout]);
    return createIdbRepositories(db);
  } catch (reason) {
    if (timedOut) {
      // A late open must not hold a connection (and block future upgrades) we will never use.
      opening.then((db) => db.close()).catch(() => undefined);
    }
    return fallback(reason);
  } finally {
    clearTimeout(timer);
  }
}
