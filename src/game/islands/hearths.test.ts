import { getVoicing } from '../../catalog';
import { analyzeTransition, soundingNotes } from '../../domain';
import { describeWorld } from '../describe';
import { currentTarget } from '../guitar';
import { reachable, type LayoutSettings } from '../layout';
import { sanitizeWorld, seedWorld } from '../persist';
import { isLit, isSolved } from '../puzzles/engine';
import { cross, createWorld, playHere, travelTo } from '../world';
import type { WorldState } from '../types';
import { HEARTHS, HEARTHS_HOME_FLAG, HEARTHS_ID, HEARTH_EM, HEARTH_G } from './hearths';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };
const v = (id: string) => getVoicing(id)!;

function atHearths(): WorldState {
  return travelTo(createWorld({ introDone: true }), 'hearths', S).world;
}

describe('Twin Hearths: musical truth', () => {
  it('Em and G share two of their three notes (E G B vs G B D); the middle finger stays', () => {
    const em = new Set(soundingNotes(v('em-open')).map((n) => n.pc));
    const g = new Set(soundingNotes(v('g-open')).map((n) => n.pc));
    expect([...em].filter((pc) => g.has(pc)).sort((a, b) => a - b)).toEqual([7, 11]);
    const t = analyzeTransition(v('em-open'), v('g-open'));
    expect(t.retained).toEqual([{ finger: 2, string: 1, fret: 2 }]);
    expect(t.movementCount).toBe(2);
  });

  it('the two islets are joined by a bridge both ways', () => {
    const w = atHearths();
    expect(w.lumen).toEqual({ island: 'hearths', stone: 'em-open' });
    expect(reachable(w, S).map((r) => r.stone)).toEqual(['g-open']);
  });
});

describe('Twin Hearths: lighting, choosing home, no judgement', () => {
  it('playing a chord lights its hearth; once both burn the world asks, without choosing for you', () => {
    let w = playHere(atHearths(), 'em-open', 'heard').world;
    expect(isLit(w, HEARTH_EM)).toBe(true);
    expect(currentTarget(w)).toMatchObject({ kind: 'lantern', lantern: HEARTH_G, voicingId: 'g-open' });
    const r = cross(w, 'g-open', 'heard', S);
    w = r.world;
    expect(isLit(w, HEARTH_G)).toBe(true);
    expect(r.reactions.find((x) => x.target === HEARTH_G)?.text).toBe('The G hearth catches and burns.');
    expect(r.reactions.find((x) => x.kind === 'not-yet')?.text).toMatch(/^Both hearths burn\. Which one feels like home/);
    // lighting the second hearth is not a choice
    expect(w.home).toBeNull();
    expect(w.flags[HEARTHS_HOME_FLAG]).toBeUndefined();
    expect(currentTarget(w)).toMatchObject({ kind: 'choice', puzzle: HEARTHS_ID });
  });

  it('home is chosen by playing that chord again at its hearth: strumming G there pitches the camp by G', () => {
    let w = playHere(atHearths(), 'em-open', 'heard').world;
    w = cross(w, 'g-open', 'heard', S).world;
    const r = playHere(w, 'g-open', 'heard');
    expect(r.world.home).toBe('g-open');
    expect(r.world.flags[HEARTHS_HOME_FLAG]).toBe('g-open');
    expect(r.reactions.find((x) => x.kind === 'choice')?.text).toBe('Lumen pitches camp by the G hearth. G is home, for now.');
    expect(isSolved(r.world, HEARTHS_ID)).toBe(true);
    // the way onward leaves from home
    expect(reachable(r.world, S).find((x) => x.kind === 'sky')).toMatchObject({ island: 'observatory', stone: 'cmaj7-open', exitId: 'hearths-sky-g' });
  });

  it('…or by returning to the other hearth: home can move, and either is fine', () => {
    let w = playHere(atHearths(), 'em-open', 'touch').world;
    w = cross(w, 'g-open', 'touch', S).world;
    w = playHere(w, 'g-open', 'touch').world;
    const back = cross(w, 'em-open', 'heard', S);
    expect(back.world.home).toBe('em-open');
    expect(back.reactions.find((x) => x.kind === 'choice')?.text).toMatch(/Em is home/);
    expect(back.reactions.some((x) => /wrong|correct|better/i.test(x.text))).toBe(false);
    expect(reachable(back.world, S).find((x) => x.kind === 'sky')?.exitId).toBe('hearths-sky-em');
  });

  it('the home persists through a reload (sanitizeWorld keeps it)', () => {
    let w = playHere(atHearths(), 'em-open', 'touch').world;
    w = cross(w, 'g-open', 'touch', S).world;
    w = cross(w, 'em-open', 'touch', S).world;
    const back = sanitizeWorld(JSON.parse(JSON.stringify(w)));
    expect(back?.home).toBe('em-open');
    expect(back?.flags[HEARTHS_HOME_FLAG]).toBe('em-open');
  });

  it('no copy judges a choice or forces a resolution', () => {
    const text = JSON.stringify(HEARTHS.puzzles);
    expect(text).toMatch(/Either is fine/);
    expect(text).not.toMatch(/correct|wrong|should|must/i);
  });

  it('Where am I names the hearths and home', () => {
    let w = playHere(atHearths(), 'em-open', 'touch').world;
    let names = describeWorld(w, reachable(w, S), null).things.map((t) => `${t.name}: ${t.state}`);
    expect(names).toContain('Em hearth: burning');
    expect(names).toContain('G hearth: cold (play G)');
    w = cross(w, 'g-open', 'touch', S).world;
    w = playHere(w, 'g-open', 'touch').world;
    names = describeWorld(w, reachable(w, S), null).things.map((t) => `${t.name}: ${t.state}`);
    expect(names.some((n) => n.startsWith('Home: G: the camp stands by its hearth'))).toBe(true);
  });

  it('a completed "Home and departure" discovery marks it done but invents no home', () => {
    const w = seedWorld({ exercises: [{ exerciseId: 'd4-home-departure', completedAt: '2026-01-01T00:00:00.000Z' }], onboardingDone: true });
    expect(w.flags['done.hearths']).toBe(true);
    expect(w.home).toBeNull();
    expect(reachable({ ...w, lumen: { island: 'hearths', stone: 'em-open' } }, S).some((x) => x.kind === 'sky')).toBe(false);
  });
});
