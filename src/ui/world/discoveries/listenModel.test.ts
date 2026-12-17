import { describe, expect, it } from 'vitest';
import { UNCERTAIN_TEXT } from '../../../app';
import { withStrings } from '../../../app/testing';
import type { ChordEvent, NoteEvent } from '../../../audio/listen';
import { getExercise } from '../../../catalog';
import {
  allHeard,
  discoveryFocus,
  heardAliases,
  heardLine,
  heardOpenString,
  heardShape,
  listeningForText,
  missLine,
  stepTargets,
  stonesForBass,
} from './listenModel';

const ex = (id: string) => getExercise(id)!;

function chord(o: Partial<ChordEvent> & { best?: string; margin?: number } = {}): ChordEvent {
  const { best = 'unknown', margin = 0, ...rest } = o;
  return {
    type: 'chord',
    time: 1,
    kind: 'strum',
    verdict: null,
    perString: [],
    identified: { best, margin, top: [{ id: best, score: 1 }], tuningCents: 0 },
    tuningCents: 0,
    analysisEnd: 1.3,
    computeMs: 5,
    expectedId: null,
    ...rest,
  } as ChordEvent;
}
const note = (midi: number): NoteEvent => ({ type: 'note', time: 1, midi, cents: 0, frequency: 0, confidence: 0.9 });

describe('discovery listening model', () => {
  it('focus: one shape is expected, several are identified among (small sets), open strings need no shape', () => {
    expect(discoveryFocus(ex('d1-first-sound'), 0)).toEqual({ expectation: null, candidates: ['em-open'] });
    expect(discoveryFocus(ex('d1-first-sound'), 2)).toEqual({ expectation: 'em-open', candidates: ['em-open'] });
    expect(discoveryFocus(ex('d2-one-finger'), 0)).toEqual({
      expectation: null,
      candidates: ['dsus2-open', 'd-open', 'dsus4-open'],
    });
    // Either D/F# is listened for in Bass motion; the easier switch puts its shape first.
    expect(discoveryFocus(ex('d6-bass-motion'), 3).candidates).toEqual(['g-open', 'dfs-full', 'em-open', 'dfs-partial']);
    expect(discoveryFocus(ex('d6-bass-motion'), 3, true).candidates).toEqual([
      'g-open',
      'dfs-partial',
      'em-open',
      'dfs-full',
    ]);
    // The loom listens for its palette on every step.
    const loom = discoveryFocus(ex('d7-make-a-phrase'), 1);
    expect(loom.expectation).toBeNull();
    expect(loom.candidates).toContain('cmaj7-open');
    expect(loom.candidates.length).toBeLessThanOrEqual(10);
  });

  it('heardShape counts only a verified match or a clear identification inside the set, never a pluck', () => {
    const set = ['em-open', 'g-open'];
    expect(heardShape(chord({ verdict: 'match', expectedId: 'em-open' }), set)).toBe('em-open');
    expect(heardShape(chord({ verdict: 'close', expectedId: 'em-open' }), set)).toBeNull();
    expect(heardShape(chord({ best: 'g-open', margin: 0.4 }), set)).toBe('g-open');
    expect(heardShape(chord({ best: 'g-open', margin: 0.05 }), set)).toBeNull();
    expect(heardShape(chord({ best: 'c-open', margin: 0.5 }), set)).toBeNull();
    expect(heardShape(chord({ best: 'unknown' }), set)).toBeNull();
    expect(heardShape(chord({ kind: 'pluck', best: 'g-open', margin: 0.5 }), set)).toBeNull();
    expect(heardShape(chord({ kind: 'pluck', verdict: 'match', expectedId: 'em-open' }), set)).toBeNull();
  });

  it('misses are calm: uncertain → strum again, one expected shape → per-string help, else the shapes listened for', () => {
    expect(missLine(chord({ verdict: 'uncertain', expectedId: 'em-open' }), ['em-open'])).toBe(UNCERTAIN_TEXT);
    const wrong = withStrings('em-open', [{ string: 2, status: 'wrong-note', heardMidi: 50 }]);
    expect(missLine(chord({ verdict: 'not-yet', expectedId: 'em-open', perString: wrong }), ['em-open'])).toMatch(
      /^Not quite Em yet\. D string: heard D, Em wants E/,
    );
    expect(missLine(chord(), ['dsus2-open', 'd-open', 'dsus4-open'])).toBe(
      'Didn’t hear Dsus2, D or Dsus4 in that — strum again.',
    );
    for (const line of [missLine(chord(), ['em-open']), missLine(chord({ verdict: 'uncertain' }), [])]) {
      expect(line).not.toMatch(/wrong|error|incorrect|fail/i);
    }
  });

  it('targets: every shape of a hear/compare/imitate/apply step, six open strings, none for choose or the loom', () => {
    expect(stepTargets(ex('d1-first-sound'), 0)).toEqual(['open-0', 'open-1', 'open-2', 'open-3', 'open-4', 'open-5']);
    expect(stepTargets(ex('d2-one-finger'), 0)).toEqual(['dsus2-open', 'd-open', 'dsus4-open']);
    expect(stepTargets(ex('d2-one-finger'), 4)).toEqual([]);
    expect(stepTargets(ex('d6-bass-motion'), 4, true)).toEqual(['g-open', 'dfs-partial', 'em-open']);
    expect(stepTargets(ex('d7-make-a-phrase'), 0)).toEqual([]);
    expect(allHeard([], new Set())).toBe(false);
    expect(allHeard(['a', 'b'], new Set(['a']))).toBe(false);
    expect(allHeard(['a', 'b'], new Set(['b', 'a']))).toBe(true);
    // Either D/F# satisfies a D/F# target.
    expect(heardAliases('dfs-full')).toEqual(['dfs-full', 'dfs-partial']);
    expect(heardAliases('em-open')).toEqual(['em-open']);
  });

  it('notes: open strings by exact pitch, stones by their lowest note', () => {
    expect([40, 45, 50, 55, 59, 64].map((m) => heardOpenString(note(m)))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(heardOpenString(note(41))).toBeNull();
    const stones = ['g-open', 'gb-open', 'dfs-full', 'em-open'];
    expect(stonesForBass(43, stones)).toEqual(['g-open']);
    expect(stonesForBass(47, stones)).toEqual(['gb-open']);
    expect(stonesForBass(42, stones)).toEqual(['dfs-full']);
    expect(stonesForBass(40, stones)).toEqual(['em-open']);
    expect(stonesForBass(60, stones)).toEqual([]);
  });

  it('words: what was heard and what a step listens for', () => {
    expect(heardLine('open-0')).toBe('Heard the low E string.');
    expect(heardLine('am7-open')).toBe('Heard Am7.');
    expect(listeningForText(ex('d1-first-sound'), 0)).toMatch(/open strings/);
    expect(listeningForText(ex('d2-one-finger'), 0)).toBe('Strum Dsus2, then D, then Dsus4.');
    expect(listeningForText(ex('d4-home-departure'), 3)).toBe('Strum the one you choose: Em or G.');
    expect(listeningForText(ex('d6-bass-motion'), 0)).toMatch(/lowest note lights its stone/);
    expect(listeningForText(ex('d7-make-a-phrase'), 1)).toBe('Strum a shape to hang it on the loom.');
  });
});
