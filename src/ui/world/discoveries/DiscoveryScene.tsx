import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { useApp } from '../../../app';
import { EXERCISES, getExercise } from '../../../catalog';
import type { Exercise, LessonStep } from '../../../catalog';
import { FretboardDiagram, cx } from '../../components';
import { SceneTopBar } from '../../shell';
import { ISLANDS, atmosphereStyle, islandFor } from '../atlas/atlasModel';
import type { IslandSpec, MarkerKind } from '../atlas/atlasModel';
import { ART_BASE, BRASS_BUTTON, DISPLAY_TITLE, GLASS_PANEL, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { useMediaQuery } from '../hooks';
import { PaperGrain } from '../SceneBackdrop';
import { DiscoveryNeck } from './DiscoveryNeck';
import {
  STEP_KIND_LABEL,
  adjacentPairs,
  completedAt,
  isOpenStringsStep,
  stepEasierShapes,
  unmetRequirement,
  voicingsFor,
} from './journeyModel';
import { LOCATION_STAGES, choiceCopy } from './locations';
import { PhraseLoomControls, PhraseLoomStage } from './PhraseLoom';
import { SMALL_ACTION, useDiscoverySound, usePlayedSteps, voicing } from './stage';
import type { DiscoverySound, Shown } from './stage';
export type { DiscoverySound };

/** Desktops and landscape tablets: the location on the left, the step and the neck on the right. */
export const DISCOVERY_WIDE_QUERY = '(min-width: 1024px) and (min-height: 600px)';

/** What the world says when a discovery completes (growth: blossoms and lanterns, never a score). */
export const GROWTH_LINE: Readonly<Record<MarkerKind, string>> = {
  seed: 'The seed by the arch has sprouted.',
  lantern: 'The middle lantern on the bridge is lit.',
  bud: 'A bud in the garden has opened.',
  hearth: 'A hearth lamp is lit between the two homes.',
  star: 'A new star shines over the observatory.',
  stone: 'The engraved stone glows among the falls.',
  chime: 'A wind chime now hangs on the loom.',
};

/** What the neck shows when a step opens: a change for steps with two or more shapes, else the step's shape. */
export function defaultShown(exercise: Exercise, step: LessonStep | undefined, choice: string | null): Shown {
  const ids = step?.voicingIds ?? [];
  if (step?.kind === 'choose')
    return {
      id: choice && ids.includes(choice) ? choice : (ids[0] ?? exercise.referenceVoicingIds[0]!),
      to: null,
    };
  if (ids.length >= 2) return { id: ids[0]!, to: ids[1] !== ids[0] ? ids[1]! : null };
  return { id: ids[0] ?? exercise.referenceVoicingIds[0]!, to: null };
}

function DiscoveryBackdrop({ spec }: { spec: IslandSpec }): ReactElement {
  const a = spec.atmosphere;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night"
      data-backdrop={spec.order}
    >
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(180deg, ${a.skyTop} 0%, ${a.skyMid} 46%, ${a.skyLow} 72%, #0b1424 98%)`,
        }}
      />
      <img
        src={`${ART_BASE}sky.svg`}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover object-[50%_25%] lively:animate-drift"
      />
      <img
        src={`${ART_BASE}far-${spec.silhouette}.svg`}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover object-[50%_35%]"
      />
      <div
        className="absolute inset-0 mix-blend-soft-light"
        style={{
          backgroundImage: `linear-gradient(180deg, transparent 38%, ${a.mist}55 60%, transparent 84%)`,
        }}
      />
      <img
        src={`${ART_BASE}discovery-${spec.order}.svg`}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover object-[50%_45%]"
      />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,transparent_45%,rgb(7_13_24/0.6)_100%)]" />
    </div>
  );
}

/** The steps as a short trail of stones (hear → imitate → choose → apply); any step can be visited. */
function StepTrail({
  exercise,
  stepIndex,
  onGo,
}: {
  exercise: Exercise;
  stepIndex: number;
  onGo: (i: number) => void;
}): ReactElement {
  return (
    <nav aria-label="Discovery steps" className="flex items-center gap-0.5">
      <ol className="flex flex-wrap items-center gap-0.5">
        {exercise.steps.map((s, i) => (
          <li key={i} className="flex items-center">
            <button
              type="button"
              aria-label={`Step ${i + 1} of ${exercise.steps.length}: ${STEP_KIND_LABEL[s.kind]}`}
              aria-current={i === stepIndex ? 'step' : undefined}
              onClick={() => onGo(i)}
              className="group flex size-11 items-center justify-center rounded-full hover:bg-ivory/10"
            >
              <span
                aria-hidden="true"
                className={cx(
                  'flex size-7 items-center justify-center rounded-[45%_55%_50%_50%] border text-[12px] font-bold',
                  i === stepIndex
                    ? 'border-ivory bg-ivory text-night'
                    : i < stepIndex
                      ? 'border-ivory/70 bg-ivory/15 text-ivory'
                      : 'border-ivory-dim/60 border-dashed text-ivory-dim',
                )}
              >
                {i + 1}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The learner's choice as a real radio group (any answer is accepted; choosing never plays by itself). */
function ChoiceGroup({
  exercise,
  step,
  choice,
  onChoose,
  sound,
}: {
  exercise: Exercise;
  step: LessonStep;
  choice: string | null;
  onChoose: (id: string) => void;
  sound: DiscoverySound;
}) {
  const name = useId();
  const copy = choiceCopy(exercise.id);
  const home = exercise.successMode === 'choice';
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 font-display text-xl leading-tight font-semibold text-ivory">{copy.legend}</legend>
      <p className="text-[13px] text-ivory-dim">There is no wrong answer.</p>
      <ul className="flex flex-col gap-1.5">
        {step.voicingIds.map((id) => (
          <li
            key={id}
            className="flex items-center gap-1 rounded-xl border border-brass/30 bg-night/60 pr-1 has-[:checked]:border-ivory has-[:checked]:bg-ivory/10"
          >
            <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2.5 text-ivory">
              <input
                type="radio"
                name={name}
                value={id}
                checked={choice === id}
                onChange={() => onChoose(id)}
                className="size-5 shrink-0 accent-[#f4e9d6]"
              />
              <span className="font-semibold">{copy.label(id)}</span>
            </label>
            <button
              type="button"
              className={SMALL_ACTION}
              aria-label={`Hear ${voicing(id).displayName}`}
              onClick={() => sound.hear(id)}
            >
              <Glyph name="play" className="size-4 text-amber" />
            </button>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="min-h-5 text-[13px] text-ivory">
        {choice && step.voicingIds.includes(choice)
          ? `You chose ${voicing(choice).displayName}. ${home ? 'Any answer completes this discovery, and you can change your mind.' : 'You can change your mind at any time.'}`
          : ''}
      </p>
    </fieldset>
  );
}

/** Hear-the-contrast, practise and "I played it" controls for listen / compare / imitate / apply steps. */
function StepControls({
  exercise,
  step,
  stepIndex,
  sound,
  played,
  onPlayed,
}: {
  exercise: Exercise;
  step: LessonStep;
  stepIndex: number;
  sound: DiscoverySound;
  played: boolean;
  onPlayed: () => void;
}) {
  const { actions, state } = useApp();
  const vs = voicingsFor(step.voicingIds);
  const pairs = step.kind === 'choose' ? [] : adjacentPairs(vs);
  const playIt = step.kind === 'imitate' || step.kind === 'apply';
  const easier = step.kind === 'imitate' ? stepEasierShapes(exercise, vs) : [];
  const unsupported = state.audio.status === 'unsupported';
  return (
    <div className="flex flex-col gap-2">
      {pairs.length > 0 ? (
        <div role="group" aria-label="Hear the contrast" className="flex flex-wrap gap-1.5">
          {pairs.map(([a, b]) => (
            <button
              key={`${a.id}-${b.id}`}
              type="button"
              className={cx(QUIET_BUTTON, 'border border-brass/45 bg-night/50 text-sm')}
              disabled={unsupported}
              onClick={() => sound.compare(a.id, b.id)}
            >
              <Glyph name="sound-on" className="size-4 text-amber" />
              Compare {a.displayName} and {b.displayName}
            </button>
          ))}
        </div>
      ) : null}
      {exercise.id === 'd3-new-color' && step.voicingIds.includes('a-open') && step.kind !== 'choose' ? (
        <div className="grid grid-cols-2 gap-2" aria-label="Am and A, finger by finger" role="group">
          {(['am-open', 'a-open'] as const).map((id, i) => (
            <figure
              key={id}
              className="flex flex-col items-center gap-1 rounded-xl border border-brass/25 bg-night/60 p-2"
            >
              <figcaption className="text-[12px] font-semibold text-ivory-dim">{i === 0 ? 'From' : 'To'}</figcaption>
              <FretboardDiagram
                voicing={voicing(id)}
                previous={i === 1 ? voicing('am-open') : null}
                reserveCueLane
                focusString={4}
                handedness={state.settings.handedness}
                className="w-full max-w-[9rem]"
              />
            </figure>
          ))}
        </div>
      ) : null}
      {playIt ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {step.kind === 'imitate' && vs.length === 1 ? (
            <button
              type="button"
              aria-haspopup="dialog"
              className={cx(QUIET_BUTTON, 'border border-brass/45 bg-night/50 text-sm')}
              onClick={() => actions.openPractice({ voicingId: vs[0]!.id })}
            >
              <Glyph name="practice" className="size-4 text-amber" /> Practise {vs[0]!.displayName}
            </button>
          ) : null}
          {step.kind === 'imitate'
            ? pairs.map(([a, b]) => (
                <button
                  key={`p-${a.id}-${b.id}`}
                  type="button"
                  aria-haspopup="dialog"
                  className={cx(QUIET_BUTTON, 'border border-brass/45 bg-night/50 text-sm')}
                  onClick={() =>
                    actions.openPractice({
                      voicingId: b.id,
                      fromVoicingId: a.id,
                    })
                  }
                >
                  <Glyph name="practice" className="size-4 text-amber" /> Practise {a.displayName} to {b.displayName}
                </button>
              ))
            : null}
          <button
            type="button"
            aria-pressed={played}
            onClick={onPlayed}
            className={cx(
              QUIET_BUTTON,
              'border text-sm',
              played ? 'border-ivory bg-ivory/15' : 'border-brass/45 bg-night/50',
            )}
          >
            {played ? 'Played' : 'I played it'}
          </button>
          <span aria-live="polite" className="text-[12px] text-ivory-dim">
            {played ? 'Noted. Move on whenever you are ready.' : ''}
          </span>
        </div>
      ) : null}
      {easier.length > 0 ? (
        <div className="flex flex-col gap-1.5 rounded-xl border border-brass/25 bg-night/60 p-2">
          <p className="text-[13px] font-semibold text-ivory">
            If a shape feels like too much, an easier shape is here:
          </p>
          <ul aria-label="Easier shapes" className="flex flex-col gap-1.5">
            {easier.map((v) => (
              <li key={v.id} className="flex items-center gap-2">
                <FretboardDiagram
                  voicing={v}
                  size="mini"
                  handedness={state.settings.handedness}
                  className="w-10 shrink-0"
                />
                <span className="min-w-0 flex-1 text-[13px] text-ivory">
                  <span className="font-semibold">{v.displayName}</span>
                  {v.description ? ` — ${v.description}` : ''}
                </span>
                <button
                  type="button"
                  className={SMALL_ACTION}
                  aria-label={`Hear easier shape ${v.displayName}`}
                  onClick={() => sound.hear(v.id)}
                >
                  Hear
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {isOpenStringsStep(exercise, step) && stepIndex === 0 ? (
        <p className="text-[12px] text-ivory-dim">The lyre in the arch has the same six open strings as your guitar.</p>
      ) : null}
    </div>
  );
}

/**
 * One discovery as its own small place (state.lesson). The location's island fills the scene with musical objects to
 * touch (lanterns, flowers, stars, stones); the step trail walks hear → imitate → choose → apply using the lesson's
 * own words; the wooden neck shows the exact fingers and plays each string. Completion is self-reported ("Got it"),
 * a choice (any answer), or a saved phrase, never detected. Completing again changes nothing (idempotent).
 */
export function DiscoveryScene(): ReactElement | null {
  const { state } = useApp();
  const lesson = state.lesson;
  const exercise = lesson ? getExercise(lesson.id) : undefined;
  if (!lesson || !exercise) return null;
  return <DiscoveryPlace key={exercise.id} exercise={exercise} />;
}

function DiscoveryPlace({ exercise }: { exercise: Exercise }): ReactElement {
  const { state, actions } = useApp();
  const wide = useMediaQuery(DISCOVERY_WIDE_QUERY);
  const spec = islandFor(exercise.id);
  const stepIndex = Math.min(state.lesson?.stepIndex ?? 0, exercise.steps.length - 1);
  const step = exercise.steps[stepIndex]!;
  const choice = state.lesson?.choice ?? null;
  const sound = useDiscoverySound(defaultShown(exercise, step, choice));
  const { played, mark } = usePlayedSteps();
  const [easierBass, setEasierBass] = useState(false);
  const [note, setNote] = useState<{
    message: string;
    stepIndex: number;
  } | null>(null);
  const [justCompleted, setJustCompleted] = useState(false);
  const doneAt = completedAt(state.progress.exercises, exercise.id);
  const completed = doneAt !== null;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef(stepIndex);
  const titleId = useId();
  const stepId = useId();
  const isLast = stepIndex >= exercise.steps.length - 1;
  const phrase = exercise.successMode === 'phrase-saved';

  // Focus the title when the place opens, the step heading when the step changes; reset what the neck shows.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  useEffect(() => {
    if (lastStep.current === stepIndex) return;
    lastStep.current = stepIndex;
    sound.setShown(defaultShown(exercise, step, choice));
    setNote(null);
    stepRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex]);
  // An easier D/F# swaps the shape on the neck too.
  useEffect(() => {
    if (exercise.id !== 'd6-bass-motion') return;
    const map = (id: string | null) =>
      id === 'dfs-full' && easierBass ? 'dfs-partial' : id === 'dfs-partial' && !easierBass ? 'dfs-full' : id;
    const next = { id: map(sound.shown.id)!, to: map(sound.shown.to) };
    if (next.id !== sound.shown.id || next.to !== sound.shown.to) sound.setShown(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [easierBass]);

  const goTo = (i: number): void => {
    setJustCompleted(false);
    actions.lessonGoTo(i);
  };
  const choose = (id: string): void => {
    actions.lessonChoose(id);
    sound.show(id);
    if (exercise.successMode === 'choice' && !completed) {
      void actions.completeLesson().then(() => setJustCompleted(true));
    }
  };
  const finish = async (): Promise<void> => {
    const unmet = unmetRequirement(exercise, state);
    if (unmet) {
      setNote(unmet);
      return;
    }
    await actions.completeLesson();
    setJustCompleted(true);
  };

  const stageSpan = spec.crop[1] - spec.crop[0];
  // Wide: as large as the height allows. Narrow: the island bleeds past the screen edges (its rim is scenery only; every
  // object and hotspot stays inside), so the objects are large enough to touch.
  const stageStyle: CSSProperties = wide
    ? { width: `min(100%, calc((100dvh - 21rem) * ${600 / stageSpan}))` }
    : { width: '124%', marginLeft: '-12%', marginRight: '-12%' };
  const Stage = LOCATION_STAGES[exercise.id];
  const stageProps = {
    exercise,
    step,
    stepIndex,
    spec,
    sound,
    choice,
    completed,
    reducedMotion: state.reducedMotion,
    stageStyle,
    easierBass,
    onEasierBass: setEasierBass,
  };
  const neckStep = !phrase && step.voicingIds.length > 0;
  const focusString = step.focusString;

  const title = (
    <div className="flex flex-col gap-1 px-4 pt-1">
      <p className="font-display text-base italic leading-none text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]">
        Discovery {exercise.order} of {EXERCISES.length} · {spec.place}
      </p>
      <h1
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className={cx(
          DISPLAY_TITLE,
          'text-[1.9rem] leading-[1.05] [text-shadow:0_2px_12px_rgb(7_13_24)] focus:outline-none',
          wide && 'text-[2.3rem]',
        )}
      >
        {exercise.title}
      </h1>
      {completed ? (
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-ivory" data-testid="discovery-completed">
          <svg aria-hidden="true" viewBox="-8 -8 16 16" className="size-3.5">
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse
                key={a}
                cx={0}
                cy={-3.6}
                rx={2.4}
                ry={3.6}
                className="fill-rose-light"
                transform={`rotate(${a})`}
              />
            ))}
            <circle r={1.6} className="fill-ivory" />
          </svg>
          Completed{doneAt ? ` on ${formatDate(doneAt)}` : ''}. Visit again any time.
        </p>
      ) : (
        <p className="max-w-prose text-[13px] leading-snug text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]">
          {exercise.objective}
        </p>
      )}
    </div>
  );

  const stage = phrase ? (
    <PhraseLoomStage
      exercise={exercise}
      stepIndex={stepIndex}
      spec={spec}
      sound={sound}
      reducedMotion={state.reducedMotion}
      stageStyle={stageStyle}
    />
  ) : Stage ? (
    <Stage {...stageProps} />
  ) : null;

  const finishArea = (() => {
    if (justCompleted && completed) {
      return (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl border border-ivory/40 bg-ivory/10 p-3 lively:animate-bloom"
          data-testid="discovery-bloom"
        >
          <p className="font-display text-xl leading-tight font-semibold text-ivory">
            Discovery complete: {exercise.title}.
          </p>
          <p className="text-[13px] text-ivory">{GROWTH_LINE[spec.marker.kind]}</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => actions.closeLesson()}>
              Back to the atlas
            </button>
            <button
              type="button"
              className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
              onClick={() => goTo(0)}
            >
              Go through it again
            </button>
          </div>
        </div>
      );
    }
    if (!isLast) return null;
    if (exercise.successMode === 'self-report') {
      return (
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] text-ivory-dim">
            <span className="font-semibold text-ivory">To finish: </span>
            {exercise.completionEvidence} Harmonia does not listen to chords; this is your own report.
          </p>
        </div>
      );
    }
    return (
      <p className="text-[13px] text-ivory-dim">
        <span className="font-semibold text-ivory">To finish: </span>
        {exercise.completionEvidence}
      </p>
    );
  })();

  const finishLabel = exercise.successMode === 'self-report' ? 'Got it' : 'Finish';

  const panel = (
    <section
      aria-labelledby={stepId}
      className={cx(GLASS_PANEL, 'relative z-10 flex flex-col gap-3 p-3 min-[400px]:p-4')}
      data-testid="discovery-panel"
    >
      <StepTrail exercise={exercise} stepIndex={stepIndex} onGo={goTo} />
      <div className="flex flex-col gap-1">
        <h2
          id={stepId}
          ref={stepRef}
          tabIndex={-1}
          className="flex flex-wrap items-baseline gap-x-2 focus:outline-none"
        >
          <span className="text-[13px] font-semibold tracking-wide text-ivory-dim uppercase">
            Step {stepIndex + 1} of {exercise.steps.length}
          </span>
          <span className="font-display text-xl leading-none font-semibold text-ivory">
            {STEP_KIND_LABEL[step.kind]}
          </span>
        </h2>
        <p className="text-[15px] leading-snug text-ivory" data-testid="step-prompt">
          {step.prompt}
        </p>
      </div>
      {phrase ? (
        <PhraseLoomControls exercise={exercise} stepIndex={stepIndex} sound={sound} />
      ) : step.kind === 'choose' ? (
        <ChoiceGroup exercise={exercise} step={step} choice={choice} onChoose={choose} sound={sound} />
      ) : (
        <StepControls
          exercise={exercise}
          step={step}
          stepIndex={stepIndex}
          sound={sound}
          played={played.has(stepIndex)}
          onPlayed={() => mark(stepIndex)}
        />
      )}
      {neckStep ? (
        <DiscoveryNeck
          sound={sound}
          focusString={focusString}
          height={wide ? 250 : 210}
          maxLane={wide ? 64 : undefined}
        />
      ) : null}
      {finishArea}
      {note ? (
        <div
          role="status"
          className="flex flex-col items-start gap-1.5 rounded-xl border border-brass/40 bg-night/70 p-2.5 text-[13px] text-ivory"
        >
          <p>{note.message}</p>
          {note.stepIndex >= 0 ? (
            <button
              type="button"
              className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
              onClick={() => goTo(note.stepIndex)}
            >
              Go to step {note.stepIndex + 1}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
          onClick={() => goTo(stepIndex - 1)}
          disabled={stepIndex === 0}
        >
          <Glyph name="back" className="size-4 text-amber" /> Back
        </button>
        {isLast ? (
          <button
            type="button"
            className={cx(BRASS_BUTTON, 'px-5')}
            onClick={() => void finish()}
            data-testid="discovery-finish"
          >
            {finishLabel}
          </button>
        ) : (
          <button type="button" className={cx(BRASS_BUTTON, 'px-5')} onClick={() => goTo(stepIndex + 1)}>
            Next
          </button>
        )}
      </div>
      {exercise.hints.length > 0 ? (
        <details className="group rounded-xl border border-brass/25 bg-night/50 px-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ivory [&::-webkit-details-marker]:hidden">
            <Glyph name="legend" className="size-4 text-amber" />
            Hints
          </summary>
          <ul className="list-disc pb-3 pl-5 text-[13px] text-ivory">
            {exercise.hints.map((h) => (
              <li key={h} className="py-0.5">
                {h}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );

  return (
    <div
      className="relative isolate h-full min-h-0 overflow-hidden text-ivory"
      style={atmosphereStyle(spec.atmosphere) as CSSProperties}
      data-testid="discovery-scene"
      data-discovery={exercise.id}
      data-step={stepIndex}
    >
      <DiscoveryBackdrop spec={spec} />
      {wide ? (
        <div className="relative flex h-full flex-col">
          <SceneTopBar title={spec.place} />
          <main
            aria-labelledby={titleId}
            className="mx-auto grid min-h-0 w-full max-w-[110rem] flex-1 grid-cols-[minmax(0,1fr)_minmax(24rem,31rem)] gap-6 px-6 pb-4"
          >
            <div className="flex min-h-0 flex-col gap-3 overflow-x-hidden overflow-y-auto overscroll-contain">
              {title}
              <div className="flex flex-1 flex-col justify-center px-2 pb-2">{stage}</div>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain py-2 pr-1">{panel}</div>
          </main>
        </div>
      ) : (
        <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain">
          <SceneTopBar title={spec.place} />
          <main aria-labelledby={titleId} className="relative flex flex-col">
            {title}
            <div className="relative mt-1 px-2">{stage}</div>
            <div className="relative mx-auto w-full max-w-xl px-2 pt-2 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
              {panel}
            </div>
          </main>
        </div>
      )}
      <PaperGrain />
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

/** Exposed for tests. */
export const DISCOVERY_ISLANDS = ISLANDS;
