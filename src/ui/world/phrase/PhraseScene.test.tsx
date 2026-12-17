import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../../app/testing';
import { CATALOG_VERSION, requireVoicing } from '../../../catalog';
import type { Sequence } from '../../../domain';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { renderWithApp } from '../renderWithApp';
import { entryLabel } from './Orrery';
import { PhraseScene } from './PhraseScene';
import { movesBetween, orbitSlots, pointerAngle, slotAngle } from './model';

function seq(id: string, name: string, voicingIds: string[]): Sequence {
  return {
    id,
    name,
    entries: voicingIds.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
    tempo: 90,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
    catalogVersion: CATALOG_VERSION,
  };
}

async function renderPhrase(voicingIds: string[] = ['em-open', 'g-open', 'd-open', 'c-open'], opts: { saved?: Sequence[]; hold?: boolean } = {}) {
  const repositories = createMemoryRepositories();
  for (const s of opts.saved ?? []) await repositories.sequences.save(s);
  const audio = new FakeAudioEngine('ready');
  audio.holdPlayback = opts.hold ?? false;
  const services = createTestServices({ repositories, audio });
  const result = await renderWithApp(<PhraseScene />, services);
  act(() => {
    result.app.current.actions.navigate('phrase');
    for (const id of voicingIds) result.app.current.actions.addToDraft(id);
  });
  return { ...result, audio, user: userEvent.setup() };
}

const chordList = () => screen.getByRole('list', { name: 'Phrase chords' });
const chordButtons = () => within(chordList()).getAllByRole('button');
const symbols = (app: { current: { state: { draft: { entries: { voicingId: string }[] } } } }) =>
  app.current.state.draft.entries.map((e) => e.voicingId);

describe('phrase model', () => {
  it('places chords clockwise from the top of the orbit', () => {
    expect(slotAngle(0, 4)).toBe(-90);
    expect(slotAngle(1, 4)).toBe(0);
    const slots = orbitSlots(4);
    expect(slots).toHaveLength(4);
    expect(slots[0]!.y).toBeLessThan(slots[2]!.y);
  });

  it('the pointer turns with the beat inside the playing chord', () => {
    expect(pointerAngle(4, 0, 0, 4)).toBe(-90);
    expect(pointerAngle(4, 0, 2, 4)).toBeCloseTo(-90 + 45);
    expect(pointerAngle(4, 1, 0, 4)).toBe(0);
  });

  it('counts finger moves between consecutive shapes', () => {
    const moves = movesBetween([requireVoicing('em-open'), requireVoicing('em7-open')]);
    expect(moves).toEqual([1]);
  });

  it('labels a chord with symbol, beats, position and the move from the chord before', () => {
    const entry = { key: 'k', voicing: requireVoicing('g-open'), beats: 2 };
    expect(entryLabel(entry, 1, 4, 3)).toBe('G, 2 beats, position 2 of 4, 3 fingers move from the chord before');
    expect(entryLabel({ ...entry, beats: 1 }, 0, 1, null)).toBe('G, 1 beat, position 1 of 1');
  });
});

describe('PhraseScene', () => {
  it('shows the phrase as chords on the orbit, in order, with a sr-only h1 and Settings/map chrome', async () => {
    await renderPhrase();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Phrase');
    expect(screen.getByTestId('orrery')).toHaveAttribute('data-count', '4');
    expect(chordButtons().map((b) => b.getAttribute('aria-label')?.split(',')[0])).toEqual(['Em', 'G', 'D', 'C']);
    expect(chordButtons()[1]).toHaveAccessibleName(/^G, 4 beats, position 2 of 4/);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('an empty orbit invites adding the current chord', async () => {
    const { user, app } = await renderPhrase([]);
    const empty = screen.getByTestId('phrase-empty');
    expect(screen.getByRole('button', { name: 'Play phrase' })).toBeDisabled();
    await user.click(within(empty).getByRole('button', { name: /^Add / }));
    expect(app.current.state.draft.entries).toHaveLength(1);
  });

  it('edits: select a chord, move it earlier / later (keeping focus), change its beats and remove it', async () => {
    const { user, app } = await renderPhrase();
    await user.click(chordButtons()[1]!);
    expect(chordButtons()[1]).toHaveAttribute('aria-pressed', 'true');
    const editor = screen.getByTestId('entry-editor');
    expect(editor).toHaveAccessibleName('G, position 2 of 4');

    await user.click(within(editor).getByRole('button', { name: /Move earlier/ }));
    expect(symbols(app)).toEqual(['g-open', 'em-open', 'd-open', 'c-open']);
    expect(within(screen.getByTestId('entry-editor')).getByRole('button', { name: /Move earlier/ })).toBeDisabled();
    await user.click(within(screen.getByTestId('entry-editor')).getByRole('button', { name: /Move later/ }));
    await user.click(within(screen.getByTestId('entry-editor')).getByRole('button', { name: /Move later/ }));
    expect(symbols(app)).toEqual(['em-open', 'd-open', 'g-open', 'c-open']);
    await waitFor(() => expect(chordButtons()[2]).toHaveFocus());

    const beats = within(screen.getByTestId('entry-editor')).getByRole('group', { name: 'Beats for G' });
    await user.click(within(beats).getByRole('button', { name: 'Fewer beats' }));
    await user.click(within(beats).getByRole('button', { name: 'Fewer beats' }));
    expect(app.current.state.draft.entries[2]!.beats).toBe(2);
    expect(chordButtons()[2]).toHaveAccessibleName(/^G, 2 beats/);
    expect(app.current.state.announcement).toMatch(/G: 2 beats/);

    await user.click(within(screen.getByTestId('entry-editor')).getByRole('button', { name: 'Remove G' }));
    expect(symbols(app)).toEqual(['em-open', 'd-open', 'c-open']);
    expect(screen.queryByTestId('entry-editor')).toBeNull();
  });

  it('short landscape: instrument and controls side by side; the editor keeps full names with compact labels', async () => {
    const { user } = await renderPhrase();
    const scene = screen.getByTestId('phrase-scene');
    const main = within(scene).getByRole('main');
    // Side by side on short screens (the `short:` variant is max-height 500px), stacked otherwise.
    expect(main.className).toMatch(/\bshort:flex-row\b/);
    expect(main.className).toMatch(/\bshort:min-h-0\b/);
    await user.click(chordButtons()[1]!);
    const editor = screen.getByTestId('entry-editor');
    const earlier = within(editor).getByRole('button', { name: 'Move earlier' });
    const later = within(editor).getByRole('button', { name: 'Move later' });
    // "Earlier" / "Later" are the visible words on short screens; the names stay "Move earlier" / "Move later".
    expect(earlier).toHaveTextContent('Earlier');
    expect(later).toHaveTextContent('Later');
    // Add, New phrase and Save share one wrapping row (one panel), so Save stays in view.
    const save = screen.getByRole('button', { name: 'Save phrase' });
    expect(screen.getByRole('button', { name: 'Add Em' }).parentElement).toBe(save.parentElement!.parentElement);
  });

  it('keeps voicing identity: the exact shape added stays on the orbit', async () => {
    const { app } = await renderPhrase(['em-open', 'em7-open']);
    expect(symbols(app)).toEqual(['em-open', 'em7-open']);
    expect(chordButtons().map((b) => b.getAttribute('aria-label')?.split(',')[0])).toEqual(['Em', 'Em7']);
  });

  it('arrow keys move focus around the orbit', async () => {
    const { user } = await renderPhrase();
    chordButtons()[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(chordButtons()[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(chordButtons()[3]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(chordButtons()[0]).toHaveFocus();
  });

  it('tempo steps within 40–160 and starts at the default 80', async () => {
    const { user, app } = await renderPhrase([]);
    expect(app.current.state.draft.tempo).toBe(80);
    await user.click(screen.getByRole('button', { name: 'Faster' }));
    expect(app.current.state.draft.tempo).toBe(85);
    expect(screen.getByText('85 BPM')).toBeInTheDocument();
  });

  it('Play turns into Stop (always visible while playing); the path follows the engine beat, not a timer', async () => {
    const { user, audio } = await renderPhrase(undefined, { hold: true });
    await user.click(screen.getByRole('button', { name: 'Play phrase' }));
    await waitFor(() => expect(audio.playProgression).toHaveBeenCalledTimes(1));
    const stop = await screen.findByTestId('phrase-stop');
    expect(stop).toHaveAccessibleName('Stop');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();

    act(() => audio.emitBeat(2, 1));
    const arc = screen.getByTestId('pointer-arm');
    const beatsOfD = document.querySelector('[data-beats="2"]')!;
    const lights = [...beatsOfD.querySelectorAll('circle')].map((c) => c.getAttribute('data-lit'));
    expect(lights).toEqual(['true', 'true', 'false', 'false']);
    expect(document.querySelector('[data-beats="1"] circle')).toHaveAttribute('data-lit', 'false');
    expect(chordButtons()[2]).toHaveAttribute('aria-current', 'step');
    expect(arc).toHaveAttribute('data-angle', String(Math.round(pointerAngle(4, 2, 1, 4))));
    expect(screen.getByTestId('orrery-hub')).toHaveTextContent('beat 2 of 4');

    act(() => audio.emitBeat(3, 0));
    expect(chordButtons()[3]).toHaveAttribute('aria-current', 'step');
    expect(chordButtons()[2]).not.toHaveAttribute('aria-current');

    await user.click(stop);
    expect(audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Play phrase' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('saves inline with a name (never window.prompt); 3+ chords bloom the first-phrase marker', async () => {
    const prompt = vi.fn();
    vi.stubGlobal('prompt', prompt);
    const { user, app, services } = await renderPhrase(['em-open', 'g-open', 'd-open']);
    await user.click(screen.getByRole('button', { name: 'Save phrase' }));
    const form = screen.getByRole('form', { name: 'Save phrase' });
    const input = within(form).getByLabelText('Name for this phrase');
    expect(input).toHaveFocus();
    await user.type(input, 'Evening{Enter}');
    await waitFor(() => expect(app.current.state.savedSequences.map((s) => s.name)).toEqual(['Evening']));
    expect(prompt).not.toHaveBeenCalled();
    expect(app.current.state.bloom).toBeGreaterThan(0);
    expect(await screen.findByTestId('orrery-bloom')).toBeInTheDocument();
    await waitFor(() => expect(app.current.state.progress.markers.some((m) => m.id === 'first-phrase')).toBe(true));
    expect((await services.repositories.sequences.list()).map((s) => s.name)).toEqual(['Evening']);
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveFocus();
    vi.unstubAllGlobals();
  });

  it('Escape cancels the save form without saving', async () => {
    const { user, app } = await renderPhrase(['em-open', 'g-open']);
    await user.click(screen.getByRole('button', { name: 'Save phrase' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('form', { name: 'Save phrase' })).toBeNull();
    expect(app.current.state.savedSequences).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Save phrase' })).toHaveFocus();
  });

  it('navigating away never saves', async () => {
    const { app, services } = await renderPhrase(['em-open', 'g-open']);
    act(() => app.current.actions.navigateBack());
    act(() => app.current.actions.navigate('library'));
    expect(app.current.state.savedSequences).toHaveLength(0);
    expect(await services.repositories.sequences.list()).toHaveLength(0);
  });

  it('New phrase asks first when chords are not saved', async () => {
    const { user, app } = await renderPhrase(['em-open', 'g-open']);
    await user.click(screen.getByRole('button', { name: 'New phrase' }));
    const group = screen.getByRole('group', { name: 'Start a new phrase?' });
    expect(within(group).getByRole('button', { name: 'Keep this one' })).toHaveFocus();
    await user.click(within(group).getByRole('button', { name: 'Keep this one' }));
    expect(app.current.state.draft.entries).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'New phrase' }));
    await user.click(screen.getByRole('button', { name: 'Start new' }));
    expect(app.current.state.draft.entries).toHaveLength(0);
  });

  it('opens a saved phrase here (asking before replacing unsaved chords) and stays in the phrase scene', async () => {
    const { user, app } = await renderPhrase(['c-open'], { saved: [seq('m', 'Morning', ['am-open', 'c-open', 'g-open'])] });
    await waitFor(() => expect(app.current.state.savedSequences).toHaveLength(1));
    await user.click(screen.getByText('Open a saved phrase (1)'));
    await user.click(screen.getByRole('button', { name: 'Open Morning' }));
    const group = screen.getByRole('group', { name: 'Replace your current phrase?' });
    await user.click(within(group).getByRole('button', { name: 'Replace and open' }));
    expect(app.current.state.route).toBe('phrase');
    expect(app.current.state.editingSequenceId).toBe('m');
    expect(symbols(app)).toEqual(['am-open', 'c-open', 'g-open']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Phrase: Morning');
  });

  it('never uses red styling', async () => {
    await renderPhrase();
    expect(screen.getByTestId('phrase-scene').innerHTML).not.toMatch(/\b(?:bg|text|border|fill|stroke)-red-/);
  });
});
