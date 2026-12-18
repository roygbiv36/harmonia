import type { ReactElement } from 'react';
import { getVoicing } from '../../../../catalog';
import type { Voicing } from '../../../../domain';
import { ISLANDS, keptRoute, toWorld, weaveRoute, type Point, type WorldState } from '../../../../game';
import { LOOM_STONES, LOOM_WEAVE_ID, TAPESTRY } from '../../../../game/islands/loom';
import { ART_BASE } from '../../../world/classes';

/** isl-loom.svg is drawn in island-local units over this box (scripts/art/island-loom.mjs). */
export const LAND_BOX = { x: -400, y: -340, w: 800, h: 680 } as const;

/** Weft colours, one per Loom stone (the same chord is always the same colour). Rose is reserved for feedback. */
const WEFT = ['#2f6f6a', '#6a4a8a', '#8a6232', '#3f5f94', '#4f7a42', '#7a5a2a', '#2f5a7a'] as const;

export function weftColor(id: string): string {
  const i = (LOOM_STONES as readonly string[]).indexOf(id);
  return WEFT[(i < 0 ? 0 : i) % WEFT.length]!;
}

/** The part of the route that is "loose": stones after the one Lumen stepped back to (their threads will be rewoven). */
export function looseFrom(world: WorldState, route: readonly string[]): number {
  if (world.lumen.island !== 'loom' || world.lumen.stone === null) return route.length;
  const at = route.lastIndexOf(world.lumen.stone);
  return at < 0 ? route.length : at + 1;
}

/** A tiny chord box woven into the tapestry: six strings (low E left), four frets, dots, o and x (decorative). */
function WovenShape({ v, x, y, w }: { v: Voicing; x: number; y: number; w: number }): ReactElement {
  const gap = w / 5;
  const fret = gap * 1.05;
  return (
    <g transform={`translate(${x} ${y})`}>
      <line x1={0} y1={0} x2={w} y2={0} stroke="#f6ecd6" strokeWidth={2.2} />
      {[1, 2, 3, 4].map((f) => (
        <line key={f} x1={0} y1={f * fret} x2={w} y2={f * fret} stroke="#f6ecd6" strokeWidth={0.7} opacity={0.6} />
      ))}
      {v.frets.map((f, s) => (
        <g key={s}>
          <line x1={s * gap} y1={0} x2={s * gap} y2={4 * fret} stroke="#f6ecd6" strokeWidth={0.8} opacity={0.75} />
          {f === null ? (
            <path d={`M${s * gap - 2.4} -7.4l4.8 4.8M${s * gap + 2.4} -7.4l-4.8 4.8`} stroke="#f6ecd6" strokeWidth={1} />
          ) : f === 0 ? (
            <circle cx={s * gap} cy={-5} r={2.3} fill="none" stroke="#f6ecd6" strokeWidth={1} />
          ) : (
            <circle cx={s * gap} cy={(f - 0.5) * fret} r={3} fill="#f3d595" />
          )}
        </g>
      ))}
    </g>
  );
}

/**
 * The Loom's painted world (under the stones and Lumen): the island and its great loom, the tapestry woven from the
 * route walked (one band per stone, its chord symbol and shape in thread), and the threads running from each walked
 * stone up to its band. Threads past the stone Lumen stepped back to hang loose (dashed) until a new ending is walked.
 * A kept song gets a brass hem.
 */
export function LoomArt({ world, singing }: { world: WorldState; singing?: string | null }): ReactElement {
  const c = ISLANDS.loom.center;
  const route = weaveRoute(world, LOOM_WEAVE_ID);
  const kept = keptRoute(world, LOOM_WEAVE_ID);
  const isKept = route.length > 0 && kept.join(',') === route.join(',');
  const loose = looseFrom(world, route);
  const t = { x: c.x + TAPESTRY.x, y: c.y + TAPESTRY.y, w: TAPESTRY.w, h: TAPESTRY.h };
  const slots = Math.max(4, route.length);
  const bandW = t.w / slots;
  const pos = (id: string): Point => {
    const s = ISLANDS.loom.stones.find((x) => x.id === id)!;
    return toWorld('loom', s);
  };
  return (
    <g data-island-art="loom" data-route={route.join(',')} data-kept={isKept}>
      <image href={`${ART_BASE}isl-loom.svg`} x={c.x + LAND_BOX.x} y={c.y + LAND_BOX.y} width={LAND_BOX.w} height={LAND_BOX.h} />
      {/* threads: from each walked stone up to its band (behind the stones) */}
      <g data-layer="threads" fill="none" strokeLinecap="round">
        {route.map((id, i) => {
          const p = pos(id);
          const bx = t.x + bandW * (i + 0.5);
          const by = t.y + t.h + 14;
          const mid = { x: (p.x + bx) / 2, y: Math.min(p.y, by) - 30 };
          const isLoose = i >= loose;
          return (
            <g key={`${i}-${id}`}>
              <path d={`M${p.x - 8} ${p.y - 18} Q${mid.x} ${mid.y} ${bx} ${by}`} stroke={weftColor(id)} strokeWidth={5} opacity={isLoose ? 0.35 : 0.65} strokeDasharray={isLoose ? '4 7' : undefined} />
              <path d={`M${p.x - 8} ${p.y - 18} Q${mid.x} ${mid.y} ${bx} ${by}`} stroke="#f3d595" strokeWidth={1.3} opacity={isLoose ? 0.45 : 0.9} strokeDasharray={isLoose ? '4 7' : undefined} />
            </g>
          );
        })}
      </g>
      {/* the tapestry */}
      <g data-layer="tapestry">
        {route.map((id, i) => {
          const v = getVoicing(id);
          if (!v) return null;
          const x = t.x + bandW * i;
          const isLoose = i >= loose;
          const newest = i === route.length - 1 && !isKept;
          return (
            <g key={`${i}-${id}`} opacity={isLoose ? 0.45 : 1} className={newest ? 'lively:animate-body-emerge' : undefined} data-band={id}>
              <rect x={x + 1} y={t.y + 2} width={bandW - 2} height={t.h - 4} fill={weftColor(id)} />
              {/* weft lines */}
              {Array.from({ length: Math.floor((t.h - 4) / 5) }, (_, k) => (
                <line key={k} x1={x + 1} x2={x + bandW - 1} y1={t.y + 4 + k * 5} y2={t.y + 4 + k * 5} stroke="#0b1424" strokeWidth={0.8} opacity={k % 2 ? 0.22 : 0.1} />
              ))}
              <rect x={x + 1} y={t.y + 2} width={bandW - 2} height={t.h - 4} fill="none" stroke="#f6ecd6" strokeWidth={0.8} opacity={0.35} />
              <text
                x={x + bandW / 2}
                y={t.y + 34}
                textAnchor="middle"
                fontFamily="'Cormorant Garamond', Georgia, serif"
                fontWeight={700}
                fontSize={bandW > 55 ? 24 : 20}
                fill="#fbf3e2"
              >
                {v.displayName}
              </text>
              <WovenShape v={v} x={x + bandW * 0.2} y={t.y + 62} w={bandW * 0.6} />
              <text x={x + bandW / 2} y={t.y + t.h - 12} textAnchor="middle" fontSize={11} fill="#f6ecd6" opacity={0.75}>
                {i + 1}
              </text>
            </g>
          );
        })}
        {/* empty warp slots still to weave */}
        {route.length < 3
          ? Array.from({ length: 3 - route.length }, (_, k) => {
              const i = route.length + k;
              return (
                <rect key={`slot-${i}`} x={t.x + bandW * i + 4} y={t.y + 6} width={bandW - 8} height={t.h - 12} fill="none" stroke="#f6ecd6" strokeWidth={1} strokeDasharray="3 6" opacity={0.35} />
              );
            })
          : null}
        {isKept ? <rect x={t.x - 3} y={t.y - 3} width={t.w + 6} height={t.h + 6} fill="none" stroke="#c9a15a" strokeWidth={4} data-kept-hem="true" /> : null}
        {singing === LOOM_WEAVE_ID ? <ellipse cx={t.x + t.w / 2} cy={t.y + t.h / 2} rx={t.w * 0.7} ry={t.h * 0.75} fill="url(#gk-glow)" opacity={0.35} /> : null}
      </g>
    </g>
  );
}
