import {
  DISCOVERY_MARKER_IDS,
  isDiscoveryMarker,
  isExerciseProgress,
  isIsoDateTime,
  isNoteExerciseProgress,
  isSequenceRecord,
  isShapeProgress,
  salvageExerciseProgress,
  salvageNoteExerciseProgress,
  salvageShapeProgress,
  copySequence,
  sequenceProblems,
  sequenceWriteProblems,
} from './records';
import { makeSequence } from './testing/repositoryContract';

const AT = '2026-05-01T12:00:00.000Z';

describe('isIsoDateTime', () => {
  it.each([AT, '2026-05-01T12:00Z', '2026-05-01T12:00:00+02:00', '2026-05-01T12:00:00.123456Z'])('accepts %s', (s) => {
    expect(isIsoDateTime(s)).toBe(true);
  });
  it.each([
    '',
    'yesterday',
    '2026-05-01',
    '2026-13-45T99:99:00Z',
    '05/01/2026 12:00',
    1714564800000,
    null,
    // Impossible calendar dates that Date.parse silently rolls over.
    '2026-02-29T00:00:00Z',
    '2026-02-31T00:00:00.000Z',
    '2026-04-31T10:00:00Z',
    '2026-05-01T24:00:00Z',
    '2026-05-01T12:00:00+25:00',
  ])(
    'rejects %j',
    (s) => {
      expect(isIsoDateTime(s)).toBe(false);
    },
  );
});

describe('isIsoDateTime leap years', () => {
  it('accepts 29 February only in leap years', () => {
    expect(isIsoDateTime('2028-02-29T00:00:00Z')).toBe(true);
    expect(isIsoDateTime('2000-02-29T00:00:00Z')).toBe(true);
    expect(isIsoDateTime('2100-02-29T00:00:00Z')).toBe(false);
  });
});

describe('sequenceWriteProblems / copySequence', () => {
  it('flags duplicate entry keys for writes while reads stay structural', () => {
    const seq = makeSequence('a', AT, ['em-open', 'g-open']);
    const dup = { ...seq, entries: seq.entries.map((e) => ({ ...e, key: 'same' })) };
    expect(isSequenceRecord(dup)).toBe(true);
    expect(sequenceWriteProblems(dup)).toEqual(['entries[1].key "same" is a duplicate']);
    expect(sequenceWriteProblems(seq)).toEqual([]);
    expect(sequenceWriteProblems(null)).toEqual(['not an object']);
  });

  it('copies only known fields, preserving entry order', () => {
    const seq = makeSequence('a', AT, ['d-open', 'dsus4-open', 'd-open']);
    const noisy = { ...seq, junk: 1, entries: seq.entries.map((e) => ({ ...e, extra: true })) };
    const copy = copySequence(noisy);
    expect(copy).toEqual(seq);
    expect(copy).not.toHaveProperty('junk');
    expect(copy.entries[0]).not.toHaveProperty('extra');
    expect(copy.entries).not.toBe(noisy.entries);
  });
});

describe('isSequenceRecord', () => {
  it('accepts a valid sequence (extra fields allowed for forward compatibility)', () => {
    expect(isSequenceRecord(makeSequence('a', AT))).toBe(true);
    expect(isSequenceRecord({ ...makeSequence('a', AT), future: true })).toBe(true);
    expect(isSequenceRecord({ ...makeSequence('a', AT), entries: [] })).toBe(true);
  });

  it.each([
    ['null', null],
    ['array', []],
    ['empty id', { ...makeSequence('a', AT), id: '' }],
    ['numeric name', { ...makeSequence('a', AT), name: 3 }],
    ['entries not array', { ...makeSequence('a', AT), entries: {} }],
    ['string tempo', { ...makeSequence('a', AT), tempo: '80' }],
    ['bad createdAt', { ...makeSequence('a', AT), createdAt: 'now' }],
    ['missing updatedAt', { ...makeSequence('a', AT), updatedAt: undefined }],
    ['catalogVersion string', { ...makeSequence('a', AT), catalogVersion: '1' }],
    ['entry missing key', { ...makeSequence('a', AT), entries: [{ voicingId: 'em-open', beats: 4 }] }],
    ['entry zero beats', { ...makeSequence('a', AT), entries: [{ key: 'k', voicingId: 'em-open', beats: 0 }] }],
    ['entry fractional beats', { ...makeSequence('a', AT), entries: [{ key: 'k', voicingId: 'em-open', beats: 1.5 }] }],
    ['entry not object', { ...makeSequence('a', AT), entries: ['em-open'] }],
  ])('rejects %s', (_label, raw) => {
    expect(isSequenceRecord(raw)).toBe(false);
    expect(sequenceProblems(raw).length).toBeGreaterThan(0);
  });

  it('describes problems with paths', () => {
    const problems = sequenceProblems({ ...makeSequence('a', AT), entries: [{ key: 'k', voicingId: '', beats: -1 }] });
    expect(problems).toEqual(['entries[0].voicingId must be a non-empty string', 'entries[0].beats must be a positive integer']);
  });
});

describe('progress validators', () => {
  const exercise = { exerciseId: 'lesson-1', exerciseVersion: 1, attempts: 0, completedAt: null, evidence: null, seenAt: AT };
  it('isExerciseProgress', () => {
    expect(isExerciseProgress(exercise)).toBe(true);
    expect(isExerciseProgress({ ...exercise, completedAt: AT, evidence: 'detected' })).toBe(true);
    expect(isExerciseProgress({ ...exercise, evidence: 'heard' })).toBe(false);
    expect(isExerciseProgress({ ...exercise, attempts: -1 })).toBe(false);
    expect(isExerciseProgress({ ...exercise, completedAt: 'done' })).toBe(false);
    expect(isExerciseProgress({ ...exercise, seenAt: undefined })).toBe(false);
    expect(isExerciseProgress({ ...exercise, exerciseVersion: '1' })).toBe(false);
  });

  const shape = { voicingId: 'em-open', attempts: 2, comfortable: true, recentStruggles: 1, lastPracticedAt: AT };
  it('isShapeProgress', () => {
    expect(isShapeProgress(shape)).toBe(true);
    expect(isShapeProgress({ ...shape, lastPracticedAt: null })).toBe(true);
    expect(isShapeProgress({ ...shape, comfortable: 'yes' })).toBe(false);
    expect(isShapeProgress({ ...shape, recentStruggles: 0.5 })).toBe(false);
    expect(isShapeProgress({ ...shape, voicingId: 5 })).toBe(false);
  });

  it('isNoteExerciseProgress', () => {
    expect(isNoteExerciseProgress({ midi: 40, detectedMatches: 1, lastMatchedAt: AT })).toBe(true);
    expect(isNoteExerciseProgress({ midi: 128, detectedMatches: 1, lastMatchedAt: AT })).toBe(false);
    expect(isNoteExerciseProgress({ midi: 40, detectedMatches: 1 })).toBe(false);
  });

  it('isDiscoveryMarker accepts only known ids', () => {
    expect(DISCOVERY_MARKER_IDS).toEqual(['first-sound', 'first-contrast', 'first-common-tone-transition', 'first-phrase']);
    expect(isDiscoveryMarker({ id: 'first-phrase', awardedAt: AT })).toBe(true);
    expect(isDiscoveryMarker({ id: 'most-taps', awardedAt: AT })).toBe(false);
    expect(isDiscoveryMarker({ id: 'toString', awardedAt: AT })).toBe(false);
    expect(isDiscoveryMarker({ id: 'first-phrase' })).toBe(false);
  });
});

describe('salvage helpers', () => {
  it('keep valid fields and reset invalid ones', () => {
    expect(salvageExerciseProgress({ exerciseVersion: 3, attempts: 'x', completedAt: AT, evidence: 'nope' }, 'e', 2)).toEqual({
      exerciseId: 'e',
      exerciseVersion: 3,
      attempts: 0,
      completedAt: AT,
      evidence: null,
      seenAt: null,
    });
    expect(salvageExerciseProgress('garbage', 'e', 2).exerciseVersion).toBe(2);
    expect(salvageShapeProgress({ attempts: 4, comfortable: 'y' }, 'v')).toEqual({
      voicingId: 'v',
      attempts: 4,
      comfortable: false,
      recentStruggles: 0,
      lastPracticedAt: null,
    });
    expect(salvageNoteExerciseProgress(null, 52)).toEqual({ midi: 52, detectedMatches: 0, lastMatchedAt: null });
  });
});
