/** Browser storage-durability helpers (docs/ARCHITECTURE.md "Privacy and reliability"). */

interface PersistCapableNavigator {
  storage?: { persist?: () => Promise<boolean> };
}

/**
 * Asks the browser to keep this origin's storage (IndexedDB) from being evicted under storage
 * pressure. Resolves true only when the browser grants it; resolves false when the API is missing
 * (older Safari, non-secure contexts, tests), the browser declines, or the call throws or rejects.
 * Never rejects, so callers may fire and forget.
 *
 * @param nav Navigator to use (defaults to `globalThis.navigator`); tests pass a stub.
 */
export async function requestPersistentStorage(nav?: PersistCapableNavigator | null): Promise<boolean> {
  try {
    const target = nav === undefined ? (globalThis as { navigator?: PersistCapableNavigator }).navigator : nav;
    const storage = target?.storage;
    const persist = storage?.persist;
    if (typeof persist !== 'function') return false;
    return (await persist.call(storage)) === true;
  } catch {
    return false;
  }
}
