import { exportSequencesJson, parseSequencesJson } from './transfer';
import { makeSequence } from './testing/repositoryContract';

const AT = '2026-06-01T08:00:00.000Z';

describe('exportSequencesJson / parseSequencesJson', () => {
  it('round-trips sequences, preserving voicing order and duplicates', () => {
    const seqs = [makeSequence('a', AT, ['g-open', 'gb-open', 'em-open', 'g-open']), makeSequence('b', AT, [])];
    const text = exportSequencesJson(seqs, 3);
    expect(JSON.parse(text)).toMatchObject({ format: 'harmonia-sequences', version: 1, catalogVersion: 3 });
    expect(parseSequencesJson(text)).toEqual({ sequences: seqs, errors: [] });
  });

  it.each([
    ['invalid JSON', '{not json', /not valid JSON/],
    ['empty string', '', /not valid JSON/],
    ['a JSON array', '[]', /not a Harmonia sequences file/],
    ['wrong format', JSON.stringify({ format: 'other', version: 1, sequences: [] }), /not a Harmonia/],
    ['JSON null', 'null', /not a Harmonia/],
    ['newer version', JSON.stringify({ format: 'harmonia-sequences', version: 2, sequences: [] }), /newer version/],
    ['bad version', JSON.stringify({ format: 'harmonia-sequences', version: 'one', sequences: [] }), /Unsupported/],
    ['missing list', JSON.stringify({ format: 'harmonia-sequences', version: 1, catalogVersion: 1 }), /list of sequences/],
  ])('reports %s without throwing', (_label, text, message) => {
    const result = parseSequencesJson(text);
    expect(result.sequences).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(message);
  });

  it('skips individual bad or duplicate sequences with a message and keeps the rest', () => {
    const good = makeSequence('good', AT);
    const text = JSON.stringify({
      format: 'harmonia-sequences',
      version: 1,
      catalogVersion: 1,
      sequences: [good, { ...makeSequence('bad', AT), name: 'Broken', tempo: 'fast' }, 7, { ...good, name: 'Copy' }],
    });
    const result = parseSequencesJson(text);
    expect(result.sequences).toEqual([good]);
    expect(result.errors).toHaveLength(3);
    expect(result.errors[0]).toMatch(/Sequence 2 "Broken" was skipped: tempo must be a number/);
    expect(result.errors[1]).toMatch(/Sequence 3 was skipped: not an object/);
    expect(result.errors[2]).toMatch(/duplicate id "good"/);
  });

  it('notes a missing envelope catalogVersion but still imports valid sequences', () => {
    const text = JSON.stringify({ format: 'harmonia-sequences', version: 1, sequences: [makeSequence('a', AT)] });
    const result = parseSequencesJson(text);
    expect(result.sequences).toHaveLength(1);
    expect(result.errors[0]).toMatch(/catalogVersion/);
  });

  it('skips sequences with duplicate entry keys and strips unknown fields from imports', () => {
    const good = makeSequence('good', AT, ['c-open', 'g-open']);
    const dupKeys = { ...makeSequence('dup', AT, ['em-open', 'em-open']), name: 'Dup' };
    dupKeys.entries[1]!.key = dupKeys.entries[0]!.key;
    const noisy = { ...good, injected: 'x'.repeat(100), entries: good.entries.map((e) => ({ ...e, extra: 1 })) };
    const text = JSON.stringify({ format: 'harmonia-sequences', version: 1, catalogVersion: 1, sequences: [noisy, dupKeys] });
    const result = parseSequencesJson(text);
    expect(result.sequences).toEqual([good]);
    expect(result.sequences[0]).not.toHaveProperty('injected');
    expect(result.sequences[0]?.entries[0]).not.toHaveProperty('extra');
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/Sequence 2 "Dup" was skipped: .*duplicate/);
  });

  it('never throws on non-string input at runtime', () => {
    expect(() => parseSequencesJson(undefined as unknown as string)).not.toThrow();
    expect(parseSequencesJson(undefined as unknown as string).sequences).toEqual([]);
  });
});
