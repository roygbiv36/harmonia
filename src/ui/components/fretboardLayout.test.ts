import { computeLayout, fretWindow, LANDSCAPE_ACROSS, stringOrder } from './fretboardLayout';
import type { LayoutOptions } from './fretboardLayout';

describe('fretWindow', () => {
  it('shows frets 1–4 with the nut for open shapes', () => {
    expect(fretWindow([0, 2, 2, 0, 0, 0])).toEqual({ startFret: 1, fretCount: 4, windowed: false });
    expect(fretWindow([null, null, null, null, null, null])).toEqual({ startFret: 1, fretCount: 4, windowed: false });
    expect(fretWindow([4, null, 0, 4, 4, 0])).toEqual({ startFret: 1, fretCount: 4, windowed: false });
  });

  it('starts at the lowest fretted fret when any fret is above 4', () => {
    expect(fretWindow([null, 0, 7, 9, 10, 9])).toEqual({ startFret: 7, fretCount: 4, windowed: true });
  });

  it('widens for spans over four frets', () => {
    expect(fretWindow([5, null, null, null, null, 10])).toEqual({ startFret: 5, fretCount: 6, windowed: true });
  });
});

describe('stringOrder', () => {
  it('orders strings for each orientation and hand', () => {
    expect(stringOrder('portrait', 'right')).toEqual([0, 1, 2, 3, 4, 5]);
    expect(stringOrder('portrait', 'left')).toEqual([5, 4, 3, 2, 1, 0]);
    expect(stringOrder('landscape', 'right')).toEqual([5, 4, 3, 2, 1, 0]);
    expect(stringOrder('landscape', 'left')).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('computeLayout', () => {
  const base: LayoutOptions = {
    orientation: 'portrait',
    handedness: 'right',
    size: 'large',
    window: { startFret: 1, fretCount: 4, windowed: false },
    showStringLabels: true,
    showStringNumbers: false,
    showPitchNames: false,
    showCues: false,
  };

  it('portrait: low E left, nut at top; strings fill 6 of 7 equal columns', () => {
    const L = computeLayout(base);
    expect(L.point(L.stringAcross(0), 0).x).toBeLessThan(L.point(L.stringAcross(5), 0).x);
    expect(L.point(0, L.along(0)).y).toBeLessThan(L.point(0, L.along(4)).y);
    // 7-column alignment used by StringAuditionRow.
    const col = L.width / 7;
    expect(L.stringAcross(0)).toBeCloseTo(col * 1.5);
    expect(L.stringAcross(5)).toBeCloseTo(col * 6.5);
  });

  it('portrait left-handed mirrors so the 7-column grid ends with the spacer', () => {
    const L = computeLayout({ ...base, handedness: 'left' });
    const col = L.width / 7;
    expect(L.stringAcross(0)).toBeCloseTo(col * 5.5);
    expect(L.stringAcross(5)).toBeCloseTo(col * 0.5);
    expect(L.fretNumberAcross).toBeGreaterThan(L.stringAcross(0));
  });

  it('landscape: low E at the bottom, nut at the left', () => {
    const L = computeLayout({ ...base, orientation: 'landscape' });
    expect(L.point(L.stringAcross(0), 0).y).toBeGreaterThan(L.point(L.stringAcross(5), 0).y);
    expect(L.point(0, L.along(0)).x).toBeLessThan(L.point(0, L.along(4)).x);
    expect(L.width).toBeGreaterThan(L.height);
  });

  it('landscape: strings sit in the centres of six equal rows followed by the fret lane (StringAuditionRow tracks)', () => {
    const { stringGap, fretLane, total } = LANDSCAPE_ACROSS;
    expect(total).toBe(6 * stringGap + fretLane);
    const right = computeLayout({ ...base, orientation: 'landscape' });
    expect(right.height).toBe(total);
    // Row i from the top (high E first) is centred at (i + 0.5) * gap.
    [5, 4, 3, 2, 1, 0].forEach((s, row) => expect(right.stringAcross(s)).toBeCloseTo((row + 0.5) * stringGap));
    expect(right.fretNumberAcross).toBeGreaterThan(6 * stringGap);
    const left = computeLayout({ ...base, orientation: 'landscape', handedness: 'left' });
    [0, 1, 2, 3, 4, 5].forEach((s, row) => expect(left.stringAcross(s)).toBeCloseTo(fretLane + (row + 0.5) * stringGap));
    expect(left.fretNumberAcross).toBeLessThan(fretLane);
    // Extra along-axis lanes never change the across size.
    expect(computeLayout({ ...base, orientation: 'landscape', showCues: true, showPitchNames: true }).height).toBe(total);
  });

  it('landscape: the cue lane sits right after the label lane, before the markers and nut', () => {
    const L = computeLayout({ ...base, orientation: 'landscape', showCues: true });
    expect(L.lanes.cue!).toBeGreaterThan(L.lanes.label!);
    expect(L.lanes.cue!).toBeLessThan(L.markerAlong);
    expect(L.lanes.cue!).toBeLessThan(L.along(0));
    const without = computeLayout({ ...base, orientation: 'landscape' });
    expect(L.width).toBe(without.width + 20);
  });

  it('adds lanes only when requested', () => {
    expect(computeLayout(base).lanes).toEqual({ label: expect.any(Number) });
    const all = computeLayout({ ...base, showStringNumbers: true, showPitchNames: true, showCues: true });
    expect(Object.keys(all.lanes).sort()).toEqual(['cue', 'label', 'number', 'pitch']);
    expect(all.height).toBeGreaterThan(computeLayout(base).height);
  });
});
