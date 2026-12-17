import type { ReactElement } from 'react';
import { heardMoveText, verdictText } from '../../../app';
import type { HeardChord, HeardMove } from '../../../app';
import { getVoicing } from '../../../catalog';
import type { Voicing } from '../../../domain';
import { cx } from '../../components';
import { GLASS_PANEL, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';

/** What a heard strum says about the chord on screen, in one short line (null when it is about another chord). */
export function heardCaption(heard: HeardChord | null, current: Voicing, preview: Voicing | null): string | null {
  if (!heard || !heard.expectedId) return null;
  if (heard.expectedId !== current.id && heard.expectedId !== preview?.id) return null;
  const from = preview && heard.expectedId === preview.id ? current : null;
  return verdictText(heard.verdict, heard.perString, heard.expectedId, from, 1);
}

/**
 * Explore's listening line under the landscape: after a heard move, "Heard Em7 — moved here · Undo"; otherwise the
 * latest verdict in words ("Sounds like Em.", "Didn't quite catch that — strum again."). Not a live region: the app
 * layer already announces each strum once.
 */
export function HeardStrip({
  current,
  preview,
  heard,
  move,
  onUndo,
}: {
  current: Voicing;
  preview: Voicing | null;
  heard: HeardChord | null;
  move: HeardMove | null;
  onUndo: () => void;
}): ReactElement | null {
  if (move && move.toId === current.id) {
    const from = getVoicing(move.fromId);
    return (
      <div className={cx(GLASS_PANEL, 'pointer-events-auto flex items-center gap-1 py-0.5 pr-1 pl-3 lively:animate-bloom')} data-testid="heard-move">
        <Glyph name="listen" className="size-4 shrink-0 text-amber" />
        <p className="text-sm text-ivory">{heardMoveText(move.toId)}</p>
        <span aria-hidden="true" className="text-ivory-dim">
          ·
        </span>
        <button
          type="button"
          className={cx(QUIET_BUTTON, 'px-2.5 text-sm text-amber-bright underline decoration-brass/60 underline-offset-4')}
          aria-label={`Undo: back to ${from?.displayName ?? 'the chord before'}`}
          onClick={onUndo}
        >
          Undo
        </button>
      </div>
    );
  }
  const caption = heardCaption(heard, current, preview);
  if (!caption) return null;
  return (
    <p
      key={heard?.seq}
      className={cx(GLASS_PANEL, 'pointer-events-auto max-w-md px-3 py-1.5 text-center text-sm leading-snug text-ivory lively:animate-scene-fade')}
      data-testid="heard-caption"
      data-verdict={heard?.verdict ?? 'none'}
    >
      <Glyph name="listen" className="mr-1.5 inline size-4 align-[-3px] text-amber" />
      {caption}
    </p>
  );
}
