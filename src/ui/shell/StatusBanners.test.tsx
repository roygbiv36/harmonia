import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { INITIAL_AUDIO_SNAPSHOT } from '../../app';
import type { Sequence } from '../../domain';
import { MARKER_TEXT } from './MarkerNote';
import {
  hasUnsavedDraft,
  StatusBanners,
  SUSPENDED_SOUND_TEXT,
  UPDATE_READY_TEXT,
  UPDATE_RELOAD_NEEDED_TEXT,
  UPDATE_SAVE_FIRST_TEXT,
} from './StatusBanners';
import { readyState, renderWithState } from './testContext';

function sequence(id: string, voicingIds: string[], tempo = 80): Sequence {
  return {
    id,
    name: id,
    entries: voicingIds.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
    tempo,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    catalogVersion: 1,
  };
}

describe('hasUnsavedDraft', () => {
  it('is false for an empty new draft and true once it has entries', () => {
    expect(hasUnsavedDraft(readyState())).toBe(false);
    expect(hasUnsavedDraft(readyState({ draft: sequence('draft', ['em-open']) }))).toBe(true);
  });

  it('compares an edited saved sequence with what was saved', () => {
    const saved = sequence('s1', ['em-open', 'g-open']);
    const same = readyState({ editingSequenceId: 's1', savedSequences: [saved], draft: { ...saved, id: 'draft' } });
    expect(hasUnsavedDraft(same)).toBe(false);
    const reordered = readyState({ editingSequenceId: 's1', savedSequences: [saved], draft: sequence('draft', ['g-open', 'em-open']) });
    expect(hasUnsavedDraft(reordered)).toBe(true);
    const tempo = readyState({ editingSequenceId: 's1', savedSequences: [saved], draft: sequence('draft', ['em-open', 'g-open'], 100) });
    expect(hasUnsavedDraft(tempo)).toBe(true);
  });
});

describe('StatusBanners: app update', () => {
  it('renders nothing when there is nothing to say', () => {
    const { container } = renderWithState(<StatusBanners />, readyState());
    expect(container).toBeEmptyDOMElement();
  });

  it("'ready': a calm notice with Reload to update (calls applyUpdate) and Dismiss (calls dismissUpdate)", async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<StatusBanners />, readyState({ update: 'ready' }));
    const notice = screen.getByText(UPDATE_READY_TEXT).closest('[role="status"]') as HTMLElement;
    expect(notice).toHaveAttribute('data-tone', 'info');
    expect(within(notice).queryByText(UPDATE_SAVE_FIRST_TEXT)).not.toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'Reload to update' }));
    expect(actions.applyUpdate).toHaveBeenCalledTimes(1);
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(actions.dismissUpdate).toHaveBeenCalledTimes(1);
  });

  it("'ready' with an unsaved sequence asks to save first", () => {
    renderWithState(<StatusBanners />, readyState({ update: 'ready', draft: sequence('draft', ['em-open']) }));
    expect(screen.getByText(UPDATE_SAVE_FIRST_TEXT)).toBeInTheDocument();
  });

  it("'reload-needed': explains another tab updated Harmonia, with the same Reload button", async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<StatusBanners />, readyState({ update: 'reload-needed' }));
    expect(screen.getByText(UPDATE_RELOAD_NEEDED_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(UPDATE_READY_TEXT)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload to update' }));
    expect(actions.applyUpdate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(actions.dismissUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('StatusBanners: sound', () => {
  it('locked: Enable sound', async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<StatusBanners />, readyState({ audio: INITIAL_AUDIO_SNAPSHOT }));
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    expect(actions.enableSound).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Resume sound' })).not.toBeInTheDocument();
  });

  it('suspended by the device: Resume sound calls resumePlayback', async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(
      <StatusBanners />,
      readyState({ audio: { ...INITIAL_AUDIO_SNAPSHOT, status: 'suspended' } }),
    );
    expect(screen.getByText(SUSPENDED_SOUND_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume sound' }));
    expect(actions.resumePlayback).toHaveBeenCalledTimes(1);
  });
});

describe('MarkerNote copy', () => {
  it('uses plain words for the kept-note marker (no notation terms)', () => {
    expect(MARKER_TEXT['first-common-tone-transition']).toBe(
      'First kept-note change — you moved to a chord that keeps notes from the last one.',
    );
  });
});
