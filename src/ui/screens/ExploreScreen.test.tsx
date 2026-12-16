import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../../app';
import type { AppActions } from '../../app';
import { createTestServices, type TestServices } from '../../app/testing';
import { requireVoicing } from '../../catalog';
import { DEFAULT_SETTINGS } from '../../persistence/defaults';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import type { Repositories } from '../../persistence/types';
import { FretboardDiagram, LiveRegion } from '../components';
import { NotePracticeSheet, PracticeSheet } from '../practice';
import { StatusBanners } from '../shell';
import { alsoHeardAs, ExploreScreen } from './ExploreScreen';

function persistentRepositories(): Repositories {
  return { ...createMemoryRepositories(), mode: 'persistent' };
}

/** Exposes the actions so a test can set up state that is tedious to reach by taps. */
function ActionsProbe({ onActions }: { onActions: (a: AppActions) => void }) {
  onActions(useApp().actions);
  return null;
}

function Announcer() {
  return <LiveRegion message={useApp().state.announcement} />;
}

async function renderExplore(services: TestServices = createTestServices({ repositories: persistentRepositories() })) {
  let actions: AppActions | null = null;
  const user = userEvent.setup();
  const view = render(
    <AppProvider services={services} registerPwa={false}>
      <ActionsProbe onActions={(a) => (actions = a)} />
      <StatusBanners />
      <ExploreScreen />
      <PracticeSheet />
      <NotePracticeSheet />
      <Announcer />
    </AppProvider>,
  );
  // Ready once the Enable sound notice (locked audio) appears.
  await screen.findByRole('button', { name: 'Enable sound' });
  return { services, user, view, actions: () => actions! };
}

function currentChordName(): string {
  return document.getElementById('explore-current-chord')!.textContent ?? '';
}

function neighborTiles(): HTMLElement[] {
  const section = screen.getByRole('region', { name: 'Nearby chords' });
  return within(section).getAllByRole('button', { pressed: false });
}

async function enableSound(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Enable sound' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument());
}

describe('alsoHeardAs', () => {
  it('lists the other readings of an ambiguous voicing', () => {
    expect(alsoHeardAs(requireVoicing('dsus2-open'))).toContain('Asus4/D');
    expect(alsoHeardAs(requireVoicing('dsus2-open'))).not.toContain('Dsus2');
  });

  it('is empty for an unambiguous voicing', () => {
    expect(alsoHeardAs(requireVoicing('em-open'))).toEqual([]);
    expect(alsoHeardAs(requireVoicing('c-open'))).toEqual([]);
  });
});

/** viewBox of a standalone large Em diagram in the given orientation (to identify the rendered one). */
function standaloneViewBox(orientation: 'portrait' | 'landscape'): string {
  const { container, unmount } = render(
    <FretboardDiagram
      voicing={requireVoicing('em-open')}
      orientation={orientation}
      handedness={DEFAULT_SETTINGS.handedness}
      showPitchNames={DEFAULT_SETTINGS.showPitchNames}
      showStringLabels={DEFAULT_SETTINGS.showStringLabels}
      title={`standalone ${orientation}`}
    />,
  );
  const box = container.querySelector('svg')!.getAttribute('viewBox')!;
  unmount();
  return box;
}

/** jsdom answers media queries from its 1024×768 window (landscape); tests choose explicitly. */
function stubOrientation(orientation: 'portrait' | 'landscape') {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(orientation: landscape)' ? orientation === 'landscape' : false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

describe('ExploreScreen', () => {
  beforeEach(() => {
    stubOrientation('portrait');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('portrait: one h1, chord name, then a vertical diagram', async () => {
    await renderExplore();
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeInTheDocument();
    const box = standaloneViewBox('portrait');
    expect(box).not.toBe(standaloneViewBox('landscape'));
    expect(screen.getByRole('img', { name: 'Em chord diagram' })).toHaveAttribute('viewBox', box);
  });

  it('landscape: horizontal diagram beside the controls, chord name still read first', async () => {
    stubOrientation('landscape');
    await renderExplore();
    const diagram = screen.getByRole('img', { name: 'Em chord diagram' });
    expect(diagram).toHaveAttribute('viewBox', standaloneViewBox('landscape'));
    const name = document.getElementById('explore-current-chord')!;
    expect(name.compareDocumentPosition(diagram) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Chord controls' })).toBeInTheDocument();
  });

  it('starts on Em without any audio or microphone calls', async () => {
    const { services } = await renderExplore();
    expect(currentChordName()).toBe('Em');
    expect(screen.getByRole('img', { name: 'Em chord diagram' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Play single strings' })).toBeInTheDocument();
    expect(services.audio.soundCalls()).toBe(0);
    expect(services.audio.setVolume).not.toHaveBeenCalled();
    expect(services.createMic).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('plays Em within two taps: Enable sound → Play', async () => {
    const { services, user } = await renderExplore();
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(services.audio.playVoicing).toHaveBeenCalledTimes(1));
    expect(services.audio.unlock).toHaveBeenCalledTimes(1);
    expect(services.audio.playVoicing.mock.calls[0]![0]).toMatchObject({ id: 'em-open' });
    await waitFor(() => expect(document.body).toHaveTextContent('Playing Em'));
  });

  it('does not play while audio is locked and announces Enable sound instead', async () => {
    const { services, user } = await renderExplore();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(services.audio.playVoicing).not.toHaveBeenCalled();
    expect(services.audio.unlock).not.toHaveBeenCalled();
    await waitFor(() => expect(document.body).toHaveTextContent('Choose Enable sound first'));
  });

  it('shows Stop while something plays and stops it', async () => {
    const services = createTestServices({ repositories: persistentRepositories() });
    services.audio.holdPlayback = true;
    const { user } = await renderExplore(services);
    await enableSound(user);
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    const stop = await screen.findByRole('button', { name: 'Stop' });
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument());
  });

  it('plays a single string from the audition row', async () => {
    const { services, user } = await renderExplore();
    await enableSound(user);
    await user.click(screen.getByRole('button', { name: /^Play string 5, A, fret 2/ }));
    await waitFor(() => expect(services.audio.playString).toHaveBeenCalledTimes(1));
    expect(services.audio.playString.mock.calls[0]![1]).toBe(1);
  });

  it('shows three to five neighbor tiles; tapping one selects and auditions it', async () => {
    const { services, user } = await renderExplore();
    await enableSound(user);
    const tiles = neighborTiles();
    expect(tiles.length).toBeGreaterThanOrEqual(3);
    expect(tiles.length).toBeLessThanOrEqual(5);
    const label = tiles[0]!.getAttribute('aria-label')!;
    const symbol = label.split(',')[0]!;
    await user.click(tiles[0]!);
    await waitFor(() => expect(currentChordName()).toBe(symbol));
    await waitFor(() => expect(services.audio.playVoicing).toHaveBeenCalledTimes(1));
    expect(services.audio.playVoicing.mock.calls[0]![0]).toMatchObject({ displayName: symbol });
    // The diagram now highlights the change from Em.
    expect(screen.getByRole('img', { name: `${symbol} chord diagram` })).toBeInTheDocument();
  });

  it('keeps keyboard focus on a neighbor tile after selecting one with Enter', async () => {
    const { user } = await renderExplore();
    const tile = neighborTiles()[0]!;
    tile.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(currentChordName()).not.toBe('Em'));
    const section = screen.getByRole('region', { name: 'Nearby chords' });
    await waitFor(() => expect(section.contains(document.activeElement)).toBe(true));
  });

  it('selects a tile without sound when audio is still locked', async () => {
    const { services, user } = await renderExplore();
    const tile = neighborTiles()[0]!;
    const symbol = tile.getAttribute('aria-label')!.split(',')[0]!;
    await user.click(tile);
    await waitFor(() => expect(currentChordName()).toBe(symbol));
    expect(services.audio.soundCalls()).toBe(0);
  });

  it('Back restores the previous selection', async () => {
    const { user } = await renderExplore();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back).toBeDisabled();
    await user.click(neighborTiles()[0]!);
    await waitFor(() => expect(currentChordName()).not.toBe('Em'));
    expect(back).toBeEnabled();
    await user.click(back);
    await waitFor(() => expect(currentChordName()).toBe('Em'));
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('compares D with Dsus2 from the Dsus2 tile', async () => {
    const { services, user, actions } = await renderExplore();
    await enableSound(user);
    await act(() => actions().selectVoicing('d-open', { audition: false }));
    expect(currentChordName()).toBe('D');
    await user.click(screen.getByRole('button', { name: 'Compare with Dsus2' }));
    await waitFor(() => expect(services.audio.compare).toHaveBeenCalledTimes(1));
    const [a, b] = services.audio.compare.mock.calls[0]!;
    expect(a).toMatchObject({ id: 'd-open' });
    expect(b).toMatchObject({ id: 'dsus2-open' });
  });

  it('shows "Also heard as" for an ambiguous chord', async () => {
    const { actions } = await renderExplore();
    await act(() => actions().selectVoicing('dsus2-open', { audition: false }));
    expect(currentChordName()).toBe('Dsus2');
    expect(screen.getByText(/Also heard as .*Asus4\/D/)).toBeInTheDocument();
  });

  it('opens transition practice from the previous chord to the current one', async () => {
    const { user } = await renderExplore();
    await user.click(neighborTiles()[0]!);
    await waitFor(() => expect(currentChordName()).not.toBe('Em'));
    const to = currentChordName();
    await user.click(screen.getByRole('button', { name: `Practice Em to ${to}` }));
    const dialog = await screen.findByRole('dialog', { name: `Practice Em to ${to}` });
    expect(within(dialog).getByRole('img', { name: 'From: Em chord diagram' })).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: `To: ${to} chord diagram` })).toBeInTheDocument();
  });

  it('adds four chords and saves the sequence with a name from the inline form', async () => {
    const { services, user } = await renderExplore();
    const add = () => user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    expect(screen.getByText('Your sequence is empty — add the current chord to start a phrase.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play all' })).toBeDisabled();

    await add();
    for (let i = 0; i < 3; i++) {
      const before = currentChordName();
      await user.click(neighborTiles()[0]!);
      await waitFor(() => expect(currentChordName()).not.toBe(before));
      await add();
    }
    const list = screen.getByRole('list', { name: 'Sequence' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(4));

    await user.click(screen.getByRole('button', { name: 'Save' }));
    const form = screen.getByRole('form', { name: 'Save sequence' });
    const input = within(form).getByRole('textbox', { name: 'Name for this sequence' });
    expect(input).toHaveFocus();
    await user.clear(input);
    await user.type(input, 'Morning');
    await user.click(within(form).getByRole('button', { name: 'Save sequence' }));

    await waitFor(() => expect(screen.queryByRole('form', { name: 'Save sequence' })).not.toBeInTheDocument());
    const saved = await services.repositories.sequences.list();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toBe('Morning');
    expect(saved[0]!.entries).toHaveLength(4);
    expect(saved[0]!.entries[0]!.voicingId).toBe('em-open');
    expect(screen.getByText('Editing “Morning”')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus());
    expect(document.body).toHaveTextContent('Saved “Morning”');
  });

  it('cancels the save form with Escape without saving', async () => {
    const { services, user } = await renderExplore();
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('form', { name: 'Save sequence' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('form', { name: 'Save sequence' })).not.toBeInTheDocument();
    expect(await services.repositories.sequences.list()).toHaveLength(0);
  });

  it('plays the sequence at the chosen tempo', async () => {
    const { services, user } = await renderExplore();
    await enableSound(user);
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    await user.click(screen.getByRole('button', { name: 'Faster' }));
    expect(screen.getByText('85 BPM')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Play all' }));
    await waitFor(() => expect(services.audio.playProgression).toHaveBeenCalledTimes(1));
    expect(services.audio.playProgression.mock.calls[0]![1].tempo).toBe(85);
  });

  it('runs the manual practice flow for the current chord and records a self-report', async () => {
    const { services, user } = await renderExplore();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    const dialog = await screen.findByRole('dialog', { name: 'Practice Em' });
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(within(dialog).getByText(/You marked this as got it/)).toBeInTheDocument());
    const shape = await services.repositories.progress.getShape('em-open');
    expect(shape?.comfortable).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('hides note practice unless the experimental microphone setting is on', async () => {
    await renderExplore();
    expect(screen.queryByRole('button', { name: 'Note practice (experimental)' })).not.toBeInTheDocument();
  });

  it('note practice: the mic is only requested from its button; denial keeps the manual path', async () => {
    const repositories = persistentRepositories();
    await repositories.settings.update({ experimentalMic: true });
    const services = createTestServices({ repositories, micResult: 'denied' });
    const { user } = await renderExplore(services);
    await user.click(screen.getByRole('button', { name: 'Note practice (experimental)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Note practice (experimental)' });
    expect(within(dialog).getByText('Experimental — accuracy not yet measured on real devices')).toBeInTheDocument();
    expect(services.createMic).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' }));
    await waitFor(() => expect(services.createMic).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByText('Microphone not available — you can keep practising by ear')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(within(dialog).getByText(/You marked E2 as got it/)).toBeInTheDocument();
  });
});
