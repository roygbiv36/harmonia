/**
 * Twin Hearths' scenery (always drawn, decorative): two islets, a hearth on each (cold until its chord is played),
 * and the camp, a tent with a lantern, pitched by the chosen home's hearth. The camp's smoke is seen from afar, so
 * the choice quietly marks the archipelago (and the Observatory's sky). Positions follow the coordinate contract of
 * scripts/art/island-hearths.mjs.
 */
import { memo } from 'react';
import type { ReactElement } from 'react';
import { ISLANDS, isLit, type Point } from '../../../../game';
import { HEARTH_OF, HEARTHS_CHORDS } from '../../../../game/islands/hearths';
import type { IslandSceneryProps } from '../registry';
import { Glow, IslSprite, local, type ViewBox } from '../garden/sprites';

export const HEARTHS_FILE = 'isl-hearths.svg';
export const HEARTHS_VB = {
  land: [-340, -200, 680, 440],
  hearth: [-32, -70, 64, 76],
  camp: [-52, -86, 104, 92],
  smoke: [-24, -170, 48, 176],
} as const satisfies Record<string, ViewBox>;

export const HEARTHS_SPOTS = {
  hearth: { 'em-open': { x: -112, y: -10 }, 'g-open': { x: 112, y: -18 } },
  camp: { 'em-open': { x: -262, y: -12 }, 'g-open': { x: 262, y: -20 } },
} as const;

export function hearthsPoint(p: Point): Point {
  return local(ISLANDS.hearths.center, p);
}

/** The home chord, when it is one of the hearths' chords. */
export function homeHearth(home: string | null): (typeof HEARTHS_CHORDS)[number] | null {
  return (HEARTHS_CHORDS as readonly string[]).includes(home ?? '') ? (home as (typeof HEARTHS_CHORDS)[number]) : null;
}

export const HearthsScenery = memo(function HearthsScenery({ world, singing }: IslandSceneryProps): ReactElement {
  const home = homeHearth(world.home);
  return (
    <g data-island="hearths" data-scenery="hearths" data-home={home ?? ''}>
      <IslSprite file={HEARTHS_FILE} id="hearths-land" vb={HEARTHS_VB.land} at={ISLANDS.hearths.center} />
      {HEARTHS_CHORDS.map((chord) => {
        const id = HEARTH_OF[chord];
        const lit = isLit(world, id);
        const at = hearthsPoint(HEARTHS_SPOTS.hearth[chord]);
        return (
          <g key={id} data-hearth={id} data-lit={lit}>
            {lit ? (
              <g opacity={home === chord ? 0.85 : 0.5} className="lively:animate-drift">
                <IslSprite file={HEARTHS_FILE} id="smoke" vb={HEARTHS_VB.smoke} at={{ x: at.x + 2, y: at.y - 40 }} />
              </g>
            ) : null}
            {lit || singing === id ? <Glow at={{ x: at.x, y: at.y - 22 }} r={lit ? 46 : 26} opacity={lit ? 0.8 : 0.45} /> : null}
            <IslSprite file={HEARTHS_FILE} id={lit ? 'hearth-lit' : 'hearth-cold'} vb={HEARTHS_VB.hearth} at={at} />
          </g>
        );
      })}
      {home ? (
        <g data-camp={home}>
          <Glow at={{ x: hearthsPoint(HEARTHS_SPOTS.camp[home]).x + 20, y: hearthsPoint(HEARTHS_SPOTS.camp[home]).y - 50 }} r={34} opacity={0.6} />
          <IslSprite file={HEARTHS_FILE} id="camp" vb={HEARTHS_VB.camp} at={hearthsPoint(HEARTHS_SPOTS.camp[home])} />
        </g>
      ) : null}
    </g>
  );
});
