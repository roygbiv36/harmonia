import type { ReactElement } from 'react';
import { useApp } from '../../../../app';
import { getVoicing } from '../../../../catalog';
import { keptRoute, toWorld, weaveRoute } from '../../../../game';
import { LOOM_WEAVE_ID, TAPESTRY, WEAVE } from '../../../../game/islands/loom';
import { WorldAnchor } from '../../WorldAnchor';
import type { IslandMechanismsProps } from '../registry';

const TAG =
  'flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#2e1d10] bg-[linear-gradient(180deg,#7a5232,#563820)] px-2.5 py-1 ' +
  'font-display text-[15px] font-semibold text-[#fbf0dc] shadow-[0_2px_6px_rgb(7_13_24/0.6),inset_0_1px_0_rgb(255_255_255/0.15)] hover:brightness-110';

/**
 * The Loom's control (counter-scaled, 44 px): a wooden tag hanging under the tapestry that names the song woven so far;
 * tapping it plays the song (the same as low E twice). Keeping the song is the signpost's "Keep this song" board (A
 * twice), and opening the songbook its "Open the songbook" board (D twice).
 */
export function LoomMechanisms({ world, live }: IslandMechanismsProps): ReactElement {
  const { actions } = useApp();
  const route = weaveRoute(world, LOOM_WEAVE_ID);
  const kept = route.length > 0 && keptRoute(world, LOOM_WEAVE_ID).join(',') === route.join(',');
  const names = route.map((id) => getVoicing(id)?.displayName ?? id);
  const at = toWorld('loom', { x: 0, y: TAPESTRY.y + TAPESTRY.h + 30 });
  const more = WEAVE.min - route.length;
  const after = `.${kept ? ' Kept in the songbook.' : more > 0 ? ` ${more} more stone${more === 1 ? '' : 's'} to make a song.` : ' Not kept yet.'} Tap to hear it.`;
  return (
    <WorldAnchor at={at} z={2}>
      <button
        type="button"
        className={TAG}
        disabled={route.length === 0}
        onClick={() => void actions.worldGesture({ kind: 'hear' })}
        data-testid="loom-tag"
        data-route={route.join(',')}
        data-kept={kept}
      >
        {/* Named by its visible words, with the rest of the sentence for screen readers. */}
        {route.length ? (
          <>
            <span className="sr-only">The loom’s song: </span>
            <span aria-hidden="true">♪</span>
            <span>{names.join(' · ')}</span>
            {kept ? <span className="text-[12px] font-normal text-[#e9d3a8]"> kept</span> : null}
            {live ? <span className="text-[12px] font-normal text-[#e9d3a8]"> low E ×2</span> : null}
            <span className="sr-only">{after}</span>
          </>
        ) : (
          <>
            <span className="text-[14px] font-normal">Walk 3 or 4 stones</span>
            <span className="sr-only"> by playing them to weave a song. The loom is empty.</span>
          </>
        )}
      </button>
    </WorldAnchor>
  );
}
