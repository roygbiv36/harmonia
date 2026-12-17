/** Small pure helpers about what the learner hears (moved from the legacy Explore screen in R3). */
import { identifyVoicing } from '../../../domain';
import type { Voicing } from '../../../domain';

/**
 * Other names the same sounding notes can be heard as, when the domain finds the voicing ambiguous (e.g. Dsus2 is
 * also heard as Asus4/D). Ambiguity is shown, not hidden. Empty for an unambiguous voicing.
 */
export function alsoHeardAs(voicing: Voicing): string[] {
  const id = identifyVoicing(voicing);
  if (id.status !== 'ambiguous') return [];
  const level = id.candidates[0]?.match;
  const symbols = id.candidates.filter((c) => c.match === level).map((c) => c.symbol);
  return [...new Set(symbols)].filter((s) => s !== voicing.displayName);
}
