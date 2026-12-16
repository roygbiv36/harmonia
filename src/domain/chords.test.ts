import { VOICINGS } from '../catalog/voicings';
import {
  CHORD_QUALITIES,
  CHORD_TEMPLATES,
  chordSymbol,
  chordTonePitchClasses,
  identifyChord,
  identifyVoicing,
  isChordQuality,
  transposePitchClasses,
} from './chords';
import { noteNameToPc } from './notes';
import { soundingNotes, uniquePitchClasses } from './pitch';
import { catalogVoicing, makeVoicing } from './testFixtures';
import { parseShape } from './voicing';

const pcs = (...names: string[]) => names.map(noteNameToPc);
const shapeVoicing = (shape: string) => makeVoicing({ frets: parseShape(shape) });

describe('CHORD_TEMPLATES', () => {
  it('declares the seven templates with the spec intervals and suffixes', () => {
    expect(CHORD_QUALITIES).toEqual(['major', 'minor', 'sus2', 'sus4', 'dominant7', 'maj7', 'min7']);
    const table = Object.fromEntries(CHORD_QUALITIES.map((q) => [q, [CHORD_TEMPLATES[q].intervals, CHORD_TEMPLATES[q].suffix]]));
    expect(table).toEqual({
      major: [[0, 4, 7], ''],
      minor: [[0, 3, 7], 'm'],
      sus2: [[0, 2, 7], 'sus2'],
      sus4: [[0, 5, 7], 'sus4'],
      dominant7: [[0, 4, 7, 10], '7'],
      maj7: [[0, 4, 7, 11], 'maj7'],
      min7: [[0, 3, 7, 10], 'm7'],
    });
    for (const q of CHORD_QUALITIES) {
      const t = CHORD_TEMPLATES[q];
      expect(t.roles).toHaveLength(t.intervals.length);
      expect(t.letterSteps).toHaveLength(t.intervals.length);
      expect(t.roles[0]).toBe('root');
    }
  });
  it('isChordQuality guards untrusted strings', () => {
    expect(isChordQuality('maj7')).toBe(true);
    expect(isChordQuality('toString')).toBe(false);
    expect(isChordQuality(3)).toBe(false);
  });
  it('chordTonePitchClasses wraps modulo 12', () => {
    expect(chordTonePitchClasses(11, 'min7')).toEqual([11, 2, 6, 9]);
  });
});

describe('chordSymbol', () => {
  it('formats plain, slash and incomplete symbols', () => {
    expect(chordSymbol('E', 'minor')).toBe('Em');
    expect(chordSymbol('G', 'major', { bassName: 'B' })).toBe('G/B');
    expect(chordSymbol('D', 'major', { bassName: 'F#' })).toBe('D/F#');
    expect(chordSymbol('C', 'major', { omitted: ['5'] })).toBe('C(no5)');
    expect(chordSymbol('C', 'major', { omitted: ['5'], bassName: 'E' })).toBe('C(no5)/E');
    expect(chordSymbol('Bb', 'dominant7')).toBe('Bb7');
    expect(chordSymbol('A', 'sus2', { bassName: 'E' })).toBe('Asus2/E');
    expect(chordSymbol('C', 'maj7')).toBe('Cmaj7');
    expect(chordSymbol('A', 'min7')).toBe('Am7');
  });
});

describe('transposePitchClasses', () => {
  it('transposes modulo 12, including negative and large intervals', () => {
    expect(transposePitchClasses([0, 4, 7], 2)).toEqual([2, 6, 9]);
    expect(transposePitchClasses([9, 0, 4], 5)).toEqual([2, 5, 9]);
    expect(transposePitchClasses([0, 4, 7], -1)).toEqual([11, 3, 6]);
    expect(transposePitchClasses([0, 4, 7], -13)).toEqual([11, 3, 6]);
    expect(transposePitchClasses([11], 25)).toEqual([0]);
    expect(transposePitchClasses([], 3)).toEqual([]);
  });
  it('identification is transposition-invariant', () => {
    for (let t = -12; t <= 12; t += 1) {
      const id = identifyChord(transposePitchClasses([4, 7, 11], t), (4 + t + 24) % 12);
      expect(id.status).toBe('exact');
      expect(id.candidates[0]!.quality).toBe('minor');
      expect(id.candidates[0]!.rootPc).toBe((((4 + t) % 12) + 12) % 12);
    }
  });
});

describe('identifyChord', () => {
  it('identifies exact triads and sevenths', () => {
    const em = identifyChord(pcs('E', 'G', 'B'), 4);
    expect(em.status).toBe('exact');
    expect(em.candidates).toHaveLength(1);
    expect(em.candidates[0]).toMatchObject({ symbol: 'Em', match: 'exact', omitted: [], isSlash: false, inversion: 'root' });
    expect(em.candidates[0]!.spelling).toEqual(['E', 'G', 'B']);
    expect(em.pitchClasses).toEqual([4, 7, 11]);

    expect(identifyChord(pcs('E', 'G#', 'B', 'D'), 4).candidates[0]!.symbol).toBe('E7');
    expect(identifyChord(pcs('C', 'E', 'G', 'B'), 0).candidates[0]!.symbol).toBe('Cmaj7');
  });

  it('002200 (E A E A B E) → Esus4 first, Asus2/E alternate, never Dsus2', () => {
    const id = identifyVoicing(shapeVoicing('002200'));
    expect(id.pitchClasses).toEqual([4, 9, 11]);
    expect(id.status).toBe('ambiguous');
    expect(id.candidates.map((c) => c.symbol)).toEqual(['Esus4', 'Asus2/E']);
    expect(id.candidates[1]!.inversion).toBe('second');
    expect(id.candidates.some((c) => c.rootPc === 2)).toBe(false);
  });

  it('Dsus2 ↔ Asus4/D are both reported, Dsus2 first', () => {
    const id = identifyVoicing(catalogVoicing('dsus2-open'));
    expect(id.status).toBe('ambiguous');
    expect(id.candidates.map((c) => c.symbol)).toEqual(['Dsus2', 'Asus4/D']);
  });

  it('Dsus4 ↔ Gsus2/D and Asus2 ↔ Esus4/A', () => {
    expect(identifyVoicing(catalogVoicing('dsus4-open')).candidates.map((c) => c.symbol)).toEqual(['Dsus4', 'Gsus2/D']);
    expect(identifyVoicing(catalogVoicing('asus2-open')).candidates.map((c) => c.symbol)).toEqual(['Asus2', 'Esus4/A']);
  });

  it('E + B (power chord) → unknown; a third is never inferred', () => {
    const id = identifyChord(pcs('E', 'B'), 4);
    expect(id.status).toBe('unknown');
    expect(id.candidates).toEqual([]);
    expect(identifyVoicing(shapeVoicing('022xxx')).status).toBe('unknown');
  });

  it('C + E → C(no5), incomplete and labelled', () => {
    const id = identifyChord(pcs('C', 'E'), 0);
    expect(id.status).toBe('incomplete');
    expect(id.candidates).toHaveLength(1);
    expect(id.candidates[0]).toMatchObject({ symbol: 'C(no5)', match: 'incomplete', omitted: ['5'], spelling: ['C', 'E'] });
    expect(identifyChord(pcs('C', 'E'), 4).candidates[0]!.symbol).toBe('C(no5)/E');
  });

  it('only the fifth may be omitted', () => {
    expect(identifyChord(pcs('C', 'G'), 0).status).toBe('unknown'); // no third
    expect(identifyChord(pcs('C', 'E', 'Bb'), 0).candidates[0]).toMatchObject({ symbol: 'C7(no5)', match: 'incomplete' });
    expect(identifyChord(pcs('C', 'G', 'B'), 0).status).toBe('unknown'); // third missing from maj7
    expect(identifyChord(pcs('C', 'D'), 0).status).toBe('unknown'); // no sus dyads
    expect(identifyChord(pcs('C', 'F'), 0).status).toBe('unknown');
  });

  it('never allows extra tones', () => {
    expect(identifyChord(pcs('C', 'E', 'G', 'D'), 0).status).toBe('unknown'); // add9 is not a template
    expect(identifyChord(pcs('C', 'E', 'G', 'A'), 0).candidates.map((c) => c.symbol)).toEqual(['Am7/C']);
  });

  it('exact candidates rank before incomplete ones', () => {
    // {C, E, G, B}: Cmaj7 exact; no incomplete reading should outrank it.
    const id = identifyChord(pcs('C', 'E', 'G', 'B'), 4);
    expect(id.candidates[0]!.match).toBe('exact');
    expect(id.candidates[0]!.symbol).toBe('Cmaj7/E');
  });

  it('single pitch class or empty input → unknown', () => {
    expect(identifyChord([], null).status).toBe('unknown');
    expect(identifyChord([4, 4, 16], 4).status).toBe('unknown');
    expect(identifyChord([], null).bassPc).toBeNull();
    expect(identifyVoicing(shapeVoicing('xxxxxx')).status).toBe('unknown');
  });

  it('adds a bass that is missing from pcs; null bass means root position', () => {
    expect(identifyChord(pcs('C', 'E'), 7).candidates[0]!.symbol).toBe('C/G');
    const noBass = identifyChord(pcs('G', 'B', 'D'), null);
    expect(noBass.candidates[0]).toMatchObject({ symbol: 'G', isSlash: false, inversion: 'root', bassPc: 7 });
  });

  it('uses supplied root spellings', () => {
    const id = identifyChord([1, 5, 8], 1, { rootNames: { 1: 'Db' } });
    expect(id.candidates[0]!.symbol).toBe('Db');
    expect(id.candidates[0]!.spelling).toEqual(['Db', 'F', 'Ab']);
    expect(identifyChord([1, 5, 8], 1).candidates[0]!.symbol).toBe('C#');
  });

  it('is deterministic regardless of input order and duplicates', () => {
    const a = identifyChord([4, 9, 11], 4);
    const b = identifyChord([11, 4, 9, 9, 16, -1], 4);
    expect(b).toEqual(a);
  });

  it('A C E G → Am7 exact (C6 is not a template)', () => {
    expect(identifyVoicing(catalogVoicing('am7-open')).candidates.map((c) => c.symbol)).toEqual(['Am7']);
  });
});

describe('identifyVoicing on fixtures (docs/HARMONY.md Tests)', () => {
  const names = (id: string) => {
    const v = catalogVoicing(id);
    return soundingNotes(v).map((n) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n.pc]);
  };
  it('Em pitches E B E G B E', () => expect(names('em-open')).toEqual(['E', 'B', 'E', 'G', 'B', 'E']));
  it('Dsus2 pitches D A D E', () => expect(names('dsus2-open')).toEqual(['D', 'A', 'D', 'E']));
  it('Cmaj7 pitches C E G B E', () => expect(names('cmaj7-open')).toEqual(['C', 'E', 'G', 'B', 'E']));

  it('slash bass is correct: G/B bass B, D/F# bass F#, G/D bass D', () => {
    const gb = identifyVoicing(catalogVoicing('gb-open'));
    expect(gb.bassPc).toBe(11);
    expect(gb.candidates[0]).toMatchObject({ symbol: 'G/B', isSlash: true, inversion: 'first' });
    for (const id of ['dfs-full', 'dfs-partial']) {
      const d = identifyVoicing(catalogVoicing(id));
      expect(d.bassPc).toBe(6);
      expect(d.candidates[0]!.symbol).toBe('D/F#');
    }
    expect(identifyVoicing(catalogVoicing('g-easy')).candidates[0]).toMatchObject({ symbol: 'G/D', inversion: 'second' });
  });

  it('muted strings never contribute pitch classes', () => {
    const d = catalogVoicing('d-open'); // xx0232
    expect(uniquePitchClasses(soundingNotes(d))).toEqual([2, 6, 9]);
    expect(identifyVoicing(d).pitchClasses).not.toContain(4); // low E string muted
  });

  it('every catalog voicing is exact or ambiguous with the intended chord among candidates', () => {
    for (const v of VOICINGS) {
      const id = identifyVoicing(v);
      expect(['exact', 'ambiguous'], v.id).toContain(id.status);
      const hit = id.candidates.find((c) => c.rootPc === v.rootPc && c.quality === v.quality);
      expect(hit, v.id).toBeDefined();
      expect(hit!.symbol, v.id).toBe(v.displayName);
    }
  });
});

describe('review: identification edge cases', () => {
  it('ignores a root-name hint that does not match the pitch class, and normalises valid hints', () => {
    expect(identifyChord([2, 6, 9], 2, { rootNames: { 2: 'C' } }).candidates[0]!.symbol).toBe('D');
    expect(identifyChord([2, 6, 9], 2, { rootNames: { 2: 'nonsense' } }).candidates[0]!.symbol).toBe('D');
    expect(identifyChord([1, 5, 8], 1, { rootNames: { 1: 'D♭' } }).candidates[0]!.symbol).toBe('Db');
    expect(identifyVoicing({ ...catalogVoicing('d-open'), rootName: 'C' }).candidates[0]!.symbol).toBe('D');
  });

  it('two exact readings are ambiguous; one exact plus nothing else is exact', () => {
    expect(identifyChord([2, 7, 9], 7).status).toBe('ambiguous'); // Gsus2 = Dsus4/G
    expect(identifyChord([2, 7, 9], 7).candidates.map((c) => c.symbol)).toEqual(['Gsus2', 'Dsus4/G']);
    expect(identifyChord([0, 4, 7], 7).status).toBe('exact');
  });

  it('seventh in the bass is third inversion; spelled bass follows the chord', () => {
    const c = identifyChord([0, 4, 7, 10], 10).candidates[0]!;
    expect(c).toMatchObject({ symbol: 'C7/Bb', inversion: 'third', isSlash: true });
    const e7 = identifyChord([4, 8, 11, 2], 8).candidates[0]!;
    expect(e7.symbol).toBe('E7/G#'); // G#, never Ab, in an E chord
  });

  it('identification never depends on which string carries a duplicate', () => {
    const a = identifyVoicing(shapeVoicing('x32010'));
    const b = identifyVoicing(shapeVoicing('x3201x'));
    expect(b.candidates.map((c) => c.symbol)).toEqual(a.candidates.map((c) => c.symbol));
  });
});
