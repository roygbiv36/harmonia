/**
 * G2 islands in the app layer: the Color Garden, Twin Hearths and the Quiet Observatory played with nothing but the
 * guitar (scripted listener events), their arrival songs, and discovery completion with honest evidence (detected
 * when heard, self-reported when touched).
 */
import { describe, expect, it } from 'vitest';
import { isFriend, isLit, isSolved } from '../game';
import { GARDEN_CREATURE, GARDEN_GATE_ID } from '../game/islands/garden';
import { HEARTHS_ID } from '../game/islands/hearths';
import { B3, C4, OBS_DOME_ID, STAR_B, STAR_C } from '../game/islands/observatory';
import { createAppController } from './actions';
import { appReducer, createInitialAppState } from './reducer';
import { createTestServices } from './testing';
import type { AppState } from './types';

async function setup() {
  const services = createTestServices();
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
    actions: controller.actions,
    announcements,
    get state() {
      return state;
    },
  };
}

type H = Awaited<ReturnType<typeof setup>>;
const flush = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const songIds = (h: H) => h.services.audio.playVoicing.mock.calls.map((c) => (c[0] as unknown as { id: string }).id);
const plucks = (h: H) => h.services.audio.playString.mock.calls.map((c) => [(c[0] as unknown as { id: string }).id, c[1]]);
const settle = async (h: H) => {
  h.services.audio.finishPlayback();
  await flush();
};
const evidence = async (h: H, id: string) => (await h.services.repositories.progress.listExercises()).find((e) => e.exerciseId === id);

describe('G2 islands, guitar only', () => {
  it('garden → hearths → observatory: every puzzle solved by listener events alone, completions detected', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('garden');
    await h.actions.startListening(); // the session's one tap
    await settle(h);
    const l = h.services.listener();

    // The Color Garden: the gate opens for Am7 (one finger lifted from Am).
    expect(h.state.world.lumen).toEqual({ island: 'garden', stone: 'am-open' });
    l.heard({ verdict: 'not-yet', identified: 'a-open', margin: 0.5 });
    await settle(h);
    expect(h.state.world.lumen.stone).toBe('a-open');
    expect(isFriend(h.state.world, GARDEN_CREATURE)).toBe(true); // A answered the Bloomwing
    l.heard({ verdict: 'not-yet', identified: 'am-open', margin: 0.5 }); // back to Am
    await settle(h);
    l.heard({ verdict: 'not-yet', identified: 'am7-open', margin: 0.5 });
    await settle(h);
    expect(isSolved(h.state.world, GARDEN_GATE_ID)).toBe(true);
    expect((await evidence(h, 'd3-new-color'))?.evidence).toBe('detected');
    expect(h.state.world.flags['done.garden']).toBe(true);

    // The sky-bridge: play Em, its far bridgehead, to cross to Twin Hearths. The G hearth sings on arrival.
    expect(l.candidates).toContain('em-open');
    const before = songIds(h).length;
    l.heard({ verdict: 'not-yet', identified: 'em-open', margin: 0.5 });
    await settle(h);
    expect(h.state.world.lumen).toEqual({ island: 'hearths', stone: 'em-open' });
    expect(isLit(h.state.world, 'hearth-em')).toBe(true);
    expect(songIds(h).slice(before)).toEqual(['g-open']);
    l.heard({ verdict: 'not-yet', identified: 'g-open', margin: 0.5 });
    await settle(h);
    expect(isLit(h.state.world, 'hearth-g')).toBe(true);
    expect(h.state.world.home).toBeNull();
    // Home: play G again at its hearth.
    l.heard({ verdict: 'match', expectedId: 'g-open' });
    await settle(h);
    expect(h.state.world.home).toBe('g-open');
    expect(isSolved(h.state.world, HEARTHS_ID)).toBe(true);
    expect((await evidence(h, 'd4-home-departure'))?.evidence).toBe('detected');

    // Onward from the camp: Cmaj7 on the Observatory. Its C ring sings on arrival.
    const b2 = songIds(h).length;
    l.heard({ verdict: 'not-yet', identified: 'cmaj7-open', margin: 0.5 });
    await settle(h);
    expect(h.state.world.lumen).toEqual({ island: 'observatory', stone: 'cmaj7-open' });
    expect(songIds(h).slice(b2)).toEqual(['c-open']);
    l.heard({ verdict: 'not-yet', identified: 'c-open', margin: 0.5 });
    await settle(h);
    expect(h.state.world.flags['observatory.aligned']).toBe(true);
    // Arriving on C, the B star rings the open B string.
    expect(plucks(h).at(-1)).toEqual(['open-strings', 4]);
    l.pluck(B3);
    await settle(h);
    expect(isLit(h.state.world, STAR_B)).toBe(true);
    l.pluck(C4);
    await settle(h);
    expect(isLit(h.state.world, STAR_C)).toBe(true);
    expect(isSolved(h.state.world, OBS_DOME_ID)).toBe(true);
    expect((await evidence(h, 'd5-open-question'))?.evidence).toBe('detected');
  });

  it('high E twice asks for help: hints escalate for a hearth, and the target sings', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('hearths');
    await h.actions.startListening();
    await settle(h);
    const l = h.services.listener();
    l.pluck(64);
    l.pluck(64);
    await settle(h);
    expect(h.state.game.gesture).toMatchObject({ kind: 'help' });
    expect(h.announcements.at(-1)).toMatch(/^The Em hearth is still cold: it listens for Em\./);
    expect(songIds(h).at(-1)).toBe('em-open');
    l.pluck(64);
    l.pluck(64);
    await settle(h);
    expect(h.announcements.at(-1)).toMatch(/Its shape:/);
  });

  it('low E twice on the Observatory, after the telescope swings: the next star rings its note', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('observatory');
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    await settle(h);
    await h.actions.worldCommand({ kind: 'cross', stone: 'c-open', source: 'touch' });
    await settle(h);
    await h.actions.startListening();
    await settle(h);
    const l = h.services.listener();
    l.pluck(B3);
    await settle(h);
    l.pluck(40);
    l.pluck(40);
    await settle(h);
    expect(plucks(h).at(-1)).toEqual(['c-open', 4]);
  });
});

describe('G2 islands by touch: equivalent, and self-reported', () => {
  it('touching the gate open records the discovery as self-reported; a star touched plays its own note', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('garden');
    await h.actions.worldCommand({ kind: 'cross', stone: 'am7-open', source: 'touch' });
    await settle(h);
    expect(isSolved(h.state.world, GARDEN_GATE_ID)).toBe(true);
    expect((await evidence(h, 'd3-new-color'))?.evidence).toBe('self-report');

    await h.actions.worldVisit('observatory');
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'c-open', source: 'touch' });
    await h.actions.worldCommand({ kind: 'back' }); // Lumen on Cmaj7 again
    await settle(h);
    await h.actions.worldCommand({ kind: 'note', midi: B3, string: 4, source: 'touch', shape: null });
    await h.actions.worldCommand({ kind: 'note', midi: C4, string: 4, source: 'touch', shape: 'c-open' });
    await settle(h);
    expect(plucks(h).slice(-2)).toEqual([
      ['open-strings', 4],
      ['c-open', 4],
    ]);
    expect(isSolved(h.state.world, OBS_DOME_ID)).toBe(true);
    expect((await evidence(h, 'd5-open-question'))?.evidence).toBe('self-report');
  });

  it('any home completes "Home and departure" once; moving the camp later keeps the first completion', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('hearths');
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'g-open', source: 'touch' });
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' }); // G again at its hearth: home
    await settle(h);
    expect(h.state.world.home).toBe('g-open');
    const first = (await evidence(h, 'd4-home-departure'))?.completedAt;
    expect(first).toBeTruthy();
    h.services.tick(60_000);
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' });
    await settle(h);
    expect(h.state.world.home).toBe('em-open');
    expect((await evidence(h, 'd4-home-departure'))?.completedAt).toBe(first);
  });

  it('asking a hearth to sing plays its chord (the ask command)', async () => {
    const h = await setup();
    await h.actions.worldSkipIntro();
    await h.actions.worldVisit('hearths');
    await h.actions.worldCommand({ kind: 'ask', target: 'hearth-g' });
    expect(songIds(h).at(-1)).toBe('g-open');
  });
});
