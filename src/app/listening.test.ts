/**
 * Listening in the app layer (ADR 0016): the state machine, permission fallbacks, self-mute during playback, Explore
 * moves with Undo, practice judged by listening (detected vs self-report), transition cycles and the tuner offer.
 */
import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import { createAppController } from './actions';
import { UNCERTAIN_TEXT } from './listenFeedback';
import { HEARD_MOVE_MIN_MARGIN, LISTEN_MESSAGES, TRANSITION_CYCLES, levelStep } from './listening';
import { appReducer, createInitialAppState } from './reducer';
import { FakeAudioEngine, createTestServices, withStrings } from './testing';
import type { AppState } from './types';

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

/** The R2 Explore scene (no longer routed from the UI since G1, kept until G3 removes it). */
async function setupExplore(opts: Parameters<typeof createTestServices>[0] = {}) {
  const h = await setup(opts);
  h.actions.navigate('explore');
  return h;
}

describe('listening state machine', () => {
  it('never creates a listener at startup; a persisted "on" only offers Resume listening', async () => {
    const repositories = createMemoryRepositories();
    await repositories.settings.update({ listening: true });
    const h = await setup({ repositories });
    expect(h.services.createListener).not.toHaveBeenCalled();
    expect(h.state.listening.status).toBe('paused');
    const fresh = await setup();
    expect(fresh.state.listening.status).toBe('off');
  });

  it('starts from a tap: live, persisted on, one headphones tip, expectation = the current chord', async () => {
    const h = await setup();
    await h.actions.startListening();
    const l = h.services.listener();
    expect(l.startCalls).toBe(1);
    expect(h.state.listening.status).toBe('live');
    expect(h.state.settings.listening).toBe(true);
    expect(h.state.listening.tip).toBe(true);
    expect(h.state.settings.listeningTipSeen).toBe(true);
    expect(l.expectation).toBe('em-open');
    expect(h.announcements).toContain(LISTEN_MESSAGES.live);
    // a second start is a no-op; stop turns it off and persists it
    await h.actions.startListening();
    expect(h.services.createListener).toHaveBeenCalledTimes(1);
    h.actions.stopListening();
    expect(h.state.listening.status).toBe('off');
    expect(h.state.settings.listening).toBe(false);
    expect(l.active).toBe(false);
  });

  it('permission denied falls back to touch with a calm notice (no error wall)', async () => {
    const h = await setup({ listenResult: 'denied' });
    await h.actions.startListening();
    expect(h.state.listening.status).toBe('denied');
    expect(h.state.listening.notice).toBe(LISTEN_MESSAGES.denied);
    expect(h.state.settings.listening).toBe(false);
    // touch still works
    await h.actions.enableSound();
    await h.actions.playCurrent();
    expect(h.services.audio.playVoicing).toHaveBeenCalled();
  });

  it('unavailable and insecure pages also fall back; services without a listener report unavailable', async () => {
    const a = await setup({ listenResult: 'insecure-context' });
    await a.actions.startListening();
    expect(a.state.listening.status).toBe('unavailable');
    expect(a.state.listening.notice).toBe(LISTEN_MESSAGES['insecure-context']);
    const services = createTestServices();
    delete (services as { createListener?: unknown }).createListener;
    let state = createInitialAppState();
    const c = createAppController({ getState: () => state, dispatch: (x) => (state = appReducer(state, x)) });
    await c.attach(services);
    await c.actions.startListening();
    expect(state.listening.status).toBe('unavailable');
  });

  it('a lost microphone or a hidden page pauses listening and offers Resume', async () => {
    const h = await setup();
    await h.actions.startListening();
    h.services.listener().emit({ type: 'error', reason: 'track-ended' });
    expect(h.state.listening.status).toBe('paused');
    expect(h.state.listening.notice).toBe(LISTEN_MESSAGES['track-ended']);
    await h.actions.startListening();
    expect(h.state.listening.status).toBe('live');
    h.controller.handleVisibilityHidden();
    expect(h.state.listening.status).toBe('paused');
    expect(h.services.listener().active).toBe(false);
    expect(h.state.settings.listening).toBe(true); // still "on": Resume is offered
  });

  it('level is coarse and only dispatched when its step changes', async () => {
    expect(levelStep(0)).toBe(0);
    expect(levelStep(0.001)).toBe(0);
    expect(levelStep(0.3)).toBe(1);
    const h = await setup();
    await h.actions.startListening();
    h.services.listener().emit({ type: 'level', time: 1, rms: 0.05 });
    expect(h.state.listening.level).toBe(levelStep(0.05));
    const before = h.state;
    h.services.listener().emit({ type: 'level', time: 1.1, rms: 0.051 });
    expect(h.state).toBe(before);
  });
});

describe('self-playback', () => {
  it('mutes the listener while the app plays, then ignores a short tail', async () => {
    const audio = new FakeAudioEngine('ready');
    audio.holdPlayback = true;
    const h = await setup({ audio });
    await h.actions.startListening();
    const l = h.services.listener();
    const playing = h.actions.playCurrent();
    await flush();
    expect(l.muted).toBe(true);
    expect(h.state.listening.selfMuted).toBe(true);
    audio.finishPlayback();
    await playing;
    expect(l.muted).toBe(false);
    expect(l.muteForCalls.length).toBeGreaterThan(0);
    expect(h.state.listening.selfMuted).toBe(false);
  });
});

describe('Explore by listening', () => {
  it('a strum during "Strum your guitar" answers: the strings vibrate and Em7 emerges', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    h.services.listener().heard({ verdict: 'uncertain' });
    expect(h.state.onboarding.step).toBe('emerge');
    expect(h.state.pulse?.heard).toBe(true);
    expect(h.state.pulse?.voicingId).toBe('em-open');
    expect(h.announcements).toContain(UNCERTAIN_TEXT);
  });

  it('a neighbor identified with a margin moves there; Undo returns', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    h.actions.setListenFocus({ expectation: 'em-open', candidates: ['em-open', 'em7-open', 'g-open'] });
    const l = h.services.listener();
    expect(l.candidates).toEqual(['em-open', 'em7-open', 'g-open']);
    l.heard({ verdict: 'not-yet', identified: 'em7-open', margin: HEARD_MOVE_MIN_MARGIN + 0.1 });
    await flush();
    expect(h.state.currentId).toBe('em7-open');
    expect(h.state.listening.heardMove).toMatchObject({ fromId: 'em-open', toId: 'em7-open' });
    expect(h.announcements.at(-1)).toMatch(/Heard Em7 — moved here/);
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled(); // never plays over the guitar
    h.actions.undoHeardMove();
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.listening.heardMove).toBeNull();
  });

  it('does not move on a weak margin or to a chord outside the scene', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    h.actions.setListenFocus({ expectation: 'em-open', candidates: ['em-open', 'em7-open'] });
    const l = h.services.listener();
    l.heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.05 });
    l.heard({ verdict: 'not-yet', identified: 'c-open', margin: 0.9 });
    await flush();
    expect(h.state.currentId).toBe('em-open');
  });

  it('a strum that verifies the previewed chord commits it', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    await h.actions.previewVoicing('em7-open');
    h.actions.setListenFocus({ expectation: 'em7-open', candidates: ['em-open', 'em7-open'] });
    h.services.listener().heard({ verdict: 'match', identified: 'em7-open' });
    await flush();
    expect(h.state.currentId).toBe('em7-open');
    expect(h.state.previewId).toBeNull();
    expect(h.state.listening.heardMove?.toId).toBe('em7-open');
  });

  it('a wrong note is said in words, with the finger to lift', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    await h.actions.previewVoicing('em7-open');
    h.actions.setListenFocus({ expectation: 'em7-open', candidates: ['em-open', 'em7-open'] });
    h.services.listener().heard({
      verdict: 'close',
      perString: withStrings('em7-open', [{ string: 2, status: 'wrong-note', heardMidi: 52 }]),
    });
    await flush();
    expect(h.announcements.at(-1)).toBe('Nearly Em7. D string: heard E, Em7 wants D — lift your ring finger.');
    expect(h.state.listening.lastHeard?.verdict).toBe('close');
  });

  it('ignores chord verdicts of plucks', async () => {
    const h = await setupExplore();
    await h.actions.startListening();
    h.services.listener().heard({ kind: 'pluck', verdict: 'match' });
    expect(h.state.listening.lastHeard).toBeNull();
  });
});

describe('practice by listening', () => {
  it('a heard match completes with detected evidence (kept apart from self-report)', async () => {
    const h = await setup();
    await h.actions.startListening();
    h.actions.openPractice({ voicingId: 'em-open' });
    expect(h.state.practice?.state.mic).toBe('granted');
    const l = h.services.listener();
    expect(l.expectation).toBe('em-open');
    l.heard({ verdict: 'uncertain' }); // the strum is the attempt; uncertain is never a failure
    expect(h.state.practice?.state.phase).toBe('attempt');
    expect(h.state.practice?.micFeedback).toBe('uncertain');
    l.heard({ verdict: 'match' });
    await flush();
    expect(h.state.practice?.state.phase).toBe('complete');
    expect(h.state.practice?.state.evidence).toBe('detected');
    const shape = h.state.progress.shapes.find((s) => s.voicingId === 'em-open');
    expect(shape?.heardMatches).toBe(1);
    expect(shape?.comfortable).toBe(false);
  });

  it('Got it stays available and is recorded as self-report', async () => {
    const h = await setup();
    await h.actions.startListening();
    h.actions.openPractice({ voicingId: 'em-open' });
    h.actions.practiceSkipReference();
    h.actions.practiceBeginAttempt();
    await h.actions.practiceManual('got-it');
    expect(h.state.practice?.state.evidence).toBe('self-report');
    const shape = h.state.progress.shapes.find((s) => s.voicingId === 'em-open');
    expect(shape?.comfortable).toBe(true);
    expect(shape?.heardMatches ?? 0).toBe(0);
  });

  it('a transition counts clean change cycles by listening (A then B)', async () => {
    const h = await setup();
    await h.actions.startListening();
    h.actions.openPractice({ voicingId: 'em7-open', fromVoicingId: 'em-open' });
    const l = h.services.listener();
    expect(l.expectation).toBe('em-open');
    expect(l.candidates).toEqual(['em-open', 'em7-open']);
    for (let i = 1; i <= TRANSITION_CYCLES; i++) {
      l.heard({ verdict: 'match' });
      expect(l.expectation).toBe('em7-open');
      if (i === 2) {
        // a missed change makes the cycle unclean: back to the start chord
        l.heard({ verdict: 'not-yet', perString: withStrings('em7-open', [{ string: 2, status: 'wrong-note', heardMidi: 52 }]) });
        expect(l.expectation).toBe('em-open');
        expect(h.state.practice?.cycle?.clean).toBe(1);
        l.heard({ verdict: 'match' });
      }
      l.heard({ verdict: 'match' });
    }
    await flush();
    expect(h.state.practice?.cycle?.clean).toBe(TRANSITION_CYCLES);
    expect(h.state.practice?.state.evidence).toBe('detected');
  });

  it('ignores strums while the reference plays, and listening stopping returns to the buttons', async () => {
    const audio = new FakeAudioEngine('ready');
    audio.holdPlayback = true;
    const h = await setup({ audio });
    await h.actions.startListening();
    h.actions.openPractice({ voicingId: 'em-open' });
    const ref = h.actions.practicePlayReference();
    await flush();
    expect(h.services.listener().muted).toBe(true);
    audio.finishPlayback();
    await ref;
    h.actions.stopListening();
    expect(h.state.practice?.state.mic).toBe('unavailable');
  });
});

describe('tuning and discoveries', () => {
  it('offers the tuner when the guitar is more than 30 cents off', async () => {
    const h = await setup();
    await h.actions.startListening();
    h.services.listener().emit({ type: 'tuning', offsetCents: -36 });
    expect(h.state.listening.tuningCents).toBe(-36);
    expect(h.state.listening.tunerOffer).toBe(true);
    h.actions.setTunerOpen(true);
    expect(h.services.listener().tunerMode).toBe(true);
    expect(h.state.listening.tunerOffer).toBe(false);
  });

  it('offers the tuner when an open string is a semitone off twice', async () => {
    const h = await setup();
    await h.actions.startListening();
    const l = h.services.listener();
    const sharpB = withStrings('em-open', [{ string: 4, status: 'wrong-note', heardMidi: 60 }]);
    l.heard({ verdict: 'close', perString: sharpB });
    expect(h.state.listening.tunerOffer).toBe(false);
    l.heard({ verdict: 'close', perString: sharpB });
    expect(h.state.listening.tunerOffer).toBe(true);
  });

  it('subscribers get raw events; completeLesson records detected evidence', async () => {
    const h = await setup();
    await h.actions.startListening();
    const seen: string[] = [];
    const off = h.actions.subscribeListen((e) => seen.push(e.type));
    h.services.listener().pluck(40);
    off();
    h.services.listener().pluck(45);
    expect(seen).toEqual(['onset', 'note']);
    expect(h.state.listening.lastNote?.midi).toBe(45);
    await h.actions.openLesson('d1-first-sound');
    await h.actions.completeLesson({ evidence: 'detected' });
    expect(h.state.progress.exercises.find((e) => e.exerciseId === 'd1-first-sound')?.evidence).toBe('detected');
  });
});
