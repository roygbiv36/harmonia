import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../app/testing';
import { CATALOG_VERSION } from '../../catalog';
import type { Sequence } from '../../domain';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import { exportSequencesJson } from '../../persistence/transfer';
import { renderWithApp } from '../journey/renderWithApp';
import { LibraryScreen, exportFileName, formatBytes, importSizeMessage, readFileText } from './LibraryScreen';
import { IMPORT_MAX_BYTES } from '../../persistence';

function seq(id: string, name: string, voicingIds: string[], updatedAt = '2026-03-04T12:00:00.000Z'): Sequence {
  return {
    id,
    name,
    entries: voicingIds.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
    tempo: 90,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt,
    catalogVersion: CATALOG_VERSION,
  };
}

async function withSaved(...sequences: Sequence[]) {
  const repositories = createMemoryRepositories();
  for (const s of sequences) await repositories.sequences.save(s);
  const services = createTestServices({ repositories, audio: new FakeAudioEngine('ready') });
  const result = await renderWithApp(<LibraryScreen />, services);
  act(() => result.app.current.actions.navigate('library'));
  return result;
}

const phrases = () => screen.getByRole('region', { name: 'Your phrases' });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LibraryScreen', () => {
  it('has one h1 and an empty state that invites going to Explore', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<LibraryScreen />);
    act(() => app.current.actions.navigate('library'));
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // The header already shows "Library": the h1 is for assistive technology only.
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toHaveClass('sr-only');
    expect(phrases()).toHaveTextContent('No saved phrases yet.');
    expect(screen.getByRole('button', { name: 'Save phrases to a file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import phrases' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Go to Explore' }));
    expect(app.current.state.route).toBe('explore');
  });

  it('empty state offers to save the current progression when there is one', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<LibraryScreen />);
    act(() => {
      app.current.actions.addToDraft('em-open');
      app.current.actions.addToDraft('g-open');
    });
    await user.click(screen.getByRole('button', { name: 'Save your current sequence (Em – G)' }));
    await waitFor(() => expect(app.current.state.savedSequences).toHaveLength(1));
    expect(within(phrases()).getByRole('heading', { level: 3, name: 'Em – G' })).toBeInTheDocument();
  });

  it('lists saved phrases with chords, tempo and updated date', async () => {
    await withSaved(seq('a', 'Morning', ['em-open', 'cmaj7-open', 'g-open']));
    const item = within(phrases()).getAllByRole('listitem').find((li) => li.textContent?.includes('Morning'))!;
    expect(within(item).getByRole('heading', { level: 3, name: 'Morning' })).toBeInTheDocument();
    const chords = within(item).getByRole('list', { name: 'Chords' });
    expect(within(chords).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Em', 'Cmaj7', 'G']);
    expect(item).toHaveTextContent('3 chords · 90 BPM');
    expect(item.querySelector('time')).toHaveAttribute('dateTime', '2026-03-04T12:00:00.000Z');
  });

  it('renames inline, with Escape to cancel', async () => {
    const user = userEvent.setup();
    const { services } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    await user.click(screen.getByRole('button', { name: 'Rename Morning' }));
    const input = screen.getByLabelText('New name');
    expect(input).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('New name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Rename Morning' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Rename Morning' }));
    await user.clear(screen.getByLabelText('New name'));
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();
    await user.type(screen.getByLabelText('New name'), 'Dawn{Enter}');
    await waitFor(async () => expect((await services.repositories.sequences.get('a'))?.name).toBe('Dawn'));
    expect(await screen.findByRole('heading', { level: 3, name: 'Dawn' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rename Dawn' })).toHaveFocus());
  });

  it('deletes only after an inline confirmation (never window.confirm)', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    const { services } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    await user.click(screen.getByRole('button', { name: 'Delete Morning' }));
    const group = screen.getByRole('group', { name: 'Delete Morning?' });
    expect(group).toHaveTextContent('This cannot be undone.');
    await user.click(within(group).getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Delete Morning' })).toHaveFocus();
    expect(await services.repositories.sequences.get('a')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Delete Morning' }));
    await user.click(within(screen.getByRole('group', { name: 'Delete Morning?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(phrases()).toHaveTextContent('No saved phrases yet.'));
    expect(await services.repositories.sequences.get('a')).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2, name: 'Your phrases' })).toHaveFocus();
  });

  it('opens a phrase in Explore and plays it', async () => {
    const user = userEvent.setup();
    const { app, services } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    expect(app.current.state.route).toBe('library');
    await user.click(screen.getByRole('button', { name: 'Open in Explore' }));
    expect(app.current.state.route).toBe('explore');
    expect(app.current.state.editingSequenceId).toBe('a');

    act(() => app.current.actions.navigate('library'));
    await user.click(screen.getByRole('button', { name: 'Play Morning in Explore' }));
    await waitFor(() => expect(services.audio.playProgression).toHaveBeenCalledTimes(1));
    expect(services.audio.playProgression.mock.calls[0]?.[0].map((v) => (v as { id?: string }).id)).toEqual(['em-open', 'g-open', 'd-open']);
  });

  it('asks before replacing an unsaved sequence', async () => {
    const user = userEvent.setup();
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    act(() => app.current.actions.addToDraft('c-open'));
    await user.click(screen.getByRole('button', { name: 'Open in Explore' }));
    const group = screen.getByRole('group', { name: 'Replace your current sequence?' });
    await user.click(within(group).getByRole('button', { name: 'Cancel' }));
    expect(app.current.state.route).toBe('library');
    expect(screen.getByRole('button', { name: 'Open in Explore' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Open in Explore' }));
    await user.click(screen.getByRole('button', { name: 'Replace and open' }));
    expect(app.current.state.route).toBe('explore');
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'd-open']);
  });

  it('exports JSON through a Blob download', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn((_: Blob) => 'blob:harmonia-test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    await user.click(screen.getByRole('button', { name: 'Save phrases to a file' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0];
    expect(blob.type).toBe('application/json');
    const parsed = JSON.parse(await readFileText(blob)) as { sequences: Sequence[] };
    expect(parsed.sequences.map((s) => s.name)).toEqual(['Morning']);
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toMatch(/^harmonia-phrases-\d{4}-\d{2}-\d{2}\.json$/);
    expect(screen.getByText('Saved 1 phrase to a file.')).toBeInTheDocument();
  });

  it('imports a file and reports errors without losing anything', async () => {
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const input = screen.getByLabelText('Choose a phrases file to import') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(['not json'], 'bad.json', { type: 'application/json' })] } });
    expect(await screen.findByText('Nothing was imported.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Import notes' })).getByText('The file is not valid JSON.')).toBeInTheDocument();
    expect(app.current.state.savedSequences).toHaveLength(1);

    const json = exportSequencesJson(
      [seq('b', 'Night', ['am-open', 'c-open', 'g-open']), seq('c', 'Broken', ['no-such-shape'])],
      CATALOG_VERSION,
    );
    fireEvent.change(input, { target: { files: [new File([json], 'phrases.json', { type: 'application/json' })] } });
    expect(await screen.findByText('Imported 1 phrase.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Import notes' })).toHaveTextContent(/Broken/);
    expect(app.current.state.savedSequences.map((s) => s.name).sort()).toEqual(['Morning', 'Night']);
    expect(within(phrases()).getByRole('heading', { level: 3, name: 'Night' })).toBeInTheDocument();
  });

  it('rejects a file that is too large before reading it', async () => {
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const importSpy = vi.spyOn(app.current.actions, 'importSequences');
    const input = screen.getByLabelText('Choose a phrases file to import') as HTMLInputElement;
    const big = new File(['x'], 'huge.json', { type: 'application/json' });
    const text = vi.fn(() => Promise.resolve('{}'));
    Object.defineProperty(big, 'size', { value: IMPORT_MAX_BYTES + 1 });
    Object.defineProperty(big, 'text', { value: text });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/That file is larger than 1 MB.*Nothing was imported\./)).toBeInTheDocument();
    expect(text).not.toHaveBeenCalled();
    expect(importSpy).not.toHaveBeenCalled();
    expect(app.current.state.savedSequences).toHaveLength(1);
  });

  it('plays a saved phrase from large diagrams with chord names hidden', async () => {
    const user = userEvent.setup();
    const { app, services } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const item = within(phrases()).getAllByRole('listitem').find((li) => li.textContent?.includes('Morning'))!;
    await user.click(within(item).getByText('Play from diagrams'));
    expect(within(item).getByRole('checkbox', { name: 'Hide chord names' })).toBeChecked();
    const shapes = within(item).getByRole('list', { name: 'Morning, shape by shape' });
    expect(within(shapes).getByRole('img', { name: 'Shape 1 of 3' })).toBeInTheDocument();
    expect(within(shapes).getByRole('list', { name: 'Shape 3 of 3, string by string, low E first' })).toBeInTheDocument();
    expect(within(shapes).queryByText('Em')).toBeNull();

    await user.click(within(item).getByRole('checkbox', { name: 'Hide chord names' }));
    expect(within(shapes).getByRole('img', { name: 'G chord diagram, shape 2 of 3' })).toBeInTheDocument();

    await user.click(within(item).getByRole('button', { name: /Play in Explore/ }));
    await waitFor(() => expect(services.audio.playProgression).toHaveBeenCalledTimes(1));
    expect(app.current.state.editingSequenceId).toBe('a');
  });

  it('lists learned shapes: self-reports apart from microphone-detected notes', async () => {
    const repositories = createMemoryRepositories();
    const at = '2026-01-01T00:00:00.000Z';
    await repositories.progress.recordShapeOutcome('em-open', 'got-it', at);
    await repositories.progress.recordShapeOutcome('g-open', 'try-again', at);
    await repositories.progress.recordNoteMatch(40, at);
    await repositories.progress.recordNoteMatch(40, at);
    const { app } = await renderWithApp(<LibraryScreen />, createTestServices({ repositories }));
    const section = screen.getByRole('region', { name: 'Learned shapes' });
    const comfortable = within(section).getByRole('list', { name: 'Comfortable shapes' });
    expect(comfortable).toHaveTextContent('Em');
    expect(comfortable).toHaveTextContent('Practised 1 time');
    expect(within(section).getByRole('list', { name: 'Shapes tried' })).toHaveTextContent('G');
    const notes = within(section).getByRole('list', { name: 'Notes detected by the microphone' });
    expect(notes).toHaveTextContent('E2');
    expect(notes).toHaveTextContent('Detected 2 times');
    expect(section).toHaveTextContent('your own report');

    await userEvent.setup().click(within(comfortable).getByRole('button', { name: 'Practise Em' }));
    expect(app.current.state.practice?.voicingId).toBe('em-open');
  });

  it('invites practice when nothing has been learned yet', async () => {
    await renderWithApp(<LibraryScreen />);
    expect(screen.getByRole('region', { name: 'Learned shapes' })).toHaveTextContent('Shapes appear here after you practise them.');
  });
});

describe('library helpers', () => {
  it('exportFileName uses the local date', () => {
    expect(exportFileName(new Date(2026, 11, 6))).toBe('harmonia-phrases-2026-12-06.json');
  });

  it('importSizeMessage accepts files up to the limit and explains larger ones calmly', () => {
    expect(importSizeMessage(IMPORT_MAX_BYTES)).toBeNull();
    expect(importSizeMessage(10, 5)).toMatch(/^That file is larger than 1 KB/);
    expect(formatBytes(1_000_000)).toBe('1 MB');
    expect(formatBytes(2_500_000)).toBe('2.5 MB');
    expect(formatBytes(500_000)).toBe('500 KB');
  });

  it('readFileText reads a Blob', async () => {
    expect(await readFileText(new Blob(['hello']))).toBe('hello');
  });
});
