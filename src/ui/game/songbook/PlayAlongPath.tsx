/**
 * Play-along at the learner's pace: the song drawn as a path of stepping stones, one per chord with its shape engraved.
 * Lumen waits on the stone of the chord to strum; each heard match (or "Next" on screen, the manual path) hops it on.
 * At the end a summary says which changes were clean and which took a few tries (shape and words, never colour alone).
 */
import type { ReactElement } from 'react';
import { LISTENING_LABEL, useApp } from '../../../app';
import { getVoicing } from '../../../catalog';
import type { Voicing } from '../../../domain';
import { cx } from '../../components';
import { ART_BASE, BRASS_BUTTON } from '../../world/classes';
import { Glyph } from '../../world/Glyph';
import { ListeningBeta } from '../../world/listen/ListenControls';
import { ShapeEngraving, engravedFrets } from './ChordGlyph';
import type { BookListening } from './listening';
import { changeSummary } from './playAlong';
import { RIM, StringGlyph } from './parts';

const KIT = `${ART_BASE}game-kit.svg`;

/** The panel under a song: start playing along (or listening), follow the stones, read the summary. */
export function PlayAlongPanel({ songKey, ids, listen }: { songKey: string; ids: string[]; listen: BookListening }): ReactElement {
  const { state, actions } = useApp();
  const status = state.listening.status;
  const mine = listen.mode === 'play-along' && listen.songKey === songKey;
  const pa = mine ? listen.playAlong : null;
  const voicings = (mine ? listen.ids : ids).map((id) => getVoicing(id)).filter((v): v is Voicing => v !== undefined);
  const summary = pa?.done ? changeSummary(voicings, pa) : null;

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-brass/35 bg-night/55 p-3" data-testid="play-along" data-mode={mine ? 'play-along' : 'none'}>
      <div className="flex items-center gap-1.5">
        <Glyph name="listen" className="size-5 shrink-0 text-amber" />
        <p className="min-w-0 flex-1 font-display text-lg leading-tight text-ivory">Play along with your guitar</p>
        <ListeningBeta />
      </div>
      {!mine ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={cx(BRASS_BUTTON, 'pl-1.5 text-sm')}
            disabled={ids.length < 2}
            data-sign="G"
            onClick={() => listen.startPlayAlong(songKey, ids)}
          >
            <StringGlyph letter="G" className="border-night/40 bg-night/80" />
            Play along
          </button>
          {!listen.live ? (
            <button type="button" className={cx(RIM, 'pl-2.5 text-sm')} disabled={status === 'starting'} onClick={() => void actions.startListening()}>
              <Glyph name="listen" className="size-5 text-amber" />
              {status === 'paused' ? 'Resume listening' : 'Listen to my guitar'}
            </button>
          ) : null}
          <p className="w-full text-xs text-ivory-dim">
            {ids.length < 2
              ? 'Play along needs two or more chords.'
              : listen.live
                ? 'Strum each chord in turn; Lumen waits for you. Pluck the G string twice to start or stop.'
                : 'Without listening, Next moves Lumen on by hand.'}
          </p>
        </div>
      ) : null}
      {mine && pa ? <StonePath voicings={voicings} index={pa.index} results={pa.results} tilt={listen.tilt} /> : null}
      {mine && pa && !pa.done ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-ivory" data-testid="play-along-target">
            Strum <span className="font-semibold text-amber-bright">{voicings[pa.index]?.displayName}</span> · chord {pa.index + 1} of {pa.count}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={cx(RIM, 'text-sm')} onClick={listen.advance}>
              Next
              <span aria-hidden="true">›</span>
            </button>
            <button type="button" className={cx(RIM, 'text-sm')} onClick={listen.stop}>
              <Glyph name="stop" className="size-5 text-amber" />
              Stop playing along
            </button>
          </div>
        </div>
      ) : null}
      {summary ? (
        <div className="flex flex-col gap-1.5" data-testid="play-along-summary">
          <p className="text-sm font-semibold text-ivory">Your changes</p>
          <ul className="flex flex-col gap-0.5">
            {summary.map((c, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-ivory" data-clean={c.clean ? 'true' : 'false'}>
                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0">
                  {c.clean ? (
                    <>
                      <circle cx={8} cy={8} r={7} className="fill-amber" />
                      <path d="M4.5 8.2l2.3 2.3 4.7-4.8" fill="none" className="stroke-night" strokeWidth={1.8} strokeLinecap="round" />
                    </>
                  ) : (
                    <circle cx={8} cy={8} r={6} fill="none" className="stroke-ivory-dim" strokeWidth={1.5} strokeDasharray="2.5 2" />
                  )}
                </svg>
                <span>
                  {c.fromName} → {c.toName}: {c.clean ? 'clean' : 'took a few tries'}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => listen.startPlayAlong(songKey, listen.ids)}>
              Play along again
            </button>
            <button type="button" className={cx(RIM, 'text-sm')} onClick={listen.stop}>
              Done
            </button>
          </div>
        </div>
      ) : null}
      {mine ? (
        <>
          <p aria-live="polite" className="min-h-5 text-sm text-ivory" data-testid="play-along-feedback">
            {listen.feedback}
          </p>
          <p className="text-xs leading-snug text-ivory-dim">{LISTENING_LABEL}</p>
        </>
      ) : null}
    </div>
  );
}

/** The stepping stones (decorative: the target line and the summary carry the words). */
export function StonePath({
  voicings,
  index,
  results,
  tilt = 0,
}: {
  voicings: Voicing[];
  index: number;
  results: ('clean' | 'retried' | null)[];
  tilt?: number;
}): ReactElement {
  const { state } = useApp();
  const mirror = state.settings.handedness === 'left';
  const n = voicings.length;
  const step = 78;
  const W = Math.max(1, n) * step + 10;
  const H = 128;
  const yAt = (i: number) => 74 + (i % 2 === 0 ? 0 : -12);
  const xAt = (i: number) => 5 + i * step + step / 2;
  const at = Math.min(index, n - 1);
  const lumenX = xAt(at);
  const lumenY = yAt(at) - 22;
  return (
    <div className="-mx-1 overflow-x-auto px-1" data-testid="stone-path" data-index={index}>
      <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} className="h-32 max-w-none" style={{ width: Math.min(W, 640) }}>
        <path
          d={voicings.map((_, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)} ${yAt(i) + 10}`).join('')}
          fill="none"
          className="stroke-ivory-dim/60"
          strokeWidth={1.4}
          strokeDasharray="2 6"
          strokeLinecap="round"
        />
        {voicings.map((v, i) => {
          const done = results[i] !== null && results[i] !== undefined;
          const here = i === index;
          const frets = engravedFrets(v);
          return (
            <g key={i} data-stone={i} data-state={here ? 'here' : done ? (results[i] ?? 'done') : 'ahead'}>
              {here ? <ellipse cx={xAt(i)} cy={yAt(i) + 6} rx={38} ry={22} className="fill-amber/20" /> : null}
              <image href={`${ART_BASE}songbook-stone.svg`} x={xAt(i) - 36} y={yAt(i) - 16} width={72} height={52} opacity={done || here ? 1 : 0.75} />
              <ShapeEngraving voicing={v} x={xAt(i) - 12} y={yAt(i) - 4} width={24} height={2.6 * frets} mirror={mirror} lit={here || done} unit={0.55} />
              <text x={xAt(i)} y={yAt(i) + 50} textAnchor="middle" className={cx('font-display font-semibold', here ? 'fill-amber-bright' : 'fill-ivory')} style={{ fontSize: 15 }}>
                {v.displayName}
              </text>
              {results[i] === 'clean' ? <circle cx={xAt(i) + 26} cy={yAt(i) - 12} r={4} className="fill-amber" /> : null}
              {results[i] === 'retried' ? <circle cx={xAt(i) + 26} cy={yAt(i) - 12} r={4} fill="none" className="stroke-ivory-dim" strokeWidth={1.4} strokeDasharray="2 1.6" /> : null}
            </g>
          );
        })}
        {n > 0 ? (
          <g
            data-lumen
            data-tilt={tilt > 0 ? 'true' : 'false'}
            style={{ transform: `translate(${lumenX}px, ${lumenY}px)` }}
            className="lively:transition-transform lively:duration-500 lively:ease-out"
          >
            <g transform={tilt > 0 ? 'rotate(-12)' : undefined}>
              <use href={`${KIT}#lumen-idle`} x={-20} y={-40} width={40} height={45} />
            </g>
          </g>
        ) : null}
      </svg>
    </div>
  );
}
