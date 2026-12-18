import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../app';
import type { AppActions } from '../app';
import { FakeAudioEngine, createTestServices, type TestServices } from '../app/testing';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import { ISLANDS } from '../game';
import { App } from './App';
import { AUDIO_UNSUPPORTED_TEXT, MARKER_TEXT, SESSION_STORAGE_TEXT, SUSPENDED_SOUND_TEXT } from './world/overlays';

function persistentRepositories(): Repositories {
  return { ...createMemoryRepositories(), mode: 'persistent' };
}

/** A returning learner: the world opens on Moss Hollow, on Em (the first run opens at the Listening Arch). */
async function returningServices(opts: { repositories?: Repositories; audio?: FakeAudioEngine } = {}): Promise<TestServices> {
  const repositories = opts.repositories ?? persistentRepositories();
  await repositories.settings.update({ onboardingDone: true });
  return createTestServices({ repositories, audio: opts.audio });
}

function ActionsProbe({ onActions }: { onActions: (a: AppActions) => void }) {
  onActions(useApp().actions);
  return null;
}

/** The app header (screens may add their own <header> inside main, which jsdom also maps to banner). */
function appHeader(): HTMLElement {
  return screen.getAllByRole('banner')[0]!;
}

/** The world's pause menu (its one corner glyph). */
async function openMenu(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  return screen.getByRole('dialog', { name: 'Paused' });
}

async function renderApp(given?: TestServices) {
  const services = given ?? (await returningServices());
  let actions: AppActions | null = null;
  const user = userEvent.setup();
  render(
    <AppProvider services={services} registerPwa={false}>
      <ActionsProbe onActions={(a) => (actions = a)} />
      <App />
    </AppProvider>,
  );
  await screen.findByTestId('game-world');
  return { services, user, actions: () => actions! };
}

describe('App shell', () => {
  it('renders the game world as home with quiet navigation (no tab bar), one h1, no startup modal and no sound', async () => {
    const { services, user } = await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Moss Hollow' })).toBeInTheDocument();
    expect(screen.getByTestId('chapter-label')).toHaveTextContent('Moss Hollow');
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    // The world has the screen: no top bar, no dock, no phrase ribbon; one corner glyph opens the pause menu.
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Game controls' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Controller' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /^Moss Hollow, the Em stone/ })).toHaveAttribute('aria-roledescription', 'game world');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const menu = await openMenu(user);
    for (const name of ['Map', 'Where am I', 'Enable sound', 'Tune my guitar', 'Strings on screen', 'Practice Em', 'Songbook', 'Settings']) {
      expect(within(menu).getByRole('button', { name })).toBeInTheDocument();
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(services.audio.soundCalls()).toBe(0);
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('the pause menu opens Lumen’s songbook over the world; the old Library / Phrase routes open it too', async () => {
    const { user, actions } = await renderApp();
    const menuButton = screen.getByRole('button', { name: 'Menu' });
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Songbook' }));
    const book = await screen.findByRole('dialog', { name: 'Lumen’s songbook' });
    expect(book).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('game-world')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Lumen’s songbook' })).not.toBeInTheDocument());
    expect(menuButton).toBeInTheDocument();

    // The Library and the phrase scene are gone: their routes (still used by legacy scenes) open the book.
    act(() => actions().navigate('phrase'));
    // (the book's code loads on first use here)
    expect(await screen.findByRole('dialog', { name: 'Lumen’s songbook' }, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByTestId('draft-page')).toBeInTheDocument();
    expect(screen.getByTestId('game-world')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close the book' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Lumen’s songbook' })).not.toBeInTheDocument());
    act(() => actions().navigate('library'));
    expect(await screen.findByTestId('songbook-title')).toBeInTheDocument();
  });

  it('an island of the map opens (its discovery while legacy, else the island in the world)', async () => {
    const { user } = await renderApp();
    await user.keyboard('m');
    await user.click(await screen.findByRole('button', { name: /^3\. Color Garden/ }));
    if (ISLANDS.garden.kind === 'legacy') {
      await screen.findByRole('heading', { level: 1, name: /A new color/ });
      await user.click(within(appHeader()).getByRole('button', { name: 'Back to the world' }));
      expect(await screen.findByTestId('game-world')).toBeInTheDocument();
    } else {
      expect(await screen.findByRole('heading', { level: 1, name: ISLANDS.garden.name })).toBeInTheDocument();
    }
  });

  it('never shows a tab bar; every scene has the map glyph and Settings', async () => {
    const { user, actions } = await renderApp();
    act(() => actions().navigate('journey'));
    await screen.findByRole('banner');
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(within(appHeader()).getByRole('button', { name: 'Map' })).toBeInTheDocument();
    expect(within(appHeader()).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(within(appHeader()).getByRole('button', { name: /^Back to / })).toBeInTheDocument();
    // The world: no tab bar either; its pause menu has the places and Settings.
    act(() => actions().navigate('world'));
    await screen.findByTestId('game-world');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  });

  it('songs are written in the songbook (chords are added there); a song still playing after closing it has Stop', async () => {
    const services = await returningServices();
    services.audio.holdPlayback = true;
    const { user } = await renderApp(services);
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Enable sound' }));
    expect(screen.queryByRole('button', { name: 'Add to sequence' })).not.toBeInTheDocument();
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Songbook' }));
    await user.click(await screen.findByRole('button', { name: 'Write one by hand' }));
    await screen.findByTestId('draft-page');
    await user.click(document.querySelector<HTMLButtonElement>('[data-phrase-add]')!);
    await user.click(screen.getByRole('button', { name: 'Play song' }));
    await screen.findByTestId('songbook-stop');
    await user.click(screen.getByRole('button', { name: 'Close the book' }));
    const stop = await screen.findByTestId('world-stop');
    const stopsBefore = services.audio.stop.mock.calls.length;
    await user.click(stop);
    expect(services.audio.stop.mock.calls.length).toBeGreaterThan(stopsBefore);
    expect(screen.getByTestId('game-world')).toBeInTheDocument();
  });

  it('a scene other than the world offers Stop sound in its top bar while anything plays', async () => {
    const services = await returningServices();
    services.audio.holdPlayback = true;
    const { user, actions } = await renderApp(services);
    await act(async () => actions().enableSound());
    act(() => actions().navigate('journey'));
    expect(screen.queryByTestId('topbar-stop')).not.toBeInTheDocument();
    await act(async () => {
      void actions().playVoicing('em-open');
    });
    const stop = await screen.findByTestId('topbar-stop');
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('topbar-stop')).not.toBeInTheDocument());
  });

  it('scenes fade in within 450 ms, and only when motion is allowed', async () => {
    const { SCENE_TRANSITION_MS } = await import('./App');
    expect(SCENE_TRANSITION_MS).toBeLessThanOrEqual(450);
    await renderApp();
    const scene = document.querySelector('[data-scene]')!;
    expect(scene.className).toMatch(/\blively:animate-scene-fade\b/);
    expect(scene.className).not.toMatch(/(^|\s)animate-/);
  });

  it('opens and closes Settings from the pause menu', async () => {
    const { user } = await renderApp();
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Enable sound disappears once audio is unlocked', async () => {
    const { services, user } = await renderApp();
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Enable sound' }));
    const menu = await openMenu(user);
    await waitFor(() => expect(within(menu).queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument());
    expect(within(menu).getByRole('button', { name: 'Mute sound' })).toHaveAttribute('aria-pressed', 'false');
    expect(services.audio.unlock).toHaveBeenCalledTimes(1);
    expect(services.audio.playVoicing).not.toHaveBeenCalled();
  });

  it('explains when audio is unsupported, without an Enable sound button', async () => {
    const services = await returningServices({ audio: new FakeAudioEngine('unsupported') });
    await renderApp(services);
    expect(screen.getByText(AUDIO_UNSUPPORTED_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Strum Em' })).toBeDisabled();
  });

  it('shows a dismissible session-only storage warning', async () => {
    const { user } = await renderApp(await returningServices({ repositories: createMemoryRepositories() }));
    expect(screen.getByText(SESSION_STORAGE_TEXT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(SESSION_STORAGE_TEXT)).not.toBeInTheDocument();
  });

  it('does not show the storage warning when storage persists', async () => {
    await renderApp();
    expect(screen.queryByText(SESSION_STORAGE_TEXT)).not.toBeInTheDocument();
  });

  it('shows a gentle discovery note after the first sound, and dismisses it', async () => {
    const { user } = await renderApp();
    await user.click(within(await openMenu(user)).getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Strum Em' }));
    expect(await screen.findByText(MARKER_TEXT['first-sound'])).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(MARKER_TEXT['first-sound'])).not.toBeInTheDocument();
  });

  it('binds the polite live region to state.announcement', async () => {
    const { actions } = await renderApp();
    act(() => actions().addToDraft('em-open'));
    const live = document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    expect(live).toHaveTextContent('Added Em to your sequence');
  });

  it('renders the chord practice overlay for chord sessions and the note overlay for note sessions', async () => {
    const { actions } = await renderApp();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    expect(await screen.findByRole('dialog', { name: 'Practice Em' })).toBeInTheDocument();
    act(() => actions().closePractice());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => actions().openPractice({ noteMidi: 45 }));
    expect(await screen.findByRole('dialog', { name: 'Note practice (experimental)' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('lays out a fixed-height world: the game world fills the screen and its controls are not sticky', async () => {
    await renderApp();
    const world = screen.getByTestId('game-world');
    const root = document.querySelector('[data-route]')!;
    expect(root.className).toMatch(/\bh-dvh\b/);
    expect(root.className).toMatch(/\boverflow-hidden\b/);
    expect(root.contains(world)).toBe(true);
    // The controller floats over the world (inside the viewport), never sticky or fixed to the page.
    const controller = screen.getByRole('region', { name: 'Controller' });
    expect(screen.getByTestId('world-view').contains(controller)).toBe(true);
    expect(controller.className).not.toMatch(/\b(sticky|fixed)\b/);
  });

  it('while a phrase plays the controller’s strum turns into Stop (no floating playback bar)', async () => {
    const services = await returningServices();
    services.audio.holdPlayback = true;
    const { user, actions } = await renderApp(services);
    await act(async () => actions().enableSound());
    act(() => actions().addToDraft('em-open'));
    await act(async () => {
      void actions().playDraft();
    });
    const stop = await screen.findByTestId('world-stop');
    expect(screen.queryByRole('region', { name: 'Playback' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Controller' }).contains(stop)).toBe(true);
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('world-strum')).toBeInTheDocument());
  });

  it('first run opens at the Listening Arch on a title screen, with no modal and Skip intro', async () => {
    const { user } = await renderApp(createTestServices({ repositories: persistentRepositories() }));
    expect(screen.getByRole('heading', { level: 1, name: 'The Listening Arch' })).toBeInTheDocument();
    expect(screen.getByTestId('title')).toHaveTextContent('Harmonia');
    expect(screen.queryByTestId('world-invitation')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tap anywhere, then pick up your guitar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play on screen instead' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip intro' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Moss Hollow' })).toBeInTheDocument();
  });

  it('a device interruption in the world offers Resume sound, which continues', async () => {
    const services = await returningServices();
    services.audio.holdPlayback = true;
    const { user, actions } = await renderApp(services);
    await act(async () => actions().enableSound());
    act(() => actions().addToDraft('em-open'));
    await act(async () => {
      void actions().playDraft();
    });
    await screen.findByTestId('world-stop');
    act(() => services.audio.interrupt());
    expect(await screen.findByText(SUSPENDED_SOUND_TEXT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume sound' }));
    await waitFor(() => expect(screen.queryByText(SUSPENDED_SOUND_TEXT)).not.toBeInTheDocument());
  });
});
