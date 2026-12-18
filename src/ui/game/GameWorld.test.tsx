/**
 * The game world scene (G1): traversal by touch and keyboard, the echo creature, the lantern set, the uncertain head
 * tilt by listening, mist paths, and the Where-am-I panel. Driven through the real app controller with test services.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, UNCERTAIN_TEXT, useApp } from '../../app';
import type { AppActions, AppState } from '../../app';
import { createTestServices, type TestServices } from '../../app/testing';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import { ShellContext } from '../shell/ShellContext';
import { GameWorld } from './GameWorld';

let actionsRef: AppActions | null = null;
let stateRef: AppState | null = null;
function Probe() {
  const app = useApp();
  actionsRef = app.actions;
  stateRef = app.state;
  return null;
}

async function renderWorld(opts: { returning?: boolean } = {}) {
  const repositories = { ...createMemoryRepositories(), mode: 'persistent' as const };
  if (opts.returning) await repositories.settings.update({ onboardingDone: true });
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

const stoneButton = (name: RegExp) => screen.getByRole('button', { name });

describe('first run at the Listening Arch (touch)', () => {
  it('runes, the first bridge, the Hummer and the companion', async () => {
    const { user, services, state } = await renderWorld();
    expect(screen.getByRole('heading', { level: 1, name: 'The Listening Arch' })).toBeInTheDocument();
    expect(services.audio.soundCalls()).toBe(0); // nothing plays on mount
    await user.click(screen.getByRole('button', { name: 'Play on screen instead' }));
    expect(screen.getByTestId('world-invitation')).toHaveTextContent('Touch each string below');

    // A rune button plucks its open string and lights.
    await user.click(screen.getByRole('button', { name: /^Rune of the low E string: dark/ }));
    expect(screen.getByRole('button', { name: /^Rune of the low E string: glowing/ })).toBeInTheDocument();
    // A strum (Space, or a swipe across the strings on screen) rings all six: the arch wakes.
    expect(screen.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await user.keyboard(' ');
    await waitFor(() => expect(state().world.flags['arch.awake']).toBe(true));
    expect(screen.getByTestId('world-invitation')).toHaveTextContent('Tap the Em stone, then Go');

    // Aim (silent), then Go.
    const playsBefore = services.audio.playVoicing.mock.calls.length;
    await user.click(stoneButton(/^Em: 2 fingers move/));
    expect(services.audio.playVoicing.mock.calls.length).toBe(playsBefore);
    expect(screen.getByTestId('aim-card')).toHaveTextContent('Em');
    expect(screen.getByTestId('aim-card')).toHaveTextContent('2 fingers move · keeps E G B');
    await user.click(within(screen.getByTestId('aim-card')).getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(state().world.lumen).toEqual({ island: 'arch', stone: 'em-open' }));
    expect(document.querySelector('[data-bridge="@landing~em-open"]')).toHaveAttribute('data-state', 'built');
    expect(screen.getByTestId('world-current-chord')).toHaveTextContent('Em');

    // Arriving beside the Hummer, it sings once (after the crossing chord has rung); it sings again when asked; hints
    // build up.
    await waitFor(() => expect(state().world.flags['arch-hummer.sung']).toBe(true), { timeout: 2000 });
    expect((services.audio.playVoicing.mock.calls.at(-1)![0] as unknown as { id: string }).id).toBe('em7-open');
    const sung = services.audio.playVoicing.mock.calls.length;
    await user.click(screen.getByRole('button', { name: /^The Hummer: awake/ }));
    expect(services.audio.playVoicing.mock.calls.length).toBe(sung + 1);
    await user.click(screen.getByRole('button', { name: 'Hint (1 of 3)' }));
    await user.click(screen.getByRole('button', { name: 'Hint (2 of 3)' }));
    await waitFor(() => expect(state().announcement).toMatch(/One string changes: the D string/));

    // Answering Em7 (tap the stone twice: aim, then cross) befriends it.
    await user.click(stoneButton(/^Em7: 1 finger moves/));
    await user.click(stoneButton(/^Em7: aimed/));
    await waitFor(() => expect(state().world.companions).toContain('hummer-em7'));
    expect(screen.getByTestId('companion')).toBeInTheDocument();
    expect(state().world.introDone).toBe(true);
    expect(screen.queryByRole('button', { name: 'Skip intro' })).not.toBeInTheDocument();
  });

  it('the mist path walks around the arch without solving anything', async () => {
    const { user, state } = await renderWorld();
    await user.click(screen.getByRole('button', { name: 'Play on screen instead' }));
    const mist = within(screen.getByRole('navigation', { name: 'Signposts' }));
    await user.click(mist.getByRole('button', { name: /Lantern Bridge/ }));
    await waitFor(() => expect(state().world.lumen).toEqual({ island: 'lantern', stone: 'd-open' }));
    expect(state().world.lanterns).toEqual([]);
    expect(screen.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeInTheDocument();
  });
});

describe('Lantern Bridge', () => {
  it('lights the three lanterns, then the ending chooses the sky-bridge onward', async () => {
    const { user, actions, state } = await renderWorld({ returning: true });
    await act(async () => actions().worldVisit('lantern'));
    expect(screen.getByTestId('world-invitation')).toHaveTextContent('Light the three lanterns');
    // The controller asks for the first dark lantern's chord and shows its shape.
    expect(screen.getByTestId('controller')).toHaveAttribute('data-ask', 'dsus2-open');
    await user.click(stoneButton(/^D: Lumen is here/)); // strum D
    expect(screen.getByRole('button', { name: /^D lantern: lit/ })).toBeInTheDocument();
    // Truthful planks: D → Dsus4 is two fingers, D → Dsus2 one.
    expect(stoneButton(/^Dsus4: 2 fingers move/)).toBeInTheDocument();
    expect(stoneButton(/^Dsus2: 1 finger moves/)).toBeInTheDocument();
    await user.click(stoneButton(/^Dsus2: 1 finger moves/));
    await user.click(screen.getByTestId('aim-go'));
    await user.click(stoneButton(/^Dsus4: 1 finger moves/));
    await user.click(screen.getByTestId('aim-go'));
    await waitFor(() => expect(screen.getByTestId('world-invitation')).toHaveTextContent('Which ending'));
    await user.click(screen.getByTestId('world-strum'));
    await waitFor(() => expect(state().world.flags['lantern.ending']).toBe('dsus4-open'));
    // (a discovery exit's signpost while the garden is legacy; the sky-stone board once it is authored)
    expect(screen.getByRole('button', { name: /sky-bridge to (the )?Color Garden/i })).toBeInTheDocument();
  });
});

describe('keyboard only', () => {
  it('arrows aim, Enter crosses, B steps back, M opens the map, I opens Where am I', async () => {
    const { user, state } = await renderWorld({ returning: true });
    await user.keyboard('{ArrowRight}');
    const aimed = state().game.aim;
    expect(aimed).not.toBeNull();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(state().world.lumen.stone).toBe(aimed));
    await user.keyboard('b');
    await waitFor(() => expect(state().world.lumen.stone).toBe('em-open'));

    await user.keyboard('m');
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    expect(screen.getByRole('button', { name: /^1\. Listening Arch/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'false');

    await user.keyboard('i');
    const panel = screen.getByTestId('where-panel');
    expect(within(panel).getByRole('heading', { name: 'Where am I' })).toHaveFocus();
    expect(panel).toHaveTextContent('Lumen is at Moss Hollow, the Em stone.');
    const list = within(panel).getByRole('list', { name: 'Nearby chords' });
    expect(within(list).getAllByRole('listitem').length).toBe(5);
    expect(list).toHaveTextContent('Em7: 1 finger moves (ring finger lifts from the D string), keeps E, G, B.');
    await user.click(within(panel).getByRole('button', { name: 'Go to Em7' }));
    await waitFor(() => expect(state().world.lumen.stone).toBe('em7-open'));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('where-panel')).not.toBeInTheDocument();
  });
});

describe('listening (scripted listener)', () => {
  it('uncertain tilts Lumen’s head; a heard neighbor crosses without sound', async () => {
    const { user, services, state } = await renderWorld({ returning: true });
    // From the pause menu: Listening, then Listen to my guitar.
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = screen.getByRole('dialog', { name: 'Paused' });
    await user.click(within(menu).getByRole('button', { name: /^Listening:/ }));
    await user.click(within(screen.getByTestId('listen-menu')).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(state().listening.status).toBe('live'));
    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(screen.getByTestId('lumen-ear')).toBeInTheDocument();
    act(() => services.listener().heard({ verdict: 'uncertain' }));
    expect(await screen.findByTestId('world-tilt')).toHaveTextContent('strum again');
    expect(state().announcement).toBe(UNCERTAIN_TEXT);
    act(() => services.listener().heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.6 }));
    await waitFor(() => expect(state().world.lumen.stone).toBe('em7-open'));
    expect(services.audio.playVoicing).not.toHaveBeenCalled();
  });
});

describe('guitar-only play (GAME-DESIGN §9)', () => {
  it('one tap anywhere starts listening; stones carry their fingering; signposts carry string glyphs; gestures show', async () => {
    const { user, services, state } = await renderWorld();
    // The first start is a title screen: the name, one line, and a quiet way to play on screen.
    expect(screen.getByTestId('title')).toHaveTextContent('Harmonia');
    expect(screen.getByRole('button', { name: 'Tap anywhere, then pick up your guitar' })).toBeInTheDocument();
    expect(screen.queryByTestId('controller')).not.toBeInTheDocument();
    expect(services.createListener).not.toHaveBeenCalled();
    // A tap on the world itself (not on the button) is the session's one tap.
    await user.click(screen.getByTestId('world-view'));
    await waitFor(() => expect(state().listening.status).toBe('live'));
    expect(screen.queryByTestId('session-gate')).not.toBeInTheDocument();
    const l = services.listener();
    act(() => l.heard({ verdict: 'describe' as never }));
    await waitFor(() => expect(state().world.flags['arch.awake']).toBe(true));
    // The Em stone shows its shape; the signposts their strings.
    const em = screen.getByRole('button', { name: /^Em: 2 fingers move/ });
    expect(em.querySelector('[data-fingering="em-open"]')).not.toBeNull();
    const signs = screen.getByRole('navigation', { name: 'Signposts' });
    expect(within(signs).getByTestId('sign-caption')).toHaveTextContent('pluck its string twice');
    expect(within(signs).getByRole('button', { name: 'Walk around by the mist path to Lantern Bridge' })).toHaveAttribute('data-sign', 'A');
    expect(within(signs).getByRole('button', { name: 'Mist path to Moss Hollow' })).toHaveAccessibleDescription('Pluck the D string twice.');
    // Em by guitar: across, and the Hummer sings beside it.
    act(() => l.heard({ verdict: 'match', expectedId: 'em-open' }));
    await waitFor(() => expect(state().world.flags['arch-hummer.sung']).toBe(true));
    expect(screen.getByTestId('world-invitation')).toHaveTextContent('Low E twice: hear it again. High E twice: Lumen helps.');
    act(() => services.audio.finishPlayback());
    await waitFor(() => expect(state().playing.kind).toBe('none'));
    act(() => {
      l.pluck(64);
      l.pluck(64);
    });
    expect(await screen.findByTestId('world-gesture')).toHaveTextContent('High E twice: Lumen, help');
    await waitFor(() => expect(state().world.flags['arch-hummer.hint']).toBe(1));
  });
});


describe('the pause menu', () => {
  it('one glyph opens it: map, Where am I, sound, listening with its beta label, strings on screen, settings', async () => {
    const { user, state } = await renderWorld({ returning: true });
    // No app chrome in the world: no dock, no phrase ribbon, no top bar of glyphs.
    expect(screen.queryByRole('navigation', { name: 'Game controls' })).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to sequence' })).not.toBeInTheDocument();
    expect(screen.getByTestId('game-world')).toHaveAttribute('data-neck', 'compact');
    await user.keyboard('{Escape}');
    const menu = screen.getByRole('dialog', { name: 'Paused' });
    await user.click(within(menu).getByRole('button', { name: /^Listening:/ }));
    expect(screen.getByTestId('listen-menu')).toHaveTextContent('tested on synthetic audio');
    await user.click(within(menu).getByRole('button', { name: 'Strings on screen' }));
    expect(screen.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
    expect(screen.getByRole('region', { name: 'Instrument' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Paused' })).getByRole('button', { name: 'Map' }));
    expect(screen.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    await user.click(screen.getByRole('button', { name: 'Close map' }));
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Paused' })).getByRole('button', { name: 'Resume' }));
    expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument();
    expect(state().world.lumen.island).toBe('moss');
  });
});
