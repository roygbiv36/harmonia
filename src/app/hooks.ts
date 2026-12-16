/** Selector hooks over the app context. */
import { useMemo } from 'react';
import type { Voicing } from '../domain/types';
import { useApp } from './AppProvider';
import {
  computeNeighbors,
  selectCurrentVoicing,
  selectDraftEntries,
  selectPreviousVoicing,
  type DraftEntryView,
  type NeighborsView,
} from './selectors';
import type { Orientation } from './types';

/** The current voicing (Em on startup). */
export function useCurrentVoicing(): Voicing {
  const { currentId } = useApp().state;
  return useMemo(() => selectCurrentVoicing({ currentId }), [currentId]);
}

/** The previously selected voicing (for transition highlighting), or null. */
export function usePreviousVoicing(): Voicing | null {
  const { previousId } = useApp().state;
  return useMemo(() => selectPreviousVoicing({ previousId }), [previousId]);
}

/** Ranked neighbor suggestions, filter exclusions and easier shapes for the current voicing. */
export function useNeighbors(): NeighborsView {
  const { state } = useApp();
  const current = useCurrentVoicing();
  const { allowBarre, allowStretch, maxFingers, tonalCenterPc } = state.settings;
  return useMemo(
    () => computeNeighbors(current, { allowBarre, allowStretch, maxFingers, tonalCenterPc }),
    [current, allowBarre, allowStretch, maxFingers, tonalCenterPc],
  );
}

/** Draft entries resolved to voicings, in order. */
export function useDraftEntries(): DraftEntryView[] {
  const { draft } = useApp().state;
  return useMemo(() => selectDraftEntries({ draft }), [draft]);
}

/** Current orientation (kept in state from matchMedia('(orientation: landscape)')). */
export function useOrientation(): Orientation {
  return useApp().state.orientation;
}

/** Effective reduced motion: the in-app override, else the OS preference. */
export function useEffectiveReducedMotion(): boolean {
  return useApp().state.reducedMotion;
}
