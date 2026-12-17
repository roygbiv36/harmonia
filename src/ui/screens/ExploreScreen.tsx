import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useCurrentVoicing, useDraftEntries, useNeighbors, usePreviousVoicing } from '../../app';
import type { NeighborsView } from '../../app';
import { getVoicing } from '../../catalog';
import { analyzeTransition, identifyVoicing, STANDARD_TUNING } from '../../domain';
import type { Voicing } from '../../domain';
import {
  Button,
  cx,
  FretboardDiagram,
  IconButton,
  NeighborTile,
  ProgressionStrip,
  StringAuditionRow,
  TempoControl,
} from '../components';

/**
 * Other symbols the sounding notes can be heard as, when identification is ambiguous
 * (e.g. Dsus2 → ['Asus4/D']). Empty for unambiguous, incomplete or unknown voicings.
 */
export function alsoHeardAs(voicing: Voicing): string[] {
  const id = identifyVoicing(voicing);
  if (id.status !== 'ambiguous') return [];
  const level = id.candidates[0]?.match;
  const symbols = id.candidates.filter((c) => c.match === level).map((c) => c.symbol);
  return [...new Set(symbols)].filter((s) => s !== voicing.displayName);
}

/**
 * True when one overlaid diagram is not enough to read a change (UX.md "Show both previous and next
 * diagrams if movement is ambiguous"): three or more fingers move, or a finger changes string.
 */
export function isAmbiguousMove(from: Voicing, to: Voicing): boolean {
  const t = analyzeTransition(from, to);
  return t.movementCount >= 3 || t.moved.some((m) => m.from.string !== m.to.string);
}

/** Visible caption shown with the side-by-side From / To diagrams. */
export const AMBIGUOUS_MOVE_TEXT = 'Several fingers move — compare the two shapes';

/** Filter patch offered by "Broaden filters" (UI_BRIEF: allow four fingers, allow stretch). */
export const BROADEN_FILTERS_PATCH = { allowStretch: true, maxFingers: 4 } as const;

/**
 * Side-by-side layout gate: a phone held sideways that is also wide enough for a diagram column and a
 * readable name/controls column. Narrower landscape viewports (e.g. 400×300 zoomed) use the stacked
 * layout so nothing collapses or scrolls sideways (WCAG 1.4.10).
 */
export const WIDE_LANDSCAPE_QUERY = '(orientation: landscape) and (min-width: 600px)';

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
      const mql = window.matchMedia(query);
      mql.addEventListener?.('change', onChange);
      return () => mql.removeEventListener?.('change', onChange);
    },
    [query],
  );
  const get = (): boolean =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, get, () => false);
}

const SECTION_HEADING = 'text-base font-bold text-ink';

/*
 * Landscape diagram height: the viewport minus the measured chrome (header 53px + bottom nav 45px),
 * Explore's top padding and a little breathing room, plus the safe areas. No large floor, so the whole
 * neck (fret-number lane included) stays above the nav at scrollY=0 on short phones. A second cap
 * from the width keeps the name/controls column ≥ ~17rem (diagram ≈ 1.13 × height wide, plus the
 * string column), so the chord controls stay on two rows. The string column uses the same height so
 * its rows line up with the strings.
 */
// Literal class strings (no interpolation): Tailwind only generates classes it can read in the source.
const LANDSCAPE_HEIGHT = {
  right:
    'h-[clamp(11rem,min(calc(100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),calc((100vw-25.5rem-env(safe-area-inset-left)-env(safe-area-inset-right))*0.88)),26rem)]',
  // The "Mirrored for left hand" caption sits above the SVG (one text-sm line + gap = 1.5rem).
  left: 'h-[clamp(11rem,min(calc(100dvh-8.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),calc((100vw-25.5rem-env(safe-area-inset-left)-env(safe-area-inset-right))*0.88)),26rem)]',
} as const;
const LANDSCAPE_FROM_HEIGHT =
  'h-[clamp(6rem,calc((100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))*0.45),12rem)]';

/**
 * Explore: the core loop (hear → see → play → change → compare). Portrait order: chord name and
 * description, large diagram with string auditions, audition controls, neighbor tiles, then the
 * progression strip with tempo and save. A wide landscape viewport puts a horizontal diagram beside
 * the name and controls. Nothing plays on mount.
 */
export function ExploreScreen(): ReactElement {
  const { state } = useApp();
  const landscape = useMediaQuery(WIDE_LANDSCAPE_QUERY);

  if (landscape) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-2 pb-4">
        <h1 className="sr-only">Explore</h1>
        <div className="grid grid-cols-[auto_minmax(12rem,1fr)] items-start gap-x-4 gap-y-3">
          <div className="col-start-2 row-start-1">
            <ChordHeading compact />
          </div>
          <div className="col-start-1 row-span-2 row-start-1">
            <DiagramBlock orientation="landscape" />
          </div>
          <div className="col-start-2 row-start-2 flex flex-col gap-3">
            <AuditionControls compact />
            <AmbiguousFrom orientation="landscape" />
          </div>
        </div>
        <NeighborSection />
        <SequenceSection />
        {state.settings.experimentalMic ? <NotePracticeEntry /> : null}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 pt-3 pb-4">
      <h1 className="sr-only">Explore</h1>
      <ChordHeading />
      <DiagramBlock orientation="portrait" />
      <AuditionControls />
      <NeighborSection />
      <SequenceSection />
      {state.settings.experimentalMic ? <NotePracticeEntry /> : null}
    </div>
  );
}

/** Current chord name (large), its optional plain-language description and ambiguous alternates. */
function ChordHeading({ compact = false }: { compact?: boolean }): ReactElement {
  const current = useCurrentVoicing();
  const alternates = alsoHeardAs(current);
  return (
    <section aria-labelledby="explore-current-chord" className="flex flex-col gap-0.5">
      {/* Read before the name; visually the large accent name speaks for itself (saves a line, so the
          first neighbor tiles stay on the first screen). */}
      <p className="sr-only">Current chord</p>
      <h2
        id="explore-current-chord"
        className={cx('font-bold leading-tight break-words text-accent-strong', compact ? 'text-3xl' : 'text-4xl')}
      >
        {current.displayName}
      </h2>
      {current.description ? <p className="text-base text-ink">{current.description}</p> : null}
      {alternates.length > 0 ? (
        <p className="text-sm text-ink-muted">Also heard as {alternates.join(', ')}</p>
      ) : null}
    </section>
  );
}

/** The previous voicing when the move to the current one is ambiguous (see isAmbiguousMove), else null. */
function useAmbiguousFrom(): Voicing | null {
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  if (!previous || previous.id === current.id) return null;
  return isAmbiguousMove(previous, current) ? previous : null;
}

/**
 * Compact "From" diagram plus a short caption, shown when the move is ambiguous so both shapes can be
 * compared. Portrait: above the large diagram. Landscape: under the controls (the diagram column
 * keeps its width, so the controls stay on two rows). No change cues on it; labels always on.
 */
function AmbiguousFrom({ orientation }: { orientation: 'portrait' | 'landscape' }): ReactElement | null {
  const { state } = useApp();
  const current = useCurrentVoicing();
  const from = useAmbiguousFrom();
  if (!from) return null;
  const { settings } = state;
  const landscape = orientation === 'landscape';
  return (
    <div className="flex items-center gap-3">
      <figure className={cx('flex flex-col items-center gap-1', landscape ? 'shrink-0' : 'w-[42%] shrink-0')}>
        <figcaption className="text-sm font-semibold text-ink-muted">From {from.displayName}</figcaption>
        <FretboardDiagram
          voicing={from}
          orientation={orientation}
          handedness={settings.handedness}
          showPitchNames={settings.showPitchNames}
          showStringLabels
          title={`From: ${from.displayName} chord diagram`}
          listLabel={`From ${from.displayName}, string by string, low E first`}
          className={landscape ? 'w-auto' : undefined}
          svgClassName={landscape ? cx('block w-auto max-w-none', LANDSCAPE_FROM_HEIGHT) : undefined}
        />
      </figure>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-ink">{AMBIGUOUS_MOVE_TEXT}</p>
        <p className="text-sm text-ink-muted">To {current.displayName}: changed fingers are teal with a diamond outline.</p>
      </div>
    </div>
  );
}

/**
 * The large diagram (with change highlighting from the previous chord) and the string audition row,
 * which always lines up with this large "To" diagram.
 */
function DiagramBlock({ orientation }: { orientation: 'portrait' | 'landscape' }): ReactElement {
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  const { settings } = state;
  const left = settings.handedness === 'left';
  const diagram = {
    voicing: current,
    previous: previous && previous.id !== current.id ? previous : null,
    orientation,
    handedness: settings.handedness,
    showPitchNames: settings.showPitchNames,
    showStringLabels: settings.showStringLabels,
  } as const;
  const strings = {
    voicing: current,
    orientation,
    handedness: settings.handedness,
    disabled: state.audio.status === 'unsupported',
    onPlayString: (i: number) => void actions.playString(i),
  } as const;

  if (orientation === 'landscape') {
    const height = LANDSCAPE_HEIGHT[left ? 'left' : 'right'];
    // Height-driven so the whole neck fits a phone held sideways; the string buttons form a column of
    // the same height whose rows line up with the strings.
    return (
      <div className="flex items-start gap-1">
        <FretboardDiagram {...diagram} className="min-w-0" svgClassName={cx('block w-auto max-w-full', height)} />
        <StringAuditionRow
          {...strings}
          // Rows follow the diagram height; buttons fill their row so none overlap.
          className={cx('shrink-0 [&>button]:h-[calc(100%-2px)] [&>button]:max-h-14 [&>button]:min-h-0', height, left && 'mt-6')}
        />
      </div>
    );
  }

  return (
    // Below 360px the block runs edge to edge so each string button stays ≥ 44px wide.
    <div className="mx-auto flex w-full max-w-sm flex-col gap-1 max-[359px]:-mx-4 max-[359px]:w-[calc(100%+2rem)] max-[359px]:max-w-none">
      <AmbiguousFrom orientation="portrait" />
      <FretboardDiagram {...diagram} />
      <StringAuditionRow {...strings} />
    </div>
  );
}

/**
 * Play / Practice / transition practice / Add to sequence / Back. Stop lives in the playback bar.
 * `compact` (landscape) tightens padding and gaps so the controls stay on two rows beside the diagram.
 */
function AuditionControls({ compact = false }: { compact?: boolean }): ReactElement {
  // `!` so the narrower padding wins over the Button primitive's px-4 (both are plain utilities).
  const pad = compact ? 'px-3!' : undefined;
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  const unsupported = state.audio.status === 'unsupported';
  const transitionFrom = previous && previous.id !== current.id ? previous : null;
  const backId = state.history[state.history.length - 1];
  const backTo = backId !== undefined ? getVoicing(backId) : undefined;
  return (
    <div role="group" aria-label="Chord controls" className={cx('flex flex-wrap', compact ? 'gap-1.5' : 'gap-2')}>
      <Button variant="primary" disabled={unsupported} onClick={() => void actions.playCurrent()} className={pad}>
        <span aria-hidden="true">▶</span>
        Play
      </Button>
      <Button onClick={() => actions.openPractice({ voicingId: current.id })} aria-haspopup="dialog" className={pad}>
        Practice
      </Button>
      {transitionFrom ? (
        <Button
          onClick={() => actions.openPractice({ voicingId: current.id, fromVoicingId: transitionFrom.id })}
          aria-haspopup="dialog"
          className={pad}
        >
          {/* Words, not an arrow: the visible text is the accessible name (read aloud and voice control). */}
          Practice {transitionFrom.displayName} to {current.displayName}
        </Button>
      ) : null}
      {/* Visible "Add" begins the accessible name (label in name, WCAG 2.5.3). */}
      <Button onClick={() => actions.addToDraft()} aria-label="Add to sequence" className={compact ? 'px-2.5!' : 'px-3!'}>
        <span aria-hidden="true">+</span>
        Add
      </Button>
      <IconButton
        aria-label={backTo ? `Back to ${backTo.displayName}` : 'Back'}
        disabled={state.history.length === 0}
        onClick={actions.back}
      >
        ←
      </IconButton>
    </div>
  );
}

/** Three to five neighbor tiles, or the "No reachable neighbor" state. */
function NeighborSection(): ReactElement {
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const neighbors = useNeighbors();
  const listRef = useRef<HTMLUListElement>(null);
  const refocusTiles = useRef(false);

  // Selecting a tile replaces the tile set; if the pressed tile is gone, keep keyboard focus in the list.
  useEffect(() => {
    if (!refocusTiles.current) return;
    refocusTiles.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    listRef.current?.querySelector<HTMLElement>('button[data-neighbor-select]')?.focus();
  }, [current.id]);

  return (
    <section aria-labelledby="explore-neighbors" className="flex flex-col gap-2">
      <h2 id="explore-neighbors" className={SECTION_HEADING}>
        Nearby chords
      </h2>
      {neighbors.suggestions.length === 0 ? (
        <NoNeighbor neighbors={neighbors} current={current} />
      ) : (
        <ul ref={listRef} className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 min-[700px]:grid-cols-3">
          {neighbors.suggestions.map((s) => (
            <li key={s.voicing.id} className="flex">
              <NeighborTile
                suggestion={s}
                handedness={state.settings.handedness}
                onSelect={() => {
                  refocusTiles.current = true;
                  void actions.selectVoicing(s.voicing.id);
                }}
                onCompare={state.audio.status === 'unsupported' ? undefined : () => void actions.compare(current.id, s.voicing.id)}
                className="w-full"
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Empty state: offer easier shapes and/or broadening the filters, listing what was excluded and why. */
function NoNeighbor({ neighbors, current }: { neighbors: NeighborsView; current: Voicing }): ReactElement {
  const { state, actions } = useApp();
  const { settings } = state;
  const canBroaden = !settings.allowStretch || settings.maxFingers < BROADEN_FILTERS_PATCH.maxFingers;
  const excluded = neighbors.excluded.slice(0, 6);
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3">
      <p className="text-base text-ink">No reachable neighbor for {current.displayName} with your current filters.</p>
      {neighbors.easier.length > 0 || canBroaden ? (
        <div className="flex flex-wrap gap-2">
          {neighbors.easier.slice(0, 2).map((v) => (
            <Button key={v.id} variant="primary" onClick={() => void actions.selectVoicing(v.id)}>
              Easier shape: {v.displayName}
            </Button>
          ))}
          {canBroaden ? (
            <Button onClick={() => void actions.updateSettings({ ...BROADEN_FILTERS_PATCH })}>Broaden filters</Button>
          ) : null}
        </div>
      ) : null}
      {canBroaden ? (
        <p className="text-sm text-ink-muted">Broaden filters allows four-finger shapes and wider stretches.</p>
      ) : null}
      {excluded.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-ink">Hidden by your filters</h3>
          <ul className="flex flex-col gap-1 text-sm text-ink">
            {excluded.map((e) => (
              <li key={e.voicing.id}>
                <span className="font-semibold">{e.voicing.displayName}</span>: {e.reasons.join('; ')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Progression strip with Play all / Stop / Pause / Resume, tempo and Save (inline name form). */
function SequenceSection(): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const paused = state.audio.paused;
  const progressionPlaying = state.playing.kind === 'progression' || paused;
  const editing =
    state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  return (
    <section aria-labelledby="explore-sequence" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="explore-sequence" className={SECTION_HEADING}>
          Your sequence
        </h2>
        {editing ? <p className="text-sm text-ink-muted">Editing “{editing.name}”</p> : null}
      </div>
      <ProgressionStrip
        entries={entries}
        selectedKey={state.selectedEntryKey}
        playingIndex={progressionPlaying ? state.playing.entryIndex : null}
        currentBeat={progressionPlaying ? state.playing.beat : null}
        reducedMotion={state.reducedMotion}
        handedness={state.settings.handedness}
        paused={paused}
        onInspect={(key) => void actions.inspectEntry(key)}
        onRemove={actions.removeFromDraft}
        onMove={actions.moveInDraft}
      />
      <div role="group" aria-label="Sequence controls" className="flex flex-wrap items-center gap-2">
        {progressionPlaying ? (
          <>
            <Button variant="primary" onClick={actions.stop}>
              <span aria-hidden="true">■</span>
              Stop sequence
            </Button>
            {paused ? (
              <Button onClick={() => void actions.resumePlayback()}>
                <span aria-hidden="true">▶</span>
                Resume
              </Button>
            ) : (
              <Button onClick={() => void actions.pausePlayback()}>
                <span aria-hidden="true">❙❙</span>
                Pause
              </Button>
            )}
          </>
        ) : (
          <Button
            variant="primary"
            disabled={entries.length === 0 || state.audio.status === 'unsupported'}
            onClick={() => void actions.playDraft()}
          >
            <span aria-hidden="true">▶</span>
            Play all
          </Button>
        )}
        {state.editingSequenceId !== null ? (
          <Button variant="quiet" onClick={actions.newDraft}>
            New sequence
          </Button>
        ) : null}
      </div>
      <TempoControl value={state.draft.tempo} onChange={(bpm) => void actions.setTempo(bpm)} />
      <SaveControl disabled={entries.length === 0} initialName={editing?.name ?? state.draft.name} />
    </section>
  );
}

/** "Save" button that expands into a small inline name form (never window.prompt). */
function SaveControl({ disabled, initialName }: { disabled: boolean; initialName: string }): ReactElement {
  const { state, actions } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const placeholder = defaultPhraseName(state.draft.entries);

  // Return focus to the Save button once the form has closed.
  useEffect(() => {
    if (open || !restoreFocus.current) return;
    restoreFocus.current = false;
    saveButtonRef.current?.focus();
  }, [open]);

  const close = (): void => {
    restoreFocus.current = true;
    setOpen(false);
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await actions.saveDraft(name.trim() || undefined);
    } finally {
      setBusy(false);
    }
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  if (!open) {
    return (
      <div>
        <Button
          ref={saveButtonRef}
          disabled={disabled}
          onClick={() => {
            setName(initialName);
            setOpen(true);
          }}
        >
          Save
        </Button>
      </div>
    );
  }

  return (
    <form
      aria-label="Save sequence"
      onSubmit={(e) => void onSubmit(e)}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3"
    >
      <label htmlFor={inputId} className="text-sm font-semibold text-ink">
        Name for this sequence
      </label>
      <input
        id={inputId}
        type="text"
        // Focus the field as soon as the learner asked to save.
        autoFocus
        value={name}
        maxLength={80}
        placeholder={placeholder}
        onChange={(e) => setName(e.target.value)}
        className="min-h-touch rounded-xl border border-line bg-canvas px-3 text-base text-ink placeholder:text-ink-muted"
      />
      <p className="text-xs text-ink-muted">Leave it empty to use “{placeholder}”.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          Save sequence
        </Button>
        <Button variant="quiet" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Entry to experimental single-note (open string) practice; shown only when settings.experimentalMic is on. */
function NotePracticeEntry(): ReactElement {
  const { actions } = useApp();
  return (
    <section aria-labelledby="explore-note-practice" className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
      <h2 id="explore-note-practice" className={SECTION_HEADING}>
        Single notes
      </h2>
      <p className="text-sm text-ink-muted">Practise open strings by ear, with optional microphone feedback.</p>
      <div>
        <Button onClick={() => actions.openPractice({ noteMidi: STANDARD_TUNING.openMidi[0] })} aria-haspopup="dialog">
          Note practice (experimental)
        </Button>
      </div>
    </section>
  );
}
