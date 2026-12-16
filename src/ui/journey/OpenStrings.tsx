import type { ReactElement } from 'react';
import { useApp } from '../../app';
import { Button, stringName, stringNumber } from '../components';

const STRING_INDEXES = [0, 1, 2, 3, 4, 5] as const;

/** Six buttons to hear each open string, thickest (low E) first, each labelled explicitly. */
export function OpenStrings(): ReactElement {
  const { actions } = useApp();
  return (
    <div role="group" aria-label="Hear the open strings" className="flex flex-col gap-2">
      <p className="text-sm text-ink-muted">Hear each open string, from the thickest to the thinnest.</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {STRING_INDEXES.map((s) => (
          <li key={s}>
            <Button className="w-full" onClick={() => void actions.playOpenString(s)}>
              <span aria-hidden="true">▶</span>
              <span>
                <span className="sr-only">Hear open</span> string {stringNumber(s)}, {stringName(s)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
