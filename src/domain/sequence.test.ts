import {
  addEntry,
  clampBeats,
  clampTempo,
  createSequence,
  moveEntry,
  removeEntry,
  renameSequence,
  setEntryBeats,
  setTempo,
  totalBeats,
  validateSequence,
} from './sequence';
import type { Sequence } from './types';

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';
const KNOWN = new Set(['em-open', 'g-open', 'd-open', 'c-open']);

function base(): Sequence {
  let s = createSequence({ id: 'seq-1', name: 'Phrase', now: T0, catalogVersion: 1 });
  s = addEntry(s, { key: 'k1', voicingId: 'em-open' }, T0);
  s = addEntry(s, { key: 'k2', voicingId: 'g-open', beats: 2 }, T0);
  s = addEntry(s, { key: 'k3', voicingId: 'em-open' }, T0);
  return s;
}

describe('clampTempo / clampBeats', () => {
  it('clamps tempo to 40–160, integer, NaN → 80', () => {
    expect(clampTempo(20)).toBe(40);
    expect(clampTempo(200)).toBe(160);
    expect(clampTempo(99.6)).toBe(100);
    expect(clampTempo(Number.NaN)).toBe(80);
    expect(clampTempo(Infinity)).toBe(160);
  });
  it('clamps beats to integer 1–16', () => {
    expect(clampBeats(0)).toBe(1);
    expect(clampBeats(17)).toBe(16);
    expect(clampBeats(2.4)).toBe(2);
    expect(clampBeats(Number.NaN)).toBe(4);
  });
});

describe('createSequence', () => {
  it('defaults tempo 80 and sets both timestamps', () => {
    const s = createSequence({ id: 'a', name: 'n', now: T0, catalogVersion: 3 });
    expect(s).toEqual({ id: 'a', name: 'n', entries: [], tempo: 80, createdAt: T0, updatedAt: T0, catalogVersion: 3 });
  });
  it('clamps tempo and entry beats; rejects duplicate keys', () => {
    const s = createSequence({ id: 'a', name: 'n', now: T0, catalogVersion: 1, tempo: 500, entries: [{ key: 'x', voicingId: 'em-open', beats: 99 }] });
    expect(s.tempo).toBe(160);
    expect(s.entries[0]!.beats).toBe(16);
    expect(() =>
      createSequence({ id: 'a', name: 'n', now: T0, catalogVersion: 1, entries: [{ key: 'x', voicingId: 'a', beats: 4 }, { key: 'x', voicingId: 'b', beats: 4 }] }),
    ).toThrow(/Duplicate/);
  });
});

describe('entry operations', () => {
  it('addEntry appends with default 4 beats, preserving voicing identity (duplicates allowed by key)', () => {
    const s = base();
    expect(s.entries).toEqual([
      { key: 'k1', voicingId: 'em-open', beats: 4 },
      { key: 'k2', voicingId: 'g-open', beats: 2 },
      { key: 'k3', voicingId: 'em-open', beats: 4 },
    ]);
    expect(totalBeats(s)).toBe(10);
    expect(() => addEntry(s, { key: 'k1', voicingId: 'd-open' }, T1)).toThrow(/Duplicate/);
  });

  it('does not mutate its input', () => {
    const s = base();
    const snapshot = JSON.stringify(s);
    addEntry(s, { key: 'k4', voicingId: 'd-open' }, T1);
    removeEntry(s, 'k1', T1);
    moveEntry(s, 'k1', 2, T1);
    setEntryBeats(s, 'k1', 8, T1);
    setTempo(s, 120, T1);
    renameSequence(s, 'Other', T1);
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  it('removeEntry removes by key; unknown key is a no-op', () => {
    const s = base();
    const r = removeEntry(s, 'k1', T1);
    expect(r.entries.map((e) => e.key)).toEqual(['k2', 'k3']);
    expect(r.updatedAt).toBe(T1);
    expect(r.createdAt).toBe(T0);
    expect(removeEntry(s, 'nope', T1)).toBe(s);
  });

  it('moveEntry reorders and clamps the target index', () => {
    const s = base();
    expect(moveEntry(s, 'k1', 2, T1).entries.map((e) => e.key)).toEqual(['k2', 'k3', 'k1']);
    expect(moveEntry(s, 'k3', 0, T1).entries.map((e) => e.key)).toEqual(['k3', 'k1', 'k2']);
    expect(moveEntry(s, 'k1', 99, T1).entries.map((e) => e.key)).toEqual(['k2', 'k3', 'k1']);
    expect(moveEntry(s, 'k3', -5, T1).entries.map((e) => e.key)).toEqual(['k3', 'k1', 'k2']);
    expect(moveEntry(s, 'k2', 1, T1)).toBe(s);
    expect(moveEntry(s, 'nope', 0, T1)).toBe(s);
  });

  it('setEntryBeats clamps to integer 1–16', () => {
    const s = base();
    expect(setEntryBeats(s, 'k2', 8, T1).entries[1]!.beats).toBe(8);
    expect(setEntryBeats(s, 'k2', 40, T1).entries[1]!.beats).toBe(16);
    expect(setEntryBeats(s, 'k2', 0, T1).entries[1]!.beats).toBe(1);
    expect(setEntryBeats(s, 'nope', 3, T1)).toBe(s);
  });

  it('setTempo and renameSequence', () => {
    const s = base();
    expect(setTempo(s, 300, T1)).toMatchObject({ tempo: 160, updatedAt: T1 });
    expect(setTempo(s, 80, T1)).toBe(s);
    expect(renameSequence(s, '  Evening  ', T1)).toMatchObject({ name: 'Evening', updatedAt: T1 });
    expect(renameSequence(s, '   ', T1)).toBe(s);
  });
});

describe('validateSequence', () => {
  it('accepts a valid sequence and returns a clean copy', () => {
    const s = base();
    const r = validateSequence(JSON.parse(JSON.stringify({ ...s, extra: true })), KNOWN);
    expect(r).toEqual({ ok: true, value: s });
  });

  it('rejects unknown voicing ids and duplicate entry keys', () => {
    const s = base();
    const raw = { ...s, entries: [...s.entries, { key: 'k1', voicingId: 'mystery', beats: 4 }] };
    const r = validateSequence(raw, KNOWN);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.path)).toEqual(['sequence.entries[3].key', 'sequence.entries[3].voicingId']);
      expect(r.issues[1]!.message).toMatch(/unknown voicing "mystery"/);
    }
  });

  it('rejects malformed fields', () => {
    expect(validateSequence(null, KNOWN).ok).toBe(false);
    expect(validateSequence([], KNOWN).ok).toBe(false);
    const r = validateSequence(
      { id: '', name: 3, tempo: 10, createdAt: 'yesterday', updatedAt: T0, catalogVersion: 1.5, entries: [{ key: 'a', voicingId: 'em-open', beats: 0 }, 'x'] },
      KNOWN,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.path)).toEqual([
        'sequence.id',
        'sequence.name',
        'sequence.tempo',
        'sequence.createdAt',
        'sequence.catalogVersion',
        'sequence.entries[0].beats',
        'sequence.entries[1]',
      ]);
    }
    const noEntries = validateSequence({ ...base(), entries: undefined }, KNOWN);
    expect(noEntries.ok).toBe(false);
  });
});
