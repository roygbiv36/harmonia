import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import {
  defaultPhraseName,
  useApp,
  useCurrentVoicing,
  useDraftEntries,
  useNeighbors,
  useOrientation,
  usePreviousVoicing,
} from '../../app';
import type { NeighborsView } from '../../app';
import { identifyVoicing, STANDARD_TUNING } from '../../domain';
import type { Voicing } from '../../domain';
import {
  Button,
  cx,
  FretboardDiagram,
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

/** Filter patch offered by "Broaden filters" (UI_BRIEF: allow four fingers, allow stretch). */
export const BROADEN_FILTERS_PATCH = { allowStretch: true, maxFingers: 4 } as const;

const SECTION_HEADING = 'text-base font-bold text-ink';

/**
 * Explore: the core loop (hear → see → play → change → compare). Portrait order: chord name and
 * description, large diagram with string auditions, audition controls, neighbor tiles, then the
 * progression strip with tempo and save. Landscape puts a horizontal diagram beside the name and
 * controls. Nothing plays on mount.
 */
export function ExploreScreen(): ReactElement {
  const { state } = useApp();
  const orientation = useOrientation();
  const landscape = orientation === 'landscape';

  if (landscape) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4">
        <h1 className="sr-only">Explore</h1>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-6 gap-y-4">
          <div className="col-start-2 row-start-1">
            <ChordHeading />
          </div>
          <div className="col-start-1 row-span-2 row-start-1">
            <DiagramBlock orientation="landscape" />
          </div>
          <div className="col-start-2 row-start-2">
            <AuditionControls />
          </div>
        </div>
        <NeighborSection />
        <SequenceSection />
        {state.settings.experimentalMic ? <NotePracticeEntry /> : null}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4">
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
function ChordHeading(): ReactElement {
  const current = useCurrentVoicing();
  const alternates = alsoHeardAs(current);
  return (
    <section aria-labelledby="explore-current-chord" className="flex flex-col gap-1">
      <p className="text-sm font-medium text-ink-muted">Current chord</p>
      <h2 id="explore-current-chord" className="text-4xl font-bold leading-tight text-accent-strong">
        {current.displayName}
      </h2>
      {current.description ? <p className="text-base text-ink">{current.description}</p> : null}
      {alternates.length > 0 ? (
        <p className="text-sm text-ink-muted">Also heard as {alternates.join(', ')}</p>
      ) : null}
    </section>
  );
}

/** The large diagram (with change highlighting from the previous chord) and the string audition row. */
function DiagramBlock({ orientation }: { orientation: 'portrait' | 'landscape' }): ReactElement {
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  const { settings } = state;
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
    // Height-driven so the whole neck fits a phone held sideways; the string buttons form a column
    // whose rows line up with the strings (the "Mirrored for left hand" caption adds pb-6 below).
    return (
      <div className="flex items-stretch gap-1">
        <FretboardDiagram
          {...diagram}
          className="min-w-0"
          svgClassName="block h-[clamp(19rem,calc(100dvh-5.5rem),26rem)] w-auto max-w-full"
        />
        <StringAuditionRow {...strings} className={cx('shrink-0', settings.handedness === 'left' && 'pb-6')} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-2">
      <FretboardDiagram {...diagram} />
      <StringAuditionRow {...strings} />
    </div>
  );
}

/** Play / Stop / Practice / transition practice / Add to sequence / Back. */
function AuditionControls(): ReactElement {
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  const playing = state.playing.kind !== 'none' || state.audio.playing;
  const unsupported = state.audio.status === 'unsupported';
  const transitionFrom = previous && previous.id !== current.id ? previous : null;
  return (
    <div role="group" aria-label="Chord controls" className="flex flex-wrap gap-2">
      <Button variant="primary" disabled={unsupported} onClick={() => void actions.playCurrent()}>
        <span aria-hidden="true">▶</span>
        Play
      </Button>
      {playing ? (
        <Button onClick={actions.stop}>
          <span aria-hidden="true">■</span>
          Stop
        </Button>
      ) : null}
      <Button onClick={() => actions.openPractice({ voicingId: current.id })} aria-haspopup="dialog">
        Practice
      </Button>
      {transitionFrom ? (
        <Button
          onClick={() => actions.openPractice({ voicingId: current.id, fromVoicingId: transitionFrom.id })}
          aria-haspopup="dialog"
        >
          {/* Words, not an arrow: the visible text is the accessible name (read aloud and voice control). */}
          Practice {transitionFrom.displayName} to {current.displayName}
        </Button>
      ) : null}
      <Button onClick={() => actions.addToDraft()}>Add to sequence</Button>
      <Button variant="quiet" disabled={state.history.length === 0} onClick={actions.back}>
        <span aria-hidden="true">←</span>
        Back
      </Button>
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
    listRef.current?.querySelector<HTMLElement>('button[aria-pressed]')?.focus();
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
                selected={s.voicing.id === state.currentId}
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

/** Progression strip with Play all / Stop, tempo and Save (inline name form). */
function SequenceSection(): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const progressionPlaying = state.playing.kind === 'progression';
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
        onInspect={(key) => void actions.inspectEntry(key)}
        onRemove={actions.removeFromDraft}
        onMove={actions.moveInDraft}
      />
      <div role="group" aria-label="Sequence controls" className="flex flex-wrap items-center gap-2">
        {progressionPlaying ? (
          <Button variant="primary" onClick={actions.stop}>
            <span aria-hidden="true">■</span>
            Stop sequence
          </Button>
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
