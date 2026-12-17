import { describe, expect, it } from 'vitest';
import { EXERCISES, getExercise, requireVoicing } from '../../../catalog';
import type { ExerciseProgress } from '../../../persistence/types';
import type { PracticeSuggestion } from '../../../practice/progress';
import {
  adjacentPairs,
  completedAt,
  exerciseStatus,
  fingerMoveText,
  formatDuration,
  fretWord,
  lowestString,
  sharedNotesText,
  STATUS_TEXT,
  OPEN_VERB,
  isOpenStringsStep,
  orderedExercises,
  phrasePalette,
  phraseStepRole,
  prerequisiteTitles,
  sameEntries,
  visibleSuggestions,
  voicingsFor,
} from './journeyModel';

function record(p: Partial<ExerciseProgress> & { exerciseId: string }): ExerciseProgress {
  return { exerciseVersion: 1, attempts: 0, completedAt: null, evidence: null, seenAt: null, ...p };
}

const ex = (id: string) => {
  const e = getExercise(id);
  if (!e) throw new Error(id);
  return e;
};

describe('exerciseStatus / completedAt', () => {
  it('is not started without a record, seen after opening, completed after completion', () => {
    expect(exerciseStatus([], 'd1-first-sound')).toBe('not-started');
    expect(
      exerciseStatus([record({ exerciseId: 'd1-first-sound', seenAt: '2026-01-01T00:00:00Z' })], 'd1-first-sound'),
    ).toBe('seen');
    const done = [record({ exerciseId: 'd1-first-sound', seenAt: 'x', completedAt: '2026-01-02T00:00:00Z' })];
    expect(exerciseStatus(done, 'd1-first-sound')).toBe('completed');
    expect(completedAt(done, 'd1-first-sound')).toBe('2026-01-02T00:00:00Z');
    expect(completedAt(done, 'd2-one-finger')).toBeNull();
  });

  it('counts a completion recorded against an older version', () => {
    const old = [record({ exerciseId: 'd2-one-finger', exerciseVersion: 0, completedAt: '2025-01-01T00:00:00Z' })];
    expect(exerciseStatus(old, 'd2-one-finger')).toBe('completed');
  });
});

describe('formatDuration', () => {
  it('uses seconds unless both ends are whole minutes', () => {
    expect(formatDuration([30, 60])).toBe('30–60 seconds');
    expect(formatDuration([45, 90])).toBe('45–90 seconds');
    expect(formatDuration([60, 120])).toBe('1–2 minutes');
    expect(formatDuration([60, 60])).toBe('1 minute');
    expect(formatDuration([30, 30])).toBe('30 seconds');
  });
});

describe('prerequisites are suggestions only', () => {
  it('maps prerequisite ids to titles', () => {
    expect(prerequisiteTitles(ex('d1-first-sound'))).toEqual([]);
    expect(prerequisiteTitles(ex('d7-make-a-phrase'))).toEqual(['One finger changes everything', 'Home and departure']);
  });

  it('orders the seven discoveries by journey order', () => {
    expect(orderedExercises().map((e) => e.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(orderedExercises([...EXERCISES].reverse())[0]?.id).toBe('d1-first-sound');
  });
});

describe('visibleSuggestions', () => {
  const shape: PracticeSuggestion = { kind: 'shape', id: 'g-open', reason: 'G has felt tricky.' };
  const next: PracticeSuggestion = { kind: 'exercise', id: 'd1-first-sound', reason: 'Next: First sound.' };

  it('keeps everything when nothing is skipped', () => {
    expect(visibleSuggestions([shape, next], new Set(), [])).toEqual([shape, next]);
  });

  it('drops a skipped shape', () => {
    expect(visibleSuggestions([shape, next], new Set(['shape:g-open']), [])).toEqual([next]);
  });

  it('replaces a skipped discovery with the next uncompleted, unskipped one', () => {
    const out = visibleSuggestions([next], new Set(['exercise:d1-first-sound']), []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'exercise', id: 'd2-one-finger' });
    const progress = [record({ exerciseId: 'd2-one-finger', completedAt: 'x' })];
    expect(visibleSuggestions([next], new Set(['exercise:d1-first-sound']), progress)[0]?.id).toBe('d3-new-color');
  });

  it('returns nothing more when every discovery is skipped or completed', () => {
    const skipped = new Set(EXERCISES.map((e) => `exercise:${e.id}`));
    expect(visibleSuggestions([next], skipped, [])).toEqual([]);
  });

  it('never invents a discovery suggestion when none was given (all complete)', () => {
    expect(visibleSuggestions([shape], new Set(), [])).toEqual([shape]);
  });
});

describe('step helpers', () => {
  it('adjacentPairs skips identical neighbours', () => {
    const vs = voicingsFor(['dsus2-open', 'd-open', 'd-open', 'dsus4-open']);
    expect(adjacentPairs(vs).map(([a, b]) => `${a.id}>${b.id}`)).toEqual(['dsus2-open>d-open', 'd-open>dsus4-open']);
  });

  it('voicingsFor drops unknown ids', () => {
    expect(voicingsFor(['em-open', 'nope']).map((v) => v.id)).toEqual(['em-open']);
  });

  it('recognises lesson 1 open-strings step', () => {
    const d1 = ex('d1-first-sound');
    expect(isOpenStringsStep(d1, d1.steps[0]!)).toBe(true);
    expect(isOpenStringsStep(d1, d1.steps[1]!)).toBe(false);
    const d7 = ex('d7-make-a-phrase');
    expect(isOpenStringsStep(d7, d7.steps[2]!)).toBe(false);
  });

  it('assigns phrase roles in lesson 7 only', () => {
    const d7 = ex('d7-make-a-phrase');
    expect(d7.steps.map((_, i) => phraseStepRole(d7, i))).toEqual([null, 'pick', 'save', 'vary', 'play-from-diagrams']);
    const d4 = ex('d4-home-departure');
    expect(d4.steps.map((_, i) => phraseStepRole(d4, i)).every((r) => r === null)).toBe(true);
    expect(phraseStepRole(d7, 99)).toBeNull();
  });

  it('phrase palette is the pick step shapes plus easier shapes', () => {
    const ids = phrasePalette(ex('d7-make-a-phrase')).map((v) => v.id);
    expect(ids).toEqual(['em-open', 'g-open', 'd-open', 'dsus2-open', 'am7-open', 'c-open', 'cmaj7-open', 'g-easy']);
    expect(requireVoicing('g-easy').displayName).toBe('G/D');
  });

  it('sameEntries compares voicings and beats in order', () => {
    const a = [{ key: 'a', voicingId: 'em-open', beats: 4 }];
    expect(sameEntries(a, [{ key: 'b', voicingId: 'em-open', beats: 4 }])).toBe(true);
    expect(sameEntries(a, [{ key: 'a', voicingId: 'em-open', beats: 2 }])).toBe(false);
    expect(sameEntries(a, [])).toBe(false);
  });
});

describe('words for the scene (R3a)', () => {
  const v = (id: string) => requireVoicing(id);
  it('status and open verbs are words, never a lock', () => {
    expect(Object.values(STATUS_TEXT)).toEqual(['Not visited yet', 'Visited', 'Completed']);
    expect(Object.values(OPEN_VERB)).toEqual(['Open', 'Continue', 'Open again']);
    expect(JSON.stringify(STATUS_TEXT)).not.toMatch(/lock/i);
  });

  it('counts finger moves from the domain: Dsus2→D one, D→Dsus4 two, Am→Am7 one, Am→A three', () => {
    expect(fingerMoveText(v('dsus2-open'), v('d-open'))).toBe('1 finger moves');
    expect(fingerMoveText(v('d-open'), v('dsus4-open'))).toBe('2 fingers move');
    expect(fingerMoveText(v('am-open'), v('am7-open'))).toBe('1 finger moves');
    expect(fingerMoveText(v('am-open'), v('a-open'))).toBe('3 fingers move');
  });

  it('names the fret on a string and the lowest sounding string', () => {
    expect([fretWord(v('dsus2-open'), 5), fretWord(v('d-open'), 5), fretWord(v('dsus4-open'), 5)]).toEqual([
      'open',
      'fret 2',
      'fret 3',
    ]);
    expect(fretWord(v('d-open'), 0)).toBe('silent');
    expect(lowestString(v('gb-open'))?.string).toBe(1);
    expect(lowestString(v('dfs-full'))?.string).toBe(0);
    expect(sharedNotesText(v('em-open'), v('g-open'))).toBe('keeps 2 notes');
  });
});
