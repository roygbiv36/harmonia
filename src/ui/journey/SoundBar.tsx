import type { ReactElement } from 'react';
import { useApp } from '../../app';
import { Button } from '../components';

/** True while anything sounds (engine snapshot or app playing state). */
export function useIsPlaying(): boolean {
  const { state } = useApp();
  return state.audio.playing || state.playing.kind !== 'none';
}

/**
 * Sound controls shared by the lesson player: "Enable sound" while audio is locked, a calm note when
 * audio is unsupported, and Stop (always visible while anything plays).
 */
export function SoundBar(): ReactElement | null {
  const { state, actions } = useApp();
  const playing = useIsPlaying();
  const status = state.audio.status;
  const locked = status === 'locked';
  const unsupported = status === 'unsupported';
  if (!locked && !unsupported && !playing) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {locked ? (
        <Button variant="primary" onClick={() => void actions.enableSound()}>
          Enable sound
        </Button>
      ) : null}
      {unsupported ? (
        <p className="text-sm text-ink-muted">
          Sound is not available in this browser. The diagrams and steps still work.
        </p>
      ) : null}
      {playing ? (
        <Button onClick={() => actions.stop()}>
          <span aria-hidden="true">■</span> Stop
        </Button>
      ) : null}
    </div>
  );
}
