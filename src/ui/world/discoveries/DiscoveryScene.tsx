import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { useApp } from '../../../app';
import { EXERCISES, getExercise } from '../../../catalog';
import type { Exercise, LessonStep } from '../../../catalog';
import { FretboardDiagram, cx } from '../../components';
import { SceneTopBar } from '../../shell';
import { useShell } from '../../shell/ShellContext';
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
  stepEasierShapes,
  stepText,
  unmetRequirement,
  voicingsFor,
} from './journeyModel';
import { DiscoveryListenStrip } from './DiscoveryListenStrip';
import { listeningForText } from './listenModel';
import { LOCATION_STAGES, choiceCopy } from './locations';
import { PhraseLoomControls, PhraseLoomStage } from './PhraseLoom';
import { SMALL_ACTION, useDiscoverySound, usePlayedSteps, voicing } from './stage';
import type { DiscoverySound, Shown } from './stage';
import { useDiscoveryListening } from './useDiscoveryListening';
export type { DiscoverySound };

/** Desktops and landscape tablets: the location on the left, the step and the neck on the right. */
export const DISCOVERY_WIDE_QUERY = '(min-width: 1024px) and (min-height: 600px)';
/** Short landscape screens (phones on their side): the location beside the panel, the page scrolls. */
export const DISCOVERY_SPLIT_QUERY = '(orientation: landscape) and (min-width: 640px)';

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

/** Hear-the-contrast, practice and "I played it" controls for listen / compare / imitate / apply steps. */
function StepControls({
  exercise,
  step,
  sound,
  played,
  onPlayed,
  heard = false,
}: {
  exercise: Exercise;
  step: LessonStep;
  sound: DiscoverySound;
  played: boolean;
  onPlayed: () => void;
  /** The step was heard in full by listening (detected), not only self-reported. */
  heard?: boolean;
}) {
  const { actions, state } = useApp();
  const vs = voicingsFor(step.voicingIds);
  const pairs = step.kind === 'choose' ? [] : adjacentPairs(vs);
  const playIt = step.kind === 'imitate' || step.kind === 'apply';
  // Bass motion swaps its easier D/F# into the scene itself (the switch under the stones), so it is not offered twice.
  const easier = step.kind === 'imitate' && exercise.id !== 'd6-bass-motion' ? stepEasierShapes(exercise, vs) : [];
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
      {playIt ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {step.kind === 'imitate' && vs.length === 1 ? (
            <button
              type="button"
              aria-haspopup="dialog"
              className={cx(QUIET_BUTTON, 'border border-brass/45 bg-night/50 text-sm')}
              onClick={() => actions.openPractice({ voicingId: vs[0]!.id })}
            >
              <Glyph name="practice" className="size-4 text-amber" /> Practice {vs[0]!.displayName}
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
                  <Glyph name="practice" className="size-4 text-amber" /> Practice {a.displayName} to {b.displayName}
                </button>
              ))
            : null}
          {heard ? (
            <span
              className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-ivory bg-ivory/15 px-3 text-sm font-semibold text-ivory"
              data-testid="step-heard"
            >
              <Glyph name="listen" className="size-4 text-amber" /> Heard by Harmonia
            </span>
          ) : (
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
          )}
          <span aria-live="polite" className="text-[12px] text-ivory-dim">
            {heard ? '' : played ? 'Noted. Move on whenever you are ready.' : ''}
          </span>
        </div>
      ) : null}
      {easier.length > 0 ? (
        <div className="flex flex-col gap-1.5 rounded-xl border border-brass/25 bg-night/60 p-2">
          <p className="text-[13px] font-semibold text-ivory">
            Too much? Try an easier shape:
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
    </div>
  );
}

/**
 * One discovery as its own small place (state.lesson). The location's island fills the scene with musical objects to
 * touch (lanterns, flowers, stars, stones); the step trail walks hear → imitate → choose → apply using the lesson's
 * own words; the wooden neck shows the exact fingers and plays each string. With listening on (ADR 0016) the place
 * hears the learner's guitar: heard objects stay lit, a step heard in full moves on, a heard option is chosen, and the
 * last step heard completes with detected evidence. Without it, completion is self-reported ("Got it"), a choice (any
 * answer), or a saved phrase. Completing again changes nothing (idempotent).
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
  // Opened from the world (G1), the finish returns there; opened from the atlas, to the atlas.
  const shellBack = useShell().back;
  const fromWorld = Boolean(shellBack && !/Journey$/.test(shellBack.label));
  const wide = useMediaQuery(DISCOVERY_WIDE_QUERY);
  const split = useMediaQuery(DISCOVERY_SPLIT_QUERY) && !wide;
  const short = useMediaQuery('(max-height: 760px)');
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const spec = islandFor(exercise.id);
  const stepIndex = Math.min(state.lesson?.stepIndex ?? 0, exercise.steps.length - 1);
  const step = exercise.steps[stepIndex]!;
  const choice = state.lesson?.choice ?? null;
  const sound = useDiscoverySound(defaultShown(exercise, step, choice));
  const { played, mark } = usePlayedSteps();
  // Steps heard in full by listening (detected evidence), separate from "I played it" (self-reported).
  const heardSteps = usePlayedSteps();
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
    setMoreOpen(false);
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
  const choose = (id: string, evidence: 'self-report' | 'detected' = 'self-report'): void => {
    actions.lessonChoose(id);
    sound.show(id);
    if (exercise.successMode === 'choice' && !completed) {
      void actions.completeLesson({ evidence }).then(() => setJustCompleted(true));
    }
  };
  /** The last step was heard in full: complete with detected evidence (requirements still apply). */
  const finishByEar = async (): Promise<void> => {
    const unmet = unmetRequirement(exercise, state);
    if (unmet) {
      setNote(unmet);
      return;
    }
    await actions.completeLesson({ evidence: 'detected' });
    setJustCompleted(true);
  };
  const listening = useDiscoveryListening({
    exercise,
    stepIndex,
    easierBass,
    sound,
    isLast,
    onChoose: (id) => choose(id, 'detected'),
    onStepHeard: () => heardSteps.mark(stepIndex),
    goTo,
    onFinishByEar: () => void finishByEar(),
  });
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
  // Content that sits under the island inside the stage column (the playable open strings, the easier D/F# switch).
  const belowRem =
    exercise.id === 'd1-first-sound' && (step.voicingIds.length === 0 || stepIndex === 3)
      ? 7
      : exercise.id === 'd6-bass-motion' && step.voicingIds.includes('dfs-full')
        ? 4.5
        : 0;
  // Wide: as large as the height allows, so the stage column never scrolls. Short landscape: beside the panel, inside
  // the viewport height. Narrow: the island bleeds past the screen edges (its rim is scenery only; every object and
  // hotspot stays inside), so the objects are large enough to touch, up to a tablet-friendly size.
  const stageStyle: CSSProperties = wide
    ? { width: `min(100%, calc((100dvh - ${15.5 + belowRem}rem) * ${600 / stageSpan}))` }
    : split
      ? { width: `min(100%, calc((100dvh - ${7.5 + belowRem}rem) * ${600 / stageSpan}))` }
      : { width: 'min(124%, 46rem)', flexShrink: 0 };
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
  const text = stepText(exercise, stepIndex);

  const title = (
    <div className="flex flex-col gap-0.5 px-4 pt-1">
      <p className="font-display text-base italic leading-none text-ivory-dim [text-shadow:0_0_2px_rgb(7_13_24),0_1px_8px_rgb(7_13_24)]">
        Discovery {exercise.order} of {EXERCISES.length} · {spec.place}
      </p>
      <h1
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className={cx(
          DISPLAY_TITLE,
          'text-[1.9rem] leading-[1.05] [text-shadow:0_0_3px_rgb(7_13_24),0_2px_12px_rgb(7_13_24)] focus:outline-none',
          wide && 'text-[2.3rem]',
          split && 'text-[1.6rem]',
        )}
      >
        {exercise.title}
      </h1>
      {completed ? (
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-ivory" data-testid="discovery-completed">
          <svg aria-hidden="true" viewBox="-8 -8 16 16" className="size-3.5">
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx={0} cy={-3.6} rx={2.4} ry={3.6} className="fill-ivory" transform={`rotate(${a})`} />
            ))}
            <circle r={1.6} className="fill-brass" />
          </svg>
          Completed{doneAt ? ` on ${formatDate(doneAt)}` : ''}
        </p>
      ) : null}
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
            <button
              type="button"
              className={cx(BRASS_BUTTON, 'text-sm')}
              onClick={() => (fromWorld && shellBack ? shellBack.onBack() : actions.closeLesson())}
            >
              {fromWorld && shellBack ? shellBack.label : 'Back to the atlas'}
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
    if (!isLast || exercise.successMode !== 'self-report') return null;
    return (
      <p className="text-[13px] text-ivory-dim">
        {listening.live
          ? 'Play it and Harmonia finishes when it hears it. Or choose Got it; that is your own report.'
          : 'Played it? Choose Got it; this is your own report. Harmonia listens only when you choose Listen to my guitar.'}
      </p>
    );
  })();

  const finishLabel = exercise.successMode === 'self-report' ? 'Got it' : 'Finish';

  const panel = (
    <section
      aria-labelledby={stepId}
      className={cx(GLASS_PANEL, 'relative z-10 flex flex-col gap-2.5 p-3 min-[400px]:p-4')}
      data-testid="discovery-panel"
    >
      <StepTrail exercise={exercise} stepIndex={stepIndex} onGo={goTo} />
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h2
            id={stepId}
            ref={stepRef}
            tabIndex={-1}
            aria-label={`Step ${stepIndex + 1} of ${exercise.steps.length}: ${STEP_KIND_LABEL[step.kind]}`}
            className="font-display text-[1.35rem] leading-none font-semibold text-ivory focus:outline-none"
          >
            {STEP_KIND_LABEL[step.kind]}
          </h2>
          {text.more ? (
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-controls={moreId}
              aria-label={moreOpen ? 'Less about this step' : 'More about this step'}
              onClick={() => setMoreOpen((o) => !o)}
              className={cx(QUIET_BUTTON, '-my-1 -mr-2 text-[13px] text-ivory-dim')}
            >
              {moreOpen ? 'Less' : 'More'}
              <svg aria-hidden="true" viewBox="0 0 12 12" className={cx('size-3', moreOpen && 'rotate-180')}>
                <path d="M2 4.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
              </svg>
            </button>
          ) : null}
        </div>
        {text.cue ? (
          <p className="text-[15px] leading-snug text-ivory" data-testid="step-prompt">
            {text.cue}
          </p>
        ) : null}
        {text.more ? (
          <p id={moreId} hidden={!moreOpen} className="text-[14px] leading-snug text-ivory-dim" data-testid="step-more">
            {text.more}
          </p>
        ) : null}
      </div>
      <DiscoveryListenStrip
        live={listening.live}
        line={listening.line}
        listeningFor={listeningForText(exercise, stepIndex, easierBass)}
      />
      {phrase ? (
        <PhraseLoomControls exercise={exercise} stepIndex={stepIndex} sound={sound} />
      ) : step.kind === 'choose' ? (
        <ChoiceGroup exercise={exercise} step={step} choice={choice} onChoose={choose} sound={sound} />
      ) : (
        <StepControls
          exercise={exercise}
          step={step}
          sound={sound}
          played={played.has(stepIndex)}
          onPlayed={() => mark(stepIndex)}
          heard={heardSteps.played.has(stepIndex)}
        />
      )}
      {neckStep ? (
        <DiscoveryNeck
          sound={sound}
          focusString={focusString}
          height={wide ? (short ? 190 : 230) : split ? 190 : 210}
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
      <details className="group rounded-xl border border-brass/25 bg-night/50 px-3" data-testid="discovery-about">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ivory [&::-webkit-details-marker]:hidden">
          <Glyph name="legend" className="size-4 text-amber" />
          About this place
          <svg aria-hidden="true" viewBox="0 0 12 12" className="ml-auto size-3 text-ivory-dim group-open:rotate-180">
            <path d="M2 4.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
          </svg>
        </summary>
        <div className="flex flex-col gap-2 pb-3 text-[13px] leading-snug text-ivory">
          <p>{exercise.objective}</p>
          <p className="text-ivory-dim">
            <span className="font-semibold text-ivory">To finish: </span>
            {exercise.completionEvidence}
          </p>
          {exercise.hints.length > 0 ? (
            <>
              <h3 className="font-semibold">Hints</h3>
              <ul className="list-disc pl-5">
                {exercise.hints.map((h) => (
                  <li key={h} className="py-0.5">
                    {h}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </details>
    </section>
  );

  return (
    <div
      className="relative isolate h-full min-h-0 overflow-hidden text-ivory"
      style={atmosphereStyle(spec.atmosphere) as CSSProperties}
      data-testid="discovery-scene"
      data-discovery={exercise.id}
      data-step={stepIndex}
      data-layout={wide ? 'wide' : split ? 'split' : 'narrow'}
    >
      <DiscoveryBackdrop spec={spec} />
      {wide ? (
        <div className="relative flex h-full flex-col">
          <SceneTopBar title={spec.place} />
          <main
            aria-labelledby={titleId}
            className="mx-auto grid min-h-0 w-full max-w-[110rem] flex-1 grid-cols-[minmax(0,1fr)_minmax(24rem,31rem)] gap-6 px-6 pb-4"
          >
            {/* Sized from the viewport height so it never needs to scroll; only the island's decorative rim and roots
                run past the bottom, so they are clipped rather than scrolled to. */}
            <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
              {title}
              <div className="flex flex-1 flex-col justify-center px-2 pb-2">{stage}</div>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain py-2 pr-1">{panel}</div>
          </main>
        </div>
      ) : split ? (
        <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain">
          <SceneTopBar title={spec.place} />
          <main
            aria-labelledby={titleId}
            className="grid w-full grid-cols-[minmax(0,1.15fr)_minmax(18rem,1fr)] items-start gap-3 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]"
          >
            <div className="sticky top-0 flex flex-col gap-1">
              {title}
              <div className="flex flex-col items-center px-1">{stage}</div>
            </div>
            <div className="py-1">{panel}</div>
          </main>
        </div>
      ) : (
        <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain">
          <SceneTopBar title={spec.place} />
          <main aria-labelledby={titleId} className="relative flex flex-col">
            {title}
            <div className="relative mt-1 flex justify-center px-2">{stage}</div>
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
