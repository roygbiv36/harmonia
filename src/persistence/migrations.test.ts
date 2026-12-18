import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, readMeta, requestToPromise } from './db';
import { createIdbRepositories } from './idbRepositories';
import { META_KEYS, MIGRATIONS, STORES, runMigrations, validateMigrations, type Migration } from './migrations';
import { makeSequence } from './testing/repositoryContract';

const AT = '2026-04-01T09:00:00.000Z';

/** The released v1 step alone (the framework tests below upgrade it with test-only steps). */
const V1 = MIGRATIONS.slice(0, 1);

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
  it('v1 and v2 are registered and the registry validates', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual([1, 2]);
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
    const db = await openDatabase({ indexedDB: new IDBFactory(), migrations: V1, version: 1 });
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
    const v1 = await openDatabase({ indexedDB: factory, migrations: V1, version: 1 });
    const repos1 = createIdbRepositories(v1);
    const seq = makeSequence('phrase', AT, ['g-open', 'gb-open', 'em-open']);
    await repos1.sequences.save(seq);
    await repos1.settings.update({ tempo: 96, handedness: 'left' });
    await repos1.progress.completeExercise('lesson-1', 1, 'self-report', AT);
    await repos1.progress.recordShapeOutcome('em-open', 'got-it', AT);
    await repos1.progress.recordNoteMatch(40, AT);
    await repos1.progress.awardMarker('first-sound', AT);
    v1.close();

    const v2 = await openDatabase({ indexedDB: factory, migrations: [...V1, V2_ADD_NAME_INDEX] });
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
    const db = await openDatabase({ indexedDB: new IDBFactory(), migrations: [...V1, V2_ADD_NAME_INDEX] });
    expect(db.version).toBe(2);
    expect([...db.transaction(STORES.sequences).objectStore(STORES.sequences).indexNames].sort()).toEqual([
      'name',
      'updatedAt',
    ]);
    db.close();
  });

  it('a failing migration aborts the upgrade and leaves v1 data and version intact', async () => {
    const factory = new IDBFactory();
    const v1 = await openDatabase({ indexedDB: factory, migrations: V1, version: 1 });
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
    await expect(openDatabase({ indexedDB: factory, migrations: [...V1, broken] })).rejects.toThrow('boom');

    const again = await openDatabase({ indexedDB: factory, migrations: V1, version: 1 });
    expect(again.version).toBe(1);
    expect(await createIdbRepositories(again).sequences.get('keep')).not.toBeNull();
    again.close();
  });

  it('the real v2 adds the world store and keeps every v1 record (saved phrases, settings, progress)', async () => {
    const factory = new IDBFactory();
    const v1 = await openDatabase({ indexedDB: factory, migrations: V1, version: 1 });
    const repos1 = createIdbRepositories(v1);
    const seq = makeSequence('kept-phrase', AT, ['em-open', 'em7-open', 'g-open']);
    await repos1.sequences.save(seq);
    await repos1.settings.update({ onboardingDone: true, tempo: 72 });
    await repos1.progress.completeExercise('d1-first-sound', 1, 'self-report', AT);
    await repos1.progress.recordShapeHeard('em-open', AT);
    v1.close();

    const v2 = await openDatabase({ indexedDB: factory });
    expect(v2.version).toBe(2);
    expect(await readMeta(v2, META_KEYS.schemaVersion)).toBe(2);
    expect([...v2.objectStoreNames]).toContain(STORES.world);
    expect(v2.transaction(STORES.world).objectStore(STORES.world).keyPath).toBeNull();
    const repos2 = createIdbRepositories(v2);
    expect(await repos2.sequences.get('kept-phrase')).toEqual(seq);
    expect(await repos2.settings.get()).toMatchObject({ onboardingDone: true, tempo: 72 });
    expect(await repos2.progress.getExercise('d1-first-sound')).toMatchObject({ completedAt: AT, evidence: 'self-report' });
    expect(await repos2.progress.getShape('em-open')).toMatchObject({ heardMatches: 1 });
    // No world yet: the app seeds it from the kept progress on first load (src/game/persist.ts seedWorld).
    expect(await repos2.world.get()).toBeNull();
    await repos2.world.save({ version: 1, introDone: true });
    expect(await repos2.world.get()).toEqual({ version: 1, introDone: true });
    v2.close();
  });
});
