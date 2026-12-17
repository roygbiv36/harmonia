/**
 * Which neighbor bodies the scene shows at each storyboard step (docs/CREATIVE-DIRECTION.md "First 60 seconds"):
 * none while the scene invites the first touch, only Em7 when one finger is invited to change, two further choices
 * after the first move, then everything (free exploration). The same set is offered to screen readers.
 */
import type { OnboardingStep } from '../../../app/onboarding';
import { FIRST_CHANGE_ID } from '../../../app/onboarding';
import type { NeighborSuggestion, Voicing } from '../../../domain';
import { analyzeTransition } from '../../../domain';

export function visibleNeighbors(
  step: OnboardingStep,
  suggestions: readonly NeighborSuggestion[],
  cameFromId: string | null,
): NeighborSuggestion[] {
  switch (step) {
    case 'touch':
      return [];
    case 'emerge':
    case 'commit': {
      const first = suggestions.find((s) => s.voicing.id === FIRST_CHANGE_ID) ?? suggestions[0];
      return first ? [first] : [];
    }
    case 'choose':
      return suggestions.filter((s) => s.voicing.id !== cameFromId).slice(0, 2);
    default:
      return [...suggestions];
  }
}

/**
 * The listening version of "Change one finger" (ADR 0016), from the shapes: "Lift your ring finger" for Em → Em7.
 * Falls back to the generic invitation when the change is not a single lifted finger.
 */
export function firstChangeInvitation(from: Voicing, to: Voicing | undefined): string {
  if (!to) return 'Change one finger, then strum.';
  const t = analyzeTransition(from, to);
  const names: Record<number, string> = { 1: 'index', 2: 'middle', 3: 'ring', 4: 'little' };
  if (t.lifted.length === 1 && t.moved.length === 0 && t.added.length === 0) {
    const f = from.fingers[t.lifted[0]!.string];
    if (typeof f === 'number' && names[f]) return `Lift your ${names[f]} finger, then strum.`;
  }
  return 'Change one finger, then strum.';
}
