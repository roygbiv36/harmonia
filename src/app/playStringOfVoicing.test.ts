import { describe, expect, it } from 'vitest';
import { getVoicing } from '../catalog';
import { createAppController } from './actions';
import { appReducer, createInitialAppState } from './reducer';
import { createTestServices } from './testing';
import type { AppState } from './types';

// R3a addition: playString(stringIndex, voicingId?) plays one string of a given shape, so a Journey discovery can
// let the learner touch the strings of its own chord (e.g. only the high E of Dsus2, D and Dsus4) without changing
// the Explore chord or advancing the Explore storyboard.
async function unlocked() {
  const services = createTestServices();
  let state: AppState = createInitialAppState();
  const controller = createAppController({
    getState: () => state,
    dispatch: (a) => {
      state = appReducer(state, a);
    },
  });
  await controller.attach(services);
  await controller.actions.enableSound();
  return {
    services,
    actions: controller.actions,
    get state() {
      return state;
    },
  };
}

describe('playString with a voicing id', () => {
  it('plays that shape’s string, leaving the current chord and the storyboard alone', async () => {
    const h = await unlocked();
    const onboarding = h.state.onboarding;
    await h.actions.playString(5, 'dsus4-open');
    expect(h.services.audio.playString).toHaveBeenCalledWith(getVoicing('dsus4-open'), 5);
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.onboarding).toBe(onboarding);
    expect(h.state.announcement).toBe('Playing string 1, G4');
    expect(h.state.pulse?.voicingId).toBe('dsus4-open');
  });

  it('announces a muted string of that shape instead of playing it', async () => {
    const h = await unlocked();
    await h.actions.playString(0, 'd-open');
    expect(h.services.audio.playString).not.toHaveBeenCalled();
    expect(h.state.announcement).toBe('String 6 is muted, not played.');
  });

  it('without an id still plays the current chord', async () => {
    const h = await unlocked();
    await h.actions.playString(1);
    expect(h.services.audio.playString).toHaveBeenCalledWith(getVoicing('em-open'), 1);
  });
});
