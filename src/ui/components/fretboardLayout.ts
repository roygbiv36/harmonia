import type { Fret } from '../../domain';
import type { Handedness, Orientation } from './fretboardText';

/**
 * Pure SVG geometry for FretboardDiagram. Two axes:
 * - "across": perpendicular to the strings (x in portrait, y in landscape);
 * - "along":  along the neck, nut first (y in portrait, x in landscape).
 * Right-handed portrait puts low E on the left with the nut at the top; landscape puts low E at the
 * bottom with the nut at the left. Left-handed mirrors the across axis (including the fret-number lane).
 */

export const DIAGRAM_MIN_FRETS = 4;

export interface FretWindow {
  /** First fret shown (1 when the nut is visible). */
  startFret: number;
  /** Number of fret spaces drawn (at least 4). */
  fretCount: number;
  /** True when the window does not start at the nut (shows a "fret N" marker). */
  windowed: boolean;
}

/**
 * Frets 1–4 with the nut when every fret is ≤ 4; otherwise a window starting at the lowest fretted
 * fret, widened if the shape spans more than four frets.
 */
export function fretWindow(frets: readonly Fret[]): FretWindow {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const max = fretted.length > 0 ? Math.max(...fretted) : 0;
  if (max <= DIAGRAM_MIN_FRETS) return { startFret: 1, fretCount: DIAGRAM_MIN_FRETS, windowed: false };
  const min = Math.min(...fretted);
  return { startFret: min, fretCount: Math.max(DIAGRAM_MIN_FRETS, max - min + 1), windowed: true };
}

/**
 * String indices in reading order: left → right in portrait, top → bottom in landscape.
 * portrait/right: low E first; portrait/left: high E first; landscape/right: high E on top;
 * landscape/left: low E on top.
 */
export function stringOrder(orientation: Orientation, handedness: Handedness): number[] {
  const lowFirst = [0, 1, 2, 3, 4, 5];
  const highFirst = [5, 4, 3, 2, 1, 0];
  if (orientation === 'portrait') return handedness === 'left' ? highFirst : lowFirst;
  return handedness === 'left' ? lowFirst : highFirst;
}

/**
 * Across-axis geometry of large and mini landscape diagrams, in user units: six string rows of
 * `stringGap` starting half a gap from the top edge, plus a `fretLane` row for the fret numbers below
 * (above when mirrored). StringAuditionRow's landscape grid tracks mirror these numbers
 * (40fr × 6 + 24fr), so the buttons line up with the strings at any rendered size.
 */
export const LANDSCAPE_ACROSS = { stringGap: 40, start: 20, fretLane: 24, total: 20 + 5 * 40 + 20 + 24 } as const;

export interface LayoutOptions {
  orientation: Orientation;
  handedness: Handedness;
  size: 'large' | 'mini';
  window: FretWindow;
  showStringLabels: boolean;
  showStringNumbers: boolean;
  showPitchNames: boolean;
  showCues: boolean;
}

export interface Point {
  x: number;
  y: number;
}

export interface DiagramLayout {
  width: number;
  height: number;
  orientation: Orientation;
  window: FretWindow;
  stringGap: number;
  fretGap: number;
  /** Across coordinate of a string index (mirroring applied). */
  stringAcross: (stringIndex: number) => number;
  /** Along coordinate of a position on the neck: 0 = nut line, k = k-th fret wire of the window. */
  along: (position: number) => number;
  /** Converts (across, along) to SVG x/y for the orientation. */
  point: (across: number, along: number) => Point;
  /** Along coordinate of the open/muted markers. */
  markerAlong: number;
  /** Across coordinate of the fret-number lane (mirroring applied). */
  fretNumberAcross: number;
  /** Along coordinates of optional text lanes. */
  lanes: { label?: number; number?: number; pitch?: number; cue?: number };
  /** Radius of finger dots. */
  dotRadius: number;
  /** Multiplier for stroke widths (mini diagrams render small, so lines are thicker in user units). */
  strokeScale: number;
}

/** Builds the geometry for one diagram. */
export function computeLayout(o: LayoutOptions): DiagramLayout {
  const portrait = o.orientation === 'portrait';
  const mini = o.size === 'mini';
  // Landscape strings are spaced wider so the vertical StringAuditionRow beside the diagram gets
  // ≥44px rows at the heights used on phones (see LANDSCAPE_ACROSS).
  const stringGap = portrait ? 36 : LANDSCAPE_ACROSS.stringGap;
  const fretGap = portrait ? 44 : 56;
  const boardAcross = 5 * stringGap;

  // Across axis (canonical = right-handed).
  let acrossStart: number;
  let acrossTotal: number;
  let fretNumberCanon: number;
  if (portrait) {
    acrossStart = mini ? 30 : 54;
    acrossTotal = mini ? acrossStart + boardAcross + 30 : acrossStart + boardAcross + 18;
    fretNumberCanon = mini ? 12 : 24;
  } else {
    acrossStart = LANDSCAPE_ACROSS.start;
    acrossTotal = LANDSCAPE_ACROSS.total;
    fretNumberCanon = acrossStart + boardAcross + 26;
  }
  const mirror = o.handedness === 'left';
  const flip = (a: number): number => (mirror ? acrossTotal - a : a);
  const slot = (s: number): number => (portrait ? s : 5 - s);
  const stringAcross = (s: number): number => flip(acrossStart + slot(s) * stringGap);

  // Along axis.
  const lanes: DiagramLayout['lanes'] = {};
  let markerAlong: number;
  let nutAlong: number;
  let alongTotal: number;
  const boardAlong = o.window.fretCount * fretGap;
  if (portrait) {
    markerAlong = mini ? 18 : 20;
    nutAlong = mini ? 36 : 40;
    const end = nutAlong + boardAlong;
    if (mini) alongTotal = end + 12;
    else {
      let cursor = end + 18;
      if (o.showStringLabels) {
        lanes.label = cursor;
        cursor += 16;
      }
      if (o.showStringNumbers) {
        lanes.number = cursor;
        cursor += 16;
      }
      if (o.showPitchNames) {
        lanes.pitch = cursor;
        cursor += 16;
      }
      if (o.showCues) {
        // Cue glyphs are 16 units tall: give them a little more room than the 13-unit text lanes.
        lanes.cue = cursor + 2;
        cursor += 20;
      }
      alongTotal = Math.max(cursor - 6, end + 14);
    }
  } else if (mini) {
    markerAlong = 14;
    nutAlong = 34;
    alongTotal = nutAlong + boardAlong + 12;
  } else {
    let cursor = 14;
    if (o.showStringLabels) {
      lanes.label = cursor;
      cursor += 20;
    }
    if (o.showStringNumbers) {
      lanes.number = cursor;
      cursor += 20;
    }
    // Cues sit next to the string labels (before the nut), never past the last fret, so each cue is
    // read together with its string's name.
    if (o.showCues) {
      lanes.cue = cursor;
      cursor += 20;
    }
    markerAlong = cursor + 6;
    nutAlong = markerAlong + 20;
    const end = nutAlong + boardAlong;
    alongTotal = end + 14;
    if (o.showPitchNames) {
      lanes.pitch = end + 18;
      alongTotal = end + 34;
    }
  }

  const along = (position: number): number => nutAlong + position * fretGap;
  const point = (a: number, l: number): Point => (portrait ? { x: a, y: l } : { x: l, y: a });

  return {
    width: portrait ? acrossTotal : alongTotal,
    height: portrait ? alongTotal : acrossTotal,
    orientation: o.orientation,
    window: o.window,
    stringGap,
    fretGap,
    stringAcross,
    along,
    point,
    markerAlong,
    fretNumberAcross: flip(fretNumberCanon),
    lanes,
    dotRadius: 13,
    strokeScale: mini ? 2.5 : 1,
  };
}
