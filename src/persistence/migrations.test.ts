import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, readMeta, requestToPromise } from './db';
import { createIdbRepositories } from './idbRepositories';
import { META_KEYS, MIGRATIONS, STORES, runMigrations, validateMigrations, type Migration } from './migrations';
import { makeSequence } from './testing/repositoryContract';

const AT = '2026-04-01T09:00:00.000Z';

/** Test-only v2: adds a `name` index and transforms every sequence record in place. */
const V2_ADD_NAME_INDEX: Migration = {
  version: 2,
  description: 'test: index sequences by name and stamp records',
  upgrade(_db, tx, oldVersion) {
    const store = tx.objectStore(STORES.sequences);
    store.createIndex('name', 'name', { unique: false });
    if (oldVersion < 1) return;
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      cursor.update({ ...(cursor.value as object), migratedBy: 'v2' });
      cursor.continue();
    };
  },
};

describe('migration registry', () => {
  it('v1 is registered and the registry validates', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual([1]);
    expect(() => validateMigrations(MIGRATIONS)).not.toThrow();
  });

  it('rejects duplicate, missing and invalid versions', () => {
    const step = (version: number): Migration => ({ version, description: '', upgrade: () => undefined });
    expect(() => validateMigrations([step(1), step(1)])).toThrow(/Duplicate/);
    expect(() => validateMigrations([step(1), step(3)])).toThrow(/Missing/);
    expect(() => validateMigrations([step(0)])).toThrow(/Invalid/);
    expect(() => validateMigrations([step(1.5)])).toThrow(/Invalid/);
  });

  it('runMigrations applies only pending steps, in ascending order', () => {
    const calls: string[] = [];
    const step = (version: number): Migration => ({
      version,
      description: `v${version}`,
      upgrade: (_db, _tx, old) => calls.push(`v${version} from ${old}`),
    });
    const fakeDb = { objectStoreNames: { contains: () => false } } as unknown as IDBDatabase;
    runMigrations(fakeDb, {} as IDBTransaction, 1, 3, [step(3), step(1), step(2)]);
    expect(calls).toEqual(['v2 from 1', 'v3 from 1']);
    expect(() => runMigrations(fakeDb, {} as IDBTransaction, 0, 4, [step(1)])).toThrow(/No migration/);
  });
});

describe('IndexedDB migrations', () => {
  it('fresh v1 creates every store with the documented key paths and records schemaVersion', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory() });
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual(
      ['exerciseProgress', 'markers', 'meta', 'noteProgress', 'sequences', 'settings', 'shapeProgress'].sort(),
    );
    const tx = db.transaction([...db.objectStoreNames], 'readonly');
    expect(tx.objectStore('settings').keyPath).toBeNull();
    expect(tx.objectStore('meta').keyPath).toBeNull();
    expect(tx.objectStore('sequences').keyPath).toBe('id');
    expect([...tx.objectStore('sequences').indexNames]).toEqual(['updatedAt']);
    expect(tx.objectStore('exerciseProgress').keyPath).toBe('exerciseId');
    expect(tx.objectStore('shapeProgress').keyPath).toBe('voicingId');
    expect(tx.objectStore('noteProgress').keyPath).toBe('midi');
    expect(tx.objectStore('markers').keyPath).toBe('id');
    expect(await readMeta(db, META_KEYS.schemaVersion)).toBe(1);
    db.close();
  });

  it('upgrading v1 → v2 adds an index, transforms records and preserves all existing data', async () => {
    const factory = new IDBFactory();
    const v1 = await openDatabase({ indexedDB: factory });
    const repos1 = createIdbRepositories(v1);
    const seq = makeSequence('phrase', AT, ['g-open', 'gb-open', 'em-open']);
    await repos1.sequences.save(seq);
    await repos1.settings.update({ tempo: 96, handedness: 'left' });
    await repos1.progress.completeExercise('lesson-1', 1, 'self-report', AT);
    await repos1.progress.recordShapeOutcome('em-open', 'got-it', AT);
    await repos1.progress.recordNoteMatch(40, AT);
    await repos1.progress.awardMarker('first-sound', AT);
    v1.close();

    const v2 = await openDatabase({ indexedDB: factory, migrations: [...MIGRATIONS, V2_ADD_NAME_INDEX] });
    expect(v2.version).toBe(2);
    expect(await readMeta(v2, META_KEYS.schemaVersion)).toBe(2);
    const store = v2.transaction(STORES.sequences).objectStore(STORES.sequences);
    expect([...store.indexNames].sort()).toEqual(['name', 'updatedAt']);
    const byName = await requestToPromise(store.index('name').get(seq.name));
    expect(byName).toEqual({ ...seq, migratedBy: 'v2' });

    const repos2 = createIdbRepositories(v2);
    const loaded = await repos2.sequences.get('phrase');
    expect(loaded?.entries.map((e) => e.voicingId)).toEqual(['g-open', 'gb-open', 'em-open']);
    expect(await repos2.settings.get()).toMatchObject({ tempo: 96, handedness: 'left' });
    expect(await repos2.progress.getExercise('lesson-1')).toMatchObject({ completedAt: AT, evidence: 'self-report' });
    expect(await repos2.progress.getShape('em-open')).toMatchObject({ comfortable: true, attempts: 1 });
    expect(await repos2.progress.listNoteExercises()).toEqual([{ midi: 40, detectedMatches: 1, lastMatchedAt: AT }]);
    expect(await repos2.progress.awardMarker('first-sound', AT)).toBe(false);
    v2.close();
  });

  it('a fresh install at v2 runs v1 then v2', async () => {
    const db = await openDatabase({ indexedDB: new IDBFactory(), migrations: [...MIGRATIONS, V2_ADD_NAME_INDEX] });
    expect(db.version).toBe(2);
    expect([...db.transaction(STORES.sequences).objectStore(STORES.sequences).indexNames].sort()).toEqual([
      'name',
      'updatedAt',
    ]);
    db.close();
  });

  it('a failing migration aborts the upgrade and leaves v1 data and version intact', async () => {
    const factory = new IDBFactory();
    const v1 = await openDatabase({ indexedDB: factory });
    await createIdbRepositories(v1).sequences.save(makeSequence('keep', AT));
    v1.close();

    const broken: Migration = {
      version: 2,
      description: 'test: throws midway',
      upgrade(_db, tx) {
        tx.objectStore(STORES.sequences).clear();
        throw new Error('boom');
      },
    };
    await expect(openDatabase({ indexedDB: factory, migrations: [...MIGRATIONS, broken] })).rejects.toThrow('boom');

    const again = await openDatabase({ indexedDB: factory });
    expect(again.version).toBe(1);
    expect(await createIdbRepositories(again).sequences.get('keep')).not.toBeNull();
    again.close();
  });
});
