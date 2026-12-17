import type { ReactElement } from 'react';
import type { NeighborSuggestion, Voicing } from '../../domain';
import { cx } from '../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON } from './classes';
import { Glyph } from './Glyph';

export interface PreviewCardProps {
  from: Voicing;
  suggestion: NeighborSuggestion;
  /** Optional storyboard line shown above the actions. */
  invitation?: string;
  canCompare: boolean;
  onCommit: () => void;
  onCancel: () => void;
  onCompare: () => void;
  onPractice: () => void;
}

/** "1 finger moves · keeps 3 notes" from the domain analysis. */
export function transitionSummary(s: NeighborSuggestion): string {
  const m = s.transition.movementCount;
  const shared = s.sharedPitchClasses.length;
  const move = m === 0 ? 'no fingers move' : m === 1 ? '1 finger moves' : `${m} fingers move`;
  const keep = shared === 0 ? 'no shared notes' : `keeps ${shared} note${shared === 1 ? '' : 's'}`;
  return `${move} · ${keep}`;
}

/**
 * The explicit commit affordance for a previewed neighbor, docked at the foot of the landscape and rendered inside
 * that neighbor's list item (so "Move here" belongs to it for screen readers). Also Compare (A then B, equal
 * loudness), Practice the change and Cancel (Escape works too).
 */
export function PreviewCard(props: PreviewCardProps): ReactElement {
  const { from, suggestion } = props;
  const to = suggestion.voicing;
  return (
    <div
      role="group"
      aria-label={`Preview of ${to.displayName}`}
      className={cx(
        GLASS_PANEL,
        'pointer-events-auto absolute inset-x-2 bottom-1 z-20 mx-auto flex max-w-md items-center gap-0.5 rounded-full py-1 pr-1 pl-0.5 lively:animate-scene-fade',
      )}
      data-testid="preview-card"
    >
      {props.invitation ? (
        <p className="absolute inset-x-0 bottom-full mb-1.5 text-center font-display text-base italic text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)]">
          {props.invitation}
        </p>
      ) : null}
      <button type="button" className={GLYPH_BUTTON} aria-label="Cancel preview" title="Cancel preview (Escape)" onClick={props.onCancel}>
        <Glyph name="close" className="size-5" />
      </button>
      <p className="min-w-0 flex-1 truncate font-display text-base leading-tight font-semibold text-ivory min-[400px]:text-lg">
        <span className="max-[399px]:sr-only">{from.displayName} </span>
        <span aria-hidden="true">→</span>
        <span className="sr-only">to</span> {to.displayName}
        <span className="sr-only">: {transitionSummary(suggestion)}</span>
      </p>
      <button
        type="button"
        className={GLYPH_BUTTON}
        aria-label={`Compare with ${to.displayName}`}
        title={`Compare: hear ${from.displayName}, then ${to.displayName}`}
        disabled={!props.canCompare}
        onClick={props.onCompare}
      >
        <Glyph name="sound-on" className="size-5" />
      </button>
      <button
        type="button"
        className={GLYPH_BUTTON}
        aria-haspopup="dialog"
        aria-label={`Practice ${from.displayName} to ${to.displayName}`}
        title="Practise this change"
        onClick={props.onPractice}
      >
        <Glyph name="practice" className="size-5" />
      </button>
      <button type="button" className={cx(BRASS_BUTTON, 'px-3 text-sm min-[400px]:px-4')} onClick={props.onCommit} data-testid="move-here">
        Move here
      </button>
    </div>
  );
}
