import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../app';
import type { AppActions } from '../app';
import { FakeAudioEngine, createTestServices, type TestServices } from '../app/testing';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import { App } from './App';
import { AUDIO_UNSUPPORTED_TEXT, MARKER_TEXT, SESSION_STORAGE_TEXT } from './shell';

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
});
