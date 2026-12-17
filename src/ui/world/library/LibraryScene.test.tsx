import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../../app/testing';
import { CATALOG_VERSION, requireVoicing } from '../../../catalog';
import type { Sequence } from '../../../domain';
import { IMPORT_MAX_BYTES } from '../../../persistence';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { exportSequencesJson } from '../../../persistence/transfer';
import { renderWithApp } from '../renderWithApp';
import { LibraryScene } from './LibraryScene';
import {
  draftAtRisk,
  exportFileName,
  formatBytes,
  importSizeMessage,
  miniConstellation,
  readFileText,
  shapeDescription,
} from './model';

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
  const result = await renderWithApp(<LibraryScene />, services);
  act(() => result.app.current.actions.navigate('library'));
  return result;
}

const phrases = () => screen.getByRole('region', { name: 'Your phrases' });
const plate = (name: string) => screen.getAllByTestId('path-plate').find((li) => within(li).queryByRole('heading', { level: 3, name }))!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LibraryScene', () => {
  it('has one h1, no tab bar, and an inviting empty state that leads to Explore', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<LibraryScene />);
    act(() => app.current.actions.navigate('library'));
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(/^Library/);
    expect(screen.queryByRole('navigation', { name: /main|tabs/i })).toBeNull();
    const empty = screen.getByTestId('library-empty');
    expect(empty).toHaveTextContent('Your atlas is waiting for its first path.');
    expect(screen.getByRole('button', { name: 'Save phrases to a file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import phrases' })).toBeEnabled();
    await user.click(within(empty).getByRole('button', { name: 'Go to Explore' }));
    expect(app.current.state.route).toBe('explore');
  });

  it('the empty state offers to keep the current phrase when there is one', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<LibraryScene />);
    act(() => {
      app.current.actions.addToDraft('em-open');
      app.current.actions.addToDraft('g-open');
    });
    // "Keep this phrase" with the chords on a second line (wraps at 320 px instead of overflowing).
    const keep = screen.getByRole('button', { name: /^Keep this phrase/ });
    expect(keep).toHaveAccessibleName('Keep this phrase Em – G');
    expect(keep.className).toMatch(/whitespace-normal/);
    await user.click(keep);
    await waitFor(() => expect(app.current.state.savedSequences).toHaveLength(1));
    expect(within(phrases()).getByRole('heading', { level: 3, name: 'Em – G' })).toBeInTheDocument();
  });

  it('draws each saved path as a constellation with its shapes, symbols, tempo and date', async () => {
    await withSaved(seq('a', 'Morning', ['em-open', 'cmaj7-open', 'g-open']), seq('b', 'Night', ['am-open', 'c-open']));
    expect(screen.getAllByTestId('path-plate')).toHaveLength(2);
    const item = plate('Morning');
    const stars = within(item).getByTestId('mini-constellation');
    expect(stars).toHaveAttribute('aria-hidden', 'true');
    expect(stars.querySelectorAll('[data-star]')).toHaveLength(3);
    const chords = within(item).getByRole('list', { name: 'Chords of Morning' });
    const items = within(chords).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('span')?.textContent)).toEqual(['Em', 'Cmaj7', 'G']);
    // Each chord is a real shape (engraved, with finger numbers) and described in words for screen readers.
    expect(chords.querySelectorAll('[data-shape]')).toHaveLength(3);
    expect(items[0]).toHaveTextContent(shapeDescription(requireVoicing('em-open')));
    expect(item).toHaveTextContent('3 chords · 90 BPM');
    expect(item.querySelector('time')).toHaveAttribute('dateTime', '2026-03-04T12:00:00.000Z');
  });

  it('each path rests on its own shelf, with every control kept with it (no card grid)', async () => {
    await withSaved(seq('a', 'Morning', ['em-open', 'cmaj7-open', 'g-open']));
    const item = plate('Morning');
    // A single column of niches (an ordered list), never a grid.
    expect(item.parentElement!.tagName).toBe('OL');
    expect(item.parentElement!.className).not.toMatch(/grid/);
    for (const name of ['Play Morning', 'Open in phrase', 'Open in Explore', 'Rename Morning', 'Delete Morning']) {
      expect(within(item).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(item).getByText('Play from shapes')).toBeInTheDocument();
    expect(within(item).getByTestId('mini-constellation')).toBeInTheDocument();
    // Learned shapes use US English.
    expect(screen.getByRole('region', { name: 'Learned shapes' })).toHaveTextContent('practiced');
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
    expect(within(group).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await user.click(within(group).getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Delete Morning' })).toHaveFocus();
    expect(await services.repositories.sequences.get('a')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Delete Morning' }));
    await user.click(within(screen.getByRole('group', { name: 'Delete Morning?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByTestId('library-empty')).toBeInTheDocument());
    expect(await services.repositories.sequences.get('a')).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2, name: 'Your phrases' })).toHaveFocus();
  });

  it('opens a path in the phrase scene (Back returns to the Library) or in Explore', async () => {
    const user = userEvent.setup();
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    await user.click(within(plate('Morning')).getByRole('button', { name: 'Open in phrase' }));
    expect(app.current.state.route).toBe('phrase');
    expect(app.current.state.editingSequenceId).toBe('a');
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'd-open']);
    act(() => app.current.actions.navigateBack());
    expect(app.current.state.route).toBe('library');

    await user.click(within(plate('Morning')).getByRole('button', { name: 'Open in Explore' }));
    expect(app.current.state.route).toBe('explore');
  });

  it('plays a path in place, lights its stars from the beat, and Stop stops it', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    await repositories.sequences.save(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const audio = new FakeAudioEngine('ready');
    audio.holdPlayback = true;
    const { app } = await renderWithApp(<LibraryScene />, createTestServices({ repositories, audio }));
    act(() => app.current.actions.navigate('library'));
    await user.click(screen.getByRole('button', { name: 'Play Morning' }));
    await waitFor(() => expect(audio.playProgression).toHaveBeenCalledTimes(1));
    expect(audio.playProgression.mock.calls[0]?.[0].map((v) => (v as { id?: string }).id)).toEqual(['em-open', 'g-open', 'd-open']);
    expect(app.current.state.route).toBe('library');
    act(() => audio.emitBeat(1, 0));
    const item = plate('Morning');
    expect(item).toHaveAttribute('data-playing', 'true');
    expect(item.querySelector('[data-star="1"]')).toHaveAttribute('data-lit', 'true');
    expect(item.querySelector('[data-star="0"]')).toHaveAttribute('data-lit', 'false');
    const stop = within(item).getByRole('button', { name: 'Stop Morning' });
    await user.click(stop);
    expect(audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(within(plate('Morning')).getByRole('button', { name: 'Play Morning' })).toBeInTheDocument());
  });

  it('asks before replacing an unsaved phrase', async () => {
    const user = userEvent.setup();
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    act(() => app.current.actions.addToDraft('c-open'));
    await user.click(screen.getByRole('button', { name: 'Open in Explore' }));
    const group = screen.getByRole('group', { name: 'Replace your current phrase?' });
    expect(within(group).getByRole('button', { name: 'Cancel' })).toHaveFocus();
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

  it('imports a file and reports errors calmly without losing anything', async () => {
    const { app } = await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const input = screen.getByLabelText('Choose a phrases file to import') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(['not json'], 'bad.json', { type: 'application/json' })] } });
    expect(await screen.findByText('Nothing was imported.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Import notes' })).getByText('The file is not valid JSON.')).toBeInTheDocument();
    expect(app.current.state.savedSequences).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Keep a copy' }).innerHTML).not.toMatch(/\b(?:bg|text|border)-red-/);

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

  it('plays from large shapes with chord names hidden (the small chips hide theirs too)', async () => {
    const user = userEvent.setup();
    await withSaved(seq('a', 'Morning', ['em-open', 'g-open', 'd-open']));
    const item = plate('Morning');
    await user.click(within(item).getByText('Play from shapes'));
    expect(within(item).getByRole('checkbox', { name: 'Hide chord names' })).toBeChecked();
    const shapes = within(item).getByRole('list', { name: 'Morning, shape by shape' });
    expect(within(shapes).getByRole('img', { name: 'Shape 1 of 3' })).toBeInTheDocument();
    expect(within(shapes).getByRole('list', { name: 'Shape 3 of 3, string by string, low E first' })).toBeInTheDocument();
    expect(within(shapes).queryByText('Em')).toBeNull();
    expect(within(within(item).getByRole('list', { name: 'Chords of Morning' })).queryByText('Em')).toBeNull();

    await user.click(within(item).getByRole('checkbox', { name: 'Hide chord names' }));
    expect(within(shapes).getByRole('img', { name: 'G chord diagram, shape 2 of 3' })).toBeInTheDocument();
  });

  it('hangs learned shapes on a rail: self-reports apart from microphone-detected notes', async () => {
    const repositories = createMemoryRepositories();
    const at = '2026-01-01T00:00:00.000Z';
    await repositories.progress.recordShapeOutcome('em-open', 'got-it', at);
    await repositories.progress.recordShapeOutcome('g-open', 'try-again', at);
    await repositories.progress.recordNoteMatch(40, at);
    await repositories.progress.recordNoteMatch(40, at);
    const { app } = await renderWithApp(<LibraryScene />, createTestServices({ repositories }));
    const section = screen.getByRole('region', { name: 'Learned shapes' });
    const comfortable = within(section).getByRole('list', { name: 'Comfortable shapes' });
    expect(within(comfortable).getByRole('listitem')).toHaveAttribute('data-lit', 'true');
    expect(comfortable).toHaveTextContent('Practiced 1 time');
    const tried = within(section).getByRole('list', { name: 'Shapes tried' });
    expect(within(tried).getByRole('listitem')).toHaveAttribute('data-lit', 'false');
    const notes = within(section).getByRole('list', { name: 'Notes detected by the microphone' });
    expect(notes).toHaveTextContent('E2');
    expect(notes).toHaveTextContent('Detected 2 times');
    expect(section).toHaveTextContent('your own report');
    expect(section).toHaveTextContent('accuracy not yet measured');

    await userEvent.setup().click(within(comfortable).getByRole('button', { name: 'Practice Em' }));
    expect(app.current.state.practice?.voicingId).toBe('em-open');
  });

  it('invites practice when nothing has been learned yet', async () => {
    await renderWithApp(<LibraryScene />);
    expect(screen.getByRole('region', { name: 'Learned shapes' })).toHaveTextContent('Shapes appear here after you practice them.');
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

  it('miniConstellation is deterministic, in the unit box, one star per chord', () => {
    const ids = ['em-open', 'g-open', 'd-open', 'c-open'];
    const a = miniConstellation(ids);
    expect(a).toEqual(miniConstellation(ids));
    expect(a).toHaveLength(4);
    for (const p of a) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(1);
    }
    expect(miniConstellation([])).toEqual([]);
    expect(miniConstellation(['g-open', 'em-open'])).not.toEqual(miniConstellation(['em-open', 'g-open']));
  });

  it('shapeDescription reads a shape string by string', () => {
    expect(shapeDescription(requireVoicing('em-open'))).toBe(
      'string 5 fret 2 with finger 2, string 4 fret 2 with finger 3; open: strings 6, 3, 2, 1',
    );
  });

  it('draftAtRisk: only unsaved chords that differ from the target are at risk', () => {
    const saved = seq('a', 'Morning', ['em-open', 'g-open']);
    const draft = { ...saved, id: 'draft' };
    expect(draftAtRisk({ draft: { ...draft, entries: [] }, editingSequenceId: null, savedSequences: [saved] }, 'a')).toBe(false);
    expect(draftAtRisk({ draft, editingSequenceId: 'a', savedSequences: [saved] }, null)).toBe(false);
    expect(draftAtRisk({ draft, editingSequenceId: null, savedSequences: [saved] }, 'a')).toBe(false);
    const other = seq('draft', '', ['c-open']);
    expect(draftAtRisk({ draft: other, editingSequenceId: null, savedSequences: [saved] }, 'a')).toBe(true);
  });
});

describe('Learned shapes: detected vs self-reported evidence (ADR 0016)', () => {
  it('shows "Heard N times" for shapes listening matched, apart from the comfortable self-report', async () => {
    const repositories = createMemoryRepositories();
    await repositories.progress.recordShapeHeard('em7-open', '2026-12-17T10:00:00.000Z');
    await repositories.progress.recordShapeHeard('em7-open', '2026-12-17T10:01:00.000Z');
    const services = createTestServices({ repositories, audio: new FakeAudioEngine('ready') });
    const result = await renderWithApp(<LibraryScene />, services);
    act(() => result.app.current.actions.navigate('library'));
    const learned = screen.getByRole('region', { name: 'Learned shapes' });
    const tried = within(learned).getByRole('list', { name: 'Shapes tried' });
    expect(within(tried).getByTestId('shape-heard')).toHaveTextContent('Heard 2 times');
    expect(within(learned).getByTestId('library-heard-note')).toHaveTextContent('kept apart from your own reports');
    expect(within(learned).getByTestId('library-heard-note')).toHaveTextContent('real-guitar accuracy not yet measured');
    expect(within(learned).queryByRole('list', { name: 'Comfortable shapes' })).toBeNull();
  });
});
