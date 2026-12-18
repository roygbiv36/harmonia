import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { MARKER_LABELS } from '../../../practice/progress';
import { useApp } from '../../../app';
import type { AppState } from '../../../app';
import type { DiscoveryMarkerId } from '../../../catalog';
import { cx } from '../../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import type { GlyphName } from '../Glyph';
import { ListenNotices, hasListenNotices } from '../listen/ListenControls';

export const SUSPENDED_SOUND_TEXT = 'Sound was paused by your device.';
export const AUDIO_UNSUPPORTED_TEXT =
  'Sound is not available in this browser. You can still explore every shape and build phrases visually.';
export const SESSION_STORAGE_TEXT =
  'Storage is not available, so your phrases and progress last only until you close Harmonia.';
export const UPDATE_READY_TEXT = 'A new version of Harmonia is ready.';
export const UPDATE_RELOAD_NEEDED_TEXT = 'Harmonia was updated in another tab. Reload when you are ready.';
export const UPDATE_SAVE_FIRST_TEXT = 'Save your phrase first — reloading clears it.';
export const BLOCKED_SOUND_TEXT = 'Sound did not start. Your browser may be blocking it.';

/** How long a Moment chip stays before it fades by itself (it stays while hovered or focused), ms. */
export const MOMENT_MS = 4000;

/** Gentle, hedged wording for each one-time Moment (never points or streaks). Read in full by screen readers. */
export const MARKER_TEXT: Readonly<Record<DiscoveryMarkerId, string>> = {
  'first-sound': 'First sound — you heard the guitar ring out.',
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
      data-pin-avoid=""
      className={cx(
        GLASS_PANEL,
        'flex w-full max-w-xl items-center gap-2 py-0.5 pr-1 pl-3 text-sm short:text-[13px] short:leading-tight lively:animate-scene-fade',
        tone === 'bloom' && 'border-ivory/40',
        tone === 'warm' && 'border-amber/60',
      )}
    >
      <span aria-hidden="true" className={cx('shrink-0', tone === 'bloom' ? 'text-ivory' : 'text-amber')}>
        <Glyph name={glyph} className={cx('size-5', tone === 'bloom' && 'lively:animate-bloom')} />
      </span>
      <div className="min-w-0 flex-1 py-1.5 leading-snug text-ivory short:py-1 short:leading-tight">{children}</div>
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
  /** False where the headphones tip is told another way (the game world: Lumen says it). */
  listenTip?: boolean;
}

/**
 * Status, recovery and storage notices as quiet night-glass slips just under the top bar: "Resume sound" after a
 * device interruption, unsupported audio, the calm "new version ready" notice (never auto-reloads), the session-only
 * storage notice. (Moments are not notices: see MomentChip.) They sit in flow (never floating over the scene) so they can
 * never cover a control such as Skip intro, the legend or a chord on the phrase orbit (WCAG 2.4.11); each scene's
 * flexible region absorbs their height. Rendered by SceneTopBar for every non-Explore scene and by Explore itself.
 */
export function SceneNotices({ extra, listenTip = true }: SceneNoticesProps = {}): ReactElement | null {
  const { state, actions } = useApp();
  if (state.status !== 'ready') return null;
  const suspended = state.audio.status === 'suspended';
  const unsupported = state.audio.status === 'unsupported';
  const update = state.update;
  const sessionOnly = state.storageMode === 'session' && !state.storageWarningDismissed;
  const listen = hasListenNotices(state.listening, listenTip);
  if (!extra && !suspended && !unsupported && update === 'none' && !sessionOnly && !listen) return null;
  return (
    <div className="pointer-events-auto relative z-30 flex shrink-0 flex-col items-center gap-1.5 px-2 pt-1 pb-1 short:gap-1 short:px-0 short:py-0.5" data-testid="scene-notices">
      {extra}
      {listen ? <ListenNotices tip={listenTip} /> : null}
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
    </div>
  );
}

/**
 * A Moment (a one-time discovery marker such as "First sound") as a transient chip in the top bar's title slot
 * (ADR 0014): it takes no layout height, covers only the location title (never a control), stays about four seconds
 * (longer while hovered or focused), can be dismissed, and Moments never stack: the next waits in state.pendingMarkers.
 * The status wrapper stays mounted so screen readers hear each Moment in full.
 */
export function MomentChip({ align = 'start' }: { align?: 'start' | 'center' } = {}): ReactElement | null {
  const { state, actions } = useApp();
  const marker = state.status === 'ready' ? state.newMarker : null;
  const [held, setHeld] = useState(false);
  const dismiss = useRef(actions.dismissMarker);
  dismiss.current = actions.dismissMarker;
  useEffect(() => {
    if (marker === null || held) return undefined;
    const t = setTimeout(() => dismiss.current(), MOMENT_MS);
    return () => clearTimeout(t);
  }, [marker, held]);
  useEffect(() => {
    if (marker === null) setHeld(false);
  }, [marker]);
  return (
    <div role="status" className={cx('pointer-events-none absolute inset-0 flex items-center', align === 'center' && 'justify-center')} data-testid="moment-slot">
      {marker !== null ? (
        <div
          key={marker}
          className={cx(
            GLASS_PANEL,
            'pointer-events-auto flex h-11 max-w-full min-w-0 items-center gap-1.5 border-amber/50 py-0 pr-0.5 pl-2.5 lively:animate-scene-fade',
          )}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          data-testid="marker-notice"
          data-pin-avoid=""
        >
          <span aria-hidden="true" className="shrink-0 text-amber-bright">
            <Glyph name="bloom" className="size-5 lively:animate-bloom" />
          </span>
          <p className="min-w-0 flex-1 truncate text-[13px] leading-tight text-ivory">
            <span className="font-display text-[15px] font-semibold text-amber-bright italic max-[479px]:sr-only short:sr-only">Moment · </span>
            <span aria-hidden="true">{MARKER_LABELS[marker].title}</span>
            <span className="sr-only">{MARKER_TEXT[marker]}</span>
          </p>
          <button type="button" className={GLYPH_BUTTON} aria-label="Dismiss" title="Dismiss" onClick={actions.dismissMarker}>
            <Glyph name="close" className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
