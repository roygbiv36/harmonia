/**
 * One song of Lumen's songbook, on its own page: its name, tempo and date, a small constellation drawn beside the
 * title, the chords as engraved tablets (symbol and real shape), Play / Stop, play-along along a path of stones, Edit
 * this page (into the page being written), inline Rename and Delete, and "Play from shapes" with names hidden.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp } from '../../../app';
import { getVoicing } from '../../../catalog';
import type { Sequence, Voicing } from '../../../domain';
import { FretboardDiagram, TempoControl, cx } from '../../components';
import { BRASS_BUTTON, QUIET_BUTTON } from '../../world/classes';
import { Glyph } from '../../world/Glyph';
import { OVERLAY_CHOICE_INPUT, OVERLAY_CHOICE_ROW, OVERLAY_FIELD } from '../../world/overlays/classes';
import { WoodPlaque } from '../../world/overlays/PracticeOverlay';
import { ShapeEngraving, engravedFrets } from './ChordGlyph';
import type { BookListening } from './listening';
import { draftAtRisk, formatUpdated, miniConstellation, plural, sameEntries, shapeDescription } from './model';
import { INSET, PAGE_TITLE, RIM, RUNNING_HEAD, Rule } from './parts';
import { PlayAlongPanel } from './PlayAlongPath';

type Then = 'edit' | 'play' | 'tempo';
type Mode = { kind: 'view' } | { kind: 'rename' } | { kind: 'delete' } | { kind: 'replace'; then: Then; bpm?: number };
type FocusTarget = 'rename' | 'delete' | 'edit' | 'play' | 'tempo';

export interface SongPageProps {
  song: Sequence;
  number: number;
  headingId: string;
  listen: BookListening;
  /** The song was loaded into the page being written: turn to it. */
  onEdit: () => void;
  onDeleted: () => void;
}

export function SongPage({ song, number, headingId, listen, onEdit, onDeleted }: SongPageProps): ReactElement {
  const { state, actions } = useApp();
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [name, setName] = useState(song.name);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [hideNames, setHideNames] = useState(true);
  const namesHidden = shapesOpen && hideNames;
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmCancel = useRef<HTMLButtonElement>(null);
  const refs = {
    rename: useRef<HTMLButtonElement>(null),
    delete: useRef<HTMLButtonElement>(null),
    edit: useRef<HTMLButtonElement>(null),
    play: useRef<HTMLButtonElement>(null),
    tempo: useRef<HTMLDivElement>(null),
  };
  const returnFocus = useRef<FocusTarget | null>(null);
  const displayName = song.name || defaultPhraseName(song.entries);
  const progression = state.playing.kind === 'progression' || state.audio.paused;
  const isThis = state.editingSequenceId === song.id && sameEntries(song.entries, state.draft.entries);
  const playingHere = progression && isThis;
  const playingIndex = playingHere ? state.playing.entryIndex : null;
  const mirror = state.settings.handedness === 'left';
  const ids = song.entries.map((e) => e.voicingId).filter((id) => getVoicing(id) !== undefined);

  useEffect(() => {
    if (mode.kind === 'rename') {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (mode.kind === 'delete' || mode.kind === 'replace') {
      confirmCancel.current?.focus();
    } else if (returnFocus.current) {
      const target = refs[returnFocus.current];
      returnFocus.current = null;
      target.current?.focus();
    }
    // refs are stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const back = (to: FocusTarget): void => {
    returnFocus.current = to;
    setMode({ kind: 'view' });
  };

  const go = async (then: Then, bpm?: number): Promise<void> => {
    setMode({ kind: 'view' });
    await actions.loadSequence(song.id, { route: null });
    if (then === 'tempo') {
      if (bpm !== undefined) await actions.setTempo(bpm);
    } else if (then === 'play') {
      listen.stop();
      await actions.playDraft();
      refs.play.current?.focus();
    } else {
      onEdit();
    }
  };

  const request = (then: Then, bpm?: number): void => {
    if (draftAtRisk(state, song.id)) setMode({ kind: 'replace', then, bpm });
    else void go(then, bpm);
  };

  // Tempo: the song plays from the page being written, so changing it loads the song there (asking first when that
  // would replace unkept chords); "Keep this tempo" writes it into the song.
  const loaded = isThis;
  const tempo = loaded ? state.draft.tempo : song.tempo;
  const onTempo = (bpm: number): void => {
    if (loaded) void actions.setTempo(bpm);
    else request('tempo', bpm);
  };

  const onRename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const next = name.trim();
    if (next.length === 0) return;
    void actions.renameSequence(song.id, next);
    back('rename');
  };

  const onRenameKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setName(song.name);
      back('rename');
    }
  };

  const updated = formatUpdated(song.updatedAt);

  return (
    <div className="flex flex-col gap-4" data-testid="song-page" data-song={song.id} data-playing={playingHere ? 'true' : undefined}>
      <p className={RUNNING_HEAD}>Song {number}</p>
      <div className="flex items-start gap-3">
        <Constellation song={song} playingIndex={playingIndex} />
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className={PAGE_TITLE}>
            {displayName}
          </h2>
          <p className="text-sm text-ivory-dim">
            {plural(song.entries.length, 'chord')} · {song.tempo} BPM
            {updated ? (
              <>
                {' '}
                · <time dateTime={song.updatedAt}>{updated}</time>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <ul aria-label={`Chords of ${displayName}`} className="flex flex-wrap items-end gap-x-2 gap-y-2.5">
        {song.entries.map((e, i) => {
          const v = getVoicing(e.voicingId);
          return v ? (
            <ShapeChip key={e.key} voicing={v} mirror={mirror} lit={playingIndex === i} label={namesHidden ? `Shape ${i + 1}` : null} />
          ) : (
            <li key={e.key} className="self-center pb-2 text-sm text-ivory-dim">
              Unknown shape
            </li>
          );
        })}
      </ul>

      {mode.kind === 'rename' ? (
        <form onSubmit={onRename} className={cx(INSET, 'flex flex-col gap-2 p-3')}>
          <label htmlFor={inputId} className="text-sm font-semibold text-ivory">
            New name
          </label>
          <input
            id={inputId}
            ref={inputRef}
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={onRenameKey}
            className={OVERLAY_FIELD}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={BRASS_BUTTON} disabled={name.trim().length === 0}>
              Save name
            </button>
            <button
              type="button"
              className={QUIET_BUTTON}
              onClick={() => {
                setName(song.name);
                back('rename');
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : mode.kind === 'delete' ? (
        <div role="group" aria-label={`Delete ${song.name}?`} className={cx(INSET, 'flex flex-col gap-2 border-amber/50 p-3')}>
          <p className="text-sm text-ivory">Tear out “{song.name}”? This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <button ref={confirmCancel} type="button" className={RIM} onClick={() => back('delete')}>
              Keep it
            </button>
            <button type="button" className={BRASS_BUTTON} onClick={() => void actions.deleteSequence(song.id).then(onDeleted)}>
              Delete
            </button>
          </div>
        </div>
      ) : mode.kind === 'replace' ? (
        <div role="group" aria-label="Replace the song you are writing?" className={cx(INSET, 'flex flex-col gap-2 border-amber/50 p-3')}>
          <p className="text-sm text-ivory">The song you are writing has chords that are not kept yet. Opening “{song.name}” replaces it.</p>
          <div className="flex flex-wrap gap-2">
            <button ref={confirmCancel} type="button" className={RIM} onClick={() => back(mode.then)}>
              Cancel
            </button>
            <button type="button" className={BRASS_BUTTON} onClick={() => void go(mode.then, mode.bpm)}>
              {mode.then === 'play' ? 'Replace and play' : mode.then === 'tempo' ? 'Replace and change tempo' : 'Replace and edit'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {playingHere ? (
            <button ref={refs.play} type="button" className={cx(BRASS_BUTTON, 'pl-3')} aria-label={`Stop ${displayName}`} onClick={actions.stop} data-testid="songbook-stop">
              <Glyph name="stop" className="size-5" />
              Stop
            </button>
          ) : (
            <button
              ref={refs.play}
              type="button"
              className={cx(BRASS_BUTTON, 'pl-3')}
              aria-label={`Play ${displayName}`}
              disabled={state.audio.status === 'unsupported'}
              onClick={() => request('play')}
            >
              <Glyph name="play" className="size-5" />
              Play
            </button>
          )}
          {playingHere ? (
            state.audio.paused ? (
              <button type="button" className={RIM} onClick={() => void actions.resumePlayback()}>
                <Glyph name="play" className="size-5 text-amber" />
                Resume
              </button>
            ) : (
              <button type="button" className={RIM} onClick={actions.pausePlayback}>
                <Glyph name="pause" className="size-5 text-amber" />
                Pause
              </button>
            )
          ) : null}
          <button ref={refs.edit} type="button" className={cx(RIM, 'pl-2.5')} aria-describedby={headingId} onClick={() => request('edit')}>
            <Glyph name="phrase" className="size-5 text-amber" />
            Edit this page
          </button>
          <span className="flex items-center">
            <button
              ref={refs.rename}
              type="button"
              className={cx(QUIET_BUTTON, 'px-2.5 text-sm text-ivory-dim')}
              aria-label={`Rename ${song.name}`}
              onClick={() => {
                setName(song.name);
                setMode({ kind: 'rename' });
              }}
            >
              Rename
            </button>
            <span aria-hidden="true" className="text-brass/60">
              ·
            </span>
            <button
              ref={refs.delete}
              type="button"
              className={cx(QUIET_BUTTON, 'px-2.5 text-sm text-ivory-dim')}
              aria-label={`Delete ${song.name}`}
              onClick={() => setMode({ kind: 'delete' })}
            >
              Delete
            </button>
          </span>
        </div>
      )}

      <div ref={refs.tempo} tabIndex={-1} className={cx(INSET, 'flex flex-col gap-1.5 p-2.5 focus:outline-none')} data-testid="song-tempo">
        <TempoControl value={tempo} onChange={onTempo} />
        {loaded && state.draft.tempo !== song.tempo ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-ivory-dim">Kept at {song.tempo} BPM.</p>
            <button type="button" className={cx(RIM, 'min-h-11 text-sm')} onClick={() => void actions.saveDraft(song.name)}>
              Keep {state.draft.tempo} BPM
            </button>
          </div>
        ) : null}
      </div>

      <PlayAlongPanel songKey={song.id} ids={ids} listen={listen} />

      <Rule />
      <ShapesDisclosure song={song} label={`${displayName}, shape by shape`} hideNames={hideNames} onHideNames={setHideNames} onToggle={setShapesOpen} />
    </div>
  );
}

/** The song's own small constellation, drawn like an illuminated initial (decorative). */
export function Constellation({ song, playingIndex }: { song: Sequence; playingIndex: number | null }): ReactElement {
  const pts = miniConstellation(song.entries.map((e) => e.voicingId)).map((p) => ({ x: 8 + p.x * 64, y: 8 + p.y * 64 }));
  return (
    <svg aria-hidden="true" viewBox="0 0 80 80" className="size-16 shrink-0 sm:size-20" data-testid="mini-constellation">
      <rect x={2} y={2} width={76} height={76} rx={10} className="fill-night/70 stroke-brass/70" strokeWidth={1.2} />
      <rect x={6} y={6} width={68} height={68} rx={7} fill="none" className="stroke-brass/35" strokeWidth={0.8} strokeDasharray="1.5 3" />
      {pts.length > 1 ? (
        <path d={`M${pts.map((p) => `${p.x} ${p.y}`).join('L')}`} fill="none" className={playingIndex !== null ? 'stroke-amber/80' : 'stroke-ivory-dim/70'} strokeWidth={1} strokeDasharray="1.5 3" />
      ) : null}
      {pts.map((p, i) => {
        const lit = playingIndex === i;
        return (
          <g key={song.entries[i]!.key} data-star={i} data-lit={lit ? 'true' : 'false'}>
            <circle cx={p.x} cy={p.y} r={lit ? 7 : 5} className={lit ? 'fill-amber/30' : 'fill-amber/10'} />
            <path
              d={`M${p.x} ${p.y - 4.5}Q${p.x + 0.6} ${p.y - 0.6} ${p.x + 4.5} ${p.y}Q${p.x + 0.6} ${p.y + 0.6} ${p.x} ${p.y + 4.5}Q${p.x - 0.6} ${p.y + 0.6} ${p.x - 4.5} ${p.y}Q${p.x - 0.6} ${p.y - 0.6} ${p.x} ${p.y - 4.5}Z`}
              className={lit ? 'fill-amber-bright' : i === 0 ? 'fill-ivory' : 'fill-ivory/85'}
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * One chord of a song as a small engraved tablet: its symbol at the top and its real shape (with finger numbers)
 * below. The shape is described in words for screen readers.
 */
export function ShapeChip({ voicing, mirror, lit, label }: { voicing: Voicing; mirror: boolean; lit: boolean; label: string | null }): ReactElement {
  const frets = engravedFrets(voicing);
  const w = 34;
  const h = 9 * frets;
  return (
    <li
      className={cx(
        'flex min-w-[3.1rem] flex-col items-center gap-0.5 rounded-t-[0.9rem] rounded-b-[4px] border px-1 pt-1 pb-0.5 shadow-[inset_0_1px_0_rgb(243_213_149/0.25),0_2px_8px_rgb(4_8_16/0.45)] max-[359px]:min-w-[2.8rem] sm:min-w-[3.6rem]',
        lit ? 'border-amber bg-[linear-gradient(180deg,#4a3a22,#2a2317)]' : 'border-brass/55 bg-[linear-gradient(180deg,#1f3354,#101d33)]',
      )}
      data-lit={lit ? 'true' : 'false'}
    >
      <span className={cx('font-display text-[15px] leading-none font-semibold whitespace-nowrap sm:text-[17px]', lit ? 'text-amber-bright' : 'text-ivory')}>
        {label ?? voicing.displayName}
      </span>
      {label === null ? <span className="sr-only">: {shapeDescription(voicing)}</span> : null}
      <svg aria-hidden="true" viewBox={`-5 -10 ${w + 10} ${h + 12}`} className="h-[2.7rem] w-auto max-[359px]:h-[2.4rem] sm:h-[3.3rem]">
        <ShapeEngraving voicing={voicing} x={0} y={0} width={w} height={h} mirror={mirror} numbers lit unit={0.8} />
      </svg>
    </li>
  );
}

/**
 * "Play from shapes": the song as large diagrams on rosewood plaques with chord names hidden by default, so the learner
 * can reproduce it on the guitar without reading the names. While names are hidden, the captions, the diagrams'
 * accessible names and their per-string lists say only "Shape N of M".
 */
function ShapesDisclosure({
  song,
  label,
  hideNames,
  onHideNames,
  onToggle,
}: {
  song: Sequence;
  label: string;
  hideNames: boolean;
  onHideNames: (hide: boolean) => void;
  onToggle: (open: boolean) => void;
}): ReactElement | null {
  const { state } = useApp();
  const voicings = song.entries.map((e) => getVoicing(e.voicingId)).filter((v): v is Voicing => v !== undefined);
  if (voicings.length === 0) return null;
  const { handedness, showPitchNames, showStringLabels } = state.settings;
  const total = voicings.length;
  return (
    <details className="group rounded-2xl border border-brass/35 bg-night/55 px-3" onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ivory [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="text-amber group-open:rotate-90 lively:transition-transform">
          ›
        </span>
        Play from shapes
      </summary>
      <div className="flex flex-col gap-3 pb-3">
        <label className={OVERLAY_CHOICE_ROW}>
          <input type="checkbox" checked={hideNames} onChange={(e) => onHideNames(e.currentTarget.checked)} className={OVERLAY_CHOICE_INPUT} />
          Hide chord names
        </label>
        <ol aria-label={label} className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {voicings.map((v, i) => (
            <li key={`${v.id}-${i}`}>
              <WoodPlaque caption={hideNames ? `Shape ${i + 1}` : v.displayName} className="mx-auto w-full max-w-[15rem]">
                <FretboardDiagram
                  voicing={v}
                  handedness={handedness}
                  showPitchNames={showPitchNames}
                  showStringLabels={showStringLabels}
                  title={hideNames ? `Shape ${i + 1} of ${total}` : `${v.displayName} chord diagram, shape ${i + 1} of ${total}`}
                  listLabel={hideNames ? `Shape ${i + 1} of ${total}, string by string, low E first` : undefined}
                />
              </WoodPlaque>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
