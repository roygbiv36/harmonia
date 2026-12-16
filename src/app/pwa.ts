/**
 * Service-worker registration (vite-plugin-pwa, registerType 'prompt').
 *
 * A waiting update is applied only while nothing is playing (docs/ARCHITECTURE.md: "PWA cache
 * update must not interrupt playing"). Registration is skipped in dev and in tests.
 */
import type { EngineSnapshot } from '../audio/engine';

type RegisterSW = (options: {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
  onRegisterError?: (error: unknown) => void;
}) => (reloadPage?: boolean) => Promise<void>;

/** The engine surface needed to wait for silence. */
export interface PlaybackObserver {
  getSnapshot(): Pick<EngineSnapshot, 'playing'>;
  subscribe(listener: (s: EngineSnapshot) => void): () => void;
}

export interface RegisterServiceWorkerOptions {
  /** Engine used to defer updates until playback stops. Without it, updates apply immediately. */
  audio?: PlaybackObserver;
  /** Called once, the first time the app is cached for offline use. */
  onOfflineReady?: (message: string) => void;
  /** Called when an update is waiting (before it is applied). */
  onNeedRefresh?: () => void;
  /** Injected registerSW (tests). Default: dynamic import of 'virtual:pwa-register'. */
  registerSW?: RegisterSW;
  /** Override the dev/test guard (tests only). */
  force?: boolean;
}

export const OFFLINE_READY_MESSAGE = 'Harmonia is ready to work offline.';

/** True in Vite dev, in Vitest, or where service workers are unsupported. */
export function shouldSkipRegistration(): boolean {
  const env = import.meta.env;
  if (env.DEV || env.MODE === 'test') return true;
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env?.VITEST) return true;
  return typeof navigator === 'undefined' || !('serviceWorker' in navigator);
}

/**
 * Registers the service worker. Resolves true when registration was attempted, false when it
 * was skipped (dev, tests, unsupported) or failed to load.
 */
export async function registerServiceWorker(opts: RegisterServiceWorkerOptions = {}): Promise<boolean> {
  if (!opts.force && shouldSkipRegistration()) return false;
  let registerSW = opts.registerSW;
  if (!registerSW) {
    try {
      registerSW = (await import('virtual:pwa-register')).registerSW as RegisterSW;
    } catch {
      return false;
    }
  }

  let offlineAnnounced = false;
  let waiting = false;
  let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;

  const apply = (): void => {
    void updateSW?.(true);
  };

  const applyWhenIdle = (): void => {
    if (waiting) return;
    const audio = opts.audio;
    if (!audio || !audio.getSnapshot().playing) {
      apply();
      return;
    }
    waiting = true;
    const unsubscribe = audio.subscribe((s) => {
      if (s.playing) return;
      unsubscribe();
      waiting = false;
      apply();
    });
  };

  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      opts.onNeedRefresh?.();
      applyWhenIdle();
    },
    onOfflineReady() {
      if (offlineAnnounced) return;
      offlineAnnounced = true;
      opts.onOfflineReady?.(OFFLINE_READY_MESSAGE);
    },
  });
  return true;
}
