/**
 * Instrument scene model: geometry of the playable wooden fretboard and the musical state drawn on it (finger dots,
 * open/muted markers, preview overlay, kept/changed voices). Pure; measured in CSS pixels of the instrument box so
 * every string lane stays at least 44 px wide.
 *
 * Portrait: nut at the top, strings left → right (low E first for right hand; mirrored for left hand).
 * Landscape: nut at the left, low E at the bottom for right hand (top when mirrored), never silently reordered.
 * Fret wires follow the real 12-tone spacing (each fret 2^(-1/12) shorter than the last) and the strings spread
 * slightly from the nut toward the body, as on a real neck.
 */
import { analyzeTransition, soundingNotes } from '../../../domain';
import type { Finger, Voicing } from '../../../domain';
import { stringOrder } from '../../components/fretboardLayout';
import type { Handedness, Orientation } from '../../components/fretboardText';

export const FRET_COUNT = 4;
export const MIN_LANE = 44;
export const MAX_LANE = 60;
/** Spread of the strings at the nut relative to the last shown fret. */
export const NUT_TAPER = 0.86;

export interface InstrumentBox {
  width: number;
  height: number;
  orientation: Orientation;
  handedness: Handedness;
  /** Reserve a lane for note names (only when the learner asks for them). */
  showNotes?: boolean;
  /** Widest lane, px (default MAX_LANE; a large desktop neck may grow further). */
  maxLane?: number;
}

export interface InstrumentGeometry {
  orientation: Orientation;
  handedness: Handedness;
  width: number;
  height: number;
  /** Width of one string lane (touch strip), px. */
  lane: number;
  /** String indices in reading order (left → right in portrait, top → bottom in landscape). */
  order: number[];
  /** Across coordinate where the six lanes start. */
  acrossStart: number;
  /** Along coordinate of the nut and of each fret wire: alongs[0] = nut, alongs[4] = 4th fret wire. */
  alongs: number[];
  /** Along coordinate of the open/muted markers. */
  markerAlong: number;
  /** Along coordinate of the string labels (low E … high E). */
  labelAlong: number;
  /** Along coordinate of the note-name lane (when shown). */
  noteAlong: number | null;
  /** Along coordinate where the drawn neck ends (it continues a little past the 4th fret). */
  neckEnd: number;
}

/** Fraction of the distance from the nut to fret `n` relative to fret `FRET_COUNT` (equal temperament). */
export function fretFraction(n: number): number {
  const d = (k: number): number => 1 - 2 ** (-k / 12);
  return d(n) / d(FRET_COUNT);
}

/** Computes the geometry for an instrument box. */
export function instrumentGeometry(box: InstrumentBox): InstrumentGeometry {
  const { width, height, orientation, handedness } = box;
  const portrait = orientation === 'portrait';
  const acrossSize = portrait ? width : height;
  const alongSize = portrait ? height : width;
  const lane = Math.max(MIN_LANE, Math.min(box.maxLane ?? MAX_LANE, (acrossSize - (portrait ? 40 : 8)) / 6));
  const acrossStart = (acrossSize - lane * 6) / 2;

  let markerAlong: number;
  let nut: number;
  let labelAlong: number;
  let noteAlong: number | null = null;
  let end: number;
  if (portrait) {
    markerAlong = 14;
    nut = 32;
    const labels = box.showNotes ? 40 : 24;
    labelAlong = alongSize - labels + 12;
    if (box.showNotes) noteAlong = alongSize - 12;
    end = alongSize - labels - 6;
  } else {
    labelAlong = 12;
    markerAlong = 34;
    nut = 52;
    end = alongSize - (box.showNotes ? 34 : 10);
    if (box.showNotes) noteAlong = alongSize - 14;
  }
  const board = Math.max(80, (end - nut) / 1.06); // the neck runs on a little past the 4th fret
  const alongs = Array.from({ length: FRET_COUNT + 1 }, (_, n) => nut + board * fretFraction(n));
  return {
    orientation,
    handedness,
    width,
    height,
    lane,
    order: stringOrder(orientation, handedness),
    acrossStart,
    alongs,
    markerAlong,
    labelAlong,
    noteAlong,
    neckEnd: end,
  };
}

/** Reading-order slot (0–5) of a string index. */
export function slotOf(g: InstrumentGeometry, stringIndex: number): number {
  return g.order.indexOf(stringIndex);
}

/** Centre of a string's lane (across axis), ignoring taper. */
export function laneCenter(g: InstrumentGeometry, stringIndex: number): number {
  return g.acrossStart + (slotOf(g, stringIndex) + 0.5) * g.lane;
}

/** Across coordinate of a string at an along position (the strings spread slightly from the nut). */
export function stringAcross(g: InstrumentGeometry, stringIndex: number, along: number): number {
  const mid = g.acrossStart + 3 * g.lane;
  const nut = g.alongs[0]!;
  const last = g.alongs[FRET_COUNT]!;
  const t = Math.max(0, Math.min(1, (along - nut) / (last - nut)));
  const spread = NUT_TAPER + (1 - NUT_TAPER) * t;
  return mid + (laneCenter(g, stringIndex) - mid) * spread;
}

/** SVG x/y for (across, along). */
export function toPoint(g: InstrumentGeometry, across: number, along: number): { x: number; y: number } {
  return g.orientation === 'portrait' ? { x: across, y: along } : { x: along, y: across };
}

/** Along coordinate of a finger dot on fret `fret` (between the wires, nearer the higher one, as fingers sit). */
export function dotAlong(g: InstrumentGeometry, fret: number): number {
  const a = g.alongs[Math.max(0, fret - 1)] ?? g.alongs[0]!;
  const b = g.alongs[Math.min(FRET_COUNT, fret)] ?? g.alongs[FRET_COUNT]!;
  return a + (b - a) * 0.58;
}

/** The string whose lane contains this point, or null outside the six lanes. */
export function laneAt(g: InstrumentGeometry, x: number, y: number): number | null {
  const across = g.orientation === 'portrait' ? x : y;
  const slot = Math.floor((across - g.acrossStart) / g.lane);
  if (slot < 0 || slot > 5) return null;
  return g.order[slot] ?? null;
}

// ---------------------------------------------------------------------------------------------- musical overlay

export type DotState = 'held' | 'anchored' | 'departing' | 'arriving';

export interface DotView {
  key: string;
  finger: Finger;
  string: number;
  fret: number;
  state: DotState;
}

/**
 * Finger dots to draw. Without a preview, the current shape ('held'). With a preview (analyzeTransition):
 * retained fingers stay 'anchored', moved and lifted fingers leave a 'departing' ghost at their old place and moved
 * and added fingers show an 'arriving' destination marker. Nothing is ever drawn between frets: a moved finger fades
 * out and its destination fades in, so no impossible intermediate fret is suggested.
 */
export function fingerDots(current: Voicing, preview: Voicing | null): DotView[] {
  if (!preview || preview.id === current.id) {
    return current.frets.flatMap((fret, s) => {
      const finger = current.fingers[s];
      return fret !== null && fret > 0 && finger ? [{ key: `h-${s}-${fret}`, finger, string: s, fret, state: 'held' as const }] : [];
    });
  }
  const t = analyzeTransition(current, preview);
  const out: DotView[] = [];
  for (const p of t.retained) out.push({ key: `a-${p.string}-${p.fret}`, finger: p.finger, string: p.string, fret: p.fret, state: 'anchored' });
  for (const m of t.moved) {
    out.push({ key: `d-${m.from.string}-${m.from.fret}`, finger: m.finger, string: m.from.string, fret: m.from.fret, state: 'departing' });
    out.push({ key: `r-${m.to.string}-${m.to.fret}`, finger: m.finger, string: m.to.string, fret: m.to.fret, state: 'arriving' });
  }
  for (const p of t.lifted) out.push({ key: `d-${p.string}-${p.fret}`, finger: p.finger, string: p.string, fret: p.fret, state: 'departing' });
  for (const p of t.added) out.push({ key: `r-${p.string}-${p.fret}`, finger: p.finger, string: p.string, fret: p.fret, state: 'arriving' });
  return out;
}

export type StringMark = 'open' | 'muted' | 'fretted';

export interface StringMarkView {
  string: number;
  now: StringMark;
  /** Destination mark while previewing, when it differs from now. */
  next: StringMark | null;
}

function markOf(v: Voicing, s: number): StringMark {
  const f = v.frets[s];
  if (f === null || f === undefined) return 'muted';
  return f === 0 ? 'open' : 'fretted';
}

/** Open / muted indicators above the nut, with the preview's destination state where it changes. */
export function stringMarks(current: Voicing, preview: Voicing | null): StringMarkView[] {
  return [0, 1, 2, 3, 4, 5].map((s) => {
    const now = markOf(current, s);
    const next = preview && preview.id !== current.id ? markOf(preview, s) : null;
    return { string: s, now, next: next !== null && next !== now ? next : null };
  });
}

export type VoiceState = 'muted' | 'plain' | 'kept' | 'changed';

/**
 * The six string voices around the central body: 'muted' strings are dark; after a move, a string that sounds the
 * same pitch as before is 'kept' (stays lit), a string whose pitch changed or that newly sounds is 'changed'.
 */
export function voiceStates(current: Voicing, previous: Voicing | null): VoiceState[] {
  const now = new Map(soundingNotes(current).map((n) => [n.string, n.midi]));
  const before = previous ? new Map(soundingNotes(previous).map((n) => [n.string, n.midi])) : null;
  return [0, 1, 2, 3, 4, 5].map((s) => {
    const midi = now.get(s);
    if (midi === undefined) return 'muted';
    if (!before) return 'plain';
    return before.get(s) === midi ? 'kept' : 'changed';
  });
}

/** Strings whose sounding pitch differs between two voicings (for the preview: what will change). */
export function changingStrings(current: Voicing, target: Voicing): number[] {
  return voiceStates(target, current).flatMap((v, s) => (v === 'changed' || (v === 'muted' && current.frets[s] !== null) ? [s] : []));
}
