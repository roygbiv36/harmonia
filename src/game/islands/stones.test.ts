import { getVoicing } from '../../catalog';
import { bassNote, mod12, soundingNotes } from '../../domain';
import { currentTarget, signposts } from '../guitar';
import { ISLANDS } from '../islands';
import { reachable, type LayoutSettings } from '../layout';
import { seedWorld } from '../persist';
import { hintLevel, isSolved, stepsRisen } from '../puzzles/engine';
import { describeWorld } from '../describe';
import { ask, createWorld, cross, placeLumen, walkMist } from '../world';
import type { WorldState } from '../types';
import {
  LOOM_BRIDGEHEAD,
  STONES,
  STONES_DONE_FLAG,
  STONES_FS,
  STONES_LOW_PATH_ID,
  STONES_PATH,
  STONES_STEPS_ID,
  STONE_ROWS,
  bassMidi,
  stoneHeight,
} from './stones';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };

/** The real lowest sounding note of a voicing, straight from its frets (independent of stones.ts). */
function bassOf(id: string): number {
  return bassNote(soundingNotes(getVoicing(id)!))!.midi;
}

function atLanding(): WorldState {
  return placeLumen(createWorld({ introDone: true }), { island: 'stones', stone: null }, S);
}

function play(w: WorldState, ...stones: string[]): WorldState {
  for (const s of stones) {
    const r = cross(w, s, 'heard', S);
    expect(r.moved, `cross to ${s}`).not.toBeNull();
    w = r.world;
  }
  return w;
}

describe('the Falling Stones (lesson 6): musical facts from the domain', () => {
  it('the main path is G (320003) → G/B (x20003) → Em, so the bass walks G2 → B2 → E2', () => {
    expect(STONES_PATH.map((id) => getVoicing(id)!.frets)).toEqual([
      [3, 2, 0, 0, 0, 3],
      [null, 2, 0, 0, 0, 3],
      [0, 2, 2, 0, 0, 0],
    ]);
    expect(STONES_PATH.map(bassOf)).toEqual([43, 47, 40]);
    // The puzzle listens for exactly those bass pitch classes, in that order.
    const spec = STONES.puzzles.find((p) => p.id === STONES_STEPS_ID)!;
    expect(spec.kind).toBe('bass-steps');
    if (spec.kind === 'bass-steps') expect(spec.order).toEqual(STONES_PATH.map((id) => mod12(bassOf(id))));
  });

  it('the optional low path walks G2 → F#2 → E2 with either D/F# shape', () => {
    expect(STONES_FS.map(bassOf)).toEqual([42, 42]);
    const low = STONES.puzzles.find((p) => p.id === STONES_LOW_PATH_ID)!;
    expect(low.optional).toBe(true);
    if (low.kind === 'bass-steps') expect(low.order).toEqual(['g-open', 'dfs-full', 'em-open'].map((id) => mod12(bassOf(id))));
  });

  it('stone height maps to the real bass pitch: B2 > G2 > F#2 > E2', () => {
    const h = (id: string) => stoneHeight(id);
    expect(h('gb-open')).toBeGreaterThan(h('g-open'));
    expect(h('g-open')).toBeGreaterThan(h('dfs-full'));
    expect(h('dfs-full')).toBeGreaterThan(h('em-open'));
    expect(h('dfs-full')).toBe(h('dfs-partial'));
    // Proportional to the semitone distance (B2 − E2 = 7 semitones; G2 − E2 = 3).
    expect((h('gb-open') - h('em-open')) / (h('g-open') - h('em-open'))).toBeCloseTo((bassOf('gb-open') - 40) / (bassOf('g-open') - 40));
    for (const id of [...STONES_PATH, ...STONES_FS]) expect(bassMidi(id)).toBe(bassOf(id));
  });

  it('each stone stands above its row of mist by its height (screen y is the row minus the height)', () => {
    for (const s of STONES.stones) {
      const row = (STONES_FS as readonly string[]).includes(s.id) ? STONE_ROWS.low : STONE_ROWS.main;
      expect(s.y).toBe(row - stoneHeight(s.id));
    }
    const y = (id: string) => STONES.stones.find((s) => s.id === id)!.y;
    expect(y('gb-open')).toBeLessThan(y('g-open'));
    expect(y('g-open')).toBeLessThan(y('em-open'));
  });

  it('is registered as an authored island; the sky-bridge to the Loom lands on a chord that is not on this island', () => {
    expect(ISLANDS.stones).toBe(STONES);
    expect(STONES.kind).toBe('authored');
    expect(STONES.stones.map((s) => s.id)).not.toContain(LOOM_BRIDGEHEAD);
    expect(ISLANDS.loom.stones.map((s) => s.id)).toContain(LOOM_BRIDGEHEAD);
  });
});

describe('the Falling Stones through the world and the puzzle engine', () => {
  it('stones rise in the order of the bass notes played, then the sky-bridge to the Loom rises from Em', () => {
    let w = atLanding();
    expect(reachable(w, S).map((r) => r.stone)).toEqual(['g-open']);
    const first = cross(w, 'g-open', 'heard', S);
    expect(first.reactions).toContainEqual(expect.objectContaining({ kind: 'step-rise', index: 0, target: STONES_STEPS_ID }));
    w = first.world;
    expect(stepsRisen(w, STONES_STEPS_ID)).toBe(1);
    w = play(w, 'gb-open');
    expect(stepsRisen(w, STONES_STEPS_ID)).toBe(2);
    const last = cross(w, 'em-open', 'heard', S);
    expect(last.reactions.map((r) => r.kind)).toEqual(expect.arrayContaining(['step-rise', 'solved']));
    w = last.world;
    expect(isSolved(w, STONES_STEPS_ID)).toBe(true);
    expect(w.flags[STONES_DONE_FLAG]).toBe(true);
    const sky = reachable(w, S).find((r) => r.kind === 'sky');
    expect(sky).toMatchObject({ stone: LOOM_BRIDGEHEAD, island: 'loom', exitId: 'stones-sky' });
    // Playing the Loom's bridgehead chord carries Lumen across.
    const over = cross(w, LOOM_BRIDGEHEAD, 'heard', S);
    expect(over.moved).toMatchObject({ to: { island: 'loom', stone: LOOM_BRIDGEHEAD }, via: 'sky' });
  });

  it('a bass out of order says what it heard and what the next stone listens for; nothing is lost', () => {
    let w = play(atLanding(), 'g-open');
    const wrong = cross(w, 'em-open', 'heard', S);
    const notYet = wrong.reactions.find((r) => r.kind === 'not-yet' && r.target === STONES_STEPS_ID);
    expect(notYet?.text).toContain('That bass is E');
    expect(notYet?.text).toContain('listens for B');
    w = wrong.world;
    expect(stepsRisen(w, STONES_STEPS_ID)).toBe(1);
    // Starting again from G is always welcome.
    w = play(w, 'g-open', 'gb-open', 'em-open');
    expect(isSolved(w, STONES_STEPS_ID)).toBe(true);
  });

  it('the optional low path (G → D/F# → Em) rises on its own and stays quiet on the main path', () => {
    let w = play(atLanding(), 'g-open');
    const fs = cross(w, 'dfs-partial', 'heard', S);
    expect(fs.reactions.some((r) => r.kind === 'not-yet')).toBe(false); // F# belongs to the low path
    expect(fs.reactions).toContainEqual(expect.objectContaining({ kind: 'step-rise', target: STONES_LOW_PATH_ID, index: 1 }));
    w = play(fs.world, 'em-open');
    expect(isSolved(w, STONES_LOW_PATH_ID)).toBe(true);
    expect(isSolved(w, STONES_STEPS_ID)).toBe(false); // the main path still waits for B
    expect(w.flags['stones.skybridge']).toBeUndefined();
  });

  it('the low path copy is honest that neither D/F# shape has been checked on a real guitar', () => {
    const low = STONES.puzzles.find((p) => p.id === STONES_LOW_PATH_ID)!;
    expect(low.solvedText).toMatch(/Neither D\/F# shape has been checked on a real guitar yet/);
  });

  it('hear and help: the next stone sings its chord; hints escalate with words computed from the shape', () => {
    let w = play(atLanding(), 'g-open');
    expect(currentTarget(w)).toEqual({ kind: 'steps', puzzle: STONES_STEPS_ID, voicingId: 'gb-open', label: 'B' });
    const sung = ask(w, 'request', STONES_STEPS_ID);
    expect(sung.reactions[0]).toMatchObject({ kind: 'sing', voicingId: 'gb-open' });
    const h1 = ask(w, 'hint', STONES_STEPS_ID);
    w = h1.world;
    expect(hintLevel(w, STONES_STEPS_ID)).toBe(1);
    const h2 = ask(w, 'hint', STONES_STEPS_ID);
    w = h2.world;
    const t2 = h2.reactions.find((r) => r.kind === 'hint')!.text;
    expect(t2).toContain('the A string at fret 2, under finger 2'); // G/B's bass B2 = A string (45) + 2
    const h3 = ask(w, 'hint', STONES_STEPS_ID);
    expect(h3.reactions.find((r) => r.kind === 'hint')!.text).toMatch(/finger 4 on the high E string at fret 3.*low E silent/);
  });

  it('describes the stones in words (Where am I): risen and sunk, and what to play next', () => {
    const w = play(atLanding(), 'g-open');
    const m = describeWorld(w, reachable(w, S), null);
    const steps = m.things.find((t) => t.id === STONES_STEPS_ID)!;
    expect(steps.state).toContain('G risen, B sunk, E sunk');
    expect(steps.state).toContain('Next: B, the lowest note of G/B');
    expect(m.things.some((t) => t.kind === 'mist' && t.id === 'stones-mist-loom')).toBe(true);
  });

  it('the mist path walks around: it always leads on to the Loom', () => {
    const r = walkMist(atLanding(), 'stones-mist-loom', S);
    expect(r.moved?.to).toEqual({ island: 'loom', stone: null });
    expect(signposts(atLanding()).map((o) => o.id)).toEqual(['stones-mist-loom', 'stones-mist-moss']);
  });

  it('a completed lesson 6 from before the game raises the stones and the sky-bridge (the low path stays to find)', () => {
    const w = seedWorld({ exercises: [{ exerciseId: 'd6-bass-motion', completedAt: '2026-01-01T00:00:00Z' }], onboardingDone: true });
    expect(isSolved(w, STONES_STEPS_ID)).toBe(true);
    expect(isSolved(w, STONES_LOW_PATH_ID)).toBe(false);
    expect(w.flags['stones.skybridge']).toBe(true);
    expect(w.flags[STONES_DONE_FLAG]).toBe(true);
  });
});
