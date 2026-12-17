import { describe, expect, it } from 'vitest';
import { VOICINGS, requireVoicing } from '../../../catalog';
import { analyzeTransition, rankNeighbors, soundingNotes } from '../../../domain';
import { sharedPitchClasses as domainShared } from '../../../app/selectors';
import type { NeighborSuggestion } from '../../../domain';
import {
  BODY_RADIUS,
  CENTER,
  HIT_RADIUS,
  RING,
  SLOT_ANGLES,
  STAGE,
  commonToneDash,
  keyboardOrder,
  layoutConstellation,
  pathWidth,
  placeBodies,
  voicePosition,
} from './constellation';
import { PITCH_CLASS_REGION, REGIONS, regionForVoicing, regionStyle } from './regions';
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
import { visibleNeighbors } from './storyboard';

const v = (id: string) => requireVoicing(id);
const neighborsOf = (id: string): NeighborSuggestion[] => rankNeighbors(v(id), VOICINGS, {});

// ------------------------------------------------------------------------------------------------ constellation

describe('constellation placement', () => {
  it('places 3–5 neighbors of every catalog chord on distinct slots, without overlapping touch areas', () => {
    for (const voicing of VOICINGS) {
      const layout = layoutConstellation(neighborsOf(voicing.id));
      const n = layout.bodies.length;
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
      expect(new Set(layout.bodies.map((b) => b.slot)).size).toBe(n);
      for (let i = 0; i < n; i += 1) {
        const a = layout.bodies[i]!;
        // inside the stage, with room for the touch area
        expect(a.x - HIT_RADIUS).toBeGreaterThanOrEqual(0);
        expect(a.x + HIT_RADIUS).toBeLessThanOrEqual(STAGE.width);
        expect(a.y - HIT_RADIUS).toBeGreaterThanOrEqual(0);
        // never touching the central body (with its voice lights)
        expect(Math.hypot(a.x - CENTER.x, a.y - CENTER.y)).toBeGreaterThan(CENTER.r + 22 + HIT_RADIUS);
        for (let j = i + 1; j < n; j += 1) {
          const b = layout.bodies[j]!;
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * HIT_RADIUS + 8);
        }
      }
    }
  });

  it('is deterministic and keeps a chord in the same slot whatever its rank', () => {
    const a = placeBodies(['em7-open', 'e-open', 'e7-open']);
    const b = placeBodies(['em7-open', 'e-open', 'e7-open']);
    expect(a).toEqual(b);
    const em7Alone = placeBodies(['em7-open'])[0]!;
    // Em7 is a neighbor of Em and of E7: if its preferred slot is free it lands there both times.
    const fromE7 = placeBodies(neighborsOf('e7-open').map((s) => s.voicing.id)).find((x) => x.id === 'em7-open')!;
    expect(fromE7.slot).toBe(em7Alone.slot);
  });

  it('never encodes cost in placement: every body sits on the same orbit ring', () => {
    const layout = layoutConstellation(neighborsOf('em-open'));
    for (const b of layout.bodies) {
      const normalised = ((b.x - CENTER.x) / RING.rx) ** 2 + ((b.y - CENTER.y) / RING.ry) ** 2;
      expect(normalised).toBeCloseTo(1, 2);
      expect(b.r).toBe(BODY_RADIUS);
    }
    // Reversing the rank order or inflating voice-leading values never moves a chord closer or farther.
    const s = neighborsOf('em-open');
    const tampered = s.map((x) => ({ ...x, voiceLeading: { ...x.voiceLeading, distance: 99 } }));
    const pos = (l: ReturnType<typeof layoutConstellation>) =>
      Object.fromEntries(l.bodies.map((b) => [b.id, Math.hypot(b.x - CENTER.x, b.y - CENTER.y)]));
    const ring = (l: ReturnType<typeof layoutConstellation>) =>
      l.bodies.map((b) => ((b.x - CENTER.x) / RING.rx) ** 2 + ((b.y - CENTER.y) / RING.ry) ** 2);
    expect(pos(layoutConstellation(tampered))).toEqual(pos(layoutConstellation(s)));
    for (const r of ring(layoutConstellation([...s].reverse()))) expect(r).toBeCloseTo(1, 2);
  });

  it('places at most as many bodies as there are slots', () => {
    expect(placeBodies(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])).toHaveLength(SLOT_ANGLES.length);
  });

  it('orders bodies clockwise from the top for arrow keys', () => {
    const order = keyboardOrder(placeBodies(['em7-open', 'e-open', 'e7-open', 'gb-open', 'cmaj7-open']));
    const angles = order.map((b) => (((b.angle + 90) % 360) + 360) % 360);
    expect([...angles].sort((a, b) => a - b)).toEqual(angles);
  });

  it('puts the six string voices on an arc under the central body', () => {
    const pts = [0, 1, 2, 3, 4, 5].map(voicePosition);
    pts.forEach((p) => expect(p.y).toBeGreaterThan(CENTER.y));
    for (let i = 1; i < 6; i += 1) expect(pts[i]!.x).toBeGreaterThan(pts[i - 1]!.x);
  });
});

describe('path encoding', () => {
  it('thickness follows the domain movement count (wider = fewer fingers move)', () => {
    expect(pathWidth(1)).toBeGreaterThan(pathWidth(2));
    expect(pathWidth(2)).toBeGreaterThan(pathWidth(3));
    expect(pathWidth(3)).toBeGreaterThan(pathWidth(4));
    const layout = layoutConstellation(neighborsOf('em-open'));
    for (const p of layout.paths) {
      const t = analyzeTransition(v('em-open'), v(p.id));
      expect(p.movementCount).toBe(t.movementCount);
      expect(p.width).toBe(pathWidth(t.movementCount));
    }
  });

  it('dash pattern follows the shared pitch classes with four distinct patterns', () => {
    const kinds = [0, 1, 2, 3, 4].map((n) => commonToneDash(n));
    expect(kinds.map((k) => k.kind)).toEqual(['sparse', 'dotted', 'long', 'solid', 'solid']);
    expect(new Set(kinds.slice(0, 4).map((k) => k.dasharray)).size).toBe(4);
    const layout = layoutConstellation(neighborsOf('em-open'));
    for (const p of layout.paths) {
      expect(p.shared).toBe(domainShared(v('em-open'), v(p.id)).length);
      expect(p.dash).toBe(commonToneDash(p.shared).kind);
    }
  });

  it('Em → Em7 is the broadest path: one finger, three shared notes, solid', () => {
    const p = layoutConstellation(neighborsOf('em-open')).paths.find((x) => x.id === 'em7-open')!;
    expect(p).toMatchObject({ movementCount: 1, shared: 3, dash: 'solid', width: pathWidth(1) });
    expect(p.d).toMatch(/^M[\d.]+ [\d.]+Q[\d.]+ [\d.]+ [\d.]+ [\d.]+$/);
  });
});

// ------------------------------------------------------------------------------------------------ regions

describe('regions', () => {
  it('maps every pitch class to a region and every catalog root family to a distinct region', () => {
    expect(PITCH_CLASS_REGION).toHaveLength(12);
    const byRoot = new Map<number, string>();
    for (const voicing of VOICINGS) byRoot.set(voicing.rootPc, regionForVoicing(voicing).id);
    expect(new Set(byRoot.values()).size).toBe(byRoot.size);
  });

  it('is deterministic by root: Em, Em7, E, E7 share Moss Hollow; slash chords follow their root', () => {
    for (const id of ['em-open', 'em7-open', 'e-open', 'e7-open']) expect(regionForVoicing(v(id)).name).toBe('Moss Hollow');
    expect(regionForVoicing(v('d-open')).name).toBe('Rose Dusk');
    expect(regionForVoicing(v('gb-open')).id).toBe(regionForVoicing(v('g-open')).id);
    expect(regionForVoicing(v('dfs-partial')).id).toBe('rose');
  });

  it('gives each region a distinct silhouette and exposes its palette as CSS custom properties', () => {
    const regions = Object.values(REGIONS);
    expect(new Set(regions.map((r) => r.silhouette)).size).toBe(regions.length);
    expect(regionStyle(REGIONS.moss)).toMatchObject({ '--color-region-glow': '#e6b86b', '--color-region-sky-top': '#07111e' });
  });
});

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

describe('storyboard visibility', () => {
  const s = neighborsOf('em-open');
  it('shows nothing, then only Em7, then everything', () => {
    expect(visibleNeighbors('touch', s, null)).toEqual([]);
    expect(visibleNeighbors('emerge', s, null).map((x) => x.voicing.id)).toEqual(['em7-open']);
    expect(visibleNeighbors('commit', s, null).map((x) => x.voicing.id)).toEqual(['em7-open']);
    expect(visibleNeighbors('done', s, null)).toHaveLength(s.length);
  });

  it('after the first move offers two further choices, not the chord it came from', () => {
    const fromEm7 = neighborsOf('em7-open');
    const two = visibleNeighbors('choose', fromEm7, 'em-open');
    expect(two).toHaveLength(2);
    expect(two.map((x) => x.voicing.id)).not.toContain('em-open');
  });
});

describe('fitStage / bodyPixelRadius', () => {
  it('fits the needed rows above the dock band and centres horizontally', async () => {
    const { fitStage, FIT_TOP, FIT_BOTTOM, STAGE } = await import('./constellation');
    const f = fitStage(390, 400, 60);
    expect(f.scale).toBeCloseTo(Math.min(390 / STAGE.width, 340 / (FIT_BOTTOM - FIT_TOP)));
    expect(f.oy + FIT_TOP * f.scale).toBeGreaterThanOrEqual(0);
    expect(f.oy + FIT_BOTTOM * f.scale).toBeLessThanOrEqual(340 + 1e-9);
    expect(f.ox + (STAGE.width / 2) * f.scale).toBeCloseTo(195);
    const wide = fitStage(1600, 760, 64);
    expect(wide.scale).toBeGreaterThan(2);
  });

  it('keeps neighbor bodies at least 56 px across on small phones', async () => {
    const { bodyPixelRadius } = await import('./constellation');
    expect(bodyPixelRadius(0.8) * 2).toBeGreaterThanOrEqual(56);
    expect(bodyPixelRadius(2)).toBe(48);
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
