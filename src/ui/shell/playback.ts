import type { AppState } from '../../app';

/** True while anything sounds or a progression is paused: Stop (and Pause / Resume) must be within reach. */
export function isPlaybackActive(state: Pick<AppState, 'playing' | 'audio'>): boolean {
  return state.playing.kind !== 'none' || state.audio.playing || state.audio.paused;
}
