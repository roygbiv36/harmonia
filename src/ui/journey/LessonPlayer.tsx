import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { AppState } from '../../app';
import { EXERCISES, getExercise } from '../../catalog';
import type { Exercise, LessonStep } from '../../catalog';
import type { Voicing } from '../../domain';
import { MIN_PHRASE_LENGTH } from '../../practice/progress';
import { Button, FretboardDiagram } from '../components';
import { ChoiceStep } from './ChoiceStep';
import { BUTTON_ROW, CALM_PILL, CARD, MUTED_TEXT, SCREEN_TITLE } from './classes';
import {
  STEP_KIND_LABEL,
  adjacentPairs,
  completedAt,
  firstStepIndex,
  isOpenStringsStep,
  phraseStepRole,
  voicingsFor,
} from './journeyModel';
import { OpenStrings } from './OpenStrings';
import { PhraseStep } from './PhraseSteps';
import { SoundBar } from './SoundBar';
import { StepDiagrams } from './StepDiagrams';

/** What still has to happen before "Finish" can complete the discovery (null when ready). */
export function unmetRequirement(
  exercise: Exercise,
  state: Pick<AppState, 'lesson' | 'savedSequences'>,
): { message: string; stepIndex: number } | null {
  if (exercise.successMode === 'choice' && (state.lesson?.choice ?? null) === null) {
    return {
      message: 'Make your choice first. Any answer is fine.',
      stepIndex: firstStepIndex(exercise, (s) => s.kind === 'choose'),
    };
  }
  if (
    exercise.successMode === 'phrase-saved' &&
    !state.savedSequences.some((s) => s.entries.length >= MIN_PHRASE_LENGTH)
  ) {
    return {
      message: `Save a phrase of at least ${MIN_PHRASE_LENGTH} shapes to finish this discovery.`,
      stepIndex: firstStepIndex(exercise, (s, i) => s.kind === 'apply' && phraseStepRole(exercise, i) === 'save'),
    };
  }
  return null;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

/**
 * Easier shapes that apply to this step: the discovery's easier alternatives that some voicing of the
 * step lists in its `easierAlternativeIds` (so a step without D/F# never offers an easier D/F#).
 */
export function stepEasierShapes(exercise: Exercise, stepVoicings: readonly Voicing[]): Voicing[] {
  return voicingsFor(
    exercise.easierAlternatives.filter((id) => stepVoicings.some((v) => v.easierAlternativeIds?.includes(id))),
  );
}

function EasierShapes({ voicings }: { voicings: Voicing[] }): ReactElement | null {
  const { state, actions } = useApp();
  if (voicings.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-sunken p-3">
      <p className="text-sm font-semibold text-ink">If a shape feels like too much, an easier shape is available:</p>
      <ul aria-label="Easier shapes" className="flex flex-col gap-3">
        {voicings.map((v) => (
          <li key={v.id} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
            <FretboardDiagram voicing={v} size="mini" handedness={state.settings.handedness} className="w-12" />
            <p className="min-w-0 text-sm text-ink">
              <span className="font-semibold">{v.displayName}</span>
              {v.description ? ` — ${v.description}` : ''}
            </p>
            <div className={`${BUTTON_ROW} col-span-2`}>
              <Button variant="quiet" aria-label={`Hear easier shape ${v.displayName}`} onClick={() => void actions.playVoicing(v.id)}>
                <span aria-hidden="true">▶</span> Hear
              </Button>
              <Button aria-label={`Practise easier shape ${v.displayName}`} onClick={() => actions.openPractice({ voicingId: v.id })}>
                Practise
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Practise this shape" (or each consecutive change) and the manual "I played it" confirmation. */
function PlayItControls({
  step,
  voicings,
  confirmed,
  onConfirm,
}: {
  step: LessonStep;
  voicings: Voicing[];
  confirmed: boolean;
  onConfirm: () => void;
}): ReactElement {
  const { actions } = useApp();
  const pairs = adjacentPairs(voicings);
  const practiceButtons =
    step.kind !== 'imitate'
      ? []
      : voicings.length === 1
        ? [{ key: voicings[0]!.id, label: 'Practise this shape', target: { voicingId: voicings[0]!.id } }]
        : pairs.map(([a, b], i) => ({
            key: `${a.id}-${b.id}-${i}`,
            label: `Practise ${a.displayName} to ${b.displayName}`,
            target: { voicingId: b.id, fromVoicingId: a.id },
          }));
  return (
    <div className="flex flex-col gap-2">
      <div className={BUTTON_ROW}>
        {practiceButtons.map((p) => (
          <Button key={p.key} onClick={() => actions.openPractice(p.target)}>
            {p.label}
          </Button>
        ))}
        <Button variant={confirmed ? 'secondary' : 'primary'} aria-pressed={confirmed} onClick={onConfirm}>
          {confirmed ? (
            <>
              <span aria-hidden="true">✓</span> Played
            </>
          ) : (
            'I played it'
          )}
        </Button>
      </div>
      <p aria-live="polite" className={MUTED_TEXT}>
        {confirmed ? 'Noted. Move on whenever you are ready.' : ''}
      </p>
    </div>
  );
}

function StepContent({
  exercise,
  stepIndex,
  confirmed,
  onConfirm,
}: {
  exercise: Exercise;
  stepIndex: number;
  confirmed: boolean;
  onConfirm: () => void;
}): ReactElement | null {
  const step = exercise.steps[stepIndex];
  if (!step) return null;
  const role = phraseStepRole(exercise, stepIndex);
  if (role) return <PhraseStep exercise={exercise} role={role} />;
  const voicings = voicingsFor(step.voicingIds);
  if (step.kind === 'choose') return <ChoiceStep exercise={exercise} voicings={voicings} />;
  const playIt = step.kind === 'imitate' || step.kind === 'apply';
  return (
    <div className="flex flex-col gap-4">
      {isOpenStringsStep(exercise, step) ? <OpenStrings /> : <StepDiagrams step={step} voicings={voicings} />}
      {playIt ? <PlayItControls step={step} voicings={voicings} confirmed={confirmed} onConfirm={onConfirm} /> : null}
      {step.kind === 'imitate' ? <EasierShapes voicings={stepEasierShapes(exercise, voicings)} /> : null}
    </div>
  );
}

/**
 * Step-by-step player for the open discovery (state.lesson): Back / Next with "Step x of n", the step
 * prompt, diagrams with Hear / Compare, choose / play-it / phrase-building controls, hints and easier
 * shapes, and Finish (completeLesson, idempotent). A completed discovery shows "Completed" and can be
 * gone through again. Never locked.
 */
export function LessonPlayer(): ReactElement | null {
  const { state, actions } = useApp();
  const lesson = state.lesson;
  const exercise = lesson ? getExercise(lesson.id) : undefined;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef<HTMLHeadingElement>(null);
  const focusedStep = useRef<number | null>(null);
  const [confirmed, setConfirmed] = useState<ReadonlySet<number>>(() => new Set());
  const [finishNote, setFinishNote] = useState<{ message: string; stepIndex: number } | null>(null);
  const [finished, setFinished] = useState(false);
  const titleId = useId();
  const stepId = useId();
  const stepIndex = lesson?.stepIndex ?? 0;

  // Focus the title when the player opens, then the step heading whenever the step changes.
  useEffect(() => {
    const before = focusedStep.current;
    focusedStep.current = stepIndex;
    if (before === null) titleRef.current?.focus();
    else if (before !== stepIndex) stepRef.current?.focus();
  }, [stepIndex]);

  useEffect(() => {
    setFinishNote(null);
  }, [stepIndex, lesson?.choice, state.savedSequences]);

  if (!lesson || !exercise) return null;

  const total = exercise.steps.length;
  const step = exercise.steps[stepIndex];
  const isLast = stepIndex >= total - 1;
  const doneAt = completedAt(state.progress.exercises, exercise.id);

  const onFinish = async (): Promise<void> => {
    const unmet = unmetRequirement(exercise, state);
    if (unmet) {
      setFinishNote(unmet);
      return;
    }
    await actions.completeLesson();
    setFinished(true);
  };

  const goTo = (i: number): void => {
    setFinished(false);
    actions.lessonGoTo(i);
  };

  return (
    <article aria-labelledby={titleId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="quiet" onClick={() => actions.closeLesson()}>
          <span aria-hidden="true">‹</span> All discoveries
        </Button>
        {doneAt ? (
          <span className={CALM_PILL}>
            <span aria-hidden="true">✓</span> Completed
          </span>
        ) : null}
      </div>

      <header className="flex flex-col gap-1">
        <p className={MUTED_TEXT}>
          Discovery {exercise.order} of {EXERCISES.length}
        </p>
        <h1 id={titleId} ref={titleRef} tabIndex={-1} className={SCREEN_TITLE}>
          {exercise.title}
        </h1>
        <p className="text-base text-ink">{exercise.objective}</p>
        {doneAt ? (
          <p className={MUTED_TEXT}>
            You completed this discovery{formatDate(doneAt) ? ` on ${formatDate(doneAt)}` : ''}. Go through it again any time.
          </p>
        ) : null}
      </header>

      {step ? (
        <section aria-labelledby={stepId} className={`${CARD} flex flex-col gap-4`}>
          <h2 id={stepId} ref={stepRef} tabIndex={-1} className="flex flex-wrap items-baseline gap-2 focus:outline-none">
            <span className="text-lg font-bold text-ink">
              Step {stepIndex + 1} of {total}
            </span>
            <span className="text-sm font-semibold text-accent-strong">{STEP_KIND_LABEL[step.kind]}</span>
          </h2>
          <p className="text-lg text-ink">{step.prompt}</p>
          <StepContent
            key={stepIndex}
            exercise={exercise}
            stepIndex={stepIndex}
            confirmed={confirmed.has(stepIndex)}
            onConfirm={() => setConfirmed((prev) => new Set(prev).add(stepIndex))}
          />
          <SoundBar />
        </section>
      ) : null}

      {exercise.hints.length > 0 ? (
        <details className="group rounded-card border border-line bg-surface px-4">
          <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="inline-block text-ink-muted motion-safe:transition-transform group-open:rotate-90">
              ▸
            </span>
            Hints
          </summary>
          <ul className="list-disc pb-4 pl-5 text-sm text-ink">
            {exercise.hints.map((h) => (
              <li key={h} className="py-1">
                {h}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {isLast ? (
        <p className={MUTED_TEXT}>
          <span className="font-semibold text-ink">To finish: </span>
          {exercise.completionEvidence}
        </p>
      ) : null}

      <nav aria-label="Discovery steps" className="flex items-center justify-between gap-2">
        <Button onClick={() => goTo(stepIndex - 1)} disabled={stepIndex === 0}>
          <span aria-hidden="true">←</span> Back
        </Button>
        {isLast ? (
          <Button variant="primary" onClick={() => void onFinish()}>
            {exercise.successMode === 'self-report' ? 'Got it, finish' : 'Finish'}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => goTo(stepIndex + 1)}>
            Next <span aria-hidden="true">→</span>
          </Button>
        )}
      </nav>

      {finishNote ? (
        <div role="status" className="flex flex-col items-start gap-2 rounded-xl bg-accent-soft p-3 text-sm text-ink">
          <p>{finishNote.message}</p>
          {finishNote.stepIndex >= 0 ? (
            <Button onClick={() => goTo(finishNote.stepIndex)}>Go to step {finishNote.stepIndex + 1}</Button>
          ) : null}
        </div>
      ) : null}

      {finished && doneAt ? (
        <div role="status" className="flex flex-col items-start gap-2 rounded-card bg-calm-soft p-4 text-ink">
          <p className="font-semibold">
            <span aria-hidden="true" className="mr-1 text-calm">
              ✓
            </span>
            Discovery complete: {exercise.title}.
          </p>
          <div className={BUTTON_ROW}>
            <Button variant="primary" onClick={() => actions.closeLesson()}>
              Back to all discoveries
            </Button>
            <Button onClick={() => goTo(0)}>Go through it again</Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
