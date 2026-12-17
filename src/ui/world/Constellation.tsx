import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from 'react';
import type { SoundPulse } from '../../app';
import type { NeighborSuggestion, Voicing } from '../../domain';
import { cx } from '../components';
import { stringOrder } from '../components/fretboardLayout';
import type { Handedness } from '../components/fretboardText';
import { ART_BASE } from './classes';
import {
  CENTER,
  STAGE,
  bodyPixelRadius,
  fitStage,
  keepsPhrase,
  keyboardOrder,
  layoutConstellation,
  voicePosition,
  type VoiceState,
} from './model';
import { useElementSize, usePulseBase } from './hooks';

/** Height of the band under the stage reserved for the dock and the preview strip, px. */
export const DOCK_BAND_PX = 60;
/** Band kept free under the stage while a neighbor is previewed (the preview strip), px. */
export const PREVIEW_BAND_PX = 76;

export interface ConstellationProps {
  current: Voicing;
  preview: Voicing | null;
  /** Neighbor suggestions to show (already filtered by the storyboard step). */
  suggestions: NeighborSuggestion[];
  voices: VoiceState[];
  /** Strings the preview would change (rose dashed rings on their voices). */
  changing: number[];
  pulse: SoundPulse | null;
  /** True while anything sounds (amber = active sound). */
  sounding: boolean;
  reducedMotion: boolean;
  handedness: Handedness;
  /** Id of a body that is emerging for the first time (storyboard). */
  emergingId: string | null;
  onPreview: (id: string) => void;
  onPlayCurrent: () => void;
  /** Renders the preview card inside the previewed body's list item (so Move here belongs to that chord). */
  renderPreview: (suggestion: NeighborSuggestion) => ReactNode;
  /** Bottom dock content when nothing is previewed (storyboard invitation, transition caption, empty state). */
  dock: ReactNode;
  /** Top-right corner control (legend). */
  corner: ReactNode;
  /** Other names the current chord's notes can be heard as (ambiguity is shown, not hidden). */
  alsoHeardAs: string[];
  /** Focus target after a commit: increments to move focus to the central body. */
  focusCenterToken: number;
  /** Harmonic region (decoration only): picks the island variant with that region's blossoms and foliage. */
  regionId?: string;
  /** A Moment just happened (marker id): a small bloom opens around the central body. */
  moment?: string | null;
  /** Storyboard: slot overrides so the invited chord sits near the invitation (voicing id → slot). */
  pinned?: Readonly<Record<string, number>>;
  /** Listening heard the current chord (match): the body answers with a glow (key = the heard strum's seq). */
  heardGlow?: number | null;
}

/** "Em7, 1 finger moves, keeps E, G, B. Preview" (counts and spelled notes from the domain). */
export function bodyLabel(current: Voicing, s: NeighborSuggestion, previewed: boolean): string {
  const moves = s.transition.movementCount;
  const move = moves === 0 ? 'no fingers move' : moves === 1 ? '1 finger moves' : `${moves} fingers move`;
  return `${s.voicing.displayName}, ${move}, ${keepsPhrase(current, s.voicing)}. ${previewed ? 'Previewing' : 'Preview'}`;
}

/**
 * A neighbor medallion's face, in screen px: the chord name on top, an engraved shape (nut, three frets, finger
 * dots, muted crosses) and the finger-movement dots along the lower rim. Decorative (the button carries the name).
 */
function MedallionFace({
  voicing,
  x,
  y,
  r,
  moves,
  active,
  mirror,
}: {
  voicing: Voicing;
  x: number;
  y: number;
  r: number;
  moves: number;
  active: boolean;
  mirror: boolean;
}): ReactElement {
  const w = r * 0.98;
  const h = r * 0.5;
  const frets = 3;
  const left = x - w / 2;
  const top = y + r * 0.02;
  const sx = (i: number) => left + ((mirror ? 5 - i : i) * w) / 5;
  const fy = (f: number) => top + (f * h) / frets;
  const dotR = Math.max(2.3, w / 12);
  const lines =
    [0, 1, 2, 3, 4, 5].map((i) => `M${sx(i)} ${fy(0)}V${fy(frets)}`).join('') +
    [1, 2, 3].map((f) => `M${sx(0)} ${fy(f)}H${sx(5)}`).join('');
  const font = Math.max(12, Math.min(22, r * 0.44));
  const n = Math.min(moves, 4);
  const dotGap = Math.max(6, r * 0.2);
  return (
    <g className="pointer-events-none" data-handedness={mirror ? 'left' : 'right'} data-moves={moves}>
      <text
        x={x}
        y={y - r * 0.4}
        textAnchor="middle"
        dominantBaseline="central"
        className={cx('font-display font-semibold', active ? 'fill-amber-bright' : 'fill-ivory')}
        style={{ fontSize: font }}
      >
        {voicing.displayName}
      </text>
      <path d={lines} className="stroke-ivory/50" strokeWidth={0.9} />
      <path d={`M${left - 0.5} ${fy(0)}H${left + w + 0.5}`} className="stroke-ivory/90" strokeWidth={1.8} strokeLinecap="round" />
      {voicing.frets.map((f, i) =>
        f !== null && f > 0 && f <= frets ? (
          <circle key={i} cx={sx(i)} cy={fy(f) - h / (frets * 2)} r={dotR} className="fill-amber" />
        ) : f === null ? (
          <path key={i} d={`M${sx(i) - 1.6} ${fy(0) - 4.4}l3.2 3.2m0 -3.2l-3.2 3.2`} className="stroke-ivory/75" strokeWidth={1} strokeLinecap="round" />
        ) : null,
      )}
      {Array.from({ length: n }, (_, i) => (
        <circle key={i} cx={x + (i - (n - 1) / 2) * dotGap} cy={y + r * 0.73} r={Math.max(2, r * 0.075)} className="fill-amber-bright" />
      ))}
    </g>
  );
}

/**
 * The harmonic landscape: the island and flowering tree (art), the current chord as a luminous central body with six
 * string voices, and its reachable neighbors as medallions on one orbit ring, joined by paths whose width and dash
 * encode finger movement and shared notes. Bodies are real buttons in a labelled list: Tab moves through them,
 * arrow keys move around the ring, Enter previews. Placement is decorative (see model/constellation.ts).
 */
export function Constellation(props: ConstellationProps): ReactElement {
  const { current, preview, suggestions, voices, changing, pulse, sounding, reducedMotion, handedness } = props;
  const [ref, size] = useElementSize<HTMLElement>({ width: 390, height: 420 });
  const layout = useMemo(() => layoutConstellation(suggestions, props.pinned), [suggestions, props.pinned]);
  const ordered = useMemo(() => keyboardOrder(layout.bodies), [layout]);
  const listRef = useRef<HTMLUListElement>(null);
  const centerRef = useRef<HTMLButtonElement>(null);

  // Fit the stage above the dock band (storyboard line, transition caption or the compact preview strip), so
  // previewing never hides the bodies or the path.
  // The preview strip is a little taller than the dock line (two lines of words), so its band is too.
  const { scale: s, ox, oy } = fitStage(size.width, size.height, preview ? PREVIEW_BAND_PX : DOCK_BAND_PX);
  const bodyR = bodyPixelRadius(s);
  const px = (x: number) => ox + x * s;
  const py = (y: number) => oy + y * s;

  useEffect(() => {
    if (props.focusCenterToken > 0) centerRef.current?.focus();
  }, [props.focusCenterToken]);

  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>): void => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = ordered
      .map((b) => listRef.current?.querySelector<HTMLButtonElement>(`button[data-body="${b.id}"]`))
      .filter((b): b is HTMLButtonElement => !!b);
    const index = buttons.findIndex((b) => b === document.activeElement);
    if (index < 0 || buttons.length === 0) return;
    e.preventDefault();
    let next = index;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else next = (index - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const order = stringOrder('portrait', handedness);
  const pulseHere = pulse && pulse.voicingId === current.id ? pulse : null;
  const pulseBase = usePulseBase(pulseHere);
  const glowStyle: CSSProperties = { stopColor: 'var(--color-region-glow)' };
  const centerSize = Math.max(56, CENTER.r * 2 * s + 8);
  const bodySize = bodyR * 2 + 4;

  return (
    <section
      ref={ref}
      aria-label="Harmonic landscape"
      data-handedness={handedness}
      className="relative z-10 min-h-[15rem] flex-[1.4] select-none has-[[data-legend-open]]:z-40"
      data-testid="constellation"
      style={{ '--dock-band': `${DOCK_BAND_PX}px` } as CSSProperties}
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${size.width} ${size.height}`}
      >
        <defs>
          <radialGradient id="w-center-glow">
            <stop offset="0" style={glowStyle} stopOpacity="0.55" />
            <stop offset="0.45" style={glowStyle} stopOpacity="0.18" />
            <stop offset="1" style={glowStyle} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="w-orb" cx="0.42" cy="0.38" r="0.7">
            <stop offset="0" stopColor="#fff6df" />
            <stop offset="0.45" stopColor="#f1cd8e" />
            <stop offset="0.85" stopColor="#c9a15a" />
            <stop offset="1" stopColor="#8a6a3a" />
          </radialGradient>
          <radialGradient id="w-medallion" cx="0.45" cy="0.35" r="0.75">
            <stop offset="0" stopColor="#24395a" />
            <stop offset="1" stopColor="#0b1424" />
          </radialGradient>
          <radialGradient id="w-lantern">
            <stop offset="0" stopColor="#f1cd8e" stopOpacity="0.9" />
            <stop offset="1" stopColor="#e6b86b" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g transform={`translate(${ox} ${oy}) scale(${s})`}>
          {/* musical light falls on the tree */}
          <circle
            cx={CENTER.x}
            cy={CENTER.y}
            r={128}
            fill="url(#w-center-glow)"
            className={cx('lively:transition-opacity lively:duration-300', sounding ? 'opacity-100' : 'opacity-70')}
          />
          <image href={`${ART_BASE}island-${props.regionId ?? 'moss'}.svg`} x={0} y={0} width={STAGE.width} height={470} preserveAspectRatio="xMidYMin meet" />
          {/* lantern glows brighten while sound plays */}
          {[
            [122, 254],
            [268, 250],
          ].map(([x, y]) => (
            <circle
              key={x}
              cx={x}
              cy={y}
              r={22}
              fill="url(#w-lantern)"
              className={cx(
                'lively:transition-opacity lively:duration-300',
                sounding ? 'opacity-90' : 'opacity-35 lively:animate-lantern',
              )}
            />
          ))}

          {/* paths: a dark under-stroke (cut-paper legibility) and the encoded stroke */}
          {layout.paths.map((p) => {
            const active = preview?.id === p.id;
            const invited = !active && props.emergingId === p.id;
            const dim = preview !== null && !active;
            return (
              <g key={`${current.id}-${p.id}`} data-path={p.id} data-dash={p.dash} data-width={p.width} data-invited={invited ? 'true' : undefined} className={cx(dim && 'opacity-35')}>
                {/* a dark halo keeps the path readable over blossoms and foliage */}
                <path d={p.d} fill="none" strokeWidth={p.width + 6} strokeLinecap="round" className="stroke-night-deep/80" />
                {invited ? <path d={p.d} fill="none" strokeWidth={p.width + 10} strokeLinecap="round" className="stroke-ivory/20" /> : null}
                <path
                  d={p.d}
                  fill="none"
                  strokeWidth={p.width}
                  strokeLinecap="round"
                  strokeDasharray={p.dasharray}
                  className={cx(
                    active ? 'stroke-amber lively:animate-path-illuminate' : invited ? 'stroke-ivory' : 'stroke-(--color-region-accent)',
                    !active && !invited && 'opacity-90',
                  )}
                />
              </g>
            );
          })}

          {/* the current chord: a luminous body */}
          <circle cx={CENTER.x} cy={CENTER.y + 3} r={CENTER.r} className="fill-night-deep/60" />
          <circle cx={CENTER.x} cy={CENTER.y} r={CENTER.r} fill="url(#w-orb)" className="stroke-amber-bright" strokeWidth={1.2} />
          <ellipse
            cx={CENTER.x}
            cy={CENTER.y}
            rx={CENTER.r + 10}
            ry={CENTER.r * 0.42}
            fill="none"
            className="stroke-amber/45"
            strokeWidth={0.8}
            transform={`rotate(-18 ${CENTER.x} ${CENTER.y})`}
          />

          {/* listening heard this chord: a warm ring answers (a static ring under reduced motion) */}
          {props.heardGlow != null ? (
            <circle
              key={`heard-${props.heardGlow}`}
              cx={CENTER.x}
              cy={CENTER.y}
              r={CENTER.r + 7}
              fill="none"
              className="origin-center stroke-amber-bright/80 [transform-box:fill-box] lively:animate-heard-glow"
              strokeWidth={5}
              data-testid="heard-glow"
              aria-hidden="true"
            />
          ) : null}

          {/* a Moment: a small ring of ivory petals opens around the body (static under reduced motion) */}
          {props.moment ? (
            <g key={props.moment} data-testid="moment-bloom" className="origin-center [transform-box:fill-box] lively:animate-bloom" aria-hidden="true">
              {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                <ellipse
                  key={a}
                  cx={CENTER.x}
                  cy={CENTER.y - CENTER.r - 9}
                  rx={4}
                  ry={7}
                  className="fill-ivory/80 stroke-amber/60"
                  strokeWidth={0.6}
                  transform={`rotate(${a} ${CENTER.x} ${CENTER.y})`}
                />
              ))}
            </g>
          ) : null}

          {/* six string voices around it */}
          {order.map((stringIndex, slot) => {
            const p = voicePosition(slot);
            const state = voices[stringIndex] ?? 'plain';
            const willChange = changing.includes(stringIndex);
            const pulsed = pulseHere?.strings.find((x) => x.string === stringIndex);
            return (
              <g key={stringIndex} data-voice={stringIndex} data-state={state}>
                <circle cx={p.x} cy={p.y} r={state === 'changed' ? 9.5 : 7} className="fill-night-deep/75" />
                {state === 'muted' ? (
                  <g>
                    <circle cx={p.x} cy={p.y} r={4.2} className="fill-night-deep stroke-ivory/25" strokeWidth={0.8} />
                    <path d={`M${p.x - 2} ${p.y - 2}l4 4m0 -4l-4 4`} className="stroke-ivory/35" strokeWidth={0.8} />
                  </g>
                ) : state === 'changed' ? (
                  <rect x={p.x - 5.6} y={p.y - 5.6} width={11.2} height={11.2} transform={`rotate(45 ${p.x} ${p.y})`} className="fill-rose stroke-rose-light" strokeWidth={1} />
                ) : (
                  <circle cx={p.x} cy={p.y} r={4.4} className={state === 'kept' ? 'fill-amber stroke-amber-bright' : 'fill-ivory stroke-amber/60'} strokeWidth={0.8} />
                )}
                {willChange ? (
                  <circle cx={p.x} cy={p.y} r={8} fill="none" className="stroke-rose-light" strokeWidth={1.2} strokeDasharray="2 2" />
                ) : null}
                {pulsed && !reducedMotion ? (
                  <circle
                    key={`${pulseHere!.seq}-${stringIndex}`}
                    cx={p.x}
                    cy={p.y}
                    r={7}
                    className="origin-center fill-amber/70 [transform-box:fill-box] animate-voice-pulse"
                    style={{ animationDelay: `${pulseBase + Math.round(pulsed.offset * 1000)}ms` }}
                  />
                ) : null}
                {pulsed && reducedMotion && sounding ? (
                  <circle cx={p.x} cy={p.y} r={7.5} fill="none" className="stroke-amber" strokeWidth={1.4} />
                ) : null}
              </g>
            );
          })}
        </g>

        {/* neighbor medallions, in screen pixels so they stay ≥ 56 px across and crisp */}
        {layout.bodies.map((b) => {
          const active = preview?.id === b.id;
          const emerging = props.emergingId === b.id;
          const x = px(b.x);
          const y = py(b.y);
          return (
            <g key={b.id} data-medallion={b.id} className={cx(emerging && 'lively:animate-body-emerge', 'origin-center [transform-box:fill-box]')}>
              {active || emerging ? (
                <circle cx={x} cy={y} r={bodyR + 7} className="fill-amber/15 stroke-amber/70" strokeWidth={1.2} />
              ) : null}
              <circle cx={x + 1} cy={y + 3} r={bodyR} className="fill-night-deep/75" />
              <circle cx={x} cy={y} r={bodyR} fill="url(#w-medallion)" className={active ? 'stroke-amber' : 'stroke-brass'} strokeWidth={active ? 2.5 : 1.6} />
              <circle cx={x} cy={y} r={bodyR - 4} fill="none" className="stroke-brass/40" strokeWidth={0.8} strokeDasharray="1.2 3" />
              <MedallionFace
                voicing={b.suggestion.voicing}
                x={x}
                y={y}
                r={bodyR}
                moves={b.suggestion.transition.movementCount}
                active={active}
                mirror={handedness === 'left'}
              />
            </g>
          );
        })}
      </svg>

      {/* HTML layer: the central body (plays the chord), the neighbor list, the legend corner and the dock */}
      <button
        ref={centerRef}
        type="button"
        onClick={props.onPlayCurrent}
        aria-label={`${current.displayName}, current chord. Play`}
        className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
        style={{ left: px(CENTER.x), top: py(CENTER.y), width: centerSize, height: centerSize }}
        data-testid="current-body"
      >
        <span
          id="explore-current-chord"
          className="font-display font-semibold leading-none text-night"
          style={{ fontSize: Math.max(17, Math.min(30, 25 * s)) }}
        >
          {current.displayName}
        </span>
      </button>

      {props.alsoHeardAs.length > 0 ? (
        <p
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full bg-night/70 px-2 py-0.5 text-xs text-ivory"
          style={{ left: px(CENTER.x), top: py(CENTER.y - CENTER.r) - 4 }}
        >
          Also heard as {props.alsoHeardAs.join(', ')}
        </p>
      ) : null}
      <ul ref={listRef} aria-label="Nearby chords" onKeyDown={onListKeyDown} className="pointer-events-none absolute inset-0 z-10">
        {layout.bodies.map((b) => {
          const sug = b.suggestion;
          const active = preview?.id === b.id;
          return (
            <li key={b.id}>
              <button
                type="button"
                data-body={b.id}
                aria-pressed={active}
                aria-label={bodyLabel(current, sug, active)}
                onClick={() => props.onPreview(b.id)}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{ left: px(b.x), top: py(b.y), width: bodySize, height: bodySize }}
              />
              {active ? props.renderPreview(sug) : null}
            </li>
          );
        })}
      </ul>

      <div className="absolute top-1 right-1 z-20">{props.corner}</div>
      {preview === null ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center px-2 pt-12 pb-1">
          {props.dock}
        </div>
      ) : null}
    </section>
  );
}
