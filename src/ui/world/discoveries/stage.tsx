import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { useApp } from '../../../app';
import { getVoicing } from '../../../catalog';
import type { Voicing } from '../../../domain';
import { cx } from '../../components';
import { ART_BASE } from '../classes';
import { Glyph } from '../Glyph';
import { ISLAND_H, ISLAND_W } from '../atlas/atlasModel';
import type { IslandSpec } from '../atlas/atlasModel';

/** What the neck shows: one shape, or the change from one shape to another. */
export interface Shown {
  id: string;
  /** Destination of a change shown as a preview on the neck (kept / lifting / arriving fingers), or null. */
  to: string | null;
}

/**
 * Sound and focus of a discovery scene. Every sound goes through the app actions (which unlock audio inside the
 * gesture); the scene only remembers which of its objects started the sound so that object can glow amber while it
 * plays (amber always means active sound).
 */
export function useDiscoverySound(initial: Shown) {
  const { state, actions } = useApp();
  const [shown, setShown] = useState<Shown>(initial);
  const [lit, setLit] = useState<readonly string[]>([]);
  // Objects listening heard on the learner's guitar during this visit (ivory, kept lit; amber stays "sounding now").
  const [heardIds, setHeardIds] = useState<ReadonlySet<string>>(() => new Set());
  const markHeard = useCallback(
    (id: string) => setHeardIds((h) => (h.has(id) ? h : new Set(h).add(id))),
    [],
  );
  const clearHeard = useCallback(() => setHeardIds((h) => (h.size === 0 ? h : new Set())), []);
  const sounding = state.playing.kind !== 'none' || state.audio.playing;
  const soundingIds = useMemo(() => new Set(sounding ? lit : []), [sounding, lit]);

  const show = useCallback((id: string, to: string | null = null) => setShown({ id, to: to === id ? null : to }), []);
  const hear = useCallback(
    (id: string, opts: { show?: boolean } = {}) => {
      setLit([id]);
      if (opts.show !== false) show(id);
      void actions.playVoicing(id);
    },
    [actions, show],
  );
  const hearString = useCallback(
    (id: string, stringIndex: number) => {
      setLit([id]);
      void actions.playString(stringIndex, id);
    },
    [actions],
  );
  const compare = useCallback(
    (a: string, b: string) => {
      setLit([a, b]);
      show(a, b);
      void actions.compare(a, b);
    },
    [actions, show],
  );
  const hearOpenString = useCallback(
    (stringIndex: number) => {
      setLit([`open-${stringIndex}`]);
      void actions.playOpenString(stringIndex);
    },
    [actions],
  );
  return {
    shown,
    show,
    setShown,
    hear,
    hearString,
    compare,
    hearOpenString,
    soundingIds,
    sounding,
    heardIds,
    markHeard,
    clearHeard,
  };
}

export type DiscoverySound = ReturnType<typeof useDiscoverySound>;

/**
 * The location's island, cropped to its interesting part, with an SVG overlay in island artboard units (decorative
 * React objects: lanterns, stars, stones) and HTML hotspots positioned on the same artboard (real buttons). Scales
 * with its width; the art never carries a chord, a label or a control.
 */
export function IslandStage({
  spec,
  overlay,
  children,
  className,
  style,
}: {
  spec: IslandSpec;
  overlay?: ReactNode;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}): ReactElement {
  const [top, bottom] = spec.crop;
  const span = bottom - top;
  return (
    <div
      className={cx('relative mx-auto w-full', className)}
      style={{ aspectRatio: `${ISLAND_W} / ${span}`, ...style }}
      data-testid="island-stage"
    >
      <div
        className="absolute inset-x-0"
        style={{
          top: `${(-top / span) * 100}%`,
          height: `${(ISLAND_H / span) * 100}%`,
        }}
      >
        <img
          src={`${ART_BASE}${spec.art}`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full drop-shadow-[0_24px_30px_rgb(7_13_24/0.6)]"
        />
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${ISLAND_W} ${ISLAND_H}`}
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          {overlay}
        </svg>
        {children}
      </div>
    </div>
  );
}

/** Positions its children centered on an island artboard point (inside an IslandStage). */
export function Hotspot({
  at,
  children,
  className,
}: {
  at: readonly [number, number];
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div
      className={cx('absolute -translate-x-1/2 -translate-y-1/2', className)}
      style={{
        left: `${(at[0] / ISLAND_W) * 100}%`,
        top: `${(at[1] / ISLAND_H) * 100}%`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * A column of real controls anchored on an island artboard point: the first child's center (a hit area of `hit` px)
 * sits exactly on the point, whatever the stage's scale, and anything after it (the object's name, a small action)
 * hangs underneath in CSS px, so labels keep their size on phones and desktops alike.
 */
export function ObjectColumn({
  at,
  hit = 56,
  children,
  className,
}: {
  at: readonly [number, number];
  hit?: number;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div
      className={cx('absolute flex flex-col items-center gap-1', className)}
      style={{
        left: `${(at[0] / ISLAND_W) * 100}%`,
        top: `${(at[1] / ISLAND_H) * 100}%`,
        transform: `translate(-50%, -${hit / 2}px)`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * A scene object as one button: an invisible round hit area over the drawn object (≥ 44 px) and the object's visible
 * name in a chip under it. The accessible name always contains the visible name verbatim (`before` / `after` add
 * words only a screen reader needs, e.g. "Hear " … ", high E open"), so what you see is what you can say.
 */
export function ObjectButton({
  name,
  before,
  after,
  hit = 56,
  pressed,
  chosen,
  sounding,
  onClick,
  disabled,
  compact,
  heard,
}: {
  /** Listening heard this shape on the learner's guitar (a small listening mark in the chip, and said in words). */
  heard?: boolean;
  /** Smaller name chip for crowded rows (the phrase loom's four lanterns). */
  compact?: boolean;
  name: string;
  before?: string;
  after?: string;
  hit?: number;
  pressed?: boolean;
  chosen?: boolean;
  sounding?: boolean;
  onClick: () => void;
  disabled?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed ? true : undefined}
      aria-label={`${before ?? ''}${name}${after ?? ''}${heard ? ', heard on your guitar' : ''}`}
      data-heard={heard ? 'true' : undefined}
      className="group flex flex-col items-center gap-1 rounded-2xl outline-offset-2"
    >
      <span
        aria-hidden="true"
        className="block rounded-full group-hover:bg-ivory/5 group-active:bg-ivory/10 group-aria-pressed:ring-2 group-aria-pressed:ring-ivory/80"
        style={{ width: hit, height: hit }}
      />
      <span
        className={cx(
          'rounded-full border py-0.5 font-display leading-tight font-semibold whitespace-nowrap shadow-[0_2px_8px_rgb(7_13_24/0.6)]',
          compact ? 'px-1.5 text-[15px]' : 'px-2 text-[17px]',
          sounding
            ? 'border-amber bg-night/90 text-amber-bright'
            : chosen
              ? 'border-ivory bg-ivory text-night'
              : 'border-brass/45 bg-night/85 text-ivory',
          heard && !sounding && !chosen && 'ring-2 ring-ivory/70',
        )}
      >
        {heard ? (
          <Glyph name="listen" className="mr-1 inline size-3.5 align-[-2px]" />
        ) : null}
        {name}
      </span>
    </button>
  );
}

/**
 * An object listening heard (SVG): a soft ivory halo and a dashed ring, kept lit for the visit. Ivory, never amber
 * (amber means the app is sounding now) and never rose (rose is reserved for feedback). Static under reduced motion.
 */
export function HeardRing({ x, y, r, on }: { x: number; y: number; r: number; on: boolean }): ReactElement | null {
  if (!on) return null;
  return (
    <g data-heard-ring="true">
      <circle cx={x} cy={y} r={r} className="fill-ivory/12" />
      <circle cx={x} cy={y} r={r} fill="none" className="origin-center stroke-ivory/85 [transform-box:fill-box] lively:animate-bloom" strokeWidth={2} strokeDasharray="5 4" />
    </g>
  );
}

/** A small chip-shaped action on the scene (44 px tall target, compact visible chip). */
export const CHIP_ACTION =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-1 text-[13px] font-semibold text-ivory ' +
  '[&>span]:flex [&>span]:items-center [&>span]:gap-1 [&>span]:rounded-full [&>span]:border [&>span]:border-brass/45 ' +
  '[&>span]:bg-night/85 [&>span]:px-2.5 [&>span]:py-1 [&>span]:shadow-[0_2px_8px_rgb(7_13_24/0.6)] ' +
  'hover:[&>span]:bg-[#1b2e4b] active:[&>span]:bg-[#22385a] disabled:opacity-50';

/** A round, invisible-until-focused hit area for a scene object (≥ 44 px), with a visible focus ring. */
export const OBJECT_BUTTON =
  'flex size-14 items-center justify-center rounded-full outline-offset-2 hover:bg-ivory/5 active:bg-ivory/10 ' +
  'aria-pressed:ring-2 aria-pressed:ring-ivory/80 aria-checked:ring-2 aria-checked:ring-ivory/80';

/** A small label chip that floats on the scene (readable over any art: night glass, ivory text). */
export const SCENE_CHIP =
  'pointer-events-none whitespace-nowrap rounded-full border border-brass/30 bg-night/80 px-2 py-0.5 text-[12px] font-medium text-ivory shadow-[0_2px_8px_rgb(7_13_24/0.6)]';

/** Small engraved-brass action under a scene object ("High E only"). */
export const SMALL_ACTION =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2.5 text-[13px] font-semibold text-ivory ' +
  'border border-brass/45 bg-night/75 hover:bg-ivory/10 active:bg-ivory/15 disabled:opacity-50';

/** The voicing for an id (throws for an unknown id: lesson data is validated against the catalog). */
export function voicing(id: string): Voicing {
  const v = getVoicing(id);
  if (!v) throw new Error(`Unknown voicing ${id}`);
  return v;
}

/** Amber glow for an object that is sounding (SVG), static under reduced motion. */
export function SoundGlow({
  x,
  y,
  r,
  on,
  reducedMotion,
}: {
  x: number;
  y: number;
  r: number;
  on: boolean;
  reducedMotion: boolean;
}): ReactElement | null {
  if (!on) return null;
  return (
    <g data-sounding="true">
      <circle cx={x} cy={y} r={r} className="fill-amber/25" />
      <circle cx={x} cy={y} r={r * 0.55} className={cx('fill-amber/35', !reducedMotion && 'lively:animate-lantern')} />
    </g>
  );
}

/** Remembers whether the learner said they played a step ("I played it"), per step, for this visit. */
export function usePlayedSteps() {
  const [played, setPlayed] = useState<ReadonlySet<number>>(() => new Set());
  const mark = useCallback((i: number) => setPlayed((p) => new Set(p).add(i)), []);
  return { played, mark };
}

/** Focus an element after the current render (used for step changes and the scene title). */
export function useFocusOnChange(value: unknown, enabled = true) {
  const ref = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!enabled) return;
    if (first.current) {
      first.current = false;
      return;
    }
    ref.current?.focus();
  }, [value, enabled]);
  return ref;
}
