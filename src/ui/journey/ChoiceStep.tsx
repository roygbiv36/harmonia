import { useId } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { Exercise } from '../../catalog';
import type { Voicing } from '../../domain';
import { Button, FretboardDiagram } from '../components';
import { CHOICE_INPUT, CHOICE_ROW, MUTED_TEXT } from './classes';

export interface ChoiceStepProps {
  exercise: Exercise;
  voicings: Voicing[];
}

/**
 * A "choose" step: the voicings as radio choices (any answer is accepted), each with its own
 * "Hear" button next to it. Choosing never plays sound by itself; the learner listens on purpose.
 */
export function ChoiceStep({ exercise, voicings }: ChoiceStepProps): ReactElement {
  const { state, actions } = useApp();
  const name = useId();
  const choice = state.lesson?.choice ?? null;
  const chosen = voicings.find((v) => v.id === choice) ?? null;
  const homeQuestion = exercise.successMode === 'choice';
  const { handedness } = state.settings;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-base font-bold text-ink">
        {homeQuestion ? 'Which feels like home to you?' : 'Your choice'}
      </legend>
      <p className={MUTED_TEXT}>There is no wrong answer.</p>
      <ul className="flex flex-col gap-2">
        {voicings.map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas p-1">
            <label className={`${CHOICE_ROW} flex-1`}>
              <input
                type="radio"
                name={name}
                value={v.id}
                checked={choice === v.id}
                onChange={() => actions.lessonChoose(v.id)}
                className={CHOICE_INPUT}
              />
              <FretboardDiagram voicing={v} size="mini" handedness={handedness} className="w-10" />
              <span className="font-semibold">{v.displayName}</span>
            </label>
            <Button variant="quiet" onClick={() => void actions.playVoicing(v.id)} aria-label={`Hear ${v.displayName}`}>
              <span aria-hidden="true">▶</span> Hear
            </Button>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="min-h-6 text-sm text-ink">
        {chosen
          ? `You chose ${chosen.displayName}. ${homeQuestion ? 'Any answer completes this discovery.' : 'You can change your mind at any time.'}`
          : ''}
      </p>
    </fieldset>
  );
}
