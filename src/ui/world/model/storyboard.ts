/**
 * Which neighbor bodies the scene shows at each storyboard step (docs/CREATIVE-DIRECTION.md "First 60 seconds"):
 * none while the scene invites the first touch, only Em7 when one finger is invited to change, two further choices
 * after the first move, then everything (free exploration). The same set is offered to screen readers.
 */
import type { OnboardingStep } from '../../../app/onboarding';
import { FIRST_CHANGE_ID } from '../../../app/onboarding';
import type { NeighborSuggestion } from '../../../domain';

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
