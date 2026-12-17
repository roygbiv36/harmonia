import { useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactElement } from 'react';
import type { SoundPulse } from '../../app';
import { stringMarkWord } from '../../app';
import type { StringVerdict } from '../../audio/listen';
import { STANDARD_TUNING, analyzeTransition, voicingSummary } from '../../domain';
import type { Voicing } from '../../domain';
import { cx } from '../components';
import { describeStrings, displayNoteName } from '../components/fretboardText';
import type { Handedness, Orientation } from '../components/fretboardText';
import { ART_BASE } from './classes';
import { useElementSize, usePulseBase } from './hooks';
import {
  FRET_COUNT,
  dotAlong,
  extraFrets,
  fingerDots,
  instrumentGeometry,
  laneAt,
  slotOf,
  stringAcross,
  stringMarks,
  toPoint,
  voiceStates,
  moveGesture,
  startGesture,
  type InstrumentGeometry,
  type StringGesture,
} from './model';

export interface InstrumentProps {
  voicing: Voicing;
  preview: Voicing | null;
  /** Previous chord after a move (strings whose pitch changed get a rose rim), or null. */
  previous: Voicing | null;
  /**
   * Storyboard hint: a shape the learner is invited to try next (Em7 in "Change one finger"). Fingers that would lift
   * or move get a breathing dashed ring and a small "lift" word; nothing else changes until a real preview.
   */
  hint?: Voicing | null;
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
  /**
   * Per-string verdicts of the latest heard strum (listening, ADR 0016): present = amber, missing = dimmed with "let it
   * ring", wrong-note = rose with "heard D", muted = a small cross, uncertain = no claim at all.
   */
  heard?: { seq: number; perString: readonly StringVerdict[] } | null;
}

/** Words added to a string button's name for a heard verdict ("; heard: let it ring"). */
export function heardStringWords(v: StringVerdict | undefined): string {
  if (!v) return '';
  if (v.status === 'present') return '; heard ringing';
  if (v.status === 'muted') return '; heard silent, as intended';
  const w = stringMarkWord(v);
  return w ? `; ${w}` : '';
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
  // Unique gradient ids: a page may hold more than one neck (Explore behind a discovery or an overlay).
  const uid = useId().replace(/:/g, '');
  const g = useMemo(
    () => instrumentGeometry({ width: size.width, height: size.height, orientation, handedness, showNotes, maxLane: props.maxLane }),
    [size.width, size.height, orientation, handedness, showNotes, props.maxLane],
  );
  const strings = useMemo(() => describeStrings(voicing, previous), [voicing, previous]);
  const names = useMemo(() => voicingSummary(voicing).noteNames, [voicing]);
  const dots = useMemo(() => fingerDots(voicing, preview), [voicing, preview]);
  const marks = useMemo(() => stringMarks(voicing, preview), [voicing, preview]);
  // Colour means pitch only (ADR 0014): after a move, rose marks a string whose sounding pitch changed; a finger that
  // changed but still sounds the same note gets a dashed ivory outline instead.
  const changedPitch = useMemo(() => {
    if (!previous || previous.id === voicing.id) return new Set<number>();
    return new Set(voiceStates(voicing, previous).flatMap((v, s) => (v === 'changed' ? [s] : [])));
  }, [previous, voicing]);
  const refingered = useMemo(() => {
    if (!previous || previous.id === voicing.id) return new Set<number>();
    return new Set(
      voicing.frets.flatMap((f, s) => (f !== null && f > 0 && previous.frets[s] === f && previous.fingers[s] !== voicing.fingers[s] ? [s] : [])),
    );
  }, [previous, voicing]);
  const hinted = useMemo(() => {
    if (!props.hint || preview || props.hint.id === voicing.id) return [] as { string: number; fret: number }[];
    const t = analyzeTransition(voicing, props.hint);
    return [...t.lifted, ...t.moved.map((m) => m.from)].map((p) => ({ string: p.string, fret: p.fret }));
  }, [props.hint, preview, voicing]);
  // While previewing: what each string will become (screen readers hear "→ open, sounds D").
  const destinations = useMemo(() => {
    if (!preview || preview.id === voicing.id) return null;
    const next = describeStrings(preview, voicing);
    return next.map((d, s) => {
      if (preview.frets[s] === voicing.frets[s] && preview.fingers[s] === voicing.fingers[s]) return null;
      const body = d.description.slice(d.description.indexOf(': ') + 2);
      return `then ${body}`;
    });
  }, [preview, voicing]);

  const portrait = orientation === 'portrait';
  const pt = (across: number, along: number) => toPoint(g, across, along);
  const nut = g.alongs[0]!;
  const last = g.alongs[FRET_COUNT]!;
  const mid = g.acrossStart + 3 * g.lane;
  const halfAt = (along: number) => {
    const t = Math.max(0, Math.min(1.8, (along - nut) / (last - nut)));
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
  const dotR = Math.max(10, Math.min(19, g.lane * 0.32, (g.alongs[4]! - g.alongs[3]!) * 0.36));
  const dotFont = Math.round(Math.max(13, Math.min(17, dotR * 0.9)));
  const labelFont = g.lane >= 54 ? 14 : 12;
  const pulseHere = pulse && pulse.voicingId === voicing.id ? pulse : null;
  const pulseBase = usePulseBase(pulseHere);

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
  // One Tab stop for the six strings; arrows move in reading order (left/right in portrait, up/down sideways).
  const [rovingSlot, setRovingSlot] = useState(0);
  const onStringKeys = (e: KeyboardEvent<HTMLDivElement>): void => {
    const keys: Record<string, number | 'home' | 'end'> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
      Home: 'home',
      End: 'end',
    };
    const k = keys[e.key];
    if (k === undefined) return;
    e.preventDefault();
    const next = k === 'home' ? 0 : k === 'end' ? 5 : Math.max(0, Math.min(5, rovingSlot + k));
    setRovingSlot(next);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-string]')[next]?.focus();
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
            id={`${uid}-wood`}
            patternUnits="userSpaceOnUse"
            width={200}
            height={1400}
            patternTransform={portrait ? `translate(${mid - 100} 0)` : `rotate(90) translate(${mid - 100} 0)`}
          >
            <image href={`${ART_BASE}fretboard-wood.svg`} width={200} height={1400} preserveAspectRatio="none" />
          </pattern>
          <linearGradient id={`${uid}-neck-shade`} x1={portrait ? 0 : 0} y1={portrait ? 0 : 0} x2={portrait ? 1 : 0} y2={portrait ? 0 : 1}>
            <stop offset="0" stopColor="#070d18" stopOpacity="0.55" />
            <stop offset="0.18" stopColor="#070d18" stopOpacity="0" />
            <stop offset="0.5" stopColor="#f4e9d6" stopOpacity="0.05" />
            <stop offset="0.82" stopColor="#070d18" stopOpacity="0" />
            <stop offset="1" stopColor="#070d18" stopOpacity="0.55" />
          </linearGradient>
          {/* the neck dissolves into shadow after the 4th fret (over the run-on toward the body, however long) */}
          {(() => {
            const a = pt(mid, Math.min(last + 4, g.neckEnd - 20));
            const b = pt(mid, g.neckEnd);
            return (
              <linearGradient id={`${uid}-neck-fade`} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
                <stop offset="0" stopColor="#070d18" stopOpacity="0" />
                <stop offset="1" stopColor="#070d18" stopOpacity="0.78" />
              </linearGradient>
            );
          })()}
          <radialGradient id={`${uid}-dot`} cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#fbe7bd" />
            <stop offset="0.55" stopColor="#e6b86b" />
            <stop offset="1" stopColor="#b98a45" />
          </radialGradient>
        </defs>

        {/* where there is room above the nut (desktop), the headstock: carved wood, six brass tuning pegs and the strings
            running on to their posts. Purely decorative. */}
        {nut >= 72
          ? (() => {
              const top = Math.max(6, nut - 150);
              const fan = g.markerAlong - 12; // strings run straight past the open/muted marks, then fan out
              const h0 = halfAt(nut) + 2;
              const h1 = h0 * 1.1;
              const head = poly([
                [mid - h0, nut],
                [mid - h1, nut - (nut - top) * 0.55],
                [mid - h1 * 0.92, top + 10],
                [mid - h1 * 0.6, top],
                [mid + h1 * 0.6, top],
                [mid + h1 * 0.92, top + 10],
                [mid + h1, nut - (nut - top) * 0.55],
                [mid + h0, nut],
              ]);
              const postAt = (i: number) => {
                const side = i < 3 ? -1 : 1;
                const k = i < 3 ? 2 - i : i - 3; // inner strings take the posts nearest the nut, so nothing crosses
                return { across: mid + side * h1 * 0.62, along: fan - (fan - top - 12) * (0.25 + k * 0.33) };
              };
              return (
                <g aria-hidden="true" data-headstock="">
                  <polygon points={head} className="fill-night-deep/70" transform={portrait ? 'translate(3 5)' : 'translate(5 3)'} />
                  <polygon points={head} fill={`url(#${uid}-wood)`} />
                  <polygon points={head} fill={`url(#${uid}-neck-shade)`} />
                  <polygon points={head} fill="none" className="stroke-ivory/30" strokeWidth={1.2} />
                  {[0, 1, 2, 3, 4, 5].map((s) => {
                    const i = g.order[0] === 0 ? s : 5 - s;
                    const post = postAt(i);
                    const a = pt(stringAcross(g, s, nut), nut);
                    const f = pt(stringAcross(g, s, nut), fan);
                    const b = pt(post.across, post.along);
                    const peg = pt(post.across + (i < 3 ? -1 : 1) * h1 * 0.55, post.along);
                    return (
                      <g key={s}>
                        <polyline points={`${a.x},${a.y} ${f.x},${f.y} ${b.x},${b.y}`} fill="none" className="stroke-string/70" strokeWidth={GAUGE[s]! * 0.8} />
                        <line x1={b.x} y1={b.y} x2={peg.x} y2={peg.y} className="stroke-brass/80" strokeWidth={2} />
                        <circle cx={b.x} cy={b.y} r={3.2} className="fill-brass stroke-[#6e5230]" strokeWidth={0.8} />
                        <ellipse cx={peg.x} cy={peg.y} rx={portrait ? 6 : 4} ry={portrait ? 4 : 6} className="fill-[#e9d6a8] stroke-[#6e5230]" strokeWidth={0.8} />
                      </g>
                    );
                  })}
                </g>
              );
            })()
          : null}

        {/* shadow under the neck, then the wood, its rounded shading and ivory binding */}
        <polygon points={neck} className="fill-night-deep/70" transform={portrait ? 'translate(3 5)' : 'translate(5 3)'} />
        <polygon points={neck} fill={`url(#${uid}-wood)`} />
        <polygon points={neck} fill={`url(#${uid}-neck-shade)`} />
        <polygon points={neck} fill={`url(#${uid}-neck-fade)`} />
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
              {/* solid strokes: a gradient in objectBoundingBox units renders nothing on a perfectly straight line */}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-[#6e5230]" strokeWidth={3.4} transform={portrait ? 'translate(0 0.8)' : 'translate(0.8 0)'} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-brass" strokeWidth={2.4} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-amber-bright/60" strokeWidth={0.8} transform={portrait ? 'translate(0 -0.8)' : 'translate(-0.8 0)'} />
            </g>
          );
        })}

        {/* the neck runs on toward the body: further wires, faint and never played */}
        {extraFrets(g).map((along, i) => {
          const a = pt(mid - halfAt(along), along);
          const b = pt(mid + halfAt(along), along);
          return <line key={`x${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-brass" strokeWidth={2.2} opacity={Math.max(0.12, 0.5 - i * 0.1)} data-extra-fret={i + 5} />;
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
            <text key={f} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory-dim font-medium" style={{ fontSize: labelFont - 1 }}>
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
          const delay = p ? `${pulseBase + Math.round(p.offset * 1000)}ms` : undefined;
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

        {/* what listening heard on each string (no mark at all for an uncertain string: no claim) */}
        {props.heard
          ? props.heard.perString.map((v) => {
              const s = v.string;
              const a = pt(stringAcross(g, s, nut), nut);
              const b = pt(stringAcross(g, s, g.neckEnd), g.neckEnd);
              const word = stringMarkWord(v);
              const along = (g.alongs[3]! + g.alongs[4]!) / 2;
              const w = pt(stringAcross(g, s, along), along);
              const tail = pt(stringAcross(g, s, g.neckEnd - 14), g.neckEnd - 14);
              return (
                <g key={`heard-${props.heard!.seq}-${s}`} data-heard={v.status} data-heard-string={s} aria-hidden="true">
                  {v.status === 'present' ? (
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-amber/85 lively:animate-scene-fade" strokeWidth={GAUGE[s]! + 2} strokeLinecap="round" />
                  ) : v.status === 'missing' ? (
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-night-deep/75" strokeWidth={GAUGE[s]! + 3} strokeDasharray="6 5" />
                  ) : v.status === 'wrong-note' ? (
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-rose lively:animate-scene-fade" strokeWidth={GAUGE[s]! + 2} strokeLinecap="round" />
                  ) : v.status === 'muted' ? (
                    <path d={`M${tail.x - 5} ${tail.y - 5}l10 10m0 -10l-10 10`} className="stroke-ivory" strokeWidth={2} strokeLinecap="round" />
                  ) : null}
                  {word ? (
                    <text
                      x={w.x}
                      y={w.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={portrait ? `rotate(-90 ${w.x} ${w.y})` : undefined}
                      className={cx(
                        'text-[12px] font-semibold [paint-order:stroke] stroke-night stroke-[4px]',
                        v.status === 'wrong-note' ? 'fill-rose-light' : 'fill-ivory',
                      )}
                    >
                      {word}
                    </text>
                  ) : null}
                </g>
              );
            })
          : null}

        {/* open / muted marks above the nut. While previewing, a mark that will change fades (dashed) and the
            destination shows in rose where the pitch changes (a fretted destination shows on the board instead).
            After a move, an open string whose pitch changed gets a rose ring. */}
        {marks.map((m) => {
          const c = pt(stringAcross(g, m.string, nut), g.markerAlong);
          const mark = (kind: 'open' | 'muted' | 'fretted', cls: string, dashed = false) =>
            kind === 'open' ? (
              <circle cx={c.x} cy={c.y} r={6} fill="none" className={cls} strokeWidth={1.6} strokeDasharray={dashed ? '2 2' : undefined} />
            ) : kind === 'muted' ? (
              <path d={`M${c.x - 5} ${c.y - 5}l10 10m0 -10l-10 10`} className={cls} strokeWidth={1.8} strokeLinecap="round" strokeDasharray={dashed ? '2 2' : undefined} />
            ) : null;
          const changedOpen = !m.next && m.now === 'open' && changedPitch.has(m.string);
          return (
            <g key={m.string} data-mark={m.now} data-next={m.next ?? undefined} data-changed={changedOpen ? 'true' : undefined}>
              {mark(m.now, m.next ? 'stroke-ivory/40' : 'stroke-ivory', m.next !== null)}
              {m.next && m.next !== 'fretted' ? mark(m.next, 'stroke-rose-light', true) : null}
              {m.next === 'open' ? <circle cx={c.x} cy={c.y} r={9.5} fill="none" className="stroke-rose-light" strokeWidth={1.4} strokeDasharray="3 2.5" /> : null}
              {changedOpen ? <circle cx={c.x} cy={c.y} r={9.5} fill="none" className="stroke-rose" strokeWidth={2.2} /> : null}
            </g>
          );
        })}

        {/* storyboard hint: the finger that would lift breathes, with a small word beside it */}
        {hinted.map((h) => {
          const c = pt(stringAcross(g, h.string, dotAlong(g, h.fret)), dotAlong(g, h.fret));
          const side = portrait ? { x: c.x + dotR + 18, y: c.y } : { x: c.x, y: c.y - dotR - 12 };
          return (
            <g key={`hint-${h.string}`} data-hint={h.string} aria-hidden="true">
              <circle cx={c.x} cy={c.y} r={dotR + 6} fill="none" className="stroke-ivory lively:animate-destination" strokeWidth={1.6} strokeDasharray="3 3" />
              <text x={side.x} y={side.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory text-[12px] font-semibold [paint-order:stroke] stroke-night stroke-[3px]">
                lift
              </text>
            </g>
          );
        })}

        {/* finger dots: held / anchored / departing / arriving */}
        {dots.map((d) => {
          const c = pt(stringAcross(g, d.string, dotAlong(g, d.fret)), dotAlong(g, d.fret));
          const held = d.state === 'held';
          const changed = held && changedPitch.has(d.string);
          const swapped = held && !changed && refingered.has(d.string);
          // A destination on the same string and fret as now (another finger takes over) keeps its pitch: not rose.
          const samePitch = d.state === 'arriving' && preview !== null && preview.frets[d.string] === voicing.frets[d.string];
          return (
            <g
              key={d.key}
              data-dot={d.state}
              data-finger={d.finger}
              data-string={d.string}
              data-fret={d.fret}
              data-pitch={changed ? 'changed' : swapped || samePitch ? 'same-new-finger' : undefined}
              className={cx(d.state === 'departing' && 'lively:transition-opacity')}
            >
              {d.state === 'arriving' ? (
                <g className="lively:animate-destination">
                  <circle cx={c.x} cy={c.y} r={dotR} className={cx('fill-night/70', samePitch ? 'stroke-ivory' : 'stroke-rose-light')} strokeWidth={2} strokeDasharray="4 2.5" />
                  <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className={cx('font-bold', samePitch ? 'fill-ivory' : 'fill-rose-light')} style={{ fontSize: dotFont }}>
                    {d.finger}
                  </text>
                </g>
              ) : d.state === 'departing' ? (
                <g>
                  <circle cx={c.x} cy={c.y} r={dotR} className="fill-amber/20 stroke-ivory/50" strokeWidth={1.2} strokeDasharray="2.5 2.5" />
                  <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory/60 font-bold" style={{ fontSize: dotFont }}>
                    {d.finger}
                  </text>
                </g>
              ) : (
                <g>
                  <circle cx={c.x + 1} cy={c.y + 2} r={dotR} className="fill-night-deep/60" />
                  {changed ? <circle cx={c.x} cy={c.y} r={dotR + 4} fill="none" className="stroke-rose" strokeWidth={2.4} /> : null}
                  {swapped ? <circle cx={c.x} cy={c.y} r={dotR + 4} fill="none" className="stroke-ivory" strokeWidth={1.4} strokeDasharray="3 2.5" /> : null}
                  {d.state === 'anchored' ? <circle cx={c.x} cy={c.y} r={dotR + 3.5} fill="none" className="stroke-ivory" strokeWidth={1.4} /> : null}
                  <circle cx={c.x} cy={c.y} r={dotR} fill={`url(#${uid}-dot)`} className="stroke-[#8a6a3a]" strokeWidth={1} />
                  <text x={c.x} y={c.y + 0.5} textAnchor="middle" dominantBaseline="central" className="fill-night font-bold" style={{ fontSize: dotFont }}>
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
                <text key={s} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-ivory font-semibold tracking-wide" style={{ fontSize: labelFont }}>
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

      {/* one real button per string lane, in visual reading order: a single Tab stop (roving tabindex), arrow keys
          move between strings, Home / End jump to the outer strings, Enter or Space plucks */}
      <div
        role="group"
        aria-label={`Strings of ${voicing.displayName}, ${lowFirst ? 'low E first' : 'high E first'}`}
        aria-describedby={`${uid}-keys`}
        className="absolute inset-0"
        onKeyDown={onStringKeys}
      >
        <span id={`${uid}-keys`} className="sr-only">
          Arrow keys move between strings.
        </span>
        {g.order.map((s) => {
          const slot = slotOf(g, s);
          const st = strings[s]!;
          const muted = st.fret === null;
          const dest = destinations?.[s];
          const box = portrait
            ? { left: g.acrossStart + slot * g.lane, top: g.markerAlong - 10, width: g.lane, height: g.neckEnd - g.markerAlong + 10 }
            : { top: g.acrossStart + slot * g.lane, left: g.markerAlong - 10, height: g.lane, width: g.neckEnd - g.markerAlong + 10 };
          return (
            <button
              key={s}
              type="button"
              data-string={s}
              tabIndex={slot === rovingSlot ? 0 : -1}
              aria-label={`${stringButtonName(st.description, muted)}${dest ? `; ${dest}` : ''}${heardStringWords(props.heard?.perString.find((v) => v.string === s))}`}
              onClick={(e) => onKeyClick(e, s)}
              onFocus={() => setRovingSlot(slot)}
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
