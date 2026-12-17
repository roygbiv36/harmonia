import type { ReactElement } from 'react';
import type { PracticePhase } from '../../../practice';
import { cx } from '../../components';

/** Visible practice steps, in order. 'feedback' and 'complete' both belong to the last steps. */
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

/**
 * The steps as brass beads on an engraved thread (text plus shape, aria-current="step"; no motion). A done step is a
 * filled bead with a tick, the current one a ringed amber bead, later ones hollow.
 */
export function PracticeSteps({ phase }: { phase: PracticePhase }): ReactElement {
  const current = stepIndexFor(phase);
  return (
    <ol aria-label="Practice steps" className="relative grid grid-cols-4 gap-1 text-center text-xs">
      <span aria-hidden="true" className="absolute top-[0.8rem] right-[12.5%] left-[12.5%] h-px bg-brass/40" />
      {PRACTICE_STEPS.map((step, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={step.label} aria-current={now ? 'step' : undefined} className="relative flex flex-col items-center gap-1">
            <span
              aria-hidden="true"
              className={cx(
                'flex size-[1.6rem] items-center justify-center rounded-full border text-[11px] font-bold',
                done && 'border-brass bg-brass text-night',
                now && 'border-amber-bright bg-amber text-night shadow-[0_0_0_4px_rgb(230_184_107/0.18)]',
                !done && !now && 'border-brass/50 bg-night text-ivory-dim',
              )}
            >
              {done ? '✓' : i + 1}
            </span>
            <span className={cx(now ? 'font-semibold text-amber-bright' : done ? 'text-ivory' : 'text-ivory-dim')}>
              {step.label}
              {done ? <span className="sr-only"> (done)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
