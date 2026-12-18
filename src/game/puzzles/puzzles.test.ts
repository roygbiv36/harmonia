import { createWorld } from '../world';
import type { GameEvent, WorldState } from '../types';
import { evaluate } from './conditions';
import { allLit, hintLevel, isFriend, isLit, isSolved, reducePuzzle, stepsRisen } from './engine';
import type { BassStepsSpec, EchoSpec, LanternSetSpec, LockSpec } from './types';

const chord = (voicingId: string, fromId: string | null = null, source: 'heard' | 'touch' = 'heard'): GameEvent => ({
  type: 'chord',
  voicingId,
  fromId,
  source,
});
const note = (midi: number, string: number | null = null): GameEvent => ({ type: 'note', midi, string, source: 'heard' });
const ctx = (world: WorldState, stone: string | null) => ({ world, stone });

const base = { island: 'moss' as const, bypass: { exit: 'moss-mist-arch', label: 'Mist path' }, solvedText: 'Solved.' };

describe('conditions (computed from the domain)', () => {
  const w = createWorld();
  it('exact voicing, bass, contains a pitch class', () => {
    expect(evaluate({ kind: 'voicing', id: 'em7-open' }, chord('em7-open'), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'bass', pc: 11 }, chord('gb-open'), ctx(w, null))).toBe(true); // G/B has B in the bass
    expect(evaluate({ kind: 'bass', pc: 7 }, chord('gb-open'), ctx(w, null))).toBe(false);
    expect(evaluate({ kind: 'containsPc', pc: 2 }, chord('em7-open'), ctx(w, null))).toBe(true); // D in Em7
    expect(evaluate({ kind: 'containsPc', pc: 2 }, chord('em-open'), ctx(w, null))).toBe(false);
  });

  it('retains string N open (from the chord Lumen stood on)', () => {
    expect(evaluate({ kind: 'retainsOpen', string: 5 }, chord('em7-open', 'em-open'), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'retainsOpen', string: 5 }, chord('d-open', 'em-open'), ctx(w, null))).toBe(false);
    expect(evaluate({ kind: 'retainsOpen', string: 2 }, chord('em7-open', 'em-open'), ctx(w, null))).toBe(false); // Em's D string is fretted
  });

  it('moved-finger count from the current stone', () => {
    expect(evaluate({ kind: 'movedFingers', max: 1 }, chord('em7-open', 'em-open'), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'movedFingers', max: 1 }, chord('dsus4-open', 'd-open'), ctx(w, null))).toBe(false);
    expect(evaluate({ kind: 'movedFingers', min: 2, max: 2 }, chord('dsus4-open', 'd-open'), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'movedFingers', max: 1 }, chord('em7-open', null), ctx(w, null))).toBe(false);
  });

  it('notes: open strings by exact pitch, pitch classes; chord conditions never match notes', () => {
    expect(evaluate({ kind: 'openString', string: 0 }, note(40), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'openString', string: 5 }, note(40), ctx(w, null))).toBe(false); // low E is not high E
    expect(evaluate({ kind: 'openString', string: 1 }, note(45, 1), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'openString', string: 1 }, note(47, 1), ctx(w, null))).toBe(false); // fretted A string
    expect(evaluate({ kind: 'notePc', pc: 4 }, note(64), ctx(w, null))).toBe(true);
    expect(evaluate({ kind: 'voicing', id: 'em-open' }, note(40), ctx(w, null))).toBe(false);
  });

  it('flags, stones and combinators', () => {
    const flagged = { ...w, flags: { a: true, b: 'x' } };
    expect(evaluate({ kind: 'flag', flag: 'a' }, chord('em-open'), ctx(flagged, null))).toBe(true);
    expect(evaluate({ kind: 'flag', flag: 'b', equals: 'y' }, chord('em-open'), ctx(flagged, null))).toBe(false);
    expect(evaluate({ kind: 'atStone', stones: ['em-open'] }, chord('em-open'), ctx(w, 'em-open'))).toBe(true);
    expect(
      evaluate(
        { kind: 'all', of: [{ kind: 'voicing', id: 'em7-open' }, { kind: 'not', of: { kind: 'bass', pc: 7 } }] },
        chord('em7-open'),
        ctx(w, null),
      ),
    ).toBe(true);
    expect(evaluate({ kind: 'any', of: [{ kind: 'voicing', id: 'g-open' }, { kind: 'voicing', id: 'gb-open' }] }, chord('gb-open'), ctx(w, null))).toBe(true);
  });
});

describe('echo creature', () => {
  const spec: EchoSpec = {
    ...base,
    kind: 'echo',
    id: 'echo',
    name: 'The Hummer',
    creature: 'hummer',
    sings: 'em7-open',
    perch: 'em7-open',
    earshot: ['em-open'],
    hints: ['again', 'strings', 'shape'],
    onSolve: [{ kind: 'setFlag', flag: 'sky', value: true }],
  };

  it('sings on request (and only then)', () => {
    const w = createWorld();
    const r = reducePuzzle(spec, w, { type: 'request', target: 'hummer' }, ctx(w, 'em-open'));
    expect(r.reactions).toEqual([expect.objectContaining({ kind: 'sing', voicingId: 'em7-open' })]);
    expect(r.world.flags['echo.sung']).toBe(true);
    expect(reducePuzzle(spec, w, chord('em-open', 'em-open'), ctx(w, 'em-open')).reactions).toEqual([]);
  });

  it('answering with its chord from earshot befriends it, solves the puzzle and applies the effects once', () => {
    const w = createWorld();
    const r = reducePuzzle(spec, w, chord('em7-open', 'em-open', 'touch'), ctx(w, 'em-open'));
    expect(isFriend(r.world, 'hummer')).toBe(true);
    expect(isSolved(r.world, 'echo')).toBe(true);
    expect(r.world.flags.sky).toBe(true);
    expect(r.reactions.map((x) => x.kind)).toEqual(['befriended', 'solved']);
    const again = reducePuzzle(spec, r.world, chord('em7-open', 'em-open'), ctx(r.world, 'em-open'));
    expect(again.reactions).toEqual([]);
    expect(again.world.companions).toEqual(['hummer']);
  });

  it('an answer out of earshot does nothing; a different chord after it sang gets a gentle "not yet"', () => {
    const w = createWorld();
    expect(reducePuzzle(spec, w, chord('em7-open', 'e-open'), ctx(w, 'e-open')).reactions).toEqual([]);
    const sung = { ...w, flags: { 'echo.sung': true } };
    const r = reducePuzzle(spec, sung, chord('e-open', 'em-open'), ctx(sung, 'em-open'));
    expect(r.reactions).toEqual([expect.objectContaining({ kind: 'not-yet' })]);
    expect(isFriend(r.world, 'hummer')).toBe(false);
  });

  it('hints build up: hear again (it sings), the string changes, the shape — and stop at 3', () => {
    let w = createWorld();
    const kinds: string[][] = [];
    for (let i = 0; i < 4; i += 1) {
      const r = reducePuzzle(spec, w, { type: 'hint', target: 'hummer' }, ctx(w, 'em-open'));
      w = r.world;
      kinds.push(r.reactions.map((x) => (x.kind === 'hint' ? `hint${x.level}` : x.kind)));
    }
    expect(kinds).toEqual([['sing', 'hint1'], ['hint2'], ['hint3'], ['hint3']]);
    expect(hintLevel(w, 'echo')).toBe(3);
  });
});

describe('lantern set (with a choice)', () => {
  const spec: LanternSetSpec = {
    ...base,
    kind: 'lanterns',
    id: 'set',
    name: 'Lanterns',
    trigger: 'chord',
    lanterns: [
      { id: 'l-sus2', label: 'Dsus2 lantern', match: { kind: 'voicing', id: 'dsus2-open' }, voicingId: 'dsus2-open' },
      { id: 'l-d', label: 'D lantern', match: { kind: 'voicing', id: 'd-open' }, voicingId: 'd-open' },
      { id: 'l-sus4', label: 'Dsus4 lantern', match: { kind: 'voicing', id: 'dsus4-open' }, voicingId: 'dsus4-open' },
    ],
    choice: { flag: 'ending', options: ['dsus2-open', 'dsus4-open'], prompt: 'Choose.' },
    onSolve: [{ kind: 'setFlag', flag: 'onward', value: true }],
  };

  it('each lantern lights for its chord, in any order; asking only makes it sing', () => {
    let w = createWorld();
    const asked = reducePuzzle(spec, w, { type: 'request', target: 'l-d' }, ctx(w, 'd-open'));
    expect(asked.reactions).toEqual([expect.objectContaining({ kind: 'sing', voicingId: 'd-open' })]);
    expect(isLit(asked.world, 'l-d')).toBe(false);
    for (const id of ['dsus4-open', 'd-open']) w = reducePuzzle(spec, w, chord(id, 'd-open'), ctx(w, 'd-open')).world;
    expect(isLit(w, 'l-sus4') && isLit(w, 'l-d')).toBe(true);
    expect(allLit(spec, w)).toBe(false);
    const last = reducePuzzle(spec, w, chord('dsus2-open', 'd-open'), ctx(w, 'd-open'));
    expect(allLit(spec, last.world)).toBe(true);
    // lighting the last lantern is not a choice: the prompt follows
    expect(last.reactions.map((x) => x.kind)).toEqual(['lantern-lit', 'not-yet']);
    expect(isSolved(last.world, 'set')).toBe(false);
  });

  it('after all are lit, playing an ending chooses it (any option); it can be changed and stays solved', () => {
    let w: WorldState = { ...createWorld(), lanterns: ['l-sus2', 'l-d', 'l-sus4'] };
    const r = reducePuzzle(spec, w, chord('dsus4-open', 'd-open'), ctx(w, 'd-open'));
    expect(r.world.flags.ending).toBe('dsus4-open');
    expect(r.world.flags.onward).toBe(true);
    expect(r.reactions.map((x) => x.kind)).toEqual(['choice', 'solved']);
    w = r.world;
    const changed = reducePuzzle(spec, w, chord('dsus2-open', 'dsus4-open'), ctx(w, 'dsus4-open'));
    expect(changed.world.flags.ending).toBe('dsus2-open');
    expect(changed.reactions.map((x) => x.kind)).toEqual(['choice']);
    expect(reducePuzzle(spec, w, chord('d-open', 'dsus4-open'), ctx(w, 'dsus4-open')).world.flags.ending).toBe('dsus4-open');
  });

  it('runes: a note-triggered set lights each rune for its open string', () => {
    const runes: LanternSetSpec = {
      ...base,
      kind: 'lanterns',
      id: 'runes',
      name: 'Runes',
      trigger: 'note',
      lanterns: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `rune-${i}`, label: `rune ${i}`, match: { kind: 'openString' as const, string: i }, openString: i })),
      onSolve: [{ kind: 'setFlag', flag: 'awake', value: true }],
    };
    let w = createWorld();
    w = reducePuzzle(runes, w, note(40), ctx(w, null)).world;
    w = reducePuzzle(runes, w, chord('em-open'), ctx(w, null)).world; // chords do not light runes
    expect(w.lanterns).toEqual(['rune-0']);
    for (const m of [45, 50, 55, 59]) w = reducePuzzle(runes, w, note(m), ctx(w, null)).world;
    const done = reducePuzzle(runes, w, note(64), ctx(w, null));
    expect(done.reactions.map((x) => x.kind)).toEqual(['rune-lit', 'solved']);
    expect(done.world.flags.awake).toBe(true);
  });
});

describe('resonance lock', () => {
  const spec: LockSpec = {
    ...base,
    kind: 'lock',
    id: 'gate',
    name: 'The moss gate',
    condition: { kind: 'retainsOpen', string: 5 },
    property: 'keeps the high E string ringing open',
    earshot: ['em-open'],
    onSolve: [{ kind: 'setFlag', flag: 'gate.open', value: true }],
  };

  it('several chords open it (a property, not one answer); others leave it closed with words', () => {
    for (const id of ['em7-open', 'e-open', 'e7-open']) {
      const w = createWorld();
      const r = reducePuzzle(spec, w, chord(id, 'em-open'), ctx(w, 'em-open'));
      expect(isSolved(r.world, 'gate')).toBe(true);
      expect(r.reactions[0]).toMatchObject({ kind: 'lock-open' });
    }
    const w = createWorld();
    const no = reducePuzzle(spec, w, chord('d-open', 'em-open'), ctx(w, 'em-open'));
    expect(isSolved(no.world, 'gate')).toBe(false);
    expect(no.reactions[0]!.text).toContain('keeps the high E string ringing open');
  });

  it('only hears chords played within earshot', () => {
    const w = createWorld();
    expect(reducePuzzle(spec, w, chord('em7-open', 'e-open'), ctx(w, 'e-open')).reactions).toEqual([]);
  });
});

describe('stepping stones by bass (G → B → E)', () => {
  const spec: BassStepsSpec = {
    ...base,
    kind: 'bass-steps',
    id: 'steps',
    name: 'The falling stones',
    order: [7, 11, 4],
    labels: ['G', 'B', 'E'],
    earshot: ['g-open', 'gb-open', 'em-open'],
    onSolve: [{ kind: 'setFlag', flag: 'steps.done', value: true }],
  };

  it('rise in the order of the bass notes and solve on the last', () => {
    let w = createWorld();
    w = reducePuzzle(spec, w, chord('g-open', 'g-open'), ctx(w, 'g-open')).world;
    expect(stepsRisen(w, 'steps')).toBe(1);
    w = reducePuzzle(spec, w, chord('gb-open', 'g-open'), ctx(w, 'g-open')).world;
    expect(stepsRisen(w, 'steps')).toBe(2);
    const r = reducePuzzle(spec, w, chord('em-open', 'gb-open'), ctx(w, 'gb-open'));
    expect(r.reactions.map((x) => x.kind)).toEqual(['step-rise', 'solved']);
    expect(r.world.flags['steps.done']).toBe(true);
  });

  it('a wrong bass loses nothing; the first bass starts again', () => {
    let w = createWorld();
    w = reducePuzzle(spec, w, chord('g-open', 'g-open'), ctx(w, 'g-open')).world;
    const wrong = reducePuzzle(spec, w, chord('d-open', 'g-open'), ctx(w, 'g-open'));
    expect(stepsRisen(wrong.world, 'steps')).toBe(1);
    expect(wrong.reactions[0]!.text).toBe('That bass is D. The next stone listens for B.');
    const restart = reducePuzzle(spec, wrong.world, chord('g-open', 'g-open'), ctx(wrong.world, 'g-open'));
    expect(stepsRisen(restart.world, 'steps')).toBe(1);
  });
});
