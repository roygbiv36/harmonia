/**
 * Lumen's songbook (G3): the book frame (dialog, pages, keys, guitar gestures), the saved song pages (ported from the
 * Library), the learned shapes and "Keep a copy". The page being written and play-along have their own files.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../../app/testing';
import { CATALOG_VERSION, requireVoicing } from '../../../catalog';
import type { Sequence } from '../../../domain';
import { IMPORT_MAX_BYTES } from '../../../persistence';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { exportSequencesJson } from '../../../persistence/transfer';
import { renderWithApp } from '../../world/renderWithApp';
import { Songbook } from './Songbook';
import { seq, stubWide } from './testing';
import {
  activePage,
  bookPages,
  draftAtRisk,
  exportFileName,
  formatBytes,
  importSizeMessage,
  miniConstellation,
  readFileText,
  shapeDescription,
  spreadStart,
} from './model';

async function openBook(opts: { saved?: Sequence[]; songId?: string | null; page?: 'draft' | 'shapes' | 'copy'; repositories?: ReturnType<typeof createMemoryRepositories>; hold?: boolean } = {}) {
  const repositories = opts.repositories ?? createMemoryRepositories();
  for (const s of opts.saved ?? []) await repositories.sequences.save(s);
  const audio = new FakeAudioEngine('ready');
  audio.holdPlayback = opts.hold ?? false;
  const onClose = vi.fn();
  const services = createTestServices({ repositories, audio });
  const result = await renderWithApp(<Songbook open onClose={onClose} initialSongId={opts.songId ?? null} initialPage={opts.page ?? null} />, services);
  return { ...result, audio, onClose, user: userEvent.setup() };
}

const book = () => screen.getByRole('dialog', { name: 'Lumen’s songbook' });
const songPage = (name: string) => screen.getAllByTestId('song-page').find((p) => within(p).queryByRole('heading', { level: 2, name }))!;
const status = () => screen.getByTestId('songbook-status');

beforeEach(() => stubWide(false));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('songbook model', () => {
  it('orders the pages: title, one per song, the page being written, learned shapes, a copy', () => {
    const pages = bookPages([seq('a', 'A', ['em-open']), seq('b', 'B', ['g-open'])]);
    expect(pages.map((p) => p.kind)).toEqual(['title', 'song', 'song', 'draft', 'shapes', 'copy']);
    expect(spreadStart(3, 2)).toBe(2);
    expect(spreadStart(3, 1)).toBe(3);
    expect(activePage(pages, 0, 2)).toBe(1); // title | song A: the guitar acts on the song
    expect(activePage(pages, 4, 2)).toBe(4);
  });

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
    expect(shapeDescription(requireVoicing('em-open'))).toBe('string 5 fret 2 with finger 2, string 4 fret 2 with finger 3; open: strings 6, 3, 2, 1');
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

describe('the book', () => {
  it('is a modal dialog named Lumen’s songbook, a bound book (leather, spine, ribbon), not a card dashboard', async () => {
    await openBook();
    const dialog = book();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveFocus();
    expect(dialog.getAttribute('style')).toMatch(/songbook-leather\.svg/);
    expect(dialog.querySelector('img[src$="songbook-spine.svg"]')).not.toBeNull();
    expect(dialog.querySelector('img[src$="songbook-ribbon.svg"]')).not.toBeNull();
    expect(dialog.innerHTML).not.toMatch(/\b(?:bg|text|border|fill|stroke)-(?:red|rose)-/);
    // The frontispiece invites the Loom when there is no song yet, and teaches the guitar gestures.
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Lumen’s songbook' })).toBeInTheDocument();
    expect(screen.getByTestId('songbook-empty')).toHaveTextContent('At the Loom, walk a route of three or four stones');
    expect(within(dialog).getByRole('list', { name: 'Guitar gestures in the songbook' })).toHaveTextContent('next page');
    expect(screen.getByTestId('songbook-page-number')).toHaveTextContent('Page 1 of 4');
  });

  it('turns pages with the buttons, arrow keys and Page Up / Page Down, and announces each page', async () => {
    const { user } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])] });
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(songPage('Morning')).toBeInTheDocument();
    expect(status()).toHaveTextContent('Page 2 of 5: “Morning”.');
    book().focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('draft-page')).toBeInTheDocument();
    await user.keyboard('{PageDown}{PageDown}');
    expect(screen.getByTestId('copy-page')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(status()).toHaveTextContent('This is the last page.');
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByTestId('shapes-page')).toBeInTheDocument();
  });

  it('opens at a given song, and Escape or Close the book closes it', async () => {
    const { user, onClose } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open']), seq('b', 'Night', ['am-open', 'c-open'])], songId: 'b' });
    expect(songPage('Night')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Close the book' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('wide screens show a two-page spread (the guitar acts on the song of the spread)', async () => {
    stubWide(true);
    const { user } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open']), seq('b', 'Night', ['am-open', 'c-open'])] });
    expect(book()).toHaveAttribute('data-spread', 'true');
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument();
    expect(songPage('Morning')).toBeInTheDocument();
    expect(screen.getByTestId('songbook-page-number')).toHaveTextContent('Pages 1–2 of 6');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(songPage('Night')).toBeInTheDocument();
    expect(screen.getByTestId('draft-page')).toBeInTheDocument();
  });

  it('keeps Tab inside the book', async () => {
    const { user } = await openBook();
    const close = screen.getByRole('button', { name: 'Close the book' });
    close.focus();
    await user.tab();
    expect(book().contains(document.activeElement)).toBe(true);
  });

  it('the page and the controls carry their guitar strings (carved like signposts)', async () => {
    await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open'])], songId: 'a' });
    expect(screen.getByRole('button', { name: 'Previous page' })).toHaveAttribute('data-sign', 'A');
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('data-sign', 'D');
    expect(screen.getByRole('button', { name: 'Close the book' })).toHaveAttribute('data-sign', 'B');
    expect(within(songPage('Morning')).getByRole('button', { name: 'Play along' })).toHaveAttribute('data-sign', 'G');
  });
});

describe('guitar gestures in the book (GAME-DESIGN §9)', () => {
  async function live(opts: Parameters<typeof openBook>[0] = {}) {
    const r = await openBook(opts);
    await act(() => r.app.current.actions.startListening());
    return { ...r, l: r.services.listener() };
  }

  it('sets a listen focus while open (so the world does not hear), with the page’s chords as candidates', async () => {
    const { l, user } = await live({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])] });
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(['em-open', 'g-open', 'd-open']);
  });

  it('D twice turns the page, A twice turns back, B twice closes the book', async () => {
    const { l, onClose } = await live({ saved: [seq('a', 'Morning', ['em-open', 'g-open'])] });
    act(() => {
      l.pluck(50);
      l.pluck(50);
    });
    expect(songPage('Morning')).toBeInTheDocument();
    expect(status()).toHaveTextContent('D string: Page 2 of 5');
    act(() => {
      l.pluck(45);
      l.pluck(45);
    });
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument();
    act(() => {
      l.pluck(59);
      l.pluck(59);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a single pluck, or two different strings, does nothing; a strum between cancels a half-made gesture', async () => {
    const { l } = await live({ saved: [seq('a', 'Morning', ['em-open', 'g-open'])] });
    act(() => {
      l.pluck(50);
      l.pluck(55);
    });
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument();
    act(() => {
      l.pluck(50);
      l.heard({ verdict: 'match' });
      l.pluck(50);
    });
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument();
  });

  it('G twice starts and stops playing along; high E twice helps; low E twice plays the song', async () => {
    const { l, audio } = await live({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    act(() => {
      l.pluck(55);
      l.pluck(55);
    });
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum Em · chord 1 of 3');
    act(() => l.heard({ verdict: 'match' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum G · chord 2 of 3');
    act(() => {
      l.pluck(55);
      l.pluck(55);
    });
    expect(screen.queryByTestId('play-along-target')).toBeNull();
    act(() => {
      l.pluck(64);
      l.pluck(64);
    });
    expect(status()).toHaveTextContent(/^Lumen helps\. This is “Morning”/);
    act(() => {
      l.pluck(40);
      l.pluck(40);
    });
    await waitFor(() => expect(audio.playProgression).toHaveBeenCalledTimes(1));
    expect(audio.playProgression.mock.calls[0]?.[0].map((v) => (v as { id?: string }).id)).toEqual(['em-open', 'g-open', 'd-open']);
  });
});

describe('song pages (ported from the Library)', () => {
  it('draws each song with its constellation, shapes, symbols, tempo and date', async () => {
    await openBook({ saved: [seq('a', 'Morning', ['em-open', 'cmaj7-open', 'g-open']), seq('b', 'Night', ['am-open', 'c-open'])], songId: 'a' });
    const page = songPage('Morning');
    const stars = within(page).getByTestId('mini-constellation');
    expect(stars).toHaveAttribute('aria-hidden', 'true');
    expect(stars.querySelectorAll('[data-star]')).toHaveLength(3);
    const chords = within(page).getByRole('list', { name: 'Chords of Morning' });
    const items = within(chords).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('span')?.textContent)).toEqual(['Em', 'Cmaj7', 'G']);
    expect(chords.querySelectorAll('[data-shape]')).toHaveLength(3);
    expect(items[0]).toHaveTextContent(shapeDescription(requireVoicing('em-open')));
    expect(page).toHaveTextContent('3 chords · 90 BPM');
    expect(page.querySelector('time')).toHaveAttribute('dateTime', '2026-03-04T12:00:00.000Z');
    for (const name of ['Play Morning', 'Edit this page', 'Rename Morning', 'Delete Morning', 'Play along']) {
      expect(within(page).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(page).getByText('Play from shapes')).toBeInTheDocument();
  });

  it('renames inline, with Escape to cancel (the book stays open)', async () => {
    const { user, services, onClose } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    await user.click(screen.getByRole('button', { name: 'Rename Morning' }));
    const input = screen.getByLabelText('New name');
    expect(input).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('New name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Rename Morning' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Rename Morning' }));
    await user.clear(screen.getByLabelText('New name'));
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();
    await user.type(screen.getByLabelText('New name'), 'Dawn{Enter}');
    await waitFor(async () => expect((await services.repositories.sequences.get('a'))?.name).toBe('Dawn'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Dawn' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rename Dawn' })).toHaveFocus());
  });

  it('deletes only after an inline confirmation (never window.confirm), then shows the page before it', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    const { services } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    await user.click(screen.getByRole('button', { name: 'Delete Morning' }));
    const group = screen.getByRole('group', { name: 'Delete Morning?' });
    expect(group).toHaveTextContent('This cannot be undone.');
    expect(within(group).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await user.click(within(group).getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Delete Morning' })).toHaveFocus();
    expect(await services.repositories.sequences.get('a')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Delete Morning' }));
    await user.click(within(screen.getByRole('group', { name: 'Delete Morning?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryAllByTestId('song-page')).toHaveLength(0));
    expect(await services.repositories.sequences.get('a')).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(book()).toHaveFocus();
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument();
  });

  it('plays a song in place, lights its tablets and stars from the beat, pauses, and Stop stops it', async () => {
    const { user, audio, app } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a', hold: true });
    await user.click(screen.getByRole('button', { name: 'Play Morning' }));
    await waitFor(() => expect(audio.playProgression).toHaveBeenCalledTimes(1));
    expect(audio.playProgression.mock.calls[0]?.[0].map((v) => (v as { id?: string }).id)).toEqual(['em-open', 'g-open', 'd-open']);
    expect(app.current.state.route).toBe('world');
    act(() => audio.emitBeat(1, 0));
    const page = songPage('Morning');
    expect(page).toHaveAttribute('data-playing', 'true');
    expect(page.querySelector('[data-star="1"]')).toHaveAttribute('data-lit', 'true');
    expect(within(within(page).getByRole('list', { name: 'Chords of Morning' })).getAllByRole('listitem')[1]).toHaveAttribute('data-lit', 'true');
    expect(within(page).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    await user.click(within(page).getByRole('button', { name: 'Stop Morning' }));
    expect(audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(within(songPage('Morning')).getByRole('button', { name: 'Play Morning' })).toBeInTheDocument());
  });

  it('Edit this page opens the song on the page being written, asking first before replacing unkept chords', async () => {
    const { user, app } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    act(() => app.current.actions.addToDraft('c-open'));
    await user.click(screen.getByRole('button', { name: 'Edit this page' }));
    const group = screen.getByRole('group', { name: 'Replace the song you are writing?' });
    expect(within(group).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(group).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Edit this page' })).toHaveFocus();
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['c-open']);
    await user.click(screen.getByRole('button', { name: 'Edit this page' }));
    await user.click(screen.getByRole('button', { name: 'Replace and edit' }));
    await screen.findByTestId('draft-page');
    expect(app.current.state.editingSequenceId).toBe('a');
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'd-open']);
    expect(screen.getByRole('heading', { level: 2, name: 'Editing “Morning”' })).toBeInTheDocument();
  });

  it('changes a song’s tempo (loading it to play) and keeps the new tempo only when asked', async () => {
    const { user, app, services } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    const tempo = within(songPage('Morning')).getByTestId('song-tempo');
    expect(tempo).toHaveTextContent('90 BPM');
    await user.click(within(tempo).getByRole('button', { name: 'Faster' }));
    await waitFor(() => expect(app.current.state.draft.tempo).toBe(95));
    expect(app.current.state.editingSequenceId).toBe('a');
    expect((await services.repositories.sequences.get('a'))?.tempo).toBe(90);
    await user.click(within(tempo).getByRole('button', { name: 'Keep 95 BPM' }));
    await waitFor(async () => expect((await services.repositories.sequences.get('a'))?.tempo).toBe(95));
    expect(within(songPage('Morning')).getByText('3 chords · 95 BPM', { exact: false })).toBeInTheDocument();
  });

  it('plays from large shapes with chord names hidden (the small tablets hide theirs too)', async () => {
    const { user } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], songId: 'a' });
    const page = songPage('Morning');
    await user.click(within(page).getByText('Play from shapes'));
    expect(within(page).getByRole('checkbox', { name: 'Hide chord names' })).toBeChecked();
    const shapes = within(page).getByRole('list', { name: 'Morning, shape by shape' });
    expect(within(shapes).getByRole('img', { name: 'Shape 1 of 3' })).toBeInTheDocument();
    expect(within(shapes).getByRole('list', { name: 'Shape 3 of 3, string by string, low E first' })).toBeInTheDocument();
    expect(within(shapes).queryByText('Em')).toBeNull();
    expect(within(within(page).getByRole('list', { name: 'Chords of Morning' })).queryByText('Em')).toBeNull();
    await user.click(within(page).getByRole('checkbox', { name: 'Hide chord names' }));
    expect(within(shapes).getByRole('img', { name: 'G chord diagram, shape 2 of 3' })).toBeInTheDocument();
  });

  it('the empty book offers to keep the song being written', async () => {
    const { user, app } = await openBook();
    act(() => {
      app.current.actions.addToDraft('em-open');
      app.current.actions.addToDraft('g-open');
    });
    const keep = screen.getByRole('button', { name: /^Keep this song/ });
    expect(keep).toHaveAccessibleName('Keep this song Em – G');
    expect(keep.className).toMatch(/whitespace-normal/);
    await user.click(keep);
    await waitFor(() => expect(app.current.state.savedSequences).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(songPage('Em – G')).toBeInTheDocument();
  });
});

describe('keep a copy (export / import)', () => {
  it('exports JSON through a Blob download', async () => {
    const createObjectURL = vi.fn((_: Blob) => 'blob:harmonia-test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { user } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], page: 'copy' });
    await user.click(screen.getByRole('button', { name: 'Save songs to a file' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0];
    expect(blob.type).toBe('application/json');
    const parsed = JSON.parse(await readFileText(blob)) as { sequences: Sequence[] };
    expect(parsed.sequences.map((s) => s.name)).toEqual(['Morning']);
    expect(parsed.sequences[0]!.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'd-open']);
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toMatch(/^harmonia-phrases-\d{4}-\d{2}-\d{2}\.json$/);
    expect(screen.getByText('Saved 1 song to a file.')).toBeInTheDocument();
  });

  it('export is disabled with no songs; import is always there', async () => {
    await openBook({ page: 'copy' });
    expect(screen.getByRole('button', { name: 'Save songs to a file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import songs' })).toBeEnabled();
  });

  it('imports a file and reports errors calmly without losing anything', async () => {
    const { app } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], page: 'copy' });
    const input = screen.getByLabelText('Choose a songs file to import') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['not json'], 'bad.json', { type: 'application/json' })] } });
    expect(await screen.findByText('Nothing was imported.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Import notes' })).getByText('The file is not valid JSON.')).toBeInTheDocument();
    expect(app.current.state.savedSequences).toHaveLength(1);
    expect(screen.getByTestId('copy-page').innerHTML).not.toMatch(/\b(?:bg|text|border)-red-/);

    const json = exportSequencesJson([seq('b', 'Night', ['am-open', 'c-open', 'g-open']), seq('c', 'Broken', ['no-such-shape'])], CATALOG_VERSION);
    fireEvent.change(input, { target: { files: [new File([json], 'songs.json', { type: 'application/json' })] } });
    expect(await screen.findByText('Imported 1 song.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Import notes' })).toHaveTextContent(/Broken/);
    expect(app.current.state.savedSequences.map((s) => s.name).sort()).toEqual(['Morning', 'Night']);
  });

  it('rejects a file that is too large before reading it', async () => {
    const { app } = await openBook({ saved: [seq('a', 'Morning', ['em-open', 'g-open', 'd-open'])], page: 'copy' });
    const importSpy = vi.spyOn(app.current.actions, 'importSequences');
    const input = screen.getByLabelText('Choose a songs file to import') as HTMLInputElement;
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
});

describe('learned shapes: detected vs self-reported (ADR 0016)', () => {
  it('keeps your own reports, what listening heard and microphone notes in separate sections', async () => {
    const repositories = createMemoryRepositories();
    const at = '2026-01-01T00:00:00.000Z';
    await repositories.progress.recordShapeOutcome('em-open', 'got-it', at);
    await repositories.progress.recordShapeOutcome('g-open', 'try-again', at);
    await repositories.progress.recordShapeHeard('em7-open', at);
    await repositories.progress.recordShapeHeard('em7-open', at);
    await repositories.progress.recordNoteMatch(40, at);
    await repositories.progress.recordNoteMatch(40, at);
    const { app, user } = await openBook({ repositories, page: 'shapes' });
    const page = screen.getByTestId('shapes-page');
    const comfortable = within(page).getByRole('list', { name: 'Comfortable shapes' });
    expect(within(comfortable).getByRole('listitem')).toHaveAttribute('data-lit', 'true');
    expect(comfortable).toHaveTextContent('Practiced 1 time');
    expect(comfortable.closest('section')).toHaveAttribute('data-evidence', 'self-report');
    const tried = within(page).getByRole('list', { name: 'Shapes tried' });
    expect(within(tried).getByRole('listitem')).toHaveAttribute('data-lit', 'false');
    expect(within(tried).queryByTestId('shape-heard')).toBeNull();
    const heard = within(page).getByRole('list', { name: 'Shapes heard by listening' });
    expect(heard.closest('section')).toHaveAttribute('data-evidence', 'detected');
    expect(within(heard).getByTestId('shape-heard')).toHaveTextContent('Heard 2 times');
    expect(within(heard).getAllByRole('listitem')).toHaveLength(1);
    expect(within(page).getByTestId('songbook-heard-note')).toHaveTextContent('kept apart from your own reports');
    expect(within(page).getByTestId('songbook-heard-note')).toHaveTextContent('real-guitar accuracy not yet measured');
    const notes = within(page).getByRole('list', { name: 'Notes detected by the microphone' });
    expect(notes).toHaveTextContent('E2');
    expect(notes).toHaveTextContent('Detected 2 times');
    expect(page).toHaveTextContent('your own report');

    await user.click(within(comfortable).getByRole('button', { name: 'Practice Em' }));
    expect(app.current.state.practice?.voicingId).toBe('em-open');
  });

  it('invites practice when nothing has been learned yet', async () => {
    await openBook({ page: 'shapes' });
    expect(screen.getByTestId('shapes-page')).toHaveTextContent('Shapes appear here after you practice them.');
  });
});
