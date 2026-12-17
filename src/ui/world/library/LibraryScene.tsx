import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, midiNoteName, useApp } from '../../../app';
import type { ImportResult } from '../../../app';
import { VOICINGS, getVoicing } from '../../../catalog';
import type { Sequence, Voicing } from '../../../domain';
import type { ShapeProgress } from '../../../persistence/types';
import { FretboardDiagram, cx, displayNoteName } from '../../components';
import { SceneTopBar } from '../../shell/SceneTopBar';
import { ART_BASE, BRASS_BUTTON, DISPLAY_TITLE, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { OVERLAY_CHOICE_INPUT, OVERLAY_CHOICE_ROW, OVERLAY_FIELD } from '../overlays/classes';
import { WoodPlaque } from '../overlays/PracticeOverlay';
import { ChordMedallion, MedallionDefs, ShapeEngraving, engravedFrets } from '../phrase/ChordGlyph';
import { PaperGrain } from '../SceneBackdrop';
import {
  downloadJson,
  draftAtRisk,
  exportFileName,
  formatUpdated,
  importSizeMessage,
  miniConstellation,
  plural,
  readFileText,
  sameEntries,
  shapeDescription,
} from './model';

const RIM = cx(QUIET_BUTTON, 'border border-brass/45');
/** A label band on the chart: dark in the middle, fading at both ends, so text reads without a boxed card. */
const BAND =
  'rounded-[2rem] bg-[linear-gradient(90deg,rgb(11_20_36/0.15),rgb(11_20_36/0.82)_14%,rgb(11_20_36/0.82)_86%,rgb(11_20_36/0.15))]';

/**
 * The Library (R3): the observatory's map room, an illustrated atlas of saved musical paths. Each saved phrase is a
 * brass plate with its miniature constellation, its name, its chords as real shapes with their symbols (so it can be
 * played back by hand without reading names), tempo and a play affordance; it opens in the phrase scene or in
 * Explore, renames inline and deletes with an inline confirmation. Export / import a JSON copy. Learned shapes hang
 * on a brass rail: comfortable (self-report) lit, tried unlit, and notes heard by the experimental microphone apart.
 */
export function LibraryScene(): ReactElement {
  const { state } = useApp();
  const count = state.savedSequences.length;
  return (
    <div className="relative isolate h-full overflow-hidden text-ivory" data-testid="library-scene">
      <LibraryBackdrop />
      <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain">
        <SceneTopBar title="Library" />
        <main className="relative mx-auto flex w-full max-w-3xl flex-col gap-8 px-3 pt-2 pb-[max(env(safe-area-inset-bottom),2rem)] md:px-6">
          <header className="flex flex-col items-center gap-1 pt-2 text-center">
            <h1 className={cx(DISPLAY_TITLE, 'text-[2rem] leading-tight [text-shadow:0_2px_12px_rgb(7_13_24)]')}>
              <span className="sr-only">Library: </span>An atlas of your paths
            </h1>
            <p className="max-w-md text-sm text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]">
              {count === 0
                ? 'Every phrase you keep is drawn here as a small constellation.'
                : `${plural(count, 'path')} kept. Each one is drawn as its own constellation.`}
            </p>
          </header>
          <SavedPaths />
          <LearnedShapes />
          <Transfer />
        </main>
        {/* The map table's edge closes the page (in the scroll flow, so it never covers the content). */}
        <img
          src={`${ART_BASE}library-table.svg`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none -mt-16 hidden h-44 w-full shrink-0 object-cover object-bottom select-none md:block"
        />
      </div>
      <PaperGrain />
    </div>
  );
}

/** Night sky, the celestial chart, the map room's shelves (wider screens) and the map table's edge. */
function LibraryBackdrop(): ReactElement {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#070f1c_0%,#0e1d35_50%,#13243f_80%,#0b1424_100%)]" />
      <img src={`${ART_BASE}sky.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-[50%_25%] opacity-70" />
      <img src={`${ART_BASE}library-chart.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover [mask-image:linear-gradient(180deg,transparent_0,black_9rem)]" />
      <img src={`${ART_BASE}library-shelf-left.svg`} alt="" draggable={false} className="absolute top-0 left-0 hidden h-full w-auto max-w-[24%] object-cover object-right md:block" />
      <img src={`${ART_BASE}library-shelf-right.svg`} alt="" draggable={false} className="absolute top-0 right-0 hidden h-full w-auto max-w-[24%] object-cover object-left md:block" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,transparent_45%,rgb(7_13_24/0.55)_100%)]" />
    </div>
  );
}

// ----------------------------------------------------------------------------- saved paths

function SavedPaths(): ReactElement {
  const { state, actions } = useApp();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const draftCount = state.draft.entries.length;
  const draftSaved =
    state.editingSequenceId !== null &&
    state.savedSequences.some((s) => s.id === state.editingSequenceId && sameEntries(s.entries, state.draft.entries));
  return (
    <section aria-labelledby="library-paths" className="flex flex-col gap-3">
      <h2 id="library-paths" ref={headingRef} tabIndex={-1} className="sr-only focus:outline-none">
        Your phrases
      </h2>
      {state.savedSequences.length === 0 ? (
        <div className="flex flex-col items-center gap-3 text-center" data-testid="library-empty">
          <img src={`${ART_BASE}library-empty.svg`} alt="" aria-hidden="true" draggable={false} className="h-auto w-64 max-w-[80%]" />
          <p className={cx(DISPLAY_TITLE, 'text-2xl italic [text-shadow:0_2px_10px_rgb(7_13_24)]')}>Your atlas is waiting for its first path.</p>
          <p className="max-w-sm text-sm text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)]">
            Keep a few chords in Explore and save them as a phrase. They will appear here as a small constellation you can
            play again.
          </p>
          {draftCount > 0 && !draftSaved ? (
            <button type="button" className={BRASS_BUTTON} onClick={() => void actions.saveDraft()}>
              <Glyph name="bloom" className="size-5" />
              Keep your current phrase ({defaultPhraseName(state.draft.entries)})
            </button>
          ) : (
            <button type="button" className={BRASS_BUTTON} onClick={() => actions.navigate('explore')}>
              <Glyph name="play" className="size-5" />
              Go to Explore
            </button>
          )}
        </div>
      ) : (
        <ol className="relative flex flex-col gap-5">
          {state.savedSequences.map((s, i) => (
            <PathPlate
              key={s.id}
              sequence={s}
              last={i === state.savedSequences.length - 1}
              onDeleted={() => headingRef.current?.focus()}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

/** The miniature constellation of a phrase on its brass plate (decorative: the chord list carries the words). */
export function MiniConstellation({ sequence, playingIndex, className }: { sequence: Sequence; playingIndex: number | null; className?: string }): ReactElement {
  const ids = sequence.entries.map((e) => e.voicingId);
  const pts = miniConstellation(ids);
  const box = 240;
  const inner = 150; // the stars live in the enamel (r 98 of the 240 plate)
  const off = (box - inner) / 2;
  const at = (p: { x: number; y: number }) => ({ x: off + p.x * inner, y: off + p.y * inner });
  const placed = pts.map(at);
  return (
    <div className={cx('relative shrink-0', className ?? 'size-28')} aria-hidden="true" data-testid="mini-constellation">
      <img src={`${ART_BASE}library-plate.svg`} alt="" draggable={false} className="absolute inset-0 size-full" />
      <svg viewBox={`0 0 ${box} ${box}`} className="absolute inset-0 size-full">
        {placed.length > 1 ? (
          <path
            d={`M${placed.map((p) => `${p.x} ${p.y}`).join('L')}`}
            fill="none"
            className={playingIndex !== null ? 'stroke-amber/80' : 'stroke-ivory-dim/70'}
            strokeWidth={2}
            strokeDasharray="2 6"
            strokeLinecap="round"
          />
        ) : null}
        {placed.map((p, i) => {
          const lit = playingIndex === i;
          return (
            <g key={sequence.entries[i]!.key} data-star={i} data-lit={lit ? 'true' : 'false'}>
              <circle cx={p.x} cy={p.y} r={lit ? 16 : 11} className={lit ? 'fill-amber/30' : 'fill-amber/10'} />
              <path
                d={`M${p.x} ${p.y - 9}Q${p.x + 1.2} ${p.y - 1.2} ${p.x + 9} ${p.y}Q${p.x + 1.2} ${p.y + 1.2} ${p.x} ${p.y + 9}Q${p.x - 1.2} ${p.y + 1.2} ${p.x - 9} ${p.y}Q${p.x - 1.2} ${p.y - 1.2} ${p.x} ${p.y - 9}Z`}
                className={lit ? 'fill-amber-bright' : i === 0 ? 'fill-ivory' : 'fill-ivory/85'}
              />
              {i === 0 ? <circle cx={p.x} cy={p.y} r={14} fill="none" className="stroke-brass" strokeWidth={1.2} /> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** One chord of a saved path: its real shape (with finger numbers) and its symbol; the shape is described in words. */
function ShapeChip({ voicing, mirror, lit, label }: { voicing: Voicing; mirror: boolean; lit: boolean; label: string | null }): ReactElement {
  const frets = engravedFrets(voicing);
  const w = 34;
  const h = 9 * frets;
  return (
    <li className="flex flex-col items-center gap-0.5" data-lit={lit ? 'true' : 'false'}>
      <svg aria-hidden="true" viewBox={`-6 -12 ${w + 12} ${h + 16}`} className="h-[3.6rem] w-auto">
        <rect x={-6} y={-12} width={w + 12} height={h + 16} rx={6} className={lit ? 'fill-amber/20 stroke-amber' : 'fill-night/60 stroke-brass/35'} strokeWidth={1} />
        <ShapeEngraving voicing={voicing} x={0} y={0} width={w} height={h} mirror={mirror} numbers lit unit={0.8} />
      </svg>
      <span className={cx('font-display text-base leading-none font-semibold', lit ? 'text-amber-bright' : 'text-ivory')}>{label ?? voicing.displayName}</span>
      {label === null ? <span className="sr-only">: {shapeDescription(voicing)}</span> : null}
    </li>
  );
}

/**
 * "Play from shapes": the phrase as large diagrams on rosewood plaques with chord names hidden by default, so the
 * learner can reproduce it on the guitar without reading the names (PRODUCT.md success criterion). While names are
 * hidden, the captions, the diagrams' accessible names and their per-string lists say only "Shape N of M".
 */
function ShapesDisclosure({
  sequence,
  label,
  hideNames,
  onHideNames,
  onToggle,
}: {
  sequence: Sequence;
  label: string;
  hideNames: boolean;
  onHideNames: (hide: boolean) => void;
  onToggle: (open: boolean) => void;
}): ReactElement | null {
  const { state } = useApp();
  const voicings = sequence.entries.map((e) => getVoicing(e.voicingId)).filter((v): v is Voicing => v !== undefined);
  if (voicings.length === 0) return null;
  const { handedness, showPitchNames, showStringLabels } = state.settings;
  const total = voicings.length;
  return (
    <details className="group rounded-2xl border border-brass/25 px-3" onToggle={(e) => onToggle(e.currentTarget.open)}>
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
        <ol aria-label={label} className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3">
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

type ItemMode = { kind: 'view' } | { kind: 'rename' } | { kind: 'delete' } | { kind: 'replace'; then: 'phrase' | 'explore' | 'play' };
type FocusTarget = 'rename' | 'delete' | 'phrase' | 'explore' | 'play';

function PathPlate({ sequence, last, onDeleted }: { sequence: Sequence; last: boolean; onDeleted: () => void }): ReactElement {
  const { state, actions } = useApp();
  const [mode, setMode] = useState<ItemMode>({ kind: 'view' });
  const [name, setName] = useState(sequence.name);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [hideNames, setHideNames] = useState(true);
  // While playing from shapes with names hidden, the small chips hide their symbols too.
  const namesHidden = shapesOpen && hideNames;
  const headingId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmCancel = useRef<HTMLButtonElement>(null);
  const refs = {
    rename: useRef<HTMLButtonElement>(null),
    delete: useRef<HTMLButtonElement>(null),
    phrase: useRef<HTMLButtonElement>(null),
    explore: useRef<HTMLButtonElement>(null),
    play: useRef<HTMLButtonElement>(null),
  };
  // Which button gets focus back when an inline form or confirmation closes (the buttons remount).
  const returnFocus = useRef<FocusTarget | null>(null);
  const displayName = sequence.name || defaultPhraseName(sequence.entries);
  const progression = state.playing.kind === 'progression' || state.audio.paused;
  const isThis = state.editingSequenceId === sequence.id && sameEntries(sequence.entries, state.draft.entries);
  const playingHere = progression && isThis;
  const playingIndex = playingHere ? state.playing.entryIndex : null;
  const mirror = state.settings.handedness === 'left';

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

  const go = async (then: 'phrase' | 'explore' | 'play'): Promise<void> => {
    setMode({ kind: 'view' });
    if (then === 'play') {
      await actions.loadSequence(sequence.id, { route: null });
      await actions.playDraft();
      refs.play.current?.focus();
    } else {
      await actions.loadSequence(sequence.id, { route: then });
    }
  };

  const request = (then: 'phrase' | 'explore' | 'play'): void => {
    if (draftAtRisk(state, sequence.id)) setMode({ kind: 'replace', then });
    else void go(then);
  };

  const onRename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const next = name.trim();
    if (next.length === 0) return;
    void actions.renameSequence(sequence.id, next);
    back('rename');
  };

  const onRenameKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setName(sequence.name);
      back('rename');
    }
  };

  const updated = formatUpdated(sequence.updatedAt);
  const voicings = sequence.entries.map((e) => ({ key: e.key, v: getVoicing(e.voicingId) }));

  return (
    <li className="relative" data-testid="path-plate" data-playing={playingHere ? 'true' : undefined}>
      {!last ? (
        <span
          aria-hidden="true"
          className="absolute top-full left-[3.75rem] h-5 border-l-2 border-dotted border-brass/50 sm:top-[8.25rem] sm:bottom-[-1.25rem] sm:left-[4.25rem] sm:h-auto md:top-[10.25rem] md:left-[5.25rem]"
        />
      ) : null}
      <div className={cx(BAND, 'grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2.5 p-3 pr-4 md:gap-x-5')}>
        <MiniConstellation sequence={sequence} playingIndex={playingIndex} className="size-24 sm:row-span-3 sm:size-28 md:size-36" />
        <div className="flex min-w-0 flex-col gap-0.5 self-center sm:self-start sm:pt-1">
          <h3 id={headingId} className="font-display text-2xl leading-tight font-semibold break-words text-ivory md:text-[1.7rem]">
            {displayName}
          </h3>
          <Meta sequence={sequence} updated={updated} />
        </div>
        <div className="col-span-2 flex min-w-0 flex-col gap-2.5 sm:col-span-1 sm:col-start-2">
          <ul aria-label={`Chords of ${displayName}`} className="flex flex-wrap gap-x-2 gap-y-2">
            {voicings.map(({ key, v }, i) =>
              v ? (
                <ShapeChip key={key} voicing={v} mirror={mirror} lit={playingIndex === i} label={namesHidden ? `Shape ${i + 1}` : null} />
              ) : (
                <li key={key} className="self-center text-sm text-ivory-dim">
                  Unknown shape
                </li>
              ),
            )}
          </ul>

          {mode.kind === 'rename' ? (
            <form onSubmit={onRename} className="flex flex-col gap-2">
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
                    setName(sequence.name);
                    back('rename');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : mode.kind === 'delete' ? (
            <div role="group" aria-label={`Delete ${sequence.name}?`} className="flex flex-col gap-2 rounded-2xl border border-amber/40 bg-amber/10 p-3">
              <p className="text-sm text-ivory">Delete “{sequence.name}”? This cannot be undone.</p>
              <div className="flex flex-wrap gap-2">
                <button ref={confirmCancel} type="button" className={RIM} onClick={() => back('delete')}>
                  Keep it
                </button>
                <button type="button" className={BRASS_BUTTON} onClick={() => void actions.deleteSequence(sequence.id).then(onDeleted)}>
                  Delete
                </button>
              </div>
            </div>
          ) : mode.kind === 'replace' ? (
            <div role="group" aria-label="Replace your current phrase?" className="flex flex-col gap-2 rounded-2xl border border-amber/40 bg-amber/10 p-3">
              <p className="text-sm text-ivory">
                Your current phrase has chords that are not saved. Opening “{sequence.name}” replaces it.
              </p>
              <div className="flex flex-wrap gap-2">
                <button ref={confirmCancel} type="button" className={RIM} onClick={() => back(mode.then)}>
                  Cancel
                </button>
                <button type="button" className={BRASS_BUTTON} onClick={() => void go(mode.then)}>
                  {mode.then === 'play' ? 'Replace and play' : 'Replace and open'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {playingHere ? (
                <button ref={refs.play} type="button" className={cx(BRASS_BUTTON, 'pl-3')} aria-label={`Stop ${displayName}`} onClick={actions.stop}>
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
              <button ref={refs.phrase} type="button" className={cx(RIM, 'pl-2.5')} aria-describedby={headingId} onClick={() => request('phrase')}>
                <Glyph name="phrase" className="size-5 text-amber" />
                Open in phrase
              </button>
              <button ref={refs.explore} type="button" className={cx(QUIET_BUTTON, 'px-3')} aria-describedby={headingId} onClick={() => request('explore')}>
                Open in Explore
              </button>
              <span className="flex items-center gap-0.5">
                <button
                  ref={refs.rename}
                  type="button"
                  className={cx(QUIET_BUTTON, 'px-2.5 text-sm text-ivory-dim')}
                  aria-label={`Rename ${sequence.name}`}
                  onClick={() => {
                    setName(sequence.name);
                    setMode({ kind: 'rename' });
                  }}
                >
                  Rename
                </button>
                <button
                  ref={refs.delete}
                  type="button"
                  className={cx(QUIET_BUTTON, 'px-2.5 text-sm text-ivory-dim')}
                  aria-label={`Delete ${sequence.name}`}
                  onClick={() => setMode({ kind: 'delete' })}
                >
                  Delete
                </button>
              </span>
            </div>
          )}
          <ShapesDisclosure
            sequence={sequence}
            label={`${displayName}, shape by shape`}
            hideNames={hideNames}
            onHideNames={setHideNames}
            onToggle={setShapesOpen}
          />
        </div>
      </div>
    </li>
  );
}

function Meta({ sequence, updated }: { sequence: Sequence; updated: string }): ReactElement {
  return (
    <p className="text-sm text-ivory-dim">
      {plural(sequence.entries.length, 'chord')} · {sequence.tempo} BPM
      {updated ? (
        <>
          {' '}
          · <time dateTime={sequence.updatedAt}>{updated}</time>
        </>
      ) : null}
    </p>
  );
}

// ----------------------------------------------------------------------------- learned shapes

const CATALOG_ORDER = new Map(VOICINGS.map((v, i) => [v.id, i]));

function byCatalogOrder(a: ShapeProgress, b: ShapeProgress): number {
  return (CATALOG_ORDER.get(a.voicingId) ?? 0) - (CATALOG_ORDER.get(b.voicingId) ?? 0);
}

/** Shapes hanging from a brass rail: lit lantern-medallions (comfortable) or unlit ones (tried). */
function ShapeRail({ shapes, label, lit }: { shapes: ShapeProgress[]; label: string; lit: boolean }): ReactElement {
  const { state, actions } = useApp();
  const mirror = state.settings.handedness === 'left';
  return (
    <div className="relative pt-3">
      <span aria-hidden="true" className="absolute inset-x-1 top-0 h-[3px] rounded-full bg-[linear-gradient(180deg,#f3d595,#8a6a3a)] shadow-[0_2px_4px_rgb(4_8_16/0.6)]" />
      <ul aria-label={label} className="flex flex-wrap gap-x-3 gap-y-3 px-1">
        {shapes.map((s) => {
          const v = getVoicing(s.voicingId);
          if (!v) return null;
          return (
            <li key={s.voicingId} className="flex w-[5.75rem] flex-col items-center gap-1 text-center" data-lit={lit ? 'true' : 'false'}>
              <svg aria-hidden="true" viewBox="0 0 92 104" className="h-[6.5rem] w-[5.75rem]">
                <MedallionDefs />
                <path d="M46 -4V16" className="stroke-brass" strokeWidth={1.4} />
                <circle cx={46} cy={18} r={3} fill="none" className="stroke-brass" strokeWidth={1.4} />
                {lit ? <circle cx={46} cy={60} r={44} className="fill-amber/15" /> : null}
                <ChordMedallion voicing={v} x={46} y={60} r={36} state={lit ? 'playing' : 'idle'} mirror={mirror} />
                {!lit ? <circle cx={46} cy={60} r={37} className="fill-night/35" /> : null}
              </svg>
              <span className="text-xs text-ivory-dim">Practised {plural(s.attempts, 'time')}</span>
              <button
                type="button"
                className={cx(QUIET_BUTTON, 'min-h-11 px-2 text-sm text-amber-bright')}
                aria-label={`Practise ${v.displayName}`}
                aria-haspopup="dialog"
                onClick={() => actions.openPractice({ voicingId: v.id })}
              >
                Practise
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LearnedShapes(): ReactElement {
  const { state } = useApp();
  const known = state.progress.shapes.filter((s) => getVoicing(s.voicingId) !== undefined);
  const comfortable = known.filter((s) => s.comfortable).sort(byCatalogOrder);
  const tried = known.filter((s) => !s.comfortable && s.attempts > 0).sort(byCatalogOrder);
  const notes = state.progress.notes.filter((n) => n.detectedMatches > 0).sort((a, b) => a.midi - b.midi);
  const empty = comfortable.length === 0 && tried.length === 0 && notes.length === 0;

  return (
    <section aria-labelledby="library-learned" className={cx(BAND, 'flex flex-col gap-4 px-4 py-4')}>
      <div className="flex flex-col gap-0.5">
        <h2 id="library-learned" className={cx(DISPLAY_TITLE, 'text-2xl')}>
          Learned shapes
        </h2>
        <p className="text-sm text-ivory-dim">The shapes your hands have practised, hung where you can find them again.</p>
      </div>
      {empty ? (
        <p className="flex items-center gap-2 text-sm text-ivory">
          <Glyph name="practice" className="size-5 shrink-0 text-amber" />
          Shapes appear here after you practise them. Open Practice from any chord in Explore.
        </p>
      ) : null}
      {comfortable.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-xl font-semibold text-amber-bright">Comfortable</h3>
          <p className="text-sm text-ivory-dim">Shapes you said felt comfortable (your own report).</p>
          <ShapeRail shapes={comfortable} label="Comfortable shapes" lit />
        </div>
      ) : null}
      {tried.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-xl font-semibold text-ivory">Tried</h3>
          <p className="text-sm text-ivory-dim">Shapes you have practised. Come back to them whenever you like.</p>
          <ShapeRail shapes={tried} label="Shapes tried" lit={false} />
        </div>
      ) : null}
      {notes.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-brass/20 pt-3">
          <h3 className="font-display text-xl font-semibold text-ivory">Notes heard by the microphone</h3>
          <p className="text-sm text-ivory-dim">
            Single notes the experimental microphone detected on this device. Kept apart from your own reports; accuracy not
            yet measured.
          </p>
          <ul aria-label="Notes detected by the microphone" className="flex flex-wrap gap-3">
            {notes.map((n) => (
              <li key={n.midi} className="flex flex-col items-center gap-1 text-center">
                <svg aria-hidden="true" viewBox="0 0 48 56" className="h-14 w-12">
                  <path d="M24 2L44 14V42L24 54L4 42V14Z" className="fill-teal/40 stroke-[#9fd3c9]" strokeWidth={1.4} />
                  <path d="M24 2V54M4 14L44 42M44 14L4 42" className="stroke-[#9fd3c9]/40" strokeWidth={0.8} />
                </svg>
                <span className="font-display text-lg leading-none font-semibold text-ivory">{displayNoteName(midiNoteName(n.midi))}</span>
                <span className="text-xs text-ivory-dim">Detected {plural(n.detectedMatches, 'time')}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------------------------- export / import

function Transfer(): ReactElement {
  const { state, actions } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ text: string; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const count = state.savedSequences.length;

  const onExport = (): void => {
    try {
      downloadJson(actions.exportSequences(), exportFileName());
      setStatus({ text: `Saved ${plural(count, 'phrase')} to a file.`, errors: [] });
    } catch {
      setStatus({ text: 'The file could not be created in this browser.', errors: [] });
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const tooLarge = importSizeMessage(file.size);
    if (tooLarge) {
      input.value = '';
      setStatus({ text: tooLarge, errors: [] });
      return;
    }
    setBusy(true);
    let result: ImportResult;
    try {
      result = await actions.importSequences(await readFileText(file));
    } catch {
      result = { imported: 0, errors: ['The file could not be read.'] };
    } finally {
      input.value = '';
      setBusy(false);
    }
    setStatus({
      text: result.imported > 0 ? `Imported ${plural(result.imported, 'phrase')}.` : 'Nothing was imported.',
      errors: result.errors,
    });
  };

  return (
    <section aria-labelledby="library-transfer" className={cx(BAND, 'flex flex-col gap-2 px-4 py-4')}>
      <h2 id="library-transfer" className={cx(DISPLAY_TITLE, 'text-xl')}>
        Keep a copy
      </h2>
      <p className="text-sm text-ivory-dim">
        Save your phrases to a file, or bring phrases back from one. Files stay on your device; nothing is uploaded.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cx(RIM, 'pl-2.5')} onClick={onExport} disabled={count === 0}>
          <Glyph name="legend" className="size-5 text-amber" />
          Save phrases to a file
        </button>
        <button type="button" className={cx(RIM, 'pl-2.5')} onClick={() => fileInput.current?.click()} disabled={busy || state.status === 'loading'}>
          <Glyph name="add" className="size-5 text-amber" />
          Import phrases
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          aria-label="Choose a phrases file to import"
          className="hidden"
          onChange={(e) => void onFile(e)}
        />
      </div>
      <div role="status" className="flex flex-col gap-1 text-sm text-ivory">
        {status ? (
          <>
            <p>{status.text}</p>
            {status.errors.length > 0 ? (
              <ul aria-label="Import notes" className="list-disc pl-5 text-ivory-dim">
                {status.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

