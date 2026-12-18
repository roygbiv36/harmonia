import { bridgeKey, skyBridgeKey } from './bridges';
import { describeWorld } from './describe';
import { ARCH_BRIDGE_FLAG, HUMMER_CREATURE, ISLANDS, LANTERN_ENDING_FLAG } from './islands';
import { reachable, type LayoutSettings } from './layout';
import { doneFlag, sanitizeWorld, seedWorld } from './persist';
import { isFriend, isLit, isSolved } from './puzzles/engine';
import { ask, createWorld, cross, ensureWorld, exitsHere, followChord, playHere, playNote, replayIntro, skipIntro, travelTo, walkMist } from './world';
import type { WorldState } from './types';

const S: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };

function play(w: WorldState, ...stones: string[]): WorldState {
  for (const s of stones) w = cross(w, s, 'touch', S).world;
  return w;
}

describe('the world: islands 1–2 and the hub', () => {
  it('first run: Lumen at the Listening Arch threshold; returning learners on Moss Hollow', () => {
    expect(createWorld().lumen).toEqual({ island: 'arch', stone: null });
    expect(createWorld({ introDone: true }).lumen).toEqual({ island: 'moss', stone: 'em-open' });
  });

  it('the first 60 seconds: runes by plucks, Em forms the first bridge, answering the Hummer befriends it', () => {
    let w = createWorld();
    for (const midi of [40, 45, 50, 55, 59]) w = playNote(w, midi, null, 'heard').world;
    const last = playNote(w, 64, 5, 'touch');
    expect(last.reactions.map((r) => r.kind)).toEqual(['rune-lit', 'solved']);
    w = last.world;
    expect(w.flags['arch.awake']).toBe(true);

    const first = cross(w, 'em-open', 'heard', S);
    expect(first.moved).toMatchObject({ from: { island: 'arch', stone: null }, to: { island: 'arch', stone: 'em-open' }, via: 'bridge' });
    expect(first.world.built).toContain(bridgeKey('arch', null, 'em-open'));
    expect(first.world.flags[ARCH_BRIDGE_FLAG]).toBe(true);
    w = first.world;

    const sung = ask(w, 'request', HUMMER_CREATURE);
    expect(sung.reactions[0]).toMatchObject({ kind: 'sing', voicingId: 'em7-open' });
    w = sung.world;

    const answer = cross(w, 'em7-open', 'heard', S);
    expect(answer.reactions.map((r) => r.kind)).toEqual(['bridge-built', 'befriended', 'solved']);
    expect(isFriend(answer.world, HUMMER_CREATURE)).toBe(true);
    expect(answer.world.lumen).toEqual({ island: 'arch', stone: 'em7-open' });
    // the sky-bridge to Lantern Bridge is raised
    expect(reachable(answer.world, S).find((r) => r.kind === 'sky')?.stone).toBe('d-open');
  });

  it('unreachable stones change nothing', () => {
    const w = createWorld();
    const r = cross(w, 'em7-open', 'heard', S);
    expect(r.world).toBe(w);
    expect(r.moved).toBeNull();
  });

  it('crossing the sky-bridge lands on D, which lights the D lantern on arrival (D was played)', () => {
    let w = play(createWorld(), 'em-open', 'em7-open');
    const sky = cross(w, 'd-open', 'touch', S);
    expect(sky.moved?.via).toBe('sky');
    expect(sky.world.built).toContain(skyBridgeKey('arch-sky'));
    w = sky.world;
    expect(w.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    expect(isLit(w, 'lantern-d')).toBe(true);
  });

  it('Lantern Bridge: light the three lanterns, choose the ending, the sky-bridge onward rises from it', () => {
    let w: WorldState = { ...createWorld(), lumen: { island: 'lantern', stone: 'd-open' } };
    w = playHere(w, 'd-open', 'touch').world;
    w = play(w, 'dsus2-open');
    const lit = cross(w, 'dsus4-open', 'heard', S); // Dsus2 → Dsus4: the last lantern
    expect(lit.reactions.map((r) => r.kind)).toContain('lantern-lit');
    w = lit.world;
    expect(isSolved(w, 'lantern-set')).toBe(false);
    const choose = playHere(w, 'dsus4-open', 'heard');
    expect(choose.world.flags[LANTERN_ENDING_FLAG]).toBe('dsus4-open');
    expect(isSolved(choose.world, 'lantern-set')).toBe(true);
    const sky = exitsHere(choose.world).find((e) => e.exit.kind === 'sky');
    expect(sky).toMatchObject({ open: true, exit: { id: 'lantern-sky-dsus4', to: 'garden' } });
  });

  it('every puzzle can be walked around: mist paths are always open', () => {
    const w = createWorld();
    const mist = exitsHere(w).filter((e) => e.exit.kind === 'mist');
    expect(mist.every((e) => e.open)).toBe(true);
    const around = walkMist(w, 'arch-mist-lantern', S);
    expect(around.world.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    expect(around.moved?.via).toBe('mist');
    // walking around never solves or lights anything
    expect(around.world.lanterns).toEqual([]);
    const hub = walkMist(around.world, 'lantern-mist-moss', S);
    expect(hub.world.lumen).toEqual({ island: 'moss', stone: 'em-open' });
    // G2: the Color Garden is a walkable place; the mist lands on its Am stone and solves nothing there
    const garden = walkMist(hub.world, 'moss-mist-garden', S);
    expect(garden.world.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    expect(garden.world.lanterns).toEqual([]);
  });

  it('arriving back at the arch after its first bridge lands on Em', () => {
    let w = play(createWorld(), 'em-open');
    w = walkMist(w, 'arch-mist-moss', S).world;
    expect(walkMist(w, 'moss-mist-arch', S).world.lumen).toEqual({ island: 'arch', stone: 'em-open' });
    expect(walkMist(createWorld({ introDone: true }), 'moss-mist-arch', S).world.lumen).toEqual({ island: 'arch', stone: null });
  });

  it('the map travels to walkable islands', () => {
    const w = createWorld({ introDone: true });
    expect(travelTo(w, 'lantern', S).world.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    // A legacy island opens its discovery scene instead (no move); an authored one (registry.ts) is walked to.
    if (ISLANDS.loom.kind === 'legacy') expect(travelTo(w, 'loom', S).moved).toBeNull();
    else expect(travelTo(w, 'loom', S).world.lumen.island).toBe('loom');
  });

  it('the hub: crossing discovers new stones around the stone Lumen stands on', () => {
    let w = createWorld({ introDone: true });
    expect(reachable(w, S)).toEqual([]); // nothing placed yet: ensureWorld discovers around the stone
    w = ensureWorld(w, S);
    expect(cross(w, 'em-open', 'touch', S).moved).toBeNull(); // Em is the current stone: not reachable from itself
    const before = Object.keys(w.discovered).length;
    expect(before).toBe(6);
    const r = cross(w, 'em7-open', 'touch', S);
    expect(r.moved?.to).toEqual({ island: 'moss', stone: 'em7-open' });
    expect(Object.keys(r.world.discovered).length).toBeGreaterThanOrEqual(before);
    expect(r.world.hubStone).toBe('em7-open');
  });

  it('followChord: Lumen follows an outside chord change (same island if the stone is there, else the hub)', () => {
    const onArch = play(createWorld(), 'em-open');
    expect(followChord(onArch, 'em7-open', S).world.lumen).toEqual({ island: 'arch', stone: 'em7-open' });
    const elsewhere = followChord(onArch, 'c-open', S).world;
    expect(elsewhere.lumen).toEqual({ island: 'moss', stone: 'c-open' });
    expect(elsewhere.discovered['c-open']).toBeDefined();
  });

  it('Skip intro walks to Moss Hollow; Replay resets only the arch', () => {
    const skipped = skipIntro(createWorld(), S);
    expect(skipped.world.introDone).toBe(true);
    expect(skipped.world.lumen).toEqual({ island: 'moss', stone: 'em-open' });
    const solvedArch = play(createWorld(), 'em-open', 'em7-open', 'd-open');
    const replay = replayIntro({ ...solvedArch, flags: { ...solvedArch.flags, [doneFlag('loom')]: true } });
    expect(replay.lumen).toEqual({ island: 'arch', stone: null });
    expect(replay.companions).toEqual([]);
    expect(replay.flags[ARCH_BRIDGE_FLAG]).toBeUndefined();
    expect(replay.flags[doneFlag('loom')]).toBe(true);
    expect(isLit(replay, 'lantern-d')).toBe(true);
  });
});

describe('persistence and migration', () => {
  it('a saved world round-trips exactly through sanitize (JSON, as IndexedDB stores it)', () => {
    let w = play(createWorld(), 'em-open', 'em7-open', 'd-open', 'dsus2-open');
    w = { ...w, flags: { ...w.flags, [LANTERN_ENDING_FLAG]: 'dsus2-open' }, home: 'g-open' };
    expect(sanitizeWorld(JSON.parse(JSON.stringify(w)))).toEqual(w);
  });

  it('rejects untrusted records and repairs bad fields', () => {
    expect(sanitizeWorld(null)).toBeNull();
    expect(sanitizeWorld({ version: 2 })).toBeNull();
    const fixed = sanitizeWorld({
      version: 1,
      lumen: { island: 'atlantis', stone: 'x' },
      flags: { ok: true, bad: { nested: 1 }, n: Number.NaN },
      discovered: { 'em-open': { x: 1, y: 2 }, nope: { x: 0, y: 0 } },
      companions: ['hummer-em7', 'hummer-em7', 3],
      home: 'not-a-chord',
    });
    expect(fixed).not.toBeNull();
    expect(fixed!.lumen).toEqual({ island: 'arch', stone: null });
    expect(fixed!.flags).toEqual({ ok: true });
    expect(fixed!.discovered).toEqual({ 'em-open': { x: 1, y: 2 } });
    expect(fixed!.companions).toEqual(['hummer-em7']);
    expect(fixed!.home).toBeNull();
  });

  it('lesson completions map to island flags; returning learners start on the hub', () => {
    const w = seedWorld({
      onboardingDone: true,
      exercises: [
        { exerciseId: 'd1-first-sound', completedAt: '2026-01-01T00:00:00.000Z' },
        { exerciseId: 'd2-one-finger', completedAt: '2026-01-02T00:00:00.000Z' },
        { exerciseId: 'd5-open-question', completedAt: '2026-01-03T00:00:00.000Z' },
        { exerciseId: 'd3-new-color', completedAt: null },
      ],
    });
    expect(w.introDone).toBe(true);
    expect(w.lumen).toEqual({ island: 'moss', stone: 'em-open' });
    expect(w.flags[doneFlag('arch')]).toBe(true);
    expect(w.flags[doneFlag('lantern')]).toBe(true);
    expect(w.flags[doneFlag('observatory')]).toBe(true);
    expect(w.flags[doneFlag('garden')]).toBeUndefined();
    expect(w.lanterns).toEqual(expect.arrayContaining(['rune-0', 'rune-5', 'lantern-d']));
    expect(w.flags[ARCH_BRIDGE_FLAG]).toBe(true);
    expect(isSolved(w, 'lantern-set')).toBe(true);
    expect(w.flags[LANTERN_ENDING_FLAG]).toBeUndefined(); // the old scene never recorded the ending: none is invented
    const fresh = seedWorld({ onboardingDone: false, exercises: [] });
    expect(fresh).toEqual(createWorld());
  });
});

describe('Where am I', () => {
  it('describes the place, the reachable stones with their transitions, nearby things and actions', () => {
    const w = play(createWorld(), 'em-open');
    const m = describeWorld(w, reachable(w, S), 'em7-open');
    expect(m.place).toBe('The Listening Arch, the Em stone');
    expect(m.stones).toEqual([
      { id: 'em7-open', name: 'Em7', kind: 'bridge', description: '1 finger moves (ring finger lifts from the D string), keeps E, G, B', built: false },
    ]);
    expect(m.things.find((t) => t.kind === 'creature')?.state).toContain('sings when asked');
    expect(m.things.filter((t) => t.kind === 'rune')).toHaveLength(6);
    expect(m.things.some((t) => t.kind === 'mist' && t.state.startsWith('always open'))).toBe(true);
    expect(m.actions[0]).toContain('Em7');
    const threshold = describeWorld(createWorld(), reachable(createWorld(), S), null);
    expect(threshold.place).toBe('The Listening Arch, the threshold under the arch');
    expect(threshold.chord).toBe('No chord yet: the six open strings.');
  });
});
