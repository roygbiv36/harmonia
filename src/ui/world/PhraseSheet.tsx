import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useCurrentVoicing, useDraftEntries } from '../../app';
import { Button, ProgressionStrip, Sheet, TempoControl } from '../components';

/**
 * Minimal phrase view (R2): the explicitly kept chords with reorder / remove / inspect, tempo, play / pause / resume /
 * stop, save with a name, a new phrase, and the saved phrases. Reuses the tested app actions and ProgressionStrip.
 * R3 replaces this with the brass phrase instrument scene.
 */
export function PhraseSheet({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement | null {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const current = useCurrentVoicing();
  const paused = state.audio.paused;
  const progressionPlaying = state.playing.kind === 'progression' || paused;
  const editing =
    state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  const others = state.savedSequences.filter((s) => s.id !== state.editingSequenceId);

  return (
    <Sheet open={open} title="Your phrase" onClose={onClose}>
      {editing ? <p className="text-sm text-ink-muted">Editing “{editing.name}”</p> : null}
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
        <Button onClick={() => actions.addToDraft()}>
          <span aria-hidden="true">+</span>
          Add {current.displayName}
        </Button>
        {state.editingSequenceId !== null ? (
          <Button variant="quiet" onClick={actions.newDraft}>
            New sequence
          </Button>
        ) : null}
      </div>
      <TempoControl value={state.draft.tempo} onChange={(bpm) => void actions.setTempo(bpm)} />
      <SaveControl disabled={entries.length === 0} initialName={editing?.name ?? state.draft.name} />
      {others.length > 0 ? (
        <section aria-labelledby="phrase-saved" className="flex flex-col gap-2 border-t border-line pt-3">
          <h3 id="phrase-saved" className="font-display text-lg font-semibold text-ink">
            Saved phrases
          </h3>
          <ul className="flex flex-col gap-1">
            {others.map((seq) => (
              <li key={seq.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-ink">{seq.name}</span>
                <Button variant="quiet" aria-label={`Open ${seq.name}`} onClick={() => void actions.loadSequence(seq.id)}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Sheet>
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
      e.stopPropagation();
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
      className="flex flex-col gap-2 rounded-card border border-line bg-sunken p-3"
    >
      <label htmlFor={inputId} className="text-sm font-semibold text-ink">
        Name for this sequence
      </label>
      <input
        id={inputId}
        type="text"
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
