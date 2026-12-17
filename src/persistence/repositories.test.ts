import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, readCatalogVersionSeen, requestToPromise, transactionDone, writeCatalogVersionSeen } from './db';
import { createIdbRepositories } from './idbRepositories';
import { createMemoryBackend, createMemoryRepositories } from './memoryRepositories';
import { STORES } from './migrations';
import { defineRepositoryContract, makeSequence, type RepositoryHarness } from './testing/repositoryContract';

async function makeIdbHarness(): Promise<RepositoryHarness> {
  const factory = new IDBFactory();
  const warn = vi.fn();
  let db = await openDatabase({ indexedDB: factory });
  const harness: RepositoryHarness = {
    repos: createIdbRepositories(db, warn),
    async reopen() {
      db.close();
      db = await openDatabase({ indexedDB: factory });
      return createIdbRepositories(db, warn);
    },
    async inject(store, key, raw) {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      if (os.keyPath === null) os.put(raw, key);
      else os.put(raw);
      await transactionDone(tx);
    },
    async peek(store, key) {
      return requestToPromise(db.transaction(store, 'readonly').objectStore(store).get(key));
    },
    warn,
    async dispose() {
      db.close();
    },
  };
  return harness;
}

async function makeMemoryHarness(): Promise<RepositoryHarness> {
  const backend = createMemoryBackend();
  const warn = vi.fn();
  return {
    repos: createMemoryRepositories({ backend, warn }),
    async reopen() {
      return createMemoryRepositories({ backend, warn });
    },
    inject: (store, key, raw) => backend.put(store, key, raw),
    peek: (store, key) => backend.get(store, key),
    warn,
    async dispose() {},
  };
}

defineRepositoryContract('IndexedDB', 'persistent', makeIdbHarness);
defineRepositoryContract('memory', 'session', makeMemoryHarness);

describe('IndexedDB repositories specifics', () => {
  it('logs corrupt records through console.warn by default, once per record', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    const tx = db.transaction(STORES.sequences, 'readwrite');
    tx.objectStore(STORES.sequences).put({ id: 'bad', entries: null });
    tx.objectStore(STORES.sequences).put(makeSequence('ok', '2026-01-01T00:00:00.000Z'));
    await transactionDone(tx);
    const repos = createIdbRepositories(db);
    expect((await repos.sequences.list()).map((s) => s.id)).toEqual(['ok']);
    await repos.sequences.list();
    expect(spy).toHaveBeenCalledTimes(1);
    db.close();
  });

  it('data is isolated between factories and survives closing the connection', async () => {
    const factory = new IDBFactory();
    const db1 = await openDatabase({ indexedDB: factory });
    await createIdbRepositories(db1).progress.awardMarker('first-sound', '2026-01-01T00:00:00.000Z');
    db1.close();
    const db2 = await openDatabase({ indexedDB: factory });
    expect(await createIdbRepositories(db2).progress.listMarkers()).toHaveLength(1);
    db2.close();
    const other = await openDatabase({ indexedDB: new IDBFactory() });
    expect(await createIdbRepositories(other).progress.listMarkers()).toHaveLength(0);
    other.close();
  });

  it('meta.catalogVersionSeen shares its key with the low-level db helpers', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    const repos = createIdbRepositories(db);
    await writeCatalogVersionSeen(db, 4);
    expect(await repos.meta.getCatalogVersionSeen()).toBe(4);
    await repos.meta.setCatalogVersionSeen(6);
    expect(await readCatalogVersionSeen(db)).toBe(6);
    db.close();
  });

  it('settings live under the single key "app"', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    await createIdbRepositories(db).settings.update({ muted: true });
    const keys = await requestToPromise(db.transaction(STORES.settings).objectStore(STORES.settings).getAllKeys());
    expect(keys).toEqual(['app']);
    db.close();
  });
});
