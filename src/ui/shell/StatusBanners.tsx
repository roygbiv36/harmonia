import type { ReactElement } from 'react';
import { useApp } from '../../app';
import { Banner, Button } from '../components';
import { MarkerNote } from './MarkerNote';

export const ENABLE_SOUND_TEXT = 'Sound is off until you turn it on.';
export const AUDIO_UNSUPPORTED_TEXT =
  'Sound is not available in this browser. You can still explore every shape and build sequences visually.';
export const SESSION_STORAGE_TEXT =
  'Storage is not available, so your sequences and progress last only until you close Harmonia.';

/**
 * Status notices above the screen content: "Enable sound" while audio is locked, a note when audio is
 * unsupported, the dismissible session-only storage warning and the latest discovery marker. Never red.
 */
export function StatusBanners(): ReactElement | null {
  const { state, actions } = useApp();
  if (state.status !== 'ready') return null;
  const locked = state.audio.status === 'locked';
  const unsupported = state.audio.status === 'unsupported';
  const sessionOnly = state.storageMode === 'session' && !state.storageWarningDismissed;
  const marker = state.newMarker !== null;
  if (!locked && !unsupported && !sessionOnly && !marker) return null;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4 pt-4 landscape:max-w-4xl">
      {locked ? (
        <div className="flex items-center justify-between gap-3 rounded-card border border-line bg-sunken p-2 pl-3">
          <p className="text-sm text-ink">{ENABLE_SOUND_TEXT}</p>
          <Button variant="primary" onClick={() => void actions.enableSound()} className="shrink-0">
            <span aria-hidden="true">♪</span>
            Enable sound
          </Button>
        </div>
      ) : null}
      {unsupported ? <Banner tone="info">{AUDIO_UNSUPPORTED_TEXT}</Banner> : null}
      {sessionOnly ? (
        <Banner tone="warning" onDismiss={actions.dismissStorageWarning}>
          {SESSION_STORAGE_TEXT}
        </Banner>
      ) : null}
      <MarkerNote />
    </div>
  );
}
