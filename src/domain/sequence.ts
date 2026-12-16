import type { Sequence, SequenceEntry, ValidationIssue } from './types';

/**
 * Pure progression operations. Ids and timestamps are always passed in (no clock or randomness
 * here). Sequences store voicing identity (voicingId), never just chord symbols. Every operation
 * returns a new Sequence and never mutates its input; a no-op returns the input unchanged.
 */

export const MIN_TEMPO = 40;
export const MAX_TEMPO = 160;
export const DEFAULT_TEMPO = 80;
export const MIN_BEATS = 1;
export const MAX_BEATS = 16;
export const DEFAULT_BEATS = 4;

/** Clamps BPM to 40–160 and rounds to an integer; NaN/non-numbers → 80. */
export function clampTempo(bpm: number): number {
  if (typeof bpm !== 'number' || Number.isNaN(bpm)) return DEFAULT_TEMPO;
  return Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(bpm)));
}

/** Clamps beats per entry to an integer 1–16; NaN/non-numbers → 4. */
export function clampBeats(beats: number): number {
  if (typeof beats !== 'number' || Number.isNaN(beats)) return DEFAULT_BEATS;
  return Math.min(MAX_BEATS, Math.max(MIN_BEATS, Math.round(beats)));
}

function assertUniqueKeys(entries: readonly SequenceEntry[]): void {
  const keys = new Set<string>();
  for (const e of entries) {
    if (keys.has(e.key)) throw new Error(`Duplicate sequence entry key: ${e.key}`);
    keys.add(e.key);
  }
}

/** Creates a sequence (tempo default 80; entry beats clamped). Throws on duplicate entry keys. */
export function createSequence(p: {
  id: string;
  name: string;
  now: string;
  catalogVersion: number;
  tempo?: number;
  entries?: SequenceEntry[];
}): Sequence {
  const entries = (p.entries ?? []).map((e) => ({ key: e.key, voicingId: e.voicingId, beats: clampBeats(e.beats) }));
  assertUniqueKeys(entries);
  return {
    id: p.id,
    name: p.name,
    entries,
    tempo: p.tempo === undefined ? DEFAULT_TEMPO : clampTempo(p.tempo),
    createdAt: p.now,
    updatedAt: p.now,
    catalogVersion: p.catalogVersion,
  };
}

/** Appends an entry (default 4 beats). Throws if `key` already exists in the sequence. */
export function addEntry(seq: Sequence, e: { key: string; voicingId: string; beats?: number }, now: string): Sequence {
  if (seq.entries.some((x) => x.key === e.key)) throw new Error(`Duplicate sequence entry key: ${e.key}`);
  const entry: SequenceEntry = {
    key: e.key,
    voicingId: e.voicingId,
    beats: e.beats === undefined ? DEFAULT_BEATS : clampBeats(e.beats),
  };
  return { ...seq, entries: [...seq.entries, entry], updatedAt: now };
}

/** Removes the entry with `key`; unknown keys are a no-op. */
export function removeEntry(seq: Sequence, key: string, now: string): Sequence {
  if (!seq.entries.some((e) => e.key === key)) return seq;
  return { ...seq, entries: seq.entries.filter((e) => e.key !== key), updatedAt: now };
}

/** Moves the entry with `key` to `toIndex` (clamped to the valid range). */
export function moveEntry(seq: Sequence, key: string, toIndex: number, now: string): Sequence {
  const from = seq.entries.findIndex((e) => e.key === key);
  if (from < 0) return seq;
  const last = seq.entries.length - 1;
  const target = Number.isNaN(toIndex) ? from : Math.min(last, Math.max(0, Math.trunc(toIndex)));
  if (target === from) return seq;
  const entries = [...seq.entries];
  const [entry] = entries.splice(from, 1);
  entries.splice(target, 0, entry!);
  return { ...seq, entries, updatedAt: now };
}

/** Sets beats (integer 1–16) for the entry with `key`. */
export function setEntryBeats(seq: Sequence, key: string, beats: number, now: string): Sequence {
  const value = clampBeats(beats);
  const index = seq.entries.findIndex((e) => e.key === key);
  if (index < 0 || seq.entries[index]!.beats === value) return seq;
  const entries = seq.entries.map((e, i) => (i === index ? { ...e, beats: value } : e));
  return { ...seq, entries, updatedAt: now };
}

/** Sets tempo (clamped 40–160). */
export function setTempo(seq: Sequence, bpm: number, now: string): Sequence {
  const tempo = clampTempo(bpm);
  if (tempo === seq.tempo) return seq;
  return { ...seq, tempo, updatedAt: now };
}

/** Renames (trimmed). An empty name after trimming is a no-op. */
export function renameSequence(seq: Sequence, name: string, now: string): Sequence {
  const trimmed = name.trim();
  if (!trimmed || trimmed === seq.name) return seq;
  return { ...seq, name: trimmed, updatedAt: now };
}

/** Total beats in the sequence. */
export function totalBeats(seq: Pick<Sequence, 'entries'>): number {
  return seq.entries.reduce((sum, e) => sum + e.beats, 0);
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isIsoDate(x: unknown): x is string {
  return typeof x === 'string' && x.length > 0 && !Number.isNaN(Date.parse(x));
}

/**
 * Validates untrusted data (storage / import) as a Sequence. Unknown voicing ids and duplicate
 * entry keys are issues. Returns a fresh copy on success (no extra properties carried over).
 */
export function validateSequence(
  raw: unknown,
  knownVoicingIds: ReadonlySet<string>,
): { ok: true; value: Sequence } | { ok: false; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path: path ? `sequence.${path}` : 'sequence', message });
  };
  if (!isRecord(raw)) {
    add('', 'sequence must be an object');
    return { ok: false, issues };
  }
  if (typeof raw.id !== 'string' || raw.id.trim() === '') add('id', 'id must be a non-empty string');
  if (typeof raw.name !== 'string') add('name', 'name must be a string');
  if (typeof raw.tempo !== 'number' || !Number.isFinite(raw.tempo) || raw.tempo < MIN_TEMPO || raw.tempo > MAX_TEMPO) {
    add('tempo', `tempo must be a number ${MIN_TEMPO}–${MAX_TEMPO}`);
  }
  if (!isIsoDate(raw.createdAt)) add('createdAt', 'createdAt must be an ISO 8601 timestamp');
  if (!isIsoDate(raw.updatedAt)) add('updatedAt', 'updatedAt must be an ISO 8601 timestamp');
  if (typeof raw.catalogVersion !== 'number' || !Number.isInteger(raw.catalogVersion) || raw.catalogVersion < 0) {
    add('catalogVersion', 'catalogVersion must be a non-negative integer');
  }

  const entries: SequenceEntry[] = [];
  if (!Array.isArray(raw.entries)) {
    add('entries', 'entries must be an array');
  } else {
    const keys = new Set<string>();
    raw.entries.forEach((e: unknown, i: number) => {
      if (!isRecord(e)) {
        add(`entries[${i}]`, 'entry must be an object');
        return;
      }
      let ok = true;
      if (typeof e.key !== 'string' || e.key === '') {
        add(`entries[${i}].key`, 'key must be a non-empty string');
        ok = false;
      } else if (keys.has(e.key)) {
        add(`entries[${i}].key`, `duplicate entry key "${e.key}"`);
        ok = false;
      } else keys.add(e.key);
      if (typeof e.voicingId !== 'string') {
        add(`entries[${i}].voicingId`, 'voicingId must be a string');
        ok = false;
      } else if (!knownVoicingIds.has(e.voicingId)) {
        add(`entries[${i}].voicingId`, `unknown voicing "${e.voicingId}"`);
        ok = false;
      }
      if (typeof e.beats !== 'number' || !Number.isInteger(e.beats) || e.beats < MIN_BEATS || e.beats > MAX_BEATS) {
        add(`entries[${i}].beats`, `beats must be an integer ${MIN_BEATS}–${MAX_BEATS}`);
        ok = false;
      }
      if (ok) entries.push({ key: e.key as string, voicingId: e.voicingId as string, beats: e.beats as number });
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      id: raw.id as string,
      name: raw.name as string,
      entries,
      tempo: raw.tempo as number,
      createdAt: raw.createdAt as string,
      updatedAt: raw.updatedAt as string,
      catalogVersion: raw.catalogVersion as number,
    },
  };
}
