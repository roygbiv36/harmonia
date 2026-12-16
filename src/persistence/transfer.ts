/** Validated JSON export/import of user sequences (docs/ARCHITECTURE.md "Privacy and reliability"). */
import type { Sequence } from '../domain/types';
import { copySequence, sequenceWriteProblems } from './records';

export const SEQUENCES_FORMAT = 'harmonia-sequences';
export const SEQUENCES_FORMAT_VERSION = 1;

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

function describe(raw: unknown, index: number): string {
  const name = isRecord(raw) && typeof raw.name === 'string' && raw.name.length > 0 ? ` "${raw.name}"` : '';
  return `Sequence ${index + 1}${name}`;
}

/**
 * Parses and validates an exported sequences file. Never throws: an unreadable file yields no
 * sequences and an error; individually invalid or duplicate sequences are skipped with an error
 * each while the valid ones are returned. Voicing ids are checked structurally only — callers
 * should check them against the catalog before saving.
 */
export function parseSequencesJson(text: string): ParsedSequences {
  const errors: string[] = [];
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
  data.sequences.forEach((raw: unknown, i: number) => {
    const problems = sequenceWriteProblems(raw);
    if (problems.length > 0) {
      errors.push(`${describe(raw, i)} was skipped: ${problems.join('; ')}.`);
      return;
    }
    const seq = copySequence(raw as Sequence);
    if (seen.has(seq.id)) {
      errors.push(`${describe(raw, i)} was skipped: duplicate id "${seq.id}".`);
      return;
    }
    seen.add(seq.id);
    sequences.push(seq);
  });
  return { sequences, errors };
}
