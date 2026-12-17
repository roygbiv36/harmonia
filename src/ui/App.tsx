import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import type { Route } from '../app';
import { STANDARD_TUNING } from '../domain';
import { LiveRegion } from './components';
import { NotePracticeSheet, PracticeSheet } from './practice';
import { JourneyScreen } from './screens/JourneyScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { SettingsSheet } from './settings/SettingsSheet';
import { PlaybackBar, StatusBanners } from './shell';
import { ExploreWorld, PaperGrain, TopBar } from './world';
import type { MapDestination } from './world';

/** Place titles (each screen renders its own h1; the top bar shows a chapter label). */
export const ROUTE_TITLES: Readonly<Record<Route, string>> = {
  explore: 'Explore',
  journey: 'Journey',
  library: 'Library',
};

/**
 * Classes of the one scroll container of the legacy screens (Journey, Library). The page itself never scrolls: the
 * top bar and playback bar are fixed-height flex siblings of <main>, so Stop stays on screen while sound plays.
 */
export const MAIN_SCROLL_CLASSES =
  'min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pt-2 scroll-pb-4 ' +
  'pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]';

/**
 * Application shell. Explore is one illustrated scene with quiet navigation (map and settings glyphs, no tab bar);
 * Journey and Library are reached from the map and keep an explicit "Back to Explore" control. Practice sheets,
 * Settings and one polite live region bound to state.announcement are shared. No modal and no sound on startup.
 */
export function App(): ReactElement {
  const { state, actions } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const loading = state.status !== 'ready';
  const experimentalMic = state.settings.experimentalMic;

  // A new place starts at its top (main is the scroll container, so the window never scrolls).
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [state.route]);

  const destinations = useMemo<MapDestination[]>(() => {
    const list: MapDestination[] = [
      { label: 'Explore', onSelect: () => actions.navigate('explore'), current: state.route === 'explore' },
      { label: 'Journey', onSelect: () => actions.navigate('journey'), current: state.route === 'journey' },
      { label: 'Library', onSelect: () => actions.navigate('library'), current: state.route === 'library' },
    ];
    if (experimentalMic) {
      list.push({
        label: 'Note practice (experimental)',
        dialog: true,
        onSelect: () => actions.openPractice({ noteMidi: STANDARD_TUNING.openMidi[0] }),
      });
    }
    return list;
  }, [actions, state.route, experimentalMic]);

  const openSettings = (): void => setSettingsOpen(true);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      {loading ? (
        <main className="flex flex-1 items-center justify-center">
          <p className="px-4 py-8 text-center font-display text-xl italic text-ink-muted">Loading Harmonia…</p>
        </main>
      ) : state.route === 'explore' ? (
        <div className="min-h-0 flex-1">
          <ExploreWorld destinations={destinations} onOpenSettings={openSettings} />
        </div>
      ) : (
        <>
          <div className="shrink-0 border-b border-brass/25 bg-night">
            <TopBar
              title={ROUTE_TITLES[state.route]}
              back={{ label: 'Back to Explore', onClick: () => actions.navigate('explore') }}
              destinations={destinations}
              onOpenSettings={openSettings}
            />
          </div>
          <main ref={mainRef} className={MAIN_SCROLL_CLASSES}>
            <StatusBanners />
            {state.route === 'journey' ? <JourneyScreen /> : null}
            {state.route === 'library' ? <LibraryScreen /> : null}
          </main>
          <PlaybackBar />
          <PaperGrain className="opacity-[0.05]" />
        </>
      )}
      <PracticeSheet />
      <NotePracticeSheet />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <LiveRegion message={state.announcement} />
    </div>
  );
}
