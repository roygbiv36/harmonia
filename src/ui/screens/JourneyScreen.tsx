import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../app';
import { EXERCISES, getExercise, getVoicing } from '../../catalog';
import type { Exercise } from '../../catalog';
import { MARKER_LABELS, journeySummary, suggestPractice } from '../../practice/progress';
import { Button, cx } from '../components';
import { BUTTON_ROW, CALM_PILL, CARD, MUTED_TEXT, SECTION_HEADING } from '../journey/classes';
import {
  STATUS_TEXT,
  exerciseStatus,
  formatDuration,
  orderedExercises,
  prerequisiteTitles,
  suggestionKey,
  visibleSuggestions,
} from '../journey/journeyModel';
import type { ExerciseStatus } from '../journey/journeyModel';
import { LessonPlayer } from '../journey/LessonPlayer';

const STATUS_ICON: Readonly<Record<ExerciseStatus, string>> = {
  'not-started': '○',
  seen: '◐',
  completed: '✓',
};

function StatusBadge({ status }: { status: ExerciseStatus }): ReactElement {
  if (status === 'completed') {
    return (
      <span className={CALM_PILL}>
        <span aria-hidden="true">{STATUS_ICON.completed}</span> {STATUS_TEXT.completed}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-3 py-1 text-sm text-ink-muted">
      <span aria-hidden="true">{STATUS_ICON[status]}</span> {STATUS_TEXT[status]}
    </span>
  );
}

/**
 * "What to try next": practice suggestions from recent difficulty plus the next discovery, each skippable.
 * A suggestion to open `firstCardId` (the discovery card right below) is left out as redundant; the
 * section is hidden when nothing else remains.
 */
function Suggestions({ onOpen, firstCardId }: { onOpen: (id: string) => void; firstCardId: string | null }): ReactElement | null {
  const { state, actions } = useApp();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const { shapes, exercises } = state.progress;
  const suggestions = useMemo(() => {
    // `now` only phrases "last tried N days ago"; it is not used for any rule.
    const all = suggestPractice({ shapes, exercises, now: new Date().toISOString() });
    return visibleSuggestions(all, skipped, exercises).filter((s) => !(s.kind === 'exercise' && s.id === firstCardId));
  }, [shapes, exercises, skipped, firstCardId]);
  if (suggestions.length === 0) return null;

  return (
    <section aria-labelledby="journey-suggestions" className={cx(CARD, 'flex flex-col gap-3')}>
      <h2 id="journey-suggestions" className={SECTION_HEADING}>
        Something to try next
      </h2>
      <p className={MUTED_TEXT}>Only suggestions. Skip anything you like.</p>
      <ul className="flex flex-col gap-3">
        {suggestions.map((s) => {
          const title =
            s.kind === 'exercise' ? (getExercise(s.id)?.title ?? s.id) : (getVoicing(s.id)?.displayName ?? s.id);
          return (
            <li key={suggestionKey(s)} className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
              <p className="text-sm text-ink">{s.reason}</p>
              <div className={BUTTON_ROW}>
                {s.kind === 'exercise' ? (
                  <Button variant="primary" onClick={() => onOpen(s.id)}>
                    Open {title}
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => actions.openPractice({ voicingId: s.id })}>
                    Practise {title}
                  </Button>
                )}
                <Button
                  variant="quiet"
                  aria-label={`Skip suggestion: ${title}`}
                  onClick={() => setSkipped((prev) => new Set(prev).add(suggestionKey(s)))}
                >
                  Skip
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Discovery markers the learner has earned, described warmly (no points, levels or streaks). */
function Markers(): ReactElement {
  const { state } = useApp();
  const markers = state.progress.markers.filter((m) => MARKER_LABELS[m.id] !== undefined);
  return (
    <section aria-labelledby="journey-markers" className="flex flex-col gap-2">
      <h2 id="journey-markers" className={SECTION_HEADING}>
        Moments so far
      </h2>
      {markers.length === 0 ? (
        <p className={MUTED_TEXT}>
          Small moments are noted here when they happen, like your first sound or your first saved phrase.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {markers.map((m) => (
            <li key={m.id} className="rounded-xl bg-accent-soft p-3 text-ink">
              <p className="font-semibold">{MARKER_LABELS[m.id].title}</p>
              <p className="text-sm">{MARKER_LABELS[m.id].description}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DiscoveryCard({
  exercise,
  status,
  buttonRef,
  onOpen,
}: {
  exercise: Exercise;
  status: ExerciseStatus;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onOpen: () => void;
}): ReactElement {
  const after = prerequisiteTitles(exercise);
  const headingId = `discovery-${exercise.id}`;
  const verb = status === 'completed' ? 'Open again' : status === 'seen' ? 'Continue' : 'Open';
  return (
    <li className={cx(CARD, 'flex flex-col gap-2')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={headingId} className="text-lg font-bold text-ink">
          <span className="mr-1 text-ink-muted">{exercise.order}.</span> {exercise.title}
        </h3>
        <StatusBadge status={status} />
      </div>
      <p className="text-sm text-ink">{exercise.objective}</p>
      <p className={MUTED_TEXT}>About {formatDuration(exercise.durationSeconds)}</p>
      {after.length > 0 ? <p className={MUTED_TEXT}>Suggested after: {after.join(', ')}</p> : null}
      <div>
        <Button
          ref={buttonRef}
          variant={status === 'completed' ? 'secondary' : 'primary'}
          // The visible verb starts the name, so voice control ("click Open") still works.
          aria-label={`${verb}: ${exercise.title}`}
          onClick={onOpen}
        >
          {verb}
        </Button>
      </div>
    </li>
  );
}

/**
 * Journey: the seven discoveries in order, each always open (prerequisites are suggestions only),
 * with status, duration, a skippable "try next" suggestion and the moments earned so far. Opening a
 * discovery shows the lesson player in place of the list.
 */
export function JourneyScreen(): ReactElement {
  const { state, actions } = useApp();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const lastOpened = useRef<string | null>(null);
  const openId = state.lesson?.id ?? null;
  const exercises = useMemo(() => orderedExercises(EXERCISES), []);
  const summary = journeySummary(EXERCISES, state.progress.exercises);

  // When the lesson player closes, return focus to the discovery that was open.
  useEffect(() => {
    if (openId !== null) {
      lastOpened.current = openId;
      return;
    }
    const id = lastOpened.current;
    if (id !== null) buttons.current.get(id)?.focus();
  }, [openId]);

  const open = (id: string): void => {
    void actions.openLesson(id);
  };

  if (openId !== null && getExercise(openId)) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4 landscape:max-w-4xl">
        <LessonPlayer key={openId} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-1">
        {/* The header already shows "Journey"; the h1 names the screen for assistive technology only. */}
        <h1 className="sr-only">Journey</h1>
        <p className="text-base text-ink">
          Seven short discoveries, each a minute or two. Open any of them, in any order.
        </p>
        <p className={MUTED_TEXT}>
          {summary.completed === 0
            ? 'Nothing to catch up on: start wherever you like.'
            : `You have completed ${summary.completed} of ${summary.total}.`}
        </p>
      </header>

      <Suggestions onOpen={open} firstCardId={exercises[0]?.id ?? null} />

      <section aria-labelledby="journey-discoveries" className="flex flex-col gap-3">
        <h2 id="journey-discoveries" className={SECTION_HEADING}>
          Discoveries
        </h2>
        <ol className="flex flex-col gap-3">
          {exercises.map((e) => (
            <DiscoveryCard
              key={e.id}
              exercise={e}
              status={exerciseStatus(state.progress.exercises, e.id)}
              buttonRef={(el) => {
                if (el) buttons.current.set(e.id, el);
                else buttons.current.delete(e.id);
              }}
              onOpen={() => open(e.id)}
            />
          ))}
        </ol>
      </section>

      <Markers />
    </div>
  );
}
