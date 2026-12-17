/**
 * Phrase play-along and record-by-playing (ADR 0016), driven by the scripted listener: the pointer moves only on a
 * heard match (learner's pace), near misses mark a change as retried, uncertain changes nothing; recording appends
 * identified chords and skips repeats; without listening the panel offers "Listen to my guitar".
 */
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeAudioEngine, createTestServices, withStrings } from '../../../app/testing';
import { requireVoicing } from '../../../catalog';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { renderWithApp } from '../renderWithApp';
import { PhraseScene } from './PhraseScene';
import { changeSummary, playAlongCandidates, playAlongHeard, recordCandidates, startPlayAlong } from './playAlong';

async function renderPhrase(voicingIds: string[], opts: { listen?: boolean } = {}) {
  const audio = new FakeAudioEngine('ready');
  const services = createTestServices({ repositories: createMemoryRepositories(), audio });
  const result = await renderWithApp(<PhraseScene />, services);
  act(() => {
    result.app.current.actions.navigate('phrase');
    for (const id of voicingIds) result.app.current.actions.addToDraft(id);
  });
  if (opts.listen !== false) await act(() => result.app.current.actions.startListening());
  return { ...result, user: userEvent.setup() };
}

const panel = () => screen.getByTestId('phrase-listen');
const arm = () => screen.getByTestId('pointer-arm');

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
    const v = ['em-open', 'g-open', 'd-open'].map(requireVoicing);
    expect(changeSummary(v, s)).toEqual([
      { fromName: 'Em', toName: 'G', clean: false },
      { fromName: 'G', toName: 'D', clean: true },
    ]);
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

describe('PhraseScene play-along', () => {
  it('follows the orbit at the learner’s pace: matches advance, misses and uncertain strums do not', async () => {
    const { services, user } = await renderPhrase(['em-open', 'g-open', 'd-open']);
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    const l = services.listener();
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(['em-open', 'g-open']);
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum Em · chord 1 of 3');
    const startAngle = arm().getAttribute('data-angle');

    act(() => l.heard({ verdict: 'uncertain' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 1 of 3');
    expect(screen.getByTestId('phrase-listen-feedback')).toHaveTextContent('Didn’t quite catch that — strum again.');

    act(() => l.heard({ verdict: 'match' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('Strum G · chord 2 of 3');
    expect(arm().getAttribute('data-angle')).not.toBe(startAngle);
    expect(l.expectation).toBe('g-open');

    act(() =>
      l.heard({ verdict: 'not-yet', perString: withStrings('g-open', [{ string: 0, status: 'wrong-note', heardMidi: 40 }]) }),
    );
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 2 of 3');
    expect(screen.getByTestId('phrase-listen-feedback')).toHaveTextContent('Not quite G yet');

    act(() => l.heard({ verdict: 'match' }));
    act(() => l.heard({ verdict: 'match' }));
    const summary = screen.getByTestId('play-along-summary');
    const items = within(summary).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Em → G: took a few tries', 'G → D: clean']);
    expect(items.map((li) => li.getAttribute('data-clean'))).toEqual(['false', 'true']);
    // the beta mark's description plus the visible label line
    expect(within(panel()).getAllByText(/tested on synthetic audio/)).toHaveLength(2);

    await user.click(within(summary).getByRole('button', { name: 'Done' }));
    expect(panel()).toHaveAttribute('data-mode', 'none');
  });

  it('ignores plucks and verdicts about another chord; Play phrase ends the play-along', async () => {
    const { services, user } = await renderPhrase(['em-open', 'g-open']);
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    const l = services.listener();
    act(() => l.heard({ verdict: 'match', kind: 'pluck' }));
    act(() => l.heard({ verdict: 'match', expectedId: 'c-open' }));
    expect(screen.getByTestId('play-along-target')).toHaveTextContent('chord 1 of 2');
    await user.click(screen.getByRole('button', { name: 'Play phrase' }));
    expect(panel()).toHaveAttribute('data-mode', 'none');
    expect(services.audio.playProgression).toHaveBeenCalled();
  });

  it('needs two chords', async () => {
    await renderPhrase(['em-open']);
    expect(within(panel()).getByRole('button', { name: 'Play along' })).toBeDisabled();
  });
});

describe('PhraseScene record by playing', () => {
  it('appends each identified chord, skips a repeat, and says what it heard', async () => {
    const { services, user, app } = await renderPhrase(['em-open']);
    await user.click(within(panel()).getByRole('button', { name: 'Record by playing' }));
    const toggle = within(panel()).getByRole('button', { name: 'Record by playing' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const l = services.listener();
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(recordCandidates('em-open'));

    act(() => l.heard({ identified: 'em-open' })); // the last chord again: skipped
    act(() => l.heard({ identified: 'em7-open' }));
    act(() => l.heard({ identified: 'em7-open' })); // repeat: skipped
    act(() => l.heard({ verdict: 'uncertain', identified: null }));
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'em7-open']);
    expect(screen.getByTestId('record-log')).toHaveTextContent('Heard Em7 — added');
    expect(screen.getByTestId('phrase-listen-feedback')).toHaveTextContent('Didn’t quite catch that — strum again.');
    expect(l.expectation).toBe('em7-open'); // listens around the new last chord

    await user.click(toggle);
    expect(panel()).toHaveAttribute('data-mode', 'none');
    act(() => l.heard({ identified: 'g-open' }));
    expect(app.current.state.draft.entries).toHaveLength(2);
  });
});

describe('PhraseScene listening fallback', () => {
  it('without listening the panel offers Listen to my guitar; touch editing is unchanged', async () => {
    const { services, user } = await renderPhrase(['em-open', 'g-open'], { listen: false });
    expect(within(panel()).queryByRole('button', { name: 'Play along' })).toBeNull();
    expect(services.createListener).not.toHaveBeenCalled();
    await user.click(within(panel()).getByRole('button', { name: 'Listen to my guitar' }));
    expect(services.createListener).toHaveBeenCalledTimes(1);
    expect(within(panel()).getByRole('button', { name: 'Play along' })).toBeEnabled();
  });

  it('listening stopping ends the mode', async () => {
    const { user, app } = await renderPhrase(['em-open', 'g-open']);
    await user.click(within(panel()).getByRole('button', { name: 'Play along' }));
    act(() => app.current.actions.stopListening());
    expect(within(panel()).getByRole('button', { name: 'Listen to my guitar' })).toBeInTheDocument();
  });
});
