import { mod12 } from './pitch';
import type { PitchClass, VoiceLeading, VoiceLeadingMove } from './types';

/**
 * Cost of a pitch class that has no partner in the other chord (a voice appears or disappears).
 *
 * 2 = a whole step. When chords differ in size, the extra pitch class in an open-position
 * voicing almost always merges into (doubles) a neighbouring chord tone a step away – B → C in
 * Cmaj7 → C, D → E in E7 → E – so charging a whole step keeps 7th-chord ↔ triad pairs
 * "voice-leading close" (distance ≤ 2), matching the curriculum's Cmaj7 ↔ C discovery.
 * Because every assignment between two given sets has the same number of unmatched notes, the
 * penalty never changes which assignment is chosen; it only affects how distances compare
 * across candidate chords. See docs/adr/0003-transition-cost-and-neighbor-ranking.md.
 */
export const UNMATCHED_PENALTY = 2;

/** Signed shortest circular motion between pitch classes, in −5..+6 (a tritone is +6). */
export function circularSemitones(from: PitchClass, to: PitchClass): number {
  const d = mod12(to - from);
  return d > 6 ? d - 12 : d;
}

function uniqueSorted(pcs: readonly PitchClass[]): PitchClass[] {
  return [...new Set(pcs.map(mod12))].sort((a, b) => a - b);
}

/**
 * Minimum-cost voice leading between two pitch-class sets (register ignored; this is harmonic
 * motion, not literal string movement). Matches min(|from|, |to|) pairs with circular
 * semitone cost; every leftover pitch class costs UNMATCHED_PENALTY.
 *
 * Exact (dynamic programming over subsets, ≤ 12 pitch classes). Ties are broken
 * deterministically: `from` pitch classes are assigned in ascending order, each preferring the
 * lowest `to` pitch class that still achieves the optimum, and matching before leaving unmatched.
 */
export function voiceLeading(from: readonly PitchClass[], to: readonly PitchClass[]): VoiceLeading {
  const a = uniqueSorted(from);
  const b = uniqueSorted(to);
  const m = a.length;
  const n = b.length;
  const maxSkips = Math.max(0, m - n);
  const full = 1 << n;
  const memo = new Map<number, number>();
  const popcount = (x: number): number => {
    let c = 0;
    for (let y = x; y; y &= y - 1) c += 1;
    return c;
  };

  const best = (i: number, mask: number): number => {
    const skips = i - popcount(mask);
    if (i === m) return (n - popcount(mask)) * UNMATCHED_PENALTY;
    const key = i * full + mask;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let result = Infinity;
    for (let j = 0; j < n; j += 1) {
      if (mask & (1 << j)) continue;
      result = Math.min(result, Math.abs(circularSemitones(a[i]!, b[j]!)) + best(i + 1, mask | (1 << j)));
    }
    if (skips < maxSkips) result = Math.min(result, UNMATCHED_PENALTY + best(i + 1, mask));
    memo.set(key, result);
    return result;
  };

  const distance = best(0, 0);
  const moves: VoiceLeadingMove[] = [];
  let mask = 0;
  for (let i = 0; i < m; i += 1) {
    const target = best(i, mask);
    let chosen = -1;
    for (let j = 0; j < n; j += 1) {
      if (mask & (1 << j)) continue;
      if (Math.abs(circularSemitones(a[i]!, b[j]!)) + best(i + 1, mask | (1 << j)) === target) {
        chosen = j;
        break;
      }
    }
    if (chosen >= 0) {
      moves.push({ from: a[i]!, to: b[chosen]!, semitones: circularSemitones(a[i]!, b[chosen]!) });
      mask |= 1 << chosen;
    } else {
      moves.push({ from: a[i]!, to: null, semitones: 0 });
    }
  }
  b.forEach((pc, j) => {
    if (!(mask & (1 << j))) moves.push({ from: null, to: pc, semitones: 0 });
  });

  const bSet = new Set(b);
  return { distance, moves, commonTones: a.filter((pc) => bSet.has(pc)) };
}
