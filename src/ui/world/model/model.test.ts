import { describe, expect, it } from 'vitest';
import { requireVoicing } from '../../../catalog';
import { analyzeTransition, soundingNotes } from '../../../domain';
import {
  FRET_COUNT,
  MIN_LANE,
  changingStrings,
  dotAlong,
  fingerDots,
  fretFraction,
  instrumentGeometry,
  laneAt,
  laneCenter,
  stringAcross,
  stringMarks,
  toPoint,
  voiceStates,
} from './instrument';
import { STRUM_LANES, moveGesture, startGesture } from './gesture';

const v = (id: string) => requireVoicing(id);

// ------------------------------------------------------------------------------------------------ constellation

// ------------------------------------------------------------------------------------------------ regions

// ------------------------------------------------------------------------------------------------ instrument

describe('instrument geometry', () => {
  it('uses real fret spacing: each fret shorter than the previous by 2^(-1/12)', () => {
    expect(fretFraction(0)).toBe(0);
    expect(fretFraction(FRET_COUNT)).toBeCloseTo(1, 10);
    const g = instrumentGeometry({ width: 390, height: 280, orientation: 'portrait', handedness: 'right' });
    const widths = [1, 2, 3, 4].map((n) => g.alongs[n]! - g.alongs[n - 1]!);
    for (let i = 1; i < widths.length; i += 1) expect(widths[i]! / widths[i - 1]!).toBeCloseTo(2 ** (-1 / 12), 6);
  });

  it('keeps every string lane at least 44 px, even at 320 px wide', () => {
    for (const width of [320, 390, 768, 1440]) {
      const g = instrumentGeometry({ width, height: 240, orientation: 'portrait', handedness: 'right' });
      expect(g.lane).toBeGreaterThanOrEqual(MIN_LANE);
      expect(g.acrossStart).toBeGreaterThanOrEqual(0);
      expect(g.acrossStart + 6 * g.lane).toBeLessThanOrEqual(width);
    }
  });

  it('portrait: low E on the left for the right hand, mirrored for the left hand', () => {
    const right = instrumentGeometry({ width: 390, height: 280, orientation: 'portrait', handedness: 'right' });
    const left = instrumentGeometry({ width: 390, height: 280, orientation: 'portrait', handedness: 'left' });
    expect(laneCenter(right, 0)).toBeLessThan(laneCenter(right, 5));
    expect(laneCenter(left, 0)).toBeGreaterThan(laneCenter(left, 5));
    expect(laneAt(right, laneCenter(right, 0), 100)).toBe(0);
    expect(laneAt(left, laneCenter(left, 0), 100)).toBe(0);
    expect(laneAt(right, 2, 100)).toBeNull();
  });

  it('landscape: horizontal neck, nut at the left, low E at the bottom (right hand)', () => {
    const g = instrumentGeometry({ width: 520, height: 290, orientation: 'landscape', handedness: 'right' });
    const lowE = toPoint(g, laneCenter(g, 0), g.alongs[1]!);
    const highE = toPoint(g, laneCenter(g, 5), g.alongs[1]!);
    expect(lowE.y).toBeGreaterThan(highE.y);
    expect(toPoint(g, 0, g.alongs[0]!).x).toBeLessThan(toPoint(g, 0, g.alongs[4]!).x);
    expect(laneAt(g, 300, laneCenter(g, 0))).toBe(0);
  });

  it('strings spread slightly from the nut; finger dots sit inside their fret space', () => {
    const g = instrumentGeometry({ width: 390, height: 280, orientation: 'portrait', handedness: 'right' });
    const atNut = Math.abs(stringAcross(g, 0, g.alongs[0]!) - stringAcross(g, 5, g.alongs[0]!));
    const atFour = Math.abs(stringAcross(g, 0, g.alongs[4]!) - stringAcross(g, 5, g.alongs[4]!));
    expect(atNut).toBeLessThan(atFour);
    for (let f = 1; f <= 4; f += 1) {
      expect(dotAlong(g, f)).toBeGreaterThan(g.alongs[f - 1]!);
      expect(dotAlong(g, f)).toBeLessThan(g.alongs[f]!);
    }
  });
});

describe('instrument musical overlay', () => {
  it('Em alone: fingers 2 and 3 on the A and D strings at fret 2', () => {
    expect(fingerDots(v('em-open'), null).map(({ finger, string, fret, state }) => ({ finger, string, fret, state }))).toEqual([
      { finger: 2, string: 1, fret: 2, state: 'held' },
      { finger: 3, string: 2, fret: 2, state: 'held' },
    ]);
  });

  it('Em → Em7 preview: finger 2 stays anchored, finger 3 departs, no destination elsewhere', () => {
    const dots = fingerDots(v('em-open'), v('em7-open'));
    expect(dots.map(({ finger, string, fret, state }) => ({ finger, string, fret, state }))).toEqual([
      { finger: 2, string: 1, fret: 2, state: 'anchored' },
      { finger: 3, string: 2, fret: 2, state: 'departing' },
    ]);
    expect(changingStrings(v('em-open'), v('em7-open'))).toEqual([2]);
  });

  it('a moved finger shows its old place departing and its destination arriving, never an in-between fret', () => {
    const from = v('c-open');
    const to = v('am7-open');
    const t = analyzeTransition(from, to);
    const dots = fingerDots(from, to);
    for (const m of t.moved) {
      expect(dots).toContainEqual(expect.objectContaining({ finger: m.finger, string: m.from.string, fret: m.from.fret, state: 'departing' }));
      expect(dots).toContainEqual(expect.objectContaining({ finger: m.finger, string: m.to.string, fret: m.to.fret, state: 'arriving' }));
    }
    const frets = new Set(dots.map((d) => `${d.string}:${d.fret}`));
    const allowed = new Set([...from.frets.map((f, s) => `${s}:${f}`), ...to.frets.map((f, s) => `${s}:${f}`)]);
    for (const f of frets) expect(allowed.has(f)).toBe(true);
  });

  it('open/muted markers show destination states that change', () => {
    const marks = stringMarks(v('em-open'), v('d-open'));
    expect(marks[0]).toEqual({ string: 0, now: 'open', next: 'muted' });
    expect(marks[3]).toEqual({ string: 3, now: 'open', next: 'fretted' });
    expect(stringMarks(v('em-open'), null).every((m) => m.next === null)).toBe(true);
  });

  it('voices: kept tones stay lit, the changed note is marked, muted strings are dark', () => {
    expect(voiceStates(v('em7-open'), v('em-open'))).toEqual(['kept', 'kept', 'changed', 'kept', 'kept', 'kept']);
    expect(voiceStates(v('d-open'), null)).toEqual(['muted', 'muted', 'plain', 'plain', 'plain', 'plain']);
    const pitches = soundingNotes(v('em7-open')).map((n) => n.midi);
    expect(pitches).toEqual([40, 47, 50, 55, 59, 64]);
  });
});

// ------------------------------------------------------------------------------------------------ gesture + storyboard

describe('string gesture', () => {
  it('a touch on one lane is not a strum; crossing three lanes strums exactly once', () => {
    let g = startGesture(2);
    let r = moveGesture(g, 2);
    expect(r.becameStrum).toBe(false);
    r = moveGesture(r.gesture, 3);
    expect(r.becameStrum).toBe(false);
    r = moveGesture(r.gesture, 4);
    expect(r.becameStrum).toBe(true);
    expect(STRUM_LANES).toBe(3);
    g = r.gesture;
    r = moveGesture(g, 5);
    expect(r.becameStrum).toBe(false);
    expect(r.gesture.strummed).toBe(true);
    expect(r.gesture.visited).toEqual([2, 3, 4, 5]);
  });

  it('ignores pointer positions outside the lanes', () => {
    const g = startGesture(null);
    expect(g.visited).toEqual([]);
    expect(moveGesture(g, null).gesture).toBe(g);
  });
});

describe('instrumentGeometry maxLane', () => {
  it('lets a desktop neck grow beyond the phone lane width, never below 44 px', async () => {
    const { instrumentGeometry, MAX_LANE } = await import('./instrument');
    const phone = instrumentGeometry({ width: 900, height: 700, orientation: 'portrait', handedness: 'right' });
    expect(phone.lane).toBe(MAX_LANE);
    const desk = instrumentGeometry({ width: 900, height: 700, orientation: 'portrait', handedness: 'right', maxLane: 84 });
    expect(desk.lane).toBe(84);
    const tiny = instrumentGeometry({ width: 200, height: 300, orientation: 'portrait', handedness: 'right', maxLane: 84 });
    expect(tiny.lane).toBe(44);
  });
});
