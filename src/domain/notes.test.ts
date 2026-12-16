import {
  areEnharmonic,
  isNoteName,
  noteNameToPc,
  parseNoteName,
  preferredRootName,
  spellChord,
  spellInChord,
  spellWithLetter,
} from './notes';

describe('parseNoteName', () => {
  it('parses naturals, sharps, flats and doubles', () => {
    expect(parseNoteName('C')).toEqual({ letter: 'C', accidental: 0, pc: 0 });
    expect(parseNoteName('F#')).toEqual({ letter: 'F', accidental: 1, pc: 6 });
    expect(parseNoteName('Bb')).toEqual({ letter: 'B', accidental: -1, pc: 10 });
    expect(parseNoteName('Ebb').pc).toBe(2);
    expect(parseNoteName('F##').pc).toBe(7);
    expect(parseNoteName('Fx').pc).toBe(7);
    expect(parseNoteName('C\u266F').pc).toBe(1);
    expect(parseNoteName('E\u266D').pc).toBe(3);
    expect(parseNoteName(' g ').letter).toBe('G');
  });
  it('wraps around the octave', () => {
    expect(parseNoteName('Cb').pc).toBe(11);
    expect(parseNoteName('B#').pc).toBe(0);
  });
  it('throws on invalid names', () => {
    for (const bad of ['', 'H', 'C4', 'Cbbb', 'C#b', '#', 'Do']) expect(() => parseNoteName(bad)).toThrow();
    expect(isNoteName('H')).toBe(false);
    expect(isNoteName('Ab')).toBe(true);
  });
});

describe('enharmonic equality', () => {
  it('treats different spellings of one pitch class as equal', () => {
    expect(areEnharmonic('C#', 'Db')).toBe(true);
    expect(areEnharmonic('E#', 'F')).toBe(true);
    expect(areEnharmonic('Cb', 'B')).toBe(true);
    expect(areEnharmonic('G#', 'Ab')).toBe(true);
    expect(areEnharmonic('Fx', 'G')).toBe(true);
  });
  it('distinguishes different pitch classes', () => {
    expect(areEnharmonic('C', 'C#')).toBe(false);
    expect(areEnharmonic('E', 'F')).toBe(false);
  });
  it('noteNameToPc agrees with parse', () => {
    expect(noteNameToPc('A')).toBe(9);
  });
});

describe('preferredRootName', () => {
  it('uses the default mixed table', () => {
    expect(Array.from({ length: 12 }, (_, pc) => preferredRootName(pc))).toEqual([
      'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
    ]);
  });
  it('can prefer flats and wraps negative/large input', () => {
    expect(preferredRootName(1, { preferFlats: true })).toBe('Db');
    expect(preferredRootName(6, { preferFlats: true })).toBe('Gb');
    expect(preferredRootName(-1)).toBe('B');
    expect(preferredRootName(13)).toBe('C#');
  });
});

describe('spellChord (letter based, not a sharp-only table)', () => {
  it.each([
    ['E', 'dominant7', ['E', 'G#', 'B', 'D']],
    ['Bb', 'major', ['Bb', 'D', 'F']],
    ['F#', 'min7', ['F#', 'A', 'C#', 'E']],
    ['E', 'minor', ['E', 'G', 'B']],
    ['D', 'sus2', ['D', 'E', 'A']],
    ['D', 'sus4', ['D', 'G', 'A']],
    ['C', 'maj7', ['C', 'E', 'G', 'B']],
    ['Eb', 'minor', ['Eb', 'Gb', 'Bb']],
    ['Ab', 'major', ['Ab', 'C', 'Eb']],
    ['Db', 'maj7', ['Db', 'F', 'Ab', 'C']],
    ['G#', 'major', ['G#', 'B#', 'D#']],
    ['C#', 'dominant7', ['C#', 'E#', 'G#', 'B']],
    ['B', 'min7', ['B', 'D', 'F#', 'A']],
    ['F', 'sus4', ['F', 'Bb', 'C']],
  ] as const)('%s %s → %j', (root, quality, expected) => {
    expect(spellChord(root, quality)).toEqual(expected);
  });
  it('normalises unicode accidentals in the root', () => {
    expect(spellChord('B\u266D', 'major')).toEqual(['Bb', 'D', 'F']);
  });
  it('throws on invalid input', () => {
    expect(() => spellChord('H', 'major')).toThrow();
    // @ts-expect-error invalid quality
    expect(() => spellChord('C', 'dim')).toThrow();
  });
});

describe('spellWithLetter', () => {
  it('chooses accidentals relative to the letter', () => {
    expect(spellWithLetter('G', 8)).toBe('G#');
    expect(spellWithLetter('A', 8)).toBe('Ab');
    expect(spellWithLetter('B', 0)).toBe('B#');
    expect(spellWithLetter('F', 3)).toBe('Fbb');
  });
});

describe('spellInChord', () => {
  it('uses chord spelling for chord tones', () => {
    expect(spellInChord(8, 'E', 'major')).toBe('G#');
    expect(spellInChord(6, 'D', 'major')).toBe('F#');
    expect(spellInChord(11, 'G', 'major')).toBe('B');
    expect(spellInChord(10, 'Bb', 'major')).toBe('Bb');
    expect(spellInChord(5, 'Bb', 'major')).toBe('F');
  });
  it('falls back to interval spelling for non-chord tones', () => {
    expect(spellInChord(2, 'C', 'major')).toBe('D'); // 2nd
    expect(spellInChord(3, 'C', 'major')).toBe('Eb'); // b3
    expect(spellInChord(6, 'C', 'major')).toBe('F#'); // #4
    expect(spellInChord(10, 'C', 'major')).toBe('Bb'); // b7
    expect(spellInChord(5, 'E', 'minor')).toBe('F'); // b2 from E is F
    expect(spellInChord(1, 'E', 'minor')).toBe('C#'); // 6th from E
    expect(spellInChord(0, 'F#', 'major')).toBe('C'); // avoids B#
  });
});
