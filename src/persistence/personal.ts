/**
 * On-device storage for the personal chord model and the own-guitar voice (docs/adr/0019-personal-model-and-voice.md).
 *
 * A SEPARATE IndexedDB database, `harmonia-personal`, with its own migration registry (opened through the same
 * openDatabase as the app's database, ADR 0006):
 * - the app's `harmonia` schema and its migrations stay exactly as they are (and the game agents own them);
 * - the voice PCM (a few MB) never enters the app's export/transfer or its start-up reads;
 * - "Delete all recordings" can remove everything personal in one step without touching progress.
 *
 * Stores (v1):
 *   examples  calibration strums: feature vectors (77 numbers) + label + time. No audio.
 *   models    the trained model (key 'current').
 *   voice     own-guitar roots: 16-bit PCM + tuning + gain (keyPath 'midi').
 *   meta      calibration progress, the "play with my guitar's sound" switch.
 * Nothing here is ever uploaded; Harmonia has no network code for it.
 */
import { openDatabase, requestToPromise, transactionDone } from './db';
import type { Migration } from './migrations';

export const PERSONAL_DB_NAME = 'harmonia-personal';

export const PERSONAL_STORES = {
  examples: 'examples',
  models: 'models',
  voice: 'voice',
  meta: 'meta',
} as const;

export const CURRENT_MODEL_KEY = 'current';

export const PERSONAL_META_KEYS = {
  schemaVersion: 'schemaVersion',
  /** CalibrationProgress (step index, plan options). */
  calibration: 'calibration',
  /** boolean: play with my guitar's sound. */
  voiceEnabled: 'voiceEnabled',
} as const;

/** The personal database's own registry. Append steps; never edit a released one. */
export const PERSONAL_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: 'Create the personal model and own-guitar voice stores (ADR 0019)',
    upgrade(db) {
      const examples = db.createObjectStore(PERSONAL_STORES.examples, { keyPath: 'id', autoIncrement: true });
      examples.createIndex('label', 'label', { unique: false });
      db.createObjectStore(PERSONAL_STORES.models); // out-of-line key: CURRENT_MODEL_KEY
      db.createObjectStore(PERSONAL_STORES.voice, { keyPath: 'midi' });
      db.createObjectStore(PERSONAL_STORES.meta); // out-of-line keys: PERSONAL_META_KEYS
    },
  },
];

export interface StoredExample {
  id?: number;
  /** Voicing id or 'other'. */
  label: string;
  features: number[];
  /** Calibration step kind ('chord' | 'muted' | 'wrong'). */
  kind: string;
  createdAt: string;
}

/** Resumable calibration progress. */
export interface CalibrationProgress {
  all: boolean;
  strumsPerChord: number;
  /** Index of the step in progress. */
  step: number;
  updatedAt: string;
}

export interface PersonalUsage {
  examples: number;
  exampleBytes: number;
  modelBytes: number;
  voiceRoots: number;
  voiceBytes: number;
  totalBytes: number;
}

/** Storage for everything personal. All methods reject only on storage failure. */
export interface PersonalStore {
  readonly mode: 'indexeddb' | 'memory';
  addExample(e: Omit<StoredExample, 'id'>): Promise<number>;
  listExamples(): Promise<StoredExample[]>;
  deleteExample(id: number): Promise<void>;
  clearExamples(): Promise<void>;
  saveModel(model: unknown): Promise<void>;
  loadModel(): Promise<unknown>;
  deleteModel(): Promise<void>;
  putVoiceRoot(root: { midi: number } & Record<string, unknown>): Promise<void>;
  listVoiceRoots(): Promise<unknown[]>;
  deleteVoiceRoot(midi: number): Promise<void>;
  deleteVoice(): Promise<void>;
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
  usage(): Promise<PersonalUsage>;
  /** Delete every example, the model, the voice and the progress. */
  deleteAll(): Promise<void>;
  close(): void;
}

/** Rough stored size of a value: typed arrays by byteLength, numbers as 8 bytes, strings by length. */
export function approxBytes(v: unknown, depth = 0): number {
  if (v === null || v === undefined || depth > 8) return 0;
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (v instanceof ArrayBuffer) return v.byteLength;
  if (typeof v === 'number') return 8;
  if (typeof v === 'boolean') return 1;
  if (typeof v === 'string') return v.length * 2;
  if (Array.isArray(v)) return v.reduce<number>((s, x) => s + approxBytes(x, depth + 1), 0);
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).reduce((s, [k, x]) => s + k.length * 2 + approxBytes(x, depth + 1), 0);
  return 0;
}

function summarise(examples: unknown[], model: unknown, voice: unknown[]): PersonalUsage {
  const exampleBytes = approxBytes(examples);
  const modelBytes = approxBytes(model);
  const voiceBytes = approxBytes(voice);
  return { examples: examples.length, exampleBytes, modelBytes, voiceRoots: voice.length, voiceBytes, totalBytes: exampleBytes + modelBytes + voiceBytes };
}

/** In-memory store: tests, and browsers without IndexedDB (nothing survives a reload; the UI says so). */
export function createMemoryPersonalStore(): PersonalStore {
  let nextId = 1;
  const examples = new Map<number, StoredExample>();
  let model: unknown = undefined;
  const voice = new Map<number, unknown>();
  const meta = new Map<string, unknown>();
  const clone = <T,>(v: T): T => (typeof structuredClone === 'function' ? structuredClone(v) : v);
  return {
    mode: 'memory',
    async addExample(e) {
      const id = nextId++;
      examples.set(id, { ...clone(e), id });
      return id;
    },
    async listExamples() {
      return [...examples.values()].map(clone);
    },
    async deleteExample(id) {
      examples.delete(id);
    },
    async clearExamples() {
      examples.clear();
    },
    async saveModel(m) {
      model = clone(m);
    },
    async loadModel() {
      return clone(model);
    },
    async deleteModel() {
      model = undefined;
    },
    async putVoiceRoot(r) {
      voice.set(r.midi, clone(r));
    },
    async listVoiceRoots() {
      return [...voice.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => clone(v));
    },
    async deleteVoiceRoot(midi) {
      voice.delete(midi);
    },
    async deleteVoice() {
      voice.clear();
      meta.delete(PERSONAL_META_KEYS.voiceEnabled);
    },
    async getMeta(k) {
      return clone(meta.get(k));
    },
    async setMeta(k, v) {
      meta.set(k, clone(v));
    },
    async usage() {
      return summarise([...examples.values()], model, [...voice.values()]);
    },
    async deleteAll() {
      examples.clear();
      model = undefined;
      voice.clear();
      meta.clear();
    },
    close() {},
  };
}

export interface OpenPersonalStoreOptions {
  indexedDB?: IDBFactory | null;
  name?: string;
}

/** IndexedDB-backed store (the database is created on first open). */
export async function openPersonalStore(opts: OpenPersonalStoreOptions = {}): Promise<PersonalStore> {
  const factory = opts.indexedDB === null ? undefined : (opts.indexedDB ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB);
  if (!factory) throw new Error('IndexedDB is not available');
  const db = await openDatabase({
    indexedDB: factory,
    name: opts.name ?? PERSONAL_DB_NAME,
    migrations: PERSONAL_MIGRATIONS,
    version: PERSONAL_MIGRATIONS.length,
  });
  const S = PERSONAL_STORES;
  const read = async <T,>(store: string, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const tx = db.transaction(store, 'readonly');
    return requestToPromise(fn(tx.objectStore(store)));
  };
  const write = async (stores: string | string[], fn: (tx: IDBTransaction) => void): Promise<void> => {
    const tx = db.transaction(stores, 'readwrite');
    fn(tx);
    await transactionDone(tx);
  };
  const store: PersonalStore = {
    mode: 'indexeddb',
    async addExample(e) {
      const tx = db.transaction(S.examples, 'readwrite');
      const key = await requestToPromise(tx.objectStore(S.examples).add({ ...e }));
      await transactionDone(tx);
      return Number(key);
    },
    listExamples: () => read(S.examples, (s) => s.getAll() as IDBRequest<StoredExample[]>),
    deleteExample: (id) => write(S.examples, (tx) => tx.objectStore(S.examples).delete(id)),
    clearExamples: () => write(S.examples, (tx) => tx.objectStore(S.examples).clear()),
    saveModel: (m) => write(S.models, (tx) => tx.objectStore(S.models).put(m, CURRENT_MODEL_KEY)),
    loadModel: () => read(S.models, (s) => s.get(CURRENT_MODEL_KEY)),
    deleteModel: () => write(S.models, (tx) => tx.objectStore(S.models).delete(CURRENT_MODEL_KEY)),
    putVoiceRoot: (r) => write(S.voice, (tx) => tx.objectStore(S.voice).put(r)),
    listVoiceRoots: () => read(S.voice, (s) => s.getAll()),
    deleteVoiceRoot: (midi) => write(S.voice, (tx) => tx.objectStore(S.voice).delete(midi)),
    deleteVoice: () =>
      write([S.voice, S.meta], (tx) => {
        tx.objectStore(S.voice).clear();
        tx.objectStore(S.meta).delete(PERSONAL_META_KEYS.voiceEnabled);
      }),
    getMeta: (k) => read(S.meta, (s) => s.get(k)),
    setMeta: (k, v) => write(S.meta, (tx) => tx.objectStore(S.meta).put(v, k)),
    async usage() {
      const [ex, model, voice] = await Promise.all([store.listExamples(), store.loadModel(), store.listVoiceRoots()]);
      return summarise(ex, model, voice);
    },
    deleteAll: () =>
      write([S.examples, S.models, S.voice, S.meta], (tx) => {
        tx.objectStore(S.examples).clear();
        tx.objectStore(S.models).clear();
        tx.objectStore(S.voice).clear();
        tx.objectStore(S.meta).clear();
        tx.objectStore(S.meta).put(PERSONAL_MIGRATIONS.length, PERSONAL_META_KEYS.schemaVersion);
      }),
    close: () => db.close(),
  };
  return store;
}

let shared: Promise<PersonalStore> | null = null;

/**
 * The app's shared personal store: IndexedDB when it opens, otherwise memory (the UI then says nothing is kept after
 * closing Harmonia). Never rejects.
 */
export function getPersonalStore(): Promise<PersonalStore> {
  shared ??= openPersonalStore().catch(() => createMemoryPersonalStore());
  return shared;
}

/** Tests: forget the shared store. */
export function resetPersonalStoreForTests(store: PersonalStore | null = null): void {
  shared = store ? Promise.resolve(store) : null;
}
