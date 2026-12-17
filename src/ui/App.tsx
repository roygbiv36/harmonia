import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../app';
import { STANDARD_TUNING } from '../domain';
import { LiveRegion } from './components';
import { ROUTE_TITLES, ShellContext } from './shell';
import type { ShellValue } from './shell';
import { ExploreWorld, PaperGrain } from './world';
import type { MapDestination } from './world';
import { AtlasScene } from './world/atlas';
import { DiscoveryScene } from './world/discoveries';
import { LibraryScene } from './world/library';
import { NotePracticeOverlay, PracticeOverlay, SettingsOverlay } from './world/overlays';
import { PhraseScene } from './world/phrase';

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
  const loading = state.status !== 'ready';
  const { route, lesson } = state;
  const experimentalMic = state.settings.experimentalMic;
  const openSettings = useCallback(() => setSettingsOpen(true), []);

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
      destinations,
      notices: true,
      back:
        route === 'explore'
          ? null
          : route === 'journey' && lesson
            ? { label: 'Back to Journey', onBack: actions.closeLesson }
            : { label: `Back to ${ROUTE_TITLES[previous]}`, onBack: actions.navigateBack },
    }),
    [openSettings, destinations, route, lesson, previous, actions],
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
            {scene}
          </div>
        )}
        <PracticeOverlay />
        <NotePracticeOverlay />
        <SettingsOverlay open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        <LiveRegion message={state.announcement} />
      </div>
    </ShellContext.Provider>
  );
}
