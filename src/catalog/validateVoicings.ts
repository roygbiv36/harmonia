import { formatShape, validateVoicing } from '../domain/voicing';
import type { ValidationIssue, Voicing } from '../domain/types';

/**
 * Validates a whole voicing catalog: every voicing individually (validateVoicing, with the
 * catalog as context for easierAlternativeIds), plus duplicate ids and duplicate
 * frets+fingers pairs (the same physical shape curated twice). Empty array = valid.
 */
export function validateVoicings(voicings: readonly Voicing[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const ids = new Map<string, number>();
  const shapes = new Map<string, string>();
  voicings.forEach((v, i) => {
    const firstIndex = ids.get(v.id);
    if (firstIndex !== undefined) {
      issues.push({ path: `${v.id}`, message: `duplicate id (entries ${firstIndex} and ${i})` });
    } else ids.set(v.id, i);

    if (Array.isArray(v.frets) && Array.isArray(v.fingers)) {
      const shapeKey = `${formatShape(v.frets)}|${v.fingers.map((f) => f ?? '-').join('')}`;
      const other = shapes.get(shapeKey);
      if (other !== undefined && other !== v.id) {
        issues.push({ path: `${v.id}.frets`, message: `same frets and fingers as "${other}"` });
      } else shapes.set(shapeKey, v.id);
    }

    issues.push(...validateVoicing(v, { catalog: voicings }));
  });
  return issues;
}
