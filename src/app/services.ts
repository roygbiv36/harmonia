/** Production wiring of {@link AppServices}. */
import { getAudioEngine } from '../audio';
import { createListener } from '../audio/listen';
import { MicAdapter } from '../audio/mic/micAdapter';
import { ScriptedListener, allPresent, withStrings, type ListenHook } from './scriptedListener';
import { createRepositories, requestPersistentStorage } from '../persistence';
import type { AppServices, ListenerFactory } from './types';

/**
 * The listener factory. Browser tests can swap in a scripted listener by defining `window.__HARMONIA_LISTEN_HOOK__`
 * before the app loads (a Playwright init script); the app then exposes the listener it created on that object so
 * the test can emit events. Without the hook this is the real on-device listener (ADR 0015). Either way nothing is
 * created until the learner taps "Listen".
 */
export function listenerFactory(): ListenerFactory {
  const hook = (globalThis as { __HARMONIA_LISTEN_HOOK__?: ListenHook }).__HARMONIA_LISTEN_HOOK__;
  if (hook && typeof hook === 'object') {
    hook.allPresent = allPresent;
    hook.withStrings = withStrings;
    return ({ onEvent }) => {
      const l = new ScriptedListener(onEvent, hook.result ?? 'granted');
      hook.listener = l;
      return l;
    };
  }
  return ({ onEvent }) => createListener({ onEvent });
}

let fallbackCounter = 0;

/** A unique id: crypto.randomUUID when available, otherwise a time + counter + random fallback. */
export function generateId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID();
    } catch {
      // insecure context on some browsers: fall through
    }
  }
  fallbackCounter = (fallbackCounter + 1) % 0x100000;
  const rand = Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `id-${Date.now().toString(36)}-${fallbackCounter.toString(36)}-${rand}`;
}

/**
 * Creates the real services: the shared AudioEngine (no AudioContext until unlock), IndexedDB
 * repositories (session-only fallback), a lazily constructed MicAdapter factory, the wall clock,
 * id generation and the best-effort persistent-storage request (used only after a first save or
 * import). Never requests permissions or produces sound.
 */
export async function createDefaultServices(): Promise<AppServices> {
  const repositories = await createRepositories();
  return {
    audio: getAudioEngine(),
    repositories,
    createMic: () => new MicAdapter(),
    createListener: listenerFactory(),
    now: () => new Date().toISOString(),
    newId: generateId,
    requestPersistentStorage: () => requestPersistentStorage(),
  };
}
