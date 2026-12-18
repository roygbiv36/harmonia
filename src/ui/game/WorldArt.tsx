import { memo } from 'react';
import type { ReactElement } from 'react';
import { getVoicing } from '../../catalog';
import {
  ISLANDS,
  ISLAND_IDS,
  LANTERN_SET_ID,
  HUMMER_CREATURE,
  encodeBridge,
  exitOpen,
  isFriend,
  isLit,
  isSolved,
  placePos,
  stonesOn,
  toWorld,
  type IslandId,
  type LumenPlace,
  type Point,
  type Reachable,
  type StoneView,
  type WorldState,
} from '../../game';
import { ARCH_RUNE_SOCKETS, LANTERN_POST_GLASS, LAND_LANTERN_CLIFFS } from './kitAnchors.generated';
import { ART_BASE } from '../world/classes';
import { ISLAND_SCENERY } from './islands/registry';
import { WORLD_BOUNDS } from './camera';
import { bridgeGeometry, groundRim, skyArc, standPos } from './geometry';

export const KIT = `${ART_BASE}game-kit.svg`;

/** Sprite scales (symbol units → world units). */
export const SCALE = { islet: 0.86, stone: 1.1, lumen: 1.25, hummer: 0.9, post: 1.05, rune: 1 } as const;

const VB: Readonly<Record<string, readonly [number, number, number, number]>> = {
  lumen: [-32, -64, 64, 72],
  hummer: [-24, -40, 48, 48],
  islet: [-70, -24, 140, 140],
  stone: [-22, -60, 44, 64],
  'lantern-post': [-14, -78, 28, 82],
  rune: [-12, -12, 24, 24],
  'land-arch': [-280, -300, 560, 520],
  'land-hub': [-380, -330, 760, 600],
  'land-lantern': [-320, -200, 640, 460],
  'land-far': [-200, -120, 400, 260],
  'mist-wisp': [-60, -16, 120, 32],
  cloud: [-160, -40, 320, 80],
  'sky-gate': [-30, -90, 60, 96],
};

function vbFor(id: string): readonly [number, number, number, number] {
  const family = id.startsWith('lumen-')
    ? 'lumen'
    : id.startsWith('hummer-')
      ? 'hummer'
      : id.startsWith('islet-')
        ? 'islet'
        : id.startsWith('stone-')
          ? 'stone'
          : id.startsWith('rune-')
            ? 'rune'
            : id.startsWith('cloud-')
              ? 'cloud'
              : id;
  return VB[family] ?? [-50, -50, 100, 100];
}

/** Attributes that place a kit symbol's origin at `at`, scaled by `s`. */
export function spriteBox(id: string, at: Point, s = 1): { x: number; y: number; width: number; height: number } {
  const [vx, vy, vw, vh] = vbFor(id);
  return { x: at.x + vx * s, y: at.y + vy * s, width: vw * s, height: vh * s };
}

export function Sprite({ id, at, s = 1, className, opacity }: { id: string; at: Point; s?: number; className?: string; opacity?: number }): ReactElement {
  return <use href={`${KIT}#${id}`} {...spriteBox(id, at, s)} className={className} opacity={opacity} />;
}

/** The SVG canvas covering the archipelago (world units). */
export const CANVAS = {
  x: WORLD_BOUNDS.x0 - 500,
  y: WORLD_BOUNDS.y0 - 500,
  w: WORLD_BOUNDS.x1 - WORLD_BOUNDS.x0 + 1000,
  h: WORLD_BOUNDS.y1 - WORLD_BOUNDS.y0 + 1000,
} as const;

/** Legacy islands (3–7) use the atlas paintings until G2/G3 rebuild them as places. */
const LEGACY_ART: Partial<Record<IslandId, number>> = { garden: 3, hearths: 4, observatory: 5, stones: 6, loom: 7 };

export interface ThingPos {
  id: string;
  kind: 'creature' | 'lantern' | 'rune' | 'sky' | 'mist';
  pos: Point;
}

/** Where the Hummer perches (beside the Em7 stone on the arch). */
export function hummerPerch(): Point {
  const s = ISLANDS.arch.stones.find((x) => x.id === 'em7-open')!;
  const p = toWorld('arch', s);
  return { x: p.x - 78, y: p.y - 24 };
}

/** Lantern post beside a Lantern Bridge stone. */
export function lanternPost(stone: string): Point {
  const s = ISLANDS.lantern.stones.find((x) => x.id === stone);
  const p = s ? toWorld('lantern', s) : ISLANDS.lantern.center;
  const dx = stone === 'dsus4-open' ? 66 : stone === 'd-open' ? -46 : -62;
  return { x: p.x + dx, y: p.y + 4 };
}

/** Rune socket positions on the arch (world units). */
export function runePos(i: number): Point {
  const c = ISLANDS.arch.center;
  const s = ARCH_RUNE_SOCKETS[i] ?? { x: 0, y: 0 };
  return { x: c.x + s.x, y: c.y + s.y };
}

/** Mist path gate positions on an island (one per mist exit, spread along its port). */
export function mistGates(islandId: IslandId): { exitId: string; label: string; to: IslandId; pos: Point }[] {
  const def = ISLANDS[islandId];
  const mist = def.exits.filter((e) => e.kind === 'mist');
  return mist.map((e, i) => ({
    exitId: e.id,
    label: e.label,
    to: e.to,
    pos: toWorld(islandId, { x: def.port.x + (i - (mist.length - 1) / 2) * 150, y: def.port.y + 70 }),
  }));
}

function parseKey(key: string): { island: string; a: string | null; b: string | null } | null {
  const [island, rest] = key.split(':');
  if (!island || !rest || island === 'sky') return null;
  const [a, b] = rest.split('~');
  const tok = (x: string | undefined) => (x === undefined ? undefined : x === '@landing' ? null : x);
  const ta = tok(a);
  const tb = tok(b);
  if (ta === undefined || tb === undefined) return null;
  return { island, a: ta, b: tb };
}

function Bridge({
  world,
  from,
  to,
  state,
}: {
  world: WorldState;
  from: LumenPlace;
  to: LumenPlace;
  state: 'ghost' | 'aimed' | 'built';
}): ReactElement | null {
  const toV = to.stone ? getVoicing(to.stone) : undefined;
  const fromV = from.stone ? (getVoicing(from.stone) ?? null) : null;
  if (!toV) return null;
  const enc = encodeBridge(fromV, toV);
  const g = bridgeGeometry(placePos(world, from), groundRim(from), placePos(world, to), groundRim(to), enc);
  const built = state === 'built';
  const lit = state !== 'ghost';
  return (
    <g data-bridge={`${from.stone ?? '@landing'}~${to.stone}`} data-state={state} opacity={built ? 1 : state === 'aimed' ? 0.95 : 0.55}>
      {/* walking rope and hand-rail */}
      <path d={g.path} fill="none" stroke={built ? '#8a6a3c' : '#ede6d6'} strokeWidth={built ? 3 : 2} strokeDasharray={built ? undefined : '6 7'} strokeLinecap="round" />
      <path d={g.rail} fill="none" stroke={built ? '#c9a15a' : '#ede6d6'} strokeWidth={1.4} strokeDasharray={built ? undefined : '3 8'} opacity={0.8} />
      {/* one plank per moving finger */}
      {g.planks.map((p, i) => (
        <g key={i} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)})`}>
          <rect x={-7} y={-3} width={14} height={9} rx={1.5} fill={built ? '#6b4a2f' : 'none'} stroke={built ? '#c9a15a' : '#ede6d6'} strokeWidth={1.2} strokeDasharray={built ? undefined : '2 2'} />
          <line x1={0} y1={-3} x2={0} y2={-12} stroke={built ? '#c9a15a' : '#ede6d6'} strokeWidth={1} opacity={0.7} />
        </g>
      ))}
      {/* one lit bead per kept common tone */}
      {g.beads.map((b, i) => (
        <g key={i} transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`}>
          {lit ? <circle r={9} fill="url(#gk-bead-glow)" /> : null}
          <circle r={3.4} fill={lit ? '#f3d595' : 'none'} stroke="#f3d595" strokeWidth={1.2} />
        </g>
      ))}
    </g>
  );
}

function StoneArt({ s, role }: { s: StoneView; role: 'current' | 'reach' | 'aimed' | 'far' }): ReactElement {
  const stoneAt = { x: s.pos.x - 8, y: s.pos.y + 2 };
  return (
    <g data-stone={s.id} data-role={role} opacity={role === 'far' ? 0.78 : 1}>
      {s.islet ? <Sprite id={`islet-${s.islet}`} at={s.pos} s={SCALE.islet} /> : null}
      {role === 'current' || role === 'aimed' ? (
        <ellipse cx={stoneAt.x} cy={stoneAt.y - 30} rx={role === 'current' ? 42 : 36} ry={role === 'current' ? 46 : 40} fill="url(#gk-stone-glow)" opacity={role === 'current' ? 0.9 : 0.75} />
      ) : null}
      <Sprite id={`stone-${s.stone}`} at={stoneAt} s={SCALE.stone} />
    </g>
  );
}

export interface WorldArtProps {
  world: WorldState;
  reach: readonly Reachable[];
  aim: string | null;
  /** A creature or lantern singing right now (its id), or null. */
  singing?: string | null;
}

/**
 * The static world: islands, mist, islets and chord stones, bridges (ghost to reachable stones, solid once crossed),
 * runes, lanterns, the Hummer on its perch and the raised sky-bridges. Decorative (aria-hidden): every interactive
 * thing has a real button in the overlay above. Lumen and the companion are drawn by WorldView (rAF).
 */
export const WorldArt = memo(function WorldArt({ world, reach, aim, singing = null }: WorldArtProps): ReactElement {
  const here = world.lumen;
  const hereVisual: LumenPlace = here;
  const reachIds = new Set(reach.map((r) => r.stone));
  const allStones = ISLAND_IDS.flatMap((id) => stonesOn(world, id)).sort((a, b) => a.pos.y - b.pos.y);
  const built = world.built.map(parseKey).filter((x): x is NonNullable<ReturnType<typeof parseKey>> => x !== null);
  const runesLit = ISLANDS.arch.puzzles.length ? [0, 1, 2, 3, 4, 5].map((i) => isLit(world, `rune-${i}`)) : [];
  const hummerFriend = isFriend(world, HUMMER_CREATURE);
  const hummerSung = Boolean(world.flags['arch-hummer.sung']);
  const lanternSolved = isSolved(world, LANTERN_SET_ID);

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute overflow-visible"
      style={{ left: CANVAS.x, top: CANVAS.y, width: CANVAS.w, height: CANVAS.h }}
      viewBox={`${CANVAS.x} ${CANVAS.y} ${CANVAS.w} ${CANVAS.h}`}
      data-testid="world-art"
    >
      <defs>
        <radialGradient id="gk-glow">
          <stop offset="0" stopColor="#f3d595" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#e6b86b" stopOpacity="0.32" />
          <stop offset="1" stopColor="#e6b86b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="gk-bead-glow">
          <stop offset="0" stopColor="#f3d595" stopOpacity="0.7" />
          <stop offset="1" stopColor="#f3d595" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="gk-stone-glow">
          <stop offset="0" stopColor="#f3d595" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="#e6b86b" stopOpacity="0.16" />
          <stop offset="1" stopColor="#e6b86b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="gk-mist">
          <stop offset="0" stopColor="#cfe3e6" stopOpacity="0.28" />
          <stop offset="1" stopColor="#cfe3e6" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* far clouds (depth) */}
      <Sprite id="cloud-a" at={{ x: -300, y: 520 }} s={1.6} opacity={0.35} />
      <Sprite id="cloud-b" at={{ x: 420, y: -560 }} s={1.8} opacity={0.3} />
      <Sprite id="cloud-a" at={{ x: -1250, y: 380 }} s={1.3} opacity={0.3} />
      <Sprite id="cloud-b" at={{ x: 1100, y: 640 }} s={1.4} opacity={0.3} />

      {/* mist paths: soft wisps from Moss Hollow to every island (always walkable) */}
      <g data-layer="mist" opacity={0.8}>
        {ISLAND_IDS.filter((id) => id !== 'moss').map((id) => {
          const a = toWorld('moss', ISLANDS.moss.port);
          const b = toWorld(id, ISLANDS[id].port);
          return [0.22, 0.42, 0.62, 0.8].map((t, i) => (
            <Sprite key={`${id}-${i}`} id="mist-wisp" at={{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + 30 }} s={1.1 + (i % 2) * 0.4} opacity={0.5} />
          ));
        })}
      </g>

      {/* islands */}
      <g data-layer="islands">
        <Sprite id="land-hub" at={ISLANDS.moss.center} />
        <Sprite id="land-arch" at={ISLANDS.arch.center} />
        <Sprite id="land-lantern" at={ISLANDS.lantern.center} />
        {(Object.keys(LEGACY_ART) as IslandId[]).filter((id) => !ISLAND_SCENERY[id]).map((id) => {
          const c = ISLANDS[id].center;
          return (
            <image
              key={id}
              href={`${ART_BASE}atlas-island-${LEGACY_ART[id]}.svg`}
              x={c.x - 210}
              y={c.y - 170}
              width={420}
              height={392}
              opacity={0.92}
              data-island={id}
            />
          );
        })}
        {/* G2: islands with their own scenery (src/ui/game/islands/registry.ts ISLAND_SCENERY) */}
        {ISLAND_IDS.map((id) => {
          const Scenery = ISLAND_SCENERY[id];
          return Scenery ? <Scenery key={`scenery-${id}`} world={world} singing={singing} /> : null;
        })}
      </g>

      {/* the arch's runes: lit for each open string heard */}
      <g data-layer="runes">
        {runesLit.map((lit, i) => {
          const p = runePos(i);
          return (
            <g key={i} data-rune={i} data-lit={lit}>
              {lit ? <circle cx={p.x} cy={p.y} r={22} fill="url(#gk-glow)" /> : null}
              <g color={lit ? '#f3d595' : '#8d9bb0'} opacity={lit ? 1 : 0.55}>
                <Sprite id={`rune-${i}`} at={p} s={SCALE.rune} />
              </g>
            </g>
          );
        })}
      </g>

      {/* sky-bridges: luminous arcs once raised */}
      <g data-layer="sky">
        {ISLAND_IDS.flatMap((id) =>
          ISLANDS[id].exits
            .filter((e) => e.kind === 'sky' && exitOpen(world, e))
            .map((e) => {
              const fromPlace: LumenPlace = { island: id, stone: e.from };
              const a = standPos(world, fromPlace);
              const dest = ISLANDS[e.to];
              const b =
                dest.kind === 'authored' && (e.landing ?? dest.landing.stone)
                  ? standPos(world, { island: e.to, stone: e.landing ?? dest.landing.stone })
                  : { x: dest.center.x, y: dest.center.y };
              const crossed = world.built.includes(`sky:${e.id}`);
              return (
                <g key={e.id} data-sky={e.id}>
                  <path d={skyArc(a, b)} fill="none" stroke="#f3d595" strokeOpacity={crossed ? 0.75 : 0.5} strokeWidth={crossed ? 4 : 3} strokeDasharray={crossed ? undefined : '10 8'} />
                  <path d={skyArc(a, b)} fill="none" stroke="#f3d595" strokeOpacity={0.12} strokeWidth={14} />
                  <Sprite id="sky-gate" at={{ x: a.x + 34, y: a.y }} s={0.9} />
                </g>
              );
            }),
        )}
      </g>

      {/* bridges built (solid) */}
      <g data-layer="bridges">
        {built.map((k) => {
          const island = k.island as IslandId;
          if (!ISLANDS[island]) return null;
          const a: LumenPlace = { island, stone: k.a };
          const b: LumenPlace = { island, stone: k.b };
          // Draw from the landing / first stone toward the other.
          const [from, to] = k.a === null ? [a, b] : k.b === null ? [b, a] : [a, b];
          return <Bridge key={`${k.island}:${k.a}~${k.b}`} world={world} from={from} to={to} state="built" />;
        })}
        {/* ghost bridges to every reachable stone (the aimed one brighter) */}
        {reach
          .filter((r) => r.kind === 'bridge')
          .filter((r) => !world.built.includes(`${here.island}:${[here.stone ?? '@landing', r.stone].sort().join('~')}`))
          .map((r) => (
            <Bridge key={`ghost-${r.stone}`} world={world} from={hereVisual} to={{ island: r.island, stone: r.stone }} state={aim === r.stone ? 'aimed' : 'ghost'} />
          ))}
        {reach
          .filter((r) => r.kind === 'sky' && aim === r.stone)
          .map((r) => (
            <path key={`sky-aim-${r.stone}`} d={skyArc(standPos(world, here), standPos(world, { island: r.island, stone: r.stone }))} fill="none" stroke="#ede6d6" strokeWidth={3} strokeDasharray="6 7" />
          ))}
      </g>

      {/* islets and chord stones, back to front */}
      <g data-layer="stones">
        {allStones.map((s) => {
          const role =
            here.stone === s.id && here.island === s.island ? 'current' : aim === s.id ? 'aimed' : reachIds.has(s.id) ? 'reach' : 'far';
          return <StoneArt key={`${s.island}:${s.id}`} s={s} role={role} />;
        })}
      </g>

      {/* Lantern Bridge: three posts, lit by their chords */}
      <g data-layer="lanterns">
        {ISLANDS.lantern.stones.map((st) => {
          const id = `lantern-${st.id.replace('-open', '')}`;
          const lit = isLit(world, id);
          const p = lanternPost(st.id);
          const glass = { x: p.x + LANTERN_POST_GLASS.x * SCALE.post, y: p.y + LANTERN_POST_GLASS.y * SCALE.post };
          const chosen = world.flags['lantern.ending'] === st.id;
          return (
            <g key={id} data-lantern={id} data-lit={lit}>
              <Sprite id="lantern-post" at={p} s={SCALE.post} />
              {lit || singing === id ? <circle cx={glass.x} cy={glass.y} r={chosen ? 40 : singing === id && !lit ? 20 : 28} fill="url(#gk-glow)" /> : null}
              {lit ? <circle cx={glass.x} cy={glass.y} r={4.5} fill="#f3d595" /> : null}
            </g>
          );
        })}
        {lanternSolved ? (
          <circle
            cx={ISLANDS.lantern.center.x + (LAND_LANTERN_CLIFFS.left.x + LAND_LANTERN_CLIFFS.right.x) / 2}
            cy={ISLANDS.lantern.center.y - 30}
            r={90}
            fill="url(#gk-glow)"
            opacity={0.35}
          />
        ) : null}
      </g>

      {/* the Hummer on its perch (until it follows Lumen) */}
      {hummerFriend ? null : (
        <g data-creature={HUMMER_CREATURE} data-state={hummerSung ? 'awake' : 'sleep'}>
          {hummerSung ? <circle cx={hummerPerch().x} cy={hummerPerch().y - 16} r={26} fill="url(#gk-glow)" opacity={0.6} /> : null}
          <Sprite id={singing === HUMMER_CREATURE ? 'hummer-sing' : hummerSung ? 'hummer-awake' : 'hummer-sleep'} at={hummerPerch()} s={SCALE.hummer} />
        </g>
      )}
    </svg>
  );
});
