/**
 * The Color Garden's controls, placed in the world over its scenery: the Bloomwing (ask it to sing), the three
 * flowers (each sings its chord) and the gate (named with its state; it opens by playing, never by a tap). Every
 * control has a guitar equivalent through the island's puzzles: the hear gesture, playing the chords, the signposts.
 */
import type { ReactElement } from 'react';
import { getVoicing } from '../../../../catalog';
import { isFriend, isLit, isSolved } from '../../../../game';
import { GARDEN_CREATURE, GARDEN_ECHO_ID, GARDEN_FLOWER, GARDEN_GATE_ID } from '../../../../game/islands/garden';
import { WorldAnchor } from '../../WorldAnchor';
import type { IslandMechanismsProps } from '../registry';
import { GARDEN_SPOTS, gardenPoint } from './GardenScenery';
import { MECH_BUTTON, SungNotes, useSinging } from './sprites';

export function GardenMechanisms({ world, game, run }: IslandMechanismsProps): ReactElement {
  const singing = useSinging(game);
  const friend = isFriend(world, GARDEN_CREATURE);
  const sung = Boolean(world.flags[`${GARDEN_ECHO_ID}.sung`]);
  const gateOpen = isSolved(world, GARDEN_GATE_ID);
  const perch = gardenPoint(GARDEN_SPOTS.perch);
  const gate = gardenPoint(GARDEN_SPOTS.gate);
  return (
    <div className="contents" data-mechanisms="garden">
      {friend ? null : (
        <WorldAnchor at={{ x: perch.x, y: perch.y - 18 }} z={2}>
          <button
            type="button"
            className={MECH_BUTTON}
            aria-label={`The Bloomwing: ${sung ? 'awake; it sang A. Ask it to sing again' : 'asleep. Ask it to sing'}.`}
            onClick={() => run({ kind: 'ask', target: GARDEN_CREATURE })}
            data-creature={GARDEN_CREATURE}
          >
            {singing === GARDEN_CREATURE ? <SungNotes /> : null}
          </button>
        </WorldAnchor>
      )}
      {(Object.keys(GARDEN_FLOWER) as (keyof typeof GARDEN_FLOWER)[]).map((chord) => {
        const id = GARDEN_FLOWER[chord];
        const open = isLit(world, id);
        const name = getVoicing(chord)?.displayName ?? chord;
        const at = gardenPoint(GARDEN_SPOTS.flowers[chord]);
        return (
          <WorldAnchor key={id} at={{ x: at.x, y: at.y - 34 }} z={2}>
            <button
              type="button"
              className={MECH_BUTTON}
              aria-label={`${name} flower: ${open ? 'open' : 'closed'}. Hear ${name}.`}
              onClick={() => run({ kind: 'ask', target: id })}
              data-flower={id}
              data-open={open}
            >
              {singing === id ? <SungNotes /> : null}
            </button>
          </WorldAnchor>
        );
      })}
      <WorldAnchor at={{ x: gate.x, y: gate.y - 64 }} z={1}>
        <span
          role="img"
          className="block size-12"
          aria-label={
            gateOpen
              ? 'The garden gate: open. The sky-bridge to Twin Hearths rises beyond it, from Am7.'
              : 'The garden gate: closed. It opens for a chord that lifts just one finger from Am.'
          }
          data-gate={gateOpen ? 'open' : 'closed'}
        />
      </WorldAnchor>
    </div>
  );
}
