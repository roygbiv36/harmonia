import { describe, expect, it } from 'vitest';
import {
  MARKER_LABELS,
  journeySummary,
  markersForEvent,
  migrateExerciseProgress,
  suggestPractice,
  type ProgressEvent,
} from './progress';
import { EXERCISES } from '../catalog/lessons';
import type { DiscoveryMarkerId, Exercise } from '../catalog/lessonTypes';
import type { ExerciseProgress, ShapeProgress } from '../persistence/types';

const NONE: ReadonlySet<DiscoveryMarkerId> = new Set();

function shape(voicingId: string, recentStruggles: number, lastPracticedAt: string | null = null): ShapeProgress {
  return { voicingId, attempts: recentStruggles + 1, comfortable: false, recentStruggles, lastPracticedAt };
}

function prog(exerciseId: string, overrides: Partial<ExerciseProgress> = {}): ExerciseProgress {
  return {
    exerciseId,
    exerciseVersion: 1,
    attempts: 1,
    completedAt: null,
    evidence: null,
    seenAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function done(exerciseId: string): ExerciseProgress {
  return prog(exerciseId, { completedAt: '2026-01-02T00:00:00.000Z', evidence: 'self-report' });
}

describe('markersForEvent', () => {
  it('awards first-sound on the first audition only', () => {
    const e: ProgressEvent = { type: 'audition', voicingId: 'em-open' };
    expect(markersForEvent(e, NONE)).toEqual(['first-sound']);
    expect(markersForEvent(e, new Set(['first-sound']))).toEqual([]);
  });

  it('awards first-contrast only when two different voicings are compared', () => {
    expect(markersForEvent({ type: 'compare', aId: 'd-open', bId: 'd-open' }, NONE)).toEqual([]);
    expect(markersForEvent({ type: 'compare', aId: 'dsus2-open', bId: 'd-open' }, NONE)).toEqual(['first-contrast']);
  });

  it('awards first-common-tone-transition at two or more shared pitch classes', () => {
    const t = (shared: number, fromId = 'em-open', toId = 'g-open'): ProgressEvent => ({
      type: 'transition',
      fromId,
      toId,
      sharedPitchClasses: shared,
      movementCount: 2,
    });
    expect(markersForEvent(t(1), NONE)).toEqual([]);
    expect(markersForEvent(t(2), NONE)).toEqual(['first-common-tone-transition']);
    expect(markersForEvent(t(3), NONE)).toEqual(['first-common-tone-transition']);
    // Staying on the same shape is not a transition.
    expect(markersForEvent(t(3, 'em-open', 'em-open'), NONE)).toEqual([]);
  });

  it('awards first-phrase only for phrases of three or more shapes', () => {
    expect(markersForEvent({ type: 'phrase-saved', length: 2 }, NONE)).toEqual([]);
    expect(markersForEvent({ type: 'phrase-saved', length: 3 }, NONE)).toEqual(['first-phrase']);
    expect(markersForEvent({ type: 'phrase-saved', length: 4 }, NONE)).toEqual(['first-phrase']);
  });

  it("awards an exercise's marker on completion, and nothing for exercises without one or unknown ids", () => {
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'd4-home-departure' }, NONE)).toEqual([
      'first-common-tone-transition',
    ]);
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'd3-new-color' }, NONE)).toEqual([]);
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'ghost' }, NONE)).toEqual([]);
  });

  it('supports a custom exercise lookup', () => {
    const fake = { awardsMarker: 'first-phrase' } as Exercise;
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'any' }, NONE, () => fake)).toEqual([
      'first-phrase',
    ]);
  });

  it('is idempotent: replaying any event stream never re-awards a marker', () => {
    const events: ProgressEvent[] = [
      { type: 'audition', voicingId: 'em-open' },
      { type: 'audition', voicingId: 'em-open' },
      { type: 'compare', aId: 'em-open', bId: 'g-open' },
      { type: 'transition', fromId: 'em-open', toId: 'g-open', sharedPitchClasses: 2, movementCount: 2 },
      { type: 'phrase-saved', length: 3 },
      ...EXERCISES.map((e): ProgressEvent => ({ type: 'exercise-complete', exerciseId: e.id })),
    ];
    const awarded = new Set<DiscoveryMarkerId>();
    const log: DiscoveryMarkerId[] = [];
    for (let round = 0; round < 3; round++) {
      for (const e of events) {
        for (const m of markersForEvent(e, awarded)) {
          awarded.add(m);
          log.push(m);
        }
      }
    }
    expect(log).toEqual(['first-sound', 'first-contrast', 'first-common-tone-transition', 'first-phrase']);
    expect(new Set(log).size).toBe(log.length);
  });

  it('awards nothing once every marker is held, whatever the event', () => {
    const all = new Set<DiscoveryMarkerId>(['first-sound', 'first-contrast', 'first-common-tone-transition', 'first-phrase']);
    const events: ProgressEvent[] = [
      { type: 'audition', voicingId: 'g-open' },
      { type: 'compare', aId: 'am-open', bId: 'a-open' },
      { type: 'transition', fromId: 'am-open', toId: 'c-open', sharedPitchClasses: 2, movementCount: 1 },
      { type: 'phrase-saved', length: 4 },
      ...EXERCISES.map((e): ProgressEvent => ({ type: 'exercise-complete', exerciseId: e.id })),
    ];
    for (const e of events) expect(markersForEvent(e, all), JSON.stringify(e)).toEqual([]);
  });

  it('a lesson completion awards nothing when its marker was already earned in Explore', () => {
    const awarded = new Set<DiscoveryMarkerId>(['first-common-tone-transition']);
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'd4-home-departure' }, awarded)).toEqual([]);
    expect(markersForEvent({ type: 'exercise-complete', exerciseId: 'd7-make-a-phrase' }, awarded)).toEqual([
      'first-phrase',
    ]);
  });

  it('ignores degenerate events (empty audition id, non-numeric counts, short phrases)', () => {
    expect(markersForEvent({ type: 'audition', voicingId: '' }, NONE)).toEqual([]);
    expect(markersForEvent({ type: 'phrase-saved', length: 0 }, NONE)).toEqual([]);
    expect(markersForEvent({ type: 'phrase-saved', length: Number.NaN }, NONE)).toEqual([]);
    expect(
      markersForEvent(
        { type: 'transition', fromId: 'a', toId: 'b', sharedPitchClasses: Number.NaN, movementCount: 0 },
        NONE,
      ),
    ).toEqual([]);
  });

  it('a transition awards only the common-tone marker, never first-contrast or first-sound', () => {
    expect(
      markersForEvent(
        { type: 'transition', fromId: 'em-open', toId: 'g-open', sharedPitchClasses: 2, movementCount: 2 },
        NONE,
      ),
    ).toEqual(['first-common-tone-transition']);
  });

  it('does not mutate the awarded set', () => {
    const awarded = new Set<DiscoveryMarkerId>();
    markersForEvent({ type: 'audition', voicingId: 'em-open' }, awarded);
    expect(awarded.size).toBe(0);
  });
});

describe('MARKER_LABELS', () => {
  it('has warm, non-gamified wording for every marker', () => {
    const ids: DiscoveryMarkerId[] = ['first-sound', 'first-contrast', 'first-common-tone-transition', 'first-phrase'];
    expect(Object.keys(MARKER_LABELS).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const { title, description } = MARKER_LABELS[id];
      expect(title.trim().length).toBeGreaterThan(0);
      expect(description.trim().length).toBeGreaterThan(0);
      expect(`${title} ${description}`).not.toMatch(/\b(points?|score|streak|level|unlock|badge|win|xp)\b/i);
      expect(description).not.toMatch(/!/);
    }
  });
});

describe('suggestPractice', () => {
  const now = '2026-03-10T12:00:00.000Z';

  it('suggests only shapes with at least two recent struggles, most struggled first', () => {
    const out = suggestPractice({
      shapes: [shape('g-open', 2, '2026-03-09T10:00:00.000Z'), shape('em-open', 1), shape('a-open', 4, now)],
      exercises: EXERCISES.map((e) => done(e.id)),
      now,
    });
    expect(out.map((s) => [s.kind, s.id])).toEqual([
      ['shape', 'a-open'],
      ['shape', 'g-open'],
    ]);
    expect(out[0]!.reason).toMatch(/^A has felt tricky recently/);
    expect(out[0]!.reason).toMatch(/today/);
    expect(out[1]!.reason).toMatch(/yesterday/);
  });

  it('breaks ties by least recently practised, then by voicing id', () => {
    const out = suggestPractice({
      shapes: [
        shape('d-open', 3, '2026-03-05T00:00:00.000Z'),
        shape('c-open', 3, '2026-03-01T00:00:00.000Z'),
        shape('am-open', 3, '2026-03-05T00:00:00.000Z'),
      ],
      exercises: EXERCISES.map((e) => done(e.id)),
      now,
    });
    expect(out.map((s) => s.id)).toEqual(['c-open', 'am-open', 'd-open']);
    expect(out[0]!.reason).toMatch(/9 days ago/);
  });

  it('caps shape suggestions at three, skips unknown voicings and duplicates', () => {
    const out = suggestPractice({
      shapes: [
        shape('ghost-shape', 9),
        shape('g-open', 5),
        shape('g-open', 5),
        shape('c-open', 4),
        shape('a-open', 3),
        shape('dsus4-open', 2),
      ],
      exercises: [],
      now,
    });
    expect(out.filter((s) => s.kind === 'shape').map((s) => s.id)).toEqual(['g-open', 'c-open', 'a-open']);
  });

  it('suggests the next not-completed exercise by order, after shapes', () => {
    const out = suggestPractice({
      shapes: [shape('g-open', 2)],
      exercises: [done('d1-first-sound'), prog('d2-one-finger'), done('d3-new-color')],
      now,
    });
    expect(out.map((s) => [s.kind, s.id])).toEqual([
      ['shape', 'g-open'],
      ['exercise', 'd2-one-finger'],
    ]);
    expect(out[1]!.reason).toMatch(/One finger changes everything/);
  });

  it('suggests nothing when the journey is complete and nothing is hard', () => {
    expect(suggestPractice({ shapes: [], exercises: EXERCISES.map((e) => done(e.id)), now })).toEqual([]);
  });

  it('is deterministic and does not mutate input', () => {
    const shapes = [shape('g-open', 2), shape('c-open', 2), shape('a-open', 3)];
    const snapshot = JSON.stringify(shapes);
    const a = suggestPractice({ shapes, exercises: [], now });
    const b = suggestPractice({ shapes: [...shapes].reverse(), exercises: [], now });
    expect(a).toEqual(b);
    expect(JSON.stringify(shapes)).toBe(snapshot);
  });

  it('tolerates missing or invalid timestamps', () => {
    const out = suggestPractice({ shapes: [shape('g-open', 2, 'not-a-date')], exercises: [], now: 'also-bad' });
    expect(out[0]!.reason).toBe('G has felt tricky recently. An easier shape or a slower try may help.');
  });

  it('orders a never-practised shape before a dated one at equal struggles', () => {
    const out = suggestPractice({
      shapes: [shape('am-open', 2, '2026-03-01T00:00:00.000Z'), shape('c-open', 2, null)],
      exercises: EXERCISES.map((e) => done(e.id)),
      now,
    });
    expect(out.map((s) => s.id)).toEqual(['c-open', 'am-open']);
  });

  it('counts a completion recorded against an older exercise version as done', () => {
    const out = suggestPractice({
      shapes: [],
      exercises: [{ ...done('d1-first-sound'), exerciseVersion: 0 }],
      now,
    });
    expect(out).toEqual([
      { kind: 'exercise', id: 'd2-one-finger', reason: 'Next discovery when you feel like it: One finger changes everything.' },
    ]);
  });

  it('accepts a custom journey', () => {
    const journey = [{ ...EXERCISES[0]!, id: 'custom', order: 1 }];
    expect(suggestPractice({ shapes: [], exercises: [], now, journey })).toEqual([
      { kind: 'exercise', id: 'custom', reason: 'Next discovery when you feel like it: First sound.' },
    ]);
  });
});

describe('migrateExerciseProgress', () => {
  const v2: Exercise[] = EXERCISES.map((e) => (e.id === 'd2-one-finger' ? { ...e, version: 2 } : e));

  it('keeps completions, attempts and evidence when an exercise version increases', () => {
    const old = [
      prog('d2-one-finger', { attempts: 4, completedAt: '2026-01-05T00:00:00.000Z', evidence: 'self-report' }),
    ];
    const out = migrateExerciseProgress(old, v2);
    expect(out).toEqual([
      {
        exerciseId: 'd2-one-finger',
        exerciseVersion: 2,
        attempts: 4,
        completedAt: '2026-01-05T00:00:00.000Z',
        evidence: 'self-report',
        seenAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(old[0]!.exerciseVersion).toBe(1); // input untouched
  });

  it('keeps in-progress (not completed) records too', () => {
    const out = migrateExerciseProgress([prog('d2-one-finger', { attempts: 2 })], v2);
    expect(out[0]).toMatchObject({ exerciseVersion: 2, attempts: 2, completedAt: null });
  });

  it('never deletes progress for unknown exercise ids and leaves it untouched', () => {
    const orphan = done('retired-exercise');
    const out = migrateExerciseProgress([orphan, done('d1-first-sound')], v2);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(orphan);
  });

  it('leaves current or newer records as they are', () => {
    const current = done('d1-first-sound');
    const newer = prog('d3-new-color', { exerciseVersion: 5 });
    const out = migrateExerciseProgress([current, newer], EXERCISES);
    expect(out[0]).toBe(current);
    expect(out[1]).toBe(newer);
  });

  it('preserves detected evidence and the original completion time across several version bumps', () => {
    const v3: Exercise[] = EXERCISES.map((e) => (e.id === 'd5-open-question' ? { ...e, version: 3 } : e));
    const old = prog('d5-open-question', {
      attempts: 9,
      completedAt: '2025-12-01T08:00:00.000Z',
      evidence: 'detected',
    });
    expect(migrateExerciseProgress([old], v3)).toEqual([{ ...old, exerciseVersion: 3 }]);
  });

  it('keeps every record, including duplicates, in input order', () => {
    const input = [done('ghost'), prog('d2-one-finger'), done('d2-one-finger')];
    const out = migrateExerciseProgress(input, v2);
    expect(out.map((p) => [p.exerciseId, p.exerciseVersion, p.completedAt !== null])).toEqual([
      ['ghost', 1, true],
      ['d2-one-finger', 2, false],
      ['d2-one-finger', 2, true],
    ]);
  });

  it('is idempotent', () => {
    const input = [prog('d2-one-finger', { completedAt: '2026-01-05T00:00:00.000Z' }), done('ghost')];
    const once = migrateExerciseProgress(input, v2);
    expect(migrateExerciseProgress(once, v2)).toEqual(once);
  });

  it('migrated progress still counts as completed in the journey summary', () => {
    const out = migrateExerciseProgress([done('d2-one-finger')], v2);
    expect(journeySummary(v2, out)).toEqual({ total: 7, completed: 1, nextId: 'd1-first-sound' });
  });
});

describe('journeySummary', () => {
  it('reports nothing done for a fresh learner', () => {
    expect(journeySummary(EXERCISES, [])).toEqual({ total: 7, completed: 0, nextId: 'd1-first-sound' });
  });

  it('counts each exercise once and ignores unknown ids and incomplete records', () => {
    const progress = [
      done('d1-first-sound'),
      done('d1-first-sound'),
      done('ghost'),
      prog('d2-one-finger'),
      done('d4-home-departure'),
    ];
    expect(journeySummary(EXERCISES, progress)).toEqual({ total: 7, completed: 2, nextId: 'd2-one-finger' });
  });

  it('returns null nextId when everything is complete', () => {
    expect(journeySummary(EXERCISES, EXERCISES.map((e) => done(e.id)))).toEqual({
      total: 7,
      completed: 7,
      nextId: null,
    });
  });

  it('picks the next by order, not by array position', () => {
    const shuffled = [...EXERCISES].reverse();
    expect(journeySummary(shuffled, [done('d1-first-sound')]).nextId).toBe('d2-one-finger');
  });
});
