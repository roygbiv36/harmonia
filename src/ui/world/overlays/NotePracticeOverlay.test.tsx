import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createTestServices, type TestServices } from '../../../app/testing';
import { centsText, micFeedbackText, OPEN_STRING_TARGETS, openStringLabel, plainNoteName } from './NotePracticeOverlay';
import { pitched, renderSheets } from './testHarness';

describe('note practice helpers', () => {
  it('words mic feedback without failure language', () => {
    expect(micFeedbackText('listening', 'E2')).toBe('Listening…');
    expect(micFeedbackText('matched', 'E2')).toMatch(/Matched/);
    for (const f of ['listening', 'uncertain', 'matched', 'retry'] as const) {
      expect(micFeedbackText(f, 'E2')).not.toMatch(/wrong|fail|error/i);
    }
    expect(centsText(3)).toBe('Close to in tune');
    expect(centsText(12)).toBe('About 12 cents sharp');
    expect(centsText(-20.4)).toBe('About 20 cents flat');
  });

  it('offers the six open strings with plain names, low E first, and pitch letters without octaves', () => {
    expect(OPEN_STRING_TARGETS.map((t) => t.midi)).toEqual([40, 45, 50, 55, 59, 64]);
    expect(OPEN_STRING_TARGETS.map((t) => t.label)).toEqual([
      'String 6 (thickest)',
      'String 5',
      'String 4',
      'String 3',
      'String 2',
      'String 1 (thinnest)',
    ]);
    expect(OPEN_STRING_TARGETS.map((t) => t.name)).toEqual(['E', 'A', 'D', 'G', 'B', 'E']);
    expect(openStringLabel(0)).toBe('String 6 (thickest)');
    expect(plainNoteName(61)).toMatch(/^[CD][♯♭]$/);
  });
});

describe('NotePracticeOverlay', () => {
  async function openNotePractice(services: TestServices, experimentalMic = true, showPitchNames = false) {
    const h = await renderSheets(services);
    if (experimentalMic) await act(() => h.actions().updateSettings({ experimentalMic: true }));
    if (showPitchNames) await act(() => h.actions().updateSettings({ showPitchNames: true }));
    act(() => h.actions().openPractice({ noteMidi: 40 }));
    const dialog = screen.getByRole('dialog', { name: 'Note practice (experimental)' });
    return { ...h, dialog };
  }

  it('labels itself experimental and does not touch the mic until asked', async () => {
    const services = createTestServices();
    const { dialog } = await openNotePractice(services);
    expect(within(dialog).getByText('Experimental — accuracy not yet measured on real devices')).toBeInTheDocument();
    const selected = within(dialog).getByRole('button', { name: 'String 6 (thickest)', pressed: true });
    expect(selected).toBeInTheDocument();
    // No scientific pitch notation (no notation literacy assumed).
    expect(within(dialog).getByRole('group', { name: 'Choose an open string' }).textContent).not.toMatch(/[A-G]\d/);
    expect(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' })).toBeInTheDocument();
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('switches the target string', async () => {
    const services = createTestServices();
    const { dialog, user } = await openNotePractice(services);
    await user.click(within(dialog).getByRole('button', { name: 'String 5' }));
    expect(within(dialog).getByRole('button', { name: 'String 5', pressed: true })).toBeInTheDocument();
    expect(within(dialog).getByText(/Hear the open string 5 first/)).toBeInTheDocument();
  });

  it('adds plain pitch letters only when pitch names are on', async () => {
    const services = createTestServices();
    const { dialog, user } = await openNotePractice(services, true, true);
    expect(within(dialog).getByRole('button', { name: 'String 6 (thickest) E', pressed: true })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'String 5 A' }));
    expect(within(dialog).getByText(/Hear the open string 5, A first/)).toBeInTheDocument();
  });

  it('shows Stop inside the overlay while the reference plays', async () => {
    const services = createTestServices();
    services.audio.holdPlayback = true;
    const { dialog, user } = await openNotePractice(services);
    expect(within(dialog).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Play reference' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Stop' }));
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument());
  });

  it('plays the reference note', async () => {
    const services = createTestServices();
    const { dialog, user } = await openNotePractice(services);
    await user.click(within(dialog).getByRole('button', { name: 'Play reference' }));
    await waitFor(() => expect(services.audio.playNote).toHaveBeenCalledTimes(1));
    expect(services.audio.playNote.mock.calls[0]![0]).toBe(40);
  });

  it('granted mic: shows listening, then matched with detected evidence', async () => {
    const services = createTestServices();
    const { dialog, user } = await openNotePractice(services);
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' }));
    expect(await within(dialog).findByText('Listening…')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    const mic = services.mics[0]!;
    act(() => {
      for (let t = 0; t <= 300; t += 50) mic.emit(pitched(40, 8), t);
    });
    expect(within(dialog).getByText('Matched — a steady note on string 6.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Detected by the experimental microphone check/)).toBeInTheDocument();
    expect(within(dialog).getByText('About 8 cents sharp')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(mic.stop).toHaveBeenCalled();
    expect(mic.isActive).toBe(false);
  });

  it('denied mic: calm message and the manual path still completes', async () => {
    const services = createTestServices({ micResult: 'denied' });
    const { dialog, user } = await openNotePractice(services);
    await user.click(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' }));
    expect(await within(dialog).findByText('Microphone not available — you can keep practising by ear')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(within(dialog).getByText(/You marked string 6 as got it. This is your own report./)).toBeInTheDocument();
  });

  it('hides the mic button when the experimental setting is off', async () => {
    const services = createTestServices();
    const { dialog } = await openNotePractice(services, false);
    expect(within(dialog).queryByRole('button', { name: 'Use microphone (experimental)' })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Microphone feedback is off/)).toBeInTheDocument();
  });
});
