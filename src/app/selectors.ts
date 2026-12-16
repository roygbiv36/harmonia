/** Pure selectors over {@link AppState} (wrapped by hooks in src/app/hooks.ts). */
import { START_VOICING_ID, VOICINGS, getVoicing, requireVoicing } from '../catalog';
import { easierAlternatives, excludedByFilters, rankNeighbors } from '../domain/neighbors';
import { soundingNotes, uniquePitchClasses } from '../domain/pitch';
import type { NeighborFilters, NeighborSuggestion, PitchClass, Voicing } from '../domain/types';
import type { Settings } from '../persistence/types';
import type { AppState } from './types';

export interface DraftEntryView {
  key: string;
  voicing: Voicing;
  beats: number;
}

export interface NeighborsView {
  suggestions: NeighborSuggestion[];
  /** Voicings hidden only by the current filters, with the reasons (for "Broaden filters"). */
  excluded: { voicing: Voicing; reasons: string[] }[];
  /** Easier shapes for the same harmony as the current voicing. */
  easier: Voicing[];
}

/** The current voicing (falls back to the start voicing for an unknown id). */
export function selectCurrentVoicing(state: Pick<AppState, 'currentId'>): Voicing {
  return getVoicing(state.currentId) ?? requireVoicing(START_VOICING_ID);
}

/** The previously selected voicing, used to highlight the transition, or null. */
export function selectPreviousVoicing(state: Pick<AppState, 'previousId'>): Voicing | null {
  return state.previousId === null ? null : (getVoicing(state.previousId) ?? null);
}

/** Neighbor filters derived from settings (fret window stays at the domain default 0–4). */
export function neighborFiltersFromSettings(
  settings: Pick<Settings, 'allowBarre' | 'allowStretch' | 'maxFingers'>,
): Partial<NeighborFilters> {
  return { allowBarre: settings.allowBarre, allowStretch: settings.allowStretch, maxFingers: settings.maxFingers };
}

/** Ranked neighbors, filter exclusions and easier shapes for a voicing under the given settings. */
export function computeNeighbors(
  current: Voicing,
  settings: Pick<Settings, 'allowBarre' | 'allowStretch' | 'maxFingers' | 'tonalCenterPc'>,
  catalog: readonly Voicing[] = VOICINGS,
): NeighborsView {
  const filters = neighborFiltersFromSettings(settings);
  return {
    suggestions: rankNeighbors(current, catalog, { filters, tonalCenterPc: settings.tonalCenterPc }),
    excluded: excludedByFilters(current, catalog, filters),
    easier: easierAlternatives(current, catalog),
  };
}

/** Draft entries resolved to voicings (entries with unknown voicing ids are skipped). */
export function selectDraftEntries(state: Pick<AppState, 'draft'>): DraftEntryView[] {
  const out: DraftEntryView[] = [];
  for (const e of state.draft.entries) {
    const voicing = getVoicing(e.voicingId);
    if (voicing) out.push({ key: e.key, voicing, beats: e.beats });
  }
  return out;
}

/** Pitch classes sounding in both voicings (ascending). */
export function sharedPitchClasses(a: Voicing, b: Voicing): PitchClass[] {
  const bPcs = new Set(uniquePitchClasses(soundingNotes(b)));
  return uniquePitchClasses(soundingNotes(a)).filter((pc) => bPcs.has(pc));
}

/** True when the engine can sound right now (unlocked, running or resumable). */
export function isAudioUnlocked(state: Pick<AppState, 'audio'>): boolean {
  const s = state.audio.status;
  return s === 'ready' || s === 'playing' || s === 'suspended';
}

/** True when an audition would be audible: unlocked and not muted. */
export function canAudition(state: Pick<AppState, 'audio' | 'settings'>): boolean {
  return isAudioUnlocked(state) && !state.settings.muted && !state.audio.muted;
}
