import { VOICINGS } from '../catalog/voicings';
import {
  categorize,
  clampNeighborLimit,
  DEFAULT_FILTERS,
  describeTransition,
  easierAlternatives,
  excludedByFilters,
  isDiatonicToCenter,
  passesFilters,
  rankAllNeighbors,
  rankNeighbors,
} from './neighbors';
import { soundingNotes, uniquePitchClasses } from './pitch';
import { catalogVoicing, makeVoicing, seededShuffle } from './testFixtures';
import { analyzeTransition } from './transitions';
import type { Voicing } from './types';
import { voiceLeading } from './voiceLeading';
import { parseShape } from './voicing';

const v = catalogVoicing;
const pcsOf = (x: Voicing) => uniquePitchClasses(soundingNotes(x));
const cats = (a: string, b: string) => {
  const from = v(a);
  const to = v(b);
  return categorize(from, to, analyzeTransition(from, to), voiceLeading(pcsOf(from), pcsOf(to)));
};
const ids = (list: { voicing: Voicing }[]) => list.map((s) => s.voicing.id);

describe('DEFAULT_FILTERS / passesFilters', () => {
  it('defaults: no barre, max three fingers, frets 0–4, no stretch', () => {
    expect(DEFAULT_FILTERS).toEqual({ allowBarre: false, maxFingers: 3, minFret: 0, maxFret: 4, allowStretch: false });
  });
  it('excludes four-finger shapes via maxFingers', () => {
    expect(passesFilters(v('dfs-full'), DEFAULT_FILTERS)).toEqual({ ok: false, reasons: ['uses 4 fingers (limit 3)'] });
    expect(passesFilters(v('dfs-full'), { maxFingers: 4 }).ok).toBe(true);
  });
  it("excludes 'stretch' unless allowed", () => {
    expect(passesFilters(v('bm7-open'))).toEqual({ ok: false, reasons: ['wide stretch'] });
    expect(passesFilters(v('bm7-open'), { allowStretch: true }).ok).toBe(true);
  });
  it('excludes barre shapes unless allowed', () => {
    const f = makeVoicing({ frets: parseShape('133211'), fingers: [1, 3, 4, 2, 1, 1], barre: { finger: 1, fret: 1, fromString: 0, toString: 5 } });
    expect(passesFilters(f).reasons).toEqual(['uses 4 fingers (limit 3)', 'needs a barre']);
    expect(passesFilters(f, { allowBarre: true, maxFingers: 4 }).ok).toBe(true);
  });
  it('excludes fretted strings outside the fret range (open strings always allowed)', () => {
    expect(passesFilters(v('c-open'), { maxFret: 2 }).reasons).toEqual(['uses fret 3 (range 0–2)']);
    expect(passesFilters(v('em-open'), { minFret: 2 }).ok).toBe(true);
    expect(passesFilters(v('c-open'), { minFret: 2 }).reasons).toEqual(['uses fret 1 (range 2–4)']);
  });
  it('every default-filter catalog shape other than the tagged exceptions passes', () => {
    const failing = VOICINGS.filter((x) => !passesFilters(x).ok).map((x) => x.id).sort();
    expect(failing).toEqual(['bm7-open', 'dfs-full']);
  });
});

describe('categorize', () => {
  it('one-finger = movementCount 1', () => {
    expect(cats('em-open', 'e-open')).toContain('one-finger');
    expect(cats('am-open', 'asus2-open')).not.toContain('one-finger');
  });
  it('common-tone needs ≥2 shared pitch classes and an anchor', () => {
    expect(cats('em-open', 'g-open')).toContain('common-tone'); // E G B / G B D, finger 2 retained
    expect(cats('dsus2-open', 'dsus4-open')).toContain('common-tone');
    expect(cats('em-open', 'cmaj7-open')).not.toContain('common-tone'); // shares 3 pcs but no retained finger and 2 moves
  });
  it('tension-release: sus/7/maj7 ↔ close triad, or V7 → a fifth below', () => {
    expect(cats('dsus2-open', 'd-open')).toContain('tension-release');
    expect(cats('d-open', 'dsus4-open')).toContain('tension-release');
    expect(cats('cmaj7-open', 'c-open')).toContain('tension-release');
    expect(cats('e7-open', 'am-open')).toContain('tension-release'); // root a fifth below
    expect(cats('d7-open', 'g-open')).toContain('tension-release');
    expect(cats('dsus2-open', 'dsus4-open')).not.toContain('tension-release'); // no triad
    expect(cats('em-open', 'g-open')).not.toContain('tension-release');
  });
  it('contrasting: ≤1 shared pitch class or major ↔ minor on the same root', () => {
    expect(cats('em-open', 'e-open')).toContain('contrasting');
    expect(cats('a-open', 'am-open')).toContain('contrasting');
    expect(cats('em-open', 'am-open')).toContain('contrasting'); // only E shared
    expect(cats('em-open', 'g-open')).not.toContain('contrasting');
  });
  it('returns categories in a fixed order', () => {
    expect(cats('em-open', 'e-open')).toEqual(['one-finger', 'common-tone', 'contrasting']);
  });
});

describe('describeTransition (hedged)', () => {
  it('phrases colour changes as suggestions', () => {
    expect(describeTransition(v('em-open'), v('e-open'))).toBe('may sound brighter');
    expect(describeTransition(v('a-open'), v('am-open'))).toBe('may sound darker');
    expect(describeTransition(v('d-open'), v('dsus2-open'))).toBe('may feel suspended, open');
    expect(describeTransition(v('dsus4-open'), v('d-open'))).toBe('may feel like it settles');
    expect(describeTransition(v('e7-open'), v('am-open'))).toBe('may feel like it settles');
    expect(describeTransition(v('c-open'), v('cmaj7-open'))).toBe('may add a soft edge');
    expect(describeTransition(v('e-open'), v('e7-open'))).toBe('may lean forward');
    expect(describeTransition(v('em-open'), v('g-open'))).toBeUndefined();
  });
  it('never states a fact', () => {
    for (const a of VOICINGS) {
      for (const b of VOICINGS) {
        const d = describeTransition(a, b);
        if (d !== undefined) expect(d).toMatch(/^may /);
      }
    }
  });
});

describe('isDiatonicToCenter', () => {
  it('accepts the major or natural minor collection of the centre', () => {
    expect(isDiatonicToCenter(pcsOf(v('g-open')), 4)).toBe(true); // G in E minor
    expect(isDiatonicToCenter(pcsOf(v('e-open')), 4)).toBe(true); // E in E major
    expect(isDiatonicToCenter(pcsOf(v('d7-open')), 7)).toBe(true);
    expect(isDiatonicToCenter(pcsOf(v('e-open')), 7)).toBe(false); // G# not in G major / G minor
  });
});

describe('rankNeighbors', () => {
  it('em-open under default filters excludes dfs-full (four-finger) and bm7-open (stretch)', () => {
    const all = ids(rankAllNeighbors(v('em-open'), VOICINGS));
    expect(all).not.toContain('dfs-full');
    expect(all).not.toContain('bm7-open');
    expect(all).not.toContain('em-open');
    const top = ids(rankNeighbors(v('em-open'), VOICINGS));
    expect(top).not.toContain('dfs-full');
    expect(top).not.toContain('bm7-open');
    // Em7 (one finger lifted, all three Em notes kept) outranks E (one finger added, two notes kept).
    expect(top[0]).toBe('em7-open');
    expect(top[1]).toBe('e-open');
    expect(top.length).toBe(5);
  });

  it('excludes the current voicing and voicings with identical frets', () => {
    const clone = { ...v('em-open'), id: 'em-clone' };
    expect(ids(rankAllNeighbors(v('em-open'), [...VOICINGS, clone]))).not.toContain('em-clone');
  });

  it('sorts by cost, then shared pitch classes, voice-leading, tonal centre, id', () => {
    const all = rankAllNeighbors(v('c-open'), VOICINGS);
    for (let i = 1; i < all.length; i += 1) {
      const a = all[i - 1]!;
      const b = all[i]!;
      expect(a.transition.cost.total).toBeLessThanOrEqual(b.transition.cost.total);
      if (a.transition.cost.total === b.transition.cost.total) {
        expect(a.sharedPitchClasses.length).toBeGreaterThanOrEqual(b.sharedPitchClasses.length);
      }
    }
    // c-open: am7-open and cmaj7-open both cost 2 and share 3 pcs; Am7 VL distance 2 (penalty) = Cmaj7 2 → id order.
    expect(ids(all).slice(0, 2)).toEqual(['am7-open', 'cmaj7-open']);
  });

  it('tonal centre is only a tie-break', () => {
    const plain = ids(rankAllNeighbors(v('c-open'), VOICINGS));
    const inE = ids(rankAllNeighbors(v('c-open'), VOICINGS, { tonalCenterPc: 4 }));
    expect(new Set(inE)).toEqual(new Set(plain));
    // Same-cost/same-shared/same-distance ties may reorder; nothing else does.
    const costs = (list: string[]) => list.map((id) => analyzeTransition(v('c-open'), v(id)).cost.total);
    expect(costs(inE)).toEqual(costs(plain));
  });

  it('tonal centre breaks an otherwise exact tie toward the diatonic chord', () => {
    const none = [null, null, null, null, null, null] as const;
    const from = makeVoicing({ id: 'from', frets: parseShape('xx0xxx'), fingers: none });
    // Both add one finger and unmute one string (cost 2.25), share D, voice-leading distance 2.
    const outside = makeVoicing({ id: 'a-out', frets: parseShape('xx01xx'), fingers: [null, null, null, 1, null, null] }); // D G#
    const inside = makeVoicing({ id: 'z-in', frets: parseShape('xx0x1x'), fingers: [null, null, null, null, 1, null] }); // D C
    expect(ids(rankAllNeighbors(from, [outside, inside]))).toEqual(['a-out', 'z-in']);
    expect(ids(rankAllNeighbors(from, [outside, inside], { tonalCenterPc: 7 }))).toEqual(['z-in', 'a-out']);
  });

  it('is deterministic: same inputs and shuffled catalogs give identical output', () => {
    for (const current of VOICINGS) {
      const first = rankNeighbors(current, VOICINGS);
      expect(rankNeighbors(current, VOICINGS)).toEqual(first);
      for (let seed = 1; seed <= 5; seed += 1) {
        expect(rankNeighbors(current, seededShuffle(VOICINGS, seed)), `${current.id} seed ${seed}`).toEqual(first);
        expect(rankNeighbors(current, seededShuffle(VOICINGS, seed), { tonalCenterPc: 4 })).toEqual(
          rankNeighbors(current, VOICINGS, { tonalCenterPc: 4 }),
        );
      }
    }
  });

  it('clamps limit to 3–5 and returns everything when fewer candidates exist', () => {
    expect(clampNeighborLimit(undefined)).toBe(5);
    expect(clampNeighborLimit(1)).toBe(3);
    expect(clampNeighborLimit(9)).toBe(5);
    expect(clampNeighborLimit(Number.NaN)).toBe(5);
    expect(rankNeighbors(v('em-open'), VOICINGS, { limit: 3 })).toHaveLength(3);
    expect(rankNeighbors(v('em-open'), VOICINGS, { limit: 1 })).toHaveLength(3);
    expect(rankNeighbors(v('em-open'), [v('em-open'), v('e-open')])).toHaveLength(1);
    expect(rankNeighbors(v('em-open'), [])).toEqual([]);
  });

  it('keeps category diversity while preserving rank order', () => {
    for (const current of VOICINGS) {
      const all = rankAllNeighbors(current, VOICINGS);
      const top = rankNeighbors(current, VOICINGS, { limit: 5 });
      const rank = (id: string) => ids(all).indexOf(id);
      const positions = ids(top).map(rank);
      expect([...positions].sort((a, b) => a - b), current.id).toEqual(positions);
      const presentCats = new Set(all.flatMap((s) => s.categories));
      const shownCats = new Set(top.flatMap((s) => s.categories));
      if (all.length > 5) for (const c of presentCats) expect(shownCats.has(c), `${current.id} ${c}`).toBe(true);
    }
  });

  it('diversity pulls in a lower-ranked category representative', () => {
    // em-open: the five cheapest have no strongly 'contrasting'-only pick beyond e-open; with limit 3, every
    // category present must still be represented if possible within 3 slots.
    const top = rankNeighbors(v('em-open'), VOICINGS, { limit: 3 });
    const shown = new Set(top.flatMap((s) => s.categories));
    expect(shown.has('one-finger')).toBe(true);
    expect(shown.has('tension-release')).toBe(true);
    expect(ids(top)).toContain('cmaj7-open');
  });

  it('suggestions carry transition, shared pitch classes, voice leading, categories and descriptors', () => {
    const [first, second] = rankNeighbors(v('em-open'), VOICINGS);
    expect(first!.voicing.id).toBe('em7-open');
    expect(first!.transition.movementCount).toBe(1);
    expect(first!.transition.lifted.map((p) => p.finger)).toEqual([3]);
    expect(first!.sharedPitchClasses).toEqual([4, 7, 11]);
    expect(first!.voiceLeading.distance).toBe(2); // D appears: one unmatched note
    expect(first!.categories).toEqual(['one-finger', 'common-tone']);
    expect(first!.descriptor).toBeUndefined();
    expect(second!.voicing.id).toBe('e-open');
    expect(second!.transition.movementCount).toBe(1);
    expect(second!.sharedPitchClasses).toEqual([4, 11]);
    expect(second!.voiceLeading.distance).toBe(1);
    expect(second!.categories).toContain('one-finger');
    expect(second!.descriptor).toBe('may sound brighter');
  });

  it('respects explicit filter exceptions', () => {
    const withStretch = ids(rankAllNeighbors(v('em-open'), VOICINGS, { filters: { allowStretch: true, maxFingers: 4 } }));
    expect(withStretch).toContain('bm7-open');
    expect(withStretch).toContain('dfs-full');
  });
});

describe('excludedByFilters', () => {
  it('lists shapes hidden only by filters with reasons', () => {
    const out = excludedByFilters(v('em-open'), VOICINGS, DEFAULT_FILTERS);
    expect(out.map((x) => x.voicing.id).sort()).toEqual(['bm7-open', 'dfs-full']);
    expect(out.find((x) => x.voicing.id === 'bm7-open')!.reasons).toEqual(['wide stretch']);
    expect(excludedByFilters(v('em-open'), VOICINGS, { allowStretch: true, maxFingers: 4 })).toEqual([]);
    expect(excludedByFilters(v('dfs-full'), VOICINGS).map((x) => x.voicing.id)).toEqual(['bm7-open']);
  });
});

describe('easierAlternatives', () => {
  it('returns curated alternatives first', () => {
    expect(ids(easierAlternatives(v('g-open'), VOICINGS).map((voicing) => ({ voicing })))).toEqual(['g-easy']);
    expect(easierAlternatives(v('dfs-full'), VOICINGS).map((x) => x.id)).toEqual(['dfs-partial']);
    expect(easierAlternatives(v('bm7-open'), VOICINGS).map((x) => x.id)).toEqual(['bm7-d']);
  });
  it('adds same-chord, same-inversion shapes of lower difficulty and skips missing ids', () => {
    const hard = { ...v('gb-open'), id: 'g-hard', difficulty: 3 as const, easierAlternativeIds: ['missing'] };
    expect(easierAlternatives(hard, VOICINGS).map((x) => x.id)).toEqual(['gb-open']); // same bass (G/B) only
    const hardG = { ...v('g-open'), id: 'g-hard2', difficulty: 3 as const, easierAlternativeIds: [] };
    expect(easierAlternatives(hardG, VOICINGS).map((x) => x.id)).toEqual(['g-open']);
    expect(easierAlternatives(v('em-open'), VOICINGS)).toEqual([]);
  });
});
