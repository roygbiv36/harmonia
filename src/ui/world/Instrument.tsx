import { useMemo, useRef } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactElement } from 'react';
import type { SoundPulse } from '../../app';
import { STANDARD_TUNING, analyzeTransition, voicingSummary } from '../../domain';
import type { Voicing } from '../../domain';
import { cx } from '../components';
import { describeStrings, displayNoteName } from '../components/fretboardText';
import type { Handedness, Orientation } from '../components/fretboardText';
import { ART_BASE } from './classes';
import { useElementSize } from './hooks';
import {
  FRET_COUNT,
  dotAlong,
  fingerDots,
  instrumentGeometry,
  laneAt,
  slotOf,
  stringAcross,
  stringMarks,
  toPoint,
  moveGesture,
  startGesture,
  type InstrumentGeometry,
  type StringGesture,
} from './model';

export interface InstrumentProps {
  voicing: Voicing;
  preview: Voicing | null;
  /** Previous chord after a move (changed fingers get a rose rim), or null. */
  previous: Voicing | null;
  orientation: Orientation;
  handedness: Handedness;
  showLabels: boolean;
  showNotes: boolean;
  pulse: SoundPulse | null;
  sounding: boolean;
  reducedMotion: boolean;
  /** Audio can sound right now (unlocked and running). Otherwise a touch unlocks on release (a valid gesture). */
  audioReady: boolean;
  /** Touch one string. `unlock` = enable sound first, inside this gesture. */
  onString: (stringIndex: number, unlock: boolean) => void;
  /** Swipe across the strings. */
  onStrum: (unlock: boolean) => void;
  /** Widest string lane, px (desktop lets the neck grow). */
  maxLane?: number;
}

/** "Play string 5, A: fret 2, middle finger (2), sounds B" / "String 6, low E: muted, not played". */
export function stringButtonName(description: string, muted: boolean): string {
  if (muted) return description;
  return `Play ${description.charAt(0).toLowerCase()}${description.slice(1)}`;
}

const GAUGE = [2.6, 2.2, 1.9, 1.5, 1.2, 1.0];

/**
 * The playable instrument: a rosewood neck with an ivory nut, brass frets on real 12-tone spacing, an inlay, six
 * strings that spread from the nut, open / muted marks and numbered finger dots. Each string lane is a real button
 * (≥ 44 px): touch plucks the string's actual pitch, a swipe across three lanes strums. While a neighbor is
 * previewed, kept fingers stay anchored, departing fingers fade and destination markers appear (never between
 * frets). String vibration and glow start at the note's scheduled offset from the audio plan.
 */
export function Instrument(props: InstrumentProps): ReactElement {
  const { voicing, preview, previous, orientation, handedness, showNotes, showLabels, pulse, sounding, reducedMotion } = props;
  const [ref, size] = useElementSize<HTMLDivElement>({ width: 360, height: 280 });
  const g = useMemo(
    () => instrumentGeometry({ width: size.width, height: size.height, orientation, handedness, showNotes, maxLane: props.maxLane }),
    [size.width, size.height, orientation, handedness, showNotes, props.maxLane],
  );
  const strings = useMemo(() => describeStrings(voicing, previous), [voicing, previous]);
  const names = useMemo(() => voicingSummary(voicing).noteNames, [voicing]);
  const dots = useMemo(() => fingerDots(voicing, preview), [voicing, preview]);
  const marks = useMemo(() => stringMarks(voicing, preview), [voicing, preview]);
  const changedFingers = useMemo(() => {
    if (!previous || previous.id === voicing.id) return new Set<number>();
    const t = analyzeTransition(previous, voicing);
    return new Set<number>([...t.added.map((p) => p.finger), ...t.moved.map((m) => m.finger)]);
  }, [previous, voicing]);

  const portrait = orientation === 'portrait';
  const pt = (across: number, along: number) => toPoint(g, across, along);
  const nut = g.alongs[0]!;
  const last = g.alongs[FRET_COUNT]!;
  const mid = g.acrossStart + 3 * g.lane;
  const halfAt = (along: number) => {
    const t = Math.max(0, Math.min(1, (along - nut) / (last - nut)));
    return (2.5 * g.lane) * (0.86 + 0.14 * t) + g.lane * 0.36;
  };
  const poly = (pairs: [number, number][]) => pairs.map(([a, l]) => { const p = pt(a, l); return `${p.x},${p.y}`; }).join(' ');
  const neckTop = nut - 4;
  const neck = poly([
    [mid - halfAt(neckTop), neckTop],
    [mid + halfAt(neckTop), neckTop],
    [mid + halfAt(g.neckEnd), g.neckEnd],
    [mid - halfAt(g.neckEnd), g.neckEnd],
  ]);
  const dotR = Math.max(10, Math.min(15, g.lane * 0.3, (g.alongs[4]! - g.alongs[3]!) * 0.36));
  const pulseHere = pulse && pulse.voicingId === voicing.id ? pulse : null;

  // ------------------------------------------------------------------ gestures
  const gesture = useRef<{ g: StringGesture; unlocked: boolean } | null>(null);
  const laneFromEvent = (e: PointerEvent<HTMLDivElement>): number | null => {
    const r = e.currentTarget.getBoundingClientRect();
    return laneAt(g, e.clientX - r.left, e.clientY - r.top);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const lane = laneFromEvent(e);
    if (lane === null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety (keeps the swipe when leaving the box)
    }
    gesture.current = { g: startGesture(lane), unlocked: props.audioReady };
    // Sound already on: pluck immediately for the lowest latency. Otherwise wait for the release, which browsers
    // accept as the user activation that may start audio.
    if (props.audioReady) props.onString(lane, false);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const current = gesture.current;
    if (!current) return;
    const { gesture: next, becameStrum } = moveGesture(current.g, laneFromEvent(e));
    current.g = next;
    if (becameStrum && current.unlocked) props.onStrum(false);
  };
  const onPointerUp = (): void => {
    const current = gesture.current;
    gesture.current = null;
    if (!current || current.unlocked) return;
    if (current.g.strummed) props.onStrum(true);
    else if (current.g.first !== null) props.onString(current.g.first, true);
  };
  // Keyboard (Enter / Space) on a string button: pointer clicks were already handled above (detail > 0).
  const onKeyClick = (e: MouseEvent<HTMLButtonElement>, stringIndex: number): void => {
    if (e.detail > 0) return;
    props.onString(stringIndex, !props.audioReady);
  };

  const vibrate: CSSProperties = portrait
    ? ({ '--vibrate-x': 1, '--vibrate-y': 0 } as CSSProperties)
    : ({ '--vibrate-x': 0, '--vibrate-y': 1 } as CSSProperties);
  const lowFirst = g.order[0] === 0;

  return (
    <div
      ref={ref}
      className="relative size-full touch-none select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      data-orientation={orientation}
      data-handedness={handedness}
      data-testid="instrument"
    >
      <svg
        role="img"
        aria-label={`${voicing.displayName} chord diagram`}
        className="absolute inset-0 overflow-visible"
        width={g.width}
        height={g.height}
      >
        <defs>
          <pattern
            id="w-wood"
            patternUnits="userSpaceOnUse"
            width={200}
            height={600}
            patternTransform={portrait ? `translate(${mid - 100} 0)` : `rotate(90) translate(${mid - 100} 0)`}
          >
            <image href={`${ART_BASE}fretboard-wood.svg`} width={200} height={600} preserveAspectRatio="none" />
          </pattern>
          <linearGradient id="w-neck-shade" x1={portrait ? 0 : 0} y1={portrait ? 0 : 0} x2={portrait ? 1 : 0} y2={portrait ? 0 : 1}>
            <stop offset="0" stopColor="#070d18" stopOpacity="0.55" />
            <stop offset="0.18" stopColor="#070d18" stopOpacity="0" />
            <stop offset="0.5" stopColor="#f4e9d6" stopOpacity="0.05" />
            <stop offset="0.82" stopColor="#070d18" stopOpacity="0" />
            <stop offset="1" stopColor="#070d18" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="w-neck-fade" x1="0" y1="0" x2={portrait ? 0 : 1} y2={portrait ? 1 : 0}>
            <stop offset="0.78" stopColor="#070d18" stopOpacity="0" />
            <stop offset="1" stopColor="#070d18" stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id="w-fret" x1="0" y1="0" x2={portrait ? 0 : 1} y2={portrait ? 1 : 0}>
            <stop offset="0" stopColor="#f3d595" />
            <stop offset="0.5" stopColor="#c9a15a" />
            <stop offset="1" stopColor="#7a5c34" />
          </linearGradient>
          <radialGradient id="w-dot" cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#fbe7bd" />
            <stop offset="0.55" stopColor="#e6b86b" />
            <stop offset="1" stopColor="#b98a45" />
          </radialGradient>
        </defs>

        {/* shadow under the neck, then the wood, its rounded shading and ivory binding */}
        <polygon points={neck} className="fill-night-deep/70" transform={portrait ? 'translate(3 5)' : 'translate(5 3)'} />
        <polygon points={neck} fill="url(#w-wood)" />
        <polygon points={neck} fill="url(#w-neck-shade)" />
        <polygon points={neck} fill="url(#w-neck-fade)" />
        {[-1, 1].map((side) => {
          const a = pt(mid + side * (halfAt(neckTop) - 1.5), neckTop);
          const b = pt(mid + side * (halfAt(g.neckEnd) - 1.5), g.neckEnd);
          return <line key={side} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-ivory/35" strokeWidth={1.4} />;
        })}

        {/* frets on real spacing */}
        {g.alongs.slice(1).map((along, i) => {
          const a = pt(mid - halfAt(along), along);
          const b = pt(mid + halfAt(along), along);
          return (
            <g key={i} data-fret-wire={i + 1}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="url(#w-fret)" strokeWidth={3} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-amber-bright/60" strokeWidth={0.8} transform={portrait ? 'translate(0 -0.8)' : 'translate(-0.8 0)'} />
            </g>
          );
        })}

        {/* bone nut */}
        {(() => {
          const a = pt(mid - halfAt(nut) - 1, nut);
          const b = pt(mid + halfAt(nut) + 1, nut);
          return (
            <g data-fret-wire={0}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-[#e9dcc2]" strokeWidth={7} strokeLinecap="round" />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-white/50" strokeWidth={1.2} transform={portrait ? 'translate(0 -2)' : 'translate(-2 0)'} />
            </g>
          );
        })()}

        {/* fret numbers beside the neck */}
        {[1, 2, 3, 4].map((f) => {
          const across = handedness === 'left' && portrait ? g.acrossStart + 6 * g.lane + 9 : portrait ? g.acrossStart - 9 : g.acrossStart + 6 * g.lane + 10;
          const p = pt(across, dotAlong(g, f));
          return (
            <text key={f} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory-dim text-[11px] font-medium">
              {f}
            </text>
          );
        })}

        {/* strings */}
        {[0, 1, 2, 3, 4, 5].map((s) => {
          const a = pt(stringAcross(g, s, nut), nut);
          const b = pt(stringAcross(g, s, g.neckEnd), g.neckEnd);
          const muted = voicing.frets[s] === null;
          const p = pulseHere?.strings.find((x) => x.string === s);
          const delay = p ? `${Math.round(p.offset * 1000)}ms` : undefined;
          const wound = s < 3;
          return (
            <g key={`${s}-${pulseHere?.seq ?? 0}`} data-string-line={s}>
              <g
                className={cx(p && !reducedMotion && 'lively:animate-string-vibrate')}
                style={p ? { ...vibrate, animationDelay: delay } : undefined}
              >
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-night-deep/60" strokeWidth={GAUGE[s]! + 1.6} transform={portrait ? 'translate(1.2 1.5)' : 'translate(1.5 1.2)'} />
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className={cx(wound ? 'stroke-[#d4bc8e]' : 'stroke-string', muted && 'opacity-45')}
                  strokeWidth={GAUGE[s]}
                />
                {wound ? (
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-[#7a6040]/60" strokeWidth={GAUGE[s]} strokeDasharray="0.6 1.4" />
                ) : null}
              </g>
              {p && !reducedMotion ? (
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className="stroke-amber opacity-0 animate-string-glow"
                  strokeWidth={GAUGE[s]! + 2.5}
                  strokeLinecap="round"
                  style={{ animationDelay: delay }}
                />
              ) : null}
              {p && reducedMotion && sounding ? (
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-amber/80" strokeWidth={GAUGE[s]! + 1.5} />
              ) : null}
            </g>
          );
        })}

        {/* open / muted marks above the nut, with the preview's destination where it changes */}
        {marks.map((m) => {
          const c = pt(stringAcross(g, m.string, nut), g.markerAlong);
          const mark = (kind: 'open' | 'muted' | 'fretted', cls: string, dashed = false) =>
            kind === 'open' ? (
              <circle cx={c.x} cy={c.y} r={6} fill="none" className={cls} strokeWidth={1.6} strokeDasharray={dashed ? '2 2' : undefined} />
            ) : kind === 'muted' ? (
              <path d={`M${c.x - 5} ${c.y - 5}l10 10m0 -10l-10 10`} className={cls} strokeWidth={1.8} strokeLinecap="round" />
            ) : null;
          return (
            <g key={m.string} data-mark={m.now} data-next={m.next ?? undefined}>
              {mark(m.now, m.next ? 'stroke-ivory/35' : 'stroke-ivory')}
              {m.next ? mark(m.next, 'stroke-rose-light', true) : null}
              {m.next === 'fretted' ? <circle cx={c.x} cy={c.y} r={2.2} className="fill-rose-light" /> : null}
            </g>
          );
        })}

        {/* finger dots: held / anchored / departing / arriving */}
        {dots.map((d) => {
          const c = pt(stringAcross(g, d.string, dotAlong(g, d.fret)), dotAlong(g, d.fret));
          const changed = d.state === 'held' && changedFingers.has(d.finger);
          return (
            <g key={d.key} data-dot={d.state} data-finger={d.finger} data-string={d.string} data-fret={d.fret} className={cx(d.state === 'departing' && 'lively:transition-opacity')}>
              {d.state === 'arriving' ? (
                <g className="lively:animate-destination">
                  <circle cx={c.x} cy={c.y} r={dotR} className="fill-night/60 stroke-rose-light" strokeWidth={2} strokeDasharray="4 2.5" />
                  <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className="fill-rose-light text-[13px] font-bold">
                    {d.finger}
                  </text>
                </g>
              ) : d.state === 'departing' ? (
                <g>
                  <circle cx={c.x} cy={c.y} r={dotR} className="fill-amber/20 stroke-ivory/50" strokeWidth={1.2} strokeDasharray="2.5 2.5" />
                  <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory/60 text-[13px] font-bold">
                    {d.finger}
                  </text>
                </g>
              ) : (
                <g>
                  <circle cx={c.x + 1} cy={c.y + 2} r={dotR} className="fill-night-deep/60" />
                  {changed ? <circle cx={c.x} cy={c.y} r={dotR + 3.5} fill="none" className="stroke-rose" strokeWidth={2} /> : null}
                  {d.state === 'anchored' ? <circle cx={c.x} cy={c.y} r={dotR + 3.5} fill="none" className="stroke-ivory" strokeWidth={1.4} /> : null}
                  <circle cx={c.x} cy={c.y} r={dotR} fill="url(#w-dot)" className="stroke-[#8a6a3a]" strokeWidth={1} />
                  <text x={c.x} y={c.y + 0.5} textAnchor="middle" dominantBaseline="central" className="fill-night text-[13px] font-bold">
                    {d.finger}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* string labels and (on request) note names */}
        {showLabels
          ? [0, 1, 2, 3, 4, 5].map((s) => {
              const p = pt(portrait ? stringAcross(g, s, g.neckEnd) : stringAcross(g, s, nut), g.labelAlong);
              return (
                <text key={s} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory text-[12px] font-semibold tracking-wide">
                  {STANDARD_TUNING.stringLabels[s]}
                </text>
              );
            })
          : null}
        {showNotes && g.noteAlong !== null
          ? [0, 1, 2, 3, 4, 5].map((s) => {
              const p = pt(portrait ? stringAcross(g, s, g.neckEnd) : laneCenterLandscape(g, s), g.noteAlong!);
              const n = names[s];
              return (
                <text key={s} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-amber-bright text-[12px] font-semibold" data-note={s}>
                  {n ? displayNoteName(n) : '×'}
                </text>
              );
            })
          : null}
      </svg>

      {/* one real button per string lane, in visual reading order */}
      <div role="group" aria-label={`Strings of ${voicing.displayName}, ${lowFirst ? 'low E first' : 'high E first'}`} className="absolute inset-0">
        {g.order.map((s) => {
          const slot = slotOf(g, s);
          const st = strings[s]!;
          const muted = st.fret === null;
          const box = portrait
            ? { left: g.acrossStart + slot * g.lane, top: g.markerAlong - 10, width: g.lane, height: g.neckEnd - g.markerAlong + 10 }
            : { top: g.acrossStart + slot * g.lane, left: g.markerAlong - 10, height: g.lane, width: g.neckEnd - g.markerAlong + 10 };
          return (
            <button
              key={s}
              type="button"
              data-string={s}
              aria-label={stringButtonName(st.description, muted)}
              onClick={(e) => onKeyClick(e, s)}
              className="absolute rounded-lg outline-offset-[-3px] focus-visible:bg-amber/10"
              style={box}
            />
          );
        })}
      </div>
      {handedness === 'left' ? (
        <p className="pointer-events-none absolute top-0 right-1 text-[11px] font-medium text-ivory-dim">Mirrored for left hand</p>
      ) : null}
    </div>
  );
}

/** Lane centre for note names in landscape (labels sit before the nut, names after the neck). */
function laneCenterLandscape(g: InstrumentGeometry, s: number): number {
  return g.acrossStart + (slotOf(g, s) + 0.5) * g.lane;
}
