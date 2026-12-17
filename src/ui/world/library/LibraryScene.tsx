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
/** A small dark panel for inline forms and confirmations under a shelf. */
const PANEL = 'rounded-2xl border border-brass/35 bg-night/90';
const BAND =
  'rounded-[2rem] bg-[linear-gradient(90deg,rgb(11_20_36/0.15),rgb(11_20_36/0.82)_14%,rgb(11_20_36/0.82)_86%,rgb(11_20_36/0.15))]';
/**
 * A stone niche in the map-room wall: a shallow arch with a fine brass rim, dark inside, so a saved path reads as an
 * object kept on a shelf (not a card). The fill is opaque enough for AA text on top of the chart.
 */
const NICHE =
  'relative border border-brass/30 [border-radius:50%_50%_1.25rem_1.25rem/2.5rem_2.5rem_1.25rem_1.25rem] ' +
  'bg-[linear-gradient(180deg,rgb(16_29_51/0.9),rgb(9_17_31/0.94)_55%,rgb(7_13_24/0.96))] ' +
  'shadow-[inset_0_14px_28px_rgb(4_8_16/0.55),0_10px_30px_rgb(4_8_16/0.5)]';

/**
 * The Library (R3, R4): the observatory's map room, an illustrated atlas of saved musical paths. Each saved phrase
 * rests in its own niche on a wooden shelf: its miniature constellation on a brass stand and its chords as small
 * engraved tablets with their real shapes (so it can be played back by hand without reading names). Below the shelf:
 * Play, Open in phrase / Explore, rename (inline) and delete (inline confirmation), and "Play from shapes". Export /
 * import a JSON copy. Learned shapes hang on a brass rail: comfortable (self-report) lit, tried unlit, and notes heard
 * by the experimental microphone apart. Phones keep the shelves (at the edges) and the map table's edge.
 */
export function LibraryScene(): ReactElement {
  const { state } = useApp();
  const count = state.savedSequences.length;
  return (
    <div className="relative isolate h-full overflow-hidden text-ivory" data-testid="library-scene">
      <LibraryBackdrop />
      <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain" tabIndex={-1}>
        <SceneTopBar title="Library" />
        <main className="relative mx-auto flex w-full max-w-3xl flex-col gap-7 px-3 pt-1 pb-4 max-[359px]:px-2 md:gap-9 md:px-6">
          <div className="flex flex-col items-center gap-1 pt-1 text-center">
            <Ornament />
            <h1 className={cx(DISPLAY_TITLE, 'text-[1.9rem] leading-tight [text-shadow:0_2px_12px_rgb(7_13_24)] md:text-[2.2rem]')}>
              <span className="sr-only">Library: </span>An atlas of your paths
            </h1>
            <p className="max-w-md text-sm text-ivory [text-shadow:0_1px_6px_rgb(7_13_24),0_0_2px_rgb(7_13_24)]">
              {count === 0
                ? 'Every phrase you keep is drawn here as a small constellation.'
                : `${plural(count, 'path')} kept. Each one is drawn as its own constellation.`}
            </p>
          </div>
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
          className="pointer-events-none -mt-10 h-28 w-full shrink-0 object-cover object-bottom select-none md:-mt-16 md:h-44"
        />
      </div>
      <PaperGrain />
    </div>
  );
}

/** A small engraved brass flourish over the title (decorative). */
function Ornament(): ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 18" className="h-[18px] w-40 text-brass">
      <path d="M4 9H62M98 9H156" stroke="currentColor" strokeWidth={0.8} opacity={0.7} />
      <path d="M62 9q9-7 18 0q9 7 18 0" fill="none" stroke="currentColor" strokeWidth={0.9} />
      <path d="M80 2.5q1.3 5.2 6.5 6.5q-5.2 1.3-6.5 6.5q-1.3-5.2-6.5-6.5q5.2-1.3 6.5-6.5Z" className="fill-amber" />
      <circle cx={4} cy={9} r={1.6} fill="currentColor" />
      <circle cx={156} cy={9} r={1.6} fill="currentColor" />
    </svg>
  );
}

/**
 * Night sky, the celestial chart, the map room's shelves and the map table's edge. On phones the shelves stand at the
 * edges as narrow slivers (fading inward) so the plates sit between them; wider screens show them whole.
 */
function LibraryBackdrop(): ReactElement {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#070f1c_0%,#0e1d35_50%,#13243f_80%,#0b1424_100%)]" />
      <img src={`${ART_BASE}sky.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-[50%_25%] opacity-70" />
      <img src={`${ART_BASE}library-chart.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover [mask-image:linear-gradient(180deg,transparent_0,black_9rem)]" />
      <img
        src={`${ART_BASE}library-shelf-left.svg`}
        alt=""
        draggable={false}
        className="absolute top-0 left-0 h-full w-[26%] object-cover object-right opacity-90 [mask-image:linear-gradient(90deg,black_55%,transparent)] md:w-auto md:max-w-[24%] md:opacity-100 md:[mask-image:none]"
      />
      <img
        src={`${ART_BASE}library-shelf-right.svg`}
        alt=""
        draggable={false}
        className="absolute top-0 right-0 h-full w-[26%] object-cover object-left opacity-90 [mask-image:linear-gradient(270deg,black_55%,transparent)] md:w-auto md:max-w-[24%] md:opacity-100 md:[mask-image:none]"
      />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,transparent_45%,rgb(7_13_24/0.55)_100%)]" />
    </div>
  );
}

/** The wooden shelf a saved path rests on: a plank with a brass lip and two small brass brackets (decorative). */
function ShelfPlank({ className }: { className?: string }): ReactElement {
  return (
    <span aria-hidden="true" className={cx('relative block h-3.5 self-stretch', className)}>
      <span className="absolute inset-0 rounded-[3px] bg-[linear-gradient(180deg,#7a4e30,#4a2e1c_40%,#2a190d)] shadow-[0_7px_12px_rgb(4_8_16/0.75)]" />
      <span className="absolute inset-x-0 top-0 h-px bg-brass/80" />
      <span className="absolute inset-x-1 bottom-[3px] h-px bg-[#1c110a]/80" />
      {['left-5', 'right-5'].map((side) => (
        <svg key={side} viewBox="0 0 16 14" className={cx('absolute top-full h-3.5 w-4', side)}>
          <path d="M1 0H15V2Q8 3 4 13H1Z" className="fill-[#8a6a3a]" />
          <path d="M1 0H15" className="stroke-brass" strokeWidth={1} />
        </svg>
      ))}
    </span>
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
        <div className={cx(NICHE, 'flex flex-col items-center gap-3 px-4 pt-6 pb-4 text-center')} data-testid="library-empty">
          <img src={`${ART_BASE}library-empty.svg`} alt="" aria-hidden="true" draggable={false} className="h-auto w-56 max-w-[78%] max-[380px]:w-40" />
          <p className={cx(DISPLAY_TITLE, 'text-2xl italic')}>Your atlas is waiting for its first path.</p>
          <p className="max-w-sm text-sm text-ivory">
            Keep a few chords in Explore and save them as a phrase. They will appear here as a small constellation you can
            play again.
          </p>
          {draftCount > 0 && !draftSaved ? (
            <button
              type="button"
              className={cx(BRASS_BUTTON, 'h-auto max-w-full flex-col gap-0 rounded-[1.6rem] px-5 py-1.5 whitespace-normal')}
              onClick={() => void actions.saveDraft()}
            >
              <span className="flex items-center gap-1.5">
                <Glyph name="bloom" className="size-5" />
                Keep this phrase
              </span>{' '}
              <span className="text-sm font-medium break-words">{defaultPhraseName(state.draft.entries)}</span>
            </button>
          ) : (
            <button type="button" className={BRASS_BUTTON} onClick={() => actions.navigate('explore')}>
              <Glyph name="play" className="size-5" />
              Go to Explore
            </button>
          )}
          <ShelfPlank className="-mx-4 mt-2 mb-2" />
        </div>
      ) : (
        <ol className="relative flex flex-col gap-8">
          {state.savedSequences.map((s) => (
            <PathPlate key={s.id} sequence={s} onDeleted={() => headingRef.current?.focus()} />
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

/**
 * One chord of a saved path as a small engraved tablet standing on the shelf: its symbol at the top and its real shape
 * (with finger numbers) below. The shape is described in words for screen readers.
 */
function ShapeChip({ voicing, mirror, lit, label }: { voicing: Voicing; mirror: boolean; lit: boolean; label: string | null }): ReactElement {
  const frets = engravedFrets(voicing);
  const w = 34;
  const h = 9 * frets;
  return (
    <li
      className={cx(
        'flex min-w-[3.1rem] flex-col items-center gap-0.5 rounded-t-[0.9rem] rounded-b-[3px] border border-b-0 px-1 pt-1 shadow-[inset_0_1px_0_rgb(243_213_149/0.25),0_-2px_8px_rgb(4_8_16/0.4)] max-[359px]:min-w-[2.8rem] sm:min-w-[3.6rem]',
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
    <details className="group rounded-2xl border border-brass/30 bg-night/85 px-3" onToggle={(e) => onToggle(e.currentTarget.open)}>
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

function PathPlate({ sequence, onDeleted }: { sequence: Sequence; onDeleted: () => void }): ReactElement {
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
    <li className={cx(NICHE, 'flex flex-col px-3 pt-3 pb-3 sm:px-5')} data-testid="path-plate" data-playing={playingHere ? 'true' : undefined}>
      {/* One piece of map-room furniture: the constellation set in the arch (beside the name on wider screens), the
          chord tablets resting on the shelf, and the controls in the cabinet under it. */}
      <div className="flex flex-col items-center sm:flex-row sm:items-end sm:justify-center sm:gap-6 md:gap-8">
        <div className="flex shrink-0 flex-col items-center">
          <MiniConstellation sequence={sequence} playingIndex={playingIndex} className="size-[5.75rem] max-[359px]:size-20 sm:size-32" />
          <span aria-hidden="true" className="-mt-1 hidden h-3 w-11 bg-[linear-gradient(180deg,#e6c27e,#8a6a3a)] [clip-path:polygon(32%_0,68%_0,100%_100%,0_100%)] sm:block" />
        </div>
        <div className="flex min-w-0 flex-col items-center sm:items-start">
          <div className="flex flex-col items-center gap-0.5 px-2 pt-1 text-center sm:items-start sm:px-0 sm:pt-0 sm:text-left">
            <h3 id={headingId} className="font-display text-[1.65rem] leading-tight font-semibold break-words text-ivory md:text-[1.9rem]">
              {displayName}
            </h3>
            <Meta sequence={sequence} updated={updated} />
          </div>
          <ul aria-label={`Chords of ${displayName}`} className="mt-3 flex flex-wrap items-end justify-center gap-x-1.5 gap-y-2 sm:justify-start sm:gap-x-2.5">
            {voicings.map(({ key, v }, i) =>
              v ? (
                <ShapeChip key={key} voicing={v} mirror={mirror} lit={playingIndex === i} label={namesHidden ? `Shape ${i + 1}` : null} />
              ) : (
                <li key={key} className="self-center pb-2 text-sm text-ivory-dim">
                  Unknown shape
                </li>
              ),
            )}
          </ul>
        </div>
      </div>
      <ShelfPlank className="-mx-3 sm:-mx-5" />

      <div className="flex min-w-0 flex-col gap-2.5 pt-5">
        {mode.kind === 'rename' ? (
          <form onSubmit={onRename} className={cx(PANEL, 'flex flex-col gap-2 p-3')}>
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
          <div role="group" aria-label={`Delete ${sequence.name}?`} className={cx(PANEL, 'flex flex-col gap-2 border-amber/50 p-3')}>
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
          <div role="group" aria-label="Replace your current phrase?" className={cx(PANEL, 'flex flex-col gap-2 border-amber/50 p-3')}>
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
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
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
            <button ref={refs.phrase} type="button" className={cx(RIM, 'bg-night/70 pl-2.5')} aria-describedby={headingId} onClick={() => request('phrase')}>
              <Glyph name="phrase" className="size-5 text-amber" />
              Open in phrase
            </button>
            <button ref={refs.explore} type="button" className={cx(QUIET_BUTTON, 'px-3')} aria-describedby={headingId} onClick={() => request('explore')}>
              Open in Explore
            </button>
            <span className="flex items-center">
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
              <span aria-hidden="true" className="text-brass/60">
                ·
              </span>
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
              <span className="text-xs text-ivory-dim">Practiced {plural(s.attempts, 'time')}</span>
              {s.heardMatches ? (
                <span className="flex items-center gap-1 text-xs text-ivory" data-testid="shape-heard">
                  <Glyph name="listen" className="size-3.5 text-amber" />
                  Heard {plural(s.heardMatches, 'time')}
                </span>
              ) : null}
              <button
                type="button"
                className={cx(QUIET_BUTTON, 'min-h-11 px-2 text-sm text-amber-bright')}
                aria-label={`Practice ${v.displayName}`}
                aria-haspopup="dialog"
                onClick={() => actions.openPractice({ voicingId: v.id })}
              >
                Practice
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
  const tried = known.filter((s) => !s.comfortable && (s.attempts > 0 || (s.heardMatches ?? 0) > 0)).sort(byCatalogOrder);
  const anyHeard = known.some((s) => (s.heardMatches ?? 0) > 0);
  const notes = state.progress.notes.filter((n) => n.detectedMatches > 0).sort((a, b) => a.midi - b.midi);
  const empty = comfortable.length === 0 && tried.length === 0 && notes.length === 0;

  return (
    <section aria-labelledby="library-learned" className={cx(BAND, 'flex flex-col gap-4 px-4 py-4')}>
      <div className="flex flex-col gap-0.5">
        <h2 id="library-learned" className={cx(DISPLAY_TITLE, 'text-2xl')}>
          Learned shapes
        </h2>
        <p className="text-sm text-ivory-dim">The shapes your hands have practiced, hung where you can find them again.</p>
        {anyHeard ? (
          <p className="text-sm text-ivory-dim" data-testid="library-heard-note">
            “Heard” counts strums listening matched in practice, kept apart from your own reports. Listening is in beta:
            tested on synthetic audio; real-guitar accuracy not yet measured.
          </p>
        ) : null}
      </div>
      {empty ? (
        <p className="flex items-center gap-2 text-sm text-ivory">
          <Glyph name="practice" className="size-5 shrink-0 text-amber" />
          Shapes appear here after you practice them. Open Practice from any chord in Explore.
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
          <p className="text-sm text-ivory-dim">Shapes you have practiced. Come back to them whenever you like.</p>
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

