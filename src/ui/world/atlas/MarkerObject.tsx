import type { ReactElement } from 'react';
import type { ExerciseStatus } from '../discoveries/journeyModel';
import type { MarkerKind } from './atlasModel';

export interface MarkerObjectProps {
  kind: MarkerKind;
  status: ExerciseStatus;
  /** Anchor in island artboard units (the object stands on / hangs from this point). */
  x: number;
  y: number;
  /** Scale in artboard units (1 ≈ 70 units tall). */
  scale?: number;
  /** id of a radialGradient halo defined by the parent SVG. */
  haloId: string;
  /** A small sign of the suggested next place (a brighter outline, plus the words in the caption). */
  suggested?: boolean;
}

const IVORY = '#F4E9D6';
const IVORY_DIM = '#C8BCA6';
const ROSE = '#D67C8C';
const ROSE_LIGHT = '#E9A3AF';
const BRONZE = '#8C6A3A';
const DARK = '#2A1E16';
const MOSS = '#8FC4A2';

function Blossom({
  x,
  y,
  s = 1,
  fill = ROSE_LIGHT,
}: {
  x: number;
  y: number;
  s?: number;
  fill?: string;
}): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx={0} cy={-3} rx={2.1} ry={3.1} fill={fill} transform={`rotate(${a})`} />
      ))}
      <circle r={1.1} fill={IVORY} />
    </g>
  );
}

/**
 * The marker of a discovery as an object in the scenery: a seed that sprouts, a lantern that is lit, a bud that
 * opens, a hearth lamp, a star, an engraved stone, a wind chime. Dormant when not visited, a faint outline after a
 * visit, awake (lit, in bloom, with a soft ivory halo and blossoms) once completed. Never a badge, never a score;
 * the status is also given in words next to it. Decorative (aria-hidden by the parent SVG).
 */
export function MarkerObject({
  kind,
  status,
  x,
  y,
  scale = 1,
  haloId,
  suggested = false,
}: MarkerObjectProps): ReactElement {
  const awake = status === 'completed';
  const seen = status === 'seen';
  const body = (() => {
    switch (kind) {
      case 'seed':
        return awake ? (
          <g>
            <ellipse cx={0} cy={-2} rx={11} ry={4} fill="#2A3242" />
            <path d="M0 -4C-1 -16 1 -26 0 -38" stroke={MOSS} strokeWidth={2.4} fill="none" strokeLinecap="round" />
            <path d="M0 -22C-9 -28 -16 -24 -18 -18C-10 -16 -4 -18 0 -22Z" fill={MOSS} />
            <path d="M0 -28C9 -34 16 -30 18 -24C10 -22 4 -24 0 -28Z" fill="#5B8F72" />
            <Blossom x={0} y={-42} s={1.5} fill={ROSE} />
          </g>
        ) : (
          <g>
            <ellipse cx={0} cy={-2} rx={11} ry={4} fill="#2A3242" />
            <ellipse
              cx={0}
              cy={-10}
              rx={7}
              ry={9}
              fill={seen ? '#9A8C74' : '#6E6454'}
              stroke={IVORY}
              strokeOpacity={0.25}
            />
            <path d="M-2 -17C1 -12 -1 -7 1 -2" stroke={DARK} strokeWidth={1} fill="none" opacity={0.6} />
          </g>
        );
      case 'lantern':
        return (
          <g>
            <path d="M0 -44V-36" stroke={DARK} strokeWidth={1.4} />
            <path d="M-9 -36h18l-3 -5h-12Z" fill={DARK} />
            <path d="M-9 -34q-4 14 0 28h18q4 -14 0 -28Z" fill={awake ? '#FBE9CC' : BRONZE} />
            {awake ? <path d="M-6 -32q-3 12 0 24h12q3 -12 0 -24Z" fill={ROSE_LIGHT} opacity={0.55} /> : null}
            <path d="M-4 -33v26M4 -33v26" stroke={awake ? '#B98A45' : '#5A4026'} strokeWidth={1.2} />
            <path d="M-8 -6h16l-2.5 5h-11Z" fill={DARK} />
          </g>
        );
      case 'bud':
        return (
          <g>
            <path d="M0 0C-2 -12 2 -22 0 -32" stroke="#2F6A62" strokeWidth={2.4} fill="none" />
            <path d="M0 -12C-8 -16 -13 -12 -14 -7C-7 -6 -3 -8 0 -12Z" fill="#4F8C84" />
            {awake ? (
              <g transform="translate(0 -38)">
                {[0, 60, 120, 180, 240, 300].map((a) => (
                  <ellipse
                    key={a}
                    cx={0}
                    cy={-7}
                    rx={4.4}
                    ry={8}
                    fill={a % 120 === 0 ? '#8CC9D0' : ROSE_LIGHT}
                    transform={`rotate(${a})`}
                  />
                ))}
                <circle r={3.4} fill={IVORY} />
              </g>
            ) : (
              <path
                d="M0 -46C-7 -40 -7 -32 0 -28C7 -32 7 -40 0 -46Z"
                fill={seen ? '#7FB3A8' : '#4F7C76'}
                stroke={IVORY}
                strokeOpacity={0.25}
              />
            )}
          </g>
        );
      case 'hearth':
        return (
          <g>
            <path d="M-10 0h20l-3 -6h-14Z" fill={DARK} />
            <path d="M-6 -6v-16h12v16" fill={awake ? '#FBE9CC' : BRONZE} />
            <path d="M-8 -22h16l-8 -9Z" fill={DARK} />
            {awake ? (
              <path d="M0 -10c-3 -3 -2 -6 0 -9c2 3 3 6 0 9Z" fill={ROSE} />
            ) : (
              <path d="M-6 -14h12" stroke="#5A4026" />
            )}
          </g>
        );
      case 'star':
        return awake ? (
          <g>
            <path d="M0 -26L5 -5L26 0L5 5L0 26L-5 5L-26 0L-5 -5Z" fill={IVORY} />
            <path
              d="M0 -14L2.5 -2.5L14 0L2.5 2.5L0 14L-2.5 2.5L-14 0L-2.5 -2.5Z"
              fill="#FFF7E6"
              transform="rotate(45)"
              opacity={0.8}
            />
          </g>
        ) : (
          <path
            d="M0 -20L4 -4L20 0L4 4L0 20L-4 4L-20 0L-4 -4Z"
            fill="none"
            stroke={seen ? IVORY : IVORY_DIM}
            strokeWidth={1.6}
            strokeOpacity={seen ? 0.85 : 0.5}
          />
        );
      case 'stone':
        return (
          <g>
            <path
              d="M-17 0C-18 -9 -12 -16 -2 -17C9 -18 17 -11 17 -3C17 2 10 4 0 4C-10 4 -16 3 -17 0Z"
              fill={awake ? '#4E4470' : '#3A3654'}
            />
            <path d="M-13 -9C-7 -15 4 -15 10 -12" stroke={IVORY} strokeOpacity={0.3} fill="none" />
            <circle
              cx={0}
              cy={-7}
              r={6.5}
              fill="none"
              stroke={awake ? IVORY : IVORY_DIM}
              strokeOpacity={awake ? 0.95 : seen ? 0.6 : 0.3}
              strokeWidth={1.4}
            />
            <path
              d="M0 -12v10M-4 -7h8"
              stroke={awake ? IVORY : IVORY_DIM}
              strokeOpacity={awake ? 0.95 : seen ? 0.6 : 0.3}
              strokeWidth={1.2}
            />
            {awake ? (
              <>
                <Blossom x={-13} y={-5} s={1} fill="#C3B4E6" />
                <Blossom x={12} y={-3} s={0.9} fill={ROSE_LIGHT} />
              </>
            ) : null}
          </g>
        );
      case 'chime':
        return (
          <g>
            <path d="M0 -12V0" stroke={BRONZE} strokeWidth={1} />
            <path d="M-12 0h24" stroke={BRONZE} strokeWidth={2.4} strokeLinecap="round" />
            {[-8, -3, 2, 7].map((cx, i) => (
              <g key={cx}>
                <path d={`M${cx} 0v4`} stroke={BRONZE} strokeWidth={0.8} />
                <rect
                  x={cx - 1.6}
                  y={4}
                  width={3.2}
                  height={14 + i * 4}
                  rx={1.4}
                  fill={awake ? '#F3D9A6' : '#9A7A48'}
                />
              </g>
            ))}
            {awake ? <Blossom x={0} y={-12} s={1.2} fill={ROSE} /> : null}
          </g>
        );
    }
  })();

  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      data-marker={kind}
      data-marker-state={awake ? 'awake' : seen ? 'seen' : 'dormant'}
    >
      {awake ? <circle cx={0} cy={-18} r={46} fill={`url(#${haloId})`} /> : null}
      {suggested && !awake ? (
        <circle
          cx={0}
          cy={-18}
          r={34}
          fill="none"
          stroke={IVORY}
          strokeWidth={1.6}
          strokeDasharray="3 5"
          opacity={0.75}
        />
      ) : null}
      {body}
      {awake ? (
        <g>
          <Blossom x={-24} y={-2} s={1.1} />
          <Blossom x={22} y={-6} s={0.9} fill={IVORY} />
          <Blossom x={-14} y={4} s={0.8} fill={ROSE} />
        </g>
      ) : null}
    </g>
  );
}

/** Soft ivory halo used behind awake markers (defined once per SVG). */
export function MarkerHalo({ id }: { id: string }): ReactElement {
  return (
    <radialGradient id={id}>
      <stop offset="0" stopColor={IVORY} stopOpacity={0.45} />
      <stop offset="0.5" stopColor={ROSE_LIGHT} stopOpacity={0.14} />
      <stop offset="1" stopColor={IVORY} stopOpacity={0} />
    </radialGradient>
  );
}
