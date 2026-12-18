/**
 * The personal model and own-guitar voice as the UI sees them (docs/adr/0019-personal-model-and-voice.md): loading
 * them from this device's storage into the session registries, the switches and deletions, and a hook with the
 * current state for Settings and the overlay. Storage is src/persistence/personal.ts (IndexedDB, on this device only).
 */
import { useEffect, useState } from 'react';
import {
  getActivePersonalModel,
  isPersonalModel,
  onActivePersonalModel,
  setActivePersonalModel,
  type PersonalModel,
} from '../../audio/listen/personal';
import {
  getPersonalVoiceBank,
  isPersonalVoiceEnabled,
  onPersonalVoiceChange,
  PersonalVoiceBank,
  setPersonalVoiceBank,
  setPersonalVoiceEnabled,
  type PersonalVoiceRoot,
} from '../../audio/voice/personal';
import { getPersonalStore, PERSONAL_DB_NAME, PERSONAL_META_KEYS, type PersonalStore, type PersonalUsage } from '../../persistence/personal';

function isVoiceRoot(r: unknown): r is PersonalVoiceRoot {
  const x = r as Partial<PersonalVoiceRoot> | null;
  return !!x && typeof x.midi === 'number' && typeof x.sampleRate === 'number' && !!x.pcm && typeof x.pcm.length === 'number';
}

/** Load the stored model, voice and switch into the session. Never rejects. */
export async function loadPersonal(store: PersonalStore): Promise<void> {
  try {
    const [model, roots, enabled] = await Promise.all([store.loadModel(), store.listVoiceRoots(), store.getMeta(PERSONAL_META_KEYS.voiceEnabled)]);
    setActivePersonalModel(isPersonalModel(model) ? model : null);
    const valid = roots.filter(isVoiceRoot);
    setPersonalVoiceBank(valid.length ? new PersonalVoiceBank(valid) : null);
    setPersonalVoiceEnabled(enabled === true && valid.length > 0);
  } catch {
    // Storage unreadable: the general engine and the Martin voice stay in use.
  }
}

/**
 * Start-up hook (src/main.tsx): if this device has a personal database, load it. Does not create the database for
 * people who never calibrated (when the browser can tell us; otherwise opening creates an empty one).
 */
export async function bootstrapPersonal(): Promise<void> {
  try {
    const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!idb) return;
    if (typeof idb.databases === 'function') {
      const dbs = await idb.databases();
      if (!dbs.some((d) => d.name === PERSONAL_DB_NAME)) return;
    }
    await loadPersonal(await getPersonalStore());
  } catch {
    /* never block start-up */
  }
}

export async function setVoiceEnabled(on: boolean, store?: PersonalStore): Promise<void> {
  const s = store ?? (await getPersonalStore());
  const enabled = on && (getPersonalVoiceBank()?.size ?? 0) > 0;
  setPersonalVoiceEnabled(enabled);
  await s.setMeta(PERSONAL_META_KEYS.voiceEnabled, enabled);
}

/** Delete the personal chord model: listening returns to the general engine. The calibration strums stay. */
export async function deletePersonalModel(store?: PersonalStore): Promise<void> {
  const s = store ?? (await getPersonalStore());
  setActivePersonalModel(null);
  await s.deleteModel();
}

/** Delete the own-guitar voice: playback returns to the Martin samples. */
export async function deletePersonalVoice(store?: PersonalStore): Promise<void> {
  const s = store ?? (await getPersonalStore());
  setPersonalVoiceEnabled(false);
  setPersonalVoiceBank(null);
  await s.deleteVoice();
}

/** Delete everything personal: strums, model, voice recordings and progress. */
export async function deleteAllPersonal(store?: PersonalStore): Promise<void> {
  const s = store ?? (await getPersonalStore());
  setActivePersonalModel(null);
  setPersonalVoiceEnabled(false);
  setPersonalVoiceBank(null);
  await s.deleteAll();
}

export interface PersonalSnapshot {
  model: PersonalModel | null;
  voiceRoots: number;
  voiceEnabled: boolean;
  usage: PersonalUsage | null;
  storageMode: 'indexeddb' | 'memory' | null;
}

/** Live state for Settings and the overlay (re-reads usage whenever the model or voice changes). */
export function usePersonalSnapshot(store?: PersonalStore): PersonalSnapshot {
  const read = (): Omit<PersonalSnapshot, 'usage' | 'storageMode'> => ({
    model: getActivePersonalModel(),
    voiceRoots: getPersonalVoiceBank()?.size ?? 0,
    voiceEnabled: isPersonalVoiceEnabled(),
  });
  const [snap, setSnap] = useState(read);
  const [usage, setUsage] = useState<PersonalUsage | null>(null);
  const [mode, setMode] = useState<'indexeddb' | 'memory' | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = (): void => {
      setSnap(read());
      setTick((t) => t + 1);
    };
    const a = onActivePersonalModel(bump);
    const b = onPersonalVoiceChange(bump);
    return () => {
      a();
      b();
    };
  }, []);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const s = store ?? (await getPersonalStore());
        const u = await s.usage();
        if (live) {
          setUsage(u);
          setMode(s.mode);
        }
      } catch {
        /* usage unknown */
      }
    })();
    return () => {
      live = false;
    };
  }, [store, tick]);
  return { ...snap, usage, storageMode: mode };
}

/** "1.2 MB" / "350 KB". */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}
