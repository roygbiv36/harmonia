import type { ReactElement } from 'react';
import { useApp, useOrientation } from '../../app';
import type { LessonStep } from '../../catalog';
import type { Voicing } from '../../domain';
import { Button, FretboardDiagram, cx } from '../components';
import { BUTTON_ROW, DIAGRAM_GRID_ITEM, diagramGridClass } from './classes';
import { adjacentPairs, highlightsTransitions } from './journeyModel';

export interface StepDiagramsProps {
  step: LessonStep;
  voicings: Voicing[];
}

/**
 * The diagrams for a lesson step, each with a "Hear" button. Path-like steps (listen / compare /
 * imitate / apply with several shapes) highlight what changed from the previous diagram and offer
 * an A/B compare for each consecutive pair.
 *
 * A single shape follows the device orientation. Several shapes stay portrait and stack one per row
 * on narrow screens (so labels stay legible), two or three per row when the column is wide; every
 * diagram of a multi-shape step reserves the cue lane so titles, diagrams and buttons line up.
 */
export function StepDiagrams({ step, voicings }: StepDiagramsProps): ReactElement | null {
  const { state, actions } = useApp();
  const orientation = useOrientation();
  const { handedness, showPitchNames, showStringLabels } = state.settings;
  if (voicings.length === 0) return null;
  const path = highlightsTransitions(step);
  const pairs = step.kind === 'choose' ? [] : adjacentPairs(voicings);
  const single = voicings.length === 1;

  return (
    <div className="@container flex flex-col gap-4">
      <ul
        aria-label="Shapes in this step"
        className={single ? 'mx-auto grid w-full max-w-xs grid-cols-1 gap-2' : diagramGridClass(voicings.length)}
      >
        {voicings.map((v, i) => {
          const previous = path && i > 0 ? voicings[i - 1]! : null;
          return (
            <li
              key={`${v.id}-${i}`}
              className={single ? 'flex min-w-0 flex-col items-center gap-2' : cx(DIAGRAM_GRID_ITEM, 'row-span-3')}
            >
              <p className={cx('text-center text-lg font-bold text-ink', !single && 'self-end')}>
                {previous ? <span className="sr-only">Then</span> : null} {v.displayName}
              </p>
              <FretboardDiagram
                voicing={v}
                previous={previous}
                orientation={single ? orientation : 'portrait'}
                handedness={handedness}
                showPitchNames={showPitchNames}
                showStringLabels={showStringLabels}
                focusString={step.focusString}
                reserveCueLane={!single}
                title={previous ? `${v.displayName} chord diagram, changes from ${previous.displayName} highlighted` : undefined}
              />
              <Button onClick={() => void actions.playVoicing(v.id)}>
                <span aria-hidden="true">▶</span> Hear {v.displayName}
              </Button>
            </li>
          );
        })}
      </ul>
      {pairs.length > 0 ? (
        <div className={BUTTON_ROW}>
          {pairs.map(([a, b], i) => (
            <Button
              key={`${a.id}-${b.id}-${i}`}
              variant={step.kind === 'compare' ? 'primary' : 'secondary'}
              onClick={() => void actions.compare(a.id, b.id)}
            >
              Compare {a.displayName} and {b.displayName}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
