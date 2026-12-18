import { getVoicing } from '../../catalog';
import { analyzeTransition, soundingNotes } from '../../domain';
import { describeWorld } from '../describe';
import { currentTarget } from '../guitar';
import { reachable, type LayoutSettings } from '../layout';
import { seedWorld } from '../persist';
import { isLit, isSolved } from '../puzzles/engine';
import { ask, cross, createWorld, playHere, playNote, travelTo } from '../world';
import type { WorldState } from '../types';
import { B3, B_STRING, C4, OBSERVATORY, OBS_ALIGNED_FLAG, OBS_DOME_ID, OBS_OPEN_FLAG, OBS_TELESCOPE_ID, RING_C, RING_CMAJ7, STAR_B, STAR_C } from './observatory';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };
const v = (id: string) => getVoicing(id)!;
const onB = (id: string) => soundingNotes(v(id)).find((n) => n.string === B_STRING)!.midi;

function atObservatory(): WorldState {
  return travelTo(createWorld({ introDone: true }), 'observatory', S).world;
}

function aligned(): WorldState {
  let w = playHere(atObservatory(), 'cmaj7-open', 'heard').world;
  w = cross(w, 'c-open', 'heard', S).world;
  return w;
}

describe('the Quiet Observatory: musical truth', () => {
  it('Cmaj7 → C changes only the B string, from B3 (open) to C4 (fret 1): one finger added', () => {
    const t = analyzeTransition(v('cmaj7-open'), v('c-open'));
    expect(t.changedStrings).toEqual([B_STRING]);
    expect(t.movementCount).toBe(1);
    expect(t.added).toEqual([{ finger: 1, string: B_STRING, fret: 1 }]);
    expect(onB('cmaj7-open')).toBe(59);
    expect(onB('c-open')).toBe(60);
    expect(B3).toBe(onB('cmaj7-open'));
    expect(C4).toBe(onB('c-open'));
  });
});

describe('the Quiet Observatory: telescope and dome through the engine', () => {
  it('arriving: Cmaj7 lights its ring; C is what the telescope waits for (it sings C on arrival)', () => {
    const w = playHere(atObservatory(), 'cmaj7-open', 'heard').world;
    expect(isLit(w, RING_CMAJ7)).toBe(true);
    expect(currentTarget(w)).toMatchObject({ kind: 'lantern', lantern: RING_C, voicingId: 'c-open' });
    expect(OBSERVATORY.singsOnArrival).toBe(true);
  });

  it('C before Cmaj7 does not swing the telescope: the order is Cmaj7, then C', () => {
    let w = atObservatory();
    w = cross(w, 'c-open', 'heard', S).world; // played C first (the crossing chord was C, from Cmaj7's stone without sounding it)
    expect(isLit(w, RING_C)).toBe(false);
    expect(isSolved(w, OBS_TELESCOPE_ID)).toBe(false);
  });

  it('Cmaj7 then C swings the telescope; the stars then listen to the B string', () => {
    const w = aligned();
    expect(isSolved(w, OBS_TELESCOPE_ID)).toBe(true);
    expect(w.flags[OBS_ALIGNED_FLAG]).toBe(true);
    expect(currentTarget(w)).toMatchObject({ kind: 'note', lantern: STAR_B, pluck: { string: B_STRING, voicingId: null } });
  });

  it('B3 then C4 on the B string opens the dome and raises the sky-bridge from C', () => {
    let w = aligned();
    // C4 first does nothing: B comes first
    expect(playNote(w, C4, null, 'heard').reactions).toEqual([]);
    const b = playNote(w, B3, null, 'heard');
    expect(b.reactions.map((r) => [r.kind, r.target])).toEqual([['lantern-lit', STAR_B]]);
    w = b.world;
    expect(currentTarget(w)).toMatchObject({ kind: 'note', lantern: STAR_C, pluck: { string: B_STRING, voicingId: 'c-open' } });
    const c = playNote(w, C4, null, 'heard');
    expect(c.reactions.map((r) => r.kind)).toEqual(['lantern-lit', 'solved']);
    w = c.world;
    expect(isSolved(w, OBS_DOME_ID)).toBe(true);
    expect(w.flags[OBS_OPEN_FLAG]).toBe(true);
    expect(OBSERVATORY.puzzles.find((p) => p.id === OBS_DOME_ID)?.completesLesson).toBe(true);
    const sky = OBSERVATORY.exits.find((e) => e.kind === 'sky')!;
    expect(sky).toMatchObject({ from: 'c-open', to: 'stones' });
  });

  it('the open B string plucked before the telescope swings lights nothing (it is still a signpost gesture)', () => {
    const w = playHere(atObservatory(), 'cmaj7-open', 'heard').world;
    expect(playNote(w, B3, null, 'heard').reactions).toEqual([]);
  });

  it('asking a star makes it ring its note: the open B string, then the B string of C', () => {
    let w = aligned();
    expect(ask(w, 'request', STAR_B).reactions[0]).toMatchObject({ kind: 'sing', pluck: { string: B_STRING, voicingId: null } });
    w = playNote(w, B3, B_STRING, 'touch').world;
    expect(ask(w, 'request', STAR_C).reactions[0]).toMatchObject({ kind: 'sing', pluck: { string: B_STRING, voicingId: 'c-open' } });
  });

  it('Where am I: rings, stars and how to light them', () => {
    const w = aligned();
    const names = describeWorld(w, reachable(w, S), null).things.map((t) => `${t.name}: ${t.state}`);
    expect(names).toContain("Telescope's Cmaj7 ring: glowing");
    expect(names.some((n) => n.startsWith('B star: dark (Pluck the open B string'))).toBe(true);
  });

  it('a completed "Open question" discovery opens the dome and raises the sky-bridge', () => {
    const w = seedWorld({ exercises: [{ exerciseId: 'd5-open-question', completedAt: '2026-01-01T00:00:00.000Z' }], onboardingDone: true });
    expect(w.flags[OBS_ALIGNED_FLAG]).toBe(true);
    expect(w.flags[OBS_OPEN_FLAG]).toBe(true);
    expect(isSolved(w, OBS_DOME_ID)).toBe(true);
    expect(isLit(w, STAR_C)).toBe(false);
  });
});
