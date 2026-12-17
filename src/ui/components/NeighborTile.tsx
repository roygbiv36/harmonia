import { Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { NeighborCategory, NeighborSuggestion } from '../../domain';
import { cx } from './cx';
import { FretboardDiagram } from './FretboardDiagram';
import { movementText } from './fretboardText';
import type { Handedness } from './fretboardText';

export interface NeighborTileProps {
  suggestion: NeighborSuggestion;
  /**
   * Selection state. A boolean makes the select button a toggle (aria-pressed); when undefined the
   * attribute is omitted and the button is a plain button.
   */
  selected?: boolean;
  onSelect: () => void;
  /** When given, a separate "Compare" button is shown. */
  onCompare?: () => void;
  handedness?: Handedness;
  className?: string;
}

/**
 * Visible chip text (and optional spoken alternative) for a neighbor category. NeighborTile itself shows
 * the shared-notes chip from `sharedPitchClasses` (a harmonic fact), so it never renders 'common-tone'
 * through this function; the 'common-tone' text is kept for other callers.
 */
export function categoryChip(category: NeighborCategory, sharedCount: number): { text: string; spoken?: string } {
  switch (category) {
    case 'common-tone':
      return { text: sharedCount === 1 ? 'keeps 1 note' : `keeps ${sharedCount} notes` };
    case 'one-finger':
      return { text: 'one finger' };
    case 'tension-release':
      // Plain words: a symbol here would be read as "left right arrow" and would break the
      // visible-text-in-name match for voice control.
      return { text: 'tension and release' };
    case 'contrasting':
      return { text: 'contrast' };
  }
}

/** "keeps N notes", shown whenever the chords share at least two pitch classes. */
export function sharedNotesChip(sharedCount: number): string | null {
  return sharedCount >= 2 ? `keeps ${sharedCount} notes` : null;
}

interface ChipItem {
  key: string;
  text: string;
  spoken?: string;
}

/**
 * Chips in display order. The shared-notes chip comes from the pitch classes, regardless of category
 * (ADR 0003 gates 'common-tone' on a retained finger, but "keeps N notes" is a harmonic fact); it takes
 * the 'common-tone' slot (after 'one-finger'), and 'common-tone' never adds a second chip.
 */
function tileChips(categories: readonly NeighborCategory[], sharedCount: number): ChipItem[] {
  const chips: ChipItem[] = categories
    .filter((category) => category !== 'common-tone')
    .map((category) => ({ key: category, ...categoryChip(category, sharedCount) }));
  const shared = sharedNotesChip(sharedCount);
  if (shared) chips.splice(chips[0]?.key === 'one-finger' ? 1 : 0, 0, { key: 'shared', text: shared });
  return chips;
}

function Chip({ children }: { children: ReactNode }): ReactElement {
  // Chips may wrap at large text sizes rather than overflow a narrow tile.
  return <span className="max-w-full rounded-full bg-sunken px-2 py-0.5 text-xs text-ink-muted">{children}</span>;
}

/**
 * Neighbor suggestion tile: a select button (marked `data-neighbor-select`; a toggle with aria-pressed
 * only when `selected` is given) with the symbol, a mini shape, the movement count, chips and an
 * optional hedged descriptor; plus an optional separate Compare button. Content wraps at large text
 * sizes (the mini shape drops below the symbol) instead of being clipped.
 */
export function NeighborTile({
  suggestion,
  selected,
  onSelect,
  onCompare,
  handedness = 'right',
  className,
}: NeighborTileProps): ReactElement {
  const { voicing, transition, categories, descriptor, sharedPitchClasses } = suggestion;
  const chips = tileChips(categories, sharedPitchClasses.length);
  const movement = movementText(transition.movementCount);
  const label = [voicing.displayName, movement, ...chips.map((c) => c.spoken ?? c.text), descriptor]
    .filter(Boolean)
    .join(', ');
  return (
    <div
      className={cx(
        // No overflow-hidden: it would clip the focus outline and large text. The inner buttons round
        // their own corners to match the card instead.
        'flex flex-col rounded-card border-2 bg-surface',
        selected ? 'border-accent' : 'border-line',
        className,
      )}
    >
      <button
        type="button"
        data-neighbor-select=""
        aria-pressed={selected === undefined ? undefined : selected}
        aria-label={label}
        onClick={onSelect}
        className={cx(
          'flex min-h-touch w-full flex-1 flex-col items-stretch gap-1.5 p-3 text-left',
          onCompare ? 'rounded-t-[calc(var(--radius-card)-2px)]' : 'rounded-[calc(var(--radius-card)-2px)]',
          'lively:transition-colors calm:transition-none',
          selected ? 'bg-accent-soft' : 'hover:bg-sunken',
        )}
      >
        {/* The {' '} separators keep the visible text word-separated, so it reads as part of aria-label. */}
        <span className="flex flex-wrap items-start justify-between gap-2">
          <span className={cx('min-w-0 break-words text-xl font-bold leading-tight', selected ? 'text-accent-strong' : 'text-ink')}>
            {voicing.displayName}
          </span>{' '}
          <FretboardDiagram voicing={voicing} size="mini" handedness={handedness} className="w-12 shrink-0" />
        </span>{' '}
        <span className="text-sm font-medium text-ink">{movement}</span>{' '}
        {chips.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {chips.map((chip) => (
              <Fragment key={chip.key}>
                <Chip>{chip.text}</Chip>{' '}
              </Fragment>
            ))}
          </span>
        ) : null}{' '}
        {descriptor ? <span className="text-sm text-ink-muted italic">{descriptor}</span> : null}
      </button>
      {onCompare ? (
        <button
          type="button"
          onClick={onCompare}
          aria-label={`Compare with ${voicing.displayName}`}
          className="min-h-touch rounded-b-[calc(var(--radius-card)-2px)] border-t border-line px-3 text-sm font-semibold text-accent-strong hover:bg-sunken"
        >
          Compare
        </button>
      ) : null}
    </div>
  );
}
