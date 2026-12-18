/**
 * Listening controls shared by every scene (ADR 0016): the listening glyph in the top bar (breathes with the input
 * level, status in words, a small menu with Listen / Resume / Stop, Tune and the beta label), the compact "beta" mark
 * with its info popover (LISTENING_LABEL is on every listening surface), and the listening notices (calm fallback
 * messages, the one-time headphones tip, the tuner suggestion, Resume listening).
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { HEADPHONES_TIP, LISTENING_LABEL, useApp } from '../../../app';
import type { ListeningState, ListeningStatus } from '../../../app';
import { cx } from '../../components';
import { useShell } from '../../shell/ShellContext';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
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

/**
 * The listening glyph for the top bar. Off: tapping it opens a small menu whose first button opens the microphone
 * (that tap is the gesture the browser needs). Live: a ring breathes with the input level; the menu stops listening
 * or opens the tuner. Status is spoken by name and in a polite status line.
 */
export function ListenGlyph(): ReactElement {
  const { state, actions } = useApp();
  const shell = useShell();
  const l = state.listening;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const status = listeningStatusText(l);
  const live = l.status === 'live';
  const reduced = state.reducedMotion;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onDown = (e: Event): void => {
      const t = e.target as Node | null;
      if (t && !panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const ring: CSSProperties = { transform: `scale(${1 + (live && !l.selfMuted ? l.level : 0) * 0.45})` };
  const primary =
    l.status === 'live' ? null : l.status === 'paused' ? 'Resume listening' : l.status === 'starting' ? null : 'Listen to my guitar';

  return (
    <div className="relative" data-testid="listen-glyph" data-status={l.status} data-level={l.level}>
      <button
        ref={buttonRef}
        type="button"
        className={cx(GLYPH_BUTTON, 'relative')}
        aria-label={`Listening: ${status}`}
        title={status}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        {live ? (
          <span
            aria-hidden="true"
            className={cx(
              'pointer-events-none absolute inset-1 rounded-full border-2',
              l.selfMuted ? 'border-ivory-dim/40' : 'border-amber/80',
              !reduced && 'lively:transition-transform lively:duration-100',
              l.level === 0 && !l.selfMuted && 'lively:animate-listen-breathe',
            )}
            style={reduced ? undefined : ring}
            data-ring=""
          />
        ) : null}
        <Glyph name={live || l.status === 'starting' ? 'listen' : 'listen-off'} className={cx(live ? 'text-amber-bright' : 'text-ivory-dim')} />
        <span aria-hidden="true" className="absolute -right-1 bottom-0 rounded-full bg-night/90 px-1 text-[11px] leading-none font-bold tracking-wide text-ivory-dim uppercase">
          β
        </span>
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className={cx(GLASS_PANEL, 'absolute top-12 right-0 z-50 flex w-72 flex-col gap-2 p-3 lively:animate-scene-fade')}
          data-testid="listen-menu"
        >
          <p className="font-display text-lg leading-tight text-ivory">{status}</p>
          {primary ? (
            <button
              type="button"
              className={cx(BRASS_BUTTON, 'w-full')}
              onClick={() => {
                setOpen(false);
                void actions.startListening();
              }}
            >
              <Glyph name="listen" className="size-5" />
              {primary}
            </button>
          ) : null}
          {live ? (
            <button
              type="button"
              className={cx(QUIET_BUTTON, 'w-full justify-start border border-brass/40')}
              onClick={() => {
                setOpen(false);
                actions.stopListening();
              }}
            >
              <Glyph name="listen-off" className="size-5 text-amber" />
              Stop listening
            </button>
          ) : null}
          <button
            type="button"
            aria-haspopup="dialog"
            className={cx(QUIET_BUTTON, 'w-full justify-start border border-brass/40')}
            onClick={() => {
              setOpen(false);
              shell.openTuner?.();
            }}
          >
            <Glyph name="tuner" className="size-5 text-amber" />
            Tune my guitar
          </button>
          <p className="text-[13px] leading-snug text-ivory">{LISTENING_LABEL}</p>
          <p className="text-[12px] leading-snug text-ivory-dim">
            {LISTEN_PRIVACY} {HEADPHONES_TIP.replace('Tip: h', 'H')} The strings on screen always work too.
          </p>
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
