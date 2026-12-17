/**
 * React binding of the application layer: useReducer + context. Side effects live in the
 * controller (src/app/actions.ts) and in effects here, never in render.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { createAppController, type AppController } from './actions';
import { appReducer, createInitialAppState, type AppAction } from './reducer';
import { registerServiceWorker } from './pwa';
import { createDefaultServices } from './services';
import type { AppActions, AppServices, AppState, Orientation } from './types';

export interface AppContextValue {
  state: AppState;
  actions: AppActions;
}

export const AppContext = createContext<AppContextValue | null>(null);

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const LANDSCAPE_QUERY = '(orientation: landscape)';

function mediaQuery(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia(query);
  } catch {
    return null;
  }
}

/** OS prefers-reduced-motion (false when unknown). */
export function querySystemReducedMotion(): boolean {
  return mediaQuery(REDUCED_MOTION_QUERY)?.matches ?? false;
}

/** Current orientation from matchMedia (portrait when unknown). */
export function queryOrientation(): Orientation {
  return mediaQuery(LANDSCAPE_QUERY)?.matches ? 'landscape' : 'portrait';
}

function watchMedia(query: string, onChange: (matches: boolean) => void): () => void {
  const mql = mediaQuery(query);
  if (!mql) return () => undefined;
  const listener = (e: MediaQueryListEvent): void => onChange(e.matches);
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', listener);
    return () => mql.removeEventListener('change', listener);
  }
  // Older Safari
  mql.addListener?.(listener);
  return () => mql.removeListener?.(listener);
}

export interface AppProviderProps {
  /** Services (or a promise of them). Default: createDefaultServices(). Keep the value stable. */
  services?: AppServices | Promise<AppServices>;
  /** Register the service worker after loading (skipped in dev/tests anyway). Default true. */
  registerPwa?: boolean;
  children?: ReactNode;
}

/** Provides {@link AppState} and {@link AppActions} to the tree. Shows status 'loading' until storage is read. */
export function AppProvider({ services, registerPwa = true, children }: AppProviderProps) {
  const [state, reactDispatch] = useReducer(appReducer, undefined, () =>
    createInitialAppState({ systemReducedMotion: querySystemReducedMotion(), orientation: queryOrientation() }),
  );
  // Mirror of the reducer state so async actions always read the latest value synchronously.
  const stateRef = useRef(state);
  const dispatch = useCallback((action: AppAction) => {
    stateRef.current = appReducer(stateRef.current, action);
    reactDispatch(action);
  }, []);

  const controllerRef = useRef<AppController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createAppController({ getState: () => stateRef.current, dispatch });
  }
  const controller = controllerRef.current;

  const defaultServicesRef = useRef<Promise<AppServices> | null>(null);

  useEffect(() => {
    let cancelled = false;
    let resolved: AppServices | null = null;
    let source: AppServices | Promise<AppServices>;
    if (services !== undefined) {
      source = services;
    } else {
      defaultServicesRef.current ??= createDefaultServices();
      source = defaultServicesRef.current;
    }
    void Promise.resolve(source).then(async (s) => {
      if (cancelled) return;
      resolved = s;
      await controller.attach(s);
      if (cancelled || !registerPwa) return;
      // Updates are never applied on our own (ADR 0010): the UI offers them via state.update.
      void registerServiceWorker({
        onOfflineReady: (message) => dispatch({ type: 'ANNOUNCE', message }),
        onUpdateReady: () => dispatch({ type: 'UPDATE_READY' }),
        onReloadNeeded: () => dispatch({ type: 'UPDATE_RELOAD_NEEDED' }),
      });
    });
    return () => {
      cancelled = true;
      if (resolved) controller.dispose();
    };
  }, [services, registerPwa, controller, dispatch]);

  // Reduced motion: apply the effective value to <html data-reduced-motion> (read by the calm: variant).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.reducedMotion = String(state.reducedMotion);
  }, [state.reducedMotion]);

  useEffect(
    () => watchMedia(REDUCED_MOTION_QUERY, (value) => dispatch({ type: 'SYSTEM_REDUCED_MOTION', value })),
    [dispatch],
  );

  useEffect(
    () => watchMedia(LANDSCAPE_QUERY, (matches) => dispatch({ type: 'ORIENTATION', value: matches ? 'landscape' : 'portrait' })),
    [dispatch],
  );

  // Background: pause a progression (stop one-shots) and release the microphone.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') controller.handleVisibilityHidden();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [controller]);

  const value = useMemo<AppContextValue>(() => ({ state, actions: controller.actions }), [state, controller]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** The application state and actions. Must be used inside {@link AppProvider}. */
export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside <AppProvider>');
  return value;
}
