import { describe, expect, it } from 'vitest';
import { createSequence } from '../domain/sequence';
import { DEFAULT_SETTINGS } from '../persistence/defaults';
import { appReducer, createInitialAppState, effectiveReducedMotion, HISTORY_LIMIT, idlePracticeSession, INITIAL_AUDIO_SNAPSHOT } from './reducer';
import {
  canAudition,
  computeNeighbors,
  selectCurrentVoicing,
  selectDraftEntries,
  selectPreviousVoicing,
  sharedPitchClasses,
} from './selectors';
import { getVoicing, requireVoicing } from '../catalog';

const draft = createSequence({ id: 'd', name: '', now: '2026-01-01T00:00:00.000Z', catalogVersion: 1 });

function loaded() {
  return appReducer(createInitialAppState(), {
    type: 'LOADED',
    settings: { ...DEFAULT_SETTINGS },
    storageMode: 'persistent',
    savedSequences: [],
    progress: { exercises: [], shapes: [], markers: [], notes: [] },
    draft,
    audio: INITIAL_AUDIO_SNAPSHOT,
  });
}

describe('initial state', () => {
  it('is the world with Em, loading, nothing playing, no practice', () => {
    const s = createInitialAppState();
    expect(s).toMatchObject({
      status: 'loading',
      route: 'world',
      currentId: 'em-open',
      previousId: null,
      history: [],
      practice: null,
      lesson: null,
      newMarker: null,
      playing: { kind: 'none', entryIndex: null, beat: null },
      orientation: 'portrait',
      update: 'none',
    });
    expect(s.draft.entries).toEqual([]);
  });

  it('respects the OS reduced-motion preference and orientation', () => {
    const s = createInitialAppState({ systemReducedMotion: true, orientation: 'landscape' });
    expect(s.reducedMotion).toBe(true);
    expect(s.orientation).toBe('landscape');
  });
});

describe('appReducer', () => {
  it('LOADED sets ready, storage mode and data', () => {
    const s = loaded();
    expect(s.status).toBe('ready');
    expect(s.storageMode).toBe('persistent');
    expect(s.draft).toBe(draft);
  });

  it('SELECT / BACK maintain history and previousId', () => {
    let s = loaded();
    s = appReducer(s, { type: 'SELECT', id: 'g-open' });
    s = appReducer(s, { type: 'SELECT', id: 'c-open' });
    expect(s).toMatchObject({ currentId: 'c-open', previousId: 'g-open', history: ['em-open', 'g-open'] });
    s = appReducer(s, { type: 'BACK' });
    expect(s).toMatchObject({ currentId: 'g-open', previousId: 'c-open', history: ['em-open'] });
  });

  it('SELECT of the current voicing does not push history; unknown ids are ignored', () => {
    const s = loaded();
    expect(appReducer(s, { type: 'SELECT', id: 'em-open' })).toBe(s);
    expect(appReducer(s, { type: 'SELECT', id: 'nope' })).toBe(s);
    expect(appReducer(s, { type: 'BACK' })).toBe(s);
  });

  it('caps history', () => {
    let s = loaded();
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) {
      s = appReducer(s, { type: 'SELECT', id: i % 2 ? 'em-open' : 'g-open' });
    }
    expect(s.history).toHaveLength(HISTORY_LIMIT);
  });

  it('PLAY_BEAT only applies during progression playback', () => {
    let s = loaded();
    expect(appReducer(s, { type: 'PLAY_BEAT', entryIndex: 1, beat: 0 })).toBe(s);
    s = appReducer(s, { type: 'PLAYING', kind: 'progression' });
    s = appReducer(s, { type: 'PLAY_BEAT', entryIndex: 1, beat: 3 });
    expect(s.playing).toEqual({ kind: 'progression', entryIndex: 1, beat: 3 });
    s = appReducer(s, { type: 'PLAYING_DONE' });
    expect(s.playing.kind).toBe('none');
  });

  it('SET_DRAFT drops a selected key that no longer exists', () => {
    let s = loaded();
    const withEntry = { ...draft, entries: [{ key: 'k', voicingId: 'em-open', beats: 4 }] };
    s = appReducer(s, { type: 'SET_DRAFT', draft: withEntry, selectedEntryKey: 'k' });
    expect(s.selectedEntryKey).toBe('k');
    s = appReducer(s, { type: 'SET_DRAFT', draft });
    expect(s.selectedEntryKey).toBeNull();
  });

  it('SETTINGS / SYSTEM_REDUCED_MOTION compute the effective value', () => {
    let s = loaded();
    s = appReducer(s, { type: 'SYSTEM_REDUCED_MOTION', value: true });
    expect(s.reducedMotion).toBe(true);
    s = appReducer(s, { type: 'SETTINGS', settings: { ...s.settings, reducedMotion: false } });
    expect(s.reducedMotion).toBe(false);
    expect(effectiveReducedMotion({ ...DEFAULT_SETTINGS, reducedMotion: null }, true)).toBe(true);
  });

  it('MARKER_AWARDED is idempotent and sets newMarker', () => {
    let s = loaded();
    s = appReducer(s, { type: 'MARKER_AWARDED', marker: { id: 'first-sound', awardedAt: 'x' } });
    expect(s.newMarker).toBe('first-sound');
    s = appReducer(s, { type: 'DISMISS_MARKER' });
    const again = appReducer(s, { type: 'MARKER_AWARDED', marker: { id: 'first-sound', awardedAt: 'y' } });
    expect(again).toBe(s);
  });

  it('queues Moments one at a time: a second marker waits until the first is dismissed', () => {
    let s = loaded();
    s = appReducer(s, { type: 'MARKER_AWARDED', marker: { id: 'first-sound', awardedAt: 'x' } });
    s = appReducer(s, { type: 'MARKER_AWARDED', marker: { id: 'first-contrast', awardedAt: 'y' } });
    expect(s.newMarker).toBe('first-sound');
    expect(s.pendingMarkers).toEqual(['first-contrast']);
    expect(s.progress.markers.map((m) => m.id)).toEqual(['first-sound', 'first-contrast']);
    s = appReducer(s, { type: 'DISMISS_MARKER' });
    expect(s.newMarker).toBe('first-contrast');
    expect(s.pendingMarkers).toEqual([]);
    s = appReducer(s, { type: 'DISMISS_MARKER' });
    expect(s.newMarker).toBeNull();
  });

  it('PRACTICE_EVENT drives the practice machine and EXIT closes the session', () => {
    let s = appReducer(loaded(), { type: 'PRACTICE_OPEN', session: idlePracticeSession() });
    s = appReducer(s, {
      type: 'PRACTICE_EVENT',
      event: { type: 'START', target: { voicingId: 'g-open', fromVoicingId: 'em-open' }, playReference: false },
    });
    expect(s.practice).toMatchObject({ voicingId: 'g-open', fromVoicingId: 'em-open', noteMidi: null });
    expect(s.practice!.state.phase).toBe('ready');
    const same = appReducer(s, { type: 'PRACTICE_EVENT', event: { type: 'REFERENCE_DONE' } });
    expect(same).toBe(s);
    const ignored = appReducer(s, { type: 'PRACTICE_EVENT', event: { type: 'START', target: { noteMidi: 40 }, playReference: true } });
    expect(ignored).toBe(s); // START from ready is ignored by the machine
    s = appReducer(s, { type: 'PRACTICE_EVENT', event: { type: 'EXIT' } });
    expect(s.practice).toBeNull();
  });

  it('LESSON_* open, clamp steps, choose and close', () => {
    let s = appReducer(loaded(), { type: 'LESSON_OPEN', id: 'd1-first-sound' });
    s = appReducer(s, { type: 'LESSON_STEP', stepIndex: 2.7 });
    expect(s.lesson!.stepIndex).toBe(2);
    s = appReducer(s, { type: 'LESSON_CHOICE', choice: 'em-open' });
    expect(s.lesson!.choice).toBe('em-open');
    s = appReducer(s, { type: 'LESSON_CLOSE' });
    expect(s.lesson).toBeNull();
    expect(appReducer(s, { type: 'LESSON_OPEN', id: 'nope' })).toBe(s);
  });

  it('PROGRESS_* upsert records', () => {
    let s = loaded();
    const rec = { voicingId: 'em-open', attempts: 1, comfortable: false, recentStruggles: 1, lastPracticedAt: null };
    s = appReducer(s, { type: 'PROGRESS_SHAPE', record: rec });
    s = appReducer(s, { type: 'PROGRESS_SHAPE', record: { ...rec, attempts: 2 } });
    expect(s.progress.shapes).toEqual([{ ...rec, attempts: 2 }]);
  });

  it('UPDATE_* track a waiting app update; reload-needed is not downgraded to ready', () => {
    let s = loaded();
    expect(s.update).toBe('none');
    s = appReducer(s, { type: 'UPDATE_READY' });
    expect(s.update).toBe('ready');
    expect(appReducer(s, { type: 'UPDATE_READY' })).toBe(s);
    s = appReducer(s, { type: 'UPDATE_RELOAD_NEEDED' });
    expect(s.update).toBe('reload-needed');
    expect(appReducer(s, { type: 'UPDATE_READY' }).update).toBe('reload-needed');
    s = appReducer(s, { type: 'UPDATE_DISMISS' });
    expect(s.update).toBe('none');
  });
});

describe('selectors', () => {
  it('current / previous voicing', () => {
    expect(selectCurrentVoicing({ currentId: 'g-open' }).id).toBe('g-open');
    expect(selectCurrentVoicing({ currentId: 'missing' }).id).toBe('em-open');
    expect(selectPreviousVoicing({ previousId: null })).toBeNull();
    expect(selectPreviousVoicing({ previousId: 'c-open' })!.id).toBe('c-open');
  });

  it('draft entries resolve voicings and skip unknown ids', () => {
    const d = {
      ...draft,
      entries: [
        { key: 'a', voicingId: 'em-open', beats: 4 },
        { key: 'b', voicingId: 'gone', beats: 4 },
      ],
    };
    expect(selectDraftEntries({ draft: d })).toEqual([{ key: 'a', voicing: getVoicing('em-open'), beats: 4 }]);
  });

  it('neighbors use settings filters and offer exclusions and easier shapes', () => {
    const em = requireVoicing('em-open');
    const view = computeNeighbors(em, DEFAULT_SETTINGS);
    expect(view.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(view.suggestions.length).toBeLessThanOrEqual(5);
    expect(view.suggestions.every((s) => s.voicing.id !== 'em-open')).toBe(true);
    const strict = computeNeighbors(em, { ...DEFAULT_SETTINGS, maxFingers: 1 });
    expect(strict.excluded.length).toBeGreaterThan(view.excluded.length);
    expect(strict.excluded[0]!.reasons.length).toBeGreaterThan(0);
    expect(computeNeighbors(requireVoicing('g-open'), DEFAULT_SETTINGS).easier[0]!.id).toBe('g-easy');
  });

  it('shared pitch classes and audition gating', () => {
    expect(sharedPitchClasses(requireVoicing('em-open'), requireVoicing('g-open'))).toEqual([7, 11]);
    const s = loaded();
    expect(canAudition(s)).toBe(false);
    expect(canAudition({ ...s, audio: { ...s.audio, status: 'ready' } })).toBe(true);
    expect(canAudition({ audio: { ...s.audio, status: 'ready' }, settings: { ...s.settings, muted: true } })).toBe(false);
  });
});
