import { describe, expect, it } from 'vitest';
import { EXERCISES, getExercise, requireVoicing } from '../../../catalog';
import type { ExerciseProgress } from '../../../persistence/types';
import type { PracticeSuggestion } from '../../../practice/progress';
import { bassNote, soundingNotes } from '../../../domain';
import {
  BASS_SEMITONE_UNITS,
  adjacentPairs,
  bassStoneY,
  sentences,
  stepText,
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
  it('adjacentPairs skips identical neighbors', () => {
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

describe('bass stones (Bass motion): height is the actual lowest sounding pitch', () => {
  const ids = ['g-open', 'gb-open', 'dfs-full', 'dfs-partial', 'em-open'];
  const bassMidi = (id: string) => bassNote(soundingNotes(requireVoicing(id)))!.midi;

  it('reads the bass notes from the domain: B2 (G/B) > G2 (G) > F♯2 (D/F♯) > E2 (Em)', () => {
    expect(bassMidi('gb-open')).toBe(47);
    expect(bassMidi('g-open')).toBe(43);
    expect(bassMidi('dfs-full')).toBe(42);
    expect(bassMidi('dfs-partial')).toBe(42);
    expect(bassMidi('em-open')).toBe(40);
  });

  it('orders the stones top to bottom exactly as their bass pitches go high to low', () => {
    const byHeight = [...ids].sort((a, b) => bassStoneY(requireVoicing(a)) - bassStoneY(requireVoicing(b)));
    const byPitch = [...ids].sort((a, b) => bassMidi(b) - bassMidi(a));
    expect(byHeight).toEqual(byPitch);
    // G/B above G above D/F# above Em, strictly (same pitch → same height).
    const y = (id: string) => bassStoneY(requireVoicing(id));
    expect(y('gb-open')).toBeLessThan(y('g-open'));
    expect(y('g-open')).toBeLessThan(y('dfs-full'));
    expect(y('dfs-full')).toBeLessThan(y('em-open'));
    expect(y('dfs-partial')).toBe(y('dfs-full'));
  });

  it('spaces the stones in proportion to the interval (one semitone = one fixed step)', () => {
    for (const a of ids)
      for (const b of ids)
        expect(bassStoneY(requireVoicing(a)) - bassStoneY(requireVoicing(b))).toBe(
          (bassMidi(b) - bassMidi(a)) * BASS_SEMITONE_UNITS,
        );
  });
});

describe('stepText: a short cue up front, the lesson prompt unchanged behind "More"', () => {
  it('splits sentences without breaking chord names or parentheses', () => {
    expect(sentences('Now listen to E minor (Em). It uses the same six strings.')).toEqual([
      'Now listen to E minor (Em).',
      'It uses the same six strings.',
    ]);
    expect(sentences('Another path: G, then D/F#, then Em. This time.')).toEqual([
      'Another path: G, then D/F#, then Em.',
      'This time.',
    ]);
  });

  it('never rewords a musical claim: cue + more is the prompt, except a fact-free cue whose more is the whole prompt', () => {
    for (const e of EXERCISES)
      e.steps.forEach((step, i) => {
        const { cue, more } = stepText(e, i);
        const joined = [cue, more].filter(Boolean).join(' ');
        if (joined === step.prompt) return;
        if (step.kind === 'choose' && cue === '') {
          // The question is the choice group's legend; the rest is the lesson's own words.
          expect(step.prompt.endsWith(more ?? '')).toBe(true);
          return;
        }
        // A shorter, fact-free cue: no digits, no note or chord names; the lesson's prompt is kept whole behind it.
        expect(more).toBe(step.prompt);
        expect(cue).not.toMatch(/\d|\b[A-G](m|7|sus|#|♯|\b)/);
      });
  });

  it('keeps cues short enough to lead a step on a phone', () => {
    for (const e of EXERCISES) e.steps.forEach((_, i) => expect(stepText(e, i).cue.length).toBeLessThanOrEqual(140));
  });
});
