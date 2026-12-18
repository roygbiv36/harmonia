/**
 * The archipelago map (G3): every island as a parchment marker in journey order (a semantic list), sky-bridges raised
 * or not, lanterns, companions and the home camp; travel by touch or by playing an island's carved chord, nothing
 * locked; the B string twice rolls it up. Driven through the real app controller with test services.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../../../app';
import type { AppActions, AppState } from '../../../app';
import { createTestServices, type TestServices } from '../../../app/testing';
import { ISLANDS, createWorld } from '../../../game';
import type { WorldState } from '../../../game';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { ShellContext } from '../../shell/ShellContext';
import { GameWorld } from '../GameWorld';
import { MAP_CHORDS, islandForChord, mapIslands } from './model';

let actionsRef: AppActions | null = null;
let stateRef: AppState | null = null;
function Probe() {
  const app = useApp();
  actionsRef = app.actions;
  stateRef = app.state;
  return null;
}

async function renderWorld() {
  const repositories = { ...createMemoryRepositories(), mode: 'persistent' as const };
  await repositories.settings.update({ onboardingDone: true });
  const services: TestServices = createTestServices({ repositories });
  const user = userEvent.setup();
  const shell = { openSettings: () => undefined, destinations: [], back: null, notices: true };
  render(
    <AppProvider services={services} registerPwa={false}>
      <ShellContext.Provider value={shell}>
        <Probe />
        <GameWorld destinations={[]} onOpenSettings={() => undefined} />
      </ShellContext.Provider>
    </AppProvider>,
  );
  await screen.findByTestId('game-world');
  return { services, user, actions: () => actionsRef!, state: () => stateRef! };
}

describe('map model', () => {
  it('carves a distinct open chord on every island, and reads it back', () => {
    const ids = Object.keys(ISLANDS);
    expect(Object.keys(MAP_CHORDS).sort()).toEqual([...ids].sort());
    const chords = Object.values(MAP_CHORDS);
    expect(new Set(chords).size).toBe(chords.length);
    for (const id of ids) expect(islandForChord(MAP_CHORDS[id as keyof typeof MAP_CHORDS])).toBe(id);
    expect(islandForChord('f-barre')).toBeNull();
  });

  it('lists the islands in journey order, with Lumen, the home camp, lanterns and sky-bridges from the world', () => {
    let w: WorldState = createWorld({ introDone: true });
    const list = mapIslands(w);
    const orders = list.map((m) => m.order);
    expect(orders).toEqual([...orders].sort((a, b) => (a ?? 0) - (b ?? 0)));
    expect(list).toHaveLength(Object.keys(ISLANDS).length);
    expect(list.filter((m) => m.here).map((m) => m.id)).toEqual([w.lumen.island]);
    const arch = list.find((m) => m.id === 'arch')!;
    expect(arch.lanterns.of).toBeGreaterThan(0);
    expect(arch.sky.every((s) => !s.raised)).toBe(true);
    expect(arch.summary).toMatch(/^1\. Listening Arch: .*Play Em, or tap, to travel there by the mist\.$/);
    expect(list.find((m) => m.id === 'lantern')!.lanterns).toMatchObject({ lit: 0, of: 3 });
    w = { ...w, flags: { ...w.flags, 'stones.skybridge': true } };
    expect(mapIslands(w).find((m) => m.id === 'stones')!.sky.find((s) => s.to === 'loom')!.raised).toBe(true);
  });
});

describe('the map in the world', () => {
  it('is a list of every island; tapping one travels there by the mist (nothing locked)', async () => {
    const { user, state } = await renderWorld();
    await user.keyboard('m');
    const map = screen.getByRole('navigation', { name: 'Archipelago map' });
    const items = within(map).getAllByRole('button');
    expect(items).toHaveLength(Object.keys(ISLANDS).length);
    expect(within(map).getByRole('button', { current: 'location' })).toHaveAttribute('data-island', state().world.lumen.island);
    for (const b of items) {
      // Every other island names how to travel; jsdom has no layout, so the 44 px floor is checked as min-h-11.
      if (b.getAttribute('aria-current') !== 'location') expect(b).toHaveAccessibleName(/to travel there by the mist/);
      expect(b.className).toMatch(/min-h-11/);
    }
    await user.click(within(map).getByRole('button', { name: /^7\. Loom/ }));
    await waitFor(() => expect(state().world.lumen.island).toBe('loom'));
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'false');
  });

  it('by guitar: playing an island’s chord travels there; an unclear strum tilts; the B string twice closes', async () => {
    const { user, services, state, actions } = await renderWorld();
    await act(() => actions().startListening());
    await waitFor(() => expect(state().listening.status).toBe('live'));
    const l = services.listener();
    act(() => l.heard({ verdict: 'describe' as never }));
    await user.keyboard('m');
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    // While the map is open the listener hears every island's chord.
    await waitFor(() => expect(l.candidates).toEqual(expect.arrayContaining(Object.values(MAP_CHORDS))));
    expect(screen.getByTestId('map-caption')).toHaveTextContent('Play an island’s chord to travel');
    // An unsure strum is never a journey.
    act(() => l.heard({ verdict: 'uncertain' }));
    expect(state().world.lumen.island).not.toBe('stones');
    // The B string twice rolls the map up.
    act(() => {
      l.pluck(59);
      l.pluck(59);
    });
    await waitFor(() => expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'false'));
    // Open again; A (carved on the Falling Stones) travels there.
    await user.keyboard('m');
    await waitFor(() => expect(l.candidates).toEqual(expect.arrayContaining([MAP_CHORDS.stones])));
    act(() => l.heard({ identified: MAP_CHORDS.stones, margin: 0.5 }));
    await waitFor(() => expect(state().world.lumen.island).toBe('stones'));
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'false');
  });

  it('the pause menu has the Map and the Songbook', async () => {
    const { user } = await renderWorld();
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = screen.getByRole('dialog', { name: 'Paused' });
    expect(within(menu).getByRole('button', { name: 'Map' })).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Songbook' })).toHaveAttribute('aria-haspopup', 'dialog');
  });
});
