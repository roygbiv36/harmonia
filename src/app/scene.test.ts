/**
 * App-layer additions for the Explore scene (R2): preview / commit / cancel, the first-run storyboard and its
 * persistence, audio-synchronised sound pulses and the save bloom.
 */
import { describe, expect, it } from 'vitest';
import { getVoicing } from '../catalog';
import { DEFAULT_STAGGER } from '../audio/strum';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import { createAppController } from './actions';
import { FIRST_CHANGE_ID, initialOnboarding, onboardingReducer, type OnboardingState } from './onboarding';
import { appReducer, createInitialAppState } from './reducer';
import { createTestServices } from './testing';
import type { AppState } from './types';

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

describe('onboardingReducer', () => {
  const start: OnboardingState = initialOnboarding(false, 'em-open');

  it('starts at "touch" for new learners and "done" for returning ones', () => {
    expect(start).toEqual({ step: 'touch', path: ['em-open'] });
    expect(initialOnboarding(true, 'em-open').step).toBe('done');
  });

  it('walks the storyboard: touch → emerge → commit → choose → phrase → done', () => {
    let s = onboardingReducer(start, { type: 'sound' });
    expect(s.step).toBe('emerge');
    s = onboardingReducer(s, { type: 'preview', id: FIRST_CHANGE_ID });
    expect(s.step).toBe('commit');
    s = onboardingReducer(s, { type: 'commit', id: FIRST_CHANGE_ID });
    expect(s).toEqual({ step: 'choose', path: ['em-open', FIRST_CHANGE_ID] });
    s = onboardingReducer(s, { type: 'commit', id: 'e7-open' });
    expect(s).toEqual({ step: 'phrase', path: ['em-open', FIRST_CHANGE_ID, 'e7-open'] });
    s = onboardingReducer(s, { type: 'keep-path' });
    expect(s.step).toBe('done');
  });

  it('cancelling the preview returns to the emerge step; repeated sounds change nothing', () => {
    const emerge = onboardingReducer(start, { type: 'sound' });
    expect(onboardingReducer(emerge, { type: 'sound' })).toBe(emerge);
    const commit = onboardingReducer(emerge, { type: 'preview', id: FIRST_CHANGE_ID });
    expect(onboardingReducer(commit, { type: 'cancel-preview' }).step).toBe('emerge');
  });

  it('every step can be skipped and done is final', () => {
    for (const step of ['touch', 'emerge', 'commit', 'choose', 'phrase'] as const) {
      expect(onboardingReducer({ step, path: [] }, { type: 'skip' }).step).toBe('done');
    }
    const done = initialOnboarding(true, 'em-open');
    expect(onboardingReducer(done, { type: 'sound' })).toBe(done);
  });

  it('keeps a bounded path and does not repeat the same chord twice in a row', () => {
    let s: OnboardingState = { step: 'phrase', path: ['em-open'] };
    s = onboardingReducer(s, { type: 'commit', id: 'em-open' });
    expect(s.path).toEqual(['em-open']);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) s = onboardingReducer(s, { type: 'commit', id });
    expect(s.path).toHaveLength(6);
    expect(s.path[5]).toBe('g');
  });
});

describe('preview, commit and cancel', () => {
  it('previews a neighbor without changing the current chord, then commits it', async () => {
    const h = await setup();
    await h.actions.previewVoicing(FIRST_CHANGE_ID);
    expect(h.state.previewId).toBe(FIRST_CHANGE_ID);
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.announcement).toMatch(/^Previewing Em7: 1 finger moves, 3 shared notes\./);

    await h.actions.commitPreview();
    expect(h.state.currentId).toBe(FIRST_CHANGE_ID);
    expect(h.state.previousId).toBe('em-open');
    expect(h.state.previewId).toBeNull();
    expect(h.state.history).toEqual(['em-open']);
    expect(h.state.announcement).toBe('Moved to Em7');
  });

  it('auditions the preview only when sound is on, and never unlocks audio itself', async () => {
    const h = await setup();
    await h.actions.previewVoicing(FIRST_CHANGE_ID);
    expect(h.services.audio.unlock).not.toHaveBeenCalled();
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();

    await h.actions.enableSound();
    await h.actions.previewVoicing('e-open');
    expect(h.services.audio.playVoicing).toHaveBeenCalledWith(getVoicing('e-open'));
    expect(h.state.previewId).toBe('e-open');
  });

  it('cancel drops the preview and keeps the chord; Back and navigation clear it too', async () => {
    const h = await setup();
    await h.actions.previewVoicing('e-open');
    h.actions.cancelPreview();
    expect(h.state.previewId).toBeNull();
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.announcement).toBe('Preview cancelled');

    await h.actions.previewVoicing('e-open');
    await h.actions.commitPreview();
    await h.actions.previewVoicing('e7-open');
    h.actions.back();
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.previewId).toBeNull();

    await h.actions.previewVoicing('e-open');
    h.actions.navigate('library');
    expect(h.state.previewId).toBeNull();
  });

  it('ignores previews of the current chord or unknown ids, and commit without a preview', async () => {
    const h = await setup();
    await h.actions.previewVoicing('em-open');
    await h.actions.previewVoicing('no-such-voicing');
    expect(h.state.previewId).toBeNull();
    await h.actions.commitPreview();
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.history).toEqual([]);
  });
});

describe('storyboard in the app', () => {
  it('a string touch advances to "emerge"; preview and commit of Em7 open two choices', async () => {
    const h = await setup();
    expect(h.state.onboarding.step).toBe('touch');
    await h.actions.enableSound();
    await h.actions.playString(1);
    expect(h.state.onboarding.step).toBe('emerge');
    await h.actions.previewVoicing(FIRST_CHANGE_ID);
    expect(h.state.onboarding.step).toBe('commit');
    await h.actions.commitPreview();
    expect(h.state.onboarding.step).toBe('choose');
    expect(h.state.onboarding.path).toEqual(['em-open', FIRST_CHANGE_ID]);
  });

  it('keeping the path saves it as a phrase in order, blooms and persists completion', async () => {
    const repositories = createMemoryRepositories();
    const h = await setup({ repositories });
    await h.actions.playCurrent();
    await h.actions.previewVoicing(FIRST_CHANGE_ID);
    await h.actions.commitPreview();
    await h.actions.previewVoicing('e7-open');
    await h.actions.commitPreview();
    expect(h.state.onboarding.step).toBe('phrase');

    await h.actions.keepOnboardingPath();
    expect(h.state.onboarding.step).toBe('done');
    expect(h.state.bloom).toBe(1);
    const saved = await repositories.sequences.list();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.entries.map((e) => e.voicingId)).toEqual(['em-open', FIRST_CHANGE_ID, 'e7-open']);
    expect((await repositories.settings.get()).onboardingDone).toBe(true);
  });

  it('declining or skipping finishes without saving; a returning learner starts in free exploration', async () => {
    const repositories = createMemoryRepositories();
    const h = await setup({ repositories });
    await h.actions.skipOnboarding();
    expect(h.state.onboarding.step).toBe('done');
    expect(await repositories.sequences.list()).toEqual([]);
    expect((await repositories.settings.get()).onboardingDone).toBe(true);

    const again = await setup({ repositories });
    expect(again.state.onboarding.step).toBe('done');
  });

  it('the path offer is ignored outside the phrase step', async () => {
    const repositories = createMemoryRepositories();
    const h = await setup({ repositories });
    await h.actions.keepOnboardingPath();
    await h.actions.declineOnboardingPath();
    expect(h.state.onboarding.step).toBe('touch');
    expect(await repositories.sequences.list()).toEqual([]);
  });
});

describe('sound pulses and bloom', () => {
  it('a strum pulses every sounding string at the engine plan offsets (low to high, default stagger)', async () => {
    const h = await setup();
    await h.actions.enableSound();
    await h.actions.playCurrent();
    const pulse = h.state.pulse!;
    expect(pulse.kind).toBe('strum');
    expect(pulse.voicingId).toBe('em-open');
    expect(pulse.strings.map((p) => p.string)).toEqual([0, 1, 2, 3, 4, 5]);
    pulse.strings.forEach((p, i) => expect(p.offset).toBeCloseTo(i * DEFAULT_STAGGER, 6));
  });

  it('a string touch pulses that string at offset 0; muted strings and locked audio do not pulse', async () => {
    const h = await setup();
    await h.actions.playString(0);
    expect(h.state.pulse).not.toBeNull(); // playString unlocks from its own gesture
    const first = h.state.pulse!.seq;
    await h.actions.selectVoicing('d-open', { audition: false });
    await h.actions.playString(0); // muted on D
    expect(h.state.pulse!.seq).toBe(first);
    await h.actions.playString(3);
    expect(h.state.pulse).toMatchObject({ kind: 'string', voicingId: 'd-open', strings: [{ string: 3, offset: 0 }] });
  });

  it('bloom increases only on a successful save', async () => {
    const h = await setup();
    await h.actions.saveDraft();
    expect(h.state.bloom).toBe(0);
    h.actions.addToDraft();
    await h.actions.saveDraft();
    expect(h.state.bloom).toBe(1);
  });
});

describe('enableSound inside a play gesture', () => {
  it('announce: false unlocks silently so the play action that follows speaks; the default announces', async () => {
    const app = await setup();
    await app.actions.enableSound({ announce: false });
    expect(app.services.audio.unlock).toHaveBeenCalledTimes(1);
    expect(app.state.announcement).not.toBe('Sound is on.');
    const other = await setup();
    await other.actions.enableSound();
    expect(other.state.announcement).toBe('Sound is on.');
  });
});
