import type { CSSProperties, ReactElement } from 'react';
import { preferredRootName } from '../../../../domain';
import { ISLANDS, isSolved, stepsRisen, toWorld, type WorldState } from '../../../../game';
import {
  STONES_FS,
  STONES_LOW_PATH_ID,
  STONES_PATH,
  STONES_STEPS_ID,
  STONE_ROWS,
  bassMidi,
  stoneRow,
} from '../../../../game/islands/stones';
import { ART_BASE } from '../../../world/classes';

/** isl-stones.svg is drawn in island-local units over this box (scripts/art/island-stones.mjs). */
export const LAND_BOX = { x: -400, y: -340, w: 800, h: 680 } as const;
/** The misty floor of the chasm (local y), where the pillars rise from. */
const FLOOR_Y = 236;
/** Pillar sprite: viewBox -30 0 60 420; its cap's top face is centred 7 units below the top. */
const PILLAR_W = 48;
const PILLAR_SCALE = PILLAR_W / 60;
const CAP = 7 * PILLAR_SCALE;

/** Which stones stand risen now (the main path, the low path, or both once solved). */
export function risenStones(world: WorldState): Set<string> {
  const out = new Set<string>();
  const main = isSolved(world, STONES_STEPS_ID) ? 3 : stepsRisen(world, STONES_STEPS_ID);
  const low = isSolved(world, STONES_LOW_PATH_ID) ? 3 : stepsRisen(world, STONES_LOW_PATH_ID);
  STONES_PATH.slice(0, main).forEach((id) => out.add(id));
  if (low >= 1) out.add('g-open');
  if (low >= 2) STONES_FS.forEach((id) => out.add(id));
  if (low >= 3) out.add('em-open');
  return out;
}

/** The bass note a stone's pillar carries ("B2"), from the voicing. */
export function bassLabel(id: string): string {
  const m = bassMidi(id);
  return `${preferredRootName(m % 12)}${Math.floor(m / 12) - 1}`;
}

/**
 * The Falling Stones' painted world (under the stones and Lumen): the island with its chasm, and a basalt pillar under
 * every risen stone. A pillar's height is the stone's bass pitch (computed in src/game/islands/stones.ts), so the risen
 * path draws the bass line: G2 up to B2, down to E2. Sunk stones hover over a pool of mist. Pillars rise with an eased
 * slide out of the mist (static under reduced motion: the lively variant only).
 */
export function StonesArt({ world, singing }: { world: WorldState; singing?: string | null }): ReactElement {
  const c = ISLANDS.stones.center;
  const risen = risenStones(world);
  const next = isSolved(world, STONES_STEPS_ID) ? null : STONES_PATH[Math.min(stepsRisen(world, STONES_STEPS_ID), 2)];
  return (
    <g data-island-art="stones">
      <image href={`${ART_BASE}isl-stones.svg`} x={c.x + LAND_BOX.x} y={c.y + LAND_BOX.y} width={LAND_BOX.w} height={LAND_BOX.h} />
      <defs>
        <clipPath id="stones-chasm-clip">
          <rect x={c.x - 260} y={c.y - 400} width={520} height={400 + FLOOR_Y + 8} />
        </clipPath>
        <linearGradient id="stones-label" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3d595" />
          <stop offset="1" stopColor="#d9a85a" />
        </linearGradient>
      </defs>
      <g clipPath="url(#stones-chasm-clip)">
        {ISLANDS.stones.stones
          .slice()
          .sort((a, b) => STONE_ROWS[stoneRow(a.id)] - STONE_ROWS[stoneRow(b.id)])
          .map((s) => {
            const p = toWorld('stones', s);
            const up = risen.has(s.id);
            const top = p.y + 3 - CAP;
            const h = c.y + FLOOR_Y - top;
            const lowPath = (STONES_FS as readonly string[]).includes(s.id);
            const rise: CSSProperties = { transform: `translateY(${up ? 0 : h + 12}px)` };
            return (
              <g key={s.id} data-pillar={s.id} data-risen={up}>
                {/* the mist pool a sunk stone hovers over */}
                <ellipse cx={p.x - 8} cy={p.y + 16} rx={34} ry={9} fill="url(#gk-mist)" opacity={up ? 0 : 0.9} />
                <g className="lively:transition-transform lively:duration-[1100ms] lively:ease-out" style={rise}>
                  <image
                    href={`${ART_BASE}isl-stones-pillar.svg`}
                    x={p.x - 8 - PILLAR_W / 2}
                    y={top}
                    width={PILLAR_W}
                    height={h}
                    preserveAspectRatio="xMidYMin slice"
                  />
                  {/* the bass note carved on the pillar: the risen path spells the bass line */}
                  <text
                    x={p.x - 8}
                    y={top + 70}
                    textAnchor="middle"
                    fontFamily="'Cormorant Garamond', Georgia, serif"
                    fontWeight={700}
                    fontSize={15}
                    fill="url(#stones-label)"
                    opacity={0.95}
                  >
                    {bassLabel(s.id)}
                  </text>
                  {lowPath ? <text x={p.x - 8} y={top + 86} textAnchor="middle" fontSize={10} fill="#cdbfe4" opacity={0.8}>untested</text> : null}
                </g>
              </g>
            );
          })}
      </g>
      {/* the next stone to rise glows faintly; brighter while it sings */}
      {next
        ? (() => {
            const s = ISLANDS.stones.stones.find((x) => x.id === next)!;
            const p = toWorld('stones', s);
            const on = singing === STONES_STEPS_ID;
            return <ellipse cx={p.x - 8} cy={p.y - 26} rx={on ? 44 : 30} ry={on ? 50 : 34} fill="url(#gk-stone-glow)" opacity={on ? 0.95 : 0.4} data-next={next} />;
          })()
        : null}
    </g>
  );
}
