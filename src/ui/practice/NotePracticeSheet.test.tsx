import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createTestServices, type TestServices } from '../../app/testing';
import { centsText, micFeedbackText, OPEN_STRING_TARGETS } from './NotePracticeSheet';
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

  it('offers the six open strings E2 A2 D3 G3 B3 E4', () => {
    expect(OPEN_STRING_TARGETS.map((t) => t.name)).toEqual(['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
  });
});

describe('NotePracticeSheet', () => {
  async function openNotePractice(services: TestServices, experimentalMic = true) {
    const h = await renderSheets(services);
    if (experimentalMic) await act(() => h.actions().updateSettings({ experimentalMic: true }));
    act(() => h.actions().openPractice({ noteMidi: 40 }));
    const dialog = screen.getByRole('dialog', { name: 'Note practice (experimental)' });
    return { ...h, dialog };
  }

  it('labels itself experimental and does not touch the mic until asked', async () => {
    const services = createTestServices();
    const { dialog } = await openNotePractice(services);
    expect(within(dialog).getByText('Experimental — accuracy not yet measured on real devices')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /String 6\s*E2/, pressed: true })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Use microphone (experimental)' })).toBeInTheDocument();
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('switches the target string', async () => {
    const services = createTestServices();
    const { dialog, user } = await openNotePractice(services);
    await user.click(within(dialog).getByRole('button', { name: /String 5\s*A2/ }));
    expect(within(dialog).getByRole('button', { name: /String 5\s*A2/, pressed: true })).toBeInTheDocument();
    expect(within(dialog).getByText(/Hear the open string 5, A2 first/)).toBeInTheDocument();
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
    expect(within(dialog).getByText('Matched — a steady E2.')).toBeInTheDocument();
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
    expect(within(dialog).getByText(/You marked E2 as got it. This is your own report./)).toBeInTheDocument();
  });

  it('hides the mic button when the experimental setting is off', async () => {
    const services = createTestServices();
    const { dialog } = await openNotePractice(services, false);
    expect(within(dialog).queryByRole('button', { name: 'Use microphone (experimental)' })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Microphone feedback is off/)).toBeInTheDocument();
  });
});
