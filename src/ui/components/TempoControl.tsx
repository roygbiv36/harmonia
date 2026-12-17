import { useId } from 'react';
import type { ReactElement } from 'react';
import { IconButton } from './Button';
import { cx } from './cx';

export interface TempoControlProps {
  value: number;
  onChange: (bpm: number) => void;
  /** Default 40. */
  min?: number;
  /** Default 160. */
  max?: number;
  className?: string;
}

/** − / + step (BPM). */
export const TEMPO_STEP = 5;

/** Clamps and rounds a tempo into [min, max]; NaN falls back to min. */
export function clampBpm(bpm: number, min = 40, max = 160): number {
  if (!Number.isFinite(bpm)) return min;
  return Math.min(max, Math.max(min, Math.round(bpm)));
}

/**
 * Labelled tempo range with −/+ buttons (step 5) and a "80 BPM" readout. Values are clamped. The row
 * wraps (readout below) rather than squeezing the range under 6rem at large text sizes.
 */
export function TempoControl({ value, onChange, min = 40, max = 160, className }: TempoControlProps): ReactElement {
  const id = useId();
  const current = clampBpm(value, min, max);
  const set = (bpm: number): void => {
    const next = clampBpm(bpm, min, max);
    if (next !== current) onChange(next);
  };
  return (
    <div role="group" aria-labelledby={`${id}-label`} className={cx('flex flex-wrap items-center gap-1', className)}>
      <label id={`${id}-label`} htmlFor={`${id}-range`} className="mr-1 text-sm font-semibold text-ink">
        Tempo
      </label>
      <IconButton aria-label="Slower" onClick={() => set(current - TEMPO_STEP)} disabled={current <= min}>
        −
      </IconButton>
      <input
        id={`${id}-range`}
        type="range"
        min={min}
        max={max}
        step={1}
        value={current}
        aria-valuetext={`${current} BPM`}
        onChange={(e) => set(Number(e.currentTarget.value))}
        className="h-touch min-w-24 flex-1 cursor-pointer accent-accent"
      />
      <IconButton aria-label="Faster" onClick={() => set(current + TEMPO_STEP)} disabled={current >= max}>
        +
      </IconButton>
      <output htmlFor={`${id}-range`} aria-live="off" className="w-[4.5rem] text-right text-sm tabular-nums text-ink">
        {current} BPM
      </output>
    </div>
  );
}
