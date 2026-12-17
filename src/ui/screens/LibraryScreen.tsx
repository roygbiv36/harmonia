import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, midiNoteName, useApp } from '../../app';
import type { ImportResult } from '../../app';
import { VOICINGS, getVoicing } from '../../catalog';
import type { Sequence, Voicing } from '../../domain';
import { IMPORT_MAX_BYTES } from '../../persistence';
import type { ShapeProgress } from '../../persistence/types';
import { Button, FretboardDiagram, cx, displayNoteName } from '../components';
import { BUTTON_ROW, CARD, FIELD, MUTED_TEXT, SECTION_HEADING } from '../journey/classes';
import { sameEntries } from '../journey/journeyModel';
import { ShapesFromDiagrams } from '../journey/ShapesFromDiagrams';

// ----------------------------------------------------------------------------- helpers

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Medium date in the learner's locale ("16 Dec 2026"); '' for an invalid timestamp. */
export function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

/** File name for an export, e.g. "harmonia-phrases-2026-12-16.json". */
export function exportFileName(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `harmonia-phrases-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Starts a download of `text` as a JSON file via a Blob and a temporary object URL. */
export function downloadJson(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    // Give the browser a moment to start the download before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Human-readable size for messages, in decimal units: "500 KB", "1 MB", "2.5 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 100_000) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** Calm message for a picked file that is too large to be a phrases file (null when the size is fine). */
export function importSizeMessage(size: number, max: number = IMPORT_MAX_BYTES): string | null {
  if (size <= max) return null;
  return `That file is larger than ${formatBytes(max)}, so it is probably not a Harmonia phrases file. Nothing was imported.`;
}

/** Reads a picked file as text (Blob.text where available, FileReader otherwise). */
export function readFileText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

/** True when loading another sequence would discard chords the learner has not saved. */
function useDraftAtRisk(): (targetId: string) => boolean {
  const { state } = useApp();
  return (targetId) => {
    const { draft, editingSequenceId, savedSequences } = state;
    if (draft.entries.length === 0) return false;
    const editing = editingSequenceId !== null ? savedSequences.find((s) => s.id === editingSequenceId) : undefined;
    if (editing && sameEntries(editing.entries, draft.entries)) return false;
    const target = savedSequences.find((s) => s.id === targetId);
    return !(target && sameEntries(target.entries, draft.entries));
  };
}

// ----------------------------------------------------------------------------- saved phrases

type FocusTarget = 'rename' | 'delete' | 'open' | 'play';

type ItemMode = { kind: 'view' } | { kind: 'rename' } | { kind: 'delete' } | { kind: 'replace'; then: 'open' | 'play' };

function ChordRow({ sequence }: { sequence: Sequence }): ReactElement {
  const { state } = useApp();
  return (
    <ul aria-label="Chords" className="flex flex-wrap gap-2">
      {sequence.entries.map((e) => {
        const v = getVoicing(e.voicingId);
        return (
          <li key={e.key} className="flex flex-col items-center gap-0.5 rounded-lg bg-sunken px-1.5 py-1">
            {v ? <FretboardDiagram voicing={v} size="mini" handedness={state.settings.handedness} className="w-9" /> : null}
            <span className="text-sm font-semibold text-ink">{v ? v.displayName : 'Unknown shape'}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Play from diagrams": the phrase as large diagrams with chord names hidden by default, so the learner
 * can reproduce it on the guitar without reading the names. Playing it uses the card's Play flow.
 */
function DiagramsDisclosure({ sequence, onPlay }: { sequence: Sequence; onPlay: () => void }): ReactElement | null {
  const voicings = sequence.entries.map((e) => getVoicing(e.voicingId)).filter((v): v is Voicing => v !== undefined);
  if (voicings.length === 0) return null;
  const name = sequence.name || defaultPhraseName(sequence.entries);
  return (
    <details className="group rounded-xl border border-line bg-canvas px-3">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block text-ink-muted motion-safe:transition-transform group-open:rotate-90">
          ▸
        </span>
        Play from diagrams
      </summary>
      <div className="pb-3">
        <ShapesFromDiagrams voicings={voicings} onPlay={onPlay} playLabel="Play in Explore" label={`${name}, shape by shape`} />
      </div>
    </details>
  );
}

function SequenceItem({ sequence, onDeleted }: { sequence: Sequence; onDeleted: () => void }): ReactElement {
  const { actions } = useApp();
  const atRisk = useDraftAtRisk();
  const [mode, setMode] = useState<ItemMode>({ kind: 'view' });
  const [name, setName] = useState(sequence.name);
  const headingId = useId();
  const inputId = useId();
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmCancel = useRef<HTMLButtonElement>(null);
  // Which button gets focus back when an inline form or confirmation closes (the buttons remount).
  const returnFocus = useRef<FocusTarget | null>(null);

  useEffect(() => {
    if (mode.kind === 'rename') {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (mode.kind === 'delete' || mode.kind === 'replace') {
      confirmCancel.current?.focus();
    } else if (returnFocus.current) {
      const target = { rename: renameButton, delete: deleteButton, open: openButton, play: playButton }[returnFocus.current];
      returnFocus.current = null;
      target.current?.focus();
    }
  }, [mode]);

  const back = (to: FocusTarget): void => {
    returnFocus.current = to;
    setMode({ kind: 'view' });
  };

  const go = async (then: 'open' | 'play'): Promise<void> => {
    await actions.loadSequence(sequence.id);
    if (then === 'play') await actions.playDraft();
  };

  const request = (then: 'open' | 'play'): void => {
    if (atRisk(sequence.id)) setMode({ kind: 'replace', then });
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

  return (
    <li className={cx(CARD, 'flex flex-col gap-3')}>
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="text-lg font-bold text-ink">
          {sequence.name || defaultPhraseName(sequence.entries)}
        </h3>
        <p className={MUTED_TEXT}>
          {plural(sequence.entries.length, 'chord')} · {sequence.tempo} BPM
          {updated ? (
            <>
              {' '}
              · Updated <time dateTime={sequence.updatedAt}>{updated}</time>
            </>
          ) : null}
        </p>
      </div>
      <ChordRow sequence={sequence} />
      <DiagramsDisclosure sequence={sequence} onPlay={() => request('play')} />

      {mode.kind === 'rename' ? (
        <form onSubmit={onRename} className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-semibold text-ink">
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
            className={FIELD}
          />
          <div className={BUTTON_ROW}>
            <Button type="submit" variant="primary" disabled={name.trim().length === 0}>
              Save name
            </Button>
            <Button
              onClick={() => {
                setName(sequence.name);
                back('rename');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : mode.kind === 'delete' ? (
        <div role="group" aria-label={`Delete ${sequence.name}?`} className="flex flex-col gap-2 rounded-xl bg-accent-soft p-3">
          <p className="text-sm text-ink">Delete “{sequence.name}”? This cannot be undone.</p>
          <div className={BUTTON_ROW}>
            <Button ref={confirmCancel} onClick={() => back('delete')}>
              Keep it
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void actions.deleteSequence(sequence.id).then(onDeleted);
              }}
            >
              Delete
            </Button>
          </div>
        </div>
      ) : mode.kind === 'replace' ? (
        <div role="group" aria-label="Replace your current sequence?" className="flex flex-col gap-2 rounded-xl bg-accent-soft p-3">
          <p className="text-sm text-ink">
            Your current sequence in Explore has changes that are not saved. Opening “{sequence.name}” replaces it.
          </p>
          <div className={BUTTON_ROW}>
            <Button ref={confirmCancel} onClick={() => back(mode.then)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void go(mode.then)}>
              {mode.then === 'play' ? 'Replace and play' : 'Replace and open'}
            </Button>
          </div>
        </div>
      ) : (
        <div className={BUTTON_ROW}>
          <Button ref={openButton} variant="primary" aria-describedby={headingId} onClick={() => request('open')}>
            Open in Explore
          </Button>
          <Button ref={playButton} aria-label={`Play ${sequence.name} in Explore`} onClick={() => request('play')}>
            <span aria-hidden="true">▶</span> Play
          </Button>
          <Button
            ref={renameButton}
            variant="quiet"
            aria-label={`Rename ${sequence.name}`}
            onClick={() => {
              setName(sequence.name);
              setMode({ kind: 'rename' });
            }}
          >
            Rename
          </Button>
          <Button ref={deleteButton} variant="quiet" aria-label={`Delete ${sequence.name}`} onClick={() => setMode({ kind: 'delete' })}>
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}

function SavedPhrases(): ReactElement {
  const { state, actions } = useApp();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const draftCount = state.draft.entries.length;
  const draftSaved =
    state.editingSequenceId !== null &&
    state.savedSequences.some((s) => s.id === state.editingSequenceId && sameEntries(s.entries, state.draft.entries));

  return (
    <section aria-labelledby="library-phrases" className="flex flex-col gap-3">
      <h2 id="library-phrases" ref={headingRef} tabIndex={-1} className={cx(SECTION_HEADING, 'focus:outline-none')}>
        Your phrases
      </h2>
      {state.status === 'loading' ? (
        <p className={MUTED_TEXT}>Loading your library…</p>
      ) : state.savedSequences.length === 0 ? (
        <div className={cx(CARD, 'flex flex-col items-start gap-3')}>
          <p className="text-base text-ink">
            No saved phrases yet. Put a few chords in your sequence in Explore and save them, and they will wait for you
            here.
          </p>
          {draftCount > 0 && !draftSaved ? (
            <Button variant="primary" onClick={() => void actions.saveDraft()}>
              Save your current sequence ({defaultPhraseName(state.draft.entries)})
            </Button>
          ) : (
            <Button variant="primary" onClick={() => actions.navigate('explore')}>
              Go to Explore
            </Button>
          )}
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {state.savedSequences.map((s) => (
            <SequenceItem key={s.id} sequence={s} onDeleted={() => headingRef.current?.focus()} />
          ))}
        </ul>
      )}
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
    <section aria-labelledby="library-transfer" className="flex flex-col gap-3">
      <h2 id="library-transfer" className={SECTION_HEADING}>
        Keep a copy
      </h2>
      <p className={MUTED_TEXT}>
        Save your phrases to a file, or bring phrases back from one. Files stay on your device; nothing is uploaded.
      </p>
      <div className={BUTTON_ROW}>
        <Button onClick={onExport} disabled={count === 0}>
          Save phrases to a file
        </Button>
        <Button onClick={() => fileInput.current?.click()} disabled={busy || state.status === 'loading'}>
          Import phrases
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          aria-label="Choose a phrases file to import"
          className="hidden"
          onChange={(e) => void onFile(e)}
        />
      </div>
      <div role="status" className="flex flex-col gap-1 text-sm text-ink">
        {status ? (
          <>
            <p>{status.text}</p>
            {status.errors.length > 0 ? (
              <ul aria-label="Import notes" className="list-disc pl-5 text-ink-muted">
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

// ----------------------------------------------------------------------------- learned shapes

const CATALOG_ORDER = new Map(VOICINGS.map((v, i) => [v.id, i]));

function byCatalogOrder(a: ShapeProgress, b: ShapeProgress): number {
  return (CATALOG_ORDER.get(a.voicingId) ?? 0) - (CATALOG_ORDER.get(b.voicingId) ?? 0);
}

function ShapeList({ shapes, label }: { shapes: ShapeProgress[]; label: string }): ReactElement {
  const { state, actions } = useApp();
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {shapes.map((s) => {
        const v = getVoicing(s.voicingId);
        if (!v) return null;
        return (
          <li key={s.voicingId} className="flex items-center gap-3 rounded-xl bg-surface p-2">
            <FretboardDiagram voicing={v} size="mini" handedness={state.settings.handedness} className="w-10" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{v.displayName}</span>
              <span className={MUTED_TEXT}>Practised {plural(s.attempts, 'time')}</span>
            </span>
            <Button variant="quiet" aria-label={`Practise ${v.displayName}`} onClick={() => actions.openPractice({ voicingId: v.id })}>
              Practise
            </Button>
          </li>
        );
      })}
    </ul>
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
    <section aria-labelledby="library-learned" className="flex flex-col gap-3">
      <h2 id="library-learned" className={SECTION_HEADING}>
        Learned shapes
      </h2>
      {empty ? (
        <p className={MUTED_TEXT}>
          Shapes appear here after you practise them. Open Practice from any chord in Explore.
        </p>
      ) : null}
      {comfortable.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-base font-bold text-ink">Comfortable</h3>
          <p className={MUTED_TEXT}>Shapes you said felt comfortable (your own report).</p>
          <ShapeList shapes={comfortable} label="Comfortable shapes" />
        </div>
      ) : null}
      {tried.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-base font-bold text-ink">Tried</h3>
          <p className={MUTED_TEXT}>Shapes you have practised. Come back to them whenever you like.</p>
          <ShapeList shapes={tried} label="Shapes tried" />
        </div>
      ) : null}
      {notes.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-base font-bold text-ink">Notes heard by the microphone</h3>
          <p className={MUTED_TEXT}>
            Single notes the experimental microphone detected on this device. Kept apart from your own reports; accuracy
            not yet measured.
          </p>
          <ul aria-label="Notes detected by the microphone" className="flex flex-col gap-2">
            {notes.map((n) => (
              <li key={n.midi} className="flex items-center justify-between gap-3 rounded-xl bg-surface p-2">
                <span className="font-semibold text-ink">{displayNoteName(midiNoteName(n.midi))}</span>
                <span className={MUTED_TEXT}>Detected {plural(n.detectedMatches, 'time')}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------------------------- screen

/**
 * Library: saved phrases (open in Explore, play, rename inline, delete with an inline confirmation),
 * JSON export / import, and learned shapes — self-reported comfortable shapes, shapes tried, and
 * microphone-detected notes listed separately from self-reports.
 */
export function LibraryScreen(): ReactElement {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-1">
        {/* The header already shows "Library"; the h1 names the screen for assistive technology only. */}
        <h1 className="sr-only">Library</h1>
        <p className="text-base text-ink">Your saved phrases and the shapes you have practised.</p>
      </header>
      <SavedPhrases />
      <Transfer />
      <LearnedShapes />
    </div>
  );
}
