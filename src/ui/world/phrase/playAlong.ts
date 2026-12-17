/**
 * Pure model of the phrase play-along and record-by-playing (ADR 0016, no React, no clock). Play-along follows the
 * orbit at the learner's pace: a heard match of the chord under the pointer moves it on; a near miss marks that change
 * as needing retries; an uncertain strum changes nothing. Record-by-playing listens among the last chord and its near
 * neighbours (a small candidate set keeps the main thread light).
 */
import { nearNeighbors } from '../../../audio/listen';
import type { OverallVerdict } from '../../../audio/listen';
import { getVoicing } from '../../../catalog';
import type { Voicing } from '../../../domain';

export type EntryResult = 'clean' | 'retried';

export interface PlayAlongState {
  /** Chord under the pointer (0-based); equals `count` when finished. */
  index: number;
  count: number;
  /** Near misses heard on each chord before it matched. */
  misses: number[];
  /** Result per chord once matched (null = not reached yet). */
  results: (EntryResult | null)[];
  done: boolean;
}

export function startPlayAlong(count: number): PlayAlongState {
  return {
    index: 0,
    count,
    misses: Array.from({ length: count }, () => 0),
    results: Array.from({ length: count }, () => null),
    done: count === 0,
  };
}

/** One heard strum against the chord under the pointer. Returns the same object when nothing changes. */
export function playAlongHeard(s: PlayAlongState, verdict: OverallVerdict | null): PlayAlongState {
  if (s.done) return s;
  if (verdict === 'match') {
    const results = s.results.slice();
    results[s.index] = s.misses[s.index]! > 0 ? 'retried' : 'clean';
    const index = s.index + 1;
    return { ...s, index, results, done: index >= s.count };
  }
  if (verdict === 'close' || verdict === 'not-yet') {
    const misses = s.misses.slice();
    misses[s.index] = misses[s.index]! + 1;
    return { ...s, misses };
  }
  return s;
}

export interface ChangeSummary {
  fromName: string;
  toName: string;
  clean: boolean;
}

/** The changes A→B of the phrase (each judged by how the arriving chord went), in order. */
export function changeSummary(voicings: readonly Voicing[], s: PlayAlongState): ChangeSummary[] {
  return voicings.slice(1).map((to, i) => ({
    fromName: voicings[i]!.displayName,
    toName: to.displayName,
    clean: s.results[i + 1] === 'clean',
  }));
}

/** Small candidate set around the chord under the pointer: previous, current and next chord (unique). */
export function playAlongCandidates(ids: readonly string[], index: number): string[] {
  return [...new Set([ids[index - 1], ids[index], ids[index + 1]].filter((x): x is string => typeof x === 'string'))];
}

/** Record-by-playing candidates: the anchor chord and its near catalog neighbours, at most `max`. */
export function recordCandidates(anchorId: string, max = 6): string[] {
  const v = getVoicing(anchorId);
  if (!v) return [anchorId];
  return [v.id, ...nearNeighbors(v).map((n) => n.id)].slice(0, max);
}
