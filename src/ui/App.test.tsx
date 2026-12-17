import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../app';
import type { AppActions } from '../app';
import { FakeAudioEngine, createTestServices, type TestServices } from '../app/testing';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import { App } from './App';
import { AUDIO_UNSUPPORTED_TEXT, MARKER_TEXT, SESSION_STORAGE_TEXT, SUSPENDED_SOUND_TEXT } from './world/overlays';

function persistentRepositories(): Repositories {
  return { ...createMemoryRepositories(), mode: 'persistent' };
}

function ActionsProbe({ onActions }: { onActions: (a: AppActions) => void }) {
  onActions(useApp().actions);
  return null;
}

/** The app header (screens may add their own <header> inside main, which jsdom also maps to banner). */
function appHeader(): HTMLElement {
  return screen.getAllByRole('banner')[0]!;
}

async function renderApp(services: TestServices = createTestServices({ repositories: persistentRepositories() })) {
  let actions: AppActions | null = null;
  const user = userEvent.setup();
  render(
    <AppProvider services={services} registerPwa={false}>
      <ActionsProbe onActions={(a) => (actions = a)} />
      <App />
    </AppProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Explore' });
  return { services, user, actions: () => actions! };
}

describe('App shell', () => {
  it('renders the Explore scene with quiet navigation (no tab bar), one h1, no startup modal and no sound', async () => {
    const { services, user } = await renderApp();
    expect(screen.getByTestId('chapter-label')).toHaveTextContent('Moss Hollow'); // Em lives in the moss region
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Scene controls' })).toBeInTheDocument();
    await user.click(within(appHeader()).getByRole('button', { name: 'Map' }));
    expect(screen.getByRole('button', { name: 'Explore' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Journey' })).not.toHaveAttribute('aria-current');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Journey' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable sound' })).toBeInTheDocument();
    expect(services.audio.soundCalls()).toBe(0);
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('navigates to Journey, Library and Phrase from the map, with aria-current, the place title and an explicit Back', async () => {
    const { user } = await renderApp();
    const goTo = async (place: string) => {
      await user.click(within(appHeader()).getByRole('button', { name: 'Map' }));
      await user.click(screen.getByRole('button', { name: place }));
    };
    await goTo('Journey');
    await screen.findByRole('heading', { level: 1, name: 'Journey' });
    expect(appHeader()).toHaveTextContent('Journey');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Journey');
    await user.click(within(appHeader()).getByRole('button', { name: 'Map' }));
    expect(screen.getByRole('button', { name: 'Journey' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Explore' })).not.toHaveAttribute('aria-current');
    await user.keyboard('{Escape}');

    await goTo('Library');
    await screen.findByRole('heading', { level: 1, name: /^Library/ });
    expect(appHeader()).toHaveTextContent('Library');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    // Back follows the route history: Library → Journey → Explore.
    await user.click(within(appHeader()).getByRole('button', { name: 'Back to Journey' }));
    await screen.findByRole('heading', { level: 1, name: 'Journey' });
    await user.click(within(appHeader()).getByRole('button', { name: 'Back to Explore' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeInTheDocument();

    await goTo('Phrase');
    await screen.findByTestId('phrase-scene');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await user.click(within(appHeader()).getByRole('button', { name: 'Back to Explore' }));
    expect(screen.getByTestId('explore-world')).toBeInTheDocument();
  });

  it('never shows a tab bar; every scene has the map glyph and Settings', async () => {
    const { user, actions } = await renderApp();
    for (const route of ['explore', 'journey', 'library', 'phrase'] as const) {
      act(() => actions().navigate(route));
      await screen.findByRole('banner');
      expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(within(appHeader()).getByRole('button', { name: 'Map' })).toBeInTheDocument();
      expect(within(appHeader()).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
      if (route !== 'explore') expect(within(appHeader()).getByRole('button', { name: /^Back to / })).toBeInTheDocument();
    }
    await user.click(within(appHeader()).getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  });

  it('the phrase ribbon opens the phrase scene; leaving it stops sound', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user } = await renderApp(services);
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    await user.click(screen.getByRole('button', { name: /^Your phrase/ }));
    await screen.findByTestId('phrase-scene');
    await user.click(screen.getByRole('button', { name: 'Play phrase' }));
    await screen.findByTestId('phrase-stop');
    const stopsBefore = services.audio.stop.mock.calls.length;
    await user.click(within(appHeader()).getByRole('button', { name: 'Back to Explore' }));
    expect(services.audio.stop.mock.calls.length).toBeGreaterThan(stopsBefore);
    expect(screen.getByTestId('explore-world')).toBeInTheDocument();
  });

  it('a non-Explore scene offers Stop sound in its top bar while anything plays', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user, actions } = await renderApp(services);
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    act(() => actions().navigate('library'));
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

  it('opens and closes Settings from the header', async () => {
    const { user } = await renderApp();
    const button = within(appHeader()).getByRole('button', { name: 'Settings' });
    await user.click(button);
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('Enable sound disappears once audio is unlocked', async () => {
    const { services, user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument());
    expect(services.audio.unlock).toHaveBeenCalledTimes(1);
    expect(services.audio.playVoicing).not.toHaveBeenCalled();
  });

  it('explains when audio is unsupported, without an Enable sound button', async () => {
    const services = createTestServices({ repositories: persistentRepositories(), audio: new FakeAudioEngine('unsupported') });
    await renderApp(services);
    expect(screen.getByText(AUDIO_UNSUPPORTED_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  });

  it('shows a dismissible session-only storage warning', async () => {
    const { user } = await renderApp(createTestServices({ repositories: createMemoryRepositories() }));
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
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByText(MARKER_TEXT['first-sound'])).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(MARKER_TEXT['first-sound'])).not.toBeInTheDocument();
  });

  it('binds the polite live region to state.announcement', async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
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

  it('lays out a fixed-height world: the Explore scene fills the screen and its controls are not sticky', async () => {
    await renderApp();
    const world = screen.getByTestId('explore-world');
    const root = document.querySelector('[data-route]')!;
    expect(root.className).toMatch(/\bh-dvh\b/);
    expect(root.className).toMatch(/\boverflow-hidden\b/);
    expect(root.contains(world)).toBe(true);
    const controls = screen.getByRole('navigation', { name: 'Scene controls' });
    expect(controls.className).toMatch(/\bshrink-0\b/);
    expect(controls.className).not.toMatch(/\b(sticky|fixed)\b/);
  });

  it('while sound plays the dock Play turns into Stop (no floating playback bar over the instrument)', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user } = await renderApp(services);
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByTestId('dock-play'));
    const stop = await screen.findByTestId('dock-stop');
    expect(screen.queryByRole('region', { name: 'Playback' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Scene controls' }).contains(stop)).toBe(true);
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('dock-play')).toBeInTheDocument());
  });

  it('a paused sequence (device interruption) offers Resume sound and Resume, which continue it', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user, actions } = await renderApp(services);
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    await act(async () => {
      void actions().playDraft();
    });
    await screen.findByRole('button', { name: 'Pause' });
    act(() => services.audio.interrupt());
    expect(await screen.findByText(SUSPENDED_SOUND_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume sound' }));
    await waitFor(() => expect(screen.queryByText(SUSPENDED_SOUND_TEXT)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument());
  });
});
