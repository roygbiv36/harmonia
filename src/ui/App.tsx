import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import { STANDARD_TUNING } from '../domain';
import { LiveRegion } from './components';
import { ROUTE_TITLES, ShellContext } from './shell';
import type { ShellValue } from './shell';
import { ExploreWorld, PaperGrain } from './world';
import type { MapDestination } from './world';

// Explore is the first scene and ships in the entry chunk; every other place and the overlays load on first use
// (each is also precached by the service worker, so this works offline).
const AtlasScene = lazy(() => import('./world/atlas').then((m) => ({ default: m.AtlasScene })));
const DiscoveryScene = lazy(() => import('./world/discoveries').then((m) => ({ default: m.DiscoveryScene })));
const LibraryScene = lazy(() => import('./world/library').then((m) => ({ default: m.LibraryScene })));
const PhraseScene = lazy(() => import('./world/phrase').then((m) => ({ default: m.PhraseScene })));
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
 * Application shell (R3). Four places in one illustrated world, routed through app state: Explore (the living
 * instrument), Journey (the atlas, or a discovery while state.lesson is open), Library (saved paths) and Phrase (the
 * brass phrase instrument). There is no tab bar: the map glyph lists the places, every non-Explore scene has an
 * explicit back control to the previous place (state.routeHistory), and Settings is a quiet overlay reachable from
 * every scene. Scenes fade in (≤ 450 ms, `lively:` only). Practice overlays, in-world notices and one polite live
 * region bound to state.announcement are shared. No modal and no sound on startup.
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
    const list: MapDestination[] = (['explore', 'journey', 'library', 'phrase'] as const).map((r) => ({
      label: ROUTE_TITLES[r],
      onSelect: () => {
        if (r === 'journey' && route === 'journey' && lesson) actions.closeLesson(); // the map returns to the atlas
        else actions.navigate(r);
      },
      current: route === r && !(r === 'journey' && lesson),
    }));
    if (experimentalMic) {
      list.push({
        label: 'Note practice (experimental)',
        dialog: true,
        onSelect: () => actions.openPractice({ noteMidi: STANDARD_TUNING.openMidi[0] }),
      });
    }
    return list;
  }, [actions, route, lesson, experimentalMic]);

  const previous = state.routeHistory[state.routeHistory.length - 1] ?? 'explore';
  const shell = useMemo<ShellValue>(
    () => ({
      openSettings,
      openTuner,
      destinations,
      notices: true,
      back:
        route === 'explore'
          ? null
          : route === 'journey' && lesson
            ? { label: 'Back to Journey', onBack: actions.closeLesson }
            : { label: `Back to ${ROUTE_TITLES[previous]}`, onBack: actions.navigateBack },
    }),
    [openSettings, openTuner, destinations, route, lesson, previous, actions],
  );

  const sceneKey = route === 'journey' && lesson ? `journey:${lesson.id}` : route;
  const scene = (() => {
    switch (route) {
      case 'explore':
        return <ExploreWorld destinations={destinations} onOpenSettings={openSettings} />;
      case 'journey':
        return lesson ? <DiscoveryScene /> : <AtlasScene />;
      case 'library':
        return <LibraryScene />;
      case 'phrase':
        return <PhraseScene />;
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
          {tunerLoaded ? <TunerOverlay open={tunerOpen} onClose={() => setTunerOpen(false)} /> : null}
        </Suspense>
        <LiveRegion message={state.announcement} />
      </div>
    </ShellContext.Provider>
  );
}
