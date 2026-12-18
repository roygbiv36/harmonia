/**
 * Listening pieces shared by the game and the songbook (ADR 0016): the status in words (the pause menu's Listening
 * tile), the compact "beta" mark with its info popover (LISTENING_LABEL is on every listening surface), and the
 * listening notices (calm fallback messages, the one-time headphones tip, the tuner suggestion, Resume listening).
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { HEADPHONES_TIP, LISTENING_LABEL, useApp } from '../../../app';
import type { ListeningState, ListeningStatus } from '../../../app';
import { cx } from '../../components';
import { useShell } from '../../shell/ShellContext';
import { BRASS_BUTTON, GLASS_PANEL } from '../classes';
import { Notice } from '../overlays/Notices';

/** Status of listening in words (the glyph's name and the menu's first line). */
export function listeningStatusText(l: Pick<ListeningState, 'status' | 'selfMuted'>): string {
  const words: Record<ListeningStatus, string> = {
    off: 'Listening is off',
    starting: 'Asking for the microphone',
    live: l.selfMuted ? 'Listening paused while Harmonia plays' : 'Listening to your guitar',
    denied: 'Microphone not allowed — playing on screen',
    unavailable: 'No microphone — playing on screen',
    paused: 'Listening is paused',
  };
  return words[l.status];
}

/** Privacy line shown with the label. */
export const LISTEN_PRIVACY = 'Sound is analyzed on this device only; nothing is recorded or uploaded.';

/**
 * The compact "beta" mark: a small button whose popover holds LISTENING_LABEL. Screen readers always get the label
 * (aria-describedby), sighted learners see "beta" and open the popover for the full line.
 */
export function ListeningBeta({ className, align = 'right' }: { className?: string; align?: 'left' | 'right' }): ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onDown = (e: Event): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  return (
    <div ref={ref} className={cx('relative inline-flex', className)} data-testid="listening-beta">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        aria-describedby={`${id}-label`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[11px] font-semibold tracking-wide text-ivory-dim uppercase hover:text-ivory"
      >
        <span aria-hidden="true" className="rounded-full border border-brass/50 px-1.5 py-px">
          beta
        </span>
        <span className="sr-only">About listening (beta)</span>
      </button>
      <span id={`${id}-label`} className="sr-only">
        {LISTENING_LABEL}
      </span>
      {open ? (
        <div
          id={`${id}-pop`}
          className={cx(
            GLASS_PANEL,
            'absolute top-11 z-50 w-64 p-3 text-left text-[13px] leading-snug normal-case lively:animate-scene-fade',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          <p className="font-semibold text-ivory">{LISTENING_LABEL}</p>
          <p className="mt-1.5 text-ivory-dim">{LISTEN_PRIVACY} Touch always works too.</p>
        </div>
      ) : null}
    </div>
  );
}

/** Listening notices for SceneNotices: Resume listening, the calm fallback line, the tip and the tuner offer. */
export function ListenNotices({ tip = true }: { tip?: boolean } = {}): ReactElement | null {
  const { state, actions } = useApp();
  const shell = useShell();
  const l = state.listening;
  const items: ReactElement[] = [];
  if (l.status === 'paused') {
    items.push(
      <Notice
        key="paused"
        glyph="listen-off"
        tone="warm"
        testId="listen-paused"
        action={
          <button type="button" className={cx(BRASS_BUTTON, 'shrink-0 px-3 text-sm')} onClick={() => void actions.startListening()}>
            Resume listening
          </button>
        }
      >
        {l.notice ?? 'Listening is paused. The strings on screen still work.'}
      </Notice>,
    );
  } else if (l.notice) {
    items.push(
      <Notice key="notice" glyph="listen-off" testId="listen-notice" onDismiss={() => actions.dismissListenNotice('notice')}>
        {l.notice}
      </Notice>,
    );
  }
  if (tip && l.tip && l.status === 'live') {
    items.push(
      <Notice key="tip" glyph="sound-on" testId="listen-tip" onDismiss={() => actions.dismissListenNotice('tip')}>
        {HEADPHONES_TIP}
      </Notice>,
    );
  }
  if (l.tunerOffer && l.status === 'live') {
    const cents = l.tuningCents;
    const text =
      cents !== null && Math.abs(cents) > 30
        ? `Your guitar sounds about ${Math.round(Math.abs(cents))} cents ${cents < 0 ? 'flat' : 'sharp'}. A quick tune helps listening.`
        : 'A string sounds a little out of tune. A quick tune helps listening.';
    items.push(
      <Notice
        key="tuner"
        glyph="tuner"
        tone="warm"
        testId="listen-tuner-offer"
        onDismiss={() => actions.dismissListenNotice('tuner')}
        action={
          <button type="button" aria-haspopup="dialog" className={cx(BRASS_BUTTON, 'shrink-0 px-3 text-sm')} onClick={() => shell.openTuner?.()}>
            Tune
          </button>
        }
      >
        {text}
      </Notice>,
    );
  }
  return items.length ? <>{items}</> : null;
}

/** True when ListenNotices would render something (SceneNotices uses it to decide whether to show at all). */
export function hasListenNotices(l: ListeningState, tip = true): boolean {
  return l.status === 'paused' || l.notice !== null || (l.status === 'live' && ((tip && l.tip) || l.tunerOffer));
}
