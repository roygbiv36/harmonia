/**
 * The Quiet Observatory's controls: the two ring lamps (each sings its chord), the telescope and the dome (named with
 * their states), and, once the telescope has swung, the two star lights of the B string: touching one plays its note
 * on the B string (open for B, fret 1 of C for C), exactly as plucking it on the guitar does.
 */
import type { ReactElement } from 'react';
import { isLit, isSolved } from '../../../../game';
import { B3, B_STRING, C4, OBS_ALIGNED_FLAG, OBS_DOME_ID, RING_C, RING_CMAJ7, STAR_B, STAR_C } from '../../../../game/islands/observatory';
import { WorldAnchor } from '../../WorldAnchor';
import type { IslandMechanismsProps } from '../registry';
import { MECH_BUTTON, SungNotes, useSinging } from '../garden/sprites';
import { OBS_SPOTS, obsPoint, telescopeAngle } from './ObservatoryScenery';

const RINGS = [
  { id: RING_CMAJ7, chord: 'Cmaj7' },
  { id: RING_C, chord: 'C' },
] as const;

const STARS = [
  { id: STAR_B, note: 'B', midi: B3, shape: null, how: 'the open B string' },
  { id: STAR_C, note: 'C', midi: C4, shape: 'c-open', how: 'the B string at fret 1' },
] as const;

export function ObservatoryMechanisms({ world, game, run }: IslandMechanismsProps): ReactElement {
  const singing = useSinging(game);
  const aligned = Boolean(world.flags[OBS_ALIGNED_FLAG]);
  const open = isSolved(world, OBS_DOME_ID);
  const angle = telescopeAngle(world);
  const telescope = aligned ? 'swung up toward the B and C stars' : angle < 0 ? 'half raised; Cmaj7 glows, C will swing it' : 'resting; play Cmaj7, then C, to swing it';
  return (
    <div className="contents" data-mechanisms="observatory">
      {RINGS.map((r) => {
        const lit = isLit(world, r.id) || aligned;
        const at = obsPoint(OBS_SPOTS.rings[r.id]!);
        return (
          <WorldAnchor key={r.id} at={at} z={2}>
            <button
              type="button"
              className={MECH_BUTTON}
              aria-label={`The telescope's ${r.chord} ring: ${lit ? 'glowing' : 'dim'}. Hear ${r.chord}.`}
              onClick={() => run({ kind: 'ask', target: r.id })}
              data-ring={r.id}
              data-lit={lit}
            >
              {singing === r.id ? <SungNotes /> : null}
            </button>
          </WorldAnchor>
        );
      })}
      <WorldAnchor at={obsPoint({ x: OBS_SPOTS.pivot.x + 30, y: OBS_SPOTS.pivot.y - 8 })} z={1}>
        <span role="img" className="block size-12" aria-label={`The telescope: ${telescope}.`} data-telescope={aligned ? 'up' : 'down'} />
      </WorldAnchor>
      <WorldAnchor at={obsPoint({ x: OBS_SPOTS.dome.x, y: OBS_SPOTS.dome.y - 40 })} z={1}>
        <span
          role="img"
          className="block size-12"
          aria-label={
            open
              ? 'The sky dome: open. A constellation points the way to the Falling Stones.'
              : 'The sky dome: closed. It opens to the B string stepping from B up to C.'
          }
          data-dome={open ? 'open' : 'closed'}
        />
      </WorldAnchor>
      {aligned
        ? STARS.map((s) => {
            const lit = isLit(world, s.id) || open;
            const at = obsPoint(OBS_SPOTS.stars[s.id]!);
            return (
              <WorldAnchor key={s.id} at={at} z={3}>
                <button
                  type="button"
                  className={MECH_BUTTON}
                  aria-label={`${s.note} star: ${lit ? 'shining' : 'dark'}. Play ${s.how}.`}
                  onClick={() => run({ kind: 'note', midi: s.midi, string: B_STRING, source: 'touch', shape: s.shape })}
                  data-star={s.id}
                  data-lit={lit}
                >
                  <span aria-hidden="true" className="absolute top-full mt-[-6px] font-display text-[15px] leading-none font-semibold text-ivory [text-shadow:0_1px_3px_rgb(7_13_24)]">
                    {s.note}
                  </span>
                  {singing === s.id ? <SungNotes /> : null}
                </button>
              </WorldAnchor>
            );
          })
        : null}
    </div>
  );
}
