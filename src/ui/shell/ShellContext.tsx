import { createContext, useContext } from 'react';
import type { Route } from '../../app';

/** Place names used by the back control ("Back to Library") and the map menu. */
export const ROUTE_TITLES: Readonly<Record<Route, string>> = {
  world: 'the world',
  explore: 'Explore',
  journey: 'Journey',
  library: 'Library',
  phrase: 'Phrase',
};

/**
 * What every scene needs from the app shell, without props: the quiet Settings overlay, the map destinations and the
 * explicit back control for the current place (null in Explore, whose Back steps through chords instead).
 */
/** A place or dialog the pause menu can open (the world; the experimental note practice). */
export interface MapDestination {
  label: string;
  onSelect: () => void;
  /** Marks the current place (aria-current). */
  current?: boolean;
  /** Opens a dialog rather than a place. */
  dialog?: boolean;
}

export interface ShellValue {
  openSettings: () => void;
  destinations: MapDestination[];
  back: { label: string; onBack: () => void } | null;
  /** SceneTopBar shows the shared notices under itself (true inside the app; off for isolated scene tests). */
  notices?: boolean;
  /** Opens the tuner overlay (listening, ADR 0016). */
  openTuner?: () => void;
}

const NOOP_SHELL: ShellValue = { openSettings: () => undefined, destinations: [], back: null, notices: false };

export const ShellContext = createContext<ShellValue>(NOOP_SHELL);

/** Shell services for a scene (Settings, map, back). Outside the shell (unit tests) everything is a no-op. */
export function useShell(): ShellValue {
  return useContext(ShellContext);
}
