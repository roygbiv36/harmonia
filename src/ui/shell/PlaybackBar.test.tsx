import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { INITIAL_AUDIO_SNAPSHOT } from '../../app';
import { isPlaybackActive, PlaybackBar } from './PlaybackBar';
import { readyState, renderWithState } from './testContext';

const READY = { ...INITIAL_AUDIO_SNAPSHOT, status: 'ready' as const };

describe('PlaybackBar', () => {
  it('is hidden while nothing plays', () => {
    const { container } = renderWithState(<PlaybackBar />, readyState());
    expect(container).toBeEmptyDOMElement();
    expect(isPlaybackActive(readyState())).toBe(false);
  });

  it('a chord or comparison: Playing + Stop, no Pause', async () => {
    const user = userEvent.setup();
    const state = readyState({
      playing: { kind: 'compare', entryIndex: null, beat: null },
      audio: { ...READY, status: 'playing', playing: true },
    });
    const { actions } = renderWithState(<PlaybackBar />, state);
    const bar = screen.getByRole('region', { name: 'Playback' });
    expect(bar).toHaveTextContent('Playing');
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(actions.stop).toHaveBeenCalledTimes(1);
  });

  it('shows while the engine still sounds after the app forgot the kind (audio.playing)', () => {
    renderWithState(<PlaybackBar />, readyState({ audio: { ...READY, playing: true } }));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('a progression: Pause calls pausePlayback', async () => {
    const user = userEvent.setup();
    const state = readyState({
      playing: { kind: 'progression', entryIndex: 0, beat: 1 },
      audio: { ...READY, status: 'playing', playing: true },
    });
    const { actions } = renderWithState(<PlaybackBar />, state);
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(actions.pausePlayback).toHaveBeenCalledTimes(1);
  });

  it('paused: says Paused, Resume calls resumePlayback, Stop is still offered', async () => {
    const user = userEvent.setup();
    const state = readyState({
      playing: { kind: 'progression', entryIndex: 1, beat: 0 },
      audio: { ...READY, paused: true },
    });
    const { actions } = renderWithState(<PlaybackBar />, state);
    expect(screen.getByRole('region', { name: 'Playback' })).toHaveTextContent('Paused');
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(actions.resumePlayback).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(actions.stop).toHaveBeenCalledTimes(1);
  });
});
