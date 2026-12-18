/**
 * Shared behavioural suite run against every Repositories implementation (IndexedDB + memory).
 * Test-only; imported from *.test.ts files.
 */
import type { Mock } from 'vitest';
import type { Sequence } from '../../domain/types';
import { DEFAULT_SETTINGS } from '../defaults';
import { STORES, type StoreName } from '../migrations';
import type { Repositories, StorageMode } from '../types';

export interface RepositoryHarness {
  repos: Repositories;
  /** Simulates an app reload: new repositories over the same underlying storage. */
  reopen(): Promise<Repositories>;
  /** Writes a raw value straight into a store, bypassing validation (corruption injection). */
  inject(store: StoreName, key: IDBValidKey, raw: unknown): Promise<void>;
  /** Reads the raw stored value, bypassing validation. */
  peek(store: StoreName, key: IDBValidKey): Promise<unknown>;
  /** Warn function given to the repositories. */
  warn: Mock;
  dispose(): Promise<void>;
}

/** Builds a valid sequence fixture. */
export function makeSequence(id: string, updatedAt: string, voicingIds: string[] = ['em-open', 'g-open']): Sequence {
  return {
    id,
    name: `Phrase ${id}`,
    entries: voicingIds.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
    tempo: 80,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    catalogVersion: 1,
  };
}

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-02T10:00:00.000Z';
const T3 = '2026-03-03T10:00:00.000Z';

/** Registers the shared suite under `describe(label)`. */
export function defineRepositoryContract(
  label: string,
  expectedMode: StorageMode,
  makeHarness: () => Promise<RepositoryHarness>,
): void {
  describe(`Repositories contract: ${label}`, () => {
    let h: RepositoryHarness;
    beforeEach(async () => {
      h = await makeHarness();
    });
    afterEach(async () => {
      await h.dispose();
    });

    it(`reports mode '${expectedMode}'`, () => {
      expect(h.repos.mode).toBe(expectedMode);
    });

    describe('settings', () => {
      it('returns defaults on a fresh store', async () => {
        expect(await h.repos.settings.get()).toEqual(DEFAULT_SETTINGS);
      });

      it('updates, merges and persists across reopen', async () => {
        const updated = await h.repos.settings.update({ volume: 0.3, handedness: 'left' });
        expect(updated).toEqual({ ...DEFAULT_SETTINGS, volume: 0.3, handedness: 'left' });
        await h.repos.settings.update({ tempo: 100 });
        const reopened = await h.reopen();
        expect(await reopened.settings.get()).toEqual({ ...DEFAULT_SETTINGS, volume: 0.3, handedness: 'left', tempo: 100 });
      });

      it('sanitises patches: clamps ranges, ignores wrong types, keeps previous values', async () => {
        await h.repos.settings.update({ volume: 0.4, maxFingers: 2 });
        const next = await h.repos.settings.update({
          volume: 5,
          tempo: 10,
          maxFingers: 'four' as unknown as number,
          muted: 'yes' as unknown as boolean,
        });
        expect(next.volume).toBe(1);
        expect(next.tempo).toBe(40);
        expect(next.maxFingers).toBe(2);
        expect(next.muted).toBe(false);
      });

      it('sanitises a corrupt stored settings record on read without rewriting it', async () => {
        const raw = { volume: 'loud', tempo: 500, handedness: 'both', futureFlag: 1 };
        await h.inject(STORES.settings, 'app', raw);
        expect(await h.repos.settings.get()).toEqual({ ...DEFAULT_SETTINGS, tempo: 160 });
        expect(await h.peek(STORES.settings, 'app')).toEqual(raw);
      });

      it('keeps unknown keys from newer builds when updating', async () => {
        await h.inject(STORES.settings, 'app', { ...DEFAULT_SETTINGS, futureFlag: 'keep' });
        await h.repos.settings.update({ muted: true });
        expect(await h.peek(STORES.settings, 'app')).toMatchObject({ futureFlag: 'keep', muted: true });
      });
    });

    describe('sequences', () => {
      it('saves, gets and removes', async () => {
        const seq = makeSequence('a', T1);
        await h.repos.sequences.save(seq);
        expect(await h.repos.sequences.get('a')).toEqual(seq);
        expect(await h.repos.sequences.get('missing')).toBeNull();
        await h.repos.sequences.remove('a');
        expect(await h.repos.sequences.get('a')).toBeNull();
        await expect(h.repos.sequences.remove('a')).resolves.toBeUndefined();
      });

      it('lists newest updatedAt first with a deterministic id tie-break', async () => {
        await h.repos.sequences.save(makeSequence('old', T1));
        await h.repos.sequences.save(makeSequence('new', T3));
        await h.repos.sequences.save(makeSequence('mid-b', T2));
        await h.repos.sequences.save(makeSequence('mid-a', T2));
        expect((await h.repos.sequences.list()).map((s) => s.id)).toEqual(['new', 'mid-a', 'mid-b', 'old']);
      });

      it('overwrites on save with the same id', async () => {
        await h.repos.sequences.save(makeSequence('a', T1, ['em-open']));
        await h.repos.sequences.save({ ...makeSequence('a', T2, ['d-open']), name: 'Renamed' });
        const list = await h.repos.sequences.list();
        expect(list).toHaveLength(1);
        expect(list[0]?.name).toBe('Renamed');
      });

      it('preserves voicing identity and order (incl. duplicates) through save → reopen → reload', async () => {
        const order = ['dsus2-open', 'd-open', 'dsus4-open', 'd-open', 'em-open'];
        const seq = makeSequence('phrase', T1, order);
        seq.entries[1]!.beats = 2;
        await h.repos.sequences.save(seq);
        const reopened = await h.reopen();
        const loaded = await reopened.sequences.get('phrase');
        expect(loaded?.entries.map((e) => e.voicingId)).toEqual(order);
        expect(loaded?.entries.map((e) => e.key)).toEqual(seq.entries.map((e) => e.key));
        expect(loaded?.entries[1]?.beats).toBe(2);
        expect((await reopened.sequences.list())[0]).toEqual(seq);
      });

      it('returns copies: mutating results does not change storage', async () => {
        await h.repos.sequences.save(makeSequence('a', T1));
        const loaded = await h.repos.sequences.get('a');
        loaded!.entries.push({ key: 'x', voicingId: 'c-open', beats: 4 });
        expect((await h.repos.sequences.get('a'))?.entries).toHaveLength(2);
      });

      it('rejects sequences with duplicate entry keys, but still lists stored ones', async () => {
        const seq = makeSequence('dup', T1, ['em-open', 'em-open']);
        seq.entries[1]!.key = seq.entries[0]!.key;
        await expect(h.repos.sequences.save(seq)).rejects.toThrow(/duplicate/);
        expect(await h.peek(STORES.sequences, 'dup')).toBeUndefined();
        await h.inject(STORES.sequences, 'dup', seq);
        expect(await h.repos.sequences.get('dup')).toEqual(seq);
      });

      it('rejects non-string ids identically in every implementation', async () => {
        await expect(h.repos.sequences.get(undefined as never)).rejects.toThrow(TypeError);
        await expect(h.repos.sequences.remove(7 as never)).rejects.toThrow(TypeError);
        await expect(h.repos.progress.getExercise(null as never)).rejects.toThrow(TypeError);
        await expect(h.repos.progress.getShape('')).rejects.toThrow(TypeError);
      });

      it('rejects structurally invalid sequences instead of storing them', async () => {
        const bad = { ...makeSequence('bad', T1), entries: [{ key: 'k', voicingId: 'em-open', beats: 0 }] };
        await expect(h.repos.sequences.save(bad)).rejects.toThrow(/beats/);
        expect(await h.peek(STORES.sequences, 'bad')).toBeUndefined();
      });
    });

    describe('exercise progress', () => {
      it('records seen once and keeps the first seenAt', async () => {
        const first = await h.repos.progress.recordExerciseSeen('lesson-1', 1, T1);
        expect(first).toEqual({ exerciseId: 'lesson-1', exerciseVersion: 1, attempts: 0, completedAt: null, evidence: null, seenAt: T1 });
        const again = await h.repos.progress.recordExerciseSeen('lesson-1', 1, T2);
        expect(again.seenAt).toBe(T1);
      });

      it('counts attempts', async () => {
        await h.repos.progress.incrementExerciseAttempt('lesson-2', 1);
        const p = await h.repos.progress.incrementExerciseAttempt('lesson-2', 1);
        expect(p.attempts).toBe(2);
        expect(p.completedAt).toBeNull();
      });

      it('completion is idempotent: the first completedAt is kept', async () => {
        const first = await h.repos.progress.completeExercise('lesson-1', 1, 'self-report', T1);
        const second = await h.repos.progress.completeExercise('lesson-1', 1, 'self-report', T2);
        expect(first.completedAt).toBe(T1);
        expect(second.completedAt).toBe(T1);
        expect(second.seenAt).toBe(T1);
        expect(await h.repos.progress.listExercises()).toHaveLength(1);
      });

      it('evidence upgrades self-report → detected but never downgrades', async () => {
        await h.repos.progress.completeExercise('lesson-1', 1, 'self-report', T1);
        const up = await h.repos.progress.completeExercise('lesson-1', 1, 'detected', T2);
        expect(up.evidence).toBe('detected');
        expect(up.completedAt).toBe(T1);
        const down = await h.repos.progress.completeExercise('lesson-1', 1, 'self-report', T3);
        expect(down.evidence).toBe('detected');
        expect((await h.repos.progress.getExercise('lesson-1'))?.evidence).toBe('detected');
      });

      it('a version bump keeps prior completion and records the new version (never lowers it)', async () => {
        await h.repos.progress.incrementExerciseAttempt('lesson-3', 1);
        await h.repos.progress.completeExercise('lesson-3', 1, 'self-report', T1);
        const bumped = await h.repos.progress.recordExerciseSeen('lesson-3', 2, T2);
        expect(bumped).toMatchObject({ exerciseVersion: 2, completedAt: T1, evidence: 'self-report', attempts: 1 });
        const recompleted = await h.repos.progress.completeExercise('lesson-3', 2, 'self-report', T3);
        expect(recompleted.completedAt).toBe(T1);
        const stale = await h.repos.progress.incrementExerciseAttempt('lesson-3', 1);
        expect(stale.exerciseVersion).toBe(2);
      });

      it('lists exercises sorted by id and persists across reopen', async () => {
        await h.repos.progress.recordExerciseSeen('lesson-b', 1, T1);
        await h.repos.progress.completeExercise('lesson-a', 1, 'detected', T2);
        const reopened = await h.reopen();
        expect((await reopened.progress.listExercises()).map((p) => p.exerciseId)).toEqual(['lesson-a', 'lesson-b']);
        expect(await reopened.progress.getExercise('nope')).toBeNull();
      });

      it('serialises concurrent completions without losing updates', async () => {
        await Promise.all([
          h.repos.progress.incrementExerciseAttempt('lesson-c', 1),
          h.repos.progress.incrementExerciseAttempt('lesson-c', 1),
          h.repos.progress.completeExercise('lesson-c', 1, 'self-report', T2),
          h.repos.progress.completeExercise('lesson-c', 1, 'detected', T3),
        ]);
        expect(await h.repos.progress.getExercise('lesson-c')).toMatchObject({ attempts: 2, completedAt: T2, evidence: 'detected' });
      });

      it('rejects invalid arguments without writing', async () => {
        await expect(h.repos.progress.completeExercise('', 1, 'self-report', T1)).rejects.toThrow();
        await expect(h.repos.progress.completeExercise('x', 1, 'heard' as never, T1)).rejects.toThrow();
        await expect(h.repos.progress.completeExercise('x', 1, 'self-report', 'yesterday')).rejects.toThrow();
        expect(await h.repos.progress.listExercises()).toEqual([]);
      });
    });

    describe('shape progress', () => {
      it('got-it marks comfortable; struggles increment (cap 5) and decay; attempts always count', async () => {
        const first = await h.repos.progress.recordShapeOutcome('em-open', 'try-again', T1);
        expect(first).toEqual({ voicingId: 'em-open', attempts: 1, comfortable: false, recentStruggles: 1, lastPracticedAt: T1 });
        for (let i = 0; i < 6; i++) await h.repos.progress.recordShapeOutcome('em-open', 'easier-shape', T2);
        expect((await h.repos.progress.getShape('em-open'))?.recentStruggles).toBe(5);
        const got = await h.repos.progress.recordShapeOutcome('em-open', 'got-it', T3);
        expect(got).toEqual({ voicingId: 'em-open', attempts: 8, comfortable: true, recentStruggles: 4, lastPracticedAt: T3 });
      });

      it('got-it on a fresh shape never goes below zero struggles; comfortable survives try-again', async () => {
        const got = await h.repos.progress.recordShapeOutcome('d-open', 'got-it', T1);
        expect(got.recentStruggles).toBe(0);
        const retry = await h.repos.progress.recordShapeOutcome('d-open', 'try-again', T2);
        expect(retry).toMatchObject({ comfortable: true, recentStruggles: 1, attempts: 2 });
        expect((await h.repos.progress.listShapes()).map((s) => s.voicingId)).toEqual(['d-open']);
        expect(await h.repos.progress.getShape('nope')).toBeNull();
      });

      it('serialises concurrent outcomes for one shape without losing attempts', async () => {
        await Promise.all([
          h.repos.progress.recordShapeOutcome('c-open', 'try-again', T1),
          h.repos.progress.recordShapeOutcome('c-open', 'easier-shape', T1),
          h.repos.progress.recordShapeOutcome('c-open', 'try-again', T1),
        ]);
        expect(await h.repos.progress.getShape('c-open')).toMatchObject({ attempts: 3, recentStruggles: 3 });
      });

      it('rejects unknown outcomes and bad timestamps without writing', async () => {
        await expect(h.repos.progress.recordShapeOutcome('c-open', 'nailed-it' as never, T1)).rejects.toThrow();
        await expect(h.repos.progress.recordShapeOutcome('c-open', 'got-it', 'today')).rejects.toThrow();
        expect(await h.repos.progress.listShapes()).toEqual([]);
      });
    });

    describe('note exercises', () => {
      it('counts detected matches per MIDI note, sorted by pitch', async () => {
        await h.repos.progress.recordNoteMatch(64, T1);
        await h.repos.progress.recordNoteMatch(40, T1);
        const again = await h.repos.progress.recordNoteMatch(64, T2);
        expect(again).toEqual({ midi: 64, detectedMatches: 2, lastMatchedAt: T2 });
        expect((await h.repos.progress.listNoteExercises()).map((n) => n.midi)).toEqual([40, 64]);
        await expect(h.repos.progress.recordNoteMatch(40.5, T1)).rejects.toThrow();
      });
    });

    describe('discovery markers', () => {
      it('awards each marker exactly once and keeps the first timestamp', async () => {
        expect(await h.repos.progress.awardMarker('first-sound', T1)).toBe(true);
        expect(await h.repos.progress.awardMarker('first-sound', T2)).toBe(false);
        expect(await h.repos.progress.awardMarker('first-contrast', T2)).toBe(true);
        const reopened = await h.reopen();
        expect(await reopened.progress.awardMarker('first-contrast', T3)).toBe(false);
        expect(await reopened.progress.listMarkers()).toEqual([
          { id: 'first-sound', awardedAt: T1 },
          { id: 'first-contrast', awardedAt: T2 },
        ]);
      });

      it('concurrent awards of the same marker yield exactly one true', async () => {
        const results = await Promise.all([1, 2, 3].map(() => h.repos.progress.awardMarker('first-phrase', T1)));
        expect(results.filter(Boolean)).toHaveLength(1);
      });

      it('rejects unknown marker ids', async () => {
        await expect(h.repos.progress.awardMarker('most-taps' as never, T1)).rejects.toThrow();
      });
    });

    describe('corrupt records', () => {
      it('skips a corrupt sequence in list/get, warns once, and never deletes it', async () => {
        const corrupt = { id: 'broken', name: 42, entries: 'nope' };
        await h.inject(STORES.sequences, 'broken', corrupt);
        await h.repos.sequences.save(makeSequence('good', T1));
        expect((await h.repos.sequences.list()).map((s) => s.id)).toEqual(['good']);
        expect(await h.repos.sequences.get('broken')).toBeNull();
        expect(await h.repos.sequences.list()).toHaveLength(1);
        expect(h.warn).toHaveBeenCalledTimes(1);
        expect(await h.peek(STORES.sequences, 'broken')).toEqual(corrupt);
      });

      it('skips corrupt progress records while valid ones still load', async () => {
        await h.inject(STORES.exerciseProgress, 'bad', { exerciseId: 'bad', attempts: 'many' });
        await h.inject(STORES.shapeProgress, 'bad-shape', { voicingId: 'bad-shape', comfortable: 'sure' });
        await h.inject(STORES.noteProgress, 41, { midi: 41, detectedMatches: -3 });
        await h.inject(STORES.markers, 'first-sound', { id: 'first-sound', awardedAt: 'long ago' });
        await h.repos.progress.completeExercise('good', 1, 'self-report', T1);
        await h.repos.progress.recordShapeOutcome('em-open', 'got-it', T1);
        await h.repos.progress.recordNoteMatch(40, T1);
        await h.repos.progress.awardMarker('first-contrast', T1);

        expect((await h.repos.progress.listExercises()).map((p) => p.exerciseId)).toEqual(['good']);
        expect(await h.repos.progress.getExercise('bad')).toBeNull();
        expect((await h.repos.progress.listShapes()).map((s) => s.voicingId)).toEqual(['em-open']);
        expect((await h.repos.progress.listNoteExercises()).map((n) => n.midi)).toEqual([40]);
        expect((await h.repos.progress.listMarkers()).map((m) => m.id)).toEqual(['first-contrast']);
        expect(h.warn).toHaveBeenCalledTimes(4);
        expect(await h.peek(STORES.exerciseProgress, 'bad')).toEqual({ exerciseId: 'bad', attempts: 'many' });
      });

      it('a corrupt marker still counts as awarded and is left untouched', async () => {
        const raw = { id: 'first-sound', awardedAt: 12 };
        await h.inject(STORES.markers, 'first-sound', raw);
        expect(await h.repos.progress.awardMarker('first-sound', T1)).toBe(false);
        expect(await h.peek(STORES.markers, 'first-sound')).toEqual(raw);
      });

      it('writing to a corrupt progress key repairs it from its valid fields', async () => {
        await h.inject(STORES.exerciseProgress, 'lesson-1', {
          exerciseId: 'lesson-1',
          exerciseVersion: 1,
          attempts: 'oops',
          completedAt: T1,
          evidence: 'self-report',
          seenAt: null,
        });
        const repaired = await h.repos.progress.completeExercise('lesson-1', 1, 'detected', T3);
        expect(repaired).toEqual({
          exerciseId: 'lesson-1',
          exerciseVersion: 1,
          attempts: 0,
          completedAt: T1,
          evidence: 'detected',
          seenAt: T3,
        });
        expect(await h.repos.progress.getExercise('lesson-1')).toEqual(repaired);
      });
    });

    describe('world', () => {
      it('is null on a fresh store, saves, overwrites and persists across reopen', async () => {
        expect(await h.repos.world.get()).toBeNull();
        await h.repos.world.save({ version: 1, lumen: { island: 'arch', stone: null } });
        await h.repos.world.save({ version: 1, lumen: { island: 'moss', stone: 'em-open' } });
        const reopened = await h.reopen();
        expect(await reopened.world.get()).toEqual({ version: 1, lumen: { island: 'moss', stone: 'em-open' } });
      });

      it('rejects a record without a numeric version, and skips a corrupt stored one (left in place)', async () => {
        await expect(h.repos.world.save({ nope: true } as unknown as { version: number })).rejects.toThrow(TypeError);
        await h.inject(STORES.world, 'world', 'garbage');
        expect(await h.repos.world.get()).toBeNull();
        expect(h.warn).toHaveBeenCalledTimes(1);
        expect(await h.peek(STORES.world, 'world')).toBe('garbage');
      });
    });

    describe('meta', () => {
      it('catalog version seen is null on a fresh store', async () => {
        expect(await h.repos.meta.getCatalogVersionSeen()).toBeNull();
      });

      it('records the catalog version seen, overwrites it and persists across reopen', async () => {
        await h.repos.meta.setCatalogVersionSeen(1);
        expect(await h.repos.meta.getCatalogVersionSeen()).toBe(1);
        await h.repos.meta.setCatalogVersionSeen(3);
        const reopened = await h.reopen();
        expect(await reopened.meta.getCatalogVersionSeen()).toBe(3);
        expect(await h.peek(STORES.meta, 'catalogVersionSeen')).toBe(3);
      });

      it('rejects invalid catalog versions without writing', async () => {
        await h.repos.meta.setCatalogVersionSeen(2);
        for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '4' as unknown as number]) {
          await expect(h.repos.meta.setCatalogVersionSeen(bad)).rejects.toThrow(TypeError);
        }
        expect(await h.repos.meta.getCatalogVersionSeen()).toBe(2);
      });

      it('treats a corrupt stored value as unknown (null), warns once and leaves it in place', async () => {
        await h.inject(STORES.meta, 'catalogVersionSeen', 'three');
        expect(await h.repos.meta.getCatalogVersionSeen()).toBeNull();
        expect(await h.repos.meta.getCatalogVersionSeen()).toBeNull();
        expect(h.warn).toHaveBeenCalledTimes(1);
        expect(await h.peek(STORES.meta, 'catalogVersionSeen')).toBe('three');
      });

      it('does not disturb the stored schema version', async () => {
        const before = await h.peek(STORES.meta, 'schemaVersion');
        await h.repos.meta.setCatalogVersionSeen(5);
        expect(await h.peek(STORES.meta, 'schemaVersion')).toBe(before);
      });
    });
  });
}
