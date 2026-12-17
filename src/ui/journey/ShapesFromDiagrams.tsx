import { useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { Voicing } from '../../domain';
import { Button, FretboardDiagram, cx } from '../components';
import { BUTTON_ROW, CHOICE_INPUT, CHOICE_ROW, DIAGRAM_GRID_ITEM, diagramGridClass } from './classes';

export interface ShapesFromDiagramsProps {
  /** The shapes in order (repeats allowed). */
  voicings: Voicing[];
  /** Plays the shapes as a phrase; the "Play phrase" button is shown only when given. */
  onPlay?: () => void;
  /** Text of the play button (default "Play phrase"). */
  playLabel?: string;
  /** Accessible name of the list of diagrams (default "Your phrase, shape by shape"). */
  label?: string;
}

/**
 * Large diagrams of a phrase to play from, with "Hide chord names" (on by default) so the learner can
 * reproduce a sequence without reading the chord names (PRODUCT.md success criterion). While names are
 * hidden, the visible titles, the diagrams' accessible names and their per-string lists say only
 * "Shape N of M". Diagrams stack one per row on narrow screens and sit side by side when wide.
 */
export function ShapesFromDiagrams({
  voicings,
  onPlay,
  playLabel = 'Play phrase',
  label = 'Your phrase, shape by shape',
}: ShapesFromDiagramsProps): ReactElement | null {
  const { state } = useApp();
  const [hideNames, setHideNames] = useState(true);
  const { handedness, showPitchNames, showStringLabels } = state.settings;
  if (voicings.length === 0) return null;
  const total = voicings.length;
  return (
    <div className="@container flex flex-col gap-3">
      <label className={CHOICE_ROW}>
        <input
          type="checkbox"
          checked={hideNames}
          onChange={(e) => setHideNames(e.currentTarget.checked)}
          className={CHOICE_INPUT}
        />
        Hide chord names
      </label>
      <ol aria-label={label} className={diagramGridClass(total)}>
        {voicings.map((v, i) => (
          <li key={`${v.id}-${i}`} className={cx(DIAGRAM_GRID_ITEM, 'row-span-2')}>
            <p className="self-end text-center text-lg font-bold text-ink">
              {hideNames ? `Shape ${i + 1}` : v.displayName}
            </p>
            <FretboardDiagram
              voicing={v}
              handedness={handedness}
              showPitchNames={showPitchNames}
              showStringLabels={showStringLabels}
              title={hideNames ? `Shape ${i + 1} of ${total}` : `${v.displayName} chord diagram, shape ${i + 1} of ${total}`}
              listLabel={hideNames ? `Shape ${i + 1} of ${total}, string by string, low E first` : undefined}
            />
          </li>
        ))}
      </ol>
      {onPlay ? (
        <div className={BUTTON_ROW}>
          <Button onClick={onPlay}>
            <span aria-hidden="true">▶</span> {playLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
