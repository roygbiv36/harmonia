import { getVoicing } from '../../catalog';
import { analyzeTransition, soundingNotes } from '../../domain';
import { describeWorld } from '../describe';
import { currentTarget } from '../guitar';
import { ISLANDS } from '../islands';
import { reachable, type LayoutSettings } from '../layout';
import { seedWorld } from '../persist';
import { evaluate } from '../puzzles/conditions';
import { isFriend, isLit, isSolved, reducePuzzle } from '../puzzles/engine';
import type { LockSpec } from '../puzzles/types';
import { ask, createWorld, cross, playHere, travelTo } from '../world';
import type { WorldState } from '../types';
import { GARDEN, GARDEN_CREATURE, GARDEN_ECHO_ID, GARDEN_FLOWERS_ID, GARDEN_GATE_ID, GARDEN_SKY_FLAG } from './garden';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };
const v = (id: string) => getVoicing(id)!;

function inGarden(): WorldState {
  return travelTo(createWorld({ introDone: true }), 'garden', S).world;
}

describe('the Color Garden: musical truth from the domain', () => {
  it('Am7 (x02010) is Am with exactly one finger lifted: the ring finger leaves the G string', () => {
    expect(v('am7-open').frets).toEqual([null, 0, 2, 0, 1, 0]);
    const t = analyzeTransition(v('am-open'), v('am7-open'));
    expect(t.movementCount).toBe(1);
    expect(t.lifted).toEqual([{ finger: 3, string: 3, fret: 2 }]);
    expect(t.moved).toEqual([]);
    expect(t.added).toEqual([]);
    expect(t.changedStrings).toEqual([3]);
  });

  it('Am → A changes one note (the B string, fret 1 → 2) but moves all three fingers', () => {
    const t = analyzeTransition(v('am-open'), v('a-open'));
    expect(t.changedStrings).toEqual([4]);
    expect(t.movementCount).toBe(3);
    expect(t.retained).toEqual([]);
  });

  it('Am → Asus2 is not a one-finger move with the curated shapes (never offered as one)', () => {
    expect(analyzeTransition(v('am-open'), v('asus2-open')).movementCount).toBeGreaterThan(1);
    const gate = GARDEN.puzzles.find((p) => p.id === GARDEN_GATE_ID) as LockSpec;
    const ctx = { world: createWorld(), stone: 'am-open' };
    expect(evaluate(gate.condition, { type: 'chord', voicingId: 'asus2-open', fromId: 'am-open', source: 'heard' }, ctx)).toBe(false);
    // C moves one finger from Am, but moves it rather than lifting it: the gate's property is about lifting.
    expect(analyzeTransition(v('am-open'), v('c-open')).movementCount).toBe(1);
    expect(evaluate(gate.condition, { type: 'chord', voicingId: 'c-open', fromId: 'am-open', source: 'heard' }, ctx)).toBe(false);
    expect(evaluate(gate.condition, { type: 'chord', voicingId: 'am7-open', fromId: 'am-open', source: 'heard' }, ctx)).toBe(true);
  });

  it('no copy in the garden claims Am → Asus2 or Am → A is a one-finger change', () => {
    const text = JSON.stringify(GARDEN.puzzles);
    expect(text).not.toMatch(/Asus2/);
    expect(text).toMatch(/all three fingers move/);
  });

  it('the three stones are the lesson chords, joined by the real neighbor graph', () => {
    expect(GARDEN.stones.map((s) => s.id)).toEqual(['am-open', 'am7-open', 'a-open']);
    const w = inGarden();
    expect(w.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    expect(reachable(w, S).map((r) => r.stone).sort()).toEqual(['a-open', 'am7-open']);
    // the sounding notes are as HARMONY.md fixes them: Am7 adds G (the open G string) to A C E
    expect(new Set(soundingNotes(v('am7-open')).map((n) => n.pc))).toEqual(new Set([9, 0, 4, 7]));
  });
});

describe('the Color Garden: puzzles run through the engine', () => {
  it('arriving by the sky-bridge from Lantern Bridge lands on Am and opens its flower; the gate stays quiet', () => {
    let w = createWorld({ introDone: true });
    w = travelTo(w, 'lantern', S).world;
    w = { ...w, flags: { ...w.flags, 'lantern.ending': 'dsus4-open', 'lantern-set.solved': true } };
    w = cross(w, 'dsus4-open', 'touch', S).world;
    const r = cross(w, 'am-open', 'heard', S);
    expect(r.moved?.via).toBe('sky');
    expect(r.world.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    expect(isLit(r.world, 'flower-am')).toBe(true);
    expect(r.reactions.some((x) => x.target === GARDEN_GATE_ID)).toBe(false);
    // the Bloomwing is what the world waits for first (it sings as Lumen arrives)
    expect(currentTarget(r.world)).toMatchObject({ kind: 'echo', creature: GARDEN_CREATURE, voicingId: 'a-open' });
  });

  it('Am → A: the gate stays still and says why; the A flower opens', () => {
    const r = cross(inGarden(), 'a-open', 'heard', S);
    expect(isLit(r.world, 'flower-a')).toBe(true);
    expect(isSolved(r.world, GARDEN_GATE_ID)).toBe(false);
    expect(r.reactions.find((x) => x.target === GARDEN_GATE_ID)).toMatchObject({ kind: 'not-yet', text: expect.stringMatching(/lifts just one finger from Am/) });
  });

  it('Am → Am7 (one finger lifted) opens the gate, raises the sky-bridge from Am7 and completes the discovery', () => {
    const r = cross(inGarden(), 'am7-open', 'heard', S);
    expect(r.reactions.find((x) => x.kind === 'lock-open')?.text).toBe('Am7 lifts just one finger from Am: the garden gate swings open.');
    expect(isSolved(r.world, GARDEN_GATE_ID)).toBe(true);
    expect(r.world.flags[GARDEN_SKY_FLAG]).toBe(true);
    expect(GARDEN.puzzles.find((p) => p.id === GARDEN_GATE_ID)?.completesLesson).toBe(true);
    const sky = reachable(r.world, S).find((x) => x.kind === 'sky');
    expect(sky).toMatchObject({ island: 'hearths', stone: 'em-open', exitId: 'garden-sky' });
  });

  it('re-strumming Am at its stone is not an attempt at the gate', () => {
    const r = playHere(inGarden(), 'am-open', 'heard');
    expect(r.reactions.filter((x) => x.target === GARDEN_GATE_ID)).toEqual([]);
  });

  it('the Bloomwing sings A; answering with A (heard or touched) befriends it; a wrong answer waits', () => {
    let w = inGarden();
    const sung = ask(w, 'request', GARDEN_CREATURE);
    expect(sung.reactions[0]).toMatchObject({ kind: 'sing', voicingId: 'a-open' });
    w = sung.world;
    const wrong = cross(w, 'am7-open', 'heard', S);
    expect(wrong.reactions.find((x) => x.target === GARDEN_CREATURE)?.kind).toBe('not-yet');
    w = cross(wrong.world, 'a-open', 'touch', S).world;
    expect(isFriend(w, GARDEN_CREATURE)).toBe(true);
    expect(isSolved(w, GARDEN_ECHO_ID)).toBe(true);
  });

  it('hints escalate: sing again, the string change and the three moving fingers, then the shape', () => {
    let w = inGarden();
    const texts: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = ask(w, 'hint', GARDEN_CREATURE);
      texts.push(r.reactions.find((x) => x.kind === 'hint')!.text);
      w = r.world;
    }
    expect(texts[1]).toMatch(/B string.*fret 1 to fret 2.*all three fingers move/);
    expect(texts[2]).toMatch(/fret 2, on the D, G and B strings/);
  });

  it('every flower opens for its own chord, and only for it', () => {
    let w = inGarden();
    w = playHere(w, 'am-open', 'touch').world;
    w = cross(w, 'am7-open', 'touch', S).world;
    expect(isLit(w, 'flower-a')).toBe(false);
    const last = cross(w, 'a-open', 'heard', S);
    expect(['flower-am', 'flower-am7', 'flower-a'].every((f) => isLit(last.world, f))).toBe(true);
    expect(last.reactions.find((x) => x.target === 'flower-a')?.text).toBe('The A flower opens.');
    expect(isSolved(last.world, GARDEN_FLOWERS_ID)).toBe(true);
  });

  it('the mist signpost walks around the garden without solving anything', () => {
    const exits = ISLANDS.garden.exits.filter((e) => e.kind === 'mist').map((e) => e.to);
    expect(exits).toContain('hearths');
    for (const p of GARDEN.puzzles) expect(p.bypass.exit).toBe('garden-mist-hearths');
  });

  it('a gate lock evaluated directly: from Am only (earshot), quiet for the arrival chord', () => {
    const gate = GARDEN.puzzles.find((p) => p.id === GARDEN_GATE_ID)!;
    const w = createWorld();
    const fromA = reducePuzzle(gate, w, { type: 'chord', voicingId: 'am7-open', fromId: 'a-open', source: 'heard' }, { world: w, stone: 'a-open' });
    expect(fromA.reactions).toEqual([]);
    const arrival = reducePuzzle(gate, w, { type: 'chord', voicingId: 'am-open', fromId: 'dsus4-open', source: 'heard' }, { world: w, stone: 'am-open' });
    expect(arrival.reactions).toEqual([]);
  });
});

describe('the Color Garden: Where am I, and progress carried over', () => {
  it('names every mechanism with its state', () => {
    const w = inGarden();
    const m = describeWorld(w, reachable(w, S), null);
    const names = m.things.map((t) => `${t.name}: ${t.state}`);
    expect(names).toContain('Am flower: closed (play Am)');
    expect(names.some((n) => n.startsWith('The garden gate: closed; it opens for a chord that lifts just one finger from Am'))).toBe(true);
    expect(names.some((n) => n.startsWith('The Bloomwing: perched on the A stone'))).toBe(true);
  });

  it('a completed "A new color" discovery opens the gate and raises the sky-bridge, but invents no friend or flowers', () => {
    const w = seedWorld({ exercises: [{ exerciseId: 'd3-new-color', completedAt: '2026-01-01T00:00:00.000Z' }], onboardingDone: true });
    expect(isSolved(w, GARDEN_GATE_ID)).toBe(true);
    expect(w.flags[GARDEN_SKY_FLAG]).toBe(true);
    expect(w.flags['done.garden']).toBe(true);
    expect(isFriend(w, GARDEN_CREATURE)).toBe(false);
    expect(isLit(w, 'flower-am')).toBe(false);
  });
});
