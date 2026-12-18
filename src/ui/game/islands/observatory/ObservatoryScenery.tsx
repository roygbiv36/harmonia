/**
 * The Quiet Observatory's scenery (always drawn, decorative): the island and its domed observatory, the telescope
 * (resting, half raised once Cmaj7 glows, swung up once C follows), two ring lamps for Cmaj7 and C, two star lights for
 * the B string's changing note (B3, then C4 a step higher), and the sky dome, which opens on B → C to reveal a
 * constellation pointing the way to the Falling Stones. Once a home is chosen at Twin Hearths, a small warm star burns
 * in that constellation too. Positions follow the coordinate contract of scripts/art/island-observatory.mjs.
 */
import { memo } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { ISLANDS, isLit, isSolved, type Point } from '../../../../game';
import { OBS_ALIGNED_FLAG, OBS_DOME_ID, RING_C, RING_CMAJ7, STAR_B, STAR_C } from '../../../../game/islands/observatory';
import type { IslandSceneryProps } from '../registry';
import { Glow, IslSprite, local, type ViewBox } from '../garden/sprites';

export const OBS_FILE = 'isl-observatory.svg';
export const OBS_VB = {
  land: [-340, -230, 680, 500],
  dome: [-110, -110, 220, 120],
  telescope: [-24, -16, 96, 32],
  mount: [-24, -10, 48, 40],
  constellation: [-200, -130, 400, 260],
} as const satisfies Record<string, ViewBox>;

export const OBS_SPOTS = {
  dome: { x: 0, y: -110 },
  pivot: { x: 0, y: -212 },
  constellation: { x: 150, y: -360 },
  rings: { [RING_CMAJ7]: { x: -66, y: -122 }, [RING_C]: { x: 66, y: -122 } } as Record<string, Point>,
  /** The B string's two notes: C4 stands a little higher than B3 (height is pitch). */
  // Along the swung-up telescope's line of sight (up and to the right, 25°): C a step farther and higher than B.
  stars: { [STAR_B]: { x: 104, y: -260 }, [STAR_C]: { x: 146, y: -280 } } as Record<string, Point>,
} as const;

export function obsPoint(p: Point): Point {
  return local(ISLANDS.observatory.center, p);
}

/** Telescope elevation (degrees, SVG rotation): resting, half raised after Cmaj7, swung up onto the B and C stars after C. */
export function telescopeAngle(world: IslandSceneryProps['world']): number {
  if (world.flags[OBS_ALIGNED_FLAG]) return -25;
  if (isLit(world, RING_CMAJ7)) return -12;
  return 4;
}

/** The dashed step from one star to the next, stopping short of both. */
function starLink(a: Point, b: Point): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const k = 12 / Math.hypot(dx, dy);
  return `M${a.x + dx * k} ${a.y + dy * k}L${b.x - dx * k} ${b.y - dy * k}`;
}

/** A small four-point star. */
function Star({ at, r, fill, opacity = 1 }: { at: Point; r: number; fill: string; opacity?: number }): ReactElement {
  const k = r * 0.28;
  const d = `M${at.x} ${at.y - r}L${at.x + k} ${at.y - k}L${at.x + r} ${at.y}L${at.x + k} ${at.y + k}L${at.x} ${at.y + r}L${at.x - k} ${at.y + k}L${at.x - r} ${at.y}L${at.x - k} ${at.y - k}Z`;
  return <path d={d} fill={fill} opacity={opacity} />;
}

export const ObservatoryScenery = memo(function ObservatoryScenery({ world, singing }: IslandSceneryProps): ReactElement {
  const c = ISLANDS.observatory.center;
  const open = isSolved(world, OBS_DOME_ID);
  const aligned = Boolean(world.flags[OBS_ALIGNED_FLAG]);
  const pivot = obsPoint(OBS_SPOTS.pivot);
  const sky = obsPoint(OBS_SPOTS.constellation);
  const angle = telescopeAngle(world);
  return (
    <g data-island="observatory" data-scenery="observatory" data-dome={open ? 'open' : 'closed'} data-telescope={aligned ? 'up' : angle < -10 ? 'half' : 'rest'}>
      {/* the constellation, revealed when the dome opens (it points down and right, toward the Falling Stones) */}
      <g opacity={open ? 1 : 0} className="lively:transition-opacity lively:duration-[1400ms]" data-constellation={open}>
        <Glow at={sky} r={150} opacity={0.18} />
        <IslSprite file={OBS_FILE} id="obs-constellation" vb={OBS_VB.constellation} at={sky} />
        {world.home ? <Star at={{ x: sky.x - 150, y: sky.y - 92 }} r={7} fill="#E6B86B" /> : null}
      </g>
      <IslSprite file={OBS_FILE} id="obs-land" vb={OBS_VB.land} at={c} />
      {open ? <Glow at={{ x: c.x, y: c.y - 170 }} r={80} opacity={0.45} /> : null}
      <IslSprite file={OBS_FILE} id={open ? 'obs-dome-open' : 'obs-dome-closed'} vb={OBS_VB.dome} at={obsPoint(OBS_SPOTS.dome)} />
      {/* ring lamps on the drum: Cmaj7 and C */}
      {[RING_CMAJ7, RING_C].map((id) => {
        const lit = isLit(world, id) || aligned;
        const at = obsPoint(OBS_SPOTS.rings[id]!);
        return (
          <g key={id} data-ring={id} data-lit={lit}>
            {lit || singing === id ? <Glow at={at} r={lit ? 22 : 16} opacity={lit ? 0.9 : 0.5} /> : null}
            <circle cx={at.x} cy={at.y} r={5.5} fill={lit ? '#F3D595' : '#3A4560'} stroke="#C9A15A" strokeWidth={1.6} />
          </g>
        );
      })}
      {/* the telescope on its mount, swinging about its pivot */}
      <IslSprite file={OBS_FILE} id="obs-mount" vb={OBS_VB.mount} at={pivot} />
      <g transform={`translate(${pivot.x} ${pivot.y})`}>
        <g style={{ transform: `rotate(${angle}deg)` } as CSSProperties} className="lively:transition-transform lively:duration-1000 lively:ease-in-out" data-angle={angle}>
          <IslSprite file={OBS_FILE} id="obs-telescope" vb={OBS_VB.telescope} at={{ x: 0, y: 0 }} />
        </g>
      </g>
      {/* the B string's note, as two star lights: B3, then C4 a step higher */}
      {aligned
        ? [STAR_B, STAR_C].map((id) => {
            const lit = isLit(world, id) || open;
            const at = obsPoint(OBS_SPOTS.stars[id]!);
            return (
              <g key={id} data-star={id} data-lit={lit}>
                {lit || singing === id ? <Glow at={at} r={lit ? 26 : 18} opacity={lit ? 0.95 : 0.55} /> : null}
                <Star at={at} r={lit ? 11 : 8} fill={lit ? '#FFF4DC' : '#8D9BB0'} opacity={lit ? 1 : 0.7} />
              </g>
            );
          })
        : null}
      {aligned ? (
        <path
          d={starLink(obsPoint(OBS_SPOTS.stars[STAR_B]!), obsPoint(OBS_SPOTS.stars[STAR_C]!))}
          stroke="#E8D7A2"
          strokeWidth={1.2}
          strokeDasharray="3 4"
          opacity={isLit(world, STAR_C) || open ? 0.8 : 0.35}
        />
      ) : null}
    </g>
  );
});
