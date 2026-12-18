import type { ReactElement } from 'react';
import type { Voicing } from '../../../domain';
import { cx } from '../../components';

/** Number of fret rows to engrave for a voicing (at least three, enough for its highest fretted note). */
export function engravedFrets(voicing: Voicing): number {
  const max = Math.max(0, ...voicing.frets.map((f) => f ?? 0));
  return Math.max(3, Math.min(5, max));
}

export interface ShapeEngravingProps {
  voicing: Voicing;
  /** Top-left corner and size of the string grid (the open / muted marks sit above it). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Mirror for a left-handed player (low E on the right). */
  mirror?: boolean;
  /** Show finger numbers inside the dots (only where they are legible). */
  numbers?: boolean;
  /** Dots lit amber (sounding) or ivory (resting). */
  lit?: boolean;
  /** Stroke width unit (scaled with the glyph). */
  unit?: number;
}

/**
 * The chord's actual shape, engraved: six strings (low E left, or right when mirrored), the nut, fret lines, finger
 * dots (with finger numbers when large enough), open rings and muted crosses above the nut. Decorative SVG (the
 * control that holds it carries the words). Geometry comes straight from the voicing.
 */
export function ShapeEngraving({ voicing, x, y, width, height, mirror = false, numbers = false, lit = true, unit = 1 }: ShapeEngravingProps): ReactElement {
  const frets = engravedFrets(voicing);
  const sx = (i: number) => x + ((mirror ? 5 - i : i) * width) / 5;
  const fy = (f: number) => y + (f * height) / frets;
  const cell = height / frets;
  const dotR = Math.max(1.8, Math.min(width / 9, cell * 0.36));
  const markR = Math.max(1.4, Math.min(width / 16, cell * 0.22));
  const lines =
    [0, 1, 2, 3, 4, 5].map((i) => `M${sx(i)} ${fy(0)}V${fy(frets)}`).join('') +
    Array.from({ length: frets }, (_, k) => `M${sx(0)} ${fy(k + 1)}H${sx(5)}`).join('');
  return (
    <g className="pointer-events-none" data-shape={voicing.id} data-handedness={mirror ? 'left' : 'right'}>
      <path d={lines} className="stroke-ivory/55" strokeWidth={0.9 * unit} fill="none" />
      <path d={`M${x - 0.6 * unit} ${fy(0)}H${x + width + 0.6 * unit}`} className="stroke-ivory" strokeWidth={2 * unit} strokeLinecap="round" />
      {voicing.frets.map((f, i) => {
        const finger = voicing.fingers[i];
        if (f === null) {
          const cxm = sx(i);
          const cym = fy(0) - markR - 2.2 * unit;
          return (
            <path
              key={i}
              d={`M${cxm - markR} ${cym - markR}l${2 * markR} ${2 * markR}m0 ${-2 * markR}l${-2 * markR} ${2 * markR}`}
              className="stroke-ivory/80"
              strokeWidth={1 * unit}
              strokeLinecap="round"
            />
          );
        }
        if (f === 0) {
          return <circle key={i} cx={sx(i)} cy={fy(0) - markR - 2.2 * unit} r={markR} fill="none" className="stroke-ivory/85" strokeWidth={0.9 * unit} />;
        }
        const cy = fy(f) - cell / 2;
        return (
          <g key={i}>
            <circle cx={sx(i)} cy={cy} r={dotR} className={lit ? 'fill-amber' : 'fill-ivory'} />
            {numbers && finger !== null && finger !== undefined ? (
              <text
                x={sx(i)}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-night font-sans font-bold"
                style={{ fontSize: dotR * 1.35 }}
              >
                {finger}
              </text>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

export type MedallionState = 'idle' | 'selected' | 'playing';

export interface ChordMedallionProps {
  voicing: Voicing;
  x: number;
  y: number;
  r: number;
  state?: MedallionState;
  mirror?: boolean;
  /** Draw the chord symbol above the shape (default true; tiny medallions show the shape only). */
  showName?: boolean;
}

/**
 * A chord as an engraved brass medallion: the symbol on top (display serif) and the real shape below, on enamel.
 * Amber marks the chord sounding now (active sound); a brighter rim marks the selected one. Needs the gradient defs
 * from {@link MedallionDefs} in the same SVG.
 */
export function ChordMedallion({ voicing, x, y, r, state = 'idle', mirror = false, showName = true }: ChordMedallionProps): ReactElement {
  const playing = state === 'playing';
  const selected = state === 'selected';
  const w = r * 0.96;
  const h = r * (showName ? 0.62 : 0.9);
  const font = Math.max(9, Math.min(24, r * 0.46));
  const top = showName ? y - r * 0.06 : y - h / 2 + r * 0.08;
  return (
    <g data-medallion={voicing.id} data-state={state}>
      <circle cx={x + 1.5} cy={y + 3} r={r} className="fill-night-deep/70" />
      {playing ? <circle cx={x} cy={y} r={r + 8} className="fill-amber/20 stroke-amber/80" strokeWidth={1.4} /> : null}
      <circle
        cx={x}
        cy={y}
        r={r}
        fill="url(#medallion-face)"
        className={playing ? 'stroke-amber-bright' : selected ? 'stroke-amber' : 'stroke-brass'}
        strokeWidth={playing || selected ? 3 : 2}
      />
      <circle cx={x} cy={y} r={r - 4.5} fill="none" className="stroke-brass/45" strokeWidth={0.8} strokeDasharray="1.2 3" />
      {showName ? (
        <text
          x={x}
          y={y - r * 0.42}
          textAnchor="middle"
          dominantBaseline="central"
          className={cx('font-display font-semibold', playing || selected ? 'fill-amber-bright' : 'fill-ivory')}
          style={{ fontSize: font }}
        >
          {voicing.displayName}
        </text>
      ) : null}
      <ShapeEngraving voicing={voicing} x={x - w / 2} y={top} width={w} height={h} mirror={mirror} lit unit={Math.max(0.6, r / 36)} />
    </g>
  );
}

/** Gradient defs used by {@link ChordMedallion} (render once per SVG). */
export function MedallionDefs(): ReactElement {
  return (
    <defs>
      <radialGradient id="medallion-face" cx="0.45" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#24395a" />
        <stop offset="1" stopColor="#0b1424" />
      </radialGradient>
    </defs>
  );
}
