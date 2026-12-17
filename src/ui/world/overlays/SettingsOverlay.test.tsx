import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestServices } from '../../../app/testing';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import type { Repositories } from '../../../persistence/types';
import { renderWithApp } from '../renderWithApp';
import { SettingsOverlay } from './SettingsOverlay';
import { reducedMotionChoice, reducedMotionValue, volumePercent } from './settingsOptions';

async function openSheet(services = createTestServices(), onClose = vi.fn()) {
  const result = await renderWithApp(<SettingsOverlay open onClose={onClose} />, services);
  const dialog = screen.getByRole('dialog', { name: 'Settings' });
  return { ...result, dialog, onClose };
}

afterEach(() => {
  delete document.documentElement.dataset.reducedMotion;
});

describe('SettingsOverlay', () => {
  it('renders nothing while closed', async () => {
    await renderWithApp(<SettingsOverlay open={false} onClose={() => undefined} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is a labelled modal dialog that closes with Escape', async () => {
    const user = userEvent.setup();
    const { dialog, onClose } = await openSheet();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('opens with focus on a short intro, not on the Volume slider', async () => {
    const user = userEvent.setup();
    const { dialog } = await openSheet();
    const intro = within(dialog).getByText('Changes are saved as you make them.');
    expect(intro).toHaveFocus();
    expect(intro).toHaveAttribute('tabindex', '-1');
    const volume = within(dialog).getByRole('slider', { name: 'Volume' });
    expect(volume).not.toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(volume).toHaveValue('70');
    await user.tab();
    expect(volume).toHaveFocus();
  });

  it('mute and volume go to settings, storage and the engine', async () => {
    const user = userEvent.setup();
    const { app, services, dialog } = await openSheet();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Mute sound' }));
    expect(app.current.state.settings.muted).toBe(true);
    expect(services.audio.setMuted).toHaveBeenLastCalledWith(true);
    await waitFor(async () => expect((await services.repositories.settings.get()).muted).toBe(true));

    const volume = within(dialog).getByRole('slider', { name: 'Volume' });
    expect(volume).toHaveAttribute('aria-valuetext', '70%');
    fireEvent.change(volume, { target: { value: '50' } });
    expect(app.current.state.settings.volume).toBe(0.5);
    expect(services.audio.setVolume).toHaveBeenLastCalledWith(0.5);
  });

  it('default tempo steps by 5 within 40–160', async () => {
    const user = userEvent.setup();
    const { app, dialog } = await openSheet();
    await user.click(within(dialog).getByRole('button', { name: 'Faster' }));
    expect(app.current.state.settings.tempo).toBe(85);
    expect(within(dialog).getByText('85 BPM')).toBeInTheDocument();
  });

  it('diagram options: handedness, pitch names, string labels', async () => {
    const user = userEvent.setup();
    const { app, dialog } = await openSheet();
    const hand = within(dialog).getByRole('group', { name: 'Playing hand' });
    expect(within(hand).getByRole('radio', { name: 'Right-handed' })).toBeChecked();
    await user.click(within(hand).getByRole('radio', { name: /Left-handed/ }));
    expect(app.current.state.settings.handedness).toBe('left');
    expect(within(dialog).getByText('Left-handed diagrams always show string labels.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('checkbox', { name: 'Show pitch names' }));
    expect(app.current.state.settings.showPitchNames).toBe(true);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Show string labels' }));
    expect(app.current.state.settings.showStringLabels).toBe(false);
  });

  it('reduced motion: System / On / Off', async () => {
    const user = userEvent.setup();
    const { app, dialog } = await openSheet();
    const group = within(dialog).getByRole('group', { name: 'Reduced motion' });
    expect(within(group).getByRole('radio', { name: /Follow my device/ })).toBeChecked();
    await user.click(within(group).getByRole('radio', { name: /^On/ }));
    expect(app.current.state.settings.reducedMotion).toBe(true);
    await waitFor(() => expect(document.documentElement.dataset.reducedMotion).toBe('true'));
    await user.click(within(group).getByRole('radio', { name: /^Off/ }));
    expect(app.current.state.settings.reducedMotion).toBe(false);
    await user.click(within(group).getByRole('radio', { name: /Follow my device/ }));
    expect(app.current.state.settings.reducedMotion).toBeNull();
  });

  it('optional home note: None or a pitch class', async () => {
    const user = userEvent.setup();
    const { app, dialog } = await openSheet();
    const select = within(dialog).getByRole('combobox', { name: 'Optional home note' });
    expect(select).toHaveValue('');
    expect(within(select).getAllByRole('option')).toHaveLength(13);
    await user.selectOptions(select, 'G');
    expect(app.current.state.settings.tonalCenterPc).toBe(7);
    await user.selectOptions(select, 'None');
    expect(app.current.state.settings.tonalCenterPc).toBeNull();
  });

  it('neighbor filters: four fingers, stretches, barre', async () => {
    const user = userEvent.setup();
    const { app, dialog } = await openSheet();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Allow four-finger shapes' }));
    expect(app.current.state.settings.maxFingers).toBe(4);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Allow four-finger shapes' }));
    expect(app.current.state.settings.maxFingers).toBe(3);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Allow stretches' }));
    expect(app.current.state.settings.allowStretch).toBe(true);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Allow barre shapes' }));
    expect(app.current.state.settings.allowBarre).toBe(true);
  });

  it('experimental microphone toggle explains local processing and unmeasured accuracy', async () => {
    const user = userEvent.setup();
    const { app, dialog, services } = await openSheet();
    const mic = within(dialog).getByRole('checkbox', { name: 'Use the microphone for single-note practice' });
    expect(mic).not.toBeChecked();
    expect(mic).toHaveAccessibleDescription(/accuracy not yet measured/);
    expect(mic).toHaveAccessibleDescription(/nothing is recorded or uploaded/);
    await user.click(mic);
    expect(app.current.state.settings.experimentalMic).toBe(true);
    expect(services.createMic).not.toHaveBeenCalled(); // no permission prompt from Settings
  });

  it('every control is labelled and keyboard reachable', async () => {
    const { dialog } = await openSheet();
    const controls = dialog.querySelectorAll('input, select, button');
    expect(controls.length).toBeGreaterThan(10);
    for (const c of controls) {
      if ((c as HTMLInputElement).type === 'radio') continue; // named via their labels below
      expect(c).toHaveAccessibleName();
    }
    for (const r of within(dialog).getAllByRole('radio')) expect(r).toHaveAccessibleName();
  });

  it('Replay the introduction closes Settings and starts the introduction again', async () => {
    const user = userEvent.setup();
    const repositories = { ...createMemoryRepositories(), mode: 'persistent' as const };
    await repositories.settings.update({ onboardingDone: true });
    const { app, dialog, onClose } = await openSheet(createTestServices({ repositories }));
    expect(app.current.state.settings.onboardingDone).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Replay the introduction' }));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(app.current.state.settings.onboardingDone).toBe(false));
    expect(app.current.state.route).toBe('explore');
    expect(app.current.state.onboarding.step).not.toBe('done');
    await waitFor(async () => expect((await repositories.settings.get()).onboardingDone).toBe(false));
  });

  it('uses the in-world glass overlay with an etched close control', async () => {
    const user = userEvent.setup();
    const { dialog, onClose } = await openSheet();
    expect(dialog.className).toMatch(/border-brass/);
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('explains session-only storage', async () => {
    await openSheet();
    expect(screen.getByText('This session only.')).toBeInTheDocument();
  });

  it('shows persistent storage and About', async () => {
    const memory = createMemoryRepositories();
    const repositories: Repositories = { ...memory, mode: 'persistent' };
    await openSheet(createTestServices({ repositories }));
    expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
    expect(screen.getByText(/Harmonia version 0\.1\.0/)).toBeInTheDocument();
    expect(screen.getByText(/No account, no tracking and no analytics/)).toBeInTheDocument();
  });
});

describe('settings options', () => {
  it('maps reduced motion choices both ways', () => {
    expect(reducedMotionChoice(null)).toBe('system');
    expect(reducedMotionChoice(true)).toBe('on');
    expect(reducedMotionChoice(false)).toBe('off');
    expect(reducedMotionValue('system')).toBeNull();
    expect(reducedMotionValue('on')).toBe(true);
    expect(reducedMotionValue('off')).toBe(false);
  });

  it('volume percent is clamped and rounded', () => {
    expect(volumePercent(0.7)).toBe(70);
    expect(volumePercent(2)).toBe(100);
    expect(volumePercent(Number.NaN)).toBe(0);
  });
});
