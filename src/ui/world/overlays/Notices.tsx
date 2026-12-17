import type { ReactElement, ReactNode } from 'react';
import { useApp } from '../../../app';
import type { AppState } from '../../../app';
import type { DiscoveryMarkerId } from '../../../catalog';
import { cx } from '../../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import type { GlyphName } from '../Glyph';

export const SUSPENDED_SOUND_TEXT = 'Sound was paused by your device.';
export const AUDIO_UNSUPPORTED_TEXT =
  'Sound is not available in this browser. You can still explore every shape and build phrases visually.';
export const SESSION_STORAGE_TEXT =
  'Storage is not available, so your phrases and progress last only until you close Harmonia.';
export const UPDATE_READY_TEXT = 'A new version of Harmonia is ready.';
export const UPDATE_RELOAD_NEEDED_TEXT = 'Harmonia was updated in another tab. Reload when you are ready.';
export const UPDATE_SAVE_FIRST_TEXT = 'Save your phrase first — reloading clears it.';
export const BLOCKED_SOUND_TEXT = 'Sound did not start. Your browser may be blocking it.';

/** Gentle, hedged wording for each one-time discovery marker (never points or streaks). */
export const MARKER_TEXT: Readonly<Record<DiscoveryMarkerId, string>> = {
  'first-sound': 'First sound — you heard a chord ring out.',
  'first-contrast': 'First contrast — you heard two chords side by side.',
  'first-common-tone-transition': 'First kept-note change — you moved to a chord that keeps notes from the last one.',
  'first-phrase': 'First phrase — you kept a short path of chords.',
};

/**
 * True when the draft holds work a reload would lose: a new phrase with entries, or edits to a saved phrase
 * (entries, beats or tempo differ from what was saved).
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

/** One quiet in-world notice: a night-glass slip with an etched glyph, never red. */
export function Notice({
  glyph,
  tone = 'quiet',
  children,
  action,
  onDismiss,
  testId,
}: {
  glyph: GlyphName;
  tone?: 'quiet' | 'bloom' | 'warm';
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  testId?: string;
}): ReactElement {
  return (
    <div
      role="status"
      data-tone={tone}
      data-testid={testId}
      className={cx(
        GLASS_PANEL,
        'flex w-full max-w-xl items-center gap-2 py-0.5 pr-1 pl-3 text-sm lively:animate-scene-fade',
        tone === 'bloom' && 'border-rose/50',
        tone === 'warm' && 'border-amber/60',
      )}
    >
      <span aria-hidden="true" className={cx('shrink-0', tone === 'bloom' ? 'text-rose-light' : 'text-amber')}>
        <Glyph name={glyph} className={cx('size-5', tone === 'bloom' && 'lively:animate-bloom')} />
      </span>
      <div className="min-w-0 flex-1 py-1.5 leading-snug text-ivory">{children}</div>
      {action}
      {onDismiss ? (
        <button type="button" className={GLYPH_BUTTON} aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
          <Glyph name="close" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

export interface SceneNoticesProps {
  /** Scene-specific notices shown first (e.g. Explore's blocked-sound recovery). */
  extra?: ReactNode;
}

/**
 * Status, recovery and storage notices as quiet night-glass slips just under the top bar: "Resume sound" after a
 * device interruption, unsupported audio, the calm "new version ready" notice (never auto-reloads), the session-only
 * storage notice and a newly bloomed discovery marker. They sit in flow (never floating over the scene) so they can
 * never cover a control such as Skip intro, the legend or a chord on the phrase orbit (WCAG 2.4.11); each scene's
 * flexible region absorbs their height. Rendered by SceneTopBar for every non-Explore scene and by Explore itself.
 */
export function SceneNotices({ extra }: SceneNoticesProps = {}): ReactElement | null {
  const { state, actions } = useApp();
  if (state.status !== 'ready') return null;
  const suspended = state.audio.status === 'suspended';
  const unsupported = state.audio.status === 'unsupported';
  const update = state.update;
  const sessionOnly = state.storageMode === 'session' && !state.storageWarningDismissed;
  const marker = state.newMarker;
  if (!extra && !suspended && !unsupported && update === 'none' && !sessionOnly && marker === null) return null;
  return (
    <div className="relative z-30 flex shrink-0 flex-col items-center gap-1.5 px-3 pt-1 pb-1" data-testid="scene-notices">
      {extra}
      {suspended ? (
        <Notice
          glyph="sound-off"
          tone="warm"
          action={
            <button type="button" className={cx(BRASS_BUTTON, 'shrink-0 px-3 text-sm')} onClick={() => void actions.resumePlayback()}>
              Resume sound
            </button>
          }
        >
          {SUSPENDED_SOUND_TEXT}
        </Notice>
      ) : null}
      {unsupported ? <Notice glyph="sound-off">{AUDIO_UNSUPPORTED_TEXT}</Notice> : null}
      {update !== 'none' ? (
        <Notice
          glyph="bloom"
          onDismiss={actions.dismissUpdate}
          action={
            <button type="button" className={cx(BRASS_BUTTON, 'shrink-0 px-3 text-sm')} onClick={actions.applyUpdate}>
              Reload to update
            </button>
          }
        >
          <span className="block">{update === 'ready' ? UPDATE_READY_TEXT : UPDATE_RELOAD_NEEDED_TEXT}</span>
          {hasUnsavedDraft(state) ? <span className="block font-semibold text-amber-bright">{UPDATE_SAVE_FIRST_TEXT}</span> : null}
        </Notice>
      ) : null}
      {sessionOnly ? (
        <Notice glyph="legend" onDismiss={actions.dismissStorageWarning} testId="session-notice">
          {SESSION_STORAGE_TEXT}
        </Notice>
      ) : null}
      {marker !== null ? (
        <Notice glyph="bloom" tone="bloom" onDismiss={actions.dismissMarker} testId="marker-notice">
          <span className="font-semibold text-rose-light">Discovery: </span>
          {MARKER_TEXT[marker]}
        </Notice>
      ) : null}
    </div>
  );
}
