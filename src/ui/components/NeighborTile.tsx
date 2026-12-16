import { Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { NeighborCategory, NeighborSuggestion } from '../../domain';
import { cx } from './cx';
import { FretboardDiagram } from './FretboardDiagram';
import { movementText } from './fretboardText';
import type { Handedness } from './fretboardText';

export interface NeighborTileProps {
  suggestion: NeighborSuggestion;
  selected?: boolean;
  onSelect: () => void;
  /** When given, a separate "Compare" button is shown. */
  onCompare?: () => void;
  handedness?: Handedness;
  className?: string;
}

/** Visible chip text (and optional spoken alternative) for a neighbor category. */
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

function Chip({ children }: { children: ReactNode }): ReactElement {
  return <span className="rounded-full bg-sunken px-2 py-0.5 text-xs whitespace-nowrap text-ink-muted">{children}</span>;
}

/**
 * Neighbor suggestion tile: a toggle-style button (aria-pressed = selected) with the symbol, a mini
 * shape, the movement count, category chips and an optional hedged descriptor; plus an optional
 * separate Compare button.
 */
export function NeighborTile({
  suggestion,
  selected = false,
  onSelect,
  onCompare,
  handedness = 'right',
  className,
}: NeighborTileProps): ReactElement {
  const { voicing, transition, categories, descriptor, sharedPitchClasses } = suggestion;
  const chips = categories.map((category) => ({ category, ...categoryChip(category, sharedPitchClasses.length) }));
  const movement = movementText(transition.movementCount);
  const label = [voicing.displayName, movement, ...chips.map((c) => c.spoken ?? c.text), descriptor]
    .filter(Boolean)
    .join(', ');
  return (
    <div
      className={cx(
        'flex flex-col overflow-hidden rounded-card border-2 bg-surface',
        selected ? 'border-accent' : 'border-line',
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={label}
        onClick={onSelect}
        className={cx(
          'flex min-h-touch w-full flex-1 flex-col items-stretch gap-1.5 p-3 text-left',
          'motion-safe:transition-colors calm:transition-none',
          selected ? 'bg-accent-soft' : 'hover:bg-sunken',
        )}
      >
        {/* The {' '} separators keep the visible text word-separated, so it reads as part of aria-label. */}
        <span className="flex items-start justify-between gap-2">
          <span className={cx('min-w-0 text-xl font-bold leading-tight', selected ? 'text-accent-strong' : 'text-ink')}>
            {voicing.displayName}
          </span>{' '}
          <FretboardDiagram voicing={voicing} size="mini" handedness={handedness} className="w-12 shrink-0" />
        </span>{' '}
        <span className="text-sm font-medium text-ink">{movement}</span>{' '}
        {chips.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {chips.map((chip) => (
              <Fragment key={chip.category}>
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
          className="min-h-touch border-t border-line px-3 text-sm font-semibold text-accent-strong hover:bg-sunken"
        >
          Compare
        </button>
      ) : null}
    </div>
  );
}
