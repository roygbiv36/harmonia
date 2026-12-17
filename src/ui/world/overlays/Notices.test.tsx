import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { INITIAL_AUDIO_SNAPSHOT } from '../../../app';
import type { Sequence } from '../../../domain';
import { readyState, renderWithState } from '../../shell/testContext';
import {
  AUDIO_UNSUPPORTED_TEXT,
  MARKER_TEXT,
  SESSION_STORAGE_TEXT,
  SUSPENDED_SOUND_TEXT,
  SceneNotices,
  UPDATE_READY_TEXT,
  UPDATE_RELOAD_NEEDED_TEXT,
  UPDATE_SAVE_FIRST_TEXT,
  hasUnsavedDraft,
} from './Notices';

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

describe('SceneNotices: layout', () => {
  it('renders nothing when there is nothing to say', () => {
    const { container } = renderWithState(<SceneNotices />, readyState());
    expect(container).toBeEmptyDOMElement();
  });

  it('sits in flow under the top bar (never floating over a control) and never uses red', () => {
    renderWithState(<SceneNotices />, readyState({ update: 'ready', storageMode: 'session' }));
    const stack = screen.getByTestId('scene-notices');
    expect(stack.className).not.toMatch(/\b(absolute|fixed)\b/);
    expect(stack.className).toMatch(/\bshrink-0\b/);
    expect(stack.innerHTML).not.toMatch(/\b(?:bg|text|border)-red-/);
  });

  it('shows scene-specific notices first', () => {
    renderWithState(<SceneNotices extra={<p role="status">Scene note</p>} />, readyState({ storageMode: 'session' }));
    const statuses = screen.getAllByRole('status');
    expect(statuses[0]).toHaveTextContent('Scene note');
  });
});

describe('SceneNotices: app update', () => {
  it("'ready': a calm notice with Reload to update (calls applyUpdate) and Dismiss (calls dismissUpdate)", async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<SceneNotices />, readyState({ update: 'ready' }));
    const notice = screen.getByText(UPDATE_READY_TEXT).closest('[role="status"]') as HTMLElement;
    expect(within(notice).queryByText(UPDATE_SAVE_FIRST_TEXT)).not.toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'Reload to update' }));
    expect(actions.applyUpdate).toHaveBeenCalledTimes(1);
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(actions.dismissUpdate).toHaveBeenCalledTimes(1);
  });

  it("'ready' with an unsaved sequence asks to save first", () => {
    renderWithState(<SceneNotices />, readyState({ update: 'ready', draft: sequence('draft', ['em-open']) }));
    expect(screen.getByText(UPDATE_SAVE_FIRST_TEXT)).toBeInTheDocument();
  });

  it("'reload-needed': explains another tab updated Harmonia, with the same Reload button", async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<SceneNotices />, readyState({ update: 'reload-needed' }));
    expect(screen.getByText(UPDATE_RELOAD_NEEDED_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(UPDATE_READY_TEXT)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload to update' }));
    expect(actions.applyUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('SceneNotices: sound, storage and markers', () => {
  it('locked audio shows no notice (the scene offers sound in its own top bar)', () => {
    renderWithState(<SceneNotices />, readyState({ audio: INITIAL_AUDIO_SNAPSHOT }));
    expect(screen.queryByRole('button', { name: 'Enable sound' })).not.toBeInTheDocument();
  });

  it('suspended by the device: Resume sound calls resumePlayback', async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<SceneNotices />, readyState({ audio: { ...INITIAL_AUDIO_SNAPSHOT, status: 'suspended' } }));
    expect(screen.getByText(SUSPENDED_SOUND_TEXT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume sound' }));
    expect(actions.resumePlayback).toHaveBeenCalledTimes(1);
  });

  it('unsupported audio says the visual path still works', () => {
    renderWithState(<SceneNotices />, readyState({ audio: { ...INITIAL_AUDIO_SNAPSHOT, status: 'unsupported' } }));
    expect(screen.getByText(AUDIO_UNSUPPORTED_TEXT)).toBeInTheDocument();
  });

  it('session-only storage: a dismissible notice', async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<SceneNotices />, readyState({ storageMode: 'session' }));
    const notice = screen.getByTestId('session-notice');
    expect(notice).toHaveTextContent(SESSION_STORAGE_TEXT);
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(actions.dismissStorageWarning).toHaveBeenCalledTimes(1);
  });

  it('a newly bloomed marker shows with a bloom glyph and can be dismissed', async () => {
    const user = userEvent.setup();
    const { actions } = renderWithState(<SceneNotices />, readyState({ newMarker: 'first-phrase' }));
    const notice = screen.getByTestId('marker-notice');
    expect(notice).toHaveTextContent(MARKER_TEXT['first-phrase']);
    expect(notice).toHaveAttribute('data-tone', 'bloom');
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(actions.dismissMarker).toHaveBeenCalledTimes(1);
  });

  it('uses plain words for the kept-note marker (no notation terms)', () => {
    expect(MARKER_TEXT['first-common-tone-transition']).toBe(
      'First kept-note change — you moved to a chord that keeps notes from the last one.',
    );
  });
});
