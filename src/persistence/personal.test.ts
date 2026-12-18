import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from './db';
import { MIGRATIONS, STORES } from './migrations';
import {
  approxBytes,
  createMemoryPersonalStore,
  openPersonalStore,
  PERSONAL_DB_NAME,
  PERSONAL_META_KEYS,
  PERSONAL_MIGRATIONS,
  PERSONAL_STORES,
  type PersonalStore,
} from './personal';

const features = Array.from({ length: 77 }, (_, i) => i / 77);

async function contract(store: PersonalStore): Promise<void> {
  const a = await store.addExample({ label: 'em-open', features, kind: 'chord', createdAt: '2026-12-17T00:00:00Z' });
  await store.addExample({ label: 'other', features, kind: 'muted', createdAt: '2026-12-17T00:00:01Z' });
  let list = await store.listExamples();
  expect(list).toHaveLength(2);
  expect(list[0]!.features).toEqual(features);
  await store.deleteExample(a);
  list = await store.listExamples();
  expect(list.map((e) => e.label)).toEqual(['other']);

  const model = { kind: 'harmonia-personal-chord-model', layers: [{ w: [0.5, -0.25], b: [0.1] }], metrics: { heldOut: 26, accuracy: 0.96 } };
  await store.saveModel(model);
  expect(await store.loadModel()).toEqual(model);

  const pcm = new Int16Array([0, 1000, -1000, 32767]);
  await store.putVoiceRoot({ midi: 45, pcm, sampleRate: 48000, tuneCents: -3.2 });
  await store.putVoiceRoot({ midi: 40, pcm, sampleRate: 48000, tuneCents: 1 });
  const roots = (await store.listVoiceRoots()) as { midi: number; pcm: Int16Array }[];
  expect(roots.map((r) => r.midi)).toEqual([40, 45]);
  expect(Array.from(roots[1]!.pcm)).toEqual(Array.from(pcm));
  expect(Object.prototype.toString.call(roots[1]!.pcm)).toBe('[object Int16Array]'); // cross-realm safe

  await store.setMeta(PERSONAL_META_KEYS.voiceEnabled, true);
  expect(await store.getMeta(PERSONAL_META_KEYS.voiceEnabled)).toBe(true);
  const usage = await store.usage();
  expect(usage.examples).toBe(1);
  expect(usage.voiceRoots).toBe(2);
  expect(usage.voiceBytes).toBeGreaterThanOrEqual(16);
  expect(usage.totalBytes).toBe(usage.exampleBytes + usage.modelBytes + usage.voiceBytes);

  // Deleting the voice also turns the switch off; the model stays.
  await store.deleteVoice();
  expect(await store.listVoiceRoots()).toEqual([]);
  expect(await store.getMeta(PERSONAL_META_KEYS.voiceEnabled)).toBeUndefined();
  expect(await store.loadModel()).toEqual(model);
  await store.deleteModel();
  expect(await store.loadModel()).toBeUndefined();

  await store.addExample({ label: 'g-open', features, kind: 'chord', createdAt: 'x' });
  await store.saveModel(model);
  await store.setMeta(PERSONAL_META_KEYS.calibration, { step: 3 });
  await store.deleteAll();
  expect(await store.listExamples()).toEqual([]);
  expect(await store.loadModel()).toBeUndefined();
  expect(await store.getMeta(PERSONAL_META_KEYS.calibration)).toBeUndefined();
}

describe('personal store', () => {
  it('memory store round-trips examples, model, voice and meta', async () => {
    await contract(createMemoryPersonalStore());
  });

  it('IndexedDB store round-trips the same, and survives reopening', async () => {
    const indexedDB = new IDBFactory();
    const store = await openPersonalStore({ indexedDB });
    await contract(store);
    await store.addExample({ label: 'em-open', features, kind: 'chord', createdAt: 'y' });
    await store.saveModel({ v: 1 });
    store.close();
    const again = await openPersonalStore({ indexedDB });
    expect(await again.listExamples()).toHaveLength(1);
    expect(await again.loadModel()).toEqual({ v: 1 });
    again.close();
  });

  it('migration v1 creates the personal stores in their own database and leaves the app database alone', async () => {
    const indexedDB = new IDBFactory();
    const app = await openDatabase({ indexedDB });
    const appStores = [...app.objectStoreNames].sort();
    app.close();
    const store = await openPersonalStore({ indexedDB });
    store.close();
    const personal = await openDatabase({ indexedDB, name: PERSONAL_DB_NAME, migrations: PERSONAL_MIGRATIONS, version: 1 });
    expect([...personal.objectStoreNames].sort()).toEqual(Object.values(PERSONAL_STORES).sort());
    expect(personal.version).toBe(PERSONAL_MIGRATIONS.length);
    const tx = personal.transaction(PERSONAL_STORES.meta, 'readonly');
    const v = await new Promise((r) => {
      const q = tx.objectStore(PERSONAL_STORES.meta).get(PERSONAL_META_KEYS.schemaVersion);
      q.onsuccess = () => r(q.result);
    });
    expect(v).toBe(1);
    personal.close();
    // The app's database still has exactly its own stores at its own version.
    const appAgain = await openDatabase({ indexedDB });
    expect([...appAgain.objectStoreNames].sort()).toEqual(appStores);
    expect(appAgain.version).toBe(MIGRATIONS.length);
    expect(appStores).toContain(STORES.settings);
    appAgain.close();
  });

  it('estimates sizes: typed arrays by bytes', () => {
    expect(approxBytes(new Int16Array(10))).toBe(20);
    expect(approxBytes([1, 2])).toBe(16);
  });
});
