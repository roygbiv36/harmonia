import { requestPersistentStorage } from './index';

describe('requestPersistentStorage', () => {
  it('returns true when the browser grants persistence', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    expect(await requestPersistentStorage({ storage: { persist } })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('calls persist with the StorageManager as `this`', async () => {
    const storage = {
      granted: true,
      persist(this: { granted: boolean }) {
        return Promise.resolve(this.granted);
      },
    };
    expect(await requestPersistentStorage({ storage })).toBe(true);
  });

  it('returns false when the browser declines', async () => {
    expect(await requestPersistentStorage({ storage: { persist: () => Promise.resolve(false) } })).toBe(false);
  });

  it.each([
    ['no navigator', null],
    ['no StorageManager', {}],
    ['no persist method', { storage: {} }],
  ])('returns false when unsupported (%s)', async (_label, nav) => {
    expect(await requestPersistentStorage(nav)).toBe(false);
  });

  it('returns false when persist throws or rejects', async () => {
    const throws = () => {
      throw new DOMException('nope', 'SecurityError');
    };
    expect(await requestPersistentStorage({ storage: { persist: throws } })).toBe(false);
    expect(await requestPersistentStorage({ storage: { persist: () => Promise.reject(new Error('x')) } })).toBe(false);
  });

  it('returns false for a non-boolean result', async () => {
    const odd = () => Promise.resolve('yes' as unknown as boolean);
    expect(await requestPersistentStorage({ storage: { persist: odd } })).toBe(false);
  });

  it('uses the global navigator by default and never rejects', async () => {
    await expect(requestPersistentStorage()).resolves.toEqual(expect.any(Boolean));
  });

  it('uses navigator.storage.persist from the global navigator when present', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'storage');
    Object.defineProperty(globalThis.navigator, 'storage', { configurable: true, value: { persist } });
    try {
      expect(await requestPersistentStorage()).toBe(true);
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      if (original) Object.defineProperty(globalThis.navigator, 'storage', original);
      else delete (globalThis.navigator as { storage?: unknown }).storage;
    }
  });
});
