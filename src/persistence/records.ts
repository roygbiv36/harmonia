/**
 * Structural validators for stored records. Storage is untrusted: records may come from older
 * builds, manual tampering, partial writes or imports. Validators never throw.
 */
import type { Sequence } from '../domain/types';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import type { EvidenceType } from '../practice/types';
import type { DiscoveryMarker, ExerciseProgress, NoteExerciseProgress, ShapeProgress } from './types';

const MARKER_ID_SET: Record<DiscoveryMarkerId, true> = {
  'first-sound': true,
  'first-contrast': true,
  'first-common-tone-transition': true,
  'first-phrase': true,
};

/** Every known discovery marker id (compile-time exhaustive against DiscoveryMarkerId). */
export const DISCOVERY_MARKER_IDS = Object.keys(MARKER_ID_SET) as DiscoveryMarkerId[];

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** True for an ISO 8601 date-time string with an explicit offset (e.g. `2026-01-02T03:04:05.000Z`). */
export function isIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE_TIME.exec(value);
  if (!m || Number.isNaN(Date.parse(value))) return false;
  // Date.parse silently rolls impossible calendar dates over (2026-02-31 → March 3); reject them.
  const [year, month, day, hour, minute, second, offH, offM] = m.slice(1).map((part) => (part === undefined ? 0 : Number(part)));
  const daysInMonth = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  return (
    month! >= 1 &&
    month! <= 12 &&
    day! >= 1 &&
    day! <= daysInMonth &&
    hour! <= 23 &&
    minute! <= 59 &&
    second! <= 59 &&
    offH! <= 23 &&
    offM! <= 59
  );
}

function isIsoOrNull(value: unknown): value is string | null {
  return value === null || isIsoDateTime(value);
}

/** True for a known evidence type. */
export function isEvidenceType(value: unknown): value is EvidenceType {
  return value === 'self-report' || value === 'detected';
}

/** True for a known discovery marker id. */
export function isDiscoveryMarkerId(value: unknown): value is DiscoveryMarkerId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MARKER_ID_SET, value);
}

/**
 * Lists human-readable structural problems of a would-be Sequence (empty = valid).
 * Structural only: voicing ids are not checked against the catalog here.
 */
export function sequenceProblems(raw: unknown): string[] {
  if (!isRecord(raw)) return ['not an object'];
  const problems: string[] = [];
  if (!isNonEmptyString(raw.id)) problems.push('id must be a non-empty string');
  if (typeof raw.name !== 'string') problems.push('name must be a string');
  if (!isFiniteNumber(raw.tempo)) problems.push('tempo must be a number');
  if (!isIsoDateTime(raw.createdAt)) problems.push('createdAt must be an ISO date-time');
  if (!isIsoDateTime(raw.updatedAt)) problems.push('updatedAt must be an ISO date-time');
  if (!isFiniteNumber(raw.catalogVersion)) problems.push('catalogVersion must be a number');
  if (!Array.isArray(raw.entries)) {
    problems.push('entries must be an array');
  } else {
    raw.entries.forEach((entry: unknown, i: number) => {
      if (!isRecord(entry)) {
        problems.push(`entries[${i}] must be an object`);
        return;
      }
      if (!isNonEmptyString(entry.key)) problems.push(`entries[${i}].key must be a non-empty string`);
      if (!isNonEmptyString(entry.voicingId)) problems.push(`entries[${i}].voicingId must be a non-empty string`);
      const beats = entry.beats;
      if (!(isFiniteNumber(beats) && Number.isInteger(beats) && beats > 0)) {
        problems.push(`entries[${i}].beats must be a positive integer`);
      }
    });
  }
  return problems;
}

/**
 * Stricter checks applied to sequences being written (save, import): the structural problems plus
 * duplicate entry keys, which would make reorder/remove ambiguous (docs/UX.md "Progression strip").
 * Stored records are read with the looser {@link isSequenceRecord} so older data stays visible.
 */
export function sequenceWriteProblems(raw: unknown): string[] {
  const problems = sequenceProblems(raw);
  if (problems.length > 0 || !isRecord(raw) || !Array.isArray(raw.entries)) return problems;
  const seen = new Set<string>();
  (raw.entries as { key: string }[]).forEach((entry, i) => {
    if (seen.has(entry.key)) problems.push(`entries[${i}].key "${entry.key}" is a duplicate`);
    seen.add(entry.key);
  });
  return problems;
}

/** Fresh copy of a structurally valid sequence carrying only the known fields. */
export function copySequence(seq: Sequence): Sequence {
  return {
    id: seq.id,
    name: seq.name,
    entries: seq.entries.map((e) => ({ key: e.key, voicingId: e.voicingId, beats: e.beats })),
    tempo: seq.tempo,
    createdAt: seq.createdAt,
    updatedAt: seq.updatedAt,
    catalogVersion: seq.catalogVersion,
  };
}

/** Structural check for a stored {@link Sequence}. */
export function isSequenceRecord(raw: unknown): raw is Sequence {
  return sequenceProblems(raw).length === 0;
}

/** Structural check for a stored {@link ExerciseProgress}. */
export function isExerciseProgress(raw: unknown): raw is ExerciseProgress {
  return (
    isRecord(raw) &&
    isNonEmptyString(raw.exerciseId) &&
    isCount(raw.exerciseVersion) &&
    isCount(raw.attempts) &&
    isIsoOrNull(raw.completedAt) &&
    (raw.evidence === null || isEvidenceType(raw.evidence)) &&
    isIsoOrNull(raw.seenAt)
  );
}

/** Structural check for a stored {@link ShapeProgress}. */
export function isShapeProgress(raw: unknown): raw is ShapeProgress {
  return (
    isRecord(raw) &&
    isNonEmptyString(raw.voicingId) &&
    isCount(raw.attempts) &&
    typeof raw.comfortable === 'boolean' &&
    isCount(raw.recentStruggles) &&
    isIsoOrNull(raw.lastPracticedAt) &&
    (raw.heardMatches === undefined || isCount(raw.heardMatches)) &&
    (raw.lastHeardAt === undefined || isIsoOrNull(raw.lastHeardAt))
  );
}

/** True for an integer MIDI note number 0–127. */
export function isMidiNote(value: unknown): value is number {
  return isCount(value) && value <= 127;
}

/** Structural check for a stored {@link NoteExerciseProgress}. */
export function isNoteExerciseProgress(raw: unknown): raw is NoteExerciseProgress {
  return isRecord(raw) && isMidiNote(raw.midi) && isCount(raw.detectedMatches) && isIsoOrNull(raw.lastMatchedAt);
}

/** Structural check for a stored {@link DiscoveryMarker}. */
export function isDiscoveryMarker(raw: unknown): raw is DiscoveryMarker {
  return isRecord(raw) && isDiscoveryMarkerId(raw.id) && isIsoDateTime(raw.awardedAt);
}

/*
 * Salvage helpers: used only when a write targets a key whose stored record fails validation.
 * They keep every individually-valid field so a repair never loses more than the broken parts
 * (e.g. a valid first completion timestamp survives a corrupted attempts counter).
 */

/** Builds a valid ExerciseProgress from a possibly-corrupt stored value, keeping valid fields. */
export function salvageExerciseProgress(raw: unknown, exerciseId: string, exerciseVersion: number): ExerciseProgress {
  const r = isRecord(raw) ? raw : {};
  return {
    exerciseId,
    exerciseVersion: isCount(r.exerciseVersion) ? Math.max(r.exerciseVersion, exerciseVersion) : exerciseVersion,
    attempts: isCount(r.attempts) ? r.attempts : 0,
    completedAt: isIsoDateTime(r.completedAt) ? r.completedAt : null,
    evidence: isEvidenceType(r.evidence) ? r.evidence : null,
    seenAt: isIsoDateTime(r.seenAt) ? r.seenAt : null,
  };
}

/** Builds a valid ShapeProgress from a possibly-corrupt stored value, keeping valid fields. */
export function salvageShapeProgress(raw: unknown, voicingId: string): ShapeProgress {
  const r = isRecord(raw) ? raw : {};
  return {
    voicingId,
    attempts: isCount(r.attempts) ? r.attempts : 0,
    comfortable: typeof r.comfortable === 'boolean' ? r.comfortable : false,
    recentStruggles: isCount(r.recentStruggles) ? r.recentStruggles : 0,
    lastPracticedAt: isIsoDateTime(r.lastPracticedAt) ? r.lastPracticedAt : null,
    ...(isCount(r.heardMatches) ? { heardMatches: r.heardMatches } : {}),
    ...(isIsoDateTime(r.lastHeardAt) ? { lastHeardAt: r.lastHeardAt } : {}),
  };
}

/** Builds a valid NoteExerciseProgress from a possibly-corrupt stored value, keeping valid fields. */
export function salvageNoteExerciseProgress(raw: unknown, midi: number): NoteExerciseProgress {
  const r = isRecord(raw) ? raw : {};
  return {
    midi,
    detectedMatches: isCount(r.detectedMatches) ? r.detectedMatches : 0,
    lastMatchedAt: isIsoDateTime(r.lastMatchedAt) ? r.lastMatchedAt : null,
  };
}
