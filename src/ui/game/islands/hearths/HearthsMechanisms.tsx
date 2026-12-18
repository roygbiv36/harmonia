/**
 * Twin Hearths' controls: each hearth sings its chord when touched (and says whether it burns and whether the camp
 * stands there); the camp is named with the home it marks. Home itself is chosen by playing, never by a tap: strum
 * the chord again at its hearth, or walk back to the other one.
 */
import type { ReactElement } from 'react';
import { getVoicing } from '../../../../catalog';
import { isLit } from '../../../../game';
import { HEARTH_OF, HEARTHS_CHORDS } from '../../../../game/islands/hearths';
import { WorldAnchor } from '../../WorldAnchor';
import type { IslandMechanismsProps } from '../registry';
import { MECH_BUTTON, SungNotes, useSinging } from '../garden/sprites';
import { HEARTHS_SPOTS, hearthsPoint, homeHearth } from './HearthsScenery';

export function HearthsMechanisms({ world, game, run }: IslandMechanismsProps): ReactElement {
  const singing = useSinging(game);
  const home = homeHearth(world.home);
  return (
    <div className="contents" data-mechanisms="hearths">
      {HEARTHS_CHORDS.map((chord) => {
        const id = HEARTH_OF[chord];
        const lit = isLit(world, id);
        const name = getVoicing(chord)?.displayName ?? chord;
        const at = hearthsPoint(HEARTHS_SPOTS.hearth[chord]);
        const state = lit ? (home === chord ? 'burning; home, the camp stands here' : 'burning') : 'cold';
        return (
          <WorldAnchor key={id} at={{ x: at.x, y: at.y - 24 }} z={2}>
            <button
              type="button"
              className={MECH_BUTTON}
              aria-label={`${name} hearth: ${state}. Hear ${name}.`}
              onClick={() => run({ kind: 'ask', target: id })}
              data-hearth={id}
              data-lit={lit}
            >
              {singing === id ? <SungNotes /> : null}
            </button>
          </WorldAnchor>
        );
      })}
      {home ? (
        <WorldAnchor at={{ x: hearthsPoint(HEARTHS_SPOTS.camp[home]).x, y: hearthsPoint(HEARTHS_SPOTS.camp[home]).y - 40 }} z={1}>
          <span
            role="img"
            className="block size-12"
            aria-label={`The camp: pitched by the ${getVoicing(home)?.displayName ?? home} hearth. ${getVoicing(home)?.displayName ?? home} is home; play the other chord by its hearth to move it.`}
            data-camp={home}
          />
        </WorldAnchor>
      ) : null}
    </div>
  );
}
