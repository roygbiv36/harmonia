import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../app';
import type { AppActions } from '../app';
import { FakeAudioEngine, createTestServices, type TestServices } from '../app/testing';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import { App } from './App';
import { AUDIO_UNSUPPORTED_TEXT, MARKER_TEXT, SESSION_STORAGE_TEXT, SUSPENDED_SOUND_TEXT } from './shell';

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
  it('renders header, main and nav landmarks with Explore current and one h1, without startup modal or sound', async () => {
    const { services } = await renderApp();
    expect(appHeader()).toHaveTextContent('Explore');
    expect(screen.getByRole('main')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: 'Explore' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'Journey' })).not.toHaveAttribute('aria-current');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable sound' })).toBeInTheDocument();
    expect(services.audio.soundCalls()).toBe(0);
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('navigates between Explore, Journey and Library with aria-current and the mode title', async () => {
    const { user } = await renderApp();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await user.click(within(nav).getByRole('button', { name: 'Journey' }));
    expect(within(nav).getByRole('button', { name: 'Journey' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'Explore' })).not.toHaveAttribute('aria-current');
    expect(appHeader()).toHaveTextContent('Journey');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Journey');

    await user.click(within(nav).getByRole('button', { name: 'Library' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Library');
    expect(appHeader()).toHaveTextContent('Library');

    await user.click(within(nav).getByRole('button', { name: 'Explore' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeInTheDocument();
  });

  it('opens and closes Settings from the header', async () => {
    const { user } = await renderApp();
    const button = within(appHeader()).getByRole('button', { name: 'Settings' });
    await user.click(button);
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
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

  it('renders the chord practice sheet for chord sessions and the note sheet for note sessions', async () => {
    const { actions } = await renderApp();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    expect(screen.getByRole('dialog', { name: 'Practice Em' })).toBeInTheDocument();
    act(() => actions().closePractice());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => actions().openPractice({ noteMidi: 45 }));
    expect(screen.getByRole('dialog', { name: 'Note practice (experimental)' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('lays out a fixed-height column: only <main> scrolls and the nav is a plain sibling below it', async () => {
    await renderApp();
    const main = screen.getByRole('main');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const root = main.parentElement!;
    expect(root.className).toMatch(/\bh-dvh\b/);
    expect(root.className).toMatch(/\boverflow-hidden\b/);
    expect(main.className).toMatch(/\boverflow-y-auto\b/);
    expect(main.className).toMatch(/\bmin-h-0\b/);
    expect(main.className).toMatch(/\bflex-1\b/);
    expect(appHeader().className).toMatch(/\bshrink-0\b/);
    expect(nav.parentElement).toBe(root);
    expect(nav.className).not.toMatch(/\b(sticky|fixed)\b/);
    expect(main.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('resets the scroll position of <main> when the mode changes', async () => {
    const { user } = await renderApp();
    const main = screen.getByRole('main');
    main.scrollTop = 400;
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Journey' }));
    expect(screen.getByRole('main').scrollTop).toBe(0);
  });

  it('shows the playback bar between <main> and the nav while sound plays, and Stop ends it', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user } = await renderApp(services);
    expect(screen.queryByRole('region', { name: 'Playback' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Play' }));
    const bar = await screen.findByRole('region', { name: 'Playback' });
    const main = screen.getByRole('main');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(main.contains(bar)).toBe(false);
    expect(main.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(within(bar).getByRole('button', { name: 'Stop' }));
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Playback' })).not.toBeInTheDocument());
  });

  it('a paused sequence (device interruption) offers Resume sound and Resume, which continue it', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user } = await renderApp(services);
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    await user.click(screen.getByRole('button', { name: 'Play all' }));
    await screen.findByRole('button', { name: 'Stop sequence' });
    act(() => services.audio.interrupt());
    expect(await screen.findByText(SUSPENDED_SOUND_TEXT)).toBeInTheDocument();
    const bar = screen.getByRole('region', { name: 'Playback' });
    expect(bar).toHaveTextContent('Paused');
    expect(within(bar).getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume sound' }));
    await waitFor(() => expect(screen.queryByText(SUSPENDED_SOUND_TEXT)).not.toBeInTheDocument());
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Playback' })).getByRole('button', { name: 'Pause' })).toBeInTheDocument());
  });
});
