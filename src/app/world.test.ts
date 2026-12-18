/**
 * The game world in the app layer (ADR 0017): listening, touch and keyboard drive Lumen; sound only after a gesture
 * (never over a heard strum); Lumen's stone is the current chord; the world persists and reloads exactly.
 */
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import { openDatabase } from '../persistence/db';
import { createIdbRepositories } from '../persistence/idbRepositories';
import { MIGRATIONS } from '../persistence/migrations';
import { HUMMER_CREATURE, hintLevel, isFriend, isLit, isSolved, LANTERN_ENDING_FLAG } from '../game';
import { createAppController } from './actions';
import { UNCERTAIN_TEXT } from './listenFeedback';
import { appReducer, createInitialAppState } from './reducer';
import { createTestServices } from './testing';
import type { AppState } from './types';
import type { Repositories } from '../persistence/types';

async function setup(opts: Parameters<typeof createTestServices>[0] = {}) {
  const services = createTestServices(opts);
  let state: AppState = createInitialAppState();
  const announcements: string[] = [];
  const controller = createAppController({
    getState: () => state,
    dispatch: (a) => {
      state = appReducer(state, a);
      if (a.type === 'ANNOUNCE' && a.message) announcements.push(a.message);
    },
  });
  await controller.attach(services);
  return {
    services,
    controller,
    actions: controller.actions,
    announcements,
    get state() {
      return state;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the world is home', () => {
  it('first run starts at the Listening Arch threshold, with no sound and no microphone', async () => {
    const h = await setup();
    expect(h.state.route).toBe('world');
    expect(h.state.world.lumen).toEqual({ island: 'arch', stone: null });
    expect(h.services.audio.soundCalls()).toBe(0);
    expect(h.services.createListener).not.toHaveBeenCalled();
  });

  it('a returning learner (onboarding done, discoveries complete) is seeded on Moss Hollow with island flags', async () => {
    const repositories = createMemoryRepositories();
    await repositories.settings.update({ onboardingDone: true });
    await repositories.progress.completeExercise('d1-first-sound', 1, 'self-report', '2026-01-01T00:00:00.000Z');
    const h = await setup({ repositories });
    expect(h.state.world.lumen).toEqual({ island: 'moss', stone: 'em-open' });
    expect(h.state.world.flags['done.arch']).toBe(true);
    expect(isSolved(h.state.world, 'arch-runes')).toBe(true);
    expect(await repositories.world.get()).toMatchObject({ version: 1, introDone: true });
  });
});

describe('the first 60 seconds by listening (scripted listener)', () => {
  it('plucks light the runes, Em forms the first bridge, the Hummer sings and answering Em7 befriends it', async () => {
    const h = await setup();
    await h.actions.startListening();
    const l = h.services.listener();
    // The world sets the expectation: the one bridge from the threshold.
    expect(l.expectation).toBe('em-open');
    for (const midi of [40, 45, 50, 55, 59, 64]) l.pluck(midi);
    await flush();
    expect(h.state.world.lanterns.filter((x) => x.startsWith('rune-'))).toHaveLength(6);
    expect(h.state.world.flags['arch.awake']).toBe(true);

    l.heard({ verdict: 'match' });
    await flush();
    expect(h.state.world.lumen).toEqual({ island: 'arch', stone: 'em-open' });
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.game.move).toMatchObject({ via: 'bridge', to: { island: 'arch', stone: 'em-open' } });
    expect(h.announcements).toContainEqual(expect.stringMatching(/^Sounds like Em\. Lumen crosses\./));
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(['em-open', 'em7-open']);

    // Arriving beside the Hummer by playing is the intent: it sings Em7 once (GAME-DESIGN §9).
    expect(h.announcements.at(-1)).toMatch(/^The Hummer sings\./);
    expect(h.services.audio.playVoicing).toHaveBeenCalledTimes(1);
    expect((h.services.audio.playVoicing.mock.calls[0]![0] as unknown as { id: string }).id).toBe('em7-open');
    // Wait for the song to end so the listener is not muted.
    h.services.audio.finishPlayback();
    await flush();

    l.heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
    await flush();
    expect(isFriend(h.state.world, HUMMER_CREATURE)).toBe(true);
    expect(h.state.world.companions).toContain(HUMMER_CREATURE);
    expect(h.state.world.lumen.stone).toBe('em7-open');
    expect(h.state.world.introDone).toBe(true);
    expect(h.state.settings.onboardingDone).toBe(true);
    // Heard strums never sound: only the Hummer's song played.
    expect(h.services.audio.playVoicing).toHaveBeenCalledTimes(1);
  });

  it('uncertain tilts Lumen’s head (“strum again”) and moves nothing', async () => {
    const h = await setup();
    await h.actions.startListening();
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    h.services.audio.finishPlayback();
    await flush();
    const before = h.state.world;
    h.services.listener().heard({ verdict: 'uncertain' });
    await flush();
    expect(h.state.game.tilt).toBe(1);
    expect(h.state.world.lumen).toEqual(before.lumen);
    expect(h.announcements.at(-1)).toBe(UNCERTAIN_TEXT);
  });

  it('a strum of Lumen’s own chord flares the lantern without sound', async () => {
    const h = await setup();
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    h.services.audio.finishPlayback();
    await h.actions.startListening();
    const calls = h.services.audio.playVoicing.mock.calls.length;
    h.services.listener().heard({ verdict: 'match', expectedId: 'em-open' });
    await flush();
    expect(h.state.game.flare).toMatchObject({ heard: true });
    expect(h.services.audio.playVoicing).toHaveBeenCalledTimes(calls);
  });
});

describe('guitar-only play (GAME-DESIGN §9): after one tap, only listener events', () => {
  const songIds = (h: Awaited<ReturnType<typeof setup>>) =>
    h.services.audio.playVoicing.mock.calls.map((c) => (c[0] as unknown as { id: string }).id);

  it('the arch, Lantern Bridge and the sky-bridge onward, with nothing but the guitar', async () => {
    const h = await setup();
    await h.actions.startListening(); // the one session-start tap
    const l = h.services.listener();
    l.heard({ verdict: 'describe' as never }); // any strum at the threshold wakes the runes
    await flush();
    expect(h.state.world.flags['arch.awake']).toBe(true);
    l.heard({ verdict: 'match' }); // Em
    await flush();
    expect(h.state.world.lumen.stone).toBe('em-open');
    expect(songIds(h)).toEqual(['em7-open']); // the Hummer sang on arrival
    h.services.audio.finishPlayback();
    await flush();
    l.heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
    await flush();
    expect(isFriend(h.state.world, HUMMER_CREATURE)).toBe(true);
    // The sky-bridge's far bridgehead (D) is played to cross it.
    expect(l.candidates).toContain('d-open');
    l.heard({ verdict: 'not-yet', identified: 'd-open', margin: 0.5 });
    await flush();
    expect(h.state.world.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    expect(isLit(h.state.world, 'lantern-d')).toBe(true);
    l.heard({ verdict: 'not-yet', identified: 'dsus2-open', margin: 0.5 });
    await flush();
    l.heard({ verdict: 'not-yet', identified: 'd-open', margin: 0.5 }); // the chord Lumen came from: steps back
    await flush();
    expect(h.state.world.lumen.stone).toBe('d-open');
    expect(h.state.game.move?.via).toBe('back');
    l.heard({ verdict: 'not-yet', identified: 'dsus4-open', margin: 0.5 });
    await flush();
    expect(['lantern-dsus2', 'lantern-d', 'lantern-dsus4'].every((id) => isLit(h.state.world, id))).toBe(true);
    // The ending is chosen by playing it.
    l.heard({ verdict: 'match', expectedId: 'dsus4-open' });
    await flush();
    expect(h.state.world.flags[LANTERN_ENDING_FLAG]).toBe('dsus4-open');
    expect(isSolved(h.state.world, 'lantern-set')).toBe(true);
    // Onward: the far bridgehead of the sky-bridge to the Color Garden is its first chord (Am).
    expect(l.candidates).toContain('am-open');
    l.heard({ verdict: 'not-yet', identified: 'am-open', margin: 0.5 });
    await flush();
    await flush();
    // G2: the Color Garden is a place in the world: Lumen lands on its Am stone and the Bloomwing sings A on arrival.
    expect(h.state.world.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    // Heard strums never sound: the only songs were the creatures' (the Hummer's Em7, the Bloomwing's A).
    expect(songIds(h)).toEqual(['em7-open', 'a-open']);
  });

  it('double-pluck low E hears it again; high E asks Lumen for help (the next hint, and the song)', async () => {
    const h = await setup();
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' }); // the runes wake
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    await h.actions.startListening();
    h.services.audio.finishPlayback();
    await flush();
    const l = h.services.listener();
    const before = songIds(h).length;
    l.pluck(40);
    l.pluck(40);
    await flush();
    expect(h.state.game.gesture).toMatchObject({ kind: 'hear', string: 0 });
    expect(songIds(h).slice(before)).toEqual(['em7-open']);
    h.services.audio.finishPlayback();
    await flush();
    l.pluck(64);
    l.pluck(64);
    await flush();
    expect(h.state.game.gesture).toMatchObject({ kind: 'help', string: 5 });
    expect(hintLevel(h.state.world, 'arch-hummer')).toBe(1);
    h.services.audio.finishPlayback();
    await flush();
    l.pluck(64);
    l.pluck(64);
    await flush();
    expect(hintLevel(h.state.world, 'arch-hummer')).toBe(2);
    expect(songIds(h).slice(before)).toEqual(['em7-open', 'em7-open', 'em7-open']); // every help sings the target
    expect(h.announcements.at(-1)).toMatch(/One string changes: the D string/);
  });

  it('hints arrive by themselves after repeated not-yet or uncertain attempts', async () => {
    const h = await setup();
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    await h.actions.startListening();
    h.services.audio.finishPlayback();
    await flush();
    const l = h.services.listener();
    l.heard({ verdict: 'uncertain' });
    await flush();
    expect(hintLevel(h.state.world, 'arch-hummer')).toBe(0);
    l.heard({ verdict: 'not-yet', identified: 'g-open', margin: 0.5 });
    await flush();
    expect(hintLevel(h.state.world, 'arch-hummer')).toBe(1);
    expect(h.announcements.at(-1)).toMatch(/^Lumen helps\./);
  });

  it('signposts: double-pluck a carved string to follow it; never while plucks light runes, never mid-chord', async () => {
    const h = await setup();
    await h.actions.startListening();
    const l = h.services.listener();
    // Runes dark: plucking A twice lights the A rune and chooses nothing.
    l.pluck(45);
    l.pluck(45);
    await flush();
    expect(h.state.world.lumen.island).toBe('arch');
    l.heard({ verdict: 'describe' as never }); // wake every rune
    await flush();
    // A strum between two plucks cancels the gesture.
    l.pluck(50);
    l.heard({ verdict: 'describe' as never });
    l.pluck(50);
    await flush();
    expect(h.state.world.lumen.island).toBe('arch');
    // Sign D (the mist path to Moss Hollow) by double-plucking D.
    l.pluck(50);
    await flush();
    expect(h.state.game.gesture).toMatchObject({ kind: 'choose', string: 2, sign: 'arch-mist-moss' });
    expect(h.state.world.lumen.island).toBe('moss');
  });
});

describe('touch and keyboard', () => {
  it('aim is silent; Go plays the chord and crosses; Back steps back', async () => {
    const h = await setup();
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    // The crossing chord, then (once it has rung) the Hummer beside Em sings once.
    expect(h.services.audio.playVoicing.mock.calls.map((c) => (c[0] as unknown as { id: string }).id)).toEqual(['em-open', 'em7-open']);
    const calls = h.services.audio.playVoicing.mock.calls.length;
    await h.actions.worldCommand({ kind: 'aim', stone: 'em7-open' });
    expect(h.state.game.aim).toBe('em7-open');
    expect(h.services.audio.playVoicing).toHaveBeenCalledTimes(calls);
    expect(h.announcements.at(-1)).toMatch(/Aiming at Em7: 1 finger moves \(ring finger lifts from the D string\)/);
    await h.actions.worldCommand({ kind: 'hear' });
    expect((h.services.audio.playVoicing.mock.calls.at(-1)![0] as unknown as { id: string }).id).toBe('em7-open');
    await h.actions.worldCommand({ kind: 'cross', stone: 'em7-open', source: 'key' });
    expect(h.state.world.lumen.stone).toBe('em7-open');
    expect(h.state.game.aim).toBeNull();
    await h.actions.worldCommand({ kind: 'back' });
    expect(h.state.world.lumen.stone).toBe('em-open');
    expect(h.state.currentId).toBe('em-open');
  });

  it('touching strings at the threshold plays open strings and lights runes; a swipe lights all of them', async () => {
    const h = await setup();
    await h.actions.worldCommand({ kind: 'note', midi: 40, string: 0, source: 'touch' });
    expect(h.services.audio.playString.mock.calls.at(-1)![1]).toBe(0);
    expect(h.state.pulse).toMatchObject({ voicingId: 'open-strings', kind: 'string' });
    expect(isLit(h.state.world, 'rune-0')).toBe(true);
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    expect(h.state.world.flags['arch.awake']).toBe(true);
  });

  it('Lantern Bridge by touch: three lanterns, an ending, the sky-bridge onward', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('lantern');
    expect(h.state.world.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'dsus2-open', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'dsus4-open', source: 'touch' });
    expect(['lantern-dsus2', 'lantern-d', 'lantern-dsus4'].every((id) => isLit(h.state.world, id))).toBe(true);
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    expect(h.state.world.flags[LANTERN_ENDING_FLAG]).toBe('dsus4-open');
    expect(isSolved(h.state.world, 'lantern-set')).toBe(true);
  });

  it('the mist path walks around any puzzle; the map walks to authored islands', async () => {
    const h = await setup();
    await h.actions.worldTravel('arch-mist-lantern');
    expect(h.state.world.lumen).toEqual({ island: 'lantern', stone: 'd-open' });
    expect(h.state.currentId).toBe('d-open');
    // G2: the Color Garden is walked to, not opened as a discovery scene.
    await h.actions.worldVisit('garden');
    expect(h.state.route).toBe('world');
    expect(h.state.world.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    expect(h.state.currentId).toBe('am-open');
  });

  it('a chord chosen outside the world (Library, phrase) moves Lumen there', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.selectVoicing('c-open', { audition: false });
    expect(h.state.world.lumen).toEqual({ island: 'moss', stone: 'c-open' });
  });
});

describe('persistence', () => {
  it('reload restores the world exactly (same repositories, new controller)', async () => {
    const repositories: Repositories = createMemoryRepositories();
    const a = await setup({ repositories });
    await a.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    await a.actions.worldAsk(HUMMER_CREATURE);
    await a.actions.worldCommand({ kind: 'cross', stone: 'em7-open', source: 'touch' });
    await flush();
    const b = await setup({ repositories });
    expect(b.state.world).toEqual(a.state.world);
    expect(b.state.currentId).toBe('em7-open');
  });

  it('upgrading a v1 IndexedDB keeps phrases and maps completed discoveries to island flags', async () => {
    const factory = new IDBFactory();
    const v1 = await openDatabase({ indexedDB: factory, migrations: MIGRATIONS.slice(0, 1), version: 1 });
    const old = createIdbRepositories(v1);
    await old.settings.update({ onboardingDone: true });
    await old.progress.completeExercise('d2-one-finger', 1, 'detected', '2026-01-01T00:00:00.000Z');
    v1.close();
    const db = await openDatabase({ indexedDB: factory });
    const h = await setup({ repositories: createIdbRepositories(db) });
    expect(h.state.world.flags['done.lantern']).toBe(true);
    expect(isSolved(h.state.world, 'lantern-set')).toBe(true);
    // detected vs self-reported evidence stays as it was
    expect(h.state.progress.exercises.find((e) => e.exerciseId === 'd2-one-finger')?.evidence).toBe('detected');
    db.close();
  });
});

describe('reaction words', () => {
  it('counts several runes at once, but never says the runes twice', async () => {
    const { reactionWords } = await import('./world');
    const lit = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'rune-lit' as const, target: `r${i}`, text: `Rune ${i} lights.` }));
    expect(reactionWords(lit(3))).toBe('3 runes light.');
    expect(reactionWords(lit(1))).toBe('Rune 0 lights.');
    const solved = { kind: 'solved' as const, target: 'arch', text: 'All six runes glow. The arch is awake.' };
    expect(reactionWords([...lit(6), solved])).toBe('All six runes glow. The arch is awake.');
  });
});
