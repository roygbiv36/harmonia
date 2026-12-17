import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useCurrentVoicing, useDraftEntries } from '../../../app';
import type { DraftEntryView } from '../../../app';
import { MAX_BEATS, MIN_BEATS } from '../../../domain/sequence';
import { TempoControl, cx } from '../../components';
import { SceneTopBar } from '../../shell/SceneTopBar';
import { isPlaybackActive } from '../../shell/playback';
import { ART_BASE, BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { draftAtRisk } from '../library/model';
import { OVERLAY_FIELD } from '../overlays/classes';
import { PaperGrain } from '../SceneBackdrop';
import { Orrery } from './Orrery';
import { PhraseListenPanel, usePhraseListening } from './PhraseListen';

const RIM = cx(QUIET_BUTTON, 'border border-brass/45');

/**
 * The phrase scene (R3): a brass astronomical instrument holding the kept chords on its orbit. Edit the phrase
 * (select a chord, move it earlier or later, change its beats, hear it, remove it), set the tempo (40–160), play it
 * with the path turning in musical time, save it with a name (inline), start a new phrase or open a saved one.
 * Nothing is saved by navigating; voicing identity is kept (each entry is the exact shape that was added).
 */
export function PhraseScene(): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const current = useCurrentVoicing();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const progressionActive = state.playing.kind === 'progression' || state.audio.paused;
  const paused = state.audio.paused;
  const sounding = isPlaybackActive(state);
  const editing =
    state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  const title = editing ? editing.name : entries.length > 0 ? 'A new phrase' : 'Phrase';
  const selected = entries.find((e) => e.key === selectedKey) ?? null;
  const selectedIndex = selected ? entries.indexOf(selected) : -1;
  const unsupported = state.audio.status === 'unsupported';
  // Playing the phrase on the guitar (ADR 0016): play-along and record-by-playing.
  const listen = usePhraseListening(entries);
  const following = listen.mode === 'play-along' && listen.playAlong && !listen.playAlong.done ? listen.playAlong.index : null;

  // A removed entry clears the selection.
  useEffect(() => {
    if (selectedKey !== null && !entries.some((e) => e.key === selectedKey)) setSelectedKey(null);
  }, [entries, selectedKey]);

  const focusEntry = (key: string | null): void => {
    requestAnimationFrame(() => {
      const el = key ? document.querySelector<HTMLButtonElement>(`button[data-entry="${key}"]`) : null;
      (el ?? document.querySelector<HTMLElement>('[data-phrase-add]'))?.focus();
    });
  };

  return (
    <div className="relative isolate h-full overflow-hidden text-ivory" data-testid="phrase-scene">
      <PhraseBackdrop />
      <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain">
        <SceneTopBar title={title} stop={false} />
        {/* Short landscape screens (phones held sideways) set the instrument and its controls side by side, so Play, the
            tempo, Save and the selected chord's editor all fit without scrolling. */}
        <main className="relative mx-auto flex w-full max-w-[90rem] min-h-[34rem] flex-1 flex-col pb-[max(env(safe-area-inset-bottom),0.5rem)] short:min-h-0 short:flex-row short:items-stretch short:gap-3 short:pr-[max(0.75rem,env(safe-area-inset-right))] short:pl-[env(safe-area-inset-left)] lg:flex-row lg:items-stretch lg:gap-8 lg:px-8">
          <h1 className="sr-only">Phrase{editing ? `: ${editing.name}` : ''}</h1>
          <section aria-label="Phrase instrument" className="relative flex min-h-[17rem] flex-1 flex-col px-2 short:min-h-0 short:px-0 lg:min-h-0">
            <Orrery
              entries={entries}
              selectedKey={selectedKey}
              playingIndex={progressionActive ? state.playing.entryIndex : null}
              beat={progressionActive ? state.playing.beat : null}
              active={progressionActive}
              paused={paused}
              tempo={state.draft.tempo}
              reducedMotion={state.reducedMotion}
              mirror={state.settings.handedness === 'left'}
              bloom={state.bloom}
              follow={following}
              onSelect={(key) => setSelectedKey((k) => (k === key ? null : key))}
            />
            {entries.length === 0 ? <EmptyOrbit currentName={current.displayName} onAdd={() => actions.addToDraft()} onExplore={() => actions.navigate('explore')} /> : null}
          </section>

          <div className="relative z-10 flex shrink-0 flex-col gap-2.5 px-3 short:w-[min(34rem,62%)] short:justify-center-safe short:gap-2 short:overflow-y-auto short:px-0 short:py-1 lg:w-[25rem] lg:justify-center lg:px-0 lg:py-6">
            {selected ? (
              <EntryEditor
                entry={selected}
                index={selectedIndex}
                count={entries.length}
                canHear={!unsupported}
                onMove={(to) => {
                  actions.moveInDraft(selected.key, to);
                  focusEntry(selected.key);
                }}
                onBeats={(b) => actions.setEntryBeats(selected.key, b)}
                onHear={() => void actions.playVoicing(selected.voicing.id)}
                onRemove={() => {
                  const next = entries[selectedIndex + 1] ?? entries[selectedIndex - 1] ?? null;
                  actions.removeFromDraft(selected.key);
                  setSelectedKey(null);
                  focusEntry(next?.key ?? null);
                }}
                onClose={() => {
                  setSelectedKey(null);
                  focusEntry(selected.key);
                }}
              />
            ) : null}

            <div role="group" aria-label="Phrase playback" className={cx(GLASS_PANEL, 'flex flex-col gap-2 p-2.5 short:gap-1 short:p-2')}>
              <div className="flex flex-wrap items-center gap-2">
                {sounding ? (
                  <button type="button" className={cx(BRASS_BUTTON, 'min-w-28')} onClick={actions.stop} data-testid="phrase-stop">
                    <Glyph name="stop" className="size-5" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className={cx(BRASS_BUTTON, 'min-w-28')}
                    disabled={entries.length === 0 || unsupported}
                    onClick={() => {
                      listen.stop(); // the app's playback and playing along are one at a time
                      void actions.playDraft();
                    }}
                  >
                    <Glyph name="play" className="size-5" />
                    Play phrase
                  </button>
                )}
                {progressionActive ? (
                  paused ? (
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
                <p className="ml-auto text-right text-xs text-ivory-dim">
                  {entries.length === 0
                    ? 'No chords yet'
                    : `${entries.length} chord${entries.length === 1 ? '' : 's'} · ${entries.reduce((n, e) => n + e.beats, 0)} beats`}
                </p>
              </div>
              <TempoControl value={state.draft.tempo} onChange={(bpm) => void actions.setTempo(bpm)} />
            </div>

            <PhraseListenPanel entries={entries} listen={listen} />

            <div className={cx(GLASS_PANEL, 'flex flex-wrap items-center gap-2 p-2.5 short:p-2')}>
              <button type="button" data-phrase-add className={cx(RIM, 'pl-2.5')} onClick={() => actions.addToDraft()}>
                <Glyph name="add" className="size-5 text-amber" />
                Add {current.displayName}
              </button>
              <NewPhraseControl />
              <SaveControl disabled={entries.length === 0} initialName={editing?.name ?? state.draft.name} editing={editing !== undefined} />
              <SavedPhrases />
            </div>
          </div>
        </main>
      </div>
      <PaperGrain />
    </div>
  );
}

/** Night sky, distant observatory domes, a soft halo behind the instrument and the terrace balustrade. */
function PhraseBackdrop(): ReactElement {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#070f1c_0%,#10203a_45%,#1b2e4b_72%,#0b1424_100%)]" />
      <img src={`${ART_BASE}sky.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-[50%_20%] opacity-90 lively:animate-drift" />
      <img src={`${ART_BASE}far-domes.svg`} alt="" draggable={false} className="absolute inset-0 size-full object-cover object-[50%_35%] opacity-60" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_40%,rgb(230_184_107/0.16),transparent_70%)] lg:bg-[radial-gradient(ellipse_40%_55%_at_36%_48%,rgb(230_184_107/0.16),transparent_70%)]" />
      <img src={`${ART_BASE}phrase-terrace.svg`} alt="" draggable={false} className="absolute inset-x-0 bottom-0 h-[34%] w-full object-cover object-bottom" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,transparent_50%,rgb(7_13_24/0.6)_100%)]" />
    </div>
  );
}

function EmptyOrbit({ currentName, onAdd, onExplore }: { currentName: string; onAdd: () => void; onExplore: () => void }): ReactElement {
  return (
    <div className="absolute inset-x-0 bottom-2 z-10 flex justify-center px-3">
      <div className={cx(GLASS_PANEL, 'flex max-w-sm flex-col items-center gap-2 p-3 text-center')} data-testid="phrase-empty">
        <p className="font-display text-xl italic">The orbit is waiting for its first chord.</p>
        <p className="text-sm text-ivory-dim">Keep chords from Explore with Add, or start here with {currentName}.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className={BRASS_BUTTON} onClick={onAdd}>
            <Glyph name="add" className="size-5" />
            Add {currentName}
          </button>
          <button type="button" className={RIM} onClick={onExplore}>
            Go to Explore
          </button>
        </div>
      </div>
    </div>
  );
}

function EntryEditor({
  entry,
  index,
  count,
  canHear,
  onMove,
  onBeats,
  onHear,
  onRemove,
  onClose,
}: {
  entry: DraftEntryView;
  index: number;
  count: number;
  canHear: boolean;
  onMove: (toIndex: number) => void;
  onBeats: (beats: number) => void;
  onHear: () => void;
  onRemove: () => void;
  onClose: () => void;
}): ReactElement {
  const name = entry.voicing.displayName;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <div
      role="group"
      aria-label={`${name}, position ${index + 1} of ${count}`}
      onKeyDown={onKeyDown}
      className={cx(GLASS_PANEL, 'flex flex-col gap-1.5 border-amber/50 p-2.5 short:gap-1 short:p-2 lively:animate-scene-fade')}
      data-testid="entry-editor"
    >
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 pl-1">
          <span className="font-display text-xl font-semibold text-amber-bright">{name}</span>
          <span className="ml-2 text-sm text-ivory-dim">
            position {index + 1} of {count}
          </span>
        </p>
        <button type="button" className={GLYPH_BUTTON} aria-label="Hear this chord" title="Hear this chord" disabled={!canHear} onClick={onHear}>
          <Glyph name="sound-on" className="size-5" />
        </button>
        <button type="button" className={GLYPH_BUTTON} aria-label="Done editing" title="Done (Escape)" onClick={onClose}>
          <Glyph name="close" className="size-5" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* On short screens the buttons read Earlier / Later (named Move earlier / later) so the editor fits one row. */}
        <button type="button" className={cx(RIM, 'px-3')} aria-label="Move earlier" disabled={index === 0} onClick={() => onMove(index - 1)}>
          <span aria-hidden="true">‹</span> <span className="short:hidden">Move earlier</span>
          <span className="hidden short:inline">Earlier</span>
        </button>
        <button type="button" className={cx(RIM, 'px-3')} aria-label="Move later" disabled={index === count - 1} onClick={() => onMove(index + 1)}>
          <span className="short:hidden">Move later</span>
          <span className="hidden short:inline">Later</span> <span aria-hidden="true">›</span>
        </button>
        <div role="group" aria-label={`Beats for ${name}`} className="flex items-center gap-0.5 rounded-full border border-brass/45 pr-1">
          <button type="button" className={GLYPH_BUTTON} aria-label="Fewer beats" disabled={entry.beats <= MIN_BEATS} onClick={() => onBeats(entry.beats - 1)}>
            <span aria-hidden="true" className="text-xl leading-none">−</span>
          </button>
          <span className="min-w-[4.5rem] text-center text-sm text-ivory tabular-nums short:min-w-[3.75rem]" aria-live="off">
            {entry.beats} beat{entry.beats === 1 ? '' : 's'}
          </span>
          <button type="button" className={GLYPH_BUTTON} aria-label="More beats" disabled={entry.beats >= MAX_BEATS} onClick={() => onBeats(entry.beats + 1)}>
            <span aria-hidden="true" className="text-xl leading-none">+</span>
          </button>
        </div>
        <button type="button" className={cx(QUIET_BUTTON, 'ml-auto px-3 text-ivory-dim underline decoration-brass/50 underline-offset-4')} onClick={onRemove}>
          Remove {name}
        </button>
      </div>
    </div>
  );
}

/** "New phrase": asks first (inline) when the current phrase has unsaved chords. */
function NewPhraseControl(): ReactElement | null {
  const { state, actions } = useApp();
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);
  if (state.draft.entries.length === 0 && state.editingSequenceId === null) return null;
  const risky = draftAtRisk(state, null);
  if (confirming) {
    return (
      <div role="group" aria-label="Start a new phrase?" className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-amber/40 bg-amber/10 p-2">
        <p className="w-full text-sm text-ivory">This phrase has chords that are not saved. Start a new one anyway?</p>
        <button ref={cancelRef} type="button" className={RIM} onClick={() => setConfirming(false)}>
          Keep this one
        </button>
        <button
          type="button"
          className={BRASS_BUTTON}
          onClick={() => {
            setConfirming(false);
            actions.newDraft();
          }}
        >
          Start new
        </button>
      </div>
    );
  }
  return (
    <button type="button" className={cx(QUIET_BUTTON, 'px-3')} onClick={() => (risky ? setConfirming(true) : actions.newDraft())}>
      New phrase
    </button>
  );
}

/** "Save" expands into a small inline name form (never window.prompt). */
function SaveControl({ disabled, initialName, editing }: { disabled: boolean; initialName: string; editing: boolean }): ReactElement {
  const { state, actions } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const placeholder = defaultPhraseName(state.draft.entries);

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

  if (!open) {
    return (
      <div>
        <button
          ref={saveButtonRef}
          type="button"
          className={cx(BRASS_BUTTON, 'pl-3')}
          disabled={disabled}
          onClick={() => {
            setName(initialName);
            setOpen(true);
          }}
        >
          <Glyph name="bloom" className="size-5" />
          {editing ? 'Save changes' : 'Save phrase'}
        </button>
      </div>
    );
  }

  return (
    <form
      aria-label="Save phrase"
      onSubmit={(e) => void onSubmit(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      className="flex w-full flex-col gap-2 rounded-2xl border border-brass/35 bg-night/60 p-2.5"
    >
      <label htmlFor={inputId} className="text-sm font-semibold text-ivory">
        Name for this phrase
      </label>
      <input
        id={inputId}
        type="text"
        autoFocus
        value={name}
        maxLength={80}
        placeholder={placeholder}
        onChange={(e) => setName(e.target.value)}
        className={OVERLAY_FIELD}
      />
      <p className="text-xs text-ivory-dim">Leave it empty to use “{placeholder}”.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BRASS_BUTTON} disabled={busy}>
          Keep this phrase
        </button>
        <button type="button" className={QUIET_BUTTON} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The other saved phrases, to open here (with an inline replace confirmation when chords would be lost). */
function SavedPhrases(): ReactElement | null {
  const { state, actions } = useApp();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const others = state.savedSequences.filter((s) => s.id !== state.editingSequenceId);
  if (others.length === 0) return null;
  const open = (id: string): void => {
    setConfirmId(null);
    void actions.loadSequence(id, { route: null });
  };
  return (
    <details className="group w-full rounded-2xl border border-brass/25 px-2.5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ivory [&::-webkit-details-marker]:hidden">
        <Glyph name="phrase" className="size-5 text-amber" />
        Open a saved phrase ({others.length})
        <span aria-hidden="true" className="ml-auto text-amber group-open:rotate-90 lively:transition-transform">
          ›
        </span>
      </summary>
      <ul className="flex flex-col gap-1 pb-2">
        {others.map((seq) => (
          <li key={seq.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-display text-lg">{seq.name}</span>
              <button
                type="button"
                className={cx(QUIET_BUTTON, 'text-amber-bright')}
                aria-label={`Open ${seq.name}`}
                onClick={() => (draftAtRisk(state, seq.id) ? setConfirmId(seq.id) : open(seq.id))}
              >
                Open
              </button>
            </div>
            {confirmId === seq.id ? (
              <div role="group" aria-label="Replace your current phrase?" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber/40 bg-amber/10 p-2">
                <p className="w-full text-sm">Your current phrase has chords that are not saved. Opening “{seq.name}” replaces it.</p>
                <button type="button" className={RIM} onClick={() => setConfirmId(null)}>
                  Cancel
                </button>
                <button type="button" className={BRASS_BUTTON} onClick={() => open(seq.id)}>
                  Replace and open
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
