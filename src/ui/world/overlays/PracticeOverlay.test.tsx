import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createTestServices } from '../../../app/testing';
import { requireVoicing } from '../../../catalog';
import { noEasierShapeText, practiceTitle } from './PracticeOverlay';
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

describe('PracticeOverlay', () => {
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
    expect(within(dialog).getByText(/your own report, not something Harmonia heard/)).toBeInTheDocument();
    await waitFor(async () => expect((await services.repositories.progress.getShape('em-open'))?.attempts).toBe(2));

    await user.click(within(dialog).getByRole('button', { name: 'Practice again' }));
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

  it('portrait: sets From and To side by side (seen together without scrolling), same viewBox, larger labels', async () => {
    // jsdom's 1024×768 window reads as landscape; ask for portrait.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'a-open', fromVoicingId: 'am-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Am to A' });
    const from = within(dialog).getByRole('img', { name: 'From: Am chord diagram' });
    const to = within(dialog).getByRole('img', { name: 'To: A chord diagram' });
    expect(from.getAttribute('viewBox')).toBe(to.getAttribute('viewBox'));
    const pair = from.closest('figure')!.parentElement!;
    expect(pair).toBe(to.closest('figure')!.parentElement);
    expect(pair.className).toMatch(/\bgrid-cols-2\b/);
    // Narrow diagrams draw their string labels and finger numbers larger (≥ 11 px at a phone's width).
    expect(pair.className).toContain('[&_[data-lane=label]]:text-[22px]');
    expect(pair.className).toContain('[&_[data-dot]_text]:text-[20px]');
    // Kept notes are named, not counted; the color key is in words.
    expect(dialog).toHaveTextContent('3 fingers move · keeps A, E · 5 strings stay the same');
  });

  it('shows Stop inside the overlay while the reference plays, and stops it', async () => {
    const services = createTestServices();
    services.audio.holdPlayback = true;
    const { user, actions } = await renderSheets(services);
    act(() => actions().openPractice({ voicingId: 'c-open', fromVoicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em to C' });
    expect(within(dialog).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Play reference' }));
    const stop = await within(dialog).findByRole('button', { name: 'Stop' });
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument());
  });

  it('Escape closes the overlay, stops audio and returns focus to the opener', async () => {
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

  it('keeps keyboard focus in the overlay as steps change', async () => {
    const { user, actions } = await renderSheets();
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Play reference' })).toHaveFocus();
    await user.keyboard('{Tab}{Enter}'); // Skip
    expect(within(dialog).getByRole('button', { name: 'I’m ready' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(within(dialog).getByRole('button', { name: 'Got it' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(within(dialog).getByRole('button', { name: 'Practice again' })).toHaveFocus();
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
