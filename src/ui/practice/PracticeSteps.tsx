import type { ReactElement } from 'react';
import type { PracticePhase } from '../../practice';
import { cx } from '../components';

/** Visible practice steps, in order. 'feedback' and 'complete' both belong to the last step. */
export const PRACTICE_STEPS: readonly { label: string; phases: readonly PracticePhase[] }[] = [
  { label: 'Listen', phases: ['reference'] },
  { label: 'Get ready', phases: ['ready'] },
  { label: 'Play', phases: ['attempt', 'feedback'] },
  { label: 'Done', phases: ['complete'] },
];

/** Index of the step containing `phase` (0 for idle). */
export function stepIndexFor(phase: PracticePhase): number {
  const index = PRACTICE_STEPS.findIndex((s) => s.phases.includes(phase));
  return index < 0 ? 0 : index;
}

/** Compact step indicator (text plus weight, aria-current="step"); no motion. */
export function PracticeSteps({ phase }: { phase: PracticePhase }): ReactElement {
  const current = stepIndexFor(phase);
  return (
    <ol aria-label="Practice steps" className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {PRACTICE_STEPS.map((step, i) => (
        <li
          key={step.label}
          aria-current={i === current ? 'step' : undefined}
          className={cx(
            'flex items-center gap-1',
            i === current ? 'font-bold text-accent-strong' : i < current ? 'text-ink' : 'text-ink-muted',
          )}
        >
          <span aria-hidden="true">{i < current ? '✓' : `${i + 1}.`}</span>
          {step.label}
          {i < current ? <span className="sr-only"> (done)</span> : null}
        </li>
      ))}
    </ol>
  );
}
