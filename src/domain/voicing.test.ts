import { VOICINGS } from '../catalog/voicings';
import { catalogVoicing, makeVoicing } from './testFixtures';
import type { Voicing } from './types';
import {
  fingerCount,
  fingerPlacements,
  formatShape,
  frettedSpan,
  parseShape,
  requiresBarre,
  sameFrets,
  validateVoicing,
  voicingSummary,
} from './voicing';

const messages = (v: Voicing, catalog?: readonly Voicing[]) =>
  validateVoicing(v, catalog ? { catalog } : {}).map((i) => `${i.path}: ${i.message}`);

describe('parseShape / formatShape', () => {
  it('parses compact shapes', () => {
    expect(parseShape('x32010')).toEqual([null, 3, 2, 0, 1, 0]);
    expect(parseShape('022000')).toEqual([0, 2, 2, 0, 0, 0]);
    expect(parseShape('XX0232')).toEqual([null, null, 0, 2, 3, 2]);
  });
  it('parses separated shapes, including two-digit frets', () => {
    expect(parseShape('x-3-2-0-1-0')).toEqual([null, 3, 2, 0, 1, 0]);
    expect(parseShape('x 10 12 12 11 10')).toEqual([null, 10, 12, 12, 11, 10]);
    expect(parseShape(' 3, 2, 0, 0, 0, 3 ')).toEqual([3, 2, 0, 0, 0, 3]);
  });
  it('rejects malformed shapes', () => {
    for (const bad of ['x3201', 'x320100', 'x3201a', 'x-3-2-0-1', '1 2 3 4 5 25', '']) expect(() => parseShape(bad)).toThrow();
  });
  it('formats and round-trips', () => {
    expect(formatShape([null, 3, 2, 0, 1, 0])).toBe('x32010');
    expect(formatShape([null, 10, 12, 12, 11, 10])).toBe('x-10-12-12-11-10');
    for (const v of VOICINGS) expect(parseShape(formatShape(v.frets))).toEqual(v.frets);
    expect(parseShape(formatShape([null, 10, 12, 12, 11, 10]))).toEqual([null, 10, 12, 12, 11, 10]);
  });
  it('sameFrets compares every string', () => {
    expect(sameFrets([0, 2, 2, 0, 0, 0], parseShape('022000'))).toBe(true);
    expect(sameFrets([0, 2, 2, 0, 0, 0], parseShape('022100'))).toBe(false);
    expect(sameFrets([null, 2, 2, 0, 0, 0], parseShape('022000'))).toBe(false);
  });
});

describe('finger helpers', () => {
  it('fingerPlacements lists fretted strings with fingers', () => {
    expect(fingerPlacements(catalogVoicing('em-open'))).toEqual([
      { finger: 2, string: 1, fret: 2 },
      { finger: 3, string: 2, fret: 2 },
    ]);
  });
  it('fingerCount counts distinct fingers', () => {
    expect(fingerCount(catalogVoicing('em-open'))).toBe(2);
    expect(fingerCount(catalogVoicing('dfs-full'))).toBe(4);
    expect(fingerCount(catalogVoicing('g-easy'))).toBe(1);
    const barreF = makeVoicing({ fingers: [1, 3, 4, 2, 1, 1] });
    expect(fingerCount(barreF)).toBe(4);
  });
  it('frettedSpan ignores open and muted strings', () => {
    expect(frettedSpan(catalogVoicing('em-open'))).toBe(0);
    expect(frettedSpan(catalogVoicing('c-open'))).toBe(2);
    expect(frettedSpan(catalogVoicing('g-easy'))).toBe(0);
    expect(frettedSpan({ frets: parseShape('x 5 7 7 6 5') })).toBe(2);
  });
  it('requiresBarre: explicit barre or repeated finger', () => {
    expect(requiresBarre(catalogVoicing('a-open'))).toBe(false);
    expect(requiresBarre(makeVoicing({ barre: { finger: 1, fret: 1, fromString: 0, toString: 5 } }))).toBe(true);
    expect(requiresBarre(makeVoicing({ fingers: [null, 1, 1, null, null, null] }))).toBe(true);
  });
});

describe('voicingSummary', () => {
  it('Em: E B E G B E, bass E', () => {
    const s = voicingSummary(catalogVoicing('em-open'));
    expect(s.notes.map((n) => n.midi)).toEqual([40, 47, 52, 55, 59, 64]);
    expect(s.pitchClasses).toEqual([4, 7, 11]);
    expect(s.bass).toMatchObject({ string: 0, midi: 40, pc: 4 });
    expect(s.noteNames).toEqual(['E', 'B', 'E', 'G', 'B', 'E']);
  });
  it('muted strings never sound and are null in noteNames', () => {
    const s = voicingSummary(catalogVoicing('dsus2-open'));
    expect(s.notes.map((n) => n.string)).toEqual([2, 3, 4, 5]);
    expect(s.noteNames).toEqual([null, null, 'D', 'A', 'D', 'E']);
    expect(s.bass!.pc).toBe(2);
  });
  it('spells in chord: E major shows G#, Cmaj7 shows C E G B E, D/F# bass F#', () => {
    expect(voicingSummary(catalogVoicing('e-open')).noteNames).toEqual(['E', 'B', 'E', 'G#', 'B', 'E']);
    expect(voicingSummary(catalogVoicing('cmaj7-open')).noteNames).toEqual([null, 'C', 'E', 'G', 'B', 'E']);
    const dfs = voicingSummary(catalogVoicing('dfs-full'));
    expect(dfs.bass).toMatchObject({ string: 0, pc: 6 });
    expect(dfs.noteNames[0]).toBe('F#');
    expect(voicingSummary(catalogVoicing('gb-open')).bass).toMatchObject({ string: 1, pc: 11 });
  });
  it('all strings muted → no notes and null bass', () => {
    const s = voicingSummary(makeVoicing({ frets: parseShape('xxxxxx'), fingers: [null, null, null, null, null, null] }));
    expect(s.notes).toEqual([]);
    expect(s.bass).toBeNull();
  });
});

describe('validateVoicing', () => {
  it('accepts every catalog voicing', () => {
    for (const v of VOICINGS) expect(messages(v, VOICINGS), v.id).toEqual([]);
  });
  it('accepts the base fixture', () => {
    expect(messages(makeVoicing())).toEqual([]);
  });

  it('requires six frets and fingers with valid values', () => {
    expect(messages(makeVoicing({ frets: [0, 2, 2] as never }))[0]).toMatch(/six entries/);
    expect(messages(makeVoicing({ fingers: [null] as never }))[0]).toMatch(/six entries/);
    expect(messages(makeVoicing({ frets: [null, 3, 2, 0, 1.5, 0] }))).toEqual(['fixture.frets[4]: fret must be null (muted) or an integer 0–24']);
    expect(messages(makeVoicing({ frets: [null, 3, 2, 0, 1, 25] }))[0]).toMatch(/frets\[5\]/);
    expect(messages(makeVoicing({ frets: [null, 3, 2, 0, 1, -1] }))[0]).toMatch(/frets\[5\]/);
    expect(messages(makeVoicing({ fingers: [null, 3, 2, null, 5 as never, null] }))[0]).toMatch(/fingers\[4\]: finger must be null or 1–4/);
  });

  it('rejects a finger on an open or muted string', () => {
    expect(messages(makeVoicing({ fingers: [null, 3, 2, 1, 1, null] }))).toContain('fixture.fingers[3]: finger 1 assigned to an open string');
    expect(messages(makeVoicing({ fingers: [4, 3, 2, null, 1, null] }))).toContain('fixture.fingers[0]: finger 4 assigned to a muted string');
  });

  it('rejects a fretted string without a finger', () => {
    expect(messages(makeVoicing({ fingers: [null, 3, null, null, 1, null] }))).toContain('fixture.fingers[2]: fretted string (fret 2) has no finger');
  });

  it('rejects the same finger on several strings without a barre', () => {
    const v = makeVoicing({ id: 'a-bad', frets: parseShape('x02220'), fingers: [null, null, 1, 1, 1, null], rootPc: 9, rootName: 'A', spelling: ['A', 'C#', 'E'], displayName: 'A' });
    expect(messages(v).some((m) => /finger 1 used on strings 2, 3, 4 without an explicit barre/.test(m))).toBe(true);
  });

  it('accepts a correct barre and rejects inconsistent barre metadata', () => {
    const fBarre = makeVoicing({
      id: 'f-barre',
      frets: parseShape('133211'),
      fingers: [1, 3, 4, 2, 1, 1],
      rootPc: 5,
      rootName: 'F',
      spelling: ['F', 'A', 'C'],
      displayName: 'F',
      barre: { finger: 1, fret: 1, fromString: 0, toString: 5 },
    });
    expect(messages(fBarre)).toEqual([]);
    expect(messages({ ...fBarre, barre: { finger: 1, fret: 1, fromString: 0, toString: 4 } }).join('\n')).toMatch(/used outside the barre/);
    expect(messages({ ...fBarre, barre: { finger: 2, fret: 1, fromString: 0, toString: 5 } }).join('\n')).toMatch(/barre end string 0/);
    expect(messages({ ...fBarre, barre: { finger: 1, fret: 2, fromString: 0, toString: 5 } }).join('\n')).toMatch(/barre fret 2/);
    expect(messages({ ...fBarre, barre: { finger: 1, fret: 1, fromString: 3, toString: 3 } }).join('\n')).toMatch(/at least two strings/);
    // An open string inside a barre cannot ring.
    const openInside = { ...fBarre, frets: parseShape('133011'), fingers: [1, 3, 4, null, 1, 1] } as Voicing;
    expect(messages(openInside).join('\n')).toMatch(/inside the barre cannot sound below/);
  });

  it('rejects a lower-numbered finger on a higher fret than a higher-numbered finger', () => {
    // C x32010 with fingers 1 and 3 swapped: finger 1 at fret 3, finger 3 at fret 1.
    const v = makeVoicing({ fingers: [null, 1, 2, null, 3, null] });
    expect(messages(v).join('\n')).toMatch(/impossible assignment: finger 1 at fret 3 is above finger 2 at fret 2/);
  });

  it('rejects spans wider than four frets', () => {
    const v = makeVoicing({ frets: parseShape('x-3-2-0-1-8'), fingers: [null, 3, 2, null, 1, 4] });
    expect(messages(v).join('\n')).toMatch(/span of 7 frets/);
  });

  it('checks rootName against rootPc and valid names', () => {
    expect(messages(makeVoicing({ rootName: 'B#' })).join('\n')).toMatch(/spelling must be B# D## F##/);
    expect(messages(makeVoicing({ rootName: 'B#', spelling: ['B#', 'D##', 'F##'], displayName: 'B#' }))).toEqual([]);
    expect(messages(makeVoicing({ rootName: 'D' })).join('\n')).toMatch(/rootName D does not match rootPc 0/);
    expect(messages(makeVoicing({ rootName: 'H' })).join('\n')).toMatch(/invalid root name/);
    expect(messages(makeVoicing({ rootPc: 12 })).join('\n')).toMatch(/rootPc must be an integer 0–11/);
    expect(messages(makeVoicing({ quality: 'dim' as never })).join('\n')).toMatch(/unknown quality/);
  });

  it('rejects wrong spelling (e.g. sharp-only table)', () => {
    const e = catalogVoicing('e-open');
    expect(messages({ ...e, spelling: ['E', 'Ab', 'B'] })).toEqual(['e-open.spelling: spelling must be E G# B']);
  });

  it('rejects shapes whose pitches do not form the intended chord', () => {
    expect(messages(makeVoicing({ quality: 'minor', spelling: ['C', 'Eb', 'G'], displayName: 'Cm' })).join('\n')).toMatch(/do not form C minor \(found: C\)/);
    const silent = makeVoicing({ frets: parseShape('xxxxxx'), fingers: [null, null, null, null, null, null] });
    expect(messages(silent).join('\n')).toMatch(/every string is muted/);
  });

  it("requires 'partial' shapes to be complete chords", () => {
    const noFifth = makeVoicing({ frets: parseShape('x3201x'), fingers: [null, 3, 2, null, 1, null], tags: ['partial'] });
    // x3201x = C E G C: still complete. Remove G too:
    expect(messages(noFifth)).toEqual([]);
    const incomplete = makeVoicing({ frets: parseShape('x32x1x'), fingers: [null, 3, 2, null, 1, null], tags: ['partial'], displayName: 'C(no5)' });
    expect(messages(incomplete).join('\n')).toMatch(/'partial' shapes must still contain every chord tone/);
    expect(messages({ ...incomplete, tags: [] })).toEqual([]);
    expect(messages({ ...incomplete, tags: [], displayName: 'C' }).join('\n')).toMatch(/displayName must be "C\(no5\)"/);
  });

  it('checks inversion against the computed bass', () => {
    const gb = catalogVoicing('gb-open');
    expect(messages({ ...gb, inversion: undefined }).join('\n')).toMatch(/bass B implies inversion 'first'/);
    expect(messages({ ...gb, inversion: 'second' }).join('\n')).toMatch(/inversion 'first'/);
    expect(messages({ ...catalogVoicing('em-open'), inversion: 'first' }).join('\n')).toMatch(/omit inversion when the bass is the root/);
  });

  it('checks displayName', () => {
    expect(messages({ ...catalogVoicing('gb-open'), displayName: 'G' })).toEqual(['gb-open.displayName: displayName must be "G/B"']);
    expect(messages({ ...catalogVoicing('em-open'), displayName: 'Emin' })).toEqual(['em-open.displayName: displayName must be "Em"']);
  });

  it('checks easierAlternativeIds against the catalog', () => {
    const g = catalogVoicing('g-open');
    expect(messages({ ...g, easierAlternativeIds: ['nope'] }, VOICINGS)).toEqual(['g-open.easierAlternativeIds[0]: unknown voicing "nope"']);
    expect(messages({ ...g, easierAlternativeIds: ['em-open'] }, VOICINGS).join('\n')).toMatch(/not the same chord/);
    expect(messages({ ...g, easierAlternativeIds: ['g-open'] }, VOICINGS).join('\n')).toMatch(/own easier alternative/);
    expect(messages({ ...g, easierAlternativeIds: ['nope'] })).toEqual([]); // no catalog context
  });

  it('checks tuningId and difficulty', () => {
    expect(messages(makeVoicing({ tuningId: 'dadgad' }))).toEqual(['fixture.tuningId: unknown tuning "dadgad"']);
    expect(messages(makeVoicing({ difficulty: 4 as never }))).toEqual(['fixture.difficulty: difficulty must be 1, 2 or 3']);
  });
});

describe('review: adversarial validation and parsing', () => {
  it('parseShape never turns a negative fret into a positive one, and rejects empty entries', () => {
    for (const bad of ['-1 0 0 0 0 0', 'x -1 2 0 1 0', 'x,-3,2,0,1,0', 'x--3-2-0-1', '-x-3-2-0-1-0', 'x-3-2-0-1-0-', 'x,3,,2,0,1']) {
      expect(() => parseShape(bad), bad).toThrow();
    }
    expect(parseShape('x - 3 - 2 - 0 - 1 - 0')).toEqual([null, 3, 2, 0, 1, 0]);
    expect(parseShape('x/3/2/0/1/0')).toEqual([null, 3, 2, 0, 1, 0]);
  });

  it('requires a canonical rootName (symbols are built from it verbatim)', () => {
    expect(messages(makeVoicing({ rootName: 'c', displayName: 'c' }))).toEqual(['fixture.rootName: rootName must be written "C"']);
    expect(messages(makeVoicing({ rootName: ' C ', displayName: ' C ' })).join('\n')).toMatch(/rootName must be written "C"/);
    const fsharp = makeVoicing({
      frets: parseShape('xx4322'),
      fingers: [null, null, 4, 3, 1, 2],
      rootPc: 6,
      rootName: 'F♯',
      spelling: ['F#', 'A#', 'C#'],
      displayName: 'F♯',
    });
    expect(messages(fsharp)).toEqual(['fixture.rootName: rootName must be written "F#"']);
    expect(messages({ ...fsharp, rootName: 'F#', displayName: 'F#' })).toEqual([]);
  });

  it('compares spelling element by element', () => {
    expect(messages(makeVoicing({ spelling: ['C E', 'G'] }))).toEqual(['fixture.spelling: spelling must be C E G']);
    expect(messages(makeVoicing({ spelling: ['C', 'E', 'G', 'C'] }))).toEqual(['fixture.spelling: spelling must be C E G']);
  });

  it('rejects open-string fingers and impossible orders in every catalog voicing mutation', () => {
    // Swapping any two distinct fingers on different frets in a catalog shape must be flagged.
    for (const v of VOICINGS) {
      const placed = fingerPlacements(v);
      for (const a of placed) {
        for (const b of placed) {
          if (a.finger >= b.finger || a.fret === b.fret) continue;
          const fingers = [...v.fingers];
          fingers[a.string] = b.finger;
          fingers[b.string] = a.finger;
          expect(messages({ ...v, fingers: fingers as unknown as Voicing['fingers'] }).join('\n'), v.id).toMatch(/impossible assignment/);
        }
      }
    }
  });

  it('a barre must cover exactly the strings that use its finger', () => {
    const f = makeVoicing({
      frets: parseShape('133211'),
      fingers: [1, 3, 4, 2, 1, 1],
      rootPc: 5,
      rootName: 'F',
      spelling: ['F', 'A', 'C'],
      displayName: 'F',
      barre: { finger: 1, fret: 1, fromString: 1, toString: 5 },
    });
    // String 0 uses finger 1 but lies outside the declared barre; string 1 (barre end) is not finger 1.
    const text = messages(f).join('\n');
    expect(text).toMatch(/used outside the barre/);
    expect(text).toMatch(/barre end string 1/);
  });
});
