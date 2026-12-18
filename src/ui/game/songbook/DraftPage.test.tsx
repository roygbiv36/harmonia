/**
 * The page being written (ported from the phrase scene) and play-along / record by playing (ported from PhraseListen,
 * ADR 0016), driven by the scripted listener: Lumen hops stone to stone only on a heard match (learner's pace), near
 * misses mark a change as retried, uncertain tilts Lumen's head and changes nothing; recording appends identified
 * chords and skips repeats; without listening, "Next" moves Lumen by hand.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioEngine, createTestServices, withStrings } from '../../../app/testing';
import { requireVoicing } from '../../../catalog';
import type { Sequence } from '../../../domain';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { renderWithApp } from '../../world/renderWithApp';
import { summaryWords } from './listening';
import { entryLabel, movesBetween } from './model';
import { changeSummary, playAlongCandidates, playAlongHeard, recordCandidates, startPlayAlong } from './playAlong';
import { Songbook } from './Songbook';
import { seq, stubWide } from './testing';

async function renderDraft(voicingIds: string[] = ['em-open', 'g-open', 'd-open', 'c-open'], opts: { saved?: Sequence[]; hold?: boolean; listen?: boolean } = {}) {
  const repositories = createMemoryRepositories();
  for (const s of opts.saved ?? []) await repositories.sequences.save(s);
  const audio = new FakeAudioEngine('ready');
  audio.holdPlayback = opts.hold ?? false;
  const services = createTestServices({ repositories, audio });
  const result = await renderWithApp(<Songbook open onClose={() => undefined} initialPage="draft" />, services);
  act(() => {
    for (const id of voicingIds) result.app.current.actions.addToDraft(id);
  });
  if (opts.listen) await act(() => result.app.current.actions.startListening());
  return { ...result, audio, user: userEvent.setup() };
}

const page = () => screen.getByTestId('draft-page');
const chordList = () => screen.getByRole('list', { name: 'Song chords' });
const chordButtons = () => within(chordList()).getAllByRole('button');
const panel = () => within(page()).getByTestId('play-along');
const symbols = (app: { current: { state: { draft: { entries: { voicingId: string }[] } } } }) => app.current.state.draft.entries.map((e) => e.voicingId);

beforeEach(() => stubWide(false));
afterEach(() => vi.unstubAllGlobals());

describe('draft model', () => {
  it('counts finger moves between consecutive shapes', () => {
    expect(movesBetween([requireVoicing('em-open'), requireVoicing('em7-open')])).toEqual([1]);
  });

  it('labels a chord with symbol, beats, position and the move from the chord before', () => {
    const entry = { key: 'k', voicing: requireVoicing('g-open'), beats: 2 };
    expect(entryLabel(entry, 1, 4, 3)).toBe('G, 2 beats, position 2 of 4, 3 fingers move from the chord before');
    expect(entryLabel({ ...entry, beats: 1 }, 0, 1, null)).toBe('G, 1 beat, position 1 of 1');
  });
});

describe('the page being written', () => {
  it('shows the song as engraved tablets in order', async () => {
    await renderDraft();
    expect(within(page()).getByRole('heading', { level: 2, name: 'A new song' })).toBeInTheDocument();
    expect(screen.getByTestId('draft-chords')).toHaveAttribute('data-count', '4');
    expect(chordButtons().map((b) => b.getAttribute('data-label')?.split(',')[0])).toEqual(['Em', 'G', 'D', 'C']);
    expect(chordButtons()[1]).toHaveAccessibleName(/^G, 4 beats, position 2 of 4/);
  });

  it('an empty page invites adding the chord Lumen stands on', async () => {
    const { user, app } = await renderDraft([]);
    expect(screen.getByTestId('draft-empty')).toBeInTheDocument();
    expect(within(page()).getByRole('button', { name: 'Play song' })).toBeDisabled();
    await user.click(within(page()).getByRole('button', { name: /^Add / }));
    expect(app.current.state.draft.entries).toHaveLength(1);
  });

  it('edits: select a chord, move it earlier / later (keeping focus), change its beats and remove it', async () => {
    const { user, app } = await renderDraft();
    await user.click(chordButtons()[1]!);
    expect(chordButtons()[1]).toHaveAttribute('aria-pressed', 'true');
    const editor = screen.getByTestId('entry-editor');
    expect(editor).toHaveAccessibleName('G, position 2 of 4');

    await user.click(within(editor).getByRole('button', { name: 'Move earlier' }));
    expect(symbols(app)).toEqual(['g-open', 'em-open', 'd-open', 'c-open']);
    expect(within(screen.getByTestId('entry-editor')).getByRole('button', { name: 'Move earlier' })).toBeDisabled();
    await user.click(within(screen.getByTestId('entry-editor')).getByRole('button', { name: 'Move later' }));
    await user.click(within(screen.getByTestId('entry-editor')).getByRole('button', { name: 'Move later' }));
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

  it('Escape closes the chord editor, not the book', async () => {
    const { user } = await renderDraft();
    await user.click(chordButtons()[1]!);
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('entry-editor')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Lumen’s songbook' })).toBeInTheDocument();
  });

  it('keeps voicing identity: the exact shape added stays on the page', async () => {
    const { app } = await renderDraft(['em-open', 'em7-open']);
    expect(symbols(app)).toEqual(['em-open', 'em7-open']);
    expect(chordButtons().map((b) => b.getAttribute('data-label')?.split(',')[0])).toEqual(['Em', 'Em7']);
  });

  it('arrow keys move focus along the tablets (and do not turn the page)', async () => {
    const { user } = await renderDraft();
    chordButtons()[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(chordButtons()[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(chordButtons()[3]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(chordButtons()[0]).toHaveFocus();
    expect(page()).toBeInTheDocument();
  });

  it('tempo steps within 40–160 and starts at the default 80', async () => {
    const { user, app } = await renderDraft([]);
    expect(app.current.state.draft.tempo).toBe(80);
    await user.click(within(page()).getByRole('button', { name: 'Faster' }));
    expect(app.current.state.draft.tempo).toBe(85);
    expect(within(page()).getByText('85 BPM')).toBeInTheDocument();
  });

  it('Play turns into Stop; the tablets follow the engine beat, not a timer', async () => {
    const { user, audio } = await renderDraft(undefined, { hold: true });
    await user.click(within(page()).getByRole('button', { name: 'Play song' }));
    await waitFor(() => expect(audio.playProgression).toHaveBeenCalledTimes(1));
    const stop = await screen.findByTestId('songbook-stop');
    expect(stop).toHaveAccessibleName('Stop');
    expect(within(page()).getByRole('button', { name: 'Pause' })).toBeInTheDocument();

    act(() => audio.emitBeat(2, 1));
    const lights = [...document.querySelectorAll('[data-beats="2"] circle')].map((c) => c.getAttribute('data-lit'));
    expect(lights).toEqual(['true', 'true', 'false', 'false']);
    expect(document.querySelector('[data-beats="1"] circle')).toHaveAttribute('data-lit', 'false');
    expect(chordButtons()[2]).toHaveAttribute('aria-current', 'step');
    act(() => audio.emitBeat(3, 0));
    expect(chordButtons()[3]).toHaveAttribute('aria-current', 'step');
    expect(chordButtons()[2]).not.toHaveAttribute('aria-current');

    await user.click(within(page()).getByRole('button', { name: 'Pause' }));
    expect(within(page()).getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    await user.click(stop);
    expect(audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(within(page()).getByRole('button', { name: 'Play song' })).toBeInTheDocument());
    expect(within(page()).queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('keeps the song inline with a name (never window.prompt); 3+ chords bloom the first-phrase marker', async () => {
    const prompt = vi.fn();
    vi.stubGlobal('prompt', prompt);
    const { user, app, services } = await renderDraft(['em-open', 'g-open', 'd-open']);
    await user.click(within(page()).getByRole('button', { name: 'Keep this song' }));
    const form = screen.getByRole('form', { name: 'Keep this song' });
    const input = within(form).getByLabelText('Name for this song');
    expect(input).toHaveFocus();
    await user.type(input, 'Evening{Enter}');
    await waitFor(() => expect(app.current.state.savedSequences.map((s) => s.name)).toEqual(['Evening']));
    expect(prompt).not.toHaveBeenCalled();
    expect(await screen.findByTestId('songbook-bloom')).toBeInTheDocument();
    await waitFor(() => expect(app.current.state.progress.markers.some((m) => m.id === 'first-phrase')).toBe(true));
    expect((await services.repositories.sequences.list()).map((s) => s.name)).toEqual(['Evening']);
    expect(within(page()).getByRole('button', { name: 'Save changes' })).toHaveFocus();
    expect(within(page()).getByRole('heading', { level: 2, name: 'Editing “Evening”' })).toBeInTheDocument();
  });

  it('Escape cancels the keep form without saving (the book stays open)', async () => {
    const { user, app } = await renderDraft(['em-open', 'g-open']);
    await user.click(within(page()).getByRole('button', { name: 'Keep this song' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('form', { name: 'Keep this song' })).toBeNull();
    expect(app.current.state.savedSequences).toHaveLength(0);
    expect(within(page()).getByRole('button', { name: 'Keep this song' })).toHaveFocus();
  });

  it('turning pages never saves', async () => {
    const { app, user, services } = await renderDraft(['em-open', 'g-open']);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(app.current.state.savedSequences).toHaveLength(0);
    expect(await services.repositories.sequences.list()).toHaveLength(0);
  });

  it('New song asks first when chords are not kept', async () => {
    const { user, app } = await renderDraft(['em-open', 'g-open']);
    await user.click(within(page()).getByRole('button', { name: 'New song' }));
    const group = screen.getByRole('group', { name: 'Start a new song?' });
    expect(within(group).getByRole('button', { name: 'Keep this one' })).toHaveFocus();
    await user.click(within(group).getByRole('button', { name: 'Keep this one' }));
    expect(app.current.state.draft.entries).toHaveLength(2);
    await user.click(within(page()).getByRole('button', { name: 'New song' }));
    await user.click(screen.getByRole('button', { name: 'Start new' }));
    expect(app.current.state.draft.entries).toHaveLength(0);
  });

  it('never uses red styling', async () => {
    await renderDraft();
    expect(page().innerHTML).not.toMatch(/\b(?:bg|text|border|fill|stroke)-(?:red|rose)-/);
  });
});

describe('play-along model', () => {
  it('advances on a match, counts misses, ignores uncertain', () => {
    let s = startPlayAlong(3);
    expect(playAlongHeard(s, 'uncertain')).toBe(s);
    s = playAlongHeard(s, 'match');
    expect(s.index).toBe(1);
    s = playAlongHeard(s, 'not-yet');
    s = playAlongHeard(s, 'close');
    expect(s.index).toBe(1);
    s = playAlongHeard(s, 'match');
    s = playAlongHeard(s, 'match');
    expect(s.done).toBe(true);
    expect(s.results).toEqual(['clean', 'retried', 'clean']);
    const ids = ['em-open', 'g-open', 'd-open'];
    expect(changeSummary(ids.map(requireVoicing), s)).toEqual([
      { fromName: 'Em', toName: 'G', clean: false },
      { fromName: 'G', toName: 'D', clean: true },
    ]);
    expect(summaryWords(ids, s)).toBe('That’s the whole song. Em to G: took a few tries. G to D: clean.');
  });

  it('keeps candidate sets small', () => {
    expect(playAlongCandidates(['a', 'b', 'a', 'c'], 1)).toEqual(['a', 'b']);
    expect(playAlongCandidates(['a', 'b', 'c'], 0)).toEqual(['a', 'b']);
    const rec = recordCandidates('em-open');
    expect(rec[0]).toBe('em-open');
    expect(rec).toContain('em7-open');
    expect(rec.length).toBeLessThanOrEqual(6);
  });
});

describe('playing along (the song as stepping stones)', () => {
  it('follows at the learner’s pace: matches hop Lumen on, misses and uncertain strums do not', async () => {
    const { services, user } = await renderDraft(['em-open', 'g-open', 'd-open'], { listen: true });
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    const l = services.listener();
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(['em-open', 'g-open']);
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum Em · chord 1 of 3');
    expect(screen.getByTestId('stone-path')).toHaveAttribute('data-index', '0');

    act(() => l.heard({ verdict: 'uncertain' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 1 of 3');
    expect(screen.getByTestId('play-along-feedback')).toHaveTextContent('Lumen tilts its head. Didn’t quite catch that — strum again.');
    expect(document.querySelector('[data-lumen]')).toHaveAttribute('data-tilt', 'true');

    act(() => l.heard({ verdict: 'match' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum G · chord 2 of 3');
    expect(screen.getByTestId('stone-path')).toHaveAttribute('data-index', '1');
    expect(document.querySelector('[data-stone="0"]')).toHaveAttribute('data-state', 'clean');
    expect(document.querySelector('[data-lumen]')).toHaveAttribute('data-tilt', 'false');
    expect(l.expectation).toBe('g-open');
    // the tablet being followed is marked as the current step
    expect(chordButtons()[1]).toHaveAttribute('aria-current', 'step');

    act(() => l.heard({ verdict: 'not-yet', perString: withStrings('g-open', [{ string: 0, status: 'wrong-note', heardMidi: 40 }]) }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 2 of 3');
    expect(screen.getByTestId('play-along-feedback')).toHaveTextContent('Not quite G yet');

    act(() => l.heard({ verdict: 'match' }));
    act(() => l.heard({ verdict: 'match' }));
    const summary = screen.getByTestId('play-along-summary');
    const items = within(summary).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Em → G: took a few tries', 'G → D: clean']);
    expect(items.map((li) => li.getAttribute('data-clean'))).toEqual(['false', 'true']);
    expect(screen.getByTestId('play-along-feedback')).toHaveTextContent('That’s the whole song.');
    expect(within(panel()).getAllByText(/tested on synthetic audio/).length).toBeGreaterThanOrEqual(1);

    await user.click(within(summary).getByRole('button', { name: 'Done' }));
    expect(panel()).toHaveAttribute('data-mode', 'none');
  });

  it('ignores plucks and verdicts about another chord; Play song ends the play-along', async () => {
    const { services, user } = await renderDraft(['em-open', 'g-open'], { listen: true });
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    const l = services.listener();
    act(() => l.heard({ verdict: 'match', kind: 'pluck' }));
    act(() => l.heard({ verdict: 'match', expectedId: 'c-open' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 1 of 2');
    await user.click(within(page()).getByRole('button', { name: 'Play song' }));
    expect(panel()).toHaveAttribute('data-mode', 'none');
    expect(services.audio.playProgression).toHaveBeenCalled();
  });

  it('changing the song stops playing along with it', async () => {
    const { user, app } = await renderDraft(['em-open', 'g-open'], { listen: true });
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    act(() => app.current.actions.addToDraft('d-open'));
    expect(panel()).toHaveAttribute('data-mode', 'none');
  });

  it('needs two chords', async () => {
    await renderDraft(['em-open'], { listen: true });
    expect(within(panel()).getByRole('button', { name: 'Play along' })).toBeDisabled();
  });

  it('without listening, Next moves Lumen on by hand, and Listen to my guitar is offered', async () => {
    const { services, user } = await renderDraft(['em-open', 'g-open']);
    expect(services.createListener).not.toHaveBeenCalled();
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    await user.click(within(panel()).getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum G · chord 2 of 2');
    await user.click(within(panel()).getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('play-along-summary')).toBeInTheDocument();
    await user.click(within(panel()).getByRole('button', { name: 'Done' }));
    await user.click(within(panel()).getByRole('button', { name: 'Listen to my guitar' }));
    expect(services.createListener).toHaveBeenCalledTimes(1);
  });

  it('listening stopping ends the mode', async () => {
    const { user, app } = await renderDraft(['em-open', 'g-open'], { listen: true });
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    act(() => app.current.actions.stopListening());
    expect(panel()).toHaveAttribute('data-mode', 'none');
    expect(within(panel()).getByRole('button', { name: 'Listen to my guitar' })).toBeInTheDocument();
  });
});

describe('record by playing', () => {
  it('appends each identified chord, skips a repeat, and says what it heard', async () => {
    const { services, user, app } = await renderDraft(['em-open'], { listen: true });
    const record = screen.getByTestId('record');
    await user.click(within(record).getByRole('button', { name: 'Record by playing' }));
    const toggle = within(record).getByRole('button', { name: 'Record by playing' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const l = services.listener();
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(recordCandidates('em-open'));

    act(() => l.heard({ identified: 'em-open' })); // the last chord again: skipped
    act(() => l.heard({ identified: 'em7-open' }));
    act(() => l.heard({ identified: 'em7-open' })); // repeat: skipped
    act(() => l.heard({ verdict: 'uncertain', identified: null }));
    expect(symbols(app)).toEqual(['em-open', 'em7-open']);
    expect(screen.getByTestId('record-log')).toHaveTextContent('Heard Em7 — added');
    expect(screen.getByTestId('record-feedback')).toHaveTextContent('Didn’t quite catch that — strum again.');
    expect(l.expectation).toBe('em7-open'); // listens around the new last chord

    await user.click(toggle);
    expect(screen.getByTestId('record')).toHaveAttribute('data-mode', 'none');
    act(() => l.heard({ identified: 'g-open' }));
    expect(app.current.state.draft.entries).toHaveLength(2);
  });
});

describe('keeping a song on a two-page spread', () => {
  it('the page being written stays in view (with focus on Save changes) when keeping it adds a song page before it', async () => {
    stubWide(true);
    const { user, app } = await renderDraft(['em-open', 'g-open']);
    expect(screen.getByTestId('songbook-title')).toBeInTheDocument(); // title | the page being written
    await user.click(within(page()).getByRole('button', { name: 'Keep this song' }));
    await user.type(within(page()).getByLabelText('Name for this song'), 'Dusk{Enter}');
    await waitFor(() => expect(app.current.state.savedSequences).toHaveLength(1));
    expect(screen.queryByTestId('songbook-title')).toBeNull(); // the book turned with the page
    await waitFor(() => expect(within(page()).getByRole('button', { name: 'Save changes' })).toHaveFocus());
  });
});

describe('opening the book on the page being written from a saved song', () => {
  it('Edit this page without unkept chords goes straight to the page', async () => {
    const repositories = createMemoryRepositories();
    await repositories.sequences.save(seq('m', 'Morning', ['am-open', 'c-open', 'g-open']));
    const services = createTestServices({ repositories, audio: new FakeAudioEngine('ready') });
    const { app } = await renderWithApp(<Songbook open onClose={() => undefined} initialSongId="m" />, services);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit this page' }));
    await screen.findByTestId('draft-page');
    expect(app.current.state.route).not.toBe('phrase');
    expect(app.current.state.editingSequenceId).toBe('m');
    expect(symbols(app)).toEqual(['am-open', 'c-open', 'g-open']);
  });
});
