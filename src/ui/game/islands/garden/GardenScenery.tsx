/**
 * The Color Garden's scenery (always drawn, decorative): the island, its vine gate (open once Am7 lifts one finger
 * from Am), three flowers that open as their chords are played, and the Bloomwing on its flowering perch until it
 * follows Lumen. Positions follow the coordinate contract of scripts/art/island-garden.mjs.
 */
import { memo } from 'react';
import type { ReactElement } from 'react';
import { ISLANDS, isFriend, isLit, isSolved, type Point } from '../../../../game';
import { GARDEN_CREATURE, GARDEN_ECHO_ID, GARDEN_FLOWER, GARDEN_GATE_ID } from '../../../../game/islands/garden';
import type { IslandSceneryProps } from '../registry';
import { Glow, IslSprite, local, type ViewBox } from './sprites';

export const GARDEN_FILE = 'isl-garden.svg';
export const GARDEN_VB = {
  land: [-340, -230, 680, 520],
  gate: [-60, -130, 120, 140],
  flower: [-22, -60, 44, 64],
  bloomwing: [-24, -40, 48, 48],
} as const satisfies Record<string, ViewBox>;

/** Island-local anchors (the art's contract). */
export const GARDEN_SPOTS = {
  gate: { x: 110, y: -70 },
  perch: { x: 262, y: -34 },
  flowers: {
    'am-open': { x: -232, y: 4 },
    'am7-open': { x: -34, y: -50 },
    'a-open': { x: 352, y: 62 },
  },
} as const;

/** Petal colours (palette C: lilac-grey, teal-white, apricot; never rose, which is feedback). */
export const FLOWER_COLOR: Readonly<Record<keyof typeof GARDEN_FLOWER, string>> = {
  'am-open': '#C9C1D9',
  'am7-open': '#D2EAE5',
  'a-open': '#E3A27A',
};

export function gardenPoint(p: Point): Point {
  return local(ISLANDS.garden.center, p);
}

export const GardenScenery = memo(function GardenScenery({ world, singing }: IslandSceneryProps): ReactElement {
  const c = ISLANDS.garden.center;
  const gateOpen = isSolved(world, GARDEN_GATE_ID);
  const friend = isFriend(world, GARDEN_CREATURE);
  const sung = Boolean(world.flags[`${GARDEN_ECHO_ID}.sung`]);
  const gate = gardenPoint(GARDEN_SPOTS.gate);
  const perch = gardenPoint(GARDEN_SPOTS.perch);
  return (
    <g data-island="garden" data-scenery="garden">
      <IslSprite file={GARDEN_FILE} id="garden-land" vb={GARDEN_VB.land} at={c} />
      <g data-gate={gateOpen ? 'open' : 'closed'}>
        {gateOpen ? <Glow at={{ x: gate.x, y: gate.y - 60 }} r={70} opacity={0.55} /> : null}
        <IslSprite file={GARDEN_FILE} id={gateOpen ? 'garden-gate-open' : 'garden-gate-closed'} vb={GARDEN_VB.gate} at={gate} />
      </g>
      {(Object.keys(GARDEN_FLOWER) as (keyof typeof GARDEN_FLOWER)[]).map((chord) => {
        const id = GARDEN_FLOWER[chord];
        const open = isLit(world, id);
        const at = gardenPoint(GARDEN_SPOTS.flowers[chord]);
        return (
          <g key={id} data-flower={id} data-open={open}>
            {open || singing === id ? <Glow at={{ x: at.x, y: at.y - 44 }} r={open ? 30 : 20} opacity={open ? 0.7 : 0.45} /> : null}
            <IslSprite file={GARDEN_FILE} id={open ? 'garden-flower-open' : 'garden-flower-closed'} vb={GARDEN_VB.flower} at={at} color={FLOWER_COLOR[chord]} />
          </g>
        );
      })}
      {friend ? null : (
        <g data-creature={GARDEN_CREATURE} data-state={sung ? 'awake' : 'sleep'}>
          {sung || singing === GARDEN_CREATURE ? <Glow at={{ x: perch.x, y: perch.y - 16 }} r={28} opacity={0.6} /> : null}
          <IslSprite
            file={GARDEN_FILE}
            id={singing === GARDEN_CREATURE ? 'bloomwing-sing' : sung ? 'bloomwing-awake' : 'bloomwing-sleep'}
            vb={GARDEN_VB.bloomwing}
            at={perch}
            s={0.95}
          />
        </g>
      )}
    </g>
  );
});
