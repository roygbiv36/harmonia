import { circularSemitones, UNMATCHED_PENALTY, voiceLeading } from './voiceLeading';

describe('circularSemitones', () => {
  it('returns the signed shortest motion in −5..+6', () => {
    expect(circularSemitones(0, 0)).toBe(0);
    expect(circularSemitones(11, 0)).toBe(1);
    expect(circularSemitones(0, 11)).toBe(-1);
    expect(circularSemitones(4, 2)).toBe(-2);
    expect(circularSemitones(0, 6)).toBe(6);
    expect(circularSemitones(6, 0)).toBe(6);
    expect(circularSemitones(0, 7)).toBe(-5);
    for (let a = 0; a < 12; a += 1) {
      for (let b = 0; b < 12; b += 1) {
        const d = circularSemitones(a, b);
        expect(d).toBeGreaterThanOrEqual(-5);
        expect(d).toBeLessThanOrEqual(6);
        expect((((a + d) % 12) + 12) % 12).toBe(b);
      }
    }
  });
});

describe('voiceLeading', () => {
  it('Dsus2 → D moves E up to F# (distance 2), D and A are common', () => {
    const vl = voiceLeading([2, 4, 9], [2, 6, 9]);
    expect(vl.distance).toBe(2);
    expect(vl.commonTones).toEqual([2, 9]);
    expect(vl.moves).toEqual([
      { from: 2, to: 2, semitones: 0 },
      { from: 4, to: 6, semitones: 2 },
      { from: 9, to: 9, semitones: 0 },
    ]);
  });

  it('Em → E: G up a semitone to G#', () => {
    const vl = voiceLeading([4, 7, 11], [4, 8, 11]);
    expect(vl.distance).toBe(1);
    expect(vl.moves.find((m) => m.from === 7)).toEqual({ from: 7, to: 8, semitones: 1 });
  });

  it('Cmaj7 → C: one pitch class disappears and pays the penalty', () => {
    const vl = voiceLeading([0, 4, 7, 11], [0, 4, 7]);
    expect(vl.distance).toBe(UNMATCHED_PENALTY);
    expect(vl.moves).toContainEqual({ from: 11, to: null, semitones: 0 });
    expect(vl.commonTones).toEqual([0, 4, 7]);
  });

  it('C → Cmaj7: one pitch class appears', () => {
    const vl = voiceLeading([0, 4, 7], [0, 4, 7, 11]);
    expect(vl.distance).toBe(UNMATCHED_PENALTY);
    expect(vl.moves[vl.moves.length - 1]).toEqual({ from: null, to: 11, semitones: 0 });
  });

  it('finds the true minimum, not a greedy one', () => {
    // C E G → B D G (G/B-ish): C→B (−1), E→D (−2), G→G = 3
    expect(voiceLeading([0, 4, 7], [11, 2, 7]).distance).toBe(3);
    // Em → Am: E stays, G→A (2), B→C (1)
    expect(voiceLeading([4, 7, 11], [9, 0, 4]).distance).toBe(3);
  });

  it('is symmetric in distance and handles empty sets', () => {
    expect(voiceLeading([2, 6, 9], [7, 11, 2]).distance).toBe(voiceLeading([7, 11, 2], [2, 6, 9]).distance);
    expect(voiceLeading([], [])).toEqual({ distance: 0, moves: [], commonTones: [] });
    expect(voiceLeading([], [0, 4]).distance).toBe(2 * UNMATCHED_PENALTY);
  });

  it('dedupes and normalises input, deterministic tie-breaks', () => {
    const a = voiceLeading([0, 1, 13], [1, 2]);
    expect(a).toEqual(voiceLeading([1, 0], [2, 1, 14]));
    // Two optimal assignments (0→1,1→2) and (0→2,1→1) both cost 2: the lowest target is taken first.
    expect(a.moves).toEqual([
      { from: 0, to: 1, semitones: 1 },
      { from: 1, to: 2, semitones: 1 },
    ]);
  });

  it('scales to twelve pitch classes exactly', () => {
    const all = Array.from({ length: 12 }, (_, i) => i);
    expect(voiceLeading(all, all).distance).toBe(0);
    expect(voiceLeading(all, [0]).distance).toBe(11 * UNMATCHED_PENALTY);
  });

  it('penalty is a whole step (documented in ADR 0003)', () => {
    expect(UNMATCHED_PENALTY).toBe(2);
  });
});

describe('review: voiceLeading matches an exhaustive search', () => {
  // Exhaustive reference: choose min(|A|,|B|) notes of the larger set, try every pairing.
  const subsets = (arr: number[], k: number): number[][] =>
    k === 0 ? [[]] : arr.length < k ? [] : [...subsets(arr.slice(1), k - 1).map((s) => [arr[0]!, ...s]), ...subsets(arr.slice(1), k)];
  const perms = (arr: number[]): number[][] =>
    arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms(arr.filter((_, j) => j !== i)).map((p) => [x, ...p]));
  const reference = (from: number[], to: number[]): number => {
    const a = [...new Set(from)];
    const b = [...new Set(to)];
    const [small, large] = a.length <= b.length ? [a, b] : [b, a];
    let best = Infinity;
    for (const pick of subsets(large, small.length)) {
      for (const order of perms(pick)) {
        const cost = small.reduce((sum, pc, i) => sum + Math.abs(circularSemitones(pc, order[i]!)), 0);
        best = Math.min(best, cost + (large.length - small.length) * UNMATCHED_PENALTY);
      }
    }
    return best;
  };

  it('agrees on 1500 seeded random pairs and the moves sum to the distance', () => {
    let state = 12345;
    const next = (n: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * n);
    };
    for (let t = 0; t < 1500; t += 1) {
      const from = Array.from({ length: next(6) }, () => next(12));
      const to = Array.from({ length: next(6) }, () => next(12));
      const vl = voiceLeading(from, to);
      expect(vl.distance, `${from} → ${to}`).toBe(reference(from, to));
      const sum = vl.moves.reduce((s, m) => s + (m.from === null || m.to === null ? UNMATCHED_PENALTY : Math.abs(m.semitones)), 0);
      expect(sum).toBe(vl.distance);
      expect(vl.moves.filter((m) => m.from !== null).length).toBe(new Set(from).size);
      expect(vl.moves.filter((m) => m.to !== null).length).toBe(new Set(to).size);
    }
  });
});
