import { IDBFactory } from 'fake-indexeddb';
import {
  openDatabase,
  readCatalogVersionSeen,
  requestToPromise,
  transactionDone,
  writeCatalogVersionSeen,
} from './db';
import { MIGRATIONS, STORES, type Migration } from './migrations';

/** A test-only step after the real registry (v1 stores, v2 world). */
const NEXT = MIGRATIONS.length + 1;
const V2_NOOP: Migration = { version: NEXT, description: 'test: no-op', upgrade: () => undefined };

describe('openDatabase', () => {
  it('rejects when no IndexedDB factory exists', async () => {
    const original = globalThis.indexedDB;
    vi.stubGlobal('indexedDB', undefined);
    try {
      await expect(openDatabase()).rejects.toThrow(/not available/);
    } finally {
      vi.stubGlobal('indexedDB', original);
      vi.unstubAllGlobals();
    }
  });

  it('rejects when open throws synchronously (e.g. SecurityError)', async () => {
    const factory = {
      open: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    } as unknown as IDBFactory;
    await expect(openDatabase({ indexedDB: factory })).rejects.toMatchObject({ name: 'SecurityError' });
  });

  it('rejects when opening an older version than stored', async () => {
    const factory = new IDBFactory();
    (await openDatabase({ indexedDB: factory, migrations: [...MIGRATIONS, V2_NOOP] })).close();
    await expect(openDatabase({ indexedDB: factory, version: 1 })).rejects.toBeTruthy();
  });

  it('closes itself on versionchange so a newer tab can upgrade, and notifies', async () => {
    const factory = new IDBFactory();
    const onVersionChange = vi.fn();
    const old = await openDatabase({ indexedDB: factory, onVersionChange });
    const onBlocked = vi.fn();
    const upgraded = await openDatabase({ indexedDB: factory, migrations: [...MIGRATIONS, V2_NOOP], onBlocked });
    expect(upgraded.version).toBe(NEXT);
    expect(onVersionChange).toHaveBeenCalledTimes(1);
    expect(onBlocked).not.toHaveBeenCalled();
    expect(() => old.transaction(STORES.meta)).toThrow();
    upgraded.close();
  });

  it('reports blocked while a foreign connection stays open, then completes once it closes', async () => {
    const factory = new IDBFactory();
    const foreign = await openDatabase({ indexedDB: factory });
    foreign.onversionchange = null; // simulate an old tab that ignores versionchange
    const onBlocked = vi.fn();
    const pending = openDatabase({ indexedDB: factory, migrations: [...MIGRATIONS, V2_NOOP], onBlocked });
    await vi.waitFor(() => expect(onBlocked).toHaveBeenCalled());
    foreign.close();
    const db = await pending;
    expect(db.version).toBe(NEXT);
    db.close();
  });
});

describe('promise helpers and meta', () => {
  it('requestToPromise and transactionDone resolve and reject', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    const tx = db.transaction(STORES.markers, 'readwrite');
    const key = await requestToPromise(tx.objectStore(STORES.markers).add({ id: 'first-sound', awardedAt: 'x' }));
    expect(key).toBe('first-sound');
    await transactionDone(tx);

    const dup = db.transaction(STORES.markers, 'readwrite');
    const req = dup.objectStore(STORES.markers).add({ id: 'first-sound', awardedAt: 'y' });
    await expect(requestToPromise(req)).rejects.toBeTruthy();
    await expect(transactionDone(dup)).rejects.toBeTruthy();
    db.close();
  });

  it('stores the catalog version seen separately from the schema version', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    expect(await readCatalogVersionSeen(db)).toBeNull();
    await writeCatalogVersionSeen(db, 7);
    expect(await readCatalogVersionSeen(db)).toBe(7);
    db.close();
  });
});
