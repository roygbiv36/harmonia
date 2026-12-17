import type { ReactElement } from 'react';
import { voicingSummary } from '../../domain';
import type { Voicing } from '../../domain';
import { cx } from './cx';
import { stringOrder } from './fretboardLayout';
import { displayNoteName, stringButtonLabel } from './fretboardText';
import type { Handedness, Orientation } from './fretboardText';

/**
 * Landscape grid tracks: six string rows of 40fr plus the 24fr fret-number lane, matching
 * LANDSCAPE_ACROSS in fretboardLayout.ts (lane below the strings, or above when mirrored).
 */
const LANDSCAPE_ROWS: Readonly<Record<Handedness, string>> = {
  right: 'grid-rows-[repeat(6,minmax(0,40fr))_minmax(0,24fr)]',
  left: 'grid-rows-[minmax(0,24fr)_repeat(6,minmax(0,40fr))]',
};

export interface StringAuditionRowProps {
  voicing: Voicing;
  handedness?: Handedness;
  onPlayString: (stringIndex: number) => void;
  disabled?: boolean;
  /**
   * 'portrait' (default): a row under a portrait diagram. 'landscape': a column to stretch beside a
   * landscape diagram of the same height (high E on top; low E on top when mirrored).
   */
  orientation?: Orientation;
  className?: string;
}

/**
 * Six single-string audition buttons laid out on a 7-column grid so they line up under a large
 * portrait FretboardDiagram of the same width (the extra column is the fret-number lane, which sits on
 * the left for right-handed and on the right for mirrored left-handed diagrams). Muted strings are
 * disabled ("String 6 muted"). Each button shows a ▶ glyph above the sounding note and never grows past
 * its grid cell (px minimum height, `max-w-14`), so the row survives large text and 320px widths.
 */
export function StringAuditionRow({
  voicing,
  handedness = 'right',
  onPlayString,
  disabled = false,
  orientation = 'portrait',
  className,
}: StringAuditionRowProps): ReactElement {
  const names = voicingSummary(voicing).noteNames;
  const portrait = orientation === 'portrait';
  const order = stringOrder(orientation, handedness);
  const spacer = <span aria-hidden="true" />;
  // Portrait: the spacer column (fret numbers) is first unless mirrored. Landscape: the fret-number
  // lane is below the strings unless mirrored.
  const spacerFirst = portrait ? handedness === 'right' : handedness === 'left';
  return (
    <div
      role="group"
      aria-label="Play single strings"
      data-orientation={orientation}
      className={cx(
        'grid gap-0',
        portrait ? 'w-full grid-cols-7' : cx('w-14 items-center', LANDSCAPE_ROWS[handedness]),
        className,
      )}
    >
      {spacerFirst ? spacer : null}
      {order.map((s) => {
        const fret = voicing.frets[s] ?? null;
        const muted = fret === null;
        const note = names[s];
        return (
          <button
            key={s}
            type="button"
            data-string={s}
            aria-label={stringButtonLabel(voicing, s)}
            disabled={disabled || muted}
            onClick={() => onPlayString(s)}
            className={cx(
              // px (not rem) minimum height and a width capped by the grid cell: at large root font sizes
              // or 320px widths the buttons never grow past their cell and overlap their neighbours.
              'mx-auto flex min-h-[44px] w-full min-w-0 max-w-14 flex-col items-center justify-center gap-0.5 rounded-xl border',
              'lively:transition-colors calm:transition-none disabled:cursor-not-allowed',
              muted
                ? 'border-dashed border-line bg-transparent text-ink-muted'
                : 'border-line bg-surface text-ink hover:bg-sunken active:bg-accent-soft disabled:opacity-50',
            )}
          >
            {/* ▶ marks these as play buttons, so the row is not read as a second row of string names. */}
            {muted ? null : (
              <span aria-hidden="true" data-play-glyph="" className="text-[0.625rem] leading-none text-ink-muted">
                ▶
              </span>
            )}
            <span aria-hidden="true" className="whitespace-nowrap text-sm font-semibold leading-none">
              {muted ? '×' : displayNoteName(note ?? '')}
            </span>
          </button>
        );
      })}
      {spacerFirst ? null : spacer}
    </div>
  );
}
