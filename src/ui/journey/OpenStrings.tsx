import type { ReactElement } from 'react';
import { useApp } from '../../app';
import { BUTTON_BASE, BUTTON_VARIANTS, cx, stringName, stringNumber } from '../components';

const STRING_INDEXES = [0, 1, 2, 3, 4, 5] as const;

/** Spoken label for an open string: "String 6, thickest (low E)", "String 5 (A)", "String 1, thinnest (high E)". */
export function openStringLabel(index: number): string {
  const n = stringNumber(index);
  const name = stringName(index);
  if (index === 0) return `String ${n}, thickest (${name})`;
  if (index === 5) return `String ${n}, thinnest (${name})`;
  return `String ${n} (${name})`;
}

/**
 * Six buttons to hear each open string, in one row from the thickest (low E) to the thinnest
 * (high E), so the order matches the strings. Each shows the string number and name and is labelled
 * explicitly for screen readers.
 */
export function OpenStrings(): ReactElement {
  const { actions } = useApp();
  return (
    <div role="group" aria-label="Hear the open strings" className="flex flex-col gap-2">
      <p className="text-sm text-ink-muted">Hear each open string, from the thickest to the thinnest.</p>
      <ol className="grid grid-cols-6 gap-1">
        {STRING_INDEXES.map((s) => (
          <li key={s} className="min-w-0">
            <button
              type="button"
              aria-label={`Hear ${openStringLabel(s)}`}
              className={cx(BUTTON_BASE, BUTTON_VARIANTS.secondary, 'w-full flex-col gap-0 px-0 py-1 leading-tight')}
              onClick={() => void actions.playOpenString(s)}
            >
              <span aria-hidden="true" className="text-base font-bold">
                {stringNumber(s)}
              </span>
              <span aria-hidden="true" className="whitespace-nowrap text-xs font-semibold">
                {stringName(s)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p aria-hidden="true" className="flex justify-between text-xs text-ink-muted">
        <span>← thickest</span>
        <span>thinnest →</span>
      </p>
    </div>
  );
}
