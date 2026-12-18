import { describe, expect, it } from 'vitest';
import {
  DOUBLE_PLUCK_MIN_GAP_SEC,
  DOUBLE_PLUCK_WINDOW_SEC,
  QUIET_AFTER_STRUM_SEC,
  createGestureDetector,
  openStringOf,
} from './gestures';

const E2 = 40;
const A2 = 45;
const D3 = 50;
const G3 = 55;
const B3 = 59;
const E4 = 64;

describe('double-pluck gestures', () => {
  it('maps the open strings: low E hears, high E helps, A D G B choose', () => {
    const cases: [number, unknown][] = [
      [E2, { kind: 'hear' }],
      [E4, { kind: 'help' }],
      [A2, { kind: 'choose', string: 1 }],
      [D3, { kind: 'choose', string: 2 }],
      [G3, { kind: 'choose', string: 3 }],
      [B3, { kind: 'choose', string: 4 }],
    ];
    for (const [midi, gesture] of cases) {
      const d = createGestureDetector();
      expect(d.note(midi, 10)).toBeNull();
      expect(d.note(midi, 10.8)).toEqual(gesture);
    }
    expect(openStringOf(41)).toBeNull();
  });

  it('fires only inside the window: 1.5 s apart yes, a hair later no', () => {
    const d = createGestureDetector();
    d.note(E4, 0);
    expect(d.note(E4, DOUBLE_PLUCK_WINDOW_SEC)).toEqual({ kind: 'help' });
    const late = createGestureDetector();
    late.note(E4, 0);
    expect(late.note(E4, DOUBLE_PLUCK_WINDOW_SEC + 0.01)).toBeNull();
    // ... but that late pluck starts a new pair.
    expect(late.note(E4, DOUBLE_PLUCK_WINDOW_SEC + 0.6)).toEqual({ kind: 'help' });
  });

  it('one ringing pluck reported twice is not two plucks', () => {
    const d = createGestureDetector();
    d.note(E2, 5);
    expect(d.note(E2, 5 + DOUBLE_PLUCK_MIN_GAP_SEC / 2)).toBeNull();
    expect(d.note(E2, 5.5)).toEqual({ kind: 'hear' });
  });

  it('a gesture fires once: a third pluck starts over', () => {
    const d = createGestureDetector();
    d.note(A2, 1);
    expect(d.note(A2, 1.5)).not.toBeNull();
    expect(d.note(A2, 2)).toBeNull();
  });

  it('never fires in the middle of a chord', () => {
    // Notes ringing on right after a strum are ignored.
    const d = createGestureDetector();
    d.strum(3);
    expect(d.note(E2, 3.1)).toBeNull();
    expect(d.note(E2, 3 + QUIET_AFTER_STRUM_SEC - 0.05)).toBeNull();
    // A strum between the two plucks cancels the half-made gesture.
    const e = createGestureDetector();
    e.note(E4, 10);
    e.strum(10.5);
    expect(e.note(E4, 11.2)).toBeNull();
    // A different note between them breaks it too (an arpeggio is not a gesture).
    const f = createGestureDetector();
    f.note(G3, 20);
    f.note(B3, 20.3);
    expect(f.note(G3, 20.6)).toBeNull();
    // A fretted note breaks it.
    const g = createGestureDetector();
    g.note(D3, 30);
    g.note(52, 30.3);
    expect(g.note(D3, 30.6)).toBeNull();
  });

  it('single plucks on different strings (the rune puzzle) never fire', () => {
    const d = createGestureDetector();
    const fired = [E2, A2, D3, G3, B3, E4].map((m, i) => d.note(m, i * 0.7));
    expect(fired.every((x) => x === null)).toBe(true);
  });

  it('reset forgets a half-made gesture', () => {
    const d = createGestureDetector();
    d.note(E2, 0);
    d.reset();
    expect(d.note(E2, 0.5)).toBeNull();
  });
});
