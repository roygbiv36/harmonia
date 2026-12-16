import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createTestServices } from '../../app/testing';
import { requireVoicing } from '../../catalog';
import { noEasierShapeText, practiceTitle } from './PracticeSheet';
import { stepIndexFor } from './PracticeSteps';
import { renderSheets } from './testHarness';

describe('practice helpers', () => {
  it('titles chords and transitions', () => {
    expect(practiceTitle(requireVoicing('em-open'), null)).toBe('Practice Em');
    expect(practiceTitle(requireVoicing('c-open'), requireVoicing('em-open'))).toBe('Practice Em to C');
  });

  it('maps phases to steps', () => {
    expect(stepIndexFor('reference')).toBe(0);
    expect(stepIndexFor('ready')).toBe(1);
    expect(stepIndexFor('attempt')).toBe(2);
    expect(stepIndexFor('feedback')).toBe(2);
    expect(stepIndexFor('complete')).toBe(3);
    expect(stepIndexFor('idle')).toBe(0);
  });
});

describe('PracticeSheet', () => {
  it('walks reference → ready → attempt → try again → got it, recording self-report evidence', async () => {
    const { services, user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em' });
    expect(within(dialog).getByRole('listitem', { current: 'step' })).toHaveTextContent('Listen');

    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    expect(within(dialog).getByRole('listitem', { current: 'step' })).toHaveTextContent('Get ready');
    // Manual buttons are offered once the learner is playing.
    expect(within(dialog).queryByRole('button', { name: 'Got it' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));

    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(within(dialog).getByText(/each try helps/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(within(dialog).getByText(/You marked this as got it/)).toBeInTheDocument();
    expect(within(dialog).getByText(/does not listen to chords/)).toBeInTheDocument();
    await waitFor(async () => expect((await services.repositories.progress.getShape('em-open'))?.attempts).toBe(2));

    await user.click(within(dialog).getByRole('button', { name: 'Practise again' }));
    expect(within(dialog).getByRole('button', { name: 'I’m ready' })).toBeInTheDocument();
  });

  it('disables Easier shape with a reason when there is none', async () => {
    const { user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    const easier = within(dialog).getByRole('button', { name: 'Easier shape' });
    expect(easier).toBeDisabled();
    expect(easier).toHaveAccessibleDescription(noEasierShapeText(requireVoicing('em-open')));
  });

  it('Easier shape swaps to the easier voicing and restarts', async () => {
    const { services, user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'g-open' }));
    let dialog = screen.getByRole('dialog', { name: 'Practice G' });
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Easier shape' }));
    dialog = await screen.findByRole('dialog', { name: 'Practice G/D' });
    expect(within(dialog).getByRole('button', { name: 'Play reference' })).toBeInTheDocument();
    await waitFor(async () => expect((await services.repositories.progress.getShape('g-open'))?.recentStruggles).toBe(1));
  });

  it('shows both diagrams for a transition and plays the A/B reference', async () => {
    const services = createTestServices();
    const { user, actions } = await renderSheets(services);
    act(() => actions().openPractice({ voicingId: 'c-open', fromVoicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em to C' });
    expect(within(dialog).getByRole('img', { name: 'From: Em chord diagram' })).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'To: C chord diagram' })).toBeInTheDocument();
    expect(within(dialog).getByText(/fingers? moves?/)).toBeInTheDocument();
    // "Play reference" is an explicit request for sound, so it unlocks the engine itself.
    await user.click(within(dialog).getByRole('button', { name: 'Play reference' }));
    await waitFor(() => expect(services.audio.compare).toHaveBeenCalledTimes(1));
    expect(services.audio.compare.mock.calls[0]![0]).toMatchObject({ id: 'em-open' });
    expect(services.audio.compare.mock.calls[0]![1]).toMatchObject({ id: 'c-open' });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'I’m ready' })).toBeInTheDocument());
  });

  it('Escape closes the sheet, stops audio and returns focus to the opener', async () => {
    const { services, user, actions } = await renderSheets();
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(services.audio.stop).toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });

  it('keeps keyboard focus in the sheet as steps change', async () => {
    const { user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Play reference' })).toHaveFocus();
    await user.keyboard('{Tab}{Enter}'); // Skip
    expect(within(dialog).getByRole('button', { name: 'I’m ready' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(within(dialog).getByRole('button', { name: 'Got it' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(within(dialog).getByRole('button', { name: 'Practise again' })).toHaveFocus();
  });

  it('never uses red styling for feedback', async () => {
    const { user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(dialog.innerHTML).not.toMatch(/\b(?:bg|text|border)-red-/);
  });
});
