import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import { STANDARD_TUNING } from '../domain';
import { LiveRegion } from './components';
import { ROUTE_TITLES, ShellContext } from './shell';
import type { ShellValue } from './shell';
import { PaperGrain } from './world';
import type { MapDestination } from './world';
import { GameWorld } from './game';

// The game world is home and ships in the entry chunk; every other place and the overlays load on first use (each is
// also precached by the service worker, so this works offline). The R2 Explore scene is no longer routed (ADR 0017).
const ExploreWorld = lazy(() => import('./world/ExploreWorld').then((m) => ({ default: m.ExploreWorld })));
const AtlasScene = lazy(() => import('./world/atlas').then((m) => ({ default: m.AtlasScene })));
const DiscoveryScene = lazy(() => import('./world/discoveries').then((m) => ({ default: m.DiscoveryScene })));
const Songbook = lazy(() => import('./game/songbook').then((m) => ({ default: m.Songbook })));
const PracticeOverlay = lazy(() => import('./world/overlays/PracticeOverlay').then((m) => ({ default: m.PracticeOverlay })));
const NotePracticeOverlay = lazy(() =>
  import('./world/overlays/NotePracticeOverlay').then((m) => ({ default: m.NotePracticeOverlay })),
);
const SettingsOverlay = lazy(() => import('./world/overlays/SettingsOverlay').then((m) => ({ default: m.SettingsOverlay })));
const TunerOverlay = lazy(() => import('./world/overlays/TunerOverlay').then((m) => ({ default: m.TunerOverlay })));

/** True from the first time `on` is true: an overlay's code loads when first opened, then stays mounted. */
function useOnceTrue(on: boolean): boolean {
  const [seen, setSeen] = useState(on);
  if (on && !seen) setSeen(true);
  return seen || on;
}

function SceneFallback(): ReactElement {
  return (
    <main className="flex h-full items-center justify-center">
      <p className="px-4 py-8 text-center font-display text-xl text-ivory-dim italic">Loading…</p>
    </main>
  );
}

export { ROUTE_TITLES };

/** Duration of a scene transition (CREATIVE-DIRECTION "scene transition ≤ 450 ms"); static under reduced motion. */
export const SCENE_TRANSITION_MS = 420;

/**
 * Application shell. Home is the game world (G1, ADR 0017): one continuous archipelago played with the guitar, with the
 * instrument docked as the controller. Lumen's songbook (saved songs, writing a song) opens over it; discoveries for
 * islands 3–7 open from the world (state.lesson, route 'journey') with an explicit way back. Settings, Tuner and
 * Practice are overlays reachable from every place. Scenes fade in (≤ 450 ms, `lively:` only). One polite live region
 * is bound to state.announcement. No modal and no sound on startup.
 */
export function App(): ReactElement {
  const { state, actions } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tunerOpen, setTunerOpen] = useState(false);
  const loading = state.status !== 'ready';
  const { route, lesson } = state;
  const experimentalMic = state.settings.experimentalMic;
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const openTuner = useCallback(() => setTunerOpen(true), []);
  const practiceLoaded = useOnceTrue(state.practice !== null && state.practice.noteMidi === null);
  const noteLoaded = useOnceTrue(state.practice !== null && state.practice.noteMidi !== null);
  const settingsLoaded = useOnceTrue(settingsOpen);
  const tunerLoaded = useOnceTrue(tunerOpen);

  const destinations = useMemo<MapDestination[]>(() => {
    // The Library and the phrase scene became Lumen's songbook (G3), opened from the world's pause menu.
    const list: MapDestination[] = [
      {
        label: 'The world',
        onSelect: () => {
          if (lesson) actions.closeLesson();
          actions.navigate('world');
        },
        current: route === 'world',
      },
    ];
    if (experimentalMic) {
      list.push({
        label: 'Note practice (experimental)',
        dialog: true,
        onSelect: () => actions.openPractice({ noteMidi: STANDARD_TUNING.openMidi[0] }),
      });
    }
    return list;
  }, [actions, route, lesson, experimentalMic]);

  const previous = state.routeHistory[state.routeHistory.length - 1] ?? 'world';
  const shell = useMemo<ShellValue>(
    () => ({
      openSettings,
      openTuner,
      destinations,
      notices: true,
      back:
        route === 'world'
          ? null
          : route === 'journey' && lesson
            ? previous === 'journey'
              ? { label: 'Back to Journey', onBack: actions.closeLesson }
              : {
                  // A discovery opened from the world returns to it.
                  label: `Back to ${ROUTE_TITLES[previous]}`,
                  onBack: () => {
                    actions.closeLesson();
                    actions.navigateBack();
                  },
                }
            : { label: `Back to ${ROUTE_TITLES[previous]}`, onBack: actions.navigateBack },
    }),
    [openSettings, openTuner, destinations, route, lesson, previous, actions],
  );

  // The old 'library' and 'phrase' routes (still reachable from legacy scenes) open the songbook over the world.
  const bookRoute = route === 'library' || route === 'phrase';
  const sceneKey = route === 'journey' && lesson ? `journey:${lesson.id}` : bookRoute ? 'world' : route;
  const scene = (() => {
    switch (route) {
      case 'world':
        return <GameWorld destinations={destinations} onOpenSettings={openSettings} />;
      case 'explore':
        return <ExploreWorld destinations={destinations} onOpenSettings={openSettings} />;
      case 'journey':
        return lesson ? <DiscoveryScene /> : <AtlasScene />;
      case 'library':
      case 'phrase':
        return <GameWorld destinations={destinations} onOpenSettings={openSettings} />;
    }
  })();

  return (
    <ShellContext.Provider value={shell}>
      <div className="relative h-dvh overflow-hidden bg-night text-ivory" data-route={route}>
        {loading ? (
          <main className="flex h-full items-center justify-center">
            <p className="px-4 py-8 text-center font-display text-xl text-ivory-dim italic">Loading Harmonia…</p>
            <PaperGrain />
          </main>
        ) : (
          <div key={sceneKey} className="absolute inset-0 lively:animate-scene-fade" data-scene={sceneKey}>
            <Suspense fallback={<SceneFallback />}>{scene}</Suspense>
          </div>
        )}
        <Suspense fallback={null}>
          {practiceLoaded ? <PracticeOverlay /> : null}
          {noteLoaded ? <NotePracticeOverlay /> : null}
          {settingsLoaded ? <SettingsOverlay open={settingsOpen} onClose={() => setSettingsOpen(false)} /> : null}
          {bookRoute ? <Songbook open onClose={actions.navigateBack} initialPage={route === 'phrase' ? 'draft' : null} /> : null}
          {tunerLoaded ? <TunerOverlay open={tunerOpen} onClose={() => setTunerOpen(false)} /> : null}
        </Suspense>
        <LiveRegion message={state.announcement} />
      </div>
    </ShellContext.Provider>
  );
}
