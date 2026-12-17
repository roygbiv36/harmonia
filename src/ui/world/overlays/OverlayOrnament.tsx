import type { ReactElement } from 'react';

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);

/**
 * Engraved astrolabe linework in an overlay's corner (decorative, aria-hidden by the Sheet): concentric brass rings, a
 * degree scale and a faint star, so every overlay reads as part of the observatory rather than a web dialog.
 */
export function OverlayOrnament(): ReactElement {
  const cx = 300;
  const cy = 10;
  return (
    <svg className="absolute -top-2 -right-24 h-80 w-[26rem] opacity-[0.16]" viewBox="0 0 420 320" fill="none">
      <g className="stroke-brass" strokeWidth={0.8}>
        <circle cx={cx} cy={cy} r={150} />
        <circle cx={cx} cy={cy} r={138} strokeDasharray="1 4" />
        <circle cx={cx} cy={cy} r={100} />
        <circle cx={cx} cy={cy} r={60} strokeDasharray="6 3 1 3" />
        {TICKS.map((a) => {
          const r = (a * Math.PI) / 180;
          const long = a % 30 === 0;
          const r0 = long ? 138 : 144;
          return (
            <path
              key={a}
              d={`M${cx + Math.cos(r) * r0} ${cy + Math.sin(r) * r0}L${cx + Math.cos(r) * 150} ${cy + Math.sin(r) * 150}`}
              strokeWidth={long ? 1.1 : 0.6}
            />
          );
        })}
        <path d={`M${cx - 160} ${cy + 40}Q${cx - 40} ${cy + 210} ${cx + 120} ${cy + 260}`} strokeDasharray="2 5" />
      </g>
      <path
        d="M196 118q1.6 7 8 8.5q-6.4 1.5 -8 8.5q-1.6 -7 -8 -8.5q6.4 -1.5 8 -8.5Z"
        className="fill-amber"
      />
    </svg>
  );
}
