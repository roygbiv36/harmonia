import type { ReactElement } from 'react';
import { cx } from '../components';
import { ART_BASE } from './classes';

/** Names of the etched gold glyphs in public/art/icons.svg (art/kit/icons.svg is the editable sheet). */
export type GlyphName =
  | 'settings'
  | 'map'
  | 'back'
  | 'play'
  | 'stop'
  | 'pause'
  | 'phrase'
  | 'legend'
  | 'close'
  | 'notes'
  | 'practice'
  | 'add'
  | 'sound-off'
  | 'sound-on'
  | 'bloom'
  | 'listen'
  | 'listen-off'
  | 'tuner';

/** Decorative glyph from the sprite (always aria-hidden: the button that holds it carries the name). */
export function Glyph({ name, className }: { name: GlyphName; className?: string }): ReactElement {
  return (
    <svg aria-hidden="true" focusable="false" className={cx('size-6 shrink-0', className)} data-glyph={name}>
      <use href={`${ART_BASE}icons.svg#${name}`} />
    </svg>
  );
}
