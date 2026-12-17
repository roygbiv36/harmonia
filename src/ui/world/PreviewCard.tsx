import type { ReactElement } from 'react';
import type { NeighborSuggestion, Voicing } from '../../domain';
import { cx } from '../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON } from './classes';
import { Glyph } from './Glyph';
import { keepsPhrase, sameStringsPhrase } from './model';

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

/** "1 finger moves" from the domain analysis (analyzeTransition movementCount). */
export function movePhrase(s: NeighborSuggestion): string {
  const m = s.transition.movementCount;
  return m === 0 ? 'no fingers move' : m === 1 ? '1 finger moves' : `${m} fingers move`;
}

/** "1 finger moves · keeps E, G, B" (kept notes spelled by the destination chord, from the domain). */
export function transitionSummary(from: Voicing, s: NeighborSuggestion): string {
  return `${movePhrase(s)} · ${keepsPhrase(from, s.voicing)}`;
}

/**
 * The explicit commit affordance for a previewed neighbor, docked at the foot of the landscape and rendered inside
 * that neighbor's list item (so "Move here" belongs to it for screen readers). It names the change in words (fingers
 * moving, the notes kept, how many strings stay the same), so no label has to sit on the lit path. Also Compare (A
 * then B, equal loudness), Practice the change and Cancel (Escape works too). Below 360 px the two glyph buttons are
 * dropped before the chord names would ever be truncated.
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
        'pointer-events-auto absolute inset-x-2 bottom-1 z-20 mx-auto flex max-w-md flex-wrap items-center gap-x-0.5 rounded-3xl py-1 pr-1 pl-0.5 lively:animate-scene-fade',
      )}
      data-testid="preview-card"
    >
      {props.invitation ? (
        <p className="absolute inset-x-0 bottom-full mb-1.5 text-center font-display text-sm italic text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)] min-[400px]:text-base [@media(max-height:640px)]:sr-only">
          {props.invitation}
        </p>
      ) : null}
      <button type="button" className={GLYPH_BUTTON} aria-label="Cancel preview" title="Cancel preview (Escape)" onClick={props.onCancel}>
        <Glyph name="close" className="size-5" />
      </button>
      <div className="min-w-0 flex-1 py-0.5 pl-0.5">
        <p className="font-display text-lg leading-tight font-semibold whitespace-nowrap text-ivory">
          {from.displayName} <span aria-hidden="true">→</span>
          <span className="sr-only">to</span> {to.displayName}
        </p>
        <p className="text-[12px] leading-snug text-amber-bright" data-testid="preview-summary">
          {transitionSummary(from, suggestion)}
          <span className="block text-ivory-dim max-[419px]:hidden short:hidden">{sameStringsPhrase(from, to)}</span>
        </p>
      </div>
      {/* On the narrowest phones the two glyph buttons go first, so the chord names and Move here always fit
          (Practice stays one tap away in the transition caption after the move; Compare via preview audition). */}
      <div className="flex items-center gap-0.5 max-[359px]:hidden">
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
          title="Practice this change"
          onClick={props.onPractice}
        >
          <Glyph name="practice" className="size-5" />
        </button>
      </div>
      <button type="button" className={cx(BRASS_BUTTON, 'px-3 text-sm min-[400px]:px-4')} onClick={props.onCommit} data-testid="move-here">
        Move here
      </button>
    </div>
  );
}
