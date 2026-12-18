import { IDBFactory } from 'fake-indexeddb';
import { createRepositories, DEFAULT_SETTINGS, openDatabase } from './index';
import { MIGRATIONS } from './migrations';

describe('createRepositories', () => {
  it('uses IndexedDB (persistent) when available and data survives re-creation', async () => {
    const factory = new IDBFactory();
    const repos = await createRepositories({ indexedDB: factory });
    expect(repos.mode).toBe('persistent');
    await repos.settings.update({ volume: 0.25 });
    const again = await createRepositories({ indexedDB: factory });
    expect((await again.settings.get()).volume).toBe(0.25);
  });

  it('uses the global indexedDB when no factory is given', async () => {
    const repos = await createRepositories({ name: 'harmonia-global-test' });
    expect(repos.mode).toBe('persistent');
  });

  it('falls back to session storage when indexedDB is null', async () => {
    const onFallback = vi.fn();
    const repos = await createRepositories({ indexedDB: null, onFallback });
    expect(repos.mode).toBe('session');
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(await repos.settings.get()).toEqual(DEFAULT_SETTINGS);
    expect(await repos.progress.awardMarker('first-sound', '2026-01-01T00:00:00.000Z')).toBe(true);
  });

  it('falls back when open throws (Safari private mode / SecurityError)', async () => {
    const factory = {
      open: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    } as unknown as IDBFactory;
    const onFallback = vi.fn();
    const repos = await createRepositories({ indexedDB: factory, onFallback });
    expect(repos.mode).toBe('session');
    expect(onFallback.mock.calls[0]?.[0]).toMatchObject({ name: 'SecurityError' });
  });

  it('falls back when the open request errors', async () => {
    const factory = {
      open: () => {
        const req = { error: new DOMException('nope', 'InvalidStateError') } as unknown as IDBOpenDBRequest;
        setTimeout(() => req.onerror?.(new Event('error')), 0);
        return req;
      },
    } as unknown as IDBFactory;
    expect((await createRepositories({ indexedDB: factory })).mode).toBe('session');
  });

  it('falls back when the open never completes within the timeout', async () => {
    const factory = { open: () => ({}) as IDBOpenDBRequest } as unknown as IDBFactory;
    const onFallback = vi.fn();
    const repos = await createRepositories({ indexedDB: factory, timeoutMs: 20, onFallback });
    expect(repos.mode).toBe('session');
    expect(String(onFallback.mock.calls[0]?.[0])).toMatch(/did not open/);
  });

  it('falls back when the open stays queued behind a blocked upgrade past the timeout', async () => {
    const factory = new IDBFactory();
    // An old tab holds a connection and ignores versionchange; a v2 upgrade is therefore blocked,
    // and our open queues behind it until the timeout fires.
    const v2Migrations = [...MIGRATIONS, { version: MIGRATIONS.length + 1, description: 'test', upgrade: () => undefined }];
    const foreign = await openDatabase({ indexedDB: factory, name: 'blocked-test' });
    foreign.onversionchange = null;
    const pendingV2 = openDatabase({ indexedDB: factory, name: 'blocked-test', migrations: v2Migrations });
    const repos = await createRepositories({ indexedDB: factory, name: 'blocked-test', timeoutMs: 30 });
    expect(repos.mode).toBe('session');
    foreign.close();
    const v2 = await pendingV2;
    expect(v2.version).toBe(MIGRATIONS.length + 1);
    v2.close();
  });

  it('falls back when merely reading the global indexedDB throws (sandboxed context)', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    try {
      const onFallback = vi.fn();
      const repos = await createRepositories({ onFallback });
      expect(repos.mode).toBe('session');
      expect(onFallback.mock.calls[0]?.[0]).toMatchObject({ name: 'SecurityError' });
    } finally {
      if (original) Object.defineProperty(globalThis, 'indexedDB', original);
    }
  });

  it('falls back (and closes the connection) when the database opens but writes fail', async () => {
    const real = new IDBFactory();
    let opened: IDBDatabase | null = null;
    const factory = {
      open(name: string, version?: number) {
        const req = real.open(name, version);
        // Registered before openDatabase sets onsuccess, so it runs first.
        req.addEventListener('success', () => {
          opened = req.result;
          opened.transaction = () => {
            throw new DOMException('quota', 'QuotaExceededError');
          };
        });
        return req;
      },
    } as unknown as IDBFactory;
    const onFallback = vi.fn();
    const repos = await createRepositories({ indexedDB: factory, onFallback });
    expect(repos.mode).toBe('session');
    expect(onFallback.mock.calls[0]?.[0]).toMatchObject({ name: 'QuotaExceededError' });
    // The probe connection was closed, so a newer schema can still be installed without blocking.
    const onBlocked = vi.fn();
    const v2 = await openDatabase({
      indexedDB: real,
      migrations: [...MIGRATIONS, { version: MIGRATIONS.length + 1, description: 'test', upgrade: () => undefined }],
      onBlocked,
    });
    expect(onBlocked).not.toHaveBeenCalled();
    expect(opened).not.toBeNull();
    v2.close();
  });

  it('a throwing onFallback listener does not make createRepositories reject', async () => {
    const repos = await createRepositories({
      indexedDB: null,
      onFallback: () => {
        throw new Error('listener bug');
      },
    });
    expect(repos.mode).toBe('session');
  });
});
