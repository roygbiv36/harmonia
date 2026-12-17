import type { ReactElement } from 'react';
import type { Voicing } from '../../domain';
import { cx } from './cx';
import { computeLayout, fretWindow } from './fretboardLayout';
import type { DiagramLayout } from './fretboardLayout';
import { describeStrings, displayNoteName } from './fretboardText';
import type { Handedness, Orientation, StringCue, StringState } from './fretboardText';

export interface FretboardDiagramProps {
  voicing: Voicing;
  /** Previous shape: changed / lifted fingers are highlighted (analyzeTransition). */
  previous?: Voicing | null;
  /** Default 'portrait' (low E left, nut top); 'landscape' = low E bottom, nut left. */
  orientation?: Orientation;
  handedness?: Handedness;
  showPitchNames?: boolean;
  /** Default true. Always on for left-handed and landscape diagrams (string order is never left unlabelled). */
  showStringLabels?: boolean;
  /** String index (0 = low E) to highlight with a band and a text marker. */
  focusString?: number;
  /** 'mini' = tile thumbnail: no labels, no list, aria-hidden. Default 'large'. */
  size?: 'large' | 'mini';
  /** Accessible name; defaults to "<symbol> chord diagram". */
  title?: string;
  className?: string;
  /**
   * Reserve the change-cue lane even without `previous`, so paired diagrams (From / To) share an
   * identical viewBox and line up. Default false.
   */
  reserveCueLane?: boolean;
  /** aria-label of the visually hidden string list (default "<symbol>, string by string, low E first"). */
  listLabel?: string;
  /**
   * Replaces the SVG's default sizing classes ('block h-auto w-full'), e.g. to size a landscape
   * diagram by height so it fits a short viewport.
   */
  svgClassName?: string;
}

function diamond(cxp: number, cyp: number, d: number): string {
  return `${cxp},${cyp - d} ${cxp + d},${cyp} ${cxp},${cyp + d} ${cxp - d},${cyp}`;
}

/**
 * Short per-string cue glyphs (one glyph per string never collides, even on small diagrams). The words
 * ("moved", "new", "lifted", "changed") stay in the visually hidden descriptions, and a visible legend
 * line under the diagram explains the glyphs that appear.
 */
export const CUE_GLYPH: Readonly<Record<StringCue, string>> = {
  new: '\u25C6',
  moved: '\u25C6',
  lifted: '\u25CC',
  changed: '\u2022',
};

/**
 * Glyph sizes in viewBox units (all ≥ 12). The dotted circle and the bullet are drawn small by most
 * fonts, so they get a larger size to read at the same visual weight as the diamond.
 */
const CUE_SIZE: Readonly<Record<StringCue, string>> = {
  new: 'text-[16px]',
  moved: 'text-[16px]',
  lifted: 'text-[22px]',
  changed: 'text-[22px]',
};

interface LegendItem {
  glyph: string;
  /** Larger glyph in the HTML legend, matching CUE_SIZE. */
  big: boolean;
  text: string;
}

const LEGEND: readonly (LegendItem & { cues: readonly StringCue[] })[] = [
  { cues: ['moved', 'new'], glyph: CUE_GLYPH.moved, big: false, text: 'moved or new' },
  { cues: ['lifted'], glyph: CUE_GLYPH.lifted, big: true, text: 'lifted' },
  { cues: ['changed'], glyph: CUE_GLYPH.changed, big: true, text: 'open or muted changed' },
];

function cueLegendItems(strings: readonly StringState[]): LegendItem[] {
  const present = new Set(strings.map((st) => st.cue));
  return LEGEND.filter((item) => item.cues.some((c) => present.has(c)));
}

/** Legend text for the cues present on a diagram ('' when nothing changed). */
export function cueLegend(strings: readonly StringState[]): string {
  return cueLegendItems(strings)
    .map((item) => `${item.glyph} ${item.text}`)
    .join(' \u00B7 ');
}

/**
 * Six-string chord diagram (SVG). Large diagrams carry a visually hidden per-string description list;
 * with `previous`, retained fingers stay plain accent dots, added/moved fingers are teal with a
 * diamond outline and a per-string cue glyph, lifted fingers are dashed hollow circles at their old spot.
 * Left-handed diagrams carry a "Mirrored for left hand" caption above the SVG (visible without scrolling).
 */
export function FretboardDiagram({
  voicing,
  previous = null,
  orientation = 'portrait',
  handedness = 'right',
  showPitchNames = false,
  showStringLabels = true,
  focusString,
  size = 'large',
  title,
  className,
  reserveCueLane = false,
  listLabel,
  svgClassName,
}: FretboardDiagramProps): ReactElement {
  const mini = size === 'mini';
  const left = handedness === 'left';
  const strings = describeStrings(voicing, previous);
  const win = fretWindow(voicing.frets);
  const layout = computeLayout({
    orientation,
    handedness,
    size,
    window: win,
    // Labels are forced on whenever string order differs from the default portrait reading (UX.md:
    // never silently change string order).
    showStringLabels: !mini && (showStringLabels || left || orientation === 'landscape'),
    showStringNumbers: !mini && left,
    showPitchNames: !mini && showPitchNames,
    showCues: !mini && (!!previous || reserveCueLane),
  });
  const legend = !mini && previous ? cueLegendItems(strings) : [];
  const name = title ?? `${voicing.displayName} chord diagram`;
  const hasFocus = focusString !== undefined && focusString >= 0 && focusString <= 5;
  const focused = hasFocus ? strings[focusString] : undefined;

  // Mini diagrams sit inside buttons, so their wrapper must be phrasing content.
  const Wrapper = mini ? 'span' : 'div';

  return (
    <Wrapper
      className={cx('flex flex-col items-center gap-1', className ?? (mini ? 'w-12' : 'w-full'))}
      aria-hidden={mini ? true : undefined}
      data-orientation={orientation}
      data-handedness={handedness}
    >
      {!mini && left ? <p className="text-sm font-medium text-ink-muted">Mirrored for left hand</p> : null}
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className={svgClassName ?? 'block h-auto w-full'}
        role={mini ? undefined : 'img'}
        aria-label={mini ? undefined : name}
        focusable="false"
      >
        <DiagramBody
          layout={layout}
          voicing={voicing}
          strings={strings}
          previous={previous}
          mini={mini}
          focusString={hasFocus ? focusString : undefined}
        />
      </svg>
      {legend.length > 0 ? (
        // Visual key for the cue glyphs; the description list below already says the words.
        <p aria-hidden="true" data-cue-legend="" className="text-center text-sm text-changed">
          {legend.map((item, i) => (
            <span key={item.text} className="whitespace-nowrap">
              {i > 0 ? ' \u00B7 ' : null}
              <span className={cx('font-semibold', item.big && 'text-xl leading-none')}>{item.glyph}</span> {item.text}
            </span>
          ))}
        </p>
      ) : null}
      {!mini && focused ? (
        <p className="text-sm font-semibold text-accent-strong">
          <span aria-hidden="true">▲ </span>
          Focus: string {focused.number}, {focused.name}
        </p>
      ) : null}
      {!mini ? (
        <ul className="sr-only" aria-label={listLabel ?? `${voicing.displayName}, string by string, low E first`}>
          {strings.map((s) => (
            <li key={s.index}>{s.description}</li>
          ))}
        </ul>
      ) : null}
    </Wrapper>
  );
}

interface BodyProps {
  layout: DiagramLayout;
  voicing: Voicing;
  strings: StringState[];
  previous: Voicing | null;
  mini: boolean;
  focusString: number | undefined;
}

function DiagramBody({ layout: L, voicing, strings, previous, mini, focusString }: BodyProps): ReactElement {
  const { window: win, point } = L;
  const k = L.strokeScale;
  const r = L.dotRadius;
  const firstAcross = L.stringAcross(0);
  const lastAcross = L.stringAcross(5);
  const nut = L.along(0);
  const end = L.along(win.fretCount);
  const fretPos = (fret: number): number => L.along(fret - win.startFret + 0.5);
  const inWindow = (fret: number): boolean => fret >= win.startFret && fret < win.startFret + win.fretCount;
  const barre = voicing.barre && inWindow(voicing.barre.fret) ? voicing.barre : undefined;

  const line = (a1: number, l1: number, a2: number, l2: number): { x1: number; y1: number; x2: number; y2: number } => {
    const p1 = point(a1, l1);
    const p2 = point(a2, l2);
    return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  };

  const els: ReactElement[] = [];

  // Focus band.
  if (focusString !== undefined) {
    const a = L.stringAcross(focusString);
    const half = L.stringGap * 0.42;
    const p1 = point(a - half, L.markerAlong - 12);
    const p2 = point(a + half, end + 6);
    els.push(
      <rect
        key="focus"
        data-focus-band={focusString}
        x={Math.min(p1.x, p2.x)}
        y={Math.min(p1.y, p2.y)}
        width={Math.abs(p2.x - p1.x)}
        height={Math.abs(p2.y - p1.y)}
        rx={8}
        className="fill-accent-soft"
      />,
    );
  }

  // Fret wires (k = 0 is the nut, thick only when the window starts at fret 1).
  for (let f = 0; f <= win.fretCount; f += 1) {
    const isNut = f === 0 && !win.windowed;
    els.push(
      <line
        key={`fret-${f}`}
        data-fret-wire={f}
        {...line(firstAcross, L.along(f), lastAcross, L.along(f))}
        strokeWidth={(isNut ? 6 : 1) * k}
        strokeLinecap="round"
        // Thin but ≥3:1 against canvas and surface (WCAG 1.4.11); muted strings may stay light.
        className={isNut ? 'stroke-ink' : 'stroke-ink-muted'}
      />,
    );
  }

  // Strings (low E thickest).
  for (let s = 0; s < 6; s += 1) {
    const a = L.stringAcross(s);
    els.push(
      <line
        key={`string-${s}`}
        data-string={s}
        {...line(a, nut, a, end)}
        strokeWidth={(1 + (5 - s) * 0.35) * k}
        className={strings[s]?.fret === null ? 'stroke-line' : 'stroke-ink-muted'}
      />,
    );
  }

  // Fret numbers.
  for (let f = 1; f <= win.fretCount; f += 1) {
    const fretNumber = win.startFret + f - 1;
    const first = f === 1;
    if (mini && !(win.windowed && first)) continue;
    const p = point(L.fretNumberAcross, L.along(f - 0.5));
    const text = win.windowed && first && !mini ? `fret ${fretNumber}` : String(fretNumber);
    els.push(
      <text
        key={`fretnum-${f}`}
        data-fret-number={fretNumber}
        x={p.x}
        y={p.y}
        textAnchor="middle"
        dominantBaseline="central"
        className={cx(
          'fill-ink-muted',
          mini ? 'text-[28px] font-bold' : win.windowed && first ? 'text-[11px] font-semibold' : 'text-[12px]',
        )}
      >
        {text}
      </text>,
    );
  }

  // Open / muted markers above the nut.
  for (const st of strings) {
    if (st.fret !== null && st.fret !== 0) continue;
    const p = point(L.stringAcross(st.index), L.markerAlong);
    const changed =
      previous !== null && st.previousFret !== undefined && st.previousFret !== st.fret;
    const stroke = changed ? 'stroke-changed' : 'stroke-ink';
    const m = 6.5;
    els.push(
      <g
        key={`marker-${st.index}`}
        data-marker={st.fret === null ? 'muted' : 'open'}
        data-string-index={st.index}
        data-changed={changed ? 'true' : undefined}
      >
        {changed ? (
          <polygon points={diamond(p.x, p.y, 11)} className="fill-none stroke-changed" strokeWidth={1.5 * k} />
        ) : null}
        {st.fret === 0 ? (
          <circle cx={p.x} cy={p.y} r={m} className={cx('fill-none', stroke)} strokeWidth={2 * k} />
        ) : (
          <>
            <line x1={p.x - m} y1={p.y - m} x2={p.x + m} y2={p.y + m} className={stroke} strokeWidth={2 * k} strokeLinecap="round" />
            <line x1={p.x - m} y1={p.y + m} x2={p.x + m} y2={p.y - m} className={stroke} strokeWidth={2 * k} strokeLinecap="round" />
          </>
        )}
      </g>,
    );
  }

  // Lifted fingers: dashed hollow circle at the old spot.
  for (const st of strings) {
    for (const p of st.lifted) {
      if (!inWindow(p.fret)) continue;
      const occupied = st.fret === p.fret;
      const c = point(L.stringAcross(st.index), fretPos(p.fret));
      els.push(
        <g key={`lifted-${st.index}-${p.finger}`} data-lifted={st.index} data-finger={p.finger}>
          <circle
            cx={c.x}
            cy={c.y}
            r={occupied ? r + 5 : r}
            className="fill-surface stroke-changed"
            strokeWidth={2 * k}
            strokeDasharray="4 3"
          />
          {!mini && !occupied ? (
            <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className="fill-changed text-[13px] font-semibold">
              {p.finger}
            </text>
          ) : null}
        </g>,
      );
    }
  }

  // Barre.
  if (barre) {
    const a1 = L.stringAcross(barre.fromString);
    const a2 = L.stringAcross(barre.toString);
    const l = fretPos(barre.fret);
    const p1 = point(Math.min(a1, a2) - r, l - r);
    const p2 = point(Math.max(a1, a2) + r, l + r);
    const st = strings[barre.fromString];
    const changed = st?.fingerChange === 'added' || st?.fingerChange === 'moved';
    const mid = point((a1 + a2) / 2, l);
    els.push(
      <g key="barre" data-barre={barre.finger} data-state={st?.fingerChange ?? 'plain'}>
        {changed ? (
          <rect
            x={Math.min(p1.x, p2.x) - 5}
            y={Math.min(p1.y, p2.y) - 5}
            width={Math.abs(p2.x - p1.x) + 10}
            height={Math.abs(p2.y - p1.y) + 10}
            rx={r + 5}
            className="fill-none stroke-changed"
            strokeWidth={2 * k}
          />
        ) : null}
        <rect
          x={Math.min(p1.x, p2.x)}
          y={Math.min(p1.y, p2.y)}
          width={Math.abs(p2.x - p1.x)}
          height={Math.abs(p2.y - p1.y)}
          rx={r}
          className={changed ? 'fill-changed' : 'fill-accent'}
        />
        {!mini ? (
          <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="central" className="fill-night text-[14px] font-bold">
            {barre.finger}
          </text>
        ) : null}
      </g>,
    );
  }

  // Finger dots.
  for (const st of strings) {
    if (st.fret === null || st.fret === 0 || st.barre || !inWindow(st.fret)) continue;
    const c = point(L.stringAcross(st.index), fretPos(st.fret));
    const changed = st.fingerChange === 'added' || st.fingerChange === 'moved';
    els.push(
      <g key={`dot-${st.index}`} data-dot={st.index} data-state={st.fingerChange ?? 'plain'} data-finger={st.finger ?? undefined}>
        {changed ? (
          <polygon points={diamond(c.x, c.y, r + 5)} className="fill-none stroke-changed" strokeWidth={2 * k} />
        ) : null}
        <circle cx={c.x} cy={c.y} r={r} className={changed ? 'fill-changed' : 'fill-accent'} />
        {!mini && st.finger !== null ? (
          <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" className="fill-night text-[14px] font-bold">
            {st.finger}
          </text>
        ) : null}
      </g>,
    );
  }

  // Text lanes (large only).
  const lane = (key: string, along: number | undefined, text: (st: StringState) => string, cls: (st: StringState) => string): void => {
    if (along === undefined) return;
    for (const st of strings) {
      const value = text(st);
      if (!value) continue;
      const p = point(L.stringAcross(st.index), along);
      els.push(
        <text
          key={`${key}-${st.index}`}
          data-lane={key}
          data-string-index={st.index}
          data-cue={key === 'cue' ? (st.cue ?? undefined) : undefined}
          x={p.x}
          y={p.y}
          textAnchor="middle"
          dominantBaseline="central"
          className={cls(st)}
        >
          {value}
        </text>,
      );
    }
  };
  lane(
    'label',
    L.lanes.label,
    (st) => st.label,
    (st) => cx('text-[13px]', st.index === focusString ? 'fill-accent-strong font-bold' : 'fill-ink font-semibold'),
  );
  lane('number', L.lanes.number, (st) => String(st.number), () => 'fill-ink-muted text-[11px]');
  lane('pitch', L.lanes.pitch, (st) => (st.note ? displayNoteName(st.note) : ''), () => 'fill-ink-muted text-[12px]');
  lane('cue', L.lanes.cue, (st) => (st.cue ? CUE_GLYPH[st.cue] : ''), (st) => cx('fill-changed font-semibold', st.cue ? CUE_SIZE[st.cue] : ''));

  return <>{els}</>;
}
