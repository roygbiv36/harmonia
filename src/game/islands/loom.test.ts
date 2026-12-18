import { VOICING_IDS, getVoicing } from '../../catalog';
import { validateSequence } from '../../domain';
import { describeWorld } from '../describe';
import { currentTarget, signposts } from '../guitar';
import { ISLANDS } from '../islands';
import { reachable, type LayoutSettings } from '../layout';
import { seedWorld } from '../persist';
import { isSolved, keepWeave, keptRoute, nextRoute, weaveRoute } from '../puzzles/engine';
import { ask, createWorld, cross, placeLumen } from '../world';
import type { WorldState } from '../types';
import { LOOM, LOOM_DONE_FLAG, LOOM_STONES, LOOM_WEAVE_ID, WEAVE, songFromRoute, songId, songName } from './loom';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };

function atLanding(): WorldState {
  return placeLumen(createWorld({ introDone: true }), { island: 'loom', stone: null }, S);
}

function walk(w: WorldState, ...stones: string[]): WorldState {
  for (const s of stones) {
    const r = cross(w, s, 'heard', S);
    expect(r.moved, `cross to ${s}`).not.toBeNull();
    w = r.world;
  }
  return w;
}

describe('the Loom (lesson 7): weaving the route walked', () => {
  it('is registered and every stone is a curated catalog shape reachable from the landing', () => {
    expect(ISLANDS.loom).toBe(LOOM);
    for (const id of LOOM_STONES) expect(getVoicing(id)).toBeDefined();
    expect(reachable(atLanding(), S).map((r) => r.stone).sort()).toEqual([...LOOM_STONES].sort());
  });

  it('the route walked by playing becomes the woven song, in order', () => {
    let w = walk(atLanding(), 'em-open', 'c-open');
    expect(weaveRoute(w, LOOM_WEAVE_ID)).toEqual(['em-open', 'c-open']);
    const third = cross(w, 'g-open', 'heard', S);
    expect(third.reactions).toContainEqual(expect.objectContaining({ kind: 'woven', route: ['em-open', 'c-open', 'g-open'] }));
    expect(third.reactions.find((r) => r.kind === 'woven')!.text).toContain('Keep this song at the signpost');
    w = third.world;
    expect(weaveRoute(w, LOOM_WEAVE_ID)).toEqual(['em-open', 'c-open', 'g-open']);
  });

  it('stepping back and walking a different last stone varies the ending', () => {
    let w = walk(atLanding(), 'em-open', 'c-open', 'g-open');
    w = placeLumen(w, { island: 'loom', stone: 'c-open' }, S); // the step back (Lumen returns to C)
    w = walk(w, 'd-open');
    expect(weaveRoute(w, LOOM_WEAVE_ID)).toEqual(['em-open', 'c-open', 'd-open']);
  });

  it('keeps at most four stones; strumming the stone Lumen stands on weaves nothing', () => {
    const w = walk(atLanding(), 'em-open', 'c-open', 'g-open', 'd-open', 'dsus2-open');
    expect(weaveRoute(w, LOOM_WEAVE_ID)).toEqual(['c-open', 'g-open', 'd-open', 'dsus2-open']);
    expect(nextRoute(['em-open'], 'em-open', 'em-open', WEAVE)).toEqual(['em-open']);
    expect(nextRoute(['em-open', 'g-open'], null, 'c-open', WEAVE)).toEqual(['c-open']); // from the landing: a new song
  });

  it('keeping a song of three or more solves the Loom; keeping it again changes nothing', () => {
    let w = walk(atLanding(), 'em-open', 'c-open');
    expect(keepWeave(WEAVE, w).reactions).toEqual([]); // two stones are not a song yet
    w = walk(w, 'g-open');
    const kept = keepWeave(WEAVE, w);
    expect(kept.reactions.map((r) => r.kind)).toEqual(['solved']);
    w = kept.world;
    expect(isSolved(w, LOOM_WEAVE_ID)).toBe(true);
    expect(w.flags[LOOM_DONE_FLAG]).toBe(true);
    expect(keptRoute(w, LOOM_WEAVE_ID)).toEqual(['em-open', 'c-open', 'g-open']);
    const again = keepWeave(WEAVE, w);
    expect(again.reactions).toEqual([]);
    expect(again.world).toEqual(w);
  });

  it('the saved song preserves the voicing ids (not just the symbols) and is the same song for the same route', () => {
    const route = ['em-open', 'dsus2-open', 'cmaj7-open', 'g-open'];
    const a = songFromRoute(route, { now: '2026-12-17T10:00:00Z', tempo: 72, catalogVersion: 3 });
    const b = songFromRoute(route, { now: '2026-12-18T09:00:00Z', tempo: 90, catalogVersion: 3 });
    expect(a.entries.map((e) => e.voicingId)).toEqual(route);
    expect(a.id).toBe(b.id);
    expect(a.entries.map((e) => e.key)).toEqual(b.entries.map((e) => e.key));
    expect(a.tempo).toBe(72);
    expect(a.name).toBe('Em – Dsus2 – Cmaj7 – G');
    expect(validateSequence(a, new Set(VOICING_IDS)).ok).toBe(true);
    // A different ending is a different song.
    expect(songId(['em-open', 'dsus2-open', 'cmaj7-open', 'd-open'])).not.toBe(a.id);
    expect(songName(['g-open', 'dfs-full'])).toBe('G – D/F#');
  });

  it('signposts: A keeps the song and D opens the songbook, always carved the same; then the mist paths', () => {
    const signs = signposts(atLanding());
    expect(signs.map((o) => [o.string, o.kind])).toEqual([
      [1, 'keep'],
      [2, 'songbook'],
      [3, 'mist'],
      [4, 'mist'],
    ]);
  });

  it('hear, help and Where am I', () => {
    let w = walk(atLanding(), 'am7-open', 'c-open', 'g-open');
    expect(currentTarget(w)).toEqual({ kind: 'weave', puzzle: LOOM_WEAVE_ID });
    expect(ask(w, 'request', LOOM_WEAVE_ID).reactions[0]).toMatchObject({ kind: 'sing', voicingId: 'g-open' });
    const h = ask(w, 'hint', LOOM_WEAVE_ID);
    expect(h.reactions[0]).toMatchObject({ kind: 'hint', level: 1 });
    w = h.world;
    const loom = describeWorld(w, reachable(w, S), null).things.find((t) => t.id === LOOM_WEAVE_ID)!;
    expect(loom.state).toBe('woven so far: Am7, C, G. Keep it at the signpost (pluck the A string twice)');
  });

  it('a completed lesson 7 from before the game marks the Loom solved', () => {
    const w = seedWorld({ exercises: [{ exerciseId: 'd7-make-a-phrase', completedAt: '2026-01-01T00:00:00Z' }], onboardingDone: true });
    expect(isSolved(w, LOOM_WEAVE_ID)).toBe(true);
    expect(w.flags[LOOM_DONE_FLAG]).toBe(true);
  });
});
