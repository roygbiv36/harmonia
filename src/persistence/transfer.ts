/** Validated JSON export/import of user sequences (docs/ARCHITECTURE.md "Privacy and reliability"). */
import type { Sequence } from '../domain/types';
import { copySequence, sequenceWriteProblems } from './records';

export const SEQUENCES_FORMAT = 'harmonia-sequences';
export const SEQUENCES_FORMAT_VERSION = 1;

/** Largest import accepted, in UTF-8 bytes (the UI also checks `file.size` before reading). */
export const IMPORT_MAX_BYTES = 1_000_000;
/** Most sequences read from one import file; the rest are skipped with one summary message. */
export const IMPORT_MAX_SEQUENCES = 200;
/** Most chords (entries) an imported sequence may have; longer ones are skipped. */
export const SEQUENCE_MAX_ENTRIES = 64;
/** Longest sequence name, matching the in-app name field (maxLength=80); longer names are shortened. */
export const SEQUENCE_NAME_MAX = 80;

/** Longest name quoted inside an import message. */
const MESSAGE_NAME_MAX = 40;

/** Versioned envelope written by {@link exportSequencesJson}. */
export interface SequencesEnvelope {
  format: typeof SEQUENCES_FORMAT;
  version: typeof SEQUENCES_FORMAT_VERSION;
  catalogVersion: number;
  sequences: Sequence[];
}

export interface ParsedSequences {
  sequences: Sequence[];
  errors: string[];
}

/**
 * Serialises sequences into a versioned, human-readable JSON envelope.
 *
 * @param seqs           Sequences to export (order preserved).
 * @param catalogVersion Catalog version the app is running with.
 */
export function exportSequencesJson(seqs: Sequence[], catalogVersion: number): string {
  const envelope: SequencesEnvelope = {
    format: SEQUENCES_FORMAT,
    version: SEQUENCES_FORMAT_VERSION,
    catalogVersion,
    sequences: seqs,
  };
  return JSON.stringify(envelope, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * First `max` UTF-16 code units of `text`, never splitting a surrogate pair (so an emoji at the
 * boundary is dropped whole rather than left as a broken half).
 */
export function truncateName(text: string, max: number = SEQUENCE_NAME_MAX): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const cut = last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
  return text.slice(0, cut);
}

/** UTF-8 encoded length of `text`, stopping early once it exceeds `limit`. */
function utf8LengthExceeds(text: string, limit: number): boolean {
  if (text.length > limit) return true; // every UTF-16 unit is at least one UTF-8 byte
  if (text.length * 3 <= limit) return false; // every UTF-16 unit is at most three UTF-8 bytes
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    } else bytes += 3;
    if (bytes > limit) return true;
  }
  return false;
}

function describe(raw: unknown, index: number): string {
  if (!(isRecord(raw) && typeof raw.name === 'string' && raw.name.length > 0)) return `Sequence ${index + 1}`;
  const short = truncateName(raw.name, MESSAGE_NAME_MAX);
  return `Sequence ${index + 1} "${short}${short.length < raw.name.length ? '…' : ''}"`;
}

/**
 * Parses and validates an exported sequences file. Never throws: an unreadable file yields no
 * sequences and an error; individually invalid or duplicate sequences are skipped with an error
 * each while the valid ones are returned. Voicing ids are checked structurally only — callers
 * should check them against the catalog before saving.
 *
 * Size limits (see the IMPORT_* / SEQUENCE_* constants): text over {@link IMPORT_MAX_BYTES} is
 * rejected outright; only the first {@link IMPORT_MAX_SEQUENCES} sequences are read (one summary
 * message for the rest); a sequence with more than {@link SEQUENCE_MAX_ENTRIES} chords is skipped;
 * a name longer than {@link SEQUENCE_NAME_MAX} characters is shortened, with a note.
 */
export function parseSequencesJson(text: string): ParsedSequences {
  const errors: string[] = [];
  if (typeof text === 'string' && utf8LengthExceeds(text, IMPORT_MAX_BYTES)) {
    return {
      sequences: [],
      errors: [`This file is too large to import (the limit is ${IMPORT_MAX_BYTES / 1_000_000} MB).`],
    };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { sequences: [], errors: ['The file is not valid JSON.'] };
  }
  if (!isRecord(data) || data.format !== SEQUENCES_FORMAT) {
    return { sequences: [], errors: ['This is not a Harmonia sequences file.'] };
  }
  if (data.version !== SEQUENCES_FORMAT_VERSION) {
    const newer = typeof data.version === 'number' && data.version > SEQUENCES_FORMAT_VERSION;
    return {
      sequences: [],
      errors: [
        newer
          ? `This file was made by a newer version of Harmonia (format version ${String(data.version)}).`
          : `Unsupported sequences format version: ${String(data.version)}.`,
      ],
    };
  }
  if (!Array.isArray(data.sequences)) {
    return { sequences: [], errors: ['The file does not contain a list of sequences.'] };
  }
  if (typeof data.catalogVersion !== 'number' || !Number.isFinite(data.catalogVersion)) {
    errors.push('The file has no valid catalogVersion; per-sequence catalog versions are used.');
  }

  const sequences: Sequence[] = [];
  const seen = new Set<string>();
  const list: unknown[] = data.sequences;
  list.slice(0, IMPORT_MAX_SEQUENCES).forEach((raw: unknown, i: number) => {
    if (isRecord(raw) && Array.isArray(raw.entries) && raw.entries.length > SEQUENCE_MAX_ENTRIES) {
      errors.push(
        `${describe(raw, i)} was skipped: it has ${raw.entries.length} chords; the most a sequence can have is ${SEQUENCE_MAX_ENTRIES}.`,
      );
      return;
    }
    const problems = sequenceWriteProblems(raw);
    if (problems.length > 0) {
      errors.push(`${describe(raw, i)} was skipped: ${problems.join('; ')}.`);
      return;
    }
    const seq = copySequence(raw as Sequence);
    if (seen.has(seq.id)) {
      errors.push(`${describe(raw, i)} was skipped: duplicate id "${truncateName(seq.id, MESSAGE_NAME_MAX)}".`);
      return;
    }
    seen.add(seq.id);
    if (seq.name.length > SEQUENCE_NAME_MAX) {
      seq.name = truncateName(seq.name);
      errors.push(`${describe(raw, i)} has a name longer than ${SEQUENCE_NAME_MAX} characters; it was shortened.`);
    }
    sequences.push(seq);
  });
  const extra = list.length - IMPORT_MAX_SEQUENCES;
  if (extra > 0) {
    errors.push(
      `Only the first ${IMPORT_MAX_SEQUENCES} sequences were read; the other ${extra} ${extra === 1 ? 'was' : 'were'} skipped.`,
    );
  }
  return { sequences, errors };
}
