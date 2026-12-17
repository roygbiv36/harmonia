/**
 * Service-worker registration (vite-plugin-pwa, registerType 'prompt').
 *
 * Update policy (ADR 0010): Harmonia never reloads on its own. A waiting update is reported via
 * `onUpdateReady`; it is applied only when the learner explicitly asks for it
 * ({@link applyServiceWorkerUpdate}, called by `actions.applyUpdate`). When another tab applies
 * an update, this tab is told via `onReloadNeeded` instead of being reloaded under the learner's
 * feet (an unsaved phrase, an open lesson or practice, or session-only data would be lost).
 * Registration is skipped in dev and in tests.
 */

type UpdateSW = (reloadPage?: boolean) => Promise<void>;

type RegisterSW = (options: {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onNeedReload?: () => void;
  onOfflineReady?: () => void;
  onRegisterError?: (error: unknown) => void;
}) => UpdateSW;

export interface RegisterServiceWorkerOptions {
  /** Called once, the first time the app is cached for offline use. */
  onOfflineReady?: (message: string) => void;
  /** Called when an update is waiting. Nothing is applied until applyServiceWorkerUpdate(). */
  onUpdateReady?: () => void;
  /** Called when another tab applied an update and this page should be reloaded (by consent). */
  onReloadNeeded?: () => void;
  /** Injected registerSW (tests). Default: dynamic import of 'virtual:pwa-register'. */
  registerSW?: RegisterSW;
  /** Override the dev/test guard (tests only). */
  force?: boolean;
  /** Injected page reload (tests). Default: window.location.reload(). */
  reload?: () => void;
}

export const OFFLINE_READY_MESSAGE = 'Harmonia is ready to work offline.';

/** updateSW returned by the latest registration (null before registration / when skipped). */
let storedUpdateSW: UpdateSW | null = null;
/** True once this tab asked to apply the waiting update (so its own 'controlling' may reload). */
let applyRequested = false;
/** Reload implementation (injected in tests). */
let reloadImpl: (() => void) | null = null;

/** Reloads the page to run the new version. Only called after the learner asked for it. */
export function reloadPage(): void {
  if (reloadImpl) reloadImpl();
  else if (typeof window !== 'undefined') window.location.reload();
}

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
 * was skipped (dev, tests, unsupported) or failed to load. Never applies an update or reloads by
 * itself.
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
  applyRequested = false;
  reloadImpl = opts.reload ?? null;

  storedUpdateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      opts.onUpdateReady?.();
    },
    onNeedReload() {
      // The new worker took control. Reload only if this tab asked for the update; otherwise
      // another tab applied it, so tell the learner and let them choose when to reload.
      if (applyRequested) reloadPage();
      else opts.onReloadNeeded?.();
    },
    onOfflineReady() {
      if (offlineAnnounced) return;
      offlineAnnounced = true;
      opts.onOfflineReady?.(OFFLINE_READY_MESSAGE);
    },
  });
  return true;
}

/**
 * Applies the waiting update at the learner's request: activates the new service worker, after
 * which its 'controlling' event reloads this tab. No-op when nothing was registered.
 */
export async function applyServiceWorkerUpdate(): Promise<void> {
  const updateSW = storedUpdateSW;
  if (!updateSW) return;
  applyRequested = true;
  await updateSW(true);
}
