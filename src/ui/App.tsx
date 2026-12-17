import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import type { Route } from '../app';
import { LiveRegion } from './components';
import { NotePracticeSheet, PracticeSheet } from './practice';
import { ExploreScreen } from './screens/ExploreScreen';
import { JourneyScreen } from './screens/JourneyScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { SettingsSheet } from './settings/SettingsSheet';
import { BottomNav, Header, PlaybackBar, StatusBanners } from './shell';

/** Mode titles shown in the header (each screen renders its own h1). */
export const ROUTE_TITLES: Readonly<Record<Route, string>> = {
  explore: 'Explore',
  journey: 'Journey',
  library: 'Library',
};

/**
 * Classes of the one scroll container. The page itself never scrolls: header, playback bar and
 * bottom nav are fixed-height flex siblings of <main>, so nothing is ever drawn under the nav
 * (WCAG 2.4.11 focus not obscured, 2.5.8 target size) and Stop stays on screen while sound plays.
 */
export const MAIN_SCROLL_CLASSES =
  'min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pt-2 scroll-pb-4 ' +
  'pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]';

/**
 * Application shell: header (mode title + Settings), status notices, the current screen (the only
 * scrolling region), the playback bar, bottom navigation, the practice sheets and one polite live
 * region bound to state.announcement. No modal and no sound on startup.
 */
export function App(): ReactElement {
  const { state, actions } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const loading = state.status !== 'ready';

  // A new mode starts at its top (main is the scroll container, so the window never scrolls).
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [state.route]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <Header title={ROUTE_TITLES[state.route]} onOpenSettings={() => setSettingsOpen(true)} />
      <main ref={mainRef} className={MAIN_SCROLL_CLASSES}>
        {loading ? (
          <p className="px-4 py-8 text-center text-ink-muted">Loading Harmonia…</p>
        ) : (
          <>
            <StatusBanners />
            {state.route === 'explore' ? <ExploreScreen /> : null}
            {state.route === 'journey' ? <JourneyScreen /> : null}
            {state.route === 'library' ? <LibraryScreen /> : null}
          </>
        )}
      </main>
      {loading ? null : <PlaybackBar />}
      <BottomNav route={state.route} onNavigate={actions.navigate} />
      <PracticeSheet />
      <NotePracticeSheet />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <LiveRegion message={state.announcement} />
    </div>
  );
}
