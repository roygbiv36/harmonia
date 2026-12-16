/** In-memory repositories (mode 'session') used when IndexedDB is unavailable. */
import type { StoreName } from './migrations';
import { createRepositoriesFromBackend, type KvBackend, type UpdateStep, type WarnFn } from './repositoryCore';
import type { Repositories } from './types';

function clone<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

/** IndexedDB key order for the primitive keys we use: numbers before strings, each ascending. */
function compareKeys(a: IDBValidKey, b: IDBValidKey): number {
  const ta = typeof a === 'number' ? 0 : 1;
  const tb = typeof b === 'number' ? 0 : 1;
  if (ta !== tb) return ta - tb;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/**
 * Builds a {@link KvBackend} over plain Maps. Values are structured-cloned on the way in and out,
 * mirroring IndexedDB copy semantics so callers can never mutate stored state by reference.
 */
export function createMemoryBackend(): KvBackend {
  const stores = new Map<StoreName, Map<IDBValidKey, unknown>>();
  const storeOf = (name: StoreName): Map<IDBValidKey, unknown> => {
    let s = stores.get(name);
    if (!s) {
      s = new Map();
      stores.set(name, s);
    }
    return s;
  };
  return {
    async get(store, key) {
      return clone(storeOf(store).get(key));
    },
    async entries(store) {
      return [...storeOf(store).entries()]
        .sort(([a], [b]) => compareKeys(a, b))
        .map(([key, value]) => ({ key, value: clone(value) }));
    },
    async put(store, key, value) {
      storeOf(store).set(key, clone(value));
    },
    async delete(store, key) {
      storeOf(store).delete(key);
    },
    async update<R>(store: StoreName, key: IDBValidKey, compute: (raw: unknown) => UpdateStep<R>): Promise<R> {
      const s = storeOf(store);
      const step = compute(clone(s.get(key)));
      if ('write' in step) s.set(key, clone(step.write));
      return step.result;
    },
  };
}

/**
 * Creates session-only repositories (lost on reload). Same semantics as the IndexedDB version.
 *
 * @param opts.backend Optional pre-built backend (tests use it to inject raw records).
 * @param opts.warn    Optional logger for corrupt-record warnings (defaults to console.warn).
 */
export function createMemoryRepositories(opts: { backend?: KvBackend; warn?: WarnFn } = {}): Repositories {
  return createRepositoriesFromBackend(opts.backend ?? createMemoryBackend(), 'session', opts.warn);
}
