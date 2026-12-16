import { useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import type { Route } from '../app';
import { LiveRegion } from './components';
import { NotePracticeSheet, PracticeSheet } from './practice';
import { ExploreScreen } from './screens/ExploreScreen';
import { JourneyScreen } from './screens/JourneyScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { SettingsSheet } from './settings/SettingsSheet';
import { BottomNav, Header, StatusBanners } from './shell';

/** Mode titles shown in the header (each screen renders its own h1). */
export const ROUTE_TITLES: Readonly<Record<Route, string>> = {
  explore: 'Explore',
  journey: 'Journey',
  library: 'Library',
};

/**
 * Application shell: header (mode title + Settings), status notices, the current screen, bottom
 * navigation, the practice sheets and one polite live region bound to state.announcement.
 * No modal and no sound on startup.
 */
export function App(): ReactElement {
  const { state, actions } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const loading = state.status !== 'ready';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <Header title={ROUTE_TITLES[state.route]} onOpenSettings={() => setSettingsOpen(true)} />
      <main className="flex-1 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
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
      <BottomNav route={state.route} onNavigate={actions.navigate} />
      <PracticeSheet />
      <NotePracticeSheet />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <LiveRegion message={state.announcement} />
    </div>
  );
}
