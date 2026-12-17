import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_SEQUENCES,
  SEQUENCE_MAX_ENTRIES,
  SEQUENCE_NAME_MAX,
  exportSequencesJson,
  parseSequencesJson,
  truncateName,
} from './transfer';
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

function envelope(sequences: unknown[]): string {
  return JSON.stringify({ format: 'harmonia-sequences', version: 1, catalogVersion: 1, sequences });
}

describe('import size limits', () => {
  it('exposes the agreed limits', () => {
    expect(IMPORT_MAX_BYTES).toBe(1_000_000);
    expect(IMPORT_MAX_SEQUENCES).toBe(200);
    expect(SEQUENCE_MAX_ENTRIES).toBe(64);
    expect(SEQUENCE_NAME_MAX).toBe(80);
  });

  it('rejects text over IMPORT_MAX_BYTES with one plain message, before parsing', () => {
    const big = envelope([{ ...makeSequence('a', AT), name: 'x'.repeat(IMPORT_MAX_BYTES) }]);
    const parse = vi.spyOn(JSON, 'parse');
    const result = parseSequencesJson(big);
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    expect(result.sequences).toEqual([]);
    expect(result.errors).toEqual(['This file is too large to import (the limit is 1 MB).']);
  });

  it('measures the limit in UTF-8 bytes, not characters', () => {
    // 400 000 three-byte characters = 1.2 MB in UTF-8 but only 400 000 UTF-16 units.
    const wide = envelope([{ ...makeSequence('a', AT), name: '\u266f'.repeat(400_000) }]);
    expect(wide.length).toBeLessThan(IMPORT_MAX_BYTES);
    expect(parseSequencesJson(wide).errors[0]).toMatch(/too large/);
    // Four-byte characters (surrogate pairs): 300 000 × 4 bytes = 1.2 MB in 600 000 units.
    const emoji = envelope([{ ...makeSequence('a', AT), name: '\u{1F3B8}'.repeat(300_000) }]);
    expect(emoji.length).toBeLessThan(IMPORT_MAX_BYTES);
    expect(parseSequencesJson(emoji).errors[0]).toMatch(/too large/);
  });

  it('accepts a file just under the byte limit', () => {
    const base = envelope([{ ...makeSequence('a', AT), name: '' }]);
    const padded = base.replace('{"format"', `${' '.repeat(IMPORT_MAX_BYTES - base.length)}{"format"`);
    expect(padded.length).toBe(IMPORT_MAX_BYTES);
    const result = parseSequencesJson(padded);
    expect(result.errors).toEqual([]);
    expect(result.sequences).toHaveLength(1);
  });

  it('reads only the first IMPORT_MAX_SEQUENCES sequences and summarises the rest in one message', () => {
    const seqs = Array.from({ length: 1000 }, (_, i) => makeSequence(`s${i}`, AT, []));
    const result = parseSequencesJson(envelope(seqs));
    expect(result.sequences).toHaveLength(IMPORT_MAX_SEQUENCES);
    expect(result.sequences.map((s) => s.id)).toEqual(seqs.slice(0, IMPORT_MAX_SEQUENCES).map((s) => s.id));
    expect(result.errors).toEqual(['Only the first 200 sequences were read; the other 800 were skipped.']);
  });

  it('uses the singular for a single extra sequence and says nothing at exactly the cap', () => {
    const make = (n: number) => Array.from({ length: n }, (_, i) => makeSequence(`s${i}`, AT, []));
    expect(parseSequencesJson(envelope(make(IMPORT_MAX_SEQUENCES))).errors).toEqual([]);
    expect(parseSequencesJson(envelope(make(IMPORT_MAX_SEQUENCES + 1))).errors).toEqual([
      'Only the first 200 sequences were read; the other 1 was skipped.',
    ]);
  });

  it('skips a sequence with more than SEQUENCE_MAX_ENTRIES chords with a reason, keeping the rest', () => {
    const atCap = makeSequence('cap', AT, Array.from({ length: SEQUENCE_MAX_ENTRIES }, () => 'g-open'));
    const tooLong = { ...makeSequence('long', AT, Array.from({ length: 2000 }, () => 'g-open')), name: 'Epic' };
    const result = parseSequencesJson(envelope([atCap, tooLong]));
    expect(result.sequences).toEqual([atCap]);
    expect(result.errors).toEqual([
      'Sequence 2 "Epic" was skipped: it has 2000 chords; the most a sequence can have is 64.',
    ]);
  });

  it('shortens an over-long name to SEQUENCE_NAME_MAX characters with a note', () => {
    const longName = 'A'.repeat(200_000);
    const result = parseSequencesJson(envelope([{ ...makeSequence('a', AT), name: longName }]));
    expect(result.sequences).toHaveLength(1);
    expect(result.sequences[0]?.name).toBe('A'.repeat(SEQUENCE_NAME_MAX));
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/^Sequence 1 "A{40}…" has a name longer than 80 characters; it was shortened\.$/);
  });

  it('keeps a name of exactly SEQUENCE_NAME_MAX characters untouched', () => {
    const name = 'B'.repeat(SEQUENCE_NAME_MAX);
    expect(parseSequencesJson(envelope([{ ...makeSequence('a', AT), name }]))).toEqual({
      sequences: [{ ...makeSequence('a', AT), name }],
      errors: [],
    });
  });

  it('keeps messages short when a skipped sequence has a huge name', () => {
    const result = parseSequencesJson(envelope([{ ...makeSequence('a', AT), name: 'Z'.repeat(100_000), tempo: 'x' }]));
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]!.length).toBeLessThan(200);
  });
});

describe('truncateName', () => {
  it('returns short text unchanged', () => {
    expect(truncateName('Phrase')).toBe('Phrase');
  });

  it('never splits a surrogate pair at the boundary', () => {
    const name = `${'a'.repeat(SEQUENCE_NAME_MAX - 1)}\u{1F3B8}tail`;
    const cut = truncateName(name);
    expect(cut).toBe('a'.repeat(SEQUENCE_NAME_MAX - 1));
    expect(truncateName(`${'a'.repeat(SEQUENCE_NAME_MAX - 2)}\u{1F3B8}tail`)).toBe(`${'a'.repeat(SEQUENCE_NAME_MAX - 2)}\u{1F3B8}`);
  });
});
