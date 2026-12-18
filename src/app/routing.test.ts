import { describe, expect, it } from 'vitest';
import { START_VOICING_ID } from '../catalog';
import { createAppController } from './actions';
import { appReducer, createInitialAppState, nextRouteHistory, ROUTE_HISTORY_LIMIT } from './reducer';
import { createTestServices } from './testing';
import type { AppState, Route } from './types';

// R3 shell additions to the app layer (additive): the 'phrase' route, a small route history for the scene back
// control, per-entry beats, loading a phrase without leaving the current scene and replaying the introduction.

async function setup(opts: Parameters<typeof createTestServices>[0] = {}) {
  const services = createTestServices(opts);
  let state: AppState = createInitialAppState();
  const controller = createAppController({
    getState: () => state,
    dispatch: (a) => {
      state = appReducer(state, a);
    },
  });
  await controller.attach(services);
  return {
    services,
    actions: controller.actions,
    get state() {
      return state;
    },
  };
}

describe('nextRouteHistory', () => {
  it('remembers where the learner came from', () => {
    expect(nextRouteHistory([], 'explore', 'library')).toEqual(['explore']);
    expect(nextRouteHistory(['explore'], 'library', 'phrase')).toEqual(['explore', 'library']);
  });

  it('going back to a place already visited cuts the history (back never loops)', () => {
    expect(nextRouteHistory(['explore', 'library'], 'phrase', 'library')).toEqual(['explore']);
    expect(nextRouteHistory(['explore', 'library'], 'phrase', 'explore')).toEqual([]);
  });

  it('is bounded', () => {
    const long: Route[] = Array.from({ length: ROUTE_HISTORY_LIMIT + 5 }, (_, i) => (i % 2 ? 'journey' : 'library'));
    expect(nextRouteHistory(long, 'explore', 'phrase')).toHaveLength(ROUTE_HISTORY_LIMIT);
  });
});

describe('route history (reducer)', () => {
  it("NAVIGATE records the previous route; NAVIGATE_BACK returns to it, then to 'world' (home)", () => {
    let s = createInitialAppState();
    s = appReducer(s, { type: 'NAVIGATE', route: 'journey' });
    s = appReducer(s, { type: 'NAVIGATE', route: 'library' });
    s = appReducer(s, { type: 'NAVIGATE', route: 'phrase' });
    expect(s.route).toBe('phrase');
    expect(s.routeHistory).toEqual(['world', 'journey', 'library']);
    s = appReducer(s, { type: 'NAVIGATE_BACK' });
    expect(s.route).toBe('library');
    s = appReducer(s, { type: 'NAVIGATE_BACK' });
    expect(s.route).toBe('journey');
    s = appReducer(s, { type: 'NAVIGATE_BACK' });
    expect(s.route).toBe('world');
    expect(s.routeHistory).toEqual([]);
    expect(appReducer(s, { type: 'NAVIGATE_BACK' })).toBe(s);
  });

  it('NAVIGATE_BACK with no history leaves a scene for Explore', () => {
    const s = { ...createInitialAppState(), route: 'library' as const };
    expect(appReducer(s, { type: 'NAVIGATE_BACK' }).route).toBe('world');
  });

  it('navigating clears a preview', () => {
    const s = { ...createInitialAppState(), previewId: 'em7-open' };
    expect(appReducer(s, { type: 'NAVIGATE', route: 'phrase' }).previewId).toBeNull();
  });
});

describe('navigateBack (action)', () => {
  it('stops sound promptly when a scene is left', async () => {
    const h = await setup();
    await h.actions.enableSound();
    h.services.audio.holdPlayback = true;
    h.actions.navigate('phrase');
    h.actions.addToDraft();
    void h.actions.playDraft();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.state.playing.kind).toBe('progression');
    h.actions.navigateBack();
    expect(h.state.route).toBe('world');
    expect(h.state.playing.kind).toBe('none');
    expect(h.services.audio.stop).toHaveBeenCalled();
  });

  it('does nothing in Explore without history', async () => {
    const h = await setup();
    h.actions.navigateBack();
    expect(h.state.route).toBe('world');
  });
});

describe('setEntryBeats', () => {
  it('sets beats on one entry (clamped 1–16) and announces it', async () => {
    const h = await setup();
    h.actions.addToDraft();
    h.actions.addToDraft('g-open');
    const [first, second] = h.state.draft.entries;
    h.actions.setEntryBeats(second!.key, 2);
    expect(h.state.draft.entries.map((e) => e.beats)).toEqual([4, 2]);
    expect(h.state.announcement).toBe('G: 2 beats');
    h.actions.setEntryBeats(first!.key, 40);
    expect(h.state.draft.entries[0]!.beats).toBe(16);
    h.actions.setEntryBeats(first!.key, 0);
    expect(h.state.draft.entries[0]!.beats).toBe(1);
    expect(h.state.announcement).toBe('Em: 1 beat');
    // voicing identity is untouched
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open']);
  });

  it('ignores unknown keys', async () => {
    const h = await setup();
    const before = h.state.draft;
    h.actions.setEntryBeats('nope', 3);
    expect(h.state.draft).toBe(before);
  });
});

describe('loadSequence route option', () => {
  async function withSaved() {
    const h = await setup();
    h.actions.addToDraft();
    h.actions.addToDraft('g-open');
    await h.actions.saveDraft('Two');
    const id = h.state.savedSequences[0]!.id;
    h.actions.newDraft();
    return { h, id };
  }

  it("defaults to the world (unchanged behaviour)", async () => {
    const { h, id } = await withSaved();
    h.actions.navigate('library');
    await h.actions.loadSequence(id);
    expect(h.state.route).toBe('world');
    expect(h.state.editingSequenceId).toBe(id);
  });

  it("can open straight into the phrase scene, with back returning to the Library", async () => {
    const { h, id } = await withSaved();
    h.actions.navigate('library');
    await h.actions.loadSequence(id, { route: 'phrase' });
    expect(h.state.route).toBe('phrase');
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open']);
    h.actions.navigateBack();
    expect(h.state.route).toBe('library');
  });

  it('null stays on the current route', async () => {
    const { h, id } = await withSaved();
    h.actions.navigate('library');
    await h.actions.loadSequence(id, { route: null });
    expect(h.state.route).toBe('library');
    expect(h.state.editingSequenceId).toBe(id);
  });
});

describe('replayIntroduction', () => {
  it('resets onboardingDone, the storyboard and the chord, and returns to Explore; the draft is kept', async () => {
    const h = await setup();
    await h.actions.skipOnboarding();
    await Promise.resolve();
    expect(h.state.settings.onboardingDone).toBe(true);
    await h.actions.selectVoicing('g-open', { audition: false });
    h.actions.addToDraft();
    h.actions.navigate('library');

    await h.actions.replayIntroduction();
    expect(h.state.route).toBe('world');
    expect(h.state.routeHistory).toEqual([]);
    expect(h.state.currentId).toBe(START_VOICING_ID);
    expect(h.state.history).toEqual([]);
    expect(h.state.onboarding.step).toBe('touch');
    expect(h.state.settings.onboardingDone).toBe(false);
    expect(await h.services.repositories.settings.get()).toMatchObject({ onboardingDone: false });
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['g-open']);
    // The world starts over at the Listening Arch's threshold.
    expect(h.state.world.lumen).toEqual({ island: 'arch', stone: null });
    expect(h.state.world.introDone).toBe(false);
  });
});
