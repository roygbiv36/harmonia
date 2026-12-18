import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_VERSION, START_VOICING_ID, getVoicing } from '../catalog';
import { midiToFrequency } from '../domain/pitch';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import type { PitchEstimate } from '../practice/types';
import { BACKGROUND_PAUSED_MESSAGE, INTERRUPTED_MESSAGE, createAppController } from './actions';
import { appReducer, createInitialAppState } from './reducer';
import type { MicStartResult } from '../audio/mic/micAdapter';
import { createTestServices, FakeAudioEngine, FakeMic } from './testing';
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
    controller,
    actions: controller.actions,
    get state() {
      return state;
    },
  };
}

async function unlocked(opts: Parameters<typeof createTestServices>[0] = {}) {
  const h = await setup(opts);
  await h.actions.enableSound();
  return h;
}

function pitched(midi: number, cents = 0): PitchEstimate {
  return { frequency: midiToFrequency(midi) * 2 ** (cents / 1200), confidence: 0.97, rms: 0.1, kind: 'pitched' };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('startup', () => {
  it('loads storage without touching audio output or the microphone', async () => {
    const h = await setup();
    expect(h.state.status).toBe('ready');
    expect(h.state.storageMode).toBe('session');
    expect(h.state.currentId).toBe(START_VOICING_ID);
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.route).toBe('world');
    expect(h.state.practice).toBeNull();
    expect(h.services.audio.soundCalls()).toBe(0);
    expect(h.services.audio.setVolume).not.toHaveBeenCalled();
    expect(h.services.audio.setMuted).not.toHaveBeenCalled();
    expect(h.services.createMic).not.toHaveBeenCalled();
  });

  it('starts with an empty draft created from services ids/time and the catalog version', async () => {
    const h = await setup();
    expect(h.state.draft.entries).toEqual([]);
    expect(h.state.draft.id).toBe('id-1');
    expect(h.state.draft.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(h.state.draft.catalogVersion).toBe(CATALOG_VERSION);
    expect(h.state.draft.tempo).toBe(80);
    expect(h.state.editingSequenceId).toBeNull();
  });

  it('loads persisted settings, sequences and progress', async () => {
    const repositories = createMemoryRepositories();
    await repositories.settings.update({ tempo: 100, handedness: 'left' });
    await repositories.progress.awardMarker('first-sound', '2025-01-01T00:00:00.000Z');
    const h = await setup({ repositories });
    expect(h.state.settings.tempo).toBe(100);
    expect(h.state.settings.handedness).toBe('left');
    expect(h.state.draft.tempo).toBe(100);
    expect(h.state.progress.markers.map((m) => m.id)).toEqual(['first-sound']);
  });

  it('migrates stored exercise progress to current exercise versions', async () => {
    const base = createMemoryRepositories();
    const repositories: Repositories = {
      ...base,
      progress: {
        ...base.progress,
        listExercises: async () => [
          {
            exerciseId: 'd1-first-sound',
            exerciseVersion: 0,
            attempts: 2,
            completedAt: '2025-01-01T00:00:00.000Z',
            evidence: 'self-report',
            seenAt: null,
          },
        ],
      },
    };
    const h = await setup({ repositories });
    expect(h.state.progress.exercises[0]).toMatchObject({ exerciseVersion: 1, completedAt: '2025-01-01T00:00:00.000Z' });
  });

  it('falls back to defaults when storage reads fail', async () => {
    const base = createMemoryRepositories();
    const repositories: Repositories = {
      ...base,
      settings: { ...base.settings, get: () => Promise.reject(new Error('boom')) },
    };
    const h = await setup({ repositories });
    expect(h.state.status).toBe('ready');
    expect(h.state.settings.tempo).toBe(80);
  });

  it('mirrors engine snapshots into state', async () => {
    const h = await setup();
    h.services.audio.setStatus('suspended');
    expect(h.state.audio.status).toBe('suspended');
  });

  it('is a no-op before attach', () => {
    let state = createInitialAppState();
    const c = createAppController({ getState: () => state, dispatch: (a) => (state = appReducer(state, a)) });
    c.actions.addToDraft();
    c.actions.navigate('library');
    expect(state.draft.entries).toEqual([]);
    expect(state.route).toBe('world');
  });
});

describe('sound', () => {
  it('enableSound unlocks and applies persisted volume and mute', async () => {
    const repositories = createMemoryRepositories();
    await repositories.settings.update({ volume: 0.4, muted: true });
    const h = await setup({ repositories });
    await h.actions.enableSound();
    expect(h.services.audio.unlock).toHaveBeenCalledTimes(1);
    expect(h.services.audio.setVolume).toHaveBeenCalledWith(0.4);
    expect(h.services.audio.setMuted).toHaveBeenCalledWith(true);
    expect(h.state.audio.status).toBe('ready');
    expect(h.state.announcement).toBe('Sound is on.');
  });

  it('Play while locked unlocks from its own gesture, then plays', async () => {
    const h = await setup();
    const p = h.actions.playCurrent();
    // unlock() is invoked synchronously, i.e. still inside the user gesture.
    expect(h.services.audio.unlock).toHaveBeenCalledTimes(1);
    await p;
    expect(h.services.audio.playVoicing).toHaveBeenCalledWith(getVoicing('em-open'));
    expect(h.services.audio.unlock.mock.invocationCallOrder[0]!).toBeLessThan(
      h.services.audio.playVoicing.mock.invocationCallOrder[0]!,
    );
    expect(h.state.announcement).toBe('Playing Em');
  });

  it('every explicit sound button unlocks from its gesture', async () => {
    const cases: [string, (h: Awaited<ReturnType<typeof setup>>) => Promise<void>, keyof FakeAudioEngine][] = [
      ['playVoicing', (h) => h.actions.playVoicing('g-open'), 'playVoicing'],
      ['playString', (h) => h.actions.playString(1), 'playString'],
      ['playOpenString', (h) => h.actions.playOpenString(0), 'playNote'],
      ['compare', (h) => h.actions.compare('em-open', 'g-open'), 'compare'],
      [
        'playDraft',
        (h) => {
          h.actions.addToDraft('em-open');
          return h.actions.playDraft();
        },
        'playProgression',
      ],
    ];
    for (const [name, run, method] of cases) {
      const h = await setup();
      const p = run(h);
      expect(h.services.audio.unlock, name).toHaveBeenCalledTimes(1);
      await p;
      expect(h.services.audio[method], name).toHaveBeenCalled();
    }
  });

  it('a failed unlock explains calmly and plays nothing', async () => {
    const h = await setup();
    h.services.audio.unlockResult = 'locked';
    await h.actions.playCurrent();
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    expect(h.state.announcement).toMatch(/could not be started/);
  });

  it('playCurrent plays the current voicing after unlocking and announces it', async () => {
    const h = await unlocked();
    await h.actions.playCurrent();
    expect(h.services.audio.playVoicing).toHaveBeenCalledWith(getVoicing('em-open'));
    expect(h.state.announcement).toBe('Playing Em');
  });

  it('sound pulses carry the scheduled audio lead so string lights follow the audio clock', async () => {
    const h = await unlocked();
    h.services.audio.lead = 0.08;
    await h.actions.playCurrent();
    const pulse = h.state.pulse!;
    expect(pulse.kind).toBe('strum');
    expect(pulse.lead).toBeCloseTo(0.08, 9);
    expect(pulse.strings.map((x) => x.string)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(pulse.strings[0]!.offset).toBe(0);
    expect(pulse.strings[5]!.offset).toBeGreaterThan(0); // strum order, as the engine schedules it
    await h.actions.playString(4);
    expect(h.state.pulse!.kind).toBe('string');
    expect(h.state.pulse!.lead).toBeCloseTo(0.08, 9);
  });

  it('tracks what is playing and stop() clears it', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    const p = h.actions.playCurrent();
    await flush();
    expect(h.state.playing.kind).toBe('voicing');
    h.actions.stop();
    await p;
    expect(h.services.audio.stop).toHaveBeenCalled();
    expect(h.state.playing.kind).toBe('none');
    expect(h.state.announcement).toBe('Stopped');
  });

  it('a natural end clears the playing state', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    const p = h.actions.compare('em-open', 'g-open');
    await flush();
    expect(h.state.playing.kind).toBe('compare');
    h.services.audio.finishPlayback();
    await p;
    expect(h.state.playing.kind).toBe('none');
  });

  it('a newer playback is not cleared by the previous one ending', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    const first = h.actions.playCurrent();
    await flush();
    const second = h.actions.playString(1);
    await first;
    await flush();
    expect(h.state.playing.kind).toBe('string');
    h.services.audio.finishPlayback();
    await second;
    expect(h.state.playing.kind).toBe('none');
  });

  it('plays strings of the current voicing and open strings, announcing each', async () => {
    const h = await unlocked();
    await h.actions.playString(1);
    expect(h.services.audio.playString).toHaveBeenCalledWith(getVoicing('em-open'), 1);
    expect(h.state.announcement).toBe('Playing string 5, B2');
    await h.actions.playOpenString(0);
    expect(h.services.audio.playNote).toHaveBeenCalledWith(40);
    expect(h.state.announcement).toBe('Playing open string 6, E2');
  });

  it('does not play muted strings', async () => {
    const h = await unlocked();
    await h.actions.selectVoicing('d-open', { audition: false });
    await h.actions.playString(0);
    expect(h.services.audio.playString).not.toHaveBeenCalled();
    expect(h.state.announcement).toBe('String 6 is muted, not played.');
  });

  it('muted: one-shots are not played', async () => {
    const h = await unlocked();
    await h.actions.updateSettings({ muted: true });
    await h.actions.playCurrent();
    await h.actions.compare('em-open', 'g-open');
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    expect(h.services.audio.compare).not.toHaveBeenCalled();
  });

  it('wakes a suspended engine before playing', async () => {
    const h = await unlocked();
    h.services.audio.setStatus('suspended');
    await h.actions.playCurrent();
    expect(h.services.audio.unlock).toHaveBeenCalledTimes(2);
    expect(h.services.audio.playVoicing).toHaveBeenCalled();
  });

  it('a suspended engine that stays suspended asks for Resume sound', async () => {
    const h = await unlocked();
    h.services.audio.setStatus('suspended');
    h.services.audio.unlockResult = 'suspended';
    await h.actions.playCurrent();
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    expect(h.state.announcement).toBe('Sound is paused by the device. Choose Resume sound to continue.');
  });

  it('unsupported audio keeps the app usable and explains it', async () => {
    const h = await setup({ audio: new FakeAudioEngine('unsupported') });
    await h.actions.enableSound();
    expect(h.state.announcement).toMatch(/not available/);
    await h.actions.playCurrent();
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    h.actions.addToDraft();
    expect(h.state.draft.entries).toHaveLength(1);
  });

  it('navigate changes route and stops playback', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    void h.actions.playCurrent();
    await flush();
    h.actions.navigate('library');
    expect(h.state.route).toBe('library');
    expect(h.state.playing.kind).toBe('none');
    expect(h.services.audio.stop).toHaveBeenCalled();
  });
});

describe('selection', () => {
  it('pushes history, sets previousId and does not audition while locked', async () => {
    const h = await setup();
    await h.actions.selectVoicing('g-open');
    expect(h.state.currentId).toBe('g-open');
    expect(h.state.previousId).toBe('em-open');
    expect(h.state.history).toEqual(['em-open']);
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    expect(h.services.audio.unlock).not.toHaveBeenCalled(); // tile auditions never unlock
    expect(h.state.announcement).toBe('G selected');
  });

  it('auditions when audio is ready and not muted', async () => {
    const h = await unlocked();
    await h.actions.selectVoicing('g-open');
    expect(h.services.audio.playVoicing).toHaveBeenCalledWith(getVoicing('g-open'));
  });

  it('does not audition when audition is false or muted', async () => {
    const h = await unlocked();
    await h.actions.selectVoicing('g-open', { audition: false });
    await h.actions.updateSettings({ muted: true });
    await h.actions.selectVoicing('c-open');
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
  });

  it('ignores unknown voicing ids', async () => {
    const h = await setup();
    await h.actions.selectVoicing('nope');
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.history).toEqual([]);
  });

  it('back restores earlier selections in order and is a no-op with empty history', async () => {
    const h = await setup();
    h.actions.back();
    expect(h.state.currentId).toBe('em-open');
    await h.actions.selectVoicing('g-open');
    await h.actions.selectVoicing('c-open');
    h.actions.back();
    expect(h.state.currentId).toBe('g-open');
    expect(h.state.previousId).toBe('c-open');
    h.actions.back();
    expect(h.state.currentId).toBe('em-open');
    expect(h.state.history).toEqual([]);
    expect(h.state.announcement).toBe('Back to Em');
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
  });

  it('a common-tone transition awards its marker once', async () => {
    const h = await setup();
    const award = vi.spyOn(h.services.repositories.progress, 'awardMarker');
    await h.actions.selectVoicing('g-open'); // Em → G keeps G and B
    expect(h.state.newMarker).toBe('first-common-tone-transition');
    h.actions.dismissMarker();
    await h.actions.selectVoicing('em-open');
    await h.actions.selectVoicing('g-open');
    expect(h.state.newMarker).toBeNull();
    expect(h.state.progress.markers.filter((m) => m.id === 'first-common-tone-transition')).toHaveLength(1);
    expect(award).toHaveBeenCalledTimes(1);
  });
});

describe('markers', () => {
  it('audition awards first-sound once; compare awards first-contrast', async () => {
    const h = await unlocked();
    await h.actions.playCurrent();
    expect(h.state.newMarker).toBe('first-sound');
    h.actions.dismissMarker();
    await h.actions.playCurrent();
    expect(h.state.newMarker).toBeNull();
    await h.actions.compare('em-open', 'g-open');
    expect(h.state.newMarker).toBe('first-contrast');
    expect(h.state.progress.markers.map((m) => m.id).sort()).toEqual(['first-contrast', 'first-sound']);
    expect(await h.services.repositories.progress.listMarkers()).toHaveLength(2);
  });

  it('markers stored earlier are never re-awarded after reload', async () => {
    const repositories = createMemoryRepositories();
    const a = await unlocked({ repositories });
    await a.actions.playCurrent();
    const b = await unlocked({ repositories });
    await b.actions.playCurrent();
    expect(b.state.newMarker).toBeNull();
  });
});

describe('draft', () => {
  it('add / move / remove preserve voicing identity and keys', async () => {
    const h = await setup();
    h.actions.addToDraft(); // em-open (current)
    h.actions.addToDraft('g-open');
    h.actions.addToDraft('gb-open'); // same harmony as G, different voicing
    h.actions.addToDraft('g-easy');
    const keys = h.state.draft.entries.map((e) => e.key);
    expect(new Set(keys).size).toBe(4);
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'gb-open', 'g-easy']);
    h.actions.moveInDraft(keys[3]!, 0);
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['g-easy', 'em-open', 'g-open', 'gb-open']);
    expect(h.state.announcement).toBe('Moved G/D to position 1');
    h.actions.removeFromDraft(keys[2]!); // the G/B entry
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['g-easy', 'em-open', 'g-open']);
    expect(h.state.draft.entries.map((e) => e.key)).toEqual([keys[3], keys[0], keys[1]]);
  });

  it('entry keys stay attached to their voicing when duplicates exist', async () => {
    const h = await setup();
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('g-open');
    h.actions.addToDraft('em-open');
    const [k1, k2, k3] = h.state.draft.entries.map((e) => e.key) as [string, string, string];
    h.actions.removeFromDraft(k1);
    expect(h.state.draft.entries).toEqual([
      { key: k2, voicingId: 'g-open', beats: 4 },
      { key: k3, voicingId: 'em-open', beats: 4 },
    ]);
  });

  it('inspectEntry selects the entry voicing without auditioning', async () => {
    const h = await unlocked();
    h.actions.addToDraft('c-open');
    const key = h.state.draft.entries[0]!.key;
    await h.actions.inspectEntry(key);
    expect(h.state.currentId).toBe('c-open');
    expect(h.state.selectedEntryKey).toBe(key);
    expect(h.services.audio.playVoicing).not.toHaveBeenCalled();
    h.actions.removeFromDraft(key);
    expect(h.state.selectedEntryKey).toBeNull();
  });

  it('setTempo clamps, updates the draft and persists the setting', async () => {
    const h = await setup();
    await h.actions.setTempo(200);
    expect(h.state.draft.tempo).toBe(160);
    expect(h.state.settings.tempo).toBe(160);
    expect((await h.services.repositories.settings.get()).tempo).toBe(160);
  });

  it('playDraft plays the voicings with tempo and beats and tracks beats', async () => {
    const h = await unlocked();
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('c-open');
    await h.actions.setTempo(90);
    h.services.audio.holdPlayback = true;
    const p = h.actions.playDraft();
    await flush();
    expect(h.services.audio.playProgression).toHaveBeenCalledWith(
      [getVoicing('em-open'), getVoicing('c-open')],
      { tempo: 90, beatsPerEntry: [4, 4] },
      expect.any(Object),
    );
    h.services.audio.emitBeat(1, 2);
    expect(h.state.playing).toEqual({ kind: 'progression', entryIndex: 1, beat: 2 });
    h.actions.stop();
    await p;
    expect(h.state.playing.kind).toBe('none');
  });

  it('playDraft with an empty draft explains instead of playing', async () => {
    const h = await unlocked();
    await h.actions.playDraft();
    expect(h.services.audio.playProgression).not.toHaveBeenCalled();
    expect(h.state.announcement).toMatch(/empty/);
  });

  it('editing the draft while it plays stops the progression', async () => {
    const h = await unlocked();
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('c-open');
    h.services.audio.holdPlayback = true;
    void h.actions.playDraft();
    await flush();
    h.actions.removeFromDraft(h.state.draft.entries[0]!.key);
    expect(h.state.playing.kind).toBe('none');
  });
});

describe('library', () => {
  async function withPhrase(ids: string[], opts: Parameters<typeof createTestServices>[0] = {}) {
    const h = await setup(opts);
    for (const id of ids) h.actions.addToDraft(id);
    return h;
  }

  it('saving an empty draft does nothing', async () => {
    const h = await setup();
    await h.actions.saveDraft();
    expect(h.state.savedSequences).toEqual([]);
  });

  it('saves a new sequence with a default name and awards first-phrase for ≥3 entries', async () => {
    const h = await withPhrase(['em-open', 'c-open', 'g-open']);
    await h.actions.saveDraft();
    expect(h.state.savedSequences).toHaveLength(1);
    expect(h.state.savedSequences[0]!.name).toBe('Em – C – G');
    expect(h.state.editingSequenceId).toBe(h.state.savedSequences[0]!.id);
    expect(h.state.newMarker).toBe('first-phrase');
    expect(h.state.announcement).toBe('Saved “Em – C – G”');
  });

  it('a two-chord phrase does not award first-phrase', async () => {
    const h = await withPhrase(['em-open', 'c-open']);
    await h.actions.saveDraft('Short');
    expect(h.state.savedSequences[0]!.name).toBe('Short');
    expect(h.state.newMarker).not.toBe('first-phrase');
  });

  it('saving again updates the same sequence', async () => {
    const h = await withPhrase(['em-open', 'c-open', 'g-open']);
    await h.actions.saveDraft('Mine');
    h.services.tick();
    h.actions.addToDraft('d-open');
    await h.actions.saveDraft();
    expect(h.state.savedSequences).toHaveLength(1);
    expect(h.state.savedSequences[0]!.name).toBe('Mine');
    expect(h.state.savedSequences[0]!.entries).toHaveLength(4);
    expect(h.state.savedSequences[0]!.updatedAt).toBe('2026-01-01T00:00:01.000Z');
  });

  it('save → reload (new controller, same repositories) preserves order and voicing identity', async () => {
    const repositories = createMemoryRepositories();
    const a = await withPhrase(['g-easy', 'em-open', 'gb-open', 'g-open'], { repositories });
    a.actions.moveInDraft(a.state.draft.entries[3]!.key, 1);
    await a.actions.saveDraft('Order');
    const b = await setup({ repositories });
    expect(b.state.savedSequences.map((s) => s.name)).toEqual(['Order']);
    expect(b.state.savedSequences[0]!.entries.map((e) => e.voicingId)).toEqual(['g-easy', 'g-open', 'em-open', 'gb-open']);
    await b.actions.loadSequence(b.state.savedSequences[0]!.id);
    expect(b.state.draft.entries.map((e) => e.voicingId)).toEqual(['g-easy', 'g-open', 'em-open', 'gb-open']);
    expect(b.state.editingSequenceId).toBe(b.state.savedSequences[0]!.id);
    expect(b.state.route).toBe('world');
  });

  it('newDraft starts an unsaved empty phrase; saving it creates a second sequence', async () => {
    const h = await withPhrase(['em-open', 'c-open', 'g-open']);
    await h.actions.saveDraft('One');
    h.actions.newDraft();
    expect(h.state.draft.entries).toEqual([]);
    expect(h.state.editingSequenceId).toBeNull();
    h.actions.addToDraft('d-open');
    await h.actions.saveDraft('Two');
    expect(h.state.savedSequences.map((s) => s.name).sort()).toEqual(['One', 'Two']);
  });

  it('rename and delete', async () => {
    const h = await withPhrase(['em-open', 'c-open', 'g-open']);
    await h.actions.saveDraft('Old');
    const id = h.state.savedSequences[0]!.id;
    await h.actions.renameSequence(id, '  New name ');
    expect(h.state.savedSequences[0]!.name).toBe('New name');
    expect(h.state.draft.name).toBe('New name');
    await h.actions.deleteSequence(id);
    expect(h.state.savedSequences).toEqual([]);
    expect(h.state.editingSequenceId).toBeNull();
    expect(h.state.draft.id).not.toBe(id);
    expect(h.state.draft.entries).toHaveLength(3);
  });

  it('loadSequence leaves out voicings no longer in the catalog', async () => {
    const repositories = createMemoryRepositories();
    await repositories.sequences.save({
      id: 'old',
      name: 'Old',
      entries: [
        { key: 'a', voicingId: 'em-open', beats: 4 },
        { key: 'b', voicingId: 'retired-shape', beats: 4 },
      ],
      tempo: 80,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
      catalogVersion: 1,
    });
    const h = await setup({ repositories });
    await h.actions.loadSequence('old');
    expect(h.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open']);
    expect(h.state.announcement).toMatch(/no longer in the catalog/);
  });

  it('export → import into a fresh library', async () => {
    const a = await withPhrase(['em-open', 'c-open', 'g-open']);
    await a.actions.saveDraft('Shared');
    const json = a.actions.exportSequences();
    const b = await setup();
    const result = await b.actions.importSequences(json);
    expect(result).toEqual({ imported: 1, errors: [] });
    expect(b.state.savedSequences[0]!.entries.map((e) => e.voicingId)).toEqual(['em-open', 'c-open', 'g-open']);
  });

  it('import validates voicing ids against the catalog and never overwrites', async () => {
    const a = await withPhrase(['em-open', 'c-open', 'g-open']);
    await a.actions.saveDraft('Shared');
    const envelope = JSON.parse(a.actions.exportSequences());
    // identical → skipped
    const same = await a.actions.importSequences(JSON.stringify(envelope));
    expect(same.imported).toBe(0);
    expect(same.errors[0]).toMatch(/already in your library/);
    // same id, different content → imported as a copy
    envelope.sequences[0].name = 'Changed';
    const copy = await a.actions.importSequences(JSON.stringify(envelope));
    expect(copy.imported).toBe(1);
    expect(a.state.savedSequences.map((s) => s.name).sort()).toEqual(['Changed', 'Shared']);
    // unknown voicing → rejected
    envelope.sequences[0].id = 'other';
    envelope.sequences[0].entries[0].voicingId = 'made-up';
    const bad = await a.actions.importSequences(JSON.stringify(envelope));
    expect(bad.imported).toBe(0);
    expect(bad.errors.join(' ')).toMatch(/unknown voicing "made-up"/);
    expect(a.state.savedSequences).toHaveLength(2);
  });

  it('import reports unreadable files', async () => {
    const h = await setup();
    const result = await h.actions.importSequences('not json');
    expect(result.imported).toBe(0);
    expect(result.errors).toEqual(['The file is not valid JSON.']);
  });
});

describe('settings', () => {
  it('persist immediately and survive a reload', async () => {
    const repositories = createMemoryRepositories();
    const a = await setup({ repositories });
    await a.actions.updateSettings({ handedness: 'left', showPitchNames: true, allowBarre: true });
    expect(a.state.settings.handedness).toBe('left');
    const b = await setup({ repositories });
    expect(b.state.settings).toMatchObject({ handedness: 'left', showPitchNames: true, allowBarre: true });
  });

  it('volume and mute go to the audio engine', async () => {
    const h = await setup();
    await h.actions.updateSettings({ volume: 0.25 });
    await h.actions.updateSettings({ muted: true });
    expect(h.services.audio.setVolume).toHaveBeenCalledWith(0.25);
    expect(h.services.audio.setMuted).toHaveBeenCalledWith(true);
  });

  it('sanitizes patches and computes effective reduced motion', async () => {
    const h = await setup();
    await h.actions.updateSettings({ volume: 7, reducedMotion: true });
    expect(h.state.settings.volume).toBe(1);
    expect(h.state.reducedMotion).toBe(true);
    await h.actions.updateSettings({ reducedMotion: null });
    expect(h.state.reducedMotion).toBe(false);
  });

  it('dismisses the storage warning', async () => {
    const h = await setup();
    h.actions.dismissStorageWarning();
    expect(h.state.storageWarningDismissed).toBe(true);
  });
});

describe('practice (manual)', () => {
  it('opens a chord practice in the reference phase and stops playback', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    void h.actions.playCurrent();
    await flush();
    h.actions.openPractice({ voicingId: 'g-open' });
    expect(h.state.practice).toMatchObject({ voicingId: 'g-open', fromVoicingId: null, noteMidi: null });
    expect(h.state.practice!.state.phase).toBe('reference');
    expect(h.state.playing.kind).toBe('none');
    expect(h.state.announcement).toBe('Practice G');
  });

  it('plays the reference (unlocking from the gesture) then moves to ready', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'g-open' });
    await h.actions.practicePlayReference();
    expect(h.services.audio.unlock).toHaveBeenCalled();
    expect(h.services.audio.playVoicing).toHaveBeenCalledWith(getVoicing('g-open'));
    expect(h.state.practice!.state.phase).toBe('ready');
  });

  it('transition reference uses compare; note reference uses playNote', async () => {
    const h = await unlocked({});
    await h.actions.updateSettings({ experimentalMic: true });
    h.actions.openPractice({ voicingId: 'g-open', fromVoicingId: 'em-open' });
    expect(h.state.practice!.fromVoicingId).toBe('em-open');
    await h.actions.practicePlayReference();
    expect(h.services.audio.compare).toHaveBeenCalledWith(getVoicing('em-open'), getVoicing('g-open'));
    h.actions.openPractice({ noteMidi: 40 });
    await h.actions.practicePlayReference();
    expect(h.services.audio.playNote).toHaveBeenCalledWith(40, expect.any(Number));
  });

  it('skip → begin → got it records self-report evidence and shape progress', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'em-open' });
    h.actions.practiceSkipReference();
    expect(h.state.practice!.state.phase).toBe('ready');
    h.actions.practiceBeginAttempt();
    expect(h.state.practice!.state.phase).toBe('attempt');
    await h.actions.practiceManual('got-it');
    expect(h.state.practice!.state).toMatchObject({ phase: 'complete', evidence: 'self-report', attempts: 1 });
    expect(h.state.progress.shapes).toEqual([
      expect.objectContaining({ voicingId: 'em-open', comfortable: true, attempts: 1 }),
    ]);
    expect(await h.services.repositories.progress.getShape('em-open')).toMatchObject({ comfortable: true });
  });

  it('try again → feedback → repeat → ready; struggles are recorded', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'c-open' });
    h.actions.practiceSkipReference();
    await h.actions.practiceManual('try-again');
    expect(h.state.practice!.state.phase).toBe('feedback');
    expect(h.state.progress.shapes[0]).toMatchObject({ voicingId: 'c-open', recentStruggles: 1 });
    h.actions.practiceRepeat();
    expect(h.state.practice!.state.phase).toBe('ready');
  });

  it('easier shape swaps to the first easier alternative and restarts', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'g-open', fromVoicingId: 'em-open' });
    h.actions.practiceSkipReference();
    await h.actions.practiceManual('easier-shape');
    expect(h.state.practice).toMatchObject({ voicingId: 'g-easy', fromVoicingId: 'em-open' });
    expect(h.state.practice!.state).toMatchObject({ phase: 'reference', attempts: 0, target: { voicingId: 'g-easy' } });
    expect(h.state.announcement).toBe('Switched to an easier shape: G/D');
    expect(h.state.progress.shapes[0]).toMatchObject({ voicingId: 'g-open', recentStruggles: 1 });
  });

  it('easier shape is a no-op with an explanation when none exists', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'em-open' });
    h.actions.practiceSkipReference();
    const before = h.state.practice;
    await h.actions.practiceManual('easier-shape');
    expect(h.state.practice).toBe(before);
    expect(h.state.announcement).toMatch(/no easier shape for Em/);
  });

  it('closePractice stops audio and clears the session', async () => {
    const h = await unlocked();
    h.actions.openPractice({ voicingId: 'em-open' });
    h.services.audio.stop.mockClear();
    h.actions.closePractice();
    expect(h.state.practice).toBeNull();
    expect(h.services.audio.stop).toHaveBeenCalled();
  });

  it('ignores invalid targets', async () => {
    const h = await setup();
    h.actions.openPractice({ voicingId: 'nope' });
    expect(h.state.practice).toBeNull();
  });
});

describe('practice (microphone)', () => {
  async function notePractice(opts: Parameters<typeof createTestServices>[0] = {}, mic = true) {
    const h = await setup(opts);
    if (mic) await h.actions.updateSettings({ experimentalMic: true });
    h.actions.openPractice({ noteMidi: 45 });
    h.actions.practiceSkipReference();
    return h;
  }

  it('never creates the mic unless the setting is on and the session is a note practice', async () => {
    const off = await notePractice({}, false);
    await off.actions.requestMic();
    expect(off.services.createMic).not.toHaveBeenCalled();

    const chord = await setup();
    await chord.actions.updateSettings({ experimentalMic: true });
    chord.actions.openPractice({ voicingId: 'em-open' });
    await chord.actions.requestMic();
    expect(chord.services.createMic).not.toHaveBeenCalled();

    const none = await setup();
    await none.actions.updateSettings({ experimentalMic: true });
    await none.actions.requestMic();
    expect(none.services.createMic).not.toHaveBeenCalled();
  });

  it('granted → listening; a stable in-tune note during an attempt completes with detected evidence', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    expect(mic.start).toHaveBeenCalledTimes(1);
    expect(h.state.practice!.state.mic).toBe('granted');
    expect(h.state.practice!.micFeedback).toBe('listening');
    h.actions.practiceBeginAttempt();
    for (let t = 0; t <= 250; t += 50) mic.emit(pitched(45, 5), t);
    expect(h.state.practice!.state).toMatchObject({ phase: 'complete', evidence: 'detected' });
    expect(h.state.practice!.micFeedback).toBe('matched');
    expect(h.state.practice!.detectedCents).toBe(5);
    await flush();
    expect(h.state.progress.notes).toEqual([expect.objectContaining({ midi: 45, detectedMatches: 1 })]);
  });

  it('resets the stability gate on BEGIN_ATTEMPT', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    for (let t = 0; t <= 150; t += 50) mic.emit(pitched(45), t); // in tune while still "ready"
    h.actions.practiceBeginAttempt();
    mic.emit(pitched(45), 160);
    mic.emit(pitched(45), 250); // would be ≥200 ms since t=0 without the reset
    expect(h.state.practice!.state.phase).toBe('attempt');
    mic.emit(pitched(45), 340);
    mic.emit(pitched(45), 370);
    expect(h.state.practice!.state.phase).toBe('complete');
  });

  it('a steady wrong note asks to retry, never fails', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    h.actions.practiceBeginAttempt();
    for (let t = 0; t <= 250; t += 50) mic.emit(pitched(47), t);
    expect(h.state.practice!.micFeedback).toBe('retry');
    expect(h.state.practice!.state.phase).toBe('attempt');
  });

  it('mic frames are ignored while the reference plays', async () => {
    const h = await notePractice();
    await h.actions.enableSound();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    h.actions.practiceBeginAttempt();
    h.services.audio.holdPlayback = true;
    const ref = h.actions.practicePlayReference();
    await flush();
    for (let t = 0; t <= 300; t += 50) mic.emit(pitched(45), t);
    expect(h.state.practice!.state.phase).toBe('attempt');
    h.services.audio.finishPlayback();
    await ref;
  });

  it('denial keeps the manual path', async () => {
    const h = await notePractice({ micResult: 'denied' });
    await h.actions.requestMic();
    expect(h.state.practice!.state.mic).toBe('denied');
    expect(h.state.announcement).toMatch(/not allowed/);
    await h.actions.practiceManual('got-it');
    expect(h.state.practice!.state).toMatchObject({ phase: 'complete', evidence: 'self-report' });
  });

  it('unavailable keeps the manual path', async () => {
    const h = await notePractice({ micResult: 'unavailable' });
    await h.actions.requestMic();
    expect(h.state.practice!.state.mic).toBe('unavailable');
    h.actions.practiceBeginAttempt();
    await h.actions.practiceManual('got-it');
    expect(h.state.practice!.state.phase).toBe('complete');
  });

  it('closePractice stops the mic', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    h.actions.closePractice();
    expect(mic.stop).toHaveBeenCalled();
    expect(mic.isActive).toBe(false);
    expect(h.state.practice).toBeNull();
  });

  it('visibility hidden stops playback and the mic; manual path stays', async () => {
    const h = await notePractice();
    await h.actions.enableSound();
    await h.actions.requestMic();
    const mic = h.services.mics[0]!;
    h.services.audio.holdPlayback = true;
    void h.actions.playCurrent();
    await flush();
    h.controller.handleVisibilityHidden();
    expect(mic.stop).toHaveBeenCalled();
    expect(h.state.playing.kind).toBe('none');
    expect(h.state.practice!.state.mic).toBe('unavailable');
    await h.actions.practiceManual('got-it');
    expect(h.state.practice!.state.phase).toBe('complete');
  });

  it('turning the setting off releases the mic', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    await h.actions.updateSettings({ experimentalMic: false });
    expect(h.services.mics[0]!.stop).toHaveBeenCalled();
    expect(h.state.practice!.state.mic).toBe('unavailable');
  });

  it('an adapter that stops itself returns to the manual path', async () => {
    const h = await notePractice();
    await h.actions.requestMic();
    h.services.mics[0]!.endExternally('track-ended');
    expect(h.state.practice!.state.mic).toBe('unavailable');
  });

  it('closing while the permission prompt is open releases the mic when it resolves', async () => {
    const h = await notePractice();
    const mic = new FakeMic();
    let resolveStart: (r: MicStartResult) => void = () => undefined;
    mic.start.mockImplementation(() => new Promise<MicStartResult>((r) => (resolveStart = r)));
    h.services.createMic.mockImplementation(() => mic);
    const pending = h.actions.requestMic();
    expect(h.state.practice!.state.mic).toBe('requesting');
    h.actions.closePractice();
    expect(mic.stop).toHaveBeenCalledTimes(1);
    resolveStart('granted');
    await pending;
    expect(mic.stop).toHaveBeenCalledTimes(2);
    expect(h.state.practice).toBeNull();
  });
});

describe('lessons', () => {
  it('openLesson records seen; completeLesson completes idempotently with self-report and awards the marker', async () => {
    const h = await setup();
    await h.actions.openLesson('d1-first-sound');
    expect(h.state.lesson).toEqual({ id: 'd1-first-sound', stepIndex: 0, choice: null });
    expect(h.state.progress.exercises[0]).toMatchObject({ exerciseId: 'd1-first-sound', seenAt: '2026-01-01T00:00:00.000Z' });
    h.actions.lessonGoTo(99);
    expect(h.state.lesson!.stepIndex).toBe(4);
    h.actions.lessonGoTo(-3);
    expect(h.state.lesson!.stepIndex).toBe(0);
    await h.actions.completeLesson();
    const first = h.state.progress.exercises[0]!;
    expect(first).toMatchObject({ evidence: 'self-report' });
    expect(first.completedAt).not.toBeNull();
    expect(h.state.newMarker).toBe('first-sound');
    h.actions.dismissMarker();
    h.services.tick(5000);
    await h.actions.completeLesson();
    expect(h.state.progress.exercises[0]!.completedAt).toBe(first.completedAt);
    expect(h.state.newMarker).toBeNull();
    h.actions.closeLesson();
    expect(h.state.lesson).toBeNull();
  });

  it('G2: discoveries 3–5 open as places in the world, not scenes (home is chosen at Twin Hearths by playing)', async () => {
    const h = await setup();
    await h.actions.openLesson('d4-home-departure');
    expect(h.state.lesson).toBeNull();
    expect(h.state.route).toBe('world');
    expect(h.state.world.lumen).toEqual({ island: 'hearths', stone: 'em-open' });
    await h.actions.worldCommand({ kind: 'strum', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'g-open', source: 'touch' });
    await h.actions.worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' }); // back to Em: home
    await new Promise((r) => setTimeout(r, 0));
    expect(h.state.world.home).toBe('em-open');
    expect(h.state.progress.exercises.find((e) => e.exerciseId === 'd4-home-departure')).toMatchObject({ evidence: 'self-report' });
  });

  it('lesson 7 needs a saved phrase of at least three shapes; saving one completes it', async () => {
    const h = await setup();
    await h.actions.openLesson('d7-make-a-phrase');
    await h.actions.completeLesson();
    expect(h.state.progress.exercises[0]!.completedAt).toBeNull();
    expect(h.state.announcement).toMatch(/at least 3/);
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('c-open');
    await h.actions.saveDraft();
    expect(h.state.progress.exercises[0]!.completedAt).toBeNull();
    h.actions.addToDraft('g-open');
    await h.actions.saveDraft();
    expect(h.state.progress.exercises[0]).toMatchObject({ evidence: 'self-report' });
    expect(h.state.progress.exercises[0]!.completedAt).not.toBeNull();
    expect(h.state.progress.markers.map((m) => m.id)).toContain('first-phrase');
  });

  it('ignores unknown lessons', async () => {
    const h = await setup();
    await h.actions.openLesson('nope');
    expect(h.state.lesson).toBeNull();
  });
});

describe('dispose', () => {
  it('detaches from the engine and releases the mic', async () => {
    const h = await setup();
    await h.actions.updateSettings({ experimentalMic: true });
    h.actions.openPractice({ noteMidi: 40 });
    await h.actions.requestMic();
    h.controller.dispose();
    expect(h.services.mics[0]!.stop).toHaveBeenCalled();
    const before = h.state;
    h.services.audio.setStatus('ready');
    expect(h.state).toBe(before);
  });
});


describe('announcements', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('an identical message is cleared and re-inserted so screen readers repeat it', async () => {
    const h = await setup();
    vi.useFakeTimers();
    h.actions.addToDraft('em-open');
    expect(h.state.announcement).toBe('Added Em to your sequence');
    h.actions.addToDraft('em-open');
    expect(h.state.announcement).toBe('');
    await vi.advanceTimersByTimeAsync(50);
    expect(h.state.announcement).toBe('Added Em to your sequence');
  });

  it('a newer message cancels a pending re-announcement', async () => {
    const h = await setup();
    vi.useFakeTimers();
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('g-open');
    expect(h.state.announcement).toBe('Added G to your sequence');
    await vi.advanceTimersByTimeAsync(100);
    expect(h.state.announcement).toBe('Added G to your sequence');
  });

  it('dispose cancels a pending re-announcement', async () => {
    const h = await setup();
    vi.useFakeTimers();
    h.actions.addToDraft('em-open');
    h.actions.addToDraft('em-open');
    h.controller.dispose();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.state.announcement).toBe('');
  });
});

describe('pause, resume and interruptions', () => {
  async function playingDraft(ids = ['em-open', 'c-open', 'g-open']) {
    const h = await unlocked();
    for (const id of ids) h.actions.addToDraft(id);
    h.services.audio.holdPlayback = true;
    const ended = h.actions.playDraft();
    await flush();
    return Object.assign(h, { ended });
  }

  it('pausePlayback pauses a progression in place; resumePlayback continues it', async () => {
    const h = await playingDraft();
    h.services.audio.emitBeat(1, 0);
    h.actions.pausePlayback();
    expect(h.services.audio.pause).toHaveBeenCalledTimes(1);
    expect(h.services.audio.stop).not.toHaveBeenCalled();
    expect(h.state.audio.paused).toBe(true);
    expect(h.state.playing).toEqual({ kind: 'progression', entryIndex: 1, beat: 0 });
    expect(h.state.announcement).toBe('Paused');
    h.actions.pausePlayback(); // already paused
    expect(h.services.audio.pause).toHaveBeenCalledTimes(1);
    await h.actions.resumePlayback();
    expect(h.services.audio.resume).toHaveBeenCalledTimes(1);
    expect(h.state.audio.paused).toBe(false);
    expect(h.state.audio.playing).toBe(true);
    expect(h.state.playing.kind).toBe('progression');
    expect(h.state.announcement).toBe('Resumed');
    h.actions.stop();
    await h.ended;
    expect(h.state.playing.kind).toBe('none');
  });

  it('pausePlayback does nothing unless a progression plays', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    void h.actions.playCurrent();
    await flush();
    h.actions.pausePlayback();
    expect(h.services.audio.pause).not.toHaveBeenCalled();
    expect(h.state.playing.kind).toBe('voicing');
  });

  it('a device interruption keeps the progression, marks it paused and says how to resume', async () => {
    const h = await playingDraft();
    h.services.audio.interrupt();
    await flush();
    expect(h.state.playing.kind).toBe('progression');
    expect(h.state.audio.paused).toBe(true);
    expect(h.state.audio.status).toBe('suspended');
    expect(h.state.announcement).toBe(INTERRUPTED_MESSAGE);
    await h.actions.resumePlayback();
    expect(h.services.audio.unlock).toHaveBeenCalledTimes(2); // enableSound + resume gesture
    expect(h.services.audio.unlock.mock.invocationCallOrder[1]!).toBeLessThan(
      h.services.audio.resume.mock.invocationCallOrder[0]!,
    );
    expect(h.state.audio.status).toBe('playing');
    expect(h.state.audio.paused).toBe(false);
    expect(h.state.announcement).toBe('Resumed');
  });

  it('an interrupted one-shot ends and is announced', async () => {
    const h = await unlocked();
    h.services.audio.holdPlayback = true;
    const p = h.actions.playCurrent();
    await flush();
    h.services.audio.interrupt();
    await p;
    expect(h.state.playing.kind).toBe('none');
    expect(h.state.announcement).toBe(INTERRUPTED_MESSAGE);
  });

  it('the app pausing itself is not reported as a device interruption', async () => {
    const h = await playingDraft();
    h.actions.pausePlayback();
    expect(h.state.announcement).toBe('Paused');
  });

  it('resumePlayback with nothing paused just wakes the sound', async () => {
    const h = await unlocked();
    h.services.audio.setStatus('suspended');
    await h.actions.resumePlayback();
    expect(h.state.audio.status).toBe('ready');
    expect(h.services.audio.resume).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 60)); // repeated 'Sound is on.' is re-inserted
    expect(h.state.announcement).toBe('Sound is on.');
  });

  it('resumePlayback explains calmly when the device keeps sound suspended', async () => {
    const h = await playingDraft();
    h.services.audio.interrupt();
    h.services.audio.unlockResult = 'suspended';
    await h.actions.resumePlayback();
    expect(h.services.audio.resume).not.toHaveBeenCalled();
    expect(h.state.audio.paused).toBe(true);
    expect(h.state.playing.kind).toBe('progression');
    expect(h.state.announcement).toMatch(/could not be resumed/);
  });

  it('visibility hidden pauses (does not stop) a progression; resume continues it', async () => {
    const h = await playingDraft();
    h.controller.handleVisibilityHidden();
    expect(h.services.audio.pause).toHaveBeenCalledTimes(1);
    expect(h.services.audio.stop).not.toHaveBeenCalled();
    expect(h.state.playing.kind).toBe('progression');
    expect(h.state.audio.paused).toBe(true);
    expect(h.state.announcement).toBe(BACKGROUND_PAUSED_MESSAGE);
    await h.actions.resumePlayback();
    expect(h.state.audio.paused).toBe(false);
    expect(h.state.announcement).toBe('Resumed');
  });

  it('visibility hidden does not pause twice when the engine already paused', async () => {
    const h = await playingDraft();
    h.services.audio.interrupt();
    h.controller.handleVisibilityHidden();
    expect(h.services.audio.pause).not.toHaveBeenCalled();
    expect(h.state.playing.kind).toBe('progression');
  });

  it('navigating away stops a paused progression', async () => {
    const h = await playingDraft();
    h.actions.pausePlayback();
    h.actions.navigate('library');
    await h.ended;
    expect(h.state.playing.kind).toBe('none');
    expect(h.state.audio.paused).toBe(false);
  });
});

describe('tempo changes while playing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function playingDraft() {
    const h = await unlocked();
    for (const id of ['em-open', 'c-open', 'g-open']) h.actions.addToDraft(id);
    h.services.audio.holdPlayback = true;
    void h.actions.playDraft();
    await flush();
    vi.useFakeTimers();
    return h;
  }

  it('restarts from the current entry at the new tempo after a short debounce', async () => {
    const h = await playingDraft();
    h.services.audio.emitBeat(1, 2);
    await h.actions.setTempo(120);
    expect(h.state.draft.tempo).toBe(120);
    await vi.advanceTimersByTimeAsync(299);
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(2);
    expect(h.services.audio.playProgression).toHaveBeenLastCalledWith(
      [getVoicing('c-open'), getVoicing('g-open')],
      { tempo: 120, beatsPerEntry: [4, 4] },
      expect.any(Object),
    );
    expect(h.state.playing).toEqual({ kind: 'progression', entryIndex: 1, beat: 0 }); // no highlight flash
    h.services.audio.emitBeat(0, 1);
    expect(h.state.playing).toEqual({ kind: 'progression', entryIndex: 1, beat: 1 });
    h.services.audio.emitBeat(1, 3);
    expect(h.state.playing).toEqual({ kind: 'progression', entryIndex: 2, beat: 3 });
  });

  it('coalesces quick changes into one restart with the last tempo', async () => {
    const h = await playingDraft();
    await h.actions.setTempo(100);
    await vi.advanceTimersByTimeAsync(150);
    await h.actions.setTempo(110);
    await vi.advanceTimersByTimeAsync(300);
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(2);
    expect(h.services.audio.playProgression.mock.calls[1]![1]).toEqual({ tempo: 110, beatsPerEntry: [4, 4, 4] });
  });

  it('does not restart when playback stopped before the debounce ended', async () => {
    const h = await playingDraft();
    await h.actions.setTempo(120);
    h.actions.stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(1);
    expect(h.state.playing.kind).toBe('none');
  });

  it('does not start anything when nothing is playing', async () => {
    const h = await unlocked();
    h.actions.addToDraft('em-open');
    vi.useFakeTimers();
    await h.actions.setTempo(120);
    await vi.advanceTimersByTimeAsync(500);
    expect(h.services.audio.playProgression).not.toHaveBeenCalled();
  });

  it('a change while paused is applied when the learner resumes', async () => {
    const h = await playingDraft();
    h.services.audio.emitBeat(2, 1);
    h.actions.pausePlayback();
    await h.actions.setTempo(60);
    await vi.advanceTimersByTimeAsync(500);
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(1);
    expect(h.state.audio.paused).toBe(true);
    await h.actions.resumePlayback();
    expect(h.services.audio.resume).not.toHaveBeenCalled();
    expect(h.services.audio.playProgression).toHaveBeenCalledTimes(2);
    expect(h.services.audio.playProgression).toHaveBeenLastCalledWith(
      [getVoicing('g-open')],
      { tempo: 60, beatsPerEntry: [4] },
      expect.any(Object),
    );
    expect(h.state.audio.paused).toBe(false);
    expect(h.state.playing.kind).toBe('progression');
  });
});

describe('exercise attempts', () => {
  it('opening a discovery counts one attempt each time', async () => {
    const h = await setup();
    await h.actions.openLesson('d1-first-sound');
    expect(h.state.progress.exercises[0]).toMatchObject({ exerciseId: 'd1-first-sound', attempts: 1 });
    h.actions.closeLesson();
    await h.actions.openLesson('d1-first-sound');
    expect(h.state.progress.exercises[0]).toMatchObject({ attempts: 2, seenAt: '2026-01-01T00:00:00.000Z' });
    expect((await h.services.repositories.progress.getExercise('d1-first-sound'))?.attempts).toBe(2);
  });

  it('a failing attempt counter never blocks the lesson', async () => {
    const base = createMemoryRepositories();
    const repositories: Repositories = {
      ...base,
      progress: { ...base.progress, incrementExerciseAttempt: () => Promise.reject(new Error('boom')) },
    };
    const h = await setup({ repositories });
    await h.actions.openLesson('d1-first-sound');
    expect(h.state.lesson?.id).toBe('d1-first-sound');
    expect(h.state.progress.exercises[0]).toMatchObject({ attempts: 0 });
  });
});

describe('catalog version seen', () => {
  it('records the current catalog version on first run', async () => {
    const h = await setup();
    expect(await h.services.repositories.meta.getCatalogVersionSeen()).toBe(CATALOG_VERSION);
  });

  it('does not rewrite an unchanged version', async () => {
    const repositories = createMemoryRepositories();
    await repositories.meta.setCatalogVersionSeen(CATALOG_VERSION);
    const set = vi.spyOn(repositories.meta, 'setCatalogVersionSeen');
    await setup({ repositories });
    expect(set).not.toHaveBeenCalled();
  });

  it('updates an older version', async () => {
    const repositories = createMemoryRepositories();
    await repositories.meta.setCatalogVersionSeen(CATALOG_VERSION - 1);
    await setup({ repositories });
    expect(await repositories.meta.getCatalogVersionSeen()).toBe(CATALOG_VERSION);
  });

  it('storage failures never block startup', async () => {
    const base = createMemoryRepositories();
    const repositories: Repositories = {
      ...base,
      meta: { ...base.meta, getCatalogVersionSeen: () => Promise.reject(new Error('boom')) },
    };
    const h = await setup({ repositories });
    expect(h.state.status).toBe('ready');
  });
});

describe('persistent storage request', () => {
  function withPersist(result: () => Promise<boolean> = () => Promise.resolve(true)) {
    const requestPersistentStorage = vi.fn(result);
    return { requestPersistentStorage };
  }

  it('is never requested at startup; once per session after the first save', async () => {
    const { requestPersistentStorage } = withPersist();
    const services = createTestServices();
    services.requestPersistentStorage = requestPersistentStorage;
    let state = createInitialAppState();
    const controller = createAppController({ getState: () => state, dispatch: (a) => (state = appReducer(state, a)) });
    await controller.attach(services);
    expect(requestPersistentStorage).not.toHaveBeenCalled();
    controller.actions.addToDraft('em-open');
    await controller.actions.saveDraft();
    await controller.actions.saveDraft();
    expect(requestPersistentStorage).toHaveBeenCalledTimes(1);
  });

  it('is requested after a successful import, and a rejection is harmless', async () => {
    const { requestPersistentStorage } = withPersist(() => Promise.reject(new Error('nope')));
    const source = await unlocked();
    source.actions.addToDraft('em-open');
    await source.actions.saveDraft('One');
    const json = source.actions.exportSequences();

    const services = createTestServices();
    services.requestPersistentStorage = requestPersistentStorage;
    let state = createInitialAppState();
    const controller = createAppController({ getState: () => state, dispatch: (a) => (state = appReducer(state, a)) });
    await controller.attach(services);
    const result = await controller.actions.importSequences(json);
    expect(result.imported).toBe(1);
    expect(requestPersistentStorage).toHaveBeenCalledTimes(1);
  });
});
