import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../../app';
import type { TunerReading } from '../../../audio/listen';
import { STANDARD_TUNING } from '../../../domain';
import { Sheet, cx } from '../../components';
import { stringName } from '../../components/fretboardText';
import { BRASS_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { useListenEvents } from '../listen/hooks';
import { LISTEN_PRIVACY, ListeningBeta } from '../listen/ListenControls';
import { CALM_SLIP, NEUTRAL_SLIP, OVERLAY_MUTED } from './classes';
import { OverlayOrnament } from './OverlayOrnament';

/** Within this many cents (and holding steady) a string reads "in tune". */
export const IN_TUNE_CENTS = 5;
/** Needle range, cents either side. */
const RANGE = 50;
/** A reading older than this fades back to "pluck a string", ms. */
const STALE_MS = 900;

/** Words for a tuner reading: "A string: 12 cents flat — tune up a little" / "A string: in tune". */
export function tunerWords(r: Pick<TunerReading, 'string' | 'stringCents' | 'stable'>): string {
  const name = `${stringName(r.string)} string`;
  const c = Math.round(r.stringCents);
  if (Math.abs(c) > 150) return `${name}? That note is far from any open string — pluck one open string.`;
  if (Math.abs(c) <= IN_TUNE_CENTS) return r.stable ? `${name}: in tune` : `${name}: nearly there, hold it`;
  const dir = c < 0 ? 'flat' : 'sharp';
  const how = Math.abs(c) > 25 ? (c < 0 ? 'tune up' : 'tune down') : c < 0 ? 'tune up a little' : 'tune down a little';
  return `${name}: ${Math.abs(c)} cents ${dir} — ${how}`;
}

/**
 * The tuner (ADR 0016): pluck one open string, see a brass needle swing to how far it is from its target, in cents,
 * with an "in tune" state once the pitch holds steady. Reachable from Settings, the listening menu and the first-run
 * suggestion. The readout is text for screen readers (updated when the words change, not 20 times a second).
 */
export function TunerOverlay({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement {
  const { state, actions } = useApp();
  const live = state.listening.status === 'live';
  const [reading, setReading] = useState<{ r: TunerReading; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const lastWords = useRef('');
  const [spoken, setSpoken] = useState('');

  useEffect(() => {
    actions.setTunerOpen(open);
    if (!open) setReading(null);
    return () => {
      if (open) actions.setTunerOpen(false);
    };
  }, [open, actions]);

  useListenEvents((e) => {
    if (!open || e.type !== 'note' || !e.tuner) return;
    const at = typeof performance !== 'undefined' ? performance.now() : 0;
    setReading({ r: e.tuner, at });
    const words = tunerWords(e.tuner);
    if (words !== lastWords.current) {
      lastWords.current = words;
      setSpoken(words);
    }
  });

  // Fade a stale reading (the string stopped ringing).
  useEffect(() => {
    if (!reading) return undefined;
    const t = setTimeout(() => setNow(performance.now()), STALE_MS);
    return () => clearTimeout(t);
  }, [reading]);
  const fresh = reading !== null && (now === 0 || now - reading.at < STALE_MS);
  const r = fresh ? reading.r : null;
  const cents = r ? Math.max(-RANGE, Math.min(RANGE, r.stringCents)) : 0;
  const inTune = r !== null && Math.abs(r.stringCents) <= IN_TUNE_CENTS && r.stable;
  const angle = (cents / RANGE) * 60;
  const offset = state.listening.tuningCents;

  return (
    <Sheet open={open} title="Tune your guitar" onClose={onClose} tone="glass" ornament={<OverlayOrnament />}>
      <div className="flex flex-col gap-3" data-testid="tuner">
        <div className="flex items-center justify-between gap-2">
          <p className={OVERLAY_MUTED}>Pluck one open string at a time and let it ring.</p>
          <ListeningBeta />
        </div>
        {!live ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-ivory">The tuner listens to your guitar. {LISTEN_PRIVACY}</p>
            <div>
              <button type="button" className={BRASS_BUTTON} onClick={() => void actions.startListening()} disabled={state.listening.status === 'starting'}>
                <Glyph name="listen" className="size-5" />
                {state.listening.status === 'paused' ? 'Resume listening' : 'Listen to my guitar'}
              </button>
            </div>
            {state.listening.notice ? <p className={NEUTRAL_SLIP}>{state.listening.notice}</p> : null}
          </div>
        ) : null}

        <figure className="flex flex-col items-center gap-1" aria-hidden="true">
          <svg viewBox="-130 -120 260 140" className="w-full max-w-[20rem]">
            <path d="M-110 0A110 110 0 0 1 110 0" fill="none" className="stroke-brass/50" strokeWidth={10} strokeLinecap="round" />
            <path
              d={`M${-110 * Math.sin((IN_TUNE_CENTS / RANGE) * (Math.PI / 3))} ${-110 * Math.cos((IN_TUNE_CENTS / RANGE) * (Math.PI / 3))}A110 110 0 0 1 ${110 * Math.sin((IN_TUNE_CENTS / RANGE) * (Math.PI / 3))} ${-110 * Math.cos((IN_TUNE_CENTS / RANGE) * (Math.PI / 3))}`}
              fill="none"
              className={inTune ? 'stroke-calm' : 'stroke-ivory/60'}
              strokeWidth={10}
            />
            {[-50, -25, 0, 25, 50].map((c) => {
              const a = (c / RANGE) * (Math.PI / 3);
              return (
                <g key={c}>
                  <line x1={96 * Math.sin(a)} y1={-96 * Math.cos(a)} x2={86 * Math.sin(a)} y2={-86 * Math.cos(a)} className="stroke-ivory-dim" strokeWidth={1.5} />
                  <text x={74 * Math.sin(a)} y={-74 * Math.cos(a)} textAnchor="middle" dominantBaseline="central" className="fill-ivory-dim text-[11px]">
                    {c === 0 ? '0' : c > 0 ? `+${c}` : c}
                  </text>
                </g>
              );
            })}
            <text x={-118} y={14} textAnchor="start" className="fill-ivory-dim text-[11px]">flat</text>
            <text x={118} y={14} textAnchor="end" className="fill-ivory-dim text-[11px]">sharp</text>
            <g transform={`rotate(${angle})`} className="lively:transition-transform lively:duration-150" data-needle={Math.round(cents)}>
              <line x1={0} y1={6} x2={0} y2={-104} className={r ? (inTune ? 'stroke-calm' : 'stroke-amber') : 'stroke-ivory/30'} strokeWidth={3} strokeLinecap="round" />
            </g>
            <circle r={8} className="fill-brass stroke-[#6e5230]" strokeWidth={1} />
          </svg>
        </figure>

        <div className="flex flex-col items-center gap-1 text-center">
          <p className="font-display text-3xl leading-none font-semibold text-ivory" data-testid="tuner-string">
            {r ? `${stringName(r.string)} string` : 'Pluck a string'}
          </p>
          <p className={cx('text-lg font-semibold', inTune ? 'text-calm' : 'text-amber-bright')} data-testid="tuner-cents">
            {r ? (inTune ? 'In tune' : `${r.stringCents > 0 ? '+' : ''}${Math.round(r.stringCents)} cents`) : '—'}
          </p>
        </div>

        {/* Six targets, low E first: the detected string is outlined (shape, not color alone). */}
        <ol className="flex justify-center gap-1.5" aria-label="Open strings, low E first">
          {STANDARD_TUNING.openMidi.map((_, s) => (
            <li
              key={s}
              aria-current={r?.string === s ? 'true' : undefined}
              className={cx(
                'flex size-11 items-center justify-center rounded-full border text-sm font-semibold',
                r?.string === s ? (inTune ? 'border-calm bg-calm-soft text-calm' : 'border-amber text-amber-bright') : 'border-brass/30 text-ivory-dim',
              )}
            >
              {STANDARD_TUNING.stringLabels[s]}
            </li>
          ))}
        </ol>

        <p role="status" aria-live="polite" className={inTune ? CALM_SLIP : NEUTRAL_SLIP} data-testid="tuner-readout">
          {live ? spoken || 'Listening. Pluck one open string.' : 'Not listening yet.'}
        </p>
        {offset !== null ? (
          <p className={OVERLAY_MUTED}>
            Across your recent strums the guitar sounds about {Math.abs(Math.round(offset))} cents {offset < 0 ? 'flat' : 'sharp'} overall
            {Math.abs(offset) <= 10 ? ' — close enough for listening.' : '.'}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
