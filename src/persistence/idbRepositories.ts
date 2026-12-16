/** IndexedDB-backed repositories (mode 'persistent'). */
import type { StoreName } from './migrations';
import { requestToPromise, transactionDone } from './db';
import { createRepositoriesFromBackend, type KvBackend, type StoredEntry, type UpdateStep, type WarnFn } from './repositoryCore';
import type { Repositories } from './types';

function putRaw(store: IDBObjectStore, key: IDBValidKey, value: unknown): IDBRequest<IDBValidKey> {
  // Out-of-line stores (settings, meta) need the explicit key; keyPath stores must not get one.
  return store.keyPath === null ? store.put(value, key) : store.put(value);
}

/** Builds a {@link KvBackend} over an open database. Every operation is its own transaction. */
export function createIdbBackend(db: IDBDatabase): KvBackend {
  return {
    async get(store, key) {
      const tx = db.transaction(store, 'readonly');
      return requestToPromise(tx.objectStore(store).get(key));
    },
    async entries(store) {
      const tx = db.transaction(store, 'readonly');
      const os = tx.objectStore(store);
      // Same transaction → keys and values are a consistent snapshot in the same (key) order.
      const [keys, values] = await Promise.all([requestToPromise(os.getAllKeys()), requestToPromise(os.getAll())]);
      return keys.map((key, i): StoredEntry => ({ key, value: values[i] }));
    },
    async put(store, key, value) {
      const tx = db.transaction(store, 'readwrite');
      putRaw(tx.objectStore(store), key, value);
      await transactionDone(tx);
    },
    async delete(store, key) {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      await transactionDone(tx);
    },
    update<R>(store: StoreName, key: IDBValidKey, compute: (raw: unknown) => UpdateStep<R>): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(store, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        const os = tx.objectStore(store);
        let step: UpdateStep<R> | null = null;
        let failure: unknown = null;
        const request = os.get(key);
        // Write synchronously inside the success callback so the transaction is still active.
        request.onsuccess = () => {
          try {
            step = compute(request.result);
            if ('write' in step) putRaw(os, key, step.write);
          } catch (err) {
            failure = err;
            tx.abort();
          }
        };
        tx.oncomplete = () => {
          if (step) resolve(step.result);
          else reject(failure ?? new Error('IndexedDB update produced no result'));
        };
        const fail = () => reject(failure ?? tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'));
        tx.onerror = fail;
        tx.onabort = fail;
      });
    },
  };
}

/**
 * Creates repositories persisted in IndexedDB. Corrupt records are skipped (warned once) and never
 * deleted; see docs/adr/0006-local-storage-and-migrations.md.
 *
 * @param db   An open database from {@link openDatabase}.
 * @param warn Optional logger for corrupt-record warnings (defaults to console.warn).
 */
export function createIdbRepositories(db: IDBDatabase, warn?: WarnFn): Repositories {
  return createRepositoriesFromBackend(createIdbBackend(db), 'persistent', warn);
}
