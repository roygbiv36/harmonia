import { useId, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useDraftEntries } from '../../app';
import { VOICINGS } from '../../catalog';
import type { Exercise } from '../../catalog';
import type { Voicing } from '../../domain';
import { MIN_PHRASE_LENGTH } from '../../practice/progress';
import { Button, FretboardDiagram, ProgressionStrip } from '../components';
import { BUTTON_ROW, CHOICE_INPUT, CHOICE_ROW, FIELD, MUTED_TEXT } from './classes';
import { completedAt, firstStepIndex, phrasePalette, sameEntries } from './journeyModel';
import type { PhraseStepRole } from './journeyModel';

function shapeCount(n: number): string {
  return n === 1 ? '1 shape' : `${n} shapes`;
}

/** Guidance on phrase length; never blocks (the phrase is the learner's). */
export function phraseLengthHint(n: number): string {
  if (n === 0) return `Add ${MIN_PHRASE_LENGTH} or 4 shapes to make a phrase.`;
  if (n < MIN_PHRASE_LENGTH) {
    const more = MIN_PHRASE_LENGTH - n;
    return `Add ${more} more ${more === 1 ? 'shape' : 'shapes'} to make a phrase of ${MIN_PHRASE_LENGTH}.`;
  }
  if (n <= 4) return 'That is a phrase. Save it in the next step when you are ready.';
  return 'Three or four shapes is plenty for this discovery, but the phrase is yours.';
}

/** The learner's phrase (the app draft) as a progression strip with Play. Tapping a chip plays it. */
function PhraseStrip(): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const playingIndex = state.playing.kind === 'progression' ? state.playing.entryIndex : null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-ink">Your phrase: {shapeCount(entries.length)}</p>
      <ProgressionStrip
        entries={entries}
        selectedKey={state.selectedEntryKey}
        playingIndex={playingIndex}
        currentBeat={playingIndex !== null ? state.playing.beat : null}
        onInspect={(key) => {
          const entry = entries.find((e) => e.key === key);
          if (entry) void actions.playVoicing(entry.voicing.id);
        }}
        onRemove={(key) => actions.removeFromDraft(key)}
        onMove={(key, toIndex) => actions.moveInDraft(key, toIndex)}
        reducedMotion={state.reducedMotion}
      />
      <div className={BUTTON_ROW}>
        <Button onClick={() => void actions.playDraft()} disabled={entries.length === 0}>
          <span aria-hidden="true">▶</span> Play phrase
        </Button>
      </div>
    </div>
  );
}

function ShapeChoice({ voicing, actionLabel, onAction }: { voicing: Voicing; actionLabel: string; onAction: () => void }) {
  const { state, actions } = useApp();
  return (
    <li className="flex flex-col items-center gap-1 rounded-xl border border-line bg-canvas p-2">
      <FretboardDiagram voicing={voicing} size="mini" handedness={state.settings.handedness} className="w-12" />
      <span className="font-semibold text-ink">{voicing.displayName}</span>
      <div className="flex flex-wrap justify-center gap-1">
        <Button variant="quiet" aria-label={`Hear ${voicing.displayName}`} onClick={() => void actions.playVoicing(voicing.id)}>
          <span aria-hidden="true">▶</span> Hear
        </Button>
        <Button aria-label={`${actionLabel} ${voicing.displayName}`} onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    </li>
  );
}

function PickShapes({ exercise }: { exercise: Exercise }): ReactElement {
  const { actions } = useApp();
  const entries = useDraftEntries();
  const [showAll, setShowAll] = useState(false);
  const palette = phrasePalette(exercise);
  const paletteIds = new Set(palette.map((v) => v.id));
  const others = VOICINGS.filter((v) => !paletteIds.has(v.id));
  const listId = useId();
  const add = (v: Voicing): void => actions.addToDraft(v.id);

  return (
    <div className="flex flex-col gap-3">
      <PhraseStrip />
      <p aria-live="polite" className={MUTED_TEXT}>
        {phraseLengthHint(entries.length)}
      </p>
      {entries.length > 0 ? (
        <div>
          <Button variant="quiet" onClick={() => actions.newDraft()}>
            Start a new, empty phrase
          </Button>
        </div>
      ) : null}
      <h3 className="text-base font-bold text-ink">Shapes to choose from</h3>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {palette.map((v) => (
          <ShapeChoice key={v.id} voicing={v} actionLabel="Add" onAction={() => add(v)} />
        ))}
      </ul>
      <div>
        <Button variant="quiet" aria-expanded={showAll} aria-controls={listId} onClick={() => setShowAll((x) => !x)}>
          {showAll ? 'Show fewer shapes' : 'Show all shapes'}
        </Button>
      </div>
      {showAll ? (
        <ul id={listId} aria-label="All shapes" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {others.map((v) => (
            <ShapeChoice key={v.id} voicing={v} actionLabel="Add" onAction={() => add(v)} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Saved state of the draft: saved and unchanged, or not. */
function useSavedStatus() {
  const { state } = useApp();
  const editing =
    state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  const upToDate = editing !== undefined && sameEntries(editing.entries, state.draft.entries);
  return { editing, upToDate };
}

function SaveStatus({ exercise }: { exercise: Exercise }): ReactElement {
  const { state } = useApp();
  const entries = useDraftEntries();
  const { editing, upToDate } = useSavedStatus();
  const done = completedAt(state.progress.exercises, exercise.id) !== null;
  let text: string;
  if (upToDate && editing) {
    text = `Saved as “${editing.name}”.`;
    if (done && entries.length >= MIN_PHRASE_LENGTH) text += ' This discovery is complete.';
  } else if (entries.length < MIN_PHRASE_LENGTH) {
    text = `A saved phrase of at least ${MIN_PHRASE_LENGTH} shapes completes this discovery.`;
  } else {
    text = 'Not saved yet.';
  }
  return (
    <p aria-live="polite" className="text-sm text-ink">
      {upToDate ? (
        <span aria-hidden="true" className="mr-1 font-bold text-calm">
          ✓
        </span>
      ) : null}
      {text}
    </p>
  );
}

function EmptyPhrase({ exercise }: { exercise: Exercise }): ReactElement {
  const { actions } = useApp();
  const pick = firstStepIndex(exercise, (s) => s.kind === 'choose');
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-ink">Your phrase is empty. Pick a few shapes first.</p>
      {pick >= 0 ? <Button onClick={() => actions.lessonGoTo(pick)}>Go to picking shapes (step {pick + 1})</Button> : null}
    </div>
  );
}

function SavePhrase({ exercise }: { exercise: Exercise }): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const [name, setName] = useState('');
  const inputId = useId();
  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void actions.saveDraft(name.trim() || undefined);
  };
  return (
    <div className="flex flex-col gap-3">
      <PhraseStrip />
      {entries.length === 0 ? <EmptyPhrase exercise={exercise} /> : null}
      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-semibold text-ink">
          Name (optional)
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id={inputId}
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.currentTarget.value)}
            placeholder={defaultPhraseName(state.draft.entries)}
            className={`${FIELD} min-w-0 flex-1`}
          />
          <Button type="submit" variant="primary" disabled={entries.length === 0}>
            Save phrase
          </Button>
        </div>
      </form>
      <SaveStatus exercise={exercise} />
    </div>
  );
}

function VaryEnding({ exercise }: { exercise: Exercise }): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const last = entries[entries.length - 1];
  const palette = phrasePalette(exercise).filter((v) => v.id !== last?.voicing.id);
  const replaceLast = (v: Voicing): void => {
    const current = state.draft.entries[state.draft.entries.length - 1];
    if (!current) return;
    actions.removeFromDraft(current.key);
    actions.addToDraft(v.id);
  };
  return (
    <div className="flex flex-col gap-3">
      <PhraseStrip />
      {last ? (
        <>
          <h3 className="text-base font-bold text-ink">Try a different ending</h3>
          <p className={MUTED_TEXT}>Your phrase ends on {last.voicing.displayName}. Replace only the last shape:</p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {palette.map((v) => (
              <ShapeChoice key={v.id} voicing={v} actionLabel="End on" onAction={() => replaceLast(v)} />
            ))}
          </ul>
          <div className={BUTTON_ROW}>
            <Button variant="primary" onClick={() => void actions.saveDraft()}>
              Save this version
            </Button>
          </div>
          <SaveStatus exercise={exercise} />
        </>
      ) : (
        <EmptyPhrase exercise={exercise} />
      )}
    </div>
  );
}

function PlayFromDiagrams({ exercise }: { exercise: Exercise }): ReactElement {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const [hideNames, setHideNames] = useState(true);
  const { handedness, showPitchNames, showStringLabels } = state.settings;
  if (entries.length === 0) return <EmptyPhrase exercise={exercise} />;
  return (
    <div className="flex flex-col gap-3">
      <label className={CHOICE_ROW}>
        <input
          type="checkbox"
          checked={hideNames}
          onChange={(e) => setHideNames(e.currentTarget.checked)}
          className={CHOICE_INPUT}
        />
        Hide chord names
      </label>
      <ol aria-label="Your phrase, shape by shape" className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {entries.map((e, i) => (
          <li key={e.key} className="flex min-w-0 flex-col items-center gap-1">
            <p className="font-bold text-ink">{hideNames ? `Shape ${i + 1}` : e.voicing.displayName}</p>
            <FretboardDiagram
              voicing={e.voicing}
              handedness={handedness}
              showPitchNames={showPitchNames}
              showStringLabels={showStringLabels}
              title={
                hideNames
                  ? `Shape ${i + 1} of ${entries.length}`
                  : `${e.voicing.displayName} chord diagram, shape ${i + 1} of ${entries.length}`
              }
            />
          </li>
        ))}
      </ol>
      <div className={BUTTON_ROW}>
        <Button onClick={() => void actions.playDraft()}>
          <span aria-hidden="true">▶</span> Play phrase
        </Button>
      </div>
    </div>
  );
}

export interface PhraseStepProps {
  exercise: Exercise;
  role: Exclude<PhraseStepRole, null>;
}

/** Content for the steps of the phrase-building discovery (pick, save, vary the ending, play from diagrams). */
export function PhraseStep({ exercise, role }: PhraseStepProps): ReactElement {
  switch (role) {
    case 'pick':
      return <PickShapes exercise={exercise} />;
    case 'save':
      return <SavePhrase exercise={exercise} />;
    case 'vary':
      return <VaryEnding exercise={exercise} />;
    case 'play-from-diagrams':
      return <PlayFromDiagrams exercise={exercise} />;
  }
}
