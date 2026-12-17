import type { ValidationIssue, Voicing } from '../domain/types';
import type { Exercise, LessonStep } from './lessonTypes';

/** Spec band for a single discovery (docs/CURRICULUM.md): 30–120 seconds. */
export const MIN_DURATION_SECONDS = 30;
export const MAX_DURATION_SECONDS = 120;

const STRING_COUNT = 6;

function isBlank(s: string | undefined): boolean {
  return s === undefined || s.trim().length === 0;
}

function checkVoicingIds(
  ids: readonly string[],
  known: ReadonlySet<string>,
  path: string,
  issues: ValidationIssue[],
): void {
  ids.forEach((id, i) => {
    if (!known.has(id)) issues.push({ path: `${path}[${i}]`, message: `Unknown voicing id '${id}'` });
  });
}

function checkStep(step: LessonStep, path: string, known: ReadonlySet<string>, issues: ValidationIssue[]): void {
  if (isBlank(step.prompt)) issues.push({ path: `${path}.prompt`, message: 'Step prompt must not be empty' });
  checkVoicingIds(step.voicingIds, known, `${path}.voicingIds`, issues);
  if (step.kind === 'listen' && step.voicingIds.length < 1) {
    issues.push({ path: `${path}.voicingIds`, message: 'A listen step needs at least one voicing to play' });
  }
  if (step.kind === 'compare' && new Set(step.voicingIds).size < 2) {
    issues.push({ path: `${path}.voicingIds`, message: 'A compare step needs at least two different voicings' });
  }
  if (step.focusString !== undefined) {
    const f = step.focusString;
    if (!Number.isInteger(f) || f < 0 || f >= STRING_COUNT) {
      issues.push({ path: `${path}.focusString`, message: `focusString must be an integer 0..5, got ${f}` });
    }
  }
}

/**
 * Validate journey exercises against the voicing catalog (docs/CURRICULUM.md "Exercise schema").
 *
 * Checks: unique ids; orders contiguous 1..n; integer version ≥ 1; non-empty text fields;
 * every referenced voicing id exists (reference, steps, easier alternatives); prerequisite
 * suggestions refer to other existing exercises; duration band within 30–120 s with min ≤ max;
 * at least one step; listen steps play something; compare steps contrast two different voicings;
 * focusString in 0..5; success mode backed by a matching step; markers unique across exercises.
 *
 * Pure: returns an empty array when everything is valid.
 */
export function validateLessons(exercises: readonly Exercise[], voicings: readonly Voicing[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const knownVoicings = new Set(voicings.map((v) => v.id));
  const exerciseIds = new Set<string>();
  const seenIds = new Set<string>();
  const markerOwners = new Map<string, string>();

  for (const ex of exercises) exerciseIds.add(ex.id);

  exercises.forEach((ex, index) => {
    const p = isBlank(ex.id) ? `exercises[${index}]` : ex.id;

    if (isBlank(ex.id)) issues.push({ path: `${p}.id`, message: 'Exercise id must not be empty' });
    else if (seenIds.has(ex.id)) issues.push({ path: `${p}.id`, message: `Duplicate exercise id '${ex.id}'` });
    seenIds.add(ex.id);

    if (!Number.isInteger(ex.version) || ex.version < 1) {
      issues.push({ path: `${p}.version`, message: `version must be an integer ≥ 1, got ${ex.version}` });
    }

    if (isBlank(ex.title)) issues.push({ path: `${p}.title`, message: 'title must not be empty' });
    if (isBlank(ex.objective)) issues.push({ path: `${p}.objective`, message: 'objective must not be empty' });
    if (isBlank(ex.completionEvidence)) {
      issues.push({ path: `${p}.completionEvidence`, message: 'completionEvidence must not be empty' });
    }
    ex.hints.forEach((h, i) => {
      if (isBlank(h)) issues.push({ path: `${p}.hints[${i}]`, message: 'hint must not be empty' });
    });

    ex.prerequisiteSuggestions.forEach((id, i) => {
      const path = `${p}.prerequisiteSuggestions[${i}]`;
      if (id === ex.id) issues.push({ path, message: 'An exercise cannot suggest itself as a prerequisite' });
      else if (!exerciseIds.has(id)) issues.push({ path, message: `Unknown prerequisite exercise '${id}'` });
    });

    checkVoicingIds(ex.referenceVoicingIds, knownVoicings, `${p}.referenceVoicingIds`, issues);
    checkVoicingIds(ex.easierAlternatives, knownVoicings, `${p}.easierAlternatives`, issues);

    const [min, max] = ex.durationSeconds;
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < MIN_DURATION_SECONDS || max > MAX_DURATION_SECONDS) {
      issues.push({
        path: `${p}.durationSeconds`,
        message: `durationSeconds must lie within ${MIN_DURATION_SECONDS}–${MAX_DURATION_SECONDS}, got [${min}, ${max}]`,
      });
    }
    if (min > max) {
      issues.push({ path: `${p}.durationSeconds`, message: `durationSeconds min (${min}) exceeds max (${max})` });
    }

    if (ex.steps.length === 0) issues.push({ path: `${p}.steps`, message: 'An exercise needs at least one step' });
    ex.steps.forEach((step, i) => checkStep(step, `${p}.steps[${i}]`, knownVoicings, issues));

    if (ex.successMode === 'choice' && !ex.steps.some((s) => s.kind === 'choose')) {
      issues.push({ path: `${p}.successMode`, message: "successMode 'choice' requires a 'choose' step" });
    }
    if (ex.successMode === 'phrase-saved' && !ex.steps.some((s) => s.kind === 'apply')) {
      issues.push({ path: `${p}.successMode`, message: "successMode 'phrase-saved' requires an 'apply' step" });
    }

    if (ex.awardsMarker !== undefined) {
      const owner = markerOwners.get(ex.awardsMarker);
      if (owner !== undefined) {
        issues.push({
          path: `${p}.awardsMarker`,
          message: `Marker '${ex.awardsMarker}' is already awarded by '${owner}'`,
        });
      } else {
        markerOwners.set(ex.awardsMarker, ex.id);
      }
    }
  });

  const orders = exercises.map((e) => e.order);
  const sorted = [...orders].sort((a, b) => a - b);
  if (!sorted.every((o, i) => o === i + 1)) {
    issues.push({
      path: 'exercises.order',
      message: `Orders must be contiguous 1..${exercises.length} without duplicates; got [${orders.join(', ')}]`,
    });
  }

  return issues;
}

/**
 * Non-fatal catalog review reminders (printed by scripts/validate-catalog.ts, never failing the
 * build). Currently: a lesson whose easierAlternatives offer a voicing tagged 'partial' that no
 * player has yet checked on a real guitar (`physicallyVerified: false`) — the lesson copy must
 * not imply the shape was checked, and the shape should be verified (docs/testing/MANUAL_TESTS.md).
 *
 * Pure: returns an empty array when there is nothing to flag. Unknown ids are left to
 * {@link validateLessons}.
 */
export function lessonWarnings(exercises: readonly Exercise[], voicings: readonly Voicing[]): ValidationIssue[] {
  const byId = new Map(voicings.map((v) => [v.id, v]));
  const warnings: ValidationIssue[] = [];
  exercises.forEach((ex, index) => {
    const p = isBlank(ex.id) ? `exercises[${index}]` : ex.id;
    ex.easierAlternatives.forEach((id, i) => {
      const v = byId.get(id);
      if (v && v.tags.includes('partial') && !v.physicallyVerified) {
        warnings.push({
          path: `${p}.easierAlternatives[${i}]`,
          message: `Easier alternative '${id}' is a partial shape not yet checked on a real guitar (physicallyVerified: false); keep the lesson copy honest about that`,
        });
      }
    });
  });
  return warnings;
}
