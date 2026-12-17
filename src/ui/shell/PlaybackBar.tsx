import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { AppState } from '../../app';
import { Button } from '../components';

/** True while anything sounds or a progression is paused: the playback bar is shown. */
export function isPlaybackActive(state: Pick<AppState, 'playing' | 'audio'>): boolean {
  return state.playing.kind !== 'none' || state.audio.playing || state.audio.paused;
}

/**
 * Always-visible playback controls (UX.md "stop always visible while playing"). Rendered by the
 * shell as a fixed-height sibling between the scrolling <main> and the bottom nav, so Stop stays on
 * screen wherever the learner has scrolled. Shows a short status, Pause / Resume for a progression,
 * and Stop. Renders nothing while idle.
 */
export function PlaybackBar({ floating = false }: { floating?: boolean } = {}): ReactElement | null {
  const { state, actions } = useApp();
  if (!isPlaybackActive(state)) return null;
  const paused = state.audio.paused;
  const progression = state.playing.kind === 'progression';
  return (
    <section
      aria-label="Playback"
      className={
        floating
          ? 'mx-auto w-fit max-w-full rounded-full border border-brass/40 bg-night/85 py-0.5 pr-1 pl-4 shadow-[0_6px_24px_rgb(7_13_24/0.6)] backdrop-blur-sm'
          : 'shrink-0 border-t border-line bg-surface pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]'
      }
    >
      <div className={floating ? 'flex items-center gap-2' : 'mx-auto flex w-full max-w-xl items-center gap-2 px-4 landscape:max-w-4xl'}>
        <p className="mr-auto text-sm font-semibold text-ink">{paused ? 'Paused' : 'Playing'}</p>
        {paused ? (
          <Button onClick={() => void actions.resumePlayback()}>
            <span aria-hidden="true">▶</span>
            Resume
          </Button>
        ) : progression ? (
          <Button onClick={() => void actions.pausePlayback()}>
            <span aria-hidden="true">❙❙</span>
            Pause
          </Button>
        ) : null}
        <Button variant="primary" onClick={actions.stop}>
          <span aria-hidden="true">■</span>
          Stop
        </Button>
      </div>
    </section>
  );
}
