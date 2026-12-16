import { requireVoicing } from '../../catalog';
import type { Voicing } from '../../domain';
import {
  describeStrings,
  displayNoteName,
  movementText,
  spokenNoteName,
  stringButtonLabel,
  stringName,
  stringNumber,
} from './fretboardText';

const em = requireVoicing('em-open');
const e = requireVoicing('e-open');
const c = requireVoicing('c-open');
const cmaj7 = requireVoicing('cmaj7-open');

describe('string naming', () => {
  it('numbers strings 6 (low E) to 1 (high E)', () => {
    expect([0, 1, 2, 3, 4, 5].map(stringNumber)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it('distinguishes low and high E in standard tuning', () => {
    expect([0, 1, 2, 3, 4, 5].map((s) => stringName(s))).toEqual(['low E', 'A', 'D', 'G', 'B', 'high E']);
  });
});

describe('note names', () => {
  it('speaks accidentals as words', () => {
    expect(spokenNoteName('G#')).toBe('G sharp');
    expect(spokenNoteName('Bb')).toBe('B flat');
    expect(spokenNoteName('F##')).toBe('F double sharp');
    expect(spokenNoteName('E')).toBe('E');
  });

  it('shows music symbols visually', () => {
    expect(displayNoteName('G#')).toBe('G\u266F');
    expect(displayNoteName('Bb')).toBe('B\u266D');
    expect(displayNoteName('B')).toBe('B');
  });
});

describe('movementText', () => {
  it('pluralises', () => {
    expect(movementText(0)).toBe('No fingers move');
    expect(movementText(1)).toBe('1 finger moves');
    expect(movementText(3)).toBe('3 fingers move');
  });
});

describe('describeStrings', () => {
  it('describes em-open string by string, low E first', () => {
    expect(describeStrings(em).map((s) => s.description)).toEqual([
      'String 6, low E: open, sounds E',
      'String 5, A: fret 2, middle finger (2), sounds B',
      'String 4, D: fret 2, ring finger (3), sounds E',
      'String 3, G: open, sounds G',
      'String 2, B: open, sounds B',
      'String 1, high E: open, sounds E',
    ]);
  });

  it('describes muted strings in c-open', () => {
    const d = describeStrings(c).map((s) => s.description);
    expect(d[0]).toBe('String 6, low E: muted, not played');
    expect(d[1]).toBe('String 5, A: fret 3, ring finger (3), sounds C');
    expect(d[4]).toBe('String 2, B: fret 1, index finger (1), sounds C');
  });

  it('marks the added finger for em-open → e-open and leaves retained fingers plain', () => {
    const states = describeStrings(e, em);
    expect(states[3]).toMatchObject({ fingerChange: 'added', cue: 'new', finger: 1, fret: 1 });
    expect(states[3]!.description).toBe('String 3, G: fret 1, index finger (1), sounds G sharp — new');
    expect(states[1]).toMatchObject({ fingerChange: 'retained', cue: null });
    expect(states[1]!.description).toBe('String 5, A: fret 2, middle finger (2), sounds B');
    expect(states.filter((s) => s.cue !== null).map((s) => s.index)).toEqual([3]);
  });

  it('marks the lifted finger for c-open → cmaj7-open', () => {
    const states = describeStrings(cmaj7, c);
    expect(states[4]).toMatchObject({ cue: 'lifted', fret: 0, stateChanged: false });
    expect(states[4]!.lifted).toEqual([{ finger: 1, string: 4, fret: 1 }]);
    expect(states[4]!.description).toBe('String 2, B: open, sounds B — index finger (1) lifted from fret 1');
    expect(states[0]!.description).toBe('String 6, low E: muted, not played');
    expect(states.filter((s) => s.cue !== null).map((s) => s.index)).toEqual([4]);
  });

  it('describes moved fingers and unexplained state changes', () => {
    // e-open → am-open: the Em/E shape moves over one string.
    const am = requireVoicing('am-open');
    const states = describeStrings(am, e);
    expect(states[0]).toMatchObject({ stateChanged: true, cue: 'changed' });
    expect(states[0]!.description).toBe('String 6, low E: muted, not played — changed (was open)');
    expect(states[2]).toMatchObject({ fingerChange: 'moved', cue: 'moved' });
    expect(states[2]!.description).toBe('String 4, D: fret 2, middle finger (2), sounds E — moved from string 5');
    expect(states[4]!.description).toBe('String 2, B: fret 1, index finger (1), sounds C — moved from string 3');
  });

  it('describes a moved finger on the same string by fret', () => {
    const shifted: Voicing = { ...c, id: 'test-shift', frets: [null, 3, 2, 0, 3, 0], fingers: [null, 3, 2, null, 1, null] };
    const states = describeStrings(shifted, c);
    expect(states[4]!.description).toContain('moved from fret 1');
  });

  it('mentions a barre', () => {
    const barred: Voicing = {
      ...em,
      id: 'test-barre',
      frets: [1, 3, 3, 2, 1, 1],
      fingers: [1, 3, 4, 2, 1, 1],
      rootPc: 5,
      rootName: 'F',
      quality: 'major',
      spelling: ['F', 'A', 'C'],
      displayName: 'F',
      barre: { finger: 1, fret: 1, fromString: 0, toString: 5 },
    };
    const d = describeStrings(barred);
    expect(d[0]!.description).toBe('String 6, low E: fret 1, index finger (1) barre, sounds F');
    expect(d[0]!.barre).toBe(true);
    expect(d[1]!.barre).toBe(false);
  });
});

describe('stringButtonLabel', () => {
  it('labels fretted, open and muted strings', () => {
    expect(stringButtonLabel(em, 1)).toBe('Play string 5, A, fret 2 (B)');
    expect(stringButtonLabel(em, 0)).toBe('Play string 6, low E, open (E)');
    expect(stringButtonLabel(e, 3)).toBe('Play string 3, G, fret 1 (G sharp)');
    expect(stringButtonLabel(c, 0)).toBe('String 6 muted');
  });
});
