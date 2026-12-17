import { describe, expect, it } from 'vitest';
import { lessonWarnings, validateLessons } from './validateLessons';
import { EXERCISES } from './lessons';
import { VOICINGS } from './voicings';
import type { Exercise } from './lessonTypes';

function base(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'x1',
    version: 1,
    order: 1,
    title: 'Test',
    objective: 'Objective',
    prerequisiteSuggestions: [],
    referenceVoicingIds: ['em-open'],
    steps: [{ kind: 'listen', prompt: 'Listen.', voicingIds: ['em-open'] }],
    successMode: 'self-report',
    hints: ['A hint.'],
    easierAlternatives: [],
    completionEvidence: 'Got it.',
    durationSeconds: [30, 60],
    ...overrides,
  };
}

function messages(exercises: Exercise[]): string[] {
  return validateLessons(exercises, VOICINGS).map((i) => `${i.path}: ${i.message}`);
}

describe('validateLessons', () => {
  it('accepts the real journey', () => {
    expect(validateLessons(EXERCISES, VOICINGS)).toEqual([]);
  });

  it('accepts a minimal valid fixture', () => {
    expect(messages([base()])).toEqual([]);
  });

  it('rejects duplicate ids', () => {
    const out = messages([base(), base({ order: 2 })]);
    expect(out.some((m) => m.includes('Duplicate exercise id'))).toBe(true);
  });

  it('rejects empty ids', () => {
    expect(messages([base({ id: ' ' })]).some((m) => m.includes('id must not be empty'))).toBe(true);
  });

  it('rejects non-contiguous, duplicate or zero-based orders', () => {
    expect(messages([base(), base({ id: 'x2', order: 3 })]).some((m) => m.startsWith('exercises.order'))).toBe(true);
    expect(messages([base(), base({ id: 'x2', order: 1 })]).some((m) => m.startsWith('exercises.order'))).toBe(true);
    expect(messages([base({ order: 0 })]).some((m) => m.startsWith('exercises.order'))).toBe(true);
    expect(messages([base({ id: 'x2', order: 2 }), base({ order: 1 })])).toEqual([]);
  });

  it('rejects versions that are not integers ≥ 1', () => {
    for (const version of [0, -1, 1.5, Number.NaN]) {
      expect(messages([base({ version })]).some((m) => m.includes('.version')), String(version)).toBe(true);
    }
  });

  it('rejects unknown voicing ids in references, steps and easier alternatives', () => {
    expect(messages([base({ referenceVoicingIds: ['zz'] })])).toEqual([
      "x1.referenceVoicingIds[0]: Unknown voicing id 'zz'",
    ]);
    expect(messages([base({ easierAlternatives: ['em-open', 'zz'] })])).toEqual([
      "x1.easierAlternatives[1]: Unknown voicing id 'zz'",
    ]);
    expect(
      messages([base({ steps: [{ kind: 'listen', prompt: 'Listen.', voicingIds: ['em-open', 'qq'] }] })]),
    ).toEqual(["x1.steps[0].voicingIds[1]: Unknown voicing id 'qq'"]);
  });

  it('rejects unknown or self prerequisites', () => {
    expect(messages([base({ prerequisiteSuggestions: ['ghost'] })])).toEqual([
      "x1.prerequisiteSuggestions[0]: Unknown prerequisite exercise 'ghost'",
    ]);
    expect(messages([base({ prerequisiteSuggestions: ['x1'] })])[0]).toMatch(/cannot suggest itself/);
    expect(messages([base({ prerequisiteSuggestions: ['x2'] }), base({ id: 'x2', order: 2 })])).toEqual([]);
  });

  it('rejects durations outside 30–120 or with min > max', () => {
    expect(messages([base({ durationSeconds: [20, 60] })])).toHaveLength(1);
    expect(messages([base({ durationSeconds: [30, 121] })])).toHaveLength(1);
    expect(messages([base({ durationSeconds: [90, 60] })])[0]).toMatch(/exceeds max/);
    expect(messages([base({ durationSeconds: [30, 120] })])).toEqual([]);
  });

  it('requires at least one step', () => {
    expect(messages([base({ steps: [] })])).toEqual(['x1.steps: An exercise needs at least one step']);
  });

  it('rejects focusString outside 0..5 or non-integer', () => {
    for (const focusString of [-1, 6, 2.5]) {
      const out = messages([
        base({ steps: [{ kind: 'listen', prompt: 'Listen.', voicingIds: ['em-open'], focusString }] }),
      ]);
      expect(out.some((m) => m.includes('focusString')), String(focusString)).toBe(true);
    }
    for (const focusString of [0, 5]) {
      expect(
        messages([base({ steps: [{ kind: 'listen', prompt: 'Listen.', voicingIds: ['em-open'], focusString }] })]),
      ).toEqual([]);
    }
  });

  it('rejects empty prompts and empty text fields', () => {
    expect(messages([base({ steps: [{ kind: 'imitate', prompt: '   ', voicingIds: [] }] })])).toEqual([
      'x1.steps[0].prompt: Step prompt must not be empty',
    ]);
    expect(messages([base({ objective: '' })])).toEqual(['x1.objective: objective must not be empty']);
    expect(messages([base({ title: '' })])).toEqual(['x1.title: title must not be empty']);
    expect(messages([base({ completionEvidence: '' })])).toEqual([
      'x1.completionEvidence: completionEvidence must not be empty',
    ]);
    expect(messages([base({ hints: [''] })])).toEqual(['x1.hints[0]: hint must not be empty']);
  });

  it('requires listen steps to play something and compare steps to contrast two different voicings', () => {
    expect(messages([base({ steps: [{ kind: 'listen', prompt: 'Listen.', voicingIds: [] }] })])).toHaveLength(1);
    expect(
      messages([base({ steps: [{ kind: 'compare', prompt: 'Compare.', voicingIds: ['em-open', 'em-open'] }] })]),
    ).toHaveLength(1);
    expect(
      messages([base({ steps: [{ kind: 'compare', prompt: 'Compare.', voicingIds: ['em-open', 'g-open'] }] })]),
    ).toEqual([]);
    expect(messages([base({ steps: [{ kind: 'imitate', prompt: 'Strum open strings.', voicingIds: [] }] })])).toEqual(
      [],
    );
  });

  it('requires a matching step for choice and phrase-saved success modes', () => {
    expect(messages([base({ successMode: 'choice' })])[0]).toMatch(/'choose' step/);
    expect(messages([base({ successMode: 'phrase-saved' })])[0]).toMatch(/'apply' step/);
  });

  it('rejects the same marker on two exercises', () => {
    const out = messages([
      base({ awardsMarker: 'first-sound' }),
      base({ id: 'x2', order: 2, awardsMarker: 'first-sound' }),
    ]);
    expect(out).toEqual(["x2.awardsMarker: Marker 'first-sound' is already awarded by 'x1'"]);
  });

  it('detects a broken copy of the real journey', () => {
    const broken = EXERCISES.map((e) => ({ ...e }));
    broken[2] = { ...broken[2]!, referenceVoicingIds: ['dsus2-002200'] };
    broken[5] = { ...broken[5]!, order: 9 };
    const out = validateLessons(broken, VOICINGS);
    expect(out.map((i) => i.path)).toEqual(['d3-new-color.referenceVoicingIds[0]', 'exercises.order']);
  });

  it('validates against the voicing list passed in, not a global', () => {
    expect(validateLessons([base()], []).map((i) => i.path)).toEqual([
      'x1.referenceVoicingIds[0]',
      'x1.steps[0].voicingIds[0]',
    ]);
  });
});

describe('lessonWarnings', () => {
  it('flags every real lesson that offers an unverified partial shape as an easier alternative', () => {
    const expected = EXERCISES.flatMap((ex) =>
      ex.easierAlternatives
        .map((id, i) => ({ id, path: `${ex.id}.easierAlternatives[${i}]` }))
        .filter(({ id }) => {
          const v = VOICINGS.find((x) => x.id === id);
          return v !== undefined && v.tags.includes('partial') && !v.physicallyVerified;
        })
        .map(({ path }) => path),
    );
    const out = lessonWarnings(EXERCISES, VOICINGS);
    expect(out.map((w) => w.path)).toEqual(expected);
    expect(out).toContainEqual({
      path: 'd6-bass-motion.easierAlternatives[0]',
      message: expect.stringMatching(/'dfs-partial' is a partial shape not yet checked on a real guitar/),
    });
  });

  it('does not flag unverified non-partial alternatives, verified partial ones or unknown ids', () => {
    const verified = VOICINGS.map((v) => (v.id === 'dfs-partial' ? { ...v, physicallyVerified: true } : v));
    expect(lessonWarnings([base({ easierAlternatives: ['dfs-partial'] })], verified)).toEqual([]);
    expect(lessonWarnings([base({ easierAlternatives: ['em-open', 'nope'] })], VOICINGS)).toEqual([]);
  });

  it('never affects validateLessons (warnings are not errors)', () => {
    expect(validateLessons([base({ easierAlternatives: ['dfs-partial'] })], VOICINGS)).toEqual([]);
  });
});

describe('d6 D/F# copy', () => {
  const d6 = EXERCISES.find((e) => e.id === 'd6-bass-motion')!;

  it('does not imply either D/F# shape was checked on a real guitar', () => {
    const dfs = VOICINGS.filter((v) => v.displayName === 'D/F#');
    expect(dfs.every((v) => !v.physicallyVerified)).toBe(true);
    expect(d6.hints).toContain('Neither D/F# shape has been checked on a real guitar by a player yet; if one feels awkward, skip it.');
  });

  it('points to the easier shape shown in the lesson instead of a non-existent "Easier shape" button', () => {
    const text = d6.steps.map((s) => s.prompt).join(' ');
    expect(text).not.toMatch(/"Easier shape"/);
    expect(text).toMatch(/try the easier three-finger shape shown below, which also leaves out the thinnest string/);
  });
});
