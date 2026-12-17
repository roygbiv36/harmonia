import { useId, useState } from 'react';
import type { CSSProperties, FormEvent, ReactElement } from 'react';
import { defaultPhraseName, useApp, useDraftEntries } from '../../../app';
import type { Exercise } from '../../../catalog';
import { MIN_PHRASE_LENGTH } from '../../../practice/progress';
import { FretboardDiagram, cx } from '../../components';
import type { IslandSpec } from '../atlas/atlasModel';
import { BRASS_BUTTON, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { completedAt, phrasePalette, phraseLengthHint, phraseStepRole, sameEntries, voicingsFor } from './journeyModel';
import { Hotspot, IslandStage, ObjectButton, ObjectColumn, SCENE_CHIP, SMALL_ACTION, SoundGlow } from './stage';
import type { DiscoverySound } from './stage';

/** Hooks on the loom's wire (island artboard units; mirrors ISLAND_ANCHORS[7].hooks). */
const HOOKS = [
  [186, 220],
  [262, 228],
  [338, 228],
  [414, 220],
] as const;

/** The original example phrase of the discovery's first step (one possible phrase, not a model). */
function examplePhrase(exercise: Exercise): string[] {
  return exercise.steps[0]?.voicingIds ?? [];
}

/** Lanterns hang larger than the hook spacing suggests, so their names can be read and touched on a phone. */
const LOOM_SCALE = 1.5;
/** Center of a scaled lantern's body (it hangs from its hook). */
const loomCenter = ([x, y]: readonly [number, number]): [number, number] => [x, y + 30 * LOOM_SCALE];

function LoomLantern({
  x,
  y,
  on,
  ghost,
  reducedMotion,
}: {
  x: number;
  y: number;
  on: boolean;
  ghost: boolean;
  reducedMotion: boolean;
}) {
  const top = y + 8;
  return (
    <g
      opacity={ghost ? 0.9 : 1}
      transform={`translate(${x} ${y}) scale(${LOOM_SCALE}) translate(${-x} ${-y})`}
    >
      <SoundGlow x={x} y={top + 22} r={34} on={on} reducedMotion={reducedMotion} />
      <path d={`M${x} ${y}v8`} className="stroke-[#b9955a]" strokeWidth={1} />
      <path d={`M${x - 12} ${top}h24l-3 -4h-18Z`} className="fill-[#2a1e16]" />
      <path
        d={`M${x - 13} ${top + 2}q-5 20 0 40h26q5 -20 0 -40Z`}
        className={on ? 'fill-amber' : ghost ? 'fill-night/70 stroke-ivory/60' : 'fill-[#f3d9a6]'}
        strokeWidth={ghost ? 1.2 : 0}
        strokeDasharray={ghost ? '3 3' : undefined}
      />
      <path d={`M${x - 11} ${top + 42}h22l-3 5h-16Z`} className="fill-[#2a1e16]" />
    </g>
  );
}

export interface PhraseLoomProps {
  exercise: Exercise;
  stepIndex: number;
  spec: IslandSpec;
  sound: DiscoverySound;
  reducedMotion: boolean;
  stageStyle?: CSSProperties;
}

/**
 * "Make a phrase": a brass loom whose wire holds up to four lanterns, one per shape of the learner's phrase (the app
 * draft). The example phrase hangs as ghost lanterns first (one possible phrase, said once, in the step's cue). Then the learner picks three or four
 * shapes, saves the phrase (saving a phrase of at least three shapes completes the discovery, in the app layer),
 * changes only the last shape, and plays it from the diagrams. The full phrase instrument is one tap away.
 */
export function PhraseLoomStage({
  exercise,
  stepIndex,
  spec,
  sound,
  reducedMotion,
  stageStyle,
}: PhraseLoomProps): ReactElement {
  const { state } = useApp();
  const entries = useDraftEntries();
  const role = phraseStepRole(exercise, stepIndex);
  const example = voicingsFor(examplePhrase(exercise));
  const playingIndex = state.playing.kind === 'progression' ? state.playing.entryIndex : null;
  const showExample = role === null;
  const hung = showExample
    ? example.map((v, i) => ({ key: `ex-${i}`, voicing: v, index: i }))
    : entries.slice(0, HOOKS.length).map((e, i) => ({ key: e.key, voicing: e.voicing, index: i }));
  const extra = showExample ? 0 : Math.max(0, entries.length - HOOKS.length);
  return (
    <IslandStage
      spec={spec}
      style={stageStyle}
      overlay={
        <g>
          {hung.map((h) => {
            const [x, y] = HOOKS[h.index]!;
            const on = (!showExample && playingIndex === h.index) || sound.soundingIds.has(h.voicing.id);
            return (
              <LoomLantern key={h.key} x={x} y={y} on={on} ghost={showExample} reducedMotion={reducedMotion} />
            );
          })}
          {!showExample && entries.length === 0
            ? HOOKS.map(([x, y]) => (
                <circle
                  key={x}
                  cx={x}
                  cy={y + 30 * LOOM_SCALE}
                  r={18}
                  fill="none"
                  className="stroke-ivory/35"
                  strokeWidth={1.2}
                  strokeDasharray="2 4"
                />
              ))
            : null}
        </g>
      }
    >
      {hung.map((h) => {
        const on = (!showExample && playingIndex === h.index) || sound.soundingIds.has(h.voicing.id);
        return (
          <ObjectColumn key={h.key} at={loomCenter(HOOKS[h.index]!)} hit={48}>
            <ObjectButton
              hit={48}
              compact
              name={h.voicing.displayName}
              before="Hear "
              after={`, ${showExample ? 'example' : 'your phrase'} position ${h.index + 1}`}
              sounding={on}
              heard={!showExample && sound.heardIds.has(h.voicing.id)}
              onClick={() => sound.hear(h.voicing.id)}
            />
          </ObjectColumn>
        );
      })}
      {extra > 0 ? (
        <Hotspot at={[470, 262]}>
          <span className={SCENE_CHIP}>+{extra} more</span>
        </Hotspot>
      ) : null}
    </IslandStage>
  );
}

/** One shape of the palette: the diagram and name are the "Hear" control, the small action adds or swaps it. */
function ShapeButton({
  id,
  name,
  action,
  onAction,
  onHear,
  handedness,
}: {
  id: string;
  name: string;
  action: string;
  onAction: () => void;
  onHear: () => void;
  handedness: 'left' | 'right';
}) {
  return (
    <li className="flex items-center gap-1 rounded-xl border border-brass/25 bg-night/60 p-1">
      <button
        type="button"
        aria-label={`Hear ${name}`}
        onClick={onHear}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1 text-left hover:bg-ivory/10 active:bg-ivory/15"
      >
        <FretboardDiagram
          voicing={voicingsFor([id])[0]!}
          size="mini"
          handedness={handedness}
          className="w-8 shrink-0"
        />
        <span className="min-w-0 font-display text-[17px] leading-none font-semibold text-ivory">{name}</span>
        <Glyph name="play" className="ml-auto size-3 shrink-0 text-amber" />
      </button>
      <button type="button" className={SMALL_ACTION} aria-label={`${action} ${name}`} onClick={onAction}>
        {action}
      </button>
    </li>
  );
}

/** Step controls of the phrase loom (pick, save, vary the ending, play from diagrams). */
export function PhraseLoomControls({
  exercise,
  stepIndex,
  sound,
}: {
  exercise: Exercise;
  stepIndex: number;
  sound: DiscoverySound;
}): ReactElement | null {
  const { state, actions } = useApp();
  const entries = useDraftEntries();
  const role = phraseStepRole(exercise, stepIndex);
  const [name, setName] = useState('');
  const [namesShown, setNamesShown] = useState(false);
  const inputId = useId();
  const handedness = state.settings.handedness;
  const palette = phrasePalette(exercise);
  const editing =
    state.editingSequenceId !== null ? state.savedSequences.find((s) => s.id === state.editingSequenceId) : undefined;
  const upToDate = editing !== undefined && sameEntries(editing.entries, state.draft.entries);
  const done = completedAt(state.progress.exercises, exercise.id) !== null;

  const playRow = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
        onClick={() => void actions.playDraft()}
        disabled={entries.length === 0}
      >
        <Glyph name="play" className="size-4 text-amber" /> Play phrase
      </button>
      <button
        type="button"
        className={cx(QUIET_BUTTON, 'text-sm text-ivory-dim')}
        onClick={() => actions.navigate('phrase')}
      >
        <Glyph name="phrase" className="size-4 text-amber" /> Open the phrase instrument
      </button>
    </div>
  );
  const status = (
    <p aria-live="polite" className="text-[13px] text-ivory">
      {upToDate && editing
        ? `Saved as “${editing.name}”.${done && entries.length >= MIN_PHRASE_LENGTH ? ' This discovery is complete.' : ''}`
        : entries.length < MIN_PHRASE_LENGTH
          ? `A saved phrase of at least ${MIN_PHRASE_LENGTH} shapes completes this discovery.`
          : 'Not saved yet.'}
    </p>
  );

  if (role === null) {
    return <p className="text-[13px] text-ivory-dim">Touch each lantern on the loom to hear it.</p>;
  }
  if (entries.length === 0 && role !== 'pick') {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-[13px] text-ivory">Your phrase is empty. Pick a few shapes first.</p>
        <button
          type="button"
          className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
          onClick={() => actions.lessonGoTo(exercise.steps.findIndex((s) => s.kind === 'choose'))}
        >
          Go to picking shapes
        </button>
      </div>
    );
  }
  switch (role) {
    case 'pick':
      return (
        <div className="flex flex-col gap-2">
          <p aria-live="polite" className="text-[13px] text-ivory">
            Your phrase: {entries.length === 0 ? 'empty' : entries.map((e) => e.voicing.displayName).join(', ')}.{' '}
            {phraseLengthHint(entries.length)}
          </p>
          <ul aria-label="Shapes to choose from" className="grid grid-cols-1 gap-1.5 min-[380px]:grid-cols-2">
            {palette.map((v) => (
              <ShapeButton
                key={v.id}
                id={v.id}
                name={v.displayName}
                action="Add"
                handedness={handedness}
                onHear={() => sound.hear(v.id)}
                onAction={() => actions.addToDraft(v.id)}
              />
            ))}
          </ul>
          {entries.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
                onClick={() => {
                  const last = state.draft.entries[state.draft.entries.length - 1];
                  if (last) actions.removeFromDraft(last.key);
                }}
              >
                Take down the last lantern
              </button>
              <button type="button" className={cx(QUIET_BUTTON, 'text-sm')} onClick={() => actions.newDraft()}>
                Start a new, empty phrase
              </button>
            </div>
          ) : null}
        </div>
      );
    case 'save':
      return (
        <div className="flex flex-col gap-2">
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              void actions.saveDraft(name.trim() || undefined);
            }}
          >
            <label htmlFor={inputId} className="text-[13px] font-semibold text-ivory">
              Name (optional)
            </label>
            <div className="flex flex-wrap gap-1.5">
              <input
                id={inputId}
                type="text"
                value={name}
                maxLength={80}
                placeholder={defaultPhraseName(state.draft.entries)}
                onChange={(e) => setName(e.currentTarget.value)}
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-brass/45 bg-night/80 px-3 text-ivory placeholder:text-ivory-dim/80"
              />
              <button type="submit" className={cx(BRASS_BUTTON, 'text-sm')}>
                Save phrase
              </button>
            </div>
          </form>
          {status}
          {playRow}
        </div>
      );
    case 'vary': {
      const last = entries[entries.length - 1];
      return (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-ivory">
            Your phrase ends on {last?.voicing.displayName}. Replace only the last shape:
          </p>
          <ul aria-label="Other endings" className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
            {palette
              .filter((v) => v.id !== last?.voicing.id)
              .map((v) => (
                <ShapeButton
                  key={v.id}
                  id={v.id}
                  name={v.displayName}
                  action="End on"
                  handedness={handedness}
                  onHear={() => sound.hear(v.id)}
                  onAction={() => {
                    const current = state.draft.entries[state.draft.entries.length - 1];
                    if (!current) return;
                    actions.removeFromDraft(current.key);
                    actions.addToDraft(v.id);
                  }}
                />
              ))}
          </ul>
          <div>
            <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => void actions.saveDraft()}>
              Save this version
            </button>
          </div>
          {status}
          {playRow}
        </div>
      );
    }
    case 'play-from-diagrams':
      return (
        <div className="flex flex-col gap-2">
          <ol aria-label="Your phrase as diagrams" className="flex flex-wrap gap-2">
            {entries.map((e, i) => (
              <li
                key={e.key}
                className="flex w-16 flex-col items-center gap-1 rounded-xl border border-brass/25 bg-night/60 p-1.5"
              >
                <FretboardDiagram voicing={e.voicing} size="mini" handedness={handedness} className="w-12" />
                <span className={cx('text-[12px] font-semibold', namesShown ? 'text-ivory' : 'sr-only')}>
                  {i + 1}. {e.voicing.displayName}
                </span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')}
              aria-pressed={namesShown}
              onClick={() => setNamesShown((x) => !x)}
            >
              {namesShown ? 'Hide names' : 'Show names'}
            </button>
          </div>
          {playRow}
        </div>
      );
  }
}
