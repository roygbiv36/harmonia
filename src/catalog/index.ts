import type { Voicing } from '../domain/types';
import { VOICINGS } from './voicings';

export { VOICINGS, CATALOG_VERSION, START_VOICING_ID, STANDARD_TUNING_ID } from './voicings';

const BY_ID: ReadonlyMap<string, Voicing> = new Map(VOICINGS.map((v) => [v.id, v]));

/** All curated voicing ids. */
export const VOICING_IDS: ReadonlySet<string> = new Set(BY_ID.keys());

/** Curated voicing by id, or undefined. */
export function getVoicing(id: string): Voicing | undefined {
  return BY_ID.get(id);
}

/** Curated voicing by id; throws for unknown ids. */
export function requireVoicing(id: string): Voicing {
  const v = BY_ID.get(id);
  if (!v) throw new Error(`Unknown voicing: ${id}`);
  return v;
}

export { EXERCISES, JOURNEY_VERSION, getExercise } from './lessons';
export { validateVoicings } from './validateVoicings';
export { lessonWarnings, validateLessons } from './validateLessons';
export type * from './lessonTypes';
