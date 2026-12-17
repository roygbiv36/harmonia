import type { ReactElement } from 'react';
import { useApp } from '../../../app';
import { cx } from '../../components';
import { QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { ListeningBeta, listeningStatusText } from '../listen/ListenControls';
import type { HeardLine } from './useDiscoveryListening';

/**
 * The discovery's listening line (ADR 0016). Live: what the place is listening for, the beta mark (LISTENING_LABEL)
 * and, politely announced, what it last heard. Not live: one explicit "Listen to my guitar" (or "Resume listening")
 * button, the only way the microphone is ever asked for; touch and "I played it" keep working either way.
 */
export function DiscoveryListenStrip({
  live,
  line,
  listeningFor,
}: {
  live: boolean;
  line: HeardLine | null;
  /** "Strum Dsus2, D or Dsus4." — what this step listens for (shown while live). */
  listeningFor: string;
}): ReactElement {
  const { state, actions } = useApp();
  const status = state.listening.status;
  if (!live) {
    const resume = status === 'paused';
    const starting = status === 'starting';
    return (
      <div className="flex flex-wrap items-center gap-1.5" data-testid="discovery-listen">
        <button
          type="button"
          className={cx(QUIET_BUTTON, 'border border-brass/45 bg-night/50 text-sm')}
          disabled={starting}
          onClick={() => void actions.startListening()}
        >
          <Glyph name="listen" className="size-4 text-amber" />
          {resume ? 'Resume listening' : 'Listen to my guitar'}
        </button>
        <ListeningBeta align="left" />
        {status !== 'off' ? (
          <span className="text-[12px] text-ivory-dim" aria-live="polite">
            {listeningStatusText(state.listening)}.
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-brass/30 bg-night/55 px-2.5 py-1.5" data-testid="discovery-listen">
      <div className="flex items-center gap-1.5">
        <Glyph name="listen" className="size-4 shrink-0 text-amber" />
        <p className="min-w-0 flex-1 text-[13px] text-ivory">
          <span className="font-semibold">Listening.</span> {listeningFor}
        </p>
        <ListeningBeta />
      </div>
      <p
        aria-live="polite"
        className={cx('min-h-5 text-[13px] leading-snug', line?.tone === 'heard' ? 'text-ivory' : 'text-ivory-dim')}
        data-testid="discovery-heard"
        data-tone={line?.tone}
      >
        {line?.text ?? ''}
      </p>
    </div>
  );
}
