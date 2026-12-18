import type { ReactElement } from 'react';
import { cx } from '../components';
import { ART_BASE } from './classes';

/** Fine paper grain over the whole scene (decorative, very low opacity). */
export function PaperGrain({ className }: { className?: string }): ReactElement {
  return (
    <div
      aria-hidden="true"
      className={cx('pointer-events-none absolute inset-0 z-40 opacity-[0.10] mix-blend-overlay', className)}
      style={{ backgroundImage: `url(${ART_BASE}grain.svg)`, backgroundSize: '256px 256px' }}
    />
  );
}
