/**
 * The page being written (ported from the R3 phrase scene): a blank page near the end of the book where a song is
 * written by hand. Add the chord Lumen stands on, select a chord to move it earlier or later, change its beats, hear it
 * or remove it; set the tempo; play it (the tablets light from the engine's beats); play along or record by playing;
 * keep it with a name (inline). "Edit this page" on a saved song opens it here. Nothing is kept by turning pages, and
 * voicing identity is preserved (each chord is the exact shape that was added). The Loom weaves songs by walking.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useCurrentVoicing, useDraftEntries } from '../../../app';
import type { DraftEntryView } from '../../../app';
import { MAX_BEATS, MIN_BEATS } from '../../../domain/sequence';
import { TempoControl, cx } from '../../components';
import { isPlaybackActive } from '../../shell/playback';
import { BRASS_BUTTON, GLYPH_BUTTON, QUIET_BUTTON } from '../../world/classes';
import { Glyph } from '../../world/Glyph';
import { OVERLAY_FIELD } from '../../world/overlays/classes';
import { ShapeEngraving, engravedFrets } from './ChordGlyph';
import type { BookListening } from './listening';
import { draftAtRisk, entryLabel, movesBetween } from './model';
import { INSET, PAGE_TITLE, RIM, RUNNING_HEAD, Rule } from './parts';
import { PlayAlongPanel } from './PlayAlongPath';

export function DraftPage({ headingId, listen }: { headingId: string; listen: BookListening }): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const current = useCurrentVoicing();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const progressionActive = state.playing.kind === 'progression' || state.audio.paused;
  const paused = state.audio.paused;
  const sounding = isPlaybackActive(state);
  const editing = state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  const title = editing ? `Editing “${editing.name}”` : entries.length > 0 ? 'A new song' : 'A blank page';
  const selected = entries.find((e) => e.key === selectedKey) ?? null;
  const selectedIndex = selected ? entries.indexOf(selected) : -1;
  const unsupported = state.audio.status === 'unsupported';
  const following = listen.mode === 'play-along' && listen.songKey === 'draft' && listen.playAlong && !listen.playAlong.done ? listen.playAlong.index : null;
  const playingIndex = following ?? (progressionActive ? state.playing.entryIndex : null);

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
    <div className="flex flex-col gap-3.5" data-testid="draft-page">
      <p className={RUNNING_HEAD}>Write a song</p>
      <h2 id={headingId} className={PAGE_TITLE}>
        {title}
      </h2>
      <p className="text-sm text-ivory-dim">
        Walk three or four stones at the Loom and it weaves them into a song. Or write one here, chord by chord.
      </p>

      <ChordTablets
        entries={entries}
        selectedKey={selectedKey}
        playingIndex={playingIndex}
        beat={following === null && progressionActive ? state.playing.beat : null}
        bloom={state.bloom}
        onSelect={(key) => setSelectedKey((k) => (k === key ? null : key))}
        onEscape={selectedKey !== null ? () => setSelectedKey(null) : null}
      />
      {entries.length === 0 ? (
        <div className={cx(INSET, 'flex flex-col items-center gap-2 p-3 text-center')} data-testid="draft-empty">
          <p className="font-display text-xl italic">This page is waiting for its first chord.</p>
          <p className="text-sm text-ivory-dim">Start with {current.displayName}, the chord Lumen stands on.</p>
        </div>
      ) : null}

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

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-phrase-add className={cx(entries.length === 0 ? BRASS_BUTTON : RIM, 'pl-2.5')} onClick={() => actions.addToDraft()}>
          <Glyph name="add" className={cx('size-5', entries.length === 0 ? '' : 'text-amber')} />
          Add {current.displayName}
        </button>
        <NewSongControl />
        <SaveControl disabled={entries.length === 0} initialName={editing?.name ?? state.draft.name} editing={editing !== undefined} />
      </div>

      <div role="group" aria-label="Song playback" className={cx(INSET, 'flex flex-col gap-2 p-2.5')}>
        <div className="flex flex-wrap items-center gap-2">
          {sounding ? (
            <button type="button" className={cx(BRASS_BUTTON, 'min-w-28')} onClick={actions.stop} data-testid="songbook-stop">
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
              Play song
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

      <PlayAlongPanel songKey="draft" ids={entries.map((e) => e.voicing.id)} listen={listen} />
      <RecordPanel listen={listen} anchor={entries[entries.length - 1]?.voicing.id ?? state.currentId} />
      <Rule />
    </div>
  );
}

/** The song being written as engraved tablets in order, each a real button (Tab, arrow keys, Enter). */
function ChordTablets({
  entries,
  selectedKey,
  playingIndex,
  beat,
  bloom,
  onSelect,
  onEscape,
}: {
  entries: DraftEntryView[];
  selectedKey: string | null;
  playingIndex: number | null;
  beat: number | null;
  bloom: number;
  onSelect: (key: string) => void;
  /** Escape on a tablet closes the chord editor (before it would close the book). */
  onEscape: (() => void) | null;
}): ReactElement {
  const { state } = useApp();
  const mirror = state.settings.handedness === 'left';
  const listRef = useRef<HTMLOListElement>(null);
  const moves = movesBetween(entries.map((e) => e.voicing));
  const onKeyDown = (e: KeyboardEvent<HTMLOListElement>): void => {
    if (e.key === 'Escape' && onEscape) {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
      return;
    }
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-entry]') ?? [])];
    const index = buttons.findIndex((b) => b === document.activeElement);
    if (index < 0 || buttons.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    let next = index;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else next = (index - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };
  return (
    <div className="relative">
      <ol ref={listRef} aria-label="Song chords" data-keys="own" onKeyDown={onKeyDown} className="flex flex-wrap items-end gap-x-2 gap-y-3" data-testid="draft-chords" data-count={entries.length}>
        {entries.map((entry, i) => {
          const isSel = entry.key === selectedKey;
          const isPlaying = playingIndex === i;
          const frets = engravedFrets(entry.voicing);
          const label = entryLabel(entry, i, entries.length, i > 0 ? (moves[i - 1] ?? null) : null);
          const name = entry.voicing.displayName;
          return (
            <li key={entry.key} className="flex flex-col items-center gap-1">
              {/* The name is in words for screen readers; the engraved symbol is decoration (no aria-label to mismatch). */}
              <button
                type="button"
                data-entry={entry.key}
                data-label={label}
                aria-pressed={isSel}
                aria-current={isPlaying ? 'step' : undefined}
                onClick={() => onSelect(entry.key)}
                className={cx(
                  'flex min-h-11 min-w-[3.4rem] flex-col items-center gap-0.5 rounded-t-[0.9rem] rounded-b-[4px] border px-1 pt-1 pb-0.5 shadow-[0_2px_8px_rgb(4_8_16/0.45)]',
                  isPlaying ? 'border-amber bg-[linear-gradient(180deg,#4a3a22,#2a2317)]' : 'border-brass/55 bg-[linear-gradient(180deg,#1f3354,#101d33)]',
                  isSel && 'ring-2 ring-amber-bright ring-offset-2 ring-offset-[#14233d]',
                )}
              >
                <span className="sr-only">{label}</span>
                <span aria-hidden="true" className={cx('font-display text-[17px] leading-none font-semibold whitespace-nowrap', isPlaying ? 'text-amber-bright' : 'text-ivory')}>
                  {name}
                </span>
                <svg aria-hidden="true" viewBox={`-5 -10 44 ${9 * frets + 12}`} className="h-[3rem] w-auto">
                  <ShapeEngraving voicing={entry.voicing} x={0} y={0} width={34} height={9 * frets} mirror={mirror} numbers lit unit={0.8} />
                </svg>
              </button>
              {/* beat lights under the tablet: lit as the engine's beats sound (a static highlight under reduced motion) */}
              <svg aria-hidden="true" viewBox={`0 0 ${Math.max(1, entry.beats) * 9} 8`} className="h-2" style={{ width: Math.max(1, entry.beats) * 9 }} data-beats={i}>
                {Array.from({ length: entry.beats }, (_, b) => {
                  const lit = isPlaying && beat !== null && b <= beat;
                  return <circle key={b} cx={4.5 + b * 9} cy={4} r={2.6} data-lit={lit ? 'true' : 'false'} className={lit ? 'fill-amber-bright' : 'fill-ivory-dim/40'} />;
                })}
              </svg>
            </li>
          );
        })}
      </ol>
      {bloom > 0 ? (
        <span key={bloom} aria-hidden="true" data-testid="songbook-bloom" className="pointer-events-none absolute -top-2 right-0 size-10 rounded-full bg-amber/30 lively:animate-bloom" />
      ) : null}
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
      className={cx(INSET, 'flex flex-col gap-1.5 border-amber/50 p-2.5 lively:animate-scene-fade')}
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
        <button type="button" className={cx(RIM, 'px-3')} aria-label="Move earlier" disabled={index === 0} onClick={() => onMove(index - 1)}>
          <span aria-hidden="true">‹</span> Earlier
        </button>
        <button type="button" className={cx(RIM, 'px-3')} aria-label="Move later" disabled={index === count - 1} onClick={() => onMove(index + 1)}>
          Later <span aria-hidden="true">›</span>
        </button>
        <div role="group" aria-label={`Beats for ${name}`} className="flex items-center gap-0.5 rounded-full border border-brass/45 pr-1">
          <button type="button" className={GLYPH_BUTTON} aria-label="Fewer beats" disabled={entry.beats <= MIN_BEATS} onClick={() => onBeats(entry.beats - 1)}>
            <span aria-hidden="true" className="text-xl leading-none">−</span>
          </button>
          <span className="min-w-[3.75rem] text-center text-sm text-ivory tabular-nums" aria-live="off">
            {entry.beats} beat{entry.beats === 1 ? '' : 's'}
          </span>
          <button type="button" className={GLYPH_BUTTON} aria-label="More beats" disabled={entry.beats >= MAX_BEATS} onClick={() => onBeats(entry.beats + 1)}>
            <span aria-hidden="true" className="text-xl leading-none">+</span>
          </button>
        </div>
        <button type="button" className={cx(QUIET_BUTTON, 'px-3 text-ivory-dim underline decoration-brass/50 underline-offset-4')} onClick={onRemove}>
          Remove {name}
        </button>
      </div>
    </div>
  );
}

/** Record by playing: each chord the listener identifies joins the song being written (repeats are skipped). */
function RecordPanel({ listen, anchor }: { listen: BookListening; anchor: string }): ReactElement | null {
  if (!listen.live) return null;
  const on = listen.mode === 'record';
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-brass/35 bg-night/55 p-3" data-testid="record" data-mode={on ? 'record' : 'none'}>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={on}
          className={cx(RIM, 'text-sm aria-pressed:border-amber aria-pressed:bg-amber/15')}
          onClick={() => (on ? listen.stop() : listen.startRecord(anchor))}
        >
          <Glyph name="add" className="size-5 text-amber" />
          Record by playing
        </button>
      </div>
      {on ? (
        <>
          <p className="text-xs text-ivory-dim">Recording: each chord you play joins the song. Press again to stop.</p>
          {listen.added.length > 0 ? (
            <ul className="flex flex-col text-sm text-ivory" data-testid="record-log">
              {listen.added.map((line, i) => (
                <li key={`${i}-${line}`}>{line}</li>
              ))}
            </ul>
          ) : null}
          <p aria-live="polite" className="min-h-5 text-sm text-ivory" data-testid="record-feedback">
            {listen.feedback}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** "New song": asks first (inline) when the song being written has chords not kept yet. */
function NewSongControl(): ReactElement | null {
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
      <div role="group" aria-label="Start a new song?" className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-amber/40 bg-amber/10 p-2">
        <p className="w-full text-sm text-ivory">This song has chords that are not kept yet. Start a new one anyway?</p>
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
      New song
    </button>
  );
}

/** "Keep" expands into a small inline name form (never window.prompt). */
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
        {editing ? 'Save changes' : 'Keep this song'}
      </button>
    );
  }

  return (
    <form
      aria-label="Keep this song"
      onSubmit={(e) => void onSubmit(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      className={cx(INSET, 'flex w-full flex-col gap-2 p-2.5')}
    >
      <label htmlFor={inputId} className="text-sm font-semibold text-ivory">
        Name for this song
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
          Keep it in the songbook
        </button>
        <button type="button" className={QUIET_BUTTON} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
