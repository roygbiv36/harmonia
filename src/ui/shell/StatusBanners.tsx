import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { AppState } from '../../app';
import { Banner, Button } from '../components';
import { MarkerNote } from './MarkerNote';

export const ENABLE_SOUND_TEXT = 'Sound is off until you turn it on.';
export const SUSPENDED_SOUND_TEXT = 'Sound was paused by your device.';
export const AUDIO_UNSUPPORTED_TEXT =
  'Sound is not available in this browser. You can still explore every shape and build sequences visually.';
export const SESSION_STORAGE_TEXT =
  'Storage is not available, so your sequences and progress last only until you close Harmonia.';
export const UPDATE_READY_TEXT = 'A new version of Harmonia is ready.';
export const UPDATE_RELOAD_NEEDED_TEXT = 'Harmonia was updated in another tab. Reload when you are ready.';
export const UPDATE_SAVE_FIRST_TEXT = 'Save your sequence first — reloading clears it.';

/**
 * True when the draft holds work a reload would lose: a new phrase with entries, or edits to a
 * saved sequence (entries, beats or tempo differ from what was saved).
 */
export function hasUnsavedDraft(state: Pick<AppState, 'draft' | 'editingSequenceId' | 'savedSequences'>): boolean {
  const { draft, editingSequenceId } = state;
  if (editingSequenceId === null) return draft.entries.length > 0;
  const saved = state.savedSequences.find((s) => s.id === editingSequenceId);
  if (!saved) return draft.entries.length > 0;
  if (saved.tempo !== draft.tempo || saved.entries.length !== draft.entries.length) return true;
  return draft.entries.some((e, i) => {
    const s = saved.entries[i]!;
    return s.voicingId !== e.voicingId || s.beats !== e.beats;
  });
}

const BLOCK = 'flex items-center justify-between gap-3 rounded-card border border-line bg-sunken p-2 pl-3';

/**
 * Status notices above the screen content: "Enable sound" while audio is locked, "Resume sound"
 * after a device interruption, a note when audio is unsupported, a calm "new version ready" notice
 * (never auto-reloads), the dismissible session-only storage warning and the latest discovery
 * marker. Never red.
 */
export function StatusBanners({
  hideEnableSound = false,
  className,
}: {
  /** The illustrated Explore scene unlocks sound from the first string touch and a top-bar glyph instead. */
  hideEnableSound?: boolean;
  className?: string;
} = {}): ReactElement | null {
  const { state, actions } = useApp();
  if (state.status !== 'ready') return null;
  const locked = state.audio.status === 'locked' && !hideEnableSound;
  const suspended = state.audio.status === 'suspended';
  const unsupported = state.audio.status === 'unsupported';
  const update = state.update;
  const sessionOnly = state.storageMode === 'session' && !state.storageWarningDismissed;
  const marker = state.newMarker !== null;
  if (!locked && !suspended && !unsupported && update === 'none' && !sessionOnly && !marker) return null;
  return (
    <div className={className ?? 'mx-auto flex w-full max-w-xl flex-col gap-2 px-4 pt-4 landscape:max-w-4xl'}>
      {locked ? (
        <div className={BLOCK}>
          <p className="text-sm text-ink">{ENABLE_SOUND_TEXT}</p>
          <Button variant="primary" onClick={() => void actions.enableSound()} className="shrink-0">
            <span aria-hidden="true">♪</span>
            Enable sound
          </Button>
        </div>
      ) : null}
      {suspended ? (
        <div className={BLOCK}>
          <p className="text-sm text-ink">{SUSPENDED_SOUND_TEXT}</p>
          <Button variant="primary" onClick={() => void actions.resumePlayback()} className="shrink-0">
            <span aria-hidden="true">♪</span>
            Resume sound
          </Button>
        </div>
      ) : null}
      {unsupported ? <Banner tone="info">{AUDIO_UNSUPPORTED_TEXT}</Banner> : null}
      {update !== 'none' ? (
        <Banner tone="info" onDismiss={actions.dismissUpdate}>
          <span className="flex flex-col items-start gap-2">
            <span>{update === 'ready' ? UPDATE_READY_TEXT : UPDATE_RELOAD_NEEDED_TEXT}</span>
            {hasUnsavedDraft(state) ? <span className="font-semibold">{UPDATE_SAVE_FIRST_TEXT}</span> : null}
            <Button variant="primary" onClick={actions.applyUpdate}>
              Reload to update
            </Button>
          </span>
        </Banner>
      ) : null}
      {sessionOnly ? (
        <Banner tone="warning" onDismiss={actions.dismissStorageWarning}>
          {SESSION_STORAGE_TEXT}
        </Banner>
      ) : null}
      <MarkerNote />
    </div>
  );
}
